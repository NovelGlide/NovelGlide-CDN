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
//   dist/opds/…                 (see lib/opds.mjs)
//   dist/search/<lang>.json
//   dist/library.json           what was built, from which source revision
//
//   node build_library.mjs [--out dist] [--cache ../../.build/library] [--only <book id>]
//
// Needs opencc (Chinese books) and Chromium for Playwright (covers).
// =============================================================================
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { LANGUAGES, listEditions, readCatalog } from './lib/catalog.mjs';
import { assertOpenccWorks } from './lib/chinese_script.mjs';
import { CoverRenderer } from './lib/covers.mjs';
import { buildEpub, zipFiles } from './lib/epub.mjs';
import { Downloader } from './lib/http.mjs';
import { bookPath, coverPath, searchIndexPath, writeEntry, writeLanguageFeeds, writeRootFeed, writeSearchIndex } from './lib/opds.mjs';
import { readAozoraAsync } from './lib/sources/aozora.mjs';
import { readGutenbergAsync } from './lib/sources/gutenberg.mjs';
import { rasterizeLargeSvgsAsync, readStandardEbooksAsync } from './lib/sources/standard_ebooks.mjs';
import { readWikisourceAsync } from './lib/sources/wikisource.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../..');

const READERS = Object.freeze({
    aozora: readAozoraAsync,
    wikisource: readWikisourceAsync,
    gutenberg: readGutenbergAsync,
});

// Width of an SVG illustration redrawn as JPEG: sharp on a tablet, small enough
// to download.
const ILLUSTRATION_WIDTH = 900;

const COLOPHON_TITLES = Object.freeze({ ja: 'この本について', 'zh-Hant': '關於這本書', 'zh-Hans': '关于这本书', en: 'About this book' });

const readOptions = () => {
    const { values } = parseArgs({
        options: {
            out: { type: 'string', default: join(HERE, 'dist') },
            cache: { type: 'string', default: join(REPO, '.build/library') },
            catalog: { type: 'string', default: join(REPO, 'library/catalog.json') },
            only: { type: 'string', multiple: true },
        },
    });
    return values;
};

const buildDate = () => {
    const epoch = Number(process.env.SOURCE_DATE_EPOCH);
    const date = Number.isFinite(epoch) && epoch > 0 ? new Date(epoch * 1000) : new Date();
    date.setUTCMilliseconds(0);
    return date;
};

const writeOutput = (out, path, content) => {
    const target = join(out, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
    return typeof content === 'string' ? Buffer.byteLength(content) : content.byteLength;
};

const buildEditionAsync = async ({ edition, downloader, covers, modified }) => {
    const { book, language } = edition;
    if (book.source.type === 'standard-ebooks') {
        const source = await readStandardEbooksAsync(edition, downloader);
        await rasterizeLargeSvgsAsync(source.packaged, (bytes) => covers.rasterizeSvgAsync(bytes, ILLUSTRATION_WIDTH));
        return {
            epub: zipFiles(source.packaged, modified),
            cover: await covers.renderImageAsync(source.coverImage.bytes, source.coverImage.mediaType),
        };
    }
    const source = await READERS[book.source.type](edition, downloader);
    const images = [];
    for (const image of source.images) {
        images.push({ path: image.path, bytes: await downloader.fetchBytesAsync(image.url) });
    }
    const cover = await covers.renderTypesetAsync({ id: book.id, title: edition.title, author: edition.author.displayName, language });
    const epub = buildEpub({
        identifier: `urn:novelglide:library:${language}:${book.id}`,
        title: edition.title,
        author: edition.author.displayName,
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
};

const mainAsync = async () => {
    const options = readOptions();
    const catalog = readCatalog(options.catalog);
    if (options.only) {
        catalog.books = catalog.books.filter((book) => options.only.includes(book.id));
        if (catalog.books.length === 0) {
            throw new Error(`no book matches --only ${options.only.join(', ')}`);
        }
    }
    if (catalog.books.some((book) => book.source.type === 'wikisource')) {
        assertOpenccWorks();
    }
    const modified = buildDate();
    const updated = modified.toISOString().replace(/\.\d{3}Z$/, 'Z');
    const downloader = new Downloader({ cacheDir: options.cache });
    const covers = new CoverRenderer();
    rmSync(options.out, { recursive: true, force: true });
    const report = { updated, books: [] };
    const languages = LANGUAGES.filter((language) => listEditions(catalog, language).length > 0);
    await covers.openAsync();
    try {
        for (const language of languages) {
            const editions = listEditions(catalog, language);
            const entries = new Map();
            for (const edition of editions) {
                const started = Date.now();
                const built = await buildEditionAsync({ edition, downloader, covers, modified });
                const epubBytes = writeOutput(options.out, bookPath(language, edition.book.id), built.epub);
                writeOutput(options.out, coverPath(language, edition.book.id), built.cover);
                entries.set(edition.book.id, writeEntry({ edition, catalog, updated }));
                report.books.push({ language, id: edition.book.id, title: edition.title, epubBytes, chapters: built.chapters ?? null, source: edition.book.source });
                console.log(`${language} ${edition.book.id}: ${(epubBytes / 1024).toFixed(0)} KB in ${((Date.now() - started) / 1000).toFixed(1)} s`);
            }
            for (const [path, xml] of writeLanguageFeeds({ catalog, language, editions, entries, updated })) {
                writeOutput(options.out, path, xml);
            }
            writeOutput(options.out, searchIndexPath(language), JSON.stringify(writeSearchIndex({ catalog, language, editions, entries, updated })));
        }
    } finally {
        await covers.closeAsync();
    }
    writeOutput(options.out, 'opds/index.xml', writeRootFeed({ catalog, languages, updated }));
    writeOutput(options.out, 'library.json', `${JSON.stringify(report, null, 2)}\n`);
    const total = report.books.reduce((sum, book) => sum + book.epubBytes, 0);
    console.log(`${report.books.length} books, ${(total / 1024 / 1024).toFixed(1)} MB of EPUB in ${options.out}`);
};

mainAsync().catch((error) => {
    console.error(error);
    process.exit(1);
});
