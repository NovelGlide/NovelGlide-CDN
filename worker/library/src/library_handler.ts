// Answers one request to the library: checks the route, checks App Check
// (logged only, until APP_CHECK_MODE is "enforce"), then serves the file from
// the private bucket, a search or the popular books. Each EPUB served is
// counted (DownloadRecorder).
//
// Nothing is kept in Cloudflare's cache: the Worker answers on its workers.dev
// address, where the Cache API does nothing, so every request reads R2 (or the
// search index the isolate keeps).
import { APP_CHECK_HEADER, type AppCheckVerifier } from '../../shared/src/app_check.ts';
import { BookRoute } from './book_route.ts';
import type { DownloadRecorder } from './download_recorder.ts';
import { feedWriter } from './feed_writer.ts';
import type { FileRoute } from './file_route.ts';
import type { Language } from './language.ts';
import { PopularRoute } from './popular_route.ts';
import { RouteKind } from './route_kind.ts';
import { BASE_PLACEHOLDER, type Route, routeFinder, WRITTEN_FEED_MAX_AGE, WRITTEN_FEED_TYPE } from './routes.ts';
import { librarySearch } from './search.ts';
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

export interface LibraryLogger {
    log(record: Record<string, string | number>): void;
}

// A search index read from the bucket is kept this long in the isolate.
const INDEX_TTL_MS = 5 * 60 * 1000;

export class LibraryHandler {
    private readonly _indexes = new Map<Language, { index: SearchIndex; loadedAt: number }>();

    constructor(
        private readonly _bucket: LibraryBucket,
        private readonly _appCheckVerifier: AppCheckVerifier,
        private readonly _appCheckMode: AppCheckMode,
        private readonly _logger: LibraryLogger,
        private readonly _downloadRecorder: DownloadRecorder,
        private readonly _now: () => number = Date.now,
    ) {}

    async handleAsync(request: Request): Promise<Response> {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
            return this.answer(405, 'Method not allowed', { allow: 'GET, HEAD' });
        }
        const url = new URL(request.url);
        const route = routeFinder.findRoute(url.pathname);
        if (!route) {
            return this.answer(404, 'Not found');
        }
        const appCheck = await this._appCheckVerifier.verifyAsync(request.headers.get(APP_CHECK_HEADER));
        const refused = this._appCheckMode === AppCheckMode.Enforce && !this._appCheckVerifier.isAccepted(appCheck);
        const response = refused ? this.answer(401, 'Unauthorized') : await this.serveAsync(route, url);
        // Never the query, the token or the address: the route kind, the
        // outcome and the status are enough to see how many requests fail.
        this._logger.log({ event: 'library_request', route: route.kind, appCheck, status: response.status });
        if (request.method === 'GET' && response.ok && route instanceof BookRoute) {
            this._downloadRecorder.recordDownload(route);
        }
        return request.method === 'HEAD' ? new Response(null, response) : response;
    }

    // The answers are `private`: shared caches must not keep what App Check
    // gated, while the app may keep its own copy for max-age.
    private serveAsync(route: Route, url: URL): Promise<Response> {
        if (route instanceof SearchRoute) {
            return this.searchAsync(route, url);
        }
        return route instanceof PopularRoute ? this.listPopularAsync(route, url.origin) : this.readFileAsync(route, url.origin);
    }

    private async readFileAsync(route: FileRoute, origin: string): Promise<Response> {
        const object = await this._bucket.get(route.key);
        if (!object) {
            return this.answer(404, 'Not found');
        }
        const headers = {
            'content-type': route.contentType,
            'cache-control': `private, max-age=${route.maxAgeSeconds}`,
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
        return this.answerFeed(librarySearch.writeResultsFeed(index, query, librarySearch.findBooks(index, query)), url.origin);
    }

    private async listPopularAsync(route: PopularRoute, origin: string): Promise<Response> {
        const index = await this.loadIndexAsync(route.language);
        if (!index?.popular) {
            return this.answer(404, 'Not found');
        }
        const feed = { name: 'popular', title: index.popular.title, self: 'popular.xml', books: index.listPopularBooks() };
        return this.answerFeed(feedWriter.writeFeed(index, feed), origin);
    }

    private answerFeed(feed: string, origin: string): Response {
        return new Response(feed.replaceAll(BASE_PLACEHOLDER, origin), {
            headers: { 'content-type': WRITTEN_FEED_TYPE, 'cache-control': `private, max-age=${WRITTEN_FEED_MAX_AGE}` },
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
}
