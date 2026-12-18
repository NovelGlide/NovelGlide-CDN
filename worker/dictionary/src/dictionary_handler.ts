// Answers one request for a dictionary file: checks the route, refuses a
// request that fails App Check, then streams the file from the private bucket.
//
// Nothing is kept in Cloudflare's cache: a download is one R2 read, and a
// cached manifest would outlive a publish.
import { APP_CHECK_HEADER, type AppCheckVerifier } from '../../shared/src/app_check.ts';
import { routeFinder } from './route_finder.ts';

export interface DictionaryObject {
    readonly body: ReadableStream;
    readonly size: number;
    readonly httpEtag: string;
}

export interface DictionaryBucket {
    get(key: string): Promise<DictionaryObject | null>;
}

export interface DictionaryLogger {
    log(record: Record<string, string | number>): void;
}

export class DictionaryHandler {
    constructor(
        private readonly _bucket: DictionaryBucket,
        private readonly _appCheckVerifier: AppCheckVerifier,
        private readonly _logger: DictionaryLogger,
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
        const response = this._appCheckVerifier.isAccepted(appCheck) ? await this.readFileAsync(route.key, route.contentType, route.cacheControl) : this.answer(401, 'Unauthorized');
        // Never the token or the address: the route kind, the outcome and the
        // status are enough to see how many requests fail.
        this._logger.log({ event: 'dictionary_request', route: route.kind, appCheck, status: response.status });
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
