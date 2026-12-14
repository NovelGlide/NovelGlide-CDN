// =============================================================================
// tool/library/lib/sources/gutenberg.mjs
//
// Project Gutenberg, only for an English book Standard Ebooks does not have.
// Gutenberg's licence allows the text to be used freely once its licence and
// every mention of "Project Gutenberg" are removed (keeping the trademark would
// forbid changing anything). So the header and footer sections go, and the
// build fails if the name is still anywhere in the text that is left.
//
// One HTML file per book, from Gutenberg's cache path. The library holds a
// handful of such books, so this is a few requests, not a crawl.
// =============================================================================
import { splitAtHeadings } from '../chapters.mjs';
import { escapeText, parseDocument, toXhtml } from '../xhtml.mjs';

const BOILERPLATE = '#pg-header, #pg-footer, .pg-boilerplate, #pg-machine-header, #pg-start-separator, #pg-end-separator';
const TRADEMARK = /gutenberg/i;

export const readGutenbergAsync = async (edition, downloader) => {
    const number = edition.book.source.ebook;
    if (!Number.isInteger(number)) {
        throw new Error(`${edition.book.id}: source.ebook must be a Gutenberg ebook number`);
    }
    const html = await downloader.fetchTextAsync(`https://www.gutenberg.org/cache/epub/${number}/pg${number}-images.html`);
    const body = stripGutenberg(html);
    const chapters = splitAtHeadings(body, 'h2', edition.title).map(({ title, nodes }) => {
        const holder = body.ownerDocument.createElement('div');
        for (const node of nodes) {
            holder.appendChild(node);
        }
        return { title, body: toXhtml(holder) };
    });
    return {
        chapters,
        images: [],
        colophon: [
            '<section class="colophon" id="colophon" lang="en">',
            '<h2>About this book</h2>',
            `<p>${escapeText(edition.title)} by ${escapeText(edition.author.displayName)} is in the public domain. NovelGlide converted it to EPUB.</p>`,
            '</section>',
        ].join(''),
    };
};

// Returns the book's body with Gutenberg's header, footer and licence removed.
// Throws when the name is still in the text.
export const stripGutenberg = (html) => {
    const document = parseDocument(html);
    for (const node of document.querySelectorAll(BOILERPLATE)) {
        node.remove();
    }
    const body = document.body;
    if (TRADEMARK.test(body.textContent)) {
        const line = body.textContent.split('\n').find((text) => TRADEMARK.test(text))?.trim();
        throw new Error(`"Project Gutenberg" is still in the text after removing the boilerplate: "${line}"`);
    }
    return body;
};
