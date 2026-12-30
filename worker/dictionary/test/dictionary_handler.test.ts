import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import { AppCheckResult, AppCheckVerifier } from '../../shared/src/app_check.ts';
import { DictionaryHandler } from '../src/dictionary_handler.ts';
import { FakeBucket } from './support/fake_bucket.ts';

const SHA = 'a'.repeat(64);
const PACK = `zh-Hant-en.${SHA}.db`;
const READING = `taiwan-zhuyin.${SHA}.gz`;
const JAPANESE_READING = `japanese-furigana.${SHA}.tar`;
const WORD_LISTS = [`traditional-chinese-words.${SHA}.tar`, `simplified-chinese-words.${SHA}.tar`];
const SHARD = `en-en.sa.${SHA}.db`;

class AnsweringVerifier extends AppCheckVerifier {
    constructor(private readonly _result: AppCheckResult) {
        super(undefined);
    }

    override verifyAsync(): Promise<AppCheckResult> {
        return Promise.resolve(this._result);
    }
}

describe('DictionaryHandler', () => {
    let bucket: FakeBucket;
    let logs: Record<string, string | number>[];

    function handler(result = AppCheckResult.Valid) { return new DictionaryHandler(bucket, new AnsweringVerifier(result), { log: (record) => logs.push(record) }); }

    function get(path: string, method = 'GET') { return new Request(`https://dictionary.example.workers.dev/${path}`, { method }); }

    beforeEach(() => {
        bucket = new FakeBucket({ 'manifest.json': '{"version":1}', [PACK]: 'SQLITE BYTES', [SHARD]: 'SHARD BYTES', 'reading-manifest.json': '{"version":1,"items":[]}', [READING]: 'GZIP BYTES', [JAPANESE_READING]: 'TAR BYTES', ...Object.fromEntries(WORD_LISTS.map((name) => [name, 'WORD BYTES'])) });
        logs = [];
    });

    it('serves the manifest with a short lifetime', async () => {
        const response = await handler().handleAsync(get('manifest.json'));
        assert.equal(response.status, 200);
        assert.equal(await response.text(), '{"version":1}');
        assert.equal(response.headers.get('content-type'), 'application/json');
        assert.equal(response.headers.get('cache-control'), 'private, max-age=60');
    });

    it('serves a pack as immutable, with its length and etag', async () => {
        const response = await handler().handleAsync(get(PACK));
        assert.equal(response.status, 200);
        assert.equal(await response.text(), 'SQLITE BYTES');
        assert.equal(response.headers.get('content-type'), 'application/octet-stream');
        assert.equal(response.headers.get('content-length'), '12');
        assert.equal(response.headers.get('etag'), '"etag"');
        assert.equal(response.headers.get('cache-control'), 'private, max-age=31536000, immutable');
    });

    it('serves a shard of a pack cut by headword, as immutable', async () => {
        const response = await handler().handleAsync(get(SHARD));
        assert.equal(response.status, 200);
        assert.equal(await response.text(), 'SHARD BYTES');
        assert.equal(response.headers.get('cache-control'), 'private, max-age=31536000, immutable');
    });

    it('serves the reading manifest and a reading file as it does those of the packs', async () => {
        const manifest = await handler().handleAsync(get('reading-manifest.json'));
        assert.equal(await manifest.text(), '{"version":1,"items":[]}');
        assert.equal(manifest.headers.get('cache-control'), 'private, max-age=60');
        const file = await handler().handleAsync(get(READING));
        assert.equal(await file.text(), 'GZIP BYTES');
        assert.equal(file.headers.get('content-type'), 'application/octet-stream');
        assert.equal(file.headers.get('content-encoding'), null);
        assert.equal(file.headers.get('cache-control'), 'private, max-age=31536000, immutable');
        assert.equal(await (await handler().handleAsync(get(JAPANESE_READING))).text(), 'TAR BYTES');
        for (const name of WORD_LISTS) {
            assert.equal(await (await handler().handleAsync(get(name))).text(), 'WORD BYTES');
        }
    });

    it('refuses a request without a valid App Check token, before reading the bucket', async () => {
        for (const result of [AppCheckResult.Missing, AppCheckResult.Invalid, AppCheckResult.Unconfigured]) {
            const response = await handler(result).handleAsync(get(PACK));
            assert.equal(response.status, 401);
            assert.equal(response.headers.get('cache-control'), 'no-store');
        }
        assert.deepEqual(bucket.reads, []);
    });

    it('serves when the App Check keys cannot be fetched', async () => {
        assert.equal((await handler(AppCheckResult.Unverifiable).handleAsync(get('manifest.json'))).status, 200);
    });

    it('404s paths outside the layout without reading the bucket', async () => {
        for (const path of ['', 'manifest.json.sig', 'dictionaries/manifest.json', '%2Fmanifest.json', `zh-Hant-en.${SHA}.db.tmp`, `..%2F${PACK}`, `a/${PACK}`, 'zh-Hant-en.abc.db', `ZH-en.${SHA}.db`, `en-en.SA.${SHA}.db`, `en-en.abcdef.${SHA}.db`, `en-en..${SHA}.db`, `en-en.s-a.${SHA}.db`, `bopomofo.${SHA}.gz`, 'taiwan-zhuyin.abc.gz', `taiwan-zhuyin.${SHA}.tar`, `japanese-furigana.${SHA}.gz`, `zh-Hant-en.${SHA}.gz`]) {
            assert.equal((await handler().handleAsync(get(path))).status, 404, path);
        }
        assert.deepEqual(bucket.reads, []);
    });

    it('404s a pack the bucket does not hold', async () => {
        assert.equal((await handler().handleAsync(get(`ja-en.${SHA}.db`))).status, 404);
    });

    it('answers HEAD without a body and 405s other methods', async () => {
        const head = await handler().handleAsync(get(PACK, 'HEAD'));
        assert.equal(head.status, 200);
        assert.equal(head.headers.get('content-length'), '12');
        assert.equal(await head.text(), '');
        const post = await handler().handleAsync(get(PACK, 'POST'));
        assert.equal(post.status, 405);
        assert.equal(post.headers.get('allow'), 'GET, HEAD');
    });

    it('logs the route, the App Check result and the status, nothing else', async () => {
        await handler(AppCheckResult.Missing).handleAsync(new Request(`https://dictionary.example.workers.dev/${PACK}`, { headers: { 'X-Firebase-AppCheck': 'secret' } }));
        assert.deepEqual(logs, [{ event: 'dictionary_request', route: 'pack', appCheck: 'missing', status: 401 }]);
    });
});
