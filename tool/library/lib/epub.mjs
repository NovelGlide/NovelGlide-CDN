// =============================================================================
// tool/library/lib/epub.mjs
//
// Packages a book as EPUB 3 (with an NCX table of contents too, for older
// readers). Japanese books are vertical (writing-mode: vertical-rl, pages
// turning right to left) and keep their ruby; every other book is horizontal.
//
// The zip is deterministic: `mimetype` first and stored, every entry dated
// from `modified`, so the same sources give the same bytes.
// =============================================================================
import { zipSync } from 'fflate';

import { LibraryBuildError } from './library_build_error.mjs';
import { xhtmlWriter } from './xhtml.mjs';

const MEDIA_TYPES = Object.freeze({
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    svg: 'image/svg+xml',
});

const BASE_CSS = `@charset "utf-8";
body { margin: 0; padding: 0; line-height: 1.8; text-align: justify; }
p { margin: 0; text-indent: 1em; }
h1, h2, h3, h4 { line-height: 1.4; text-indent: 0; }
h1 { font-size: 1.6em; margin: 0 0 1em; }
h2 { font-size: 1.3em; margin: 1em 0; }
h3 { font-size: 1.15em; margin: 1em 0; }
img { max-width: 100%; }
img.gaiji { width: 1em; height: 1em; vertical-align: text-bottom; }
ruby rt { font-size: 0.5em; }
blockquote { margin: 1em 2em; }
dl dd, .indent { margin-inline-start: 2em; }
.indent-group { margin: 0.5em 0; }
.colophon { font-size: 0.85em; line-height: 1.6; }
.colophon p { text-indent: 0; margin: 0.5em 0; }
.colophon ul { padding-inline-start: 1em; }
.title-page { text-align: center; }
.title-page h1 { margin-top: 3em; }
`;

// Classes the Aozora XHTML uses for emphasis marks and indents.
const JAPANESE_CSS = `
html { writing-mode: vertical-rl; -webkit-writing-mode: vertical-rl; -epub-writing-mode: vertical-rl; }
body { line-height: 1.75; }
p { text-indent: 0; }
.sesame_dot { font-style: normal; -webkit-text-emphasis-style: sesame; text-emphasis-style: sesame; }
.white_sesame_dot { font-style: normal; -webkit-text-emphasis-style: open sesame; text-emphasis-style: open sesame; }
.black_circle { font-style: normal; -webkit-text-emphasis-style: filled circle; text-emphasis-style: filled circle; }
.white_circle { font-style: normal; -webkit-text-emphasis-style: open circle; text-emphasis-style: open circle; }
.underline_solid { text-decoration: underline; }
.futoji { font-weight: bold; }
.shatai { font-style: italic; }
.o-midashi, .naka-midashi, .ko-midashi { font-weight: bold; }
.notes { font-size: 0.8em; }
.chitsuki_0 { text-align: end; }
.jisage_1 { margin-inline-start: 1em; }
.jisage_2 { margin-inline-start: 2em; }
.jisage_3 { margin-inline-start: 3em; }
.jisage_4 { margin-inline-start: 4em; }
.jisage_5 { margin-inline-start: 5em; }
.jisage_6 { margin-inline-start: 6em; }
.jisage_7 { margin-inline-start: 7em; }
.jisage_8 { margin-inline-start: 8em; }
.jisage_9 { margin-inline-start: 9em; }
.jisage_10 { margin-inline-start: 10em; }
`;

// How the title page credits a translator, by language.
const TRANSLATOR_LABELS = Object.freeze({ ja: '訳', 'zh-Hant': '譯', 'zh-Hans': '译' });

