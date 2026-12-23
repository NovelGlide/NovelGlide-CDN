#!/usr/bin/env node
// =============================================================================
// tool/library/build_library.mjs
//
// Builds the self-hosted public-domain library from library/catalog.json:
// downloads each book's source, packages it as EPUB, draws its cover, and
// writes the OPDS feeds and the search indexes. The output mirrors the
// private R2 bucket the Worker reads (worker/library/):
//
//   dist/books/<lang>/<id>.epub
//   dist/covers/<lang>/<id>.jpg
//   dist/categories/<id>.jpg    the categories' photos, from library/categories/
//   dist/opds/…                 (see lib/opds.mjs)
//   dist/search/<lang>.json
//   dist/library.json           what was built, from which source revision
//
//   node build_library.mjs [--out dist] [--cache ../../.build/library] [--only <book id>]
//
// Needs opencc (Chinese books) and Chromium for Playwright (covers).
// =============================================================================
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { LANGUAGES, libraryCatalog } from './lib/catalog.mjs';
import { chineseScriptConverter } from './lib/chinese_script.mjs';
import { CoverRenderer } from './lib/covers.mjs';
import { epubBuilder } from './lib/epub.mjs';
import { Downloader } from './lib/http.mjs';
import { LibraryBuildError } from './lib/library_build_error.mjs';
import { opdsWriter } from './lib/opds.mjs';
import { aozoraSource } from './lib/sources/aozora.mjs';
import { gutenbergSource } from './lib/sources/gutenberg.mjs';
import { standardEbooksSource } from './lib/sources/standard_ebooks.mjs';
import { wikisourceSource } from './lib/sources/wikisource.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../..');

// Width of an SVG illustration redrawn as JPEG: sharp on a tablet, small
// enough to download.
const ILLUSTRATION_WIDTH = 900;

const COLOPHON_TITLES = Object.freeze({ ja: 'この本について', 'zh-Hant': '關於這本書', 'zh-Hans': '关于这本书', en: 'About this book' });

class LibraryBuild {
    constructor() {
        this.readers = new Map([
            ['aozora', (edition, downloader) => aozoraSource.readAozoraAsync(edition, downloader)],
            ['wikisource', (edition, downloader) => wikisourceSource.readWikisourceAsync(edition, downloader)],
            ['gutenberg', (edition, downloader) => gutenbergSource.readGutenbergAsync(edition, downloader)],
        ]);
    }

    readOptions() {
        const { values } = parseArgs({
            options: {
                out: { type: 'string', default: join(HERE, 'dist') },
                cache: { type: 'string', default: join(REPO, '.build/library') },
                catalog: { type: 'string', default: join(REPO, 'library/catalog.json') },
                only: { type: 'string', multiple: true },
            },
        });
        return values;
    }

    findBuildDate() {
        const epoch = Number(process.env.SOURCE_DATE_EPOCH);
        const date = Number.isFinite(epoch) && epoch > 0 ? new Date(epoch * 1000) : new Date();
        date.setUTCMilliseconds(0);
        return date;
    }

