// =============================================================================
// tool/library/lib/cover_html.mjs
//
// Writes the page each cover (600 × 900 JPEG) is drawn from:
//
//   - a Standard Ebooks book keeps its own cover (a public-domain painting
//     with CC0 typography), rendered from the SVG in its package;
//   - every other book gets a typographic cover in the style the website's
//     home page uses (NovelGlide-Flutter tool/screenshots/website/
//     build_covers.cjs): the title and author in Noto Serif, vertical for
//     Japanese and Chinese, on one of six palettes picked from the book id.
//
// The fonts come from Google Fonts while rendering; nothing is committed.
// =============================================================================
import { createHash } from 'node:crypto';

import { xhtmlWriter } from './xhtml.mjs';

export const WIDTH = 600;
export const HEIGHT = 900;

const FONTS = Object.freeze({
    ja: 'Noto Serif JP',
    'zh-Hant': 'Noto Serif TC',
    'zh-Hans': 'Noto Serif SC',
    en: 'Noto Serif',
});

const PALETTES = Object.freeze([
    { bg: '#f3ede1', ink: '#2b2622', accent: '#8c2f2b', kind: 'band' },
    { bg: '#1f3a4d', ink: '#f1e7cf', accent: '#c9a45c', kind: 'frame' },
    { bg: '#efe9dc', ink: '#23312b', accent: '#3f5e4f', kind: 'band' },
    { bg: '#13233f', ink: '#e8dfc8', accent: '#e0c171', kind: 'frame' },
    { bg: '#5a1f24', ink: '#f2e6d2', accent: '#d8b56a', kind: 'frame' },
    { bg: '#e9e3d3', ink: '#2a2a2a', accent: '#b4552d', kind: 'band' },
]);

export class CoverHtmlWriter {
    pickPalette(id) {
        return PALETTES[createHash('sha256').update(id).digest()[0] % PALETTES.length];
    }

    writeDecoration(palette) {
        return palette.kind === 'band'
            ? `<div style="position:absolute;left:0;right:0;bottom:0;height:195px;background:${palette.accent}"></div>` +
                  `<div style="position:absolute;left:0;right:0;bottom:225px;height:4px;background:${palette.accent}"></div>`
            : `<div style="position:absolute;inset:33px;border:3px solid ${palette.accent}"></div>` +
                  `<div style="position:absolute;inset:45px;border:1px solid ${palette.accent}88"></div>`;
    }

    findVerticalTitleSize(title) {
        const length = [...title].length;
        if (length > 10) {
            return 46;
        }
        if (length > 7) {
            return 58;
        }
        if (length > 4) {
            return 72;
        }
        return 100;
    }

    writePage(font, style, content) {
        const fontUrl = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(font)}:wght@500;900&display=block`;
        return `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="${fontUrl}"><style>
body{margin:0;width:${WIDTH}px;height:${HEIGHT}px;overflow:hidden}
.cover{position:relative;width:${WIDTH}px;height:${HEIGHT}px;font-family:'${font}',serif}
${style}
</style></head><body>${content}</body></html>`;
    }

    // The HTML of a typographic cover.
    writeTypesetHtml({ id, title, author, language }) {
        const palette = this.pickPalette(id);
        const style = language === 'en' ? this.writeHorizontalStyle(title, palette) : this.writeVerticalStyle(title, author, palette);
        return this.writePage(
            FONTS[language],
            style,
            `<div class="cover" style="background:${palette.bg};color:${palette.ink}">${this.writeDecoration(palette)}<div class="title">${xhtmlWriter.escapeText(title)}</div><div class="author">${xhtmlWriter.escapeText(author)}</div></div>`,
        );
    }

    writeHorizontalStyle(title, palette) {
        const size = this.findHorizontalTitleSize(title);
        return `.title{position:absolute;left:70px;right:70px;top:150px;font-size:${size}px;font-weight:900;line-height:1.15;text-align:center}
.author{position:absolute;left:70px;right:70px;top:${palette.kind === 'band' ? 560 : 640}px;font-size:30px;font-weight:500;text-align:center;letter-spacing:.04em;opacity:.85}`;
    }

    findHorizontalTitleSize(title) {
        if (title.length > 28) {
            return 48;
        }
        return title.length > 16 ? 58 : 72;
    }

    // Title in the right column, author in the left, as on a vertical book cover.
    writeVerticalStyle(title, author, palette) {
        const band = palette.kind === 'band';
        const titlePlace = band ? 'top:96px;right:117px;max-height:560px;' : 'top:110px;right:150px;max-height:620px;';
        const authorPlace = band ? 'left:126px;top:180px;' : 'left:165px;top:200px;';
        const long = [...author].length > 4;
        return `.title{position:absolute;${titlePlace}writing-mode:vertical-rl;font-size:${this.findVerticalTitleSize(title)}px;font-weight:900;letter-spacing:.12em;line-height:1.1}
.author{position:absolute;${authorPlace}writing-mode:vertical-rl;font-size:${long ? 30 : 36}px;font-weight:500;letter-spacing:${long ? '.15em' : '.3em'};opacity:.85}`;
    }

    writeImageHtml(bytes, mediaType) {
        return `<!doctype html><html><body style="margin:0"><img id="cover" width="${WIDTH}" height="${HEIGHT}" style="object-fit:cover" src="data:${mediaType};base64,${Buffer.from(bytes).toString('base64')}"></body></html>`;
    }
}

export const coverHtmlWriter = new CoverHtmlWriter();
