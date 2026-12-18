// Entry point of the dictionary Worker, on its workers.dev address. The bucket
// binding and FIREBASE_PROJECT_NUMBER are set when it is deployed
// (scripts/write_deploy_config.mjs), so this repository names neither.
import { WorkerEntrypoint } from 'cloudflare:workers';

import { AppCheckVerifier } from '../../shared/src/app_check.ts';
import { type DictionaryBucket, DictionaryHandler } from './dictionary_handler.ts';

interface Env {
    DICTIONARY_BUCKET: DictionaryBucket;
    FIREBASE_PROJECT_NUMBER?: string;
}

export default class DictionaryWorker extends WorkerEntrypoint<Env> {
    // One handler per isolate, so the App Check keys are kept between
    // requests (the runtime builds an entrypoint per request).
    private static _handler: DictionaryHandler | undefined;

    fetch(request: Request): Promise<Response> {
        DictionaryWorker._handler ??= new DictionaryHandler(this.env.DICTIONARY_BUCKET, new AppCheckVerifier(this.env.FIREBASE_PROJECT_NUMBER), {
            log: (record) => console.log(JSON.stringify(record)),
        });
        return this.answerAsync(DictionaryWorker._handler, request);
    }

    private async answerAsync(dictionaryHandler: DictionaryHandler, request: Request): Promise<Response> {
        try {
            return await dictionaryHandler.handleAsync(request);
        } catch (error) {
            console.error(JSON.stringify({ event: 'dictionary_error', message: error instanceof Error ? error.message : 'unknown' }));
            return new Response('Something went wrong', { status: 500, headers: { 'cache-control': 'no-store' } });
        }
    }
}
