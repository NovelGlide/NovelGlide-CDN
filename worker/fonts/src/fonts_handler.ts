// Answers one request for a font file: checks the route, checks App Check
// (refusing a failed request only in enforce mode), then streams the file
// from the private bucket.
//
// Nothing is kept in Cloudflare's cache: a download is one R2 read, and a
// cached manifest would outlive a publish.
import { APP_CHECK_HEADER, type AppCheckVerifier } from '../../shared/src/app_check.ts';
import { AppCheckMode } from './app_check_mode.ts';
import { routeFinder } from './route_finder.ts';

export interface FontObject {
    readonly body: ReadableStream;
    readonly size: number;
    readonly httpEtag: string;
}

export interface FontBucket {
    get(key: string): Promise<FontObject | null>;
}

export interface FontLogger {
    log(record: Record<string, string | number>): void;
}

export class FontsHandler {
    constructor(
        private readonly _bucket: FontBucket,
        private readonly _appCheckVerifier: AppCheckVerifier,
        private readonly _appCheckMode: AppCheckMode,
        private readonly _logger: FontLogger,
    ) {}

    async handleAsync(request: Request): Promise<Response> {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
            return this.answer(405, 'Method not allowed', { allow: 'GET, HEAD' });
        }
        const route = routeFinder.findRoute(new URL(request.url).pathname);
        if (!route) {
            return this.answer(404, 'Not found');
        }
        const appCheck = await this._appCheckVerifier.verifyAsync(request.headers.get(APP_CHECK_HEADER));
        const isRefused = this._appCheckMode === AppCheckMode.Enforce && !this._appCheckVerifier.isAccepted(appCheck);
        const response = isRefused ? this.answer(401, 'Unauthorized') : await this.readFileAsync(route.key, route.contentType, route.cacheControl);
        // Never the token or the address: the route kind, the outcome and the
        // status are enough to see how many requests would fail if enforced.
        this._logger.log({ event: 'fonts_request', route: route.kind, appCheck, status: response.status });
        return request.method === 'HEAD' ? new Response(null, response) : response;
    }

    private async readFileAsync(key: string, contentType: string, cacheControl: string): Promise<Response> {
        const object = await this._bucket.get(key);
        if (!object) {
            return this.answer(404, 'Not found');
        }
        return new Response(object.body, {
            headers: {
                'content-type': contentType,
                'content-length': String(object.size),
                'cache-control': cacheControl,
                etag: object.httpEtag,
            },
        });
    }

    private answer(status: number, text: string, headers: Record<string, string> = {}): Response {
        return new Response(text, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...headers } });
    }
}
