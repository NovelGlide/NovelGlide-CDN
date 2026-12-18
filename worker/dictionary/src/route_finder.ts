// Which request paths the dictionary Worker serves. It answers on a route,
// /dictionaries/*, of a host another Worker serves, and the bucket holds the
// files at its root. Anything else is a 404, so the Worker can never be asked
// for a key outside the bucket's layout:
//
//   /dictionaries/manifest.json        the packs on offer, rewritten on each publish
//   /dictionaries/<pair>.<sha256>.db   a pack, named after its content, never changed
//
// A pair is two language tags, such as zh-Hant-en or ja-en.
import { DictionaryRoute } from './dictionary_route.ts';
import { RouteKind } from './route_kind.ts';

const LANGUAGE = '[a-z]{2,3}(?:-[A-Z][a-z]{3})?';
const PACK = new RegExp(`^${LANGUAGE}-${LANGUAGE}\\.[0-9a-f]{64}\\.db$`);
const MANIFEST = 'manifest.json';
const PATH_PREFIX = '/dictionaries/';

// The manifest is short-lived so a new publish reaches the app within a
// minute; a pack's name changes with its bytes, so it can be kept for good.
const MANIFEST_CACHE_CONTROL = 'private, max-age=60';
const PACK_CACHE_CONTROL = 'private, max-age=31536000, immutable';

export class RouteFinder {
    findRoute(pathname: string): DictionaryRoute | null {
        if (!pathname.startsWith(PATH_PREFIX)) {
            return null;
        }
        const path = pathname.slice(PATH_PREFIX.length);
        if (path === MANIFEST) {
            return new DictionaryRoute(RouteKind.Manifest, path, 'application/json', MANIFEST_CACHE_CONTROL);
        }
        if (PACK.test(path)) {
            return new DictionaryRoute(RouteKind.Pack, path, 'application/octet-stream', PACK_CACHE_CONTROL);
        }
        return null;
    }
}

export const routeFinder = new RouteFinder();
