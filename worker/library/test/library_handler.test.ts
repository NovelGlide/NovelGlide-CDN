import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import { AppCheckResult, type AppCheckVerifier } from '../src/app_check.ts';
import { AppCheckMode, type LibraryBucket, type LibraryCache, LibraryHandler, type LibraryObject } from '../src/library_handler.ts';

class FakeObject implements LibraryObject {
    constructor(private readonly _text: string) {}

    get body(): ReadableStream {
        return new Response(this._text).body!;
    }

    get size(): number {
        return new TextEncoder().encode(this._text).byteLength;
    }

    readonly httpEtag = '"etag"';

    async text(): Promise<string> {
        return this._text;
    }
}

class FakeBucket implements LibraryBucket {
    readonly reads: string[] = [];

    constructor(private readonly _files: Record<string, string>) {}

    async get(key: string): Promise<LibraryObject | null> {
        this.reads.push(key);
        return key in this._files ? new FakeObject(this._files[key]) : null;
    }
}

class FakeCache implements LibraryCache {
    readonly entries = new Map<string, Response>();

    async match(request: Request): Promise<Response | undefined> {
        return this.entries.get(request.url)?.clone();
    }

    async put(request: Request, response: Response): Promise<void> {
        this.entries.set(request.url, response);
    }
}

const verifierAnswering = (result: AppCheckResult) => ({ verifyAsync: async () => result }) as unknown as AppCheckVerifier;

const FILES = {
    'opds/ja/index.xml': '<feed><link href="{{LIBRARY_BASE}}/books/ja/rashomon.epub"/></feed>',
    'books/ja/rashomon.epub': 'EPUB BYTES',
    'search/ja.json': JSON.stringify({
        version: 1,
        language: 'ja',
        title: '検索結果',
        updated: '2026-12-14T00:00:00Z',
        books: [{ id: 'rashomon', text: '羅生門 らしょうもん 芥川龍之介', entry: '<entry><id>urn:x:rashomon</id><link href="{{LIBRARY_BASE}}/books/ja/rashomon.epub"/></entry>' }],
    }),
};

describe('LibraryHandler', () => {
    let bucket: FakeBucket;
    let cache: FakeCache;
    let logs: Record<string, string | number>[];
    let pending: Promise<unknown>[];
    const context = { waitUntil: (promise: Promise<unknown>) => pending.push(promise) };

    const handler = (result = AppCheckResult.Valid, mode = AppCheckMode.Log) =>
        new LibraryHandler(bucket, cache, verifierAnswering(result), mode, { log: (record) => logs.push(record) });

    beforeEach(() => {
        bucket = new FakeBucket(FILES);
        cache = new FakeCache();
        logs = [];
        pending = [];
    });

    it('serves a feed with the request origin in its links', async () => {
        const response = await handler().handleAsync(new Request('https://library.example/opds/ja/index.xml'), context);
        assert.equal(response.status, 200);
        assert.match(response.headers.get('content-type')!, /^application\/atom\+xml/);
        assert.equal(await response.text(), '<feed><link href="https://library.example/books/ja/rashomon.epub"/></feed>');
        assert.match(response.headers.get('cache-control')!, /^private/);
    });

    it('serves a book and caches it under its path alone', async () => {
        const first = await handler().handleAsync(new Request('https://library.example/books/ja/rashomon.epub?x=1'), context);
        assert.equal(await first.text(), 'EPUB BYTES');
        assert.equal(first.headers.get('content-type'), 'application/epub+zip');
        await Promise.all(pending);
        assert.ok(cache.entries.has('https://library.example/books/ja/rashomon.epub'));
        const second = await handler().handleAsync(new Request('https://library.example/books/ja/rashomon.epub?y=2'), context);
        assert.equal(await second.text(), 'EPUB BYTES');
        assert.deepEqual(bucket.reads, ['books/ja/rashomon.epub']);
    });

    it('answers a search with matching entries', async () => {
        const response = await handler().handleAsync(new Request('https://library.example/opds/ja/search?q=%E8%8A%A5%E5%B7%9D'), context);
        const feed = await response.text();
        assert.equal(response.status, 200);
        assert.match(feed, /urn:x:rashomon/);
        assert.match(feed, /https:\/\/library\.example\/books\/ja\/rashomon\.epub/);
        const none = await (await handler().handleAsync(new Request('https://library.example/opds/ja/search?q=zzz'), context)).text();
        assert.doesNotMatch(none, /urn:x:rashomon/);
    });

    it('404s unknown paths and missing files, 405s other methods', async () => {
        assert.equal((await handler().handleAsync(new Request('https://library.example/search/ja.json'), context)).status, 404);
        assert.equal((await handler().handleAsync(new Request('https://library.example/books/ja/nothing.epub'), context)).status, 404);
        assert.equal((await handler().handleAsync(new Request('https://library.example/books/ja/rashomon.epub', { method: 'POST' }), context)).status, 405);
    });

    it('answers HEAD without a body', async () => {
        const response = await handler().handleAsync(new Request('https://library.example/books/ja/rashomon.epub', { method: 'HEAD' }), context);
        assert.equal(response.status, 200);
        assert.equal(await response.text(), '');
    });

    it('logs App Check failures but serves them in log mode', async () => {
        const response = await handler(AppCheckResult.Missing).handleAsync(new Request('https://library.example/opds/ja/index.xml'), context);
        assert.equal(response.status, 200);
        assert.deepEqual(logs, [{ event: 'library_request', route: 'feed', appCheck: 'missing', status: 200 }]);
    });

    it('refuses a bad token in enforce mode, but not when the keys could not be fetched', async () => {
        assert.equal((await handler(AppCheckResult.Invalid, AppCheckMode.Enforce).handleAsync(new Request('https://library.example/opds/ja/index.xml'), context)).status, 401);
        assert.equal((await handler(AppCheckResult.Unverifiable, AppCheckMode.Enforce).handleAsync(new Request('https://library.example/opds/ja/index.xml'), context)).status, 200);
        assert.deepEqual(bucket.reads, ['opds/ja/index.xml']);
    });
});
