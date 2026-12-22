import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { deployConfigWriter } from '../scripts/write_deploy_config.mjs';
import { type DownloadDatabase, DownloadStatsSource } from '../src/download_stats_source.ts';
import { PopularStatsJob } from '../src/popular_stats_job.ts';

const NOW = Date.parse('2026-12-22T18:00:00Z');

type Request = Parameters<DownloadDatabase['query']>[0];

function sourceAnswering(data: Record<string, unknown>[], requests: Request[] = []) {
    return new DownloadStatsSource({
        query: (request) => {
            requests.push(request);
            return Promise.resolve({ data });
        },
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
        const requests: Request[] = [];
        const rows = [
            { language: 'ja', id: 'kokoro', downloads: '3' },
            { language: 'ja', id: 'rashomon', downloads: '12' },
            { language: 'ja', id: 'hana', downloads: 3 },
            { language: 'en', id: 'dracula', downloads: '1' },
        ];
        const { files, logs, error } = await runJobAsync(sourceAnswering(rows, requests));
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
        assert.deepEqual(requests[0].params, { since: '2026-11-22T18:00:00.000Z' });
        // The query reads the dataset the Worker is bound to.
        const { analytics_engine_datasets: datasets } = deployConfigWriter.readJsonc(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
        assert.ok(requests[0].query.includes(`FROM events.analyticsEngine.${datasets[0].dataset}\n`));
    });

    it('fails and keeps the old files when the counts cannot be read', async () => {
        const failing = [
            new DownloadStatsSource({ query: () => Promise.reject(new Error('table not found')) }),
            sourceAnswering([{ language: 'ja', id: 'kokoro', downloads: null }]),
            sourceAnswering([{ id: 'kokoro', downloads: 1 }]),
        ];
        for (const source of failing) {
            const { files, error } = await runJobAsync(source);
            assert.ok(error instanceof Error);
            assert.equal(files.size, 0);
        }
    });
});
