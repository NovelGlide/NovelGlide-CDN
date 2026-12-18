import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import { AppCheckResult, AppCheckVerifier } from '../../shared/src/app_check.ts';
import { AppCheckMode } from '../src/app_check_mode.ts';
import { FontsHandler } from '../src/fonts_handler.ts';
import { FakeBucket } from './support/fake_bucket.ts';

const SHA = 'a'.repeat(64);
const FONT = `zen-maru-400.${SHA}.ttf`;
const LICENSE = 'zen-maru-OFL.txt';

class AnsweringVerifier extends AppCheckVerifier {
    constructor(private readonly _result: AppCheckResult) {
        super(undefined);
    }

    override verifyAsync(): Promise<AppCheckResult> {
        return Promise.resolve(this._result);
    }
}

describe('FontsHandler', () => {
    let bucket: FakeBucket;
    let logs: Record<string, string | number>[];

    function handler(result = AppCheckResult.Valid, mode = AppCheckMode.Log) { return new FontsHandler(bucket, new AnsweringVerifier(result), mode, { log: (record) => logs.push(record) }); }

    function get(path: string, method = 'GET') { return new Request(`https://fonts.example/${path}`, { method }); }

    beforeEach(() => {
        bucket = new FakeBucket({ 'manifest.json': '{"version":1}', [FONT]: 'TTF BYTES', [LICENSE]: 'OFL' });
        logs = [];
    });

    it('serves the manifest with a short lifetime', async () => {
        const response = await handler().handleAsync(get('manifest.json'));
        assert.equal(response.status, 200);
        assert.equal(await response.text(), '{"version":1}');
        assert.equal(response.headers.get('content-type'), 'application/json');
        assert.equal(response.headers.get('cache-control'), 'private, max-age=60');
    });

    it('serves a font as immutable, with its length and etag', async () => {
        const response = await handler().handleAsync(get(FONT));
        assert.equal(response.status, 200);
        assert.equal(await response.text(), 'TTF BYTES');
        assert.equal(response.headers.get('content-type'), 'font/ttf');
        assert.equal(response.headers.get('content-length'), '9');
        assert.equal(response.headers.get('etag'), '"etag"');
        assert.equal(response.headers.get('cache-control'), 'private, max-age=31536000, immutable');
    });

    it('serves a licence as text', async () => {
        const response = await handler().handleAsync(get(LICENSE));
        assert.equal(response.status, 200);
        assert.equal(await response.text(), 'OFL');
        assert.equal(response.headers.get('content-type'), 'text/plain; charset=utf-8');
    });

    it('in log mode serves a request that fails App Check, and logs the result', async () => {
        for (const result of [AppCheckResult.Missing, AppCheckResult.Invalid, AppCheckResult.Unconfigured]) {
            assert.equal((await handler(result).handleAsync(get(FONT))).status, 200, result);
        }
        assert.deepEqual(
            logs.map((record) => record.appCheck),
            [AppCheckResult.Missing, AppCheckResult.Invalid, AppCheckResult.Unconfigured],
        );
        assert.deepEqual(logs[0], { event: 'fonts_request', route: 'font', appCheck: 'missing', status: 200 });
    });

    it('in enforce mode refuses a request that fails App Check, before reading the bucket', async () => {
        for (const result of [AppCheckResult.Missing, AppCheckResult.Invalid, AppCheckResult.Unconfigured]) {
            const response = await handler(result, AppCheckMode.Enforce).handleAsync(get(FONT));
            assert.equal(response.status, 401);
            assert.equal(response.headers.get('cache-control'), 'no-store');
        }
        assert.deepEqual(bucket.reads, []);
    });

    it('in enforce mode serves a valid token, and when the App Check keys cannot be fetched', async () => {
        for (const result of [AppCheckResult.Valid, AppCheckResult.Unverifiable]) {
            assert.equal((await handler(result, AppCheckMode.Enforce).handleAsync(get(FONT))).status, 200, result);
        }
    });

    it('404s paths outside the layout without reading the bucket', async () => {
        for (const path of ['', 'manifest.json.sig', 'fonts/manifest.json', '/manifest.json', '%2Fmanifest.json', `${FONT}.tmp`, `..%2F${FONT}`, `a/${FONT}`, 'zen-maru-400.abc.ttf', `Zen-maru-400.${SHA}.ttf`, `zen-maru-400.${SHA}.otf`, 'OFL.txt', 'zen-maru-OFL.md']) {
            assert.equal((await handler().handleAsync(get(path))).status, 404, path);
        }
        assert.deepEqual(bucket.reads, []);
    });

    it('404s a file under a folder, such as the old /fonts/ prefix', async () => {
        for (const url of ['https://fonts.example/fonts/manifest.json', `https://fonts.example/fonts/${FONT}`, 'https://fonts.example/fonts/zen-maru-OFL.txt']) {
            assert.equal((await handler().handleAsync(new Request(url))).status, 404, url);
        }
        assert.deepEqual(bucket.reads, []);
    });

    it('404s a font the bucket does not hold', async () => {
        assert.equal((await handler().handleAsync(get(`chiron-400.${SHA}.ttf`))).status, 404);
    });

    it('answers HEAD with the headers and no body', async () => {
        const response = await handler().handleAsync(get(FONT, 'HEAD'));
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('content-length'), '9');
        assert.equal(await response.text(), '');
    });

    it('refuses other methods', async () => {
        const response = await handler().handleAsync(get(FONT, 'POST'));
        assert.equal(response.status, 405);
        assert.equal(response.headers.get('allow'), 'GET, HEAD');
    });
});
