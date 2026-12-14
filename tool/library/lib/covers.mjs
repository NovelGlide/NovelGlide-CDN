// =============================================================================
// tool/library/lib/covers.mjs
//
// Draws each book's cover (600 × 900 JPEG) in headless Chromium, from the page
// `CoverHtmlWriter` writes, and rasterizes SVG illustrations for the books
// whose own art is too heavy to ship as SVG.
// =============================================================================
import { HEIGHT, WIDTH, coverHtmlWriter } from './cover_html.mjs';

// A tall illustration is drawn narrower, so no side is longer than this.
const ILLUSTRATION_LONGEST_SIDE = 1600;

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
        await this.page.setContent(coverHtmlWriter.writeTypesetHtml(cover), { waitUntil: 'networkidle' });
        await this.page.evaluate(() => document.fonts.ready);
        return this.screenshotAsync();
    }

    async renderImageAsync(bytes, mediaType) {
        await this.page.setContent(coverHtmlWriter.writeImageHtml(bytes, mediaType), { waitUntil: 'load' });
        await this.page.waitForFunction(() => document.getElementById('cover').complete);
        return this.screenshotAsync();
    }

    // Draws an SVG illustration as a JPEG `width` pixels wide on white.
    async rasterizeSvgAsync(bytes, width) {
        const src = `data:image/svg+xml;base64,${Buffer.from(bytes).toString('base64')}`;
        await this.page.setContent(`<!doctype html><html><body style="margin:0;background:#fff"><img id="art" src="${src}" style="display:block;width:${width}px"></body></html>`, {
            waitUntil: 'load',
        });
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
        return new Uint8Array(await this.page.screenshot({ type: 'jpeg', quality: 85, clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT } }));
    }
}
