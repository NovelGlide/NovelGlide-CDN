// Which request paths the fonts Worker serves. It answers on a route,
// /fonts/*, of a host another Worker serves, and the bucket holds the files
// at its root. Anything else is a 404, so the Worker can never be asked for a
// key outside the bucket's layout:
//
//   /fonts/manifest.json       the fonts on offer, rewritten on each publish
//   /fonts/<id>.<sha256>.ttf   a font, named after its content, never changed
//   /fonts/<family>-OFL.txt    a font family's licence
//
// An id is a family and a weight, such as zen-maru-400.
import { FontRoute } from './font_route.ts';
import { RouteKind } from './route_kind.ts';

const NAME = '[a-z0-9]+(?:-[a-z0-9]+)*';
const FONT = new RegExp(`^${NAME}\\.[0-9a-f]{64}\\.ttf$`);
const LICENSE = new RegExp(`^${NAME}-OFL\\.txt$`);
const MANIFEST = 'manifest.json';
const PATH_PREFIX = '/fonts/';

// The manifest is short-lived so a new publish reaches the app within a
// minute; a font's name changes with its bytes, so it can be kept for good.
const MANIFEST_CACHE_CONTROL = 'private, max-age=60';
const FONT_CACHE_CONTROL = 'private, max-age=31536000, immutable';
const LICENSE_CACHE_CONTROL = 'private, max-age=86400';

export class RouteFinder {
    findRoute(pathname: string): FontRoute | null {
        if (!pathname.startsWith(PATH_PREFIX)) {
            return null;
        }
        const path = pathname.slice(PATH_PREFIX.length);
        if (path === MANIFEST) {
            return new FontRoute(RouteKind.Manifest, path, 'application/json', MANIFEST_CACHE_CONTROL);
        }
        if (FONT.test(path)) {
            return new FontRoute(RouteKind.Font, path, 'font/ttf', FONT_CACHE_CONTROL);
        }
        if (LICENSE.test(path)) {
            return new FontRoute(RouteKind.License, path, 'text/plain; charset=utf-8', LICENSE_CACHE_CONTROL);
        }
        return null;
    }
}

export const routeFinder = new RouteFinder();