const CONTAINER = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>
`;

export class EpubBuilder {
    isVertical(language) {
        return language === 'ja';
    }

    findMediaType(path) {
        const type = MEDIA_TYPES[path.split('.').at(-1).toLowerCase()];
        if (!type) {
            throw new LibraryBuildError(`no media type for ${path}`);
        }
        return type;
    }

    // book: { identifier, title, author, language, published, modified (Date),
    //         chapters [{ title, body }], images [{ path, bytes }], colophon,
    //         cover (jpeg bytes), titleLabel, translators [names]? }
    buildEpub(book) {
        const files = new Map();
        const vertical = this.isVertical(book.language);
        files.set('META-INF/container.xml', CONTAINER);
        files.set('OEBPS/style.css', vertical ? BASE_CSS + JAPANESE_CSS : BASE_CSS);
        files.set('OEBPS/images/cover.jpg', book.cover);
        for (const image of book.images) {
            files.set(`OEBPS/${image.path}`, image.bytes);
        }
        files.set(
            'OEBPS/text/title.xhtml',
            xhtmlWriter.toContentDocument({
                title: book.title,
                language: book.language,
                body: `<section class="title-page" epub:type="titlepage"><h1>${xhtmlWriter.escapeText(book.title)}</h1><p>${xhtmlWriter.escapeText(book.author)}</p>${this.writeTranslatorLine(book)}</section>`,
            }),
        );
        const chapters = this.linkAcrossChapters(
            book.chapters.map((chapter, index) => ({
                ...chapter,
                path: `text/chapter-${String(index + 1).padStart(3, '0')}.xhtml`,
            })),
        );
        for (const chapter of chapters) {
            files.set(`OEBPS/${chapter.path}`, xhtmlWriter.toContentDocument({ title: chapter.title, language: book.language, body: chapter.body }));
        }
        files.set('OEBPS/text/colophon.xhtml', xhtmlWriter.toContentDocument({ title: book.colophonTitle, language: book.language, body: book.colophon }));
        // A part cut from a long chapter is in the spine but not in the table
        // of contents: the chapter's first part stands for it.
        const navItems = [
            ...chapters.filter((chapter) => !chapter.continued).map((chapter) => ({ title: chapter.title, path: chapter.path })),
            { title: book.colophonTitle, path: 'text/colophon.xhtml' },
        ];
        files.set('OEBPS/nav.xhtml', this.writeNav(book, navItems));
        files.set('OEBPS/toc.ncx', this.writeNcx(book, navItems));
        files.set('OEBPS/content.opf', this.writePackage(book, chapters, vertical));
        return this.zipFiles(files, book.modified);
    }

    writeTranslatorLine({ translators = [], language }) {
        if (translators.length === 0) {
            return '';
        }
        const names = translators.join('、');
        const label = TRANSLATOR_LABELS[language];
        return `<p>${xhtmlWriter.escapeText(label ? `${names}　${label}` : `Translated by ${translators.join(', ')}`)}</p>`;
    }

    // A note's marker and the note can land in different chapters once a text is
    // cut, so an in-page link (#id) is pointed at the file that holds the id. A
    // link to an id that no chapter has is turned back into plain text.
    linkAcrossChapters(chapters) {
        const owner = new Map();
        for (const chapter of chapters) {
            for (const match of chapter.body.matchAll(/\sid="([^"]+)"/g)) {
                owner.set(match[1], chapter.path);
            }
        }
        return chapters.map((chapter) => ({
            ...chapter,
            body: chapter.body.replace(/<a ([^>]*?)href="#([^"]*)"([^>]*)>([\s\S]*?)<\/a>/g, (whole, before, id, after, inner) => {
                const path = owner.get(id);
                if (!path) {
                    return inner;
                }
                const target = path === chapter.path ? `#${id}` : `${path.slice('text/'.length)}#${id}`;
                return `<a ${before}href="${target}"${after}>${inner}</a>`;
            }),
        }));
    }

    // Zips an already complete EPUB tree (`files`: path → bytes or string), with
    // the mimetype entry first and stored.
    zipFiles(files, modified) {
        const mtime = modified ?? new Date('2000-01-01T00:00:00Z');
        const entries = { mimetype: [new TextEncoder().encode('application/epub+zip'), { level: 0, mtime }] };
        for (const [path, content] of [...files.entries()].sort(([a], [b]) => a.localeCompare(b))) {
            if (path === 'mimetype') {
                continue;
            }
            const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content;
            entries[path] = [bytes, { level: 9, mtime }];
        }
        return zipSync(entries);
    }

    writePackage(book, chapters, vertical) {
        const modified = book.modified.toISOString().replace(/\.\d{3}Z$/, 'Z');
        const manifest = [
            '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
            '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
            '<item id="css" href="style.css" media-type="text/css"/>',
            '<item id="cover" href="images/cover.jpg" media-type="image/jpeg" properties="cover-image"/>',
            '<item id="title" href="text/title.xhtml" media-type="application/xhtml+xml"/>',
            ...chapters.map((chapter, index) => `<item id="c${index + 1}" href="${chapter.path}" media-type="application/xhtml+xml"/>`),
            '<item id="colophon" href="text/colophon.xhtml" media-type="application/xhtml+xml"/>',
            ...book.images.map((image, index) => `<item id="i${index + 1}" href="${xhtmlWriter.escapeAttribute(image.path)}" media-type="${this.findMediaType(image.path)}"/>`),
        ];
        const spine = ['<itemref idref="title"/>', ...chapters.map((_, index) => `<itemref idref="c${index + 1}"/>`), '<itemref idref="colophon"/>'];
        const translators = (book.translators ?? [])
            .map(
                (name, index) =>
                    `<dc:contributor id="translator-${index + 1}">${xhtmlWriter.escapeText(name)}</dc:contributor>\n<meta refines="#translator-${index + 1}" property="role" scheme="marc:relators">trl</meta>\n`,
            )
            .join('');
        const rights = book.rights ? `<dc:rights>${xhtmlWriter.escapeText(book.rights)}</dc:rights>` : '';
        const description = book.description ? `<dc:description>${xhtmlWriter.escapeText(book.description)}</dc:description>` : '';
        return `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="${book.language}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="uid">${xhtmlWriter.escapeText(book.identifier)}</dc:identifier>
<dc:title>${xhtmlWriter.escapeText(book.title)}</dc:title>
<dc:creator>${xhtmlWriter.escapeText(book.author)}</dc:creator>
${translators}<dc:language>${book.language}</dc:language>
<dc:date>${book.published}</dc:date>
<dc:publisher>NovelGlide</dc:publisher>
${rights}${description}<meta property="dcterms:modified">${modified}</meta>
<meta name="cover" content="cover"/>
</metadata>
<manifest>
${manifest.join('\n')}
</manifest>
<spine toc="ncx"${vertical ? ' page-progression-direction="rtl"' : ''}>
${spine.join('\n')}
</spine>
</package>
`;
    }

    writeNav(book, items) {
        return xhtmlWriter.toContentDocument({
            title: book.title,
            language: book.language,
            stylesheet: 'style.css',
            body: `<nav epub:type="toc" id="toc"><h1>${xhtmlWriter.escapeText(book.title)}</h1><ol>${items
                .map((item) => `<li><a href="${item.path}">${xhtmlWriter.escapeText(item.title)}</a></li>`)
                .join('')}</ol></nav>`,
        });
    }

    writeNcx(book, items) {
        return `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="${book.language}">
<head><meta name="dtb:uid" content="${xhtmlWriter.escapeAttribute(book.identifier)}"/><meta name="dtb:depth" content="1"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head>
<docTitle><text>${xhtmlWriter.escapeText(book.title)}</text></docTitle>
<navMap>
${items
    .map(
        (item, index) =>
            `<navPoint id="n${index + 1}" playOrder="${index + 1}"><navLabel><text>${xhtmlWriter.escapeText(item.title)}</text></navLabel><content src="${item.path}"/></navPoint>`,
    )
    .join('\n')}
</navMap>
</ncx>
`;
    }
}

export const epubBuilder = new EpubBuilder();
