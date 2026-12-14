// Answers one request to the library: checks the route, checks App Check
// (logged only, until APP_CHECK_MODE is "enforce"), then serves the file from
// the private bucket or a search, through Cloudflare's cache so a popular file
// is read from R2 once per edge per max-age.
//
// The cache key is the path alone (plus the query for a search), so adding a
// random query string to dodge the cache gets the cached copy anyway.
import { APP_CHECK_HEADER, AppCheckResult, type AppCheckVerifier } from './app_check.ts';
import type { FileRoute } from './file_route.ts';
import type { Language } from './language.ts';
import { RouteKind } from './route_kind.ts';
import { BASE_PLACEHOLDER, routeFinder, SEARCH_MAX_AGE, SEARCH_TYPE } from './routes.ts';
import { librarySearch, MAX_QUERY_LENGTH } from './search.ts';
import { SearchIndex } from './search_index.ts';
import { SearchRoute } from './search_route.ts';

export enum AppCheckMode {
    Log = 'log',
    Enforce = 'enforce',
}

export interface LibraryObject {
    readonly body: ReadableStream;
    readonly size: number;
    readonly httpEtag: string;
    text(): Promise<string>;
}

export interface LibraryBucket {
    get(key: string): Promise<LibraryObject | null>;
}

export interface LibraryCache {
    match(request: Request): Promise<Response | undefined>;
    put(request: Request, response: Response): Promise<void>;
}

export interface LibraryLogger {
    log(record: Record<string, string | number>): void;
}

export interface WaitUntil {
    waitUntil(promise: Promise<unknown>): void;
}

// A search index read from the bucket is kept this long in the isolate.
const INDEX_TTL_MS = 5 * 60 * 1000;

export class LibraryHandler {
    private readonly _indexes = new Map<Language, { index: SearchIndex; loadedAt: number }>();

    constructor(
        private readonly _bucket: LibraryBucket,
        private readonly _cache: LibraryCache,
        private readonly _appCheckVerifier: AppCheckVerifier,
        private readonly _appCheckMode: AppCheckMode,
        private readonly _logger: LibraryLogger,
        private readonly _now: () => number = Date.now,
    ) {}

    async handleAsync(request: Request, context: WaitUntil): Promise<Response> {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
            return this.answer(405, 'Method not allowed', { allow: 'GET, HEAD' });
        }
        const url = new URL(request.url);
        const route = routeFinder.findRoute(url.pathname);
        if (!route) {
            return this.answer(404, 'Not found');
        }
        const appCheck = await this._appCheckVerifier.verifyAsync(request.headers.get(APP_CHECK_HEADER));
        const refused = this._appCheckMode === AppCheckMode.Enforce && appCheck !== AppCheckResult.Valid && appCheck !== AppCheckResult.Unverifiable;
        const response = refused ? this.answer(401, 'Unauthorized') : await this.serveAsync(route, url, context);
        // Never the query, the token or the address: the route kind, the
        // outcome and the status are enough to see how many requests fail.
        this._logger.log({ event: 'library_request', route: route.kind, appCheck, status: response.status });
        return request.method === 'HEAD' ? new Response(null, response) : response;
    }

    private async serveAsync(route: FileRoute | SearchRoute, url: URL, context: WaitUntil): Promise<Response> {
        const cacheKey = new Request(
            route instanceof SearchRoute
                ? `${url.origin}${url.pathname}?q=${encodeURIComponent((url.searchParams.get('q') ?? '').slice(0, MAX_QUERY_LENGTH))}`
                : `${url.origin}${url.pathname}`,
        );
        const cached = await this._cache.match(cacheKey);
        if (cached) {
            return this.toPrivate(cached);
        }
        const fresh = route instanceof SearchRoute ? await this.searchAsync(route, url) : await this.readFileAsync(route, url.origin);
        if (fresh.status === 200) {
            context.waitUntil(this._cache.put(cacheKey, fresh.clone()));
        }
        return this.toPrivate(fresh);
    }

    private async readFileAsync(route: FileRoute, origin: string): Promise<Response> {
        const object = await this._bucket.get(route.key);
        if (!object) {
            return this.answer(404, 'Not found');
        }
        const headers = {
            'content-type': route.contentType,
            'cache-control': `public, max-age=${route.maxAgeSeconds}`,
            etag: object.httpEtag,
        };
        if (route.kind === RouteKind.Feed) {
            return new Response((await object.text()).replaceAll(BASE_PLACEHOLDER, origin), { headers });
        }
        return new Response(object.body, { headers: { ...headers, 'content-length': String(object.size) } });
    }

    private async searchAsync(route: SearchRoute, url: URL): Promise<Response> {
        const index = await this.loadIndexAsync(route.language);
        if (!index) {
            return this.answer(404, 'Not found');
        }
        const query = url.searchParams.get('q') ?? '';
        const feed = librarySearch.writeResultsFeed(index, query, librarySearch.findBooks(index, query)).replaceAll(BASE_PLACEHOLDER, url.origin);
        return new Response(feed, {
            headers: { 'content-type': SEARCH_TYPE, 'cache-control': `public, max-age=${SEARCH_MAX_AGE}` },
        });
    }

    private async loadIndexAsync(language: Language): Promise<SearchIndex | null> {
        const kept = this._indexes.get(language);
        if (kept && this._now() - kept.loadedAt < INDEX_TTL_MS) {
            return kept.index;
        }
        const object = await this._bucket.get(`search/${language}.json`);
        if (!object) {
            return null;
        }
        const index = SearchIndex.fromJson(JSON.parse(await object.text()));
        this._indexes.set(language, { index, loadedAt: this._now() });
        return index;
    }

    private answer(status: number, text: string, headers: Record<string, string> = {}): Response {
        return new Response(text, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...headers } });
    }

    // Shared caches outside Cloudflare must not keep what App Check gated;
    // the app may keep its own copy for the same time.
    private toPrivate(response: Response): Response {
        const copy = new Response(response.body, response);
        const cacheControl = copy.headers.get('cache-control') ?? '';
        if (cacheControl.startsWith('public')) {
            copy.headers.set('cache-control', cacheControl.replace('public', 'private'));
        }
        return copy;
    }
}
