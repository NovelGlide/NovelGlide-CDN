// Entry point of the library Worker. The bucket binding, the custom domain and
// FIREBASE_PROJECT_NUMBER are set when it is deployed
// (scripts/write_deploy_config.mjs), so this repository names none of them.
import { WorkerEntrypoint } from 'cloudflare:workers';

import { AppCheckVerifier } from '../../shared/src/app_check.ts';
import { AppCheckMode, type LibraryBucket, LibraryHandler } from './library_handler.ts';

interface Env {
    LIBRARY_BUCKET: LibraryBucket;
    FIREBASE_PROJECT_NUMBER?: string;
    APP_CHECK_MODE?: string;
}

export default class LibraryWorker extends WorkerEntrypoint<Env> {
    // One handler per isolate, so its search indexes and App Check keys are
    // kept between requests (the runtime builds an entrypoint per request).
    private static _handler: LibraryHandler | undefined;

    fetch(request: Request): Promise<Response> {
        LibraryWorker._handler ??= this.createHandler();
        return this.answerAsync(LibraryWorker._handler, request);
    }

    private createHandler(): LibraryHandler {
        return new LibraryHandler(
            this.env.LIBRARY_BUCKET,
            caches.default,
            new AppCheckVerifier(this.env.FIREBASE_PROJECT_NUMBER),
            this.env.APP_CHECK_MODE === AppCheckMode.Enforce ? AppCheckMode.Enforce : AppCheckMode.Log,
            { log: (record) => console.log(JSON.stringify(record)) },
        );
    }

    private async answerAsync(libraryHandler: LibraryHandler, request: Request): Promise<Response> {
        try {
            return await libraryHandler.handleAsync(request, this.ctx);
        } catch (error) {
            console.error(JSON.stringify({ event: 'library_error', message: error instanceof Error ? error.message : 'unknown' }));
            return new Response('Something went wrong', { status: 500, headers: { 'cache-control': 'no-store' } });
        }
    }
}
