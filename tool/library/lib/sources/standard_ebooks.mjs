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
import { LibraryBuildError } from '../library_build_error.mjs';
import { xhtmlWriter } from '../xhtml.mjs';

const RAW = 'https://raw.githubusercontent.com/standardebooks';
const COMMIT = /^[0-9a-f]{40}$/;
const SAFE_PATH = /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._\/-]+$/;

export class StandardEbooksSource {
    async readStandardEbooksAsync(edition, downloader) {
        const { repository, commit } = edition.book.source;
        if (!/^[a-z0-9-]+_[a-z0-9-]+$/.test(repository ?? '') || !COMMIT.test(commit ?? '')) {
            throw new LibraryBuildError(`${edition.book.id}: source needs a Standard Ebooks repository and a 40-hex commit`);
        }
        const base = `${RAW}/${repository}/${commit}/src/`;
        const files = new Map();
        const packagePath = await this.readContainerAsync(base, repository, files, downloader);
        const opf = await downloader.fetchTextAsync(`${base}${packagePath}`);
        files.set(packagePath, new TextEncoder().encode(opf));
        const folder = this.findFolder(packagePath);
        const manifest = this.listManifest(opf);
        for (const item of manifest) {
            const path = `${folder}${item.href}`;
            if (!SAFE_PATH.test(path)) {
                throw new LibraryBuildError(`${repository}: unsafe manifest path ${item.href}`);
            }
            files.set(path, await downloader.fetchBytesAsync(`${base}${path}`));
        }
        const cover = manifest.find((item) => item.properties.split(/\s+/).includes('cover-image'));
        if (!cover) {
            throw new LibraryBuildError(`${repository}: the manifest has no cover-image`);
        }
        return {
            packaged: files,
            coverImage: { bytes: files.get(`${folder}${cover.href}`), mediaType: cover.mediaType },
        };
    }

    // Reads container.xml into `files` and returns the package document's path.
    async readContainerAsync(base, repository, files, downloader) {
        const container = await downloader.fetchTextAsync(`${base}META-INF/container.xml`);
        files.set('META-INF/container.xml', new TextEncoder().encode(container));
        const packagePath = xhtmlWriter.parseDocument(container).querySelector('rootfile')?.getAttribute('full-path');
        if (!packagePath || !SAFE_PATH.test(packagePath)) {
            throw new LibraryBuildError(`${repository}: container.xml names no usable package document`);
        }
        return packagePath;
    }

    // The folder of `path`, with its trailing slash, or '' at the root.
    findFolder(path) {
        return path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '';
    }

    // Standard Ebooks keeps some illustrations as traced SVG of a megabyte or more
    // each (Alice's Tenniel drawings make a 15 MB book), slow to download and to
    // draw in a WebView. Those are swapped for JPEGs, and every reference to them
    // in the package and the text is rewritten. `rasterizeAsync(bytes)` returns
    // the JPEG bytes.
    async rasterizeLargeSvgsAsync(packaged, rasterizeAsync, { limit = 200 * 1024 } = {}) {
        const renamed = new Map();
        for (const [path, bytes] of [...packaged.entries()]) {
            if (this.isLargeIllustration(path, bytes, limit)) {
                const jpg = path.replace(/\.svg$/, '.jpg');
                packaged.delete(path);
                packaged.set(jpg, await rasterizeAsync(bytes));
                renamed.set(path.slice(path.lastIndexOf('/') + 1), jpg.slice(jpg.lastIndexOf('/') + 1));
            }
        }
        if (renamed.size === 0) {
            return 0;
        }
        for (const [path, bytes] of [...packaged.entries()]) {
            if (/\.(xhtml|opf|ncx|css)$/.test(path)) {
                packaged.set(path, new TextEncoder().encode(this.renameReferences(path, new TextDecoder().decode(bytes), renamed)));
            }
        }
        this.dropStaleSvgProperties(packaged);
        return renamed.size;
    }

    isLargeIllustration(path, bytes, limit) {
        return path.endsWith('.svg') && bytes.byteLength > limit && !/(^|\/)titlepage\.svg$/.test(path);
    }

    // Points every reference to a renamed SVG at its JPEG, and in the package
    // document gives the JPEG its media type.
    renameReferences(path, text, renamed) {
        let result = text;
        for (const [from, to] of renamed) {
            result = result.split(from).join(to);
        }
        if (path.endsWith('.opf')) {
            result = result.replace(/<item\s[^>]*?href="[^"]*\.jpg"[^>]*?>/g, (item) => item.replace('media-type="image/svg+xml"', 'media-type="image/jpeg"'));
        }
        return result;
    }

    // A content document that showed an SVG is declared with the "svg" property;
    // once its SVG is a JPEG the declaration is wrong (EPUBCheck OPF-015).
    dropStaleSvgProperties(packaged) {
        const opfPath = [...packaged.keys()].find((path) => path.endsWith('.opf'));
        const folder = this.findFolder(opfPath);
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
    }

    listManifest(opf) {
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
    }
}

export const standardEbooksSource = new StandardEbooksSource();
