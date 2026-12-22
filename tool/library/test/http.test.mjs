import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { Downloader } from '../lib/http.mjs';

describe('Downloader', () => {
    function downloader(statuses) {
        const calls = [];
        async function fetchFnAsync(url) {
            calls.push(url);
            return new Response('ok', { status: statuses[calls.length - 1] ?? 200, headers: { 'retry-after': '0' } });
        }
        return { calls, download: new Downloader({ pauseMs: 0, fetchFn: fetchFnAsync }) };
    }

    it('keeps trying longer after a 429 than after a server error', async () => {
        const limited = downloader(Array(8).fill(429));
        assert.equal(await limited.download.fetchTextAsync('https://example.org/a'), 'ok');
        assert.equal(limited.calls.length, 9);
        const broken = downloader(Array(8).fill(500));
        await assert.rejects(broken.download.fetchTextAsync('https://example.org/a'), /HTTP 500/);
        assert.equal(broken.calls.length, 4);
    });

    it('does not retry a missing page', async () => {
        const missing = downloader([404]);
        await assert.rejects(missing.download.fetchTextAsync('https://example.org/a'), /HTTP 404/);
        assert.equal(missing.calls.length, 1);
    });

    it('waits as long as the server asks, up to a minute', () => {
        const { findRateLimitWait } = Downloader.prototype;
        function wait(seconds, attempt) {
            return findRateLimitWait.call({ pauseMs: 1000 }, new Response('', { headers: { 'retry-after': seconds } }), attempt);
        }
        assert.equal(wait('1', 1), 5000);
        assert.equal(wait('30', 1), 30_000);
        assert.equal(wait('600', 1), 60_000);
    });
});
