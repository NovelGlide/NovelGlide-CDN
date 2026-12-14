// =============================================================================
// tool/library/lib/sources/standard_ebooks.mjs
//
// Standard Ebooks: their books are CC0, and each one's source repository on
// GitHub already holds a complete EPUB 3 tree (src/mimetype, src/META-INF,
// src/epub). The website's own .epub links answer a program with a thank-you
// page, so the build reads the repository instead, at the commit pinned in
// the catalog: container.xml, the package document, then every file the
// package's manifest lists. The files are packaged unchanged, Standard Ebooks'
// own colophon and cover included.
// =============================================================================
import { parseDocument } from '../xhtml.mjs';

const RAW = 'https://raw.githubusercontent.com/standardebooks';
const COMMIT = /^[0-9a-f]{40}$/;
const SAFE_PATH = /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._\/-]+$/;

export const readStandardEbooksAsync = async (edition, downloader) => {
    const { repository, commit } = edition.book.source;
    if (!/^[a-z0-9-]+_[a-z0-9-]+$/.test(repository ?? '') || !COMMIT.test(commit ?? '')) {
        throw new Error(`${edition.book.id}: source needs a Standard Ebooks repository and a 40-hex commit`);
    }
    const base = `${RAW}/${repository}/${commit}/src/`;
    const files = new Map();
    const container = await downloader.fetchTextAsync(`${base}META-INF/container.xml`);
    files.set('META-INF/container.xml', new TextEncoder().encode(container));
    const packagePath = parseDocument(container).querySelector('rootfile')?.getAttribute('full-path');
    if (!packagePath || !SAFE_PATH.test(packagePath)) {
        throw new Error(`${repository}: container.xml names no usable package document`);
    }
    const opf = await downloader.fetchTextAsync(`${base}${packagePath}`);
    files.set(packagePath, new TextEncoder().encode(opf));
    const folder = packagePath.includes('/') ? packagePath.slice(0, packagePath.lastIndexOf('/') + 1) : '';
    const manifest = listManifest(opf);
    for (const item of manifest) {
        const path = `${folder}${item.href}`;
        if (!SAFE_PATH.test(path)) {
            throw new Error(`${repository}: unsafe manifest path ${item.href}`);
        }
        files.set(path, await downloader.fetchBytesAsync(`${base}${path}`));
    }
    const cover = manifest.find((item) => item.properties.split(/\s+/).includes('cover-image'));
    if (!cover) {
        throw new Error(`${repository}: the manifest has no cover-image`);
    }
    return {
        packaged: files,
        coverImage: { bytes: files.get(`${folder}${cover.href}`), mediaType: cover.mediaType },
    };
};

// Standard Ebooks keeps some illustrations as traced SVG of a megabyte or more
// each (Alice's Tenniel drawings make a 15 MB book), slow to download and to
// draw in a WebView. Those are swapped for JPEGs, and every reference to them
// in the package and the text is rewritten. `rasterizeAsync(bytes)` returns
// the JPEG bytes.
export const rasterizeLargeSvgsAsync = async (packaged, rasterizeAsync, { limit = 200 * 1024 } = {}) => {
    const renamed = new Map();
    for (const [path, bytes] of [...packaged.entries()]) {
        if (!path.endsWith('.svg') || bytes.byteLength <= limit || /(^|\/)titlepage\.svg$/.test(path)) {
            continue;
        }
        const jpg = path.replace(/\.svg$/, '.jpg');
        packaged.delete(path);
        packaged.set(jpg, await rasterizeAsync(bytes));
        renamed.set(path.slice(path.lastIndexOf('/') + 1), jpg.slice(jpg.lastIndexOf('/') + 1));
    }
    if (renamed.size === 0) {
        return 0;
    }
    for (const [path, bytes] of [...packaged.entries()]) {
        if (!/\.(xhtml|opf|ncx|css)$/.test(path)) {
            continue;
        }
        let text = new TextDecoder().decode(bytes);
        for (const [from, to] of renamed) {
            text = text.split(from).join(to);
        }
        if (path.endsWith('.opf')) {
            text = text.replace(/<item\s[^>]*?href="[^"]*\.jpg"[^>]*?>/g, (item) => item.replace('media-type="image/svg+xml"', 'media-type="image/jpeg"'));
        }
        packaged.set(path, new TextEncoder().encode(text));
    }
    dropStaleSvgProperties(packaged);
    return renamed.size;
};

// A content document that showed an SVG is declared with the "svg" property;
// once its SVG is a JPEG the declaration is wrong (EPUBCheck OPF-015).
const dropStaleSvgProperties = (packaged) => {
    const opfPath = [...packaged.keys()].find((path) => path.endsWith('.opf'));
    const folder = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
    const opf = new TextDecoder().decode(packaged.get(opfPath)).replace(/<item\s[^>]*?>/g, (item) => {
        const href = item.match(/href="([^"]*)"/)?.[1];
        if (!href || !/properties="[^"]*\bsvg\b/.test(item)) {
            return item;
        }
        const content = new TextDecoder().decode(packaged.get(`${folder}${decodeURIComponent(href)}`) ?? new Uint8Array());
        if (/<svg[\s>]|\.svg\b/.test(content)) {
            return item;
        }
        return item.replace(/\s*properties="([^"]*)"/, (whole, list) => {
            const rest = list.split(/\s+/).filter((token) => token !== 'svg' && token !== '');
            return rest.length === 0 ? '' : ` properties="${rest.join(' ')}"`;
        });
    });
    packaged.set(opfPath, new TextEncoder().encode(opf));
};

export const listManifest = (opf) => {
    const items = [];
    for (const match of opf.matchAll(/<item\s([^>]*?)\/?>/g)) {
        const attributes = Object.fromEntries([...match[1].matchAll(/([\w:-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
        if (attributes.href) {
            items.push({
                href: decodeURIComponent(attributes.href),
                mediaType: attributes['media-type'] ?? '',
                properties: attributes.properties ?? '',
            });
        }
    }
    return items;
};
