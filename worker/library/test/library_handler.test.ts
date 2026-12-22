import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import { AppCheckResult, AppCheckVerifier } from '../../shared/src/app_check.ts';
import { DownloadRecorder } from '../src/download_recorder.ts';
import { AppCheckMode, LibraryHandler } from '../src/library_handler.ts';
import { FakeBucket } from './support/fake_bucket.ts';

class AnsweringVerifier extends AppCheckVerifier {
    constructor(private readonly _result: AppCheckResult) {
        super(undefined);
    }

    override verifyAsync(): Promise<AppCheckResult> {
        return Promise.resolve(this._result);
    }
}

function verifierAnswering(result: AppCheckResult) { return new AnsweringVerifier(result); }

const FILES = {
    'opds/ja/index.xml': '<feed><link href="{{LIBRARY_BASE}}/books/ja/rashomon.epub"/></feed>',
    'books/ja/rashomon.epub': 'EPUB BYTES',
    'search/ja.json': JSON.stringify({
        version: 1,
        language: 'ja',
        title: '検索結果',
        updated: '2026-12-14T00:00:00Z',
        popular: { title: '人気の本', ids: ['kokoro', 'gone', 'rashomon'] },
        books: [{ id: 'rashomon', text: '羅生門 らしょうもん 芥川龍之介', entry: '<entry><id>urn:x:rashomon</id><link href="{{LIBRARY_BASE}}/books/ja/rashomon.epub"/></entry>' }, { id: 'kokoro', text: 'こころ', entry: '<entry><id>urn:x:kokoro</id></entry>' }],
    }),
    'search/en.json': JSON.stringify({ version: 1, language: 'en', title: 'Search results', updated: '2026-12-14T00:00:00Z', books: [] }),
};

describe('LibraryHandler', () => {
    let bucket: FakeBucket;
    let logs: Record<string, string | number>[];
    let dataPoints: { blobs: string[]; indexes: string[] }[];

    function handler(result = AppCheckResult.Valid, mode = AppCheckMode.Log) { return new LibraryHandler(bucket, verifierAnswering(result), mode, { log: (record) => logs.push(record) }, new DownloadRecorder({ writeDataPoint: (point) => dataPoints.push(point) })); }

    beforeEach(() => {
        bucket = new FakeBucket(FILES);
        logs = [];
        dataPoints = [];
    });

    it('serves a feed with the request origin in its links', async () => {
        const response = await handler().handleAsync(new Request('https://library.example/opds/ja/index.xml'));
        assert.equal(response.status, 200);
        assert.match(response.headers.get('content-type')!, /^application\/atom\+xml/);
        assert.equal(await response.text(), '<feed><link href="https://library.example/books/ja/rashomon.epub"/></feed>');
        assert.match(response.headers.get('cache-control')!, /^private/);
    });

    it('serves a book, read from the bucket on every request', async () => {
        const first = await handler().handleAsync(new Request('https://library.example/books/ja/rashomon.epub'));
        assert.equal(await first.text(), 'EPUB BYTES');
        assert.equal(first.headers.get('content-type'), 'application/epub+zip');
        assert.equal(first.headers.get('cache-control'), 'private, max-age=86400');
        await handler().handleAsync(new Request('https://library.example/books/ja/rashomon.epub'));
        assert.deepEqual(bucket.reads, ['books/ja/rashomon.epub', 'books/ja/rashomon.epub']);
    });

    it('answers a search with matching entries', async () => {
        const response = await handler().handleAsync(new Request('https://library.example/opds/ja/search?q=%E8%8A%A5%E5%B7%9D'));
        const feed = await response.text();
        assert.equal(response.status, 200);
        assert.match(feed, /urn:x:rashomon/);
        assert.match(feed, /https:\/\/library\.example\/books\/ja\/rashomon\.epub/);
        const none = await (await handler().handleAsync(new Request('https://library.example/opds/ja/search?q=zzz'))).text();
        assert.doesNotMatch(none, /urn:x:rashomon/);
    });

    it('lists the popular books in their order, without one the library no longer has', async () => {
        const response = await handler().handleAsync(new Request('https://library.example/opds/ja/popular.xml'));
        const feed = await response.text();
        assert.equal(response.status, 200);
        assert.match(response.headers.get('content-type')!, /^application\/atom\+xml/);
        assert.match(feed, /<title>人気の本<\/title>/);
        assert.match(feed, /rel="self" href="https:\/\/library\.example\/opds\/ja\/popular\.xml"/);
        assert.deepEqual(feed.match(/urn:x:[a-z]+/g), ['urn:x:kokoro', 'urn:x:rashomon']);
        assert.match(feed, /https:\/\/library\.example\/books\/ja\/rashomon\.epub/);
    });

    it('404s the popular books of a language with no list or no index', async () => {
        assert.equal((await handler().handleAsync(new Request('https://library.example/opds/en/popular.xml'))).status, 404);
        assert.equal((await handler().handleAsync(new Request('https://library.example/opds/zh-Hant/popular.xml'))).status, 404);
    });

    it('counts each EPUB served, by language and id only', async () => {
        await handler().handleAsync(new Request('https://library.example/books/ja/rashomon.epub'));
        assert.deepEqual(dataPoints, [{ blobs: ['ja', 'rashomon'], indexes: ['ja/rashomon'] }]);
    });

    it('counts nothing else: a feed, a missing book, a HEAD or a refused request', async () => {
        const book = 'https://library.example/books/ja/rashomon.epub';
        await handler().handleAsync(new Request('https://library.example/opds/ja/index.xml'));
        await handler().handleAsync(new Request('https://library.example/books/ja/nothing.epub'));
        await handler().handleAsync(new Request(book, { method: 'HEAD' }));
        await handler(AppCheckResult.Invalid, AppCheckMode.Enforce).handleAsync(new Request(book));
        assert.deepEqual(dataPoints, []);
    });

    it('404s unknown paths and missing files, 405s other methods', async () => {
        assert.equal((await handler().handleAsync(new Request('https://library.example/search/ja.json'))).status, 404);
        assert.equal((await handler().handleAsync(new Request('https://library.example/books/ja/nothing.epub'))).status, 404);
        assert.equal((await handler().handleAsync(new Request('https://library.example/books/ja/rashomon.epub', { method: 'POST' }))).status, 405);
    });

    it('answers HEAD without a body', async () => {
        const response = await handler().handleAsync(new Request('https://library.example/books/ja/rashomon.epub', { method: 'HEAD' }));
        assert.equal(response.status, 200);
        assert.equal(await response.text(), '');
    });

    it('logs App Check failures but serves them in log mode', async () => {
        const response = await handler(AppCheckResult.Missing).handleAsync(new Request('https://library.example/opds/ja/index.xml'));
        assert.equal(response.status, 200);
        assert.deepEqual(logs, [{ event: 'library_request', route: 'feed', appCheck: 'missing', status: 200 }]);
    });

    it('refuses a bad token in enforce mode, but not when the keys could not be fetched', async () => {
        assert.equal((await handler(AppCheckResult.Invalid, AppCheckMode.Enforce).handleAsync(new Request('https://library.example/opds/ja/index.xml'))).status, 401);
        assert.equal((await handler(AppCheckResult.Unverifiable, AppCheckMode.Enforce).handleAsync(new Request('https://library.example/opds/ja/index.xml'))).status, 200);
        assert.deepEqual(bucket.reads, ['opds/ja/index.xml']);
    });
});
