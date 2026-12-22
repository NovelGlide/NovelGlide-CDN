// Entry point of the library Worker. It answers on its workers.dev address and
// counts the downloads once a day (the cron trigger in wrangler.jsonc).
// The bucket binding, FIREBASE_PROJECT_NUMBER and CLOUDFLARE_ACCOUNT_ID are set
// when it is deployed (scripts/write_deploy_config.mjs), and ANALYTICS_API_TOKEN
// is a Worker secret, so this repository names none of them.
import { WorkerEntrypoint } from 'cloudflare:workers';

import { AppCheckVerifier } from '../../shared/src/app_check.ts';
import { type DownloadDataset, DownloadRecorder } from './download_recorder.ts';
import { DownloadStatsSource } from './download_stats_source.ts';
import { AppCheckMode, type LibraryBucket, LibraryHandler } from './library_handler.ts';
import { PopularStatsJob, type StatsBucket } from './popular_stats_job.ts';

interface Env {
    LIBRARY_BUCKET: LibraryBucket & StatsBucket;
    BOOK_DOWNLOADS: DownloadDataset;
    FIREBASE_PROJECT_NUMBER?: string;
    APP_CHECK_MODE?: string;
    CLOUDFLARE_ACCOUNT_ID?: string;
    ANALYTICS_API_TOKEN?: string;
}

export default class LibraryWorker extends WorkerEntrypoint<Env> {
    // One handler per isolate, so its search indexes and App Check keys are
    // kept between requests (the runtime builds an entrypoint per request).
    private static _handler: LibraryHandler | undefined;

    fetch(request: Request): Promise<Response> {
        LibraryWorker._handler ??= this.createHandler();
        return this.answerAsync(LibraryWorker._handler, request);
    }

    // A failure is thrown, so the run shows as failed; yesterday's files stay.
    scheduled(): Promise<void> {
        return new PopularStatsJob(
            new DownloadStatsSource(this.env.CLOUDFLARE_ACCOUNT_ID, this.env.ANALYTICS_API_TOKEN),
            this.env.LIBRARY_BUCKET,
            { log: (record) => console.log(JSON.stringify(record)) },
        ).runAsync();
    }

    private createHandler(): LibraryHandler {
        return new LibraryHandler(
            this.env.LIBRARY_BUCKET,
            new AppCheckVerifier(this.env.FIREBASE_PROJECT_NUMBER),
            this.env.APP_CHECK_MODE === AppCheckMode.Enforce ? AppCheckMode.Enforce : AppCheckMode.Log,
            { log: (record) => console.log(JSON.stringify(record)) },
            new DownloadRecorder(this.env.BOOK_DOWNLOADS),
        );
    }

    private async answerAsync(libraryHandler: LibraryHandler, request: Request): Promise<Response> {
        try {
            return await libraryHandler.handleAsync(request);
        } catch (error) {
            console.error(JSON.stringify({ event: 'library_error', message: error instanceof Error ? error.message : 'unknown' }));
            return new Response('Something went wrong', { status: 500, headers: { 'cache-control': 'no-store' } });
        }
    }
}