    writeOutput(out, path, content) {
        const target = join(out, path);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, content);
        return typeof content === 'string' ? Buffer.byteLength(content) : content.byteLength;
    }

    async buildEditionAsync({ edition, downloader, covers, modified }) {
        const { book, language } = edition;
        if (book.source.type === 'standard-ebooks') {
            return this.buildStandardEbookAsync({ edition, downloader, covers, modified });
        }
        const source = await this.readers.get(book.source.type)(edition, downloader);
        const images = [];
        for (const image of source.images) {
            images.push({ path: image.path, bytes: await downloader.fetchBytesAsync(image.url) });
        }
        const cover = await covers.renderTypesetAsync({ id: book.id, title: edition.title, author: edition.author.displayName, language });
        const epub = epubBuilder.buildEpub({
            identifier: `urn:novelglide:library:${language}:${book.id}`,
            title: edition.title,
            author: edition.author.displayName,
            translators: edition.translators,
            language,
            published: book.published,
            modified,
            chapters: source.chapters,
            images,
            colophon: source.colophon,
            colophonTitle: COLOPHON_TITLES[language],
            rights: book.source.type === 'wikisource' ? 'CC BY-SA 4.0' : 'Public domain',
            cover,
        });
        return { epub, cover, chapters: source.chapters.length };
    }

    // A Standard Ebooks book is packaged as its repository has it, with its
    // heavy illustrations redrawn as JPEG and its own cover art.
    async buildStandardEbookAsync({ edition, downloader, covers, modified }) {
        const source = await standardEbooksSource.readStandardEbooksAsync(edition, downloader);
        await standardEbooksSource.rasterizeLargeSvgsAsync(source.packaged, (bytes) => covers.rasterizeSvgAsync(bytes, ILLUSTRATION_WIDTH));
        return {
            epub: epubBuilder.zipFiles(source.packaged, modified),
            cover: await covers.renderImageAsync(source.coverImage.bytes, source.coverImage.mediaType),
        };
    }

    readCatalog(options) {
        const catalog = libraryCatalog.readCatalog(options.catalog);
        if (options.only) {
            catalog.books = catalog.books.filter((book) => options.only.includes(book.id));
            if (catalog.books.length === 0) {
                throw new LibraryBuildError(`no book matches --only ${options.only.join(', ')}`);
            }
        }
        if (catalog.books.some((book) => book.source.type === 'wikisource')) {
            chineseScriptConverter.checkOpencc();
        }
        return catalog;
    }

    async runAsync() {
        const options = this.readOptions();
        const catalog = this.readCatalog(options);
        const modified = this.findBuildDate();
        const updated = modified.toISOString().replace(/\.\d{3}Z$/, 'Z');
        const context = {
            out: options.out,
            catalog,
            modified,
            updated,
            downloader: new Downloader({ cacheDir: options.cache }),
            covers: new CoverRenderer(),
            report: { updated, books: [] },
        };
        rmSync(options.out, { recursive: true, force: true });
        const languages = LANGUAGES.filter((language) => libraryCatalog.listEditions(catalog, language).length > 0);
        await context.covers.openAsync();
        try {
            for (const language of languages) {
                await this.buildLanguageAsync(context, language);
            }
        } finally {
            await context.covers.closeAsync();
        }
        this.copyCategoryPhotos(options, catalog);
        this.writeOutput(options.out, 'opds/index.xml', opdsWriter.writeRootFeed({ catalog, languages, updated }));
        this.writeOutput(options.out, 'library.json', `${JSON.stringify(context.report, null, 2)}\n`);
        const total = context.report.books.reduce((sum, book) => sum + book.epubBytes, 0);
        console.log(`${context.report.books.length} books, ${(total / 1024 / 1024).toFixed(1)} MB of EPUB in ${options.out}`);
    }

    // A photo the catalog names but the repository lacks fails the build.
    copyCategoryPhotos(options, catalog) {
        for (const { id } of catalog.categories.filter((category) => category.photo)) {
            const path = opdsWriter.toCategoryPhotoPath(id);
            const target = join(options.out, path);
            mkdirSync(dirname(target), { recursive: true });
            copyFileSync(join(dirname(options.catalog), path), target);
        }
    }

    // Builds every book of one language, then its feeds and search index.
    async buildLanguageAsync(context, language) {
        const { out, catalog, updated } = context;
        const editions = libraryCatalog.listEditions(catalog, language);
        const entries = new Map();
        for (const edition of editions) {
            await this.buildBookAsync(context, edition, entries);
        }
        for (const [path, xml] of opdsWriter.writeLanguageFeeds({ catalog, language, editions, entries, updated })) {
            this.writeOutput(out, path, xml);
        }
        const index = opdsWriter.writeSearchIndex({ catalog, language, editions, entries, updated });
        this.writeOutput(out, opdsWriter.toSearchIndexPath(language), JSON.stringify(index));
    }

    async buildBookAsync(context, edition, entries) {
        const { out, catalog, updated, downloader, covers, modified, report } = context;
        const { book, language } = edition;
        const started = Date.now();
        const built = await this.buildEditionAsync({ edition, downloader, covers, modified });
        const epubBytes = this.writeOutput(out, opdsWriter.toBookPath(language, book.id), built.epub);
        this.writeOutput(out, opdsWriter.toCoverPath(language, book.id), built.cover);
        entries.set(book.id, opdsWriter.writeEntry({ edition, catalog, updated }));
        report.books.push({ language, id: book.id, title: edition.title, epubBytes, chapters: built.chapters ?? null, source: book.source });
        console.log(`${language} ${book.id}: ${(epubBytes / 1024).toFixed(0)} KB in ${((Date.now() - started) / 1000).toFixed(1)} s`);
    }
}

try {
    await new LibraryBuild().runAsync();
} catch (error) {
    console.error(error);
    process.exit(1);
}
