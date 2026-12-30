// Which request paths the dictionary Worker serves, on its own workers.dev
// address: the paths are the bucket's keys. Anything else is a 404, so the Worker can never be asked
// for a key outside the bucket's layout:
//
//   /manifest.json        the packs on offer, rewritten on each publish
//   /<pair>.<sha256>.db   a pack, named after its content, never changed
//   /<pair>.<shard>.<sha256>.db
//                         one shard of a pack cut by headword (the English
//                         packs); a shard is one to five of a–z and _
//
//   /reading-manifest.json
//                         the reading files on offer, rewritten on each publish
//   /<notation>.<sha256>.gz, /japanese-furigana.<sha256>.tar,
//   /<traditional|simplified>-chinese-words.<sha256>.tar
//                         a reading file or a word list, never changed
//
// A pair is two language tags, such as zh-Hant-en or ja-en.
import { DictionaryRoute } from './dictionary_route.ts';
import { RouteKind } from './route_kind.ts';

const LANGUAGE = '[a-z]{2,3}(?:-[A-Z][a-z]{3})?';
const PACK = new RegExp(`^${LANGUAGE}-${LANGUAGE}(?:\\.[a-z_]{1,5})?\\.[0-9a-f]{64}\\.db$`);
const READING = /^(?:(?:taiwan-zhuyin|hanyu-pinyin)\.[0-9a-f]{64}\.gz|(?:japanese-furigana|(?:traditional|simplified)-chinese-words)\.[0-9a-f]{64}\.tar)$/;
const MANIFEST = 'manifest.json';
const READING_MANIFEST = 'reading-manifest.json';

// A manifest is short-lived so a new publish reaches the app within a
// minute; a file's name changes with its bytes, so it can be kept for good.
const MANIFEST_CACHE_CONTROL = 'private, max-age=60';
const PACK_CACHE_CONTROL = 'private, max-age=31536000, immutable';

export class RouteFinder {
    findRoute(pathname: string): DictionaryRoute | null {
        const path = pathname.replace(/^\//, '');
        if (path === MANIFEST) {
            return new DictionaryRoute(RouteKind.Manifest, path, 'application/json', MANIFEST_CACHE_CONTROL);
        }
        if (PACK.test(path)) {
            return new DictionaryRoute(RouteKind.Pack, path, 'application/octet-stream', PACK_CACHE_CONTROL);
        }
        if (path === READING_MANIFEST) {
            return new DictionaryRoute(RouteKind.ReadingManifest, path, 'application/json', MANIFEST_CACHE_CONTROL);
        }
        if (READING.test(path)) {
            return new DictionaryRoute(RouteKind.Reading, path, 'application/octet-stream', PACK_CACHE_CONTROL);
        }
        return null;
    }
}

export const routeFinder = new RouteFinder();
