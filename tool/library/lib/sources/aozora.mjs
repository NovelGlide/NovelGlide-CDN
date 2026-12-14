// =============================================================================
// tool/library/lib/sources/aozora.mjs
//
// 青空文庫: reads the XHTML edition of each listed file (Shift_JIS), keeps the
// ruby, the emphasis marks and the indents, and cuts it into chapters at its
// 大見出し and 中見出し. The external-character images (外字) are kept as
// images, so no character is lost.
//
// Aozora's terms (青空文庫収録ファイルの取り扱い規準) let a public-domain file be
// converted and redistributed freely, and ask that the record of the source
// edition and of the volunteers who typed and proofread it stay with the
// text: each file's 底本 / 入力 / 校正 block goes into the book's colophon
// unchanged.
// =============================================================================
import { chapterSplitter } from '../chapters.mjs';
import { LibraryBuildError } from '../library_build_error.mjs';
import { xhtmlWriter } from '../xhtml.mjs';

const HEADINGS = '.o-midashi, .naka-midashi';
const ALLOWED_HOST = 'www.aozora.gr.jp';
// Input notes that only say how to lay the page out; a reflowed book has no
// pages to break or centre, so they are dropped. Every other note stays.
const LAYOUT_NOTE = /^［＃(?:改ページ|改丁|改段|改見開き|ページの左右中央)］$/;

export class AozoraSource {
    async readAozoraAsync(edition, downloader) {
        const chapters = [];
        const images = new Map();
        const records = [];
        for (const url of edition.book.source.files) {
            if (new URL(url).host !== ALLOWED_HOST) {
                throw new LibraryBuildError(`${edition.book.id}: ${url} is not an Aozora file`);
            }
            const html = await downloader.fetchTextAsync(url, 'shift_jis');
            const file = this.parseAozoraFile(html, url, images);
            const multiple = edition.book.source.files.length > 1;
            for (const chapter of file.chapters) {
                chapters.push({
                    title: multiple && file.chapters.length > 1 ? `${file.title} ${chapter.title}` : chapter.title,
                    body: chapter.body,
                    continued: chapter.continued,
                });
            }
            records.push({ title: file.title, url, record: file.record });
        }
        return {
            chapters,
            images: [...images.entries()].map(([url, path]) => ({ url, path })),
            colophon: this.writeColophon(edition, records),
        };
    }

    // Parses one Aozora XHTML file. `images` maps an image URL to its path in the
    // book and is shared by every file of a book.
    parseAozoraFile(html, url, images = new Map()) {
        const document = xhtmlWriter.parseDocument(html);
        const title = document.querySelector('h1.title')?.textContent.trim() ?? '';
        const main = document.querySelector('.main_text');
        if (!main) {
            throw new LibraryBuildError(`${url}: no main_text`);
        }
        this.dropLayoutNotes(main);
        const chapters = this.writeChapters(document, main, title, (src) => this.toImagePath(src, url, images));
        const recordNode = document.querySelector('.bibliographical_information');
        const record = recordNode ? xhtmlWriter.toXhtml(recordNode, { onImage: () => null }) : '';
        if (!record.includes('入力')) {
            throw new LibraryBuildError(`${url}: the bibliographical record (底本・入力・校正) is missing`);
        }
        return { title, chapters, record };
    }

    // The path in the book of an Aozora image (a 外字 glyph, an illustration),
    // or null for an image from anywhere else.
    toImagePath(src, url, images) {
        if (!src) {
            return null;
        }
        const absolute = new URL(src, url).href;
        if (new URL(absolute).host !== ALLOWED_HOST) {
            return null;
        }
        if (!images.has(absolute)) {
            const extension = absolute.match(/\.(png|jpe?g|gif)$/i)?.[1].toLowerCase() ?? 'png';
            images.set(absolute, `images/aozora-${String(images.size + 1).padStart(4, '0')}.${extension}`);
        }
        return `../${images.get(absolute)}`;
    }

    dropLayoutNotes(main) {
        for (const note of main.querySelectorAll('.notes')) {
            if (LAYOUT_NOTE.test(note.textContent.trim())) {
                note.remove();
            }
        }
    }

    // Cuts the text at its headings, and a long chapter into parts.
    writeChapters(document, main, title, onImage) {
        const chapters = [];
        for (const { title: chapterTitle, nodes } of chapterSplitter.splitAtHeadings(main, HEADINGS, title)) {
            for (const [index, part] of chapterSplitter.splitIntoParts(nodes).entries()) {
                const holder = document.createElement('div');
                holder.append(...part);
                chapters.push({ title: chapterTitle, body: xhtmlWriter.toXhtml(holder, { onImage }), continued: index > 0 });
            }
        }
        return chapters;
    }

    writeColophon(edition, records) {
        const parts = [`<h2>この本について</h2>`];
        parts.push(`<p>この電子書籍は、青空文庫のファイルをもとに、NovelGlide が EPUB 形式に変換したものです。本文は変えていません。</p>`);
        for (const { title, url, record } of records) {
            if (records.length > 1) {
                parts.push(`<h3>${xhtmlWriter.escapeText(title)}</h3>`);
            }
            parts.push(`<div class="record">${record}</div>`);
            parts.push(`<p class="source">${xhtmlWriter.escapeText(url)}</p>`);
        }
        return `<section class="colophon" id="colophon" lang="ja">${parts.join('')}</section>`.replace(/<a [^>]*>|<\/a>/g, '');
    }
}

export const aozoraSource = new AozoraSource();
