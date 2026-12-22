import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { deployConfigWriter } from '../scripts/write_deploy_config.mjs';
import { DownloadStatsSource } from '../src/download_stats_source.ts';
import { PopularStatsJob } from '../src/popular_stats_job.ts';

const NOW = Date.parse('2026-12-22T18:00:00Z');

function sourceAnswering(answer: () => Response, requests: { url: string; init: RequestInit }[] = []) {
    return new DownloadStatsSource('account', 'token', (url, init) => {
        requests.push({ url, init });
        return Promise.resolve(answer());
    });
}

async function runJobAsync(source: DownloadStatsSource) {
    const files = new Map<string, unknown>();
    const logs: Record<string, string | number>[] = [];
    const bucket = { put: (key: string, value: string) => Promise.resolve(files.set(key, JSON.parse(value))) };
    let error: unknown;
    try {
        await new PopularStatsJob(source, bucket, { log: (record) => logs.push(record) }, () => NOW).runAsync();
    } catch (caught) {
        error = caught;
    }
    return { files, logs, error };
}

describe('PopularStatsJob', () => {
    it("ranks each language's books by the last 30 days' downloads", async () => {
        const requests: { url: string; init: RequestInit }[] = [];
        const rows = [
            { language: 'ja', id: 'kokoro', downloads: '3' },
            { language: 'ja', id: 'rashomon', downloads: '12' },
            { language: 'ja', id: 'hana', downloads: 3 },
            { language: 'en', id: 'dracula', downloads: '1' },
        ];
        const { files, logs, error } = await runJobAsync(sourceAnswering(() => Response.json({ data: rows }), requests));
        assert.equal(error, undefined);
        assert.deepEqual([...files.keys()], ['stats/popular-ja.json', 'stats/popular-zh-Hant.json', 'stats/popular-zh-Hans.json', 'stats/popular-en.json']);
        assert.deepEqual(files.get('stats/popular-ja.json'), {
            version: 1,
            language: 'ja',
            updated: '2026-12-22T18:00:00.000Z',
            days: 30,
            downloads: 18,
            books: [
                { id: 'rashomon', downloads: 12 },
                { id: 'hana', downloads: 3 },
                { id: 'kokoro', downloads: 3 },
            ],
        });
        assert.deepEqual((files.get('stats/popular-zh-Hant.json') as { books: unknown }).books, []);
        assert.deepEqual(logs[0], { event: 'library_popular_stats', language: 'ja', books: 3, downloads: 18 });

        assert.equal(requests.length, 1);
        assert.equal(requests[0].url, 'https://api.cloudflare.com/client/v4/accounts/account/analytics_engine/sql');
        assert.deepEqual(requests[0].init.headers, { authorization: 'Bearer token' });
        // The query reads the dataset the Worker is bound to.
        const { analytics_engine_datasets: datasets } = deployConfigWriter.readJsonc(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
        assert.ok((requests[0].init.body as string).includes(`FROM ${datasets[0].dataset}\n`));
        assert.match(requests[0].init.body as string, /SUM\(_sample_interval\)[\s\S]*INTERVAL '30' DAY/);
    });

    it('says why Analytics Engine refused the query', async () => {
        const { error } = await runJobAsync(sourceAnswering(() => new Response('unknown table', { status: 422 })));
        assert.match((error as Error).message, /422: unknown table/);
    });

    it('fails and keeps the old files when the counts cannot be read', async () => {
        const failing = [
            sourceAnswering(() => new Response('no', { status: 403 })),
            sourceAnswering(() => Response.json({ rows: 0 })),
            sourceAnswering(() => Response.json({ data: [{ language: 'ja', id: 'kokoro', downloads: null }] })),
            new DownloadStatsSource(undefined, undefined, () => assert.fail('must not ask without a token')),
        ];
        for (const source of failing) {
            const { files, error } = await runJobAsync(source);
            assert.equal((error as Error).name, 'DownloadStatsError');
            assert.equal(files.size, 0);
        }
    });
});
