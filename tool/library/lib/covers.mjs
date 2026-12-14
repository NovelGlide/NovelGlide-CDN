// =============================================================================
// tool/library/lib/covers.mjs
//
// Draws each book's cover (600 × 900 JPEG) in headless Chromium:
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

import { escapeText } from './xhtml.mjs';

export const WIDTH = 600;
export const HEIGHT = 900;
// A tall illustration is drawn narrower, so no side is longer than this.
const ILLUSTRATION_LONGEST_SIDE = 1600;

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

export const pickPalette = (id) => PALETTES[createHash('sha256').update(id).digest()[0] % PALETTES.length];

const decorate = (palette) =>
    palette.kind === 'band'
        ? `<div style="position:absolute;left:0;right:0;bottom:0;height:195px;background:${palette.accent}"></div>` +
          `<div style="position:absolute;left:0;right:0;bottom:225px;height:4px;background:${palette.accent}"></div>`
        : `<div style="position:absolute;inset:33px;border:3px solid ${palette.accent}"></div>` +
          `<div style="position:absolute;inset:45px;border:1px solid ${palette.accent}88"></div>`;

const verticalTitleSize = (title) => {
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
};

const page = (font, style, content) => {
    const fontUrl = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(font)}:wght@500;900&display=block`;
    return `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="${fontUrl}"><style>
body{margin:0;width:${WIDTH}px;height:${HEIGHT}px;overflow:hidden}
.cover{position:relative;width:${WIDTH}px;height:${HEIGHT}px;font-family:'${font}',serif}
${style}
</style></head><body>${content}</body></html>`;
};

// The HTML of a typographic cover.
export const typesetCoverHtml = ({ id, title, author, language }) => {
    const palette = pickPalette(id);
    const font = FONTS[language];
    const band = palette.kind === 'band';
    if (language === 'en') {
        const size = title.length > 28 ? 48 : title.length > 16 ? 58 : 72;
        return page(
            font,
            `.title{position:absolute;left:70px;right:70px;top:150px;font-size:${size}px;font-weight:900;line-height:1.15;text-align:center}
.author{position:absolute;left:70px;right:70px;top:${band ? 560 : 640}px;font-size:30px;font-weight:500;text-align:center;letter-spacing:.04em;opacity:.85}`,
            `<div class="cover" style="background:${palette.bg};color:${palette.ink}">${decorate(palette)}<div class="title">${escapeText(title)}</div><div class="author">${escapeText(author)}</div></div>`,
        );
    }
    // Title in the right column, author in the left, as on a vertical book cover.
    const titlePlace = band ? 'right:117px;' : 'right:150px;';
    const authorPlace = band ? 'left:126px;top:180px;' : 'left:165px;top:200px;';
    const authorLength = [...author].length;
    return page(
        font,
        `.title{position:absolute;top:${band ? 96 : 110}px;${titlePlace}writing-mode:vertical-rl;font-size:${verticalTitleSize(title)}px;font-weight:900;letter-spacing:.12em;line-height:1.1;max-height:${band ? 560 : 620}px}
.author{position:absolute;${authorPlace}writing-mode:vertical-rl;font-size:${authorLength > 4 ? 30 : 36}px;font-weight:500;letter-spacing:${authorLength > 4 ? '.15em' : '.3em'};opacity:.85}`,
        `<div class="cover" style="background:${palette.bg};color:${palette.ink}">${decorate(palette)}<div class="title">${escapeText(title)}</div><div class="author">${escapeText(author)}</div></div>`,
    );
};

const imageHtml = (bytes, mediaType) =>
    `<!doctype html><html><body style="margin:0"><img id="cover" width="${WIDTH}" height="${HEIGHT}" style="object-fit:cover" src="data:${mediaType};base64,${Buffer.from(bytes).toString('base64')}"></body></html>`;

export class CoverRenderer {
    async openAsync() {
        const { chromium } = await import('playwright');
        this.browser = await chromium.launch({ headless: true });
        this.page = await this.browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
    }

    async closeAsync() {
        await this.browser?.close();
    }

    async renderTypesetAsync(cover) {
        await this.page.setContent(typesetCoverHtml(cover), { waitUntil: 'networkidle' });
        await this.page.evaluate(() => document.fonts.ready);
        return this.screenshotAsync();
    }

    async renderImageAsync(bytes, mediaType) {
        await this.page.setContent(imageHtml(bytes, mediaType), { waitUntil: 'load' });
        await this.page.waitForFunction(() => document.getElementById('cover').complete);
        return this.screenshotAsync();
    }

    // Draws an SVG illustration as a JPEG `width` pixels wide on white.
    async rasterizeSvgAsync(bytes, width) {
        const src = `data:image/svg+xml;base64,${Buffer.from(bytes).toString('base64')}`;
        await this.page.setContent(`<!doctype html><html><body style="margin:0;background:#fff"><img id="art" src="${src}" style="display:block;width:${width}px"></body></html>`, { waitUntil: 'load' });
        const box = await this.page.evaluate(async (longest) => {
            const image = document.getElementById('art');
            await image.decode();
            let rect = image.getBoundingClientRect();
            if (rect.height > longest) {
                image.style.width = `${Math.floor((rect.width * longest) / rect.height)}px`;
                rect = image.getBoundingClientRect();
            }
            return { width: Math.ceil(rect.width), height: Math.ceil(rect.height) };
        }, ILLUSTRATION_LONGEST_SIDE);
        await this.page.setViewportSize({ width: box.width, height: box.height });
        const jpeg = await this.page.screenshot({ type: 'jpeg', quality: 80, clip: { x: 0, y: 0, ...box } });
        await this.page.setViewportSize({ width: WIDTH, height: HEIGHT });
        return new Uint8Array(jpeg);
    }

    async screenshotAsync() {
        return new Uint8Array(
            await this.page.screenshot({ type: 'jpeg', quality: 85, clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT } }),
        );
    }
}
