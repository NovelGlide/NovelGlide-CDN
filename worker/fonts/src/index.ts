// Entry point of the fonts Worker. The bucket binding, the route and
// FIREBASE_PROJECT_NUMBER are set when it is deployed
// (scripts/write_deploy_config.mjs), so this repository names none of them.
import { WorkerEntrypoint } from 'cloudflare:workers';

import { AppCheckVerifier } from '../../shared/src/app_check.ts';
import { AppCheckMode } from './app_check_mode.ts';
import { type FontBucket, FontsHandler } from './fonts_handler.ts';

interface Env {
    FONTS_BUCKET: FontBucket;
    FIREBASE_PROJECT_NUMBER?: string;
    APP_CHECK_MODE?: string;
}

export default class FontsWorker extends WorkerEntrypoint<Env> {
    // One handler per isolate, so the App Check keys are kept between
    // requests (the runtime builds an entrypoint per request).
    private static _handler: FontsHandler | undefined;

    fetch(request: Request): Promise<Response> {
        FontsWorker._handler ??= this.createHandler();
        return this.answerAsync(FontsWorker._handler, request);
    }

    private createHandler(): FontsHandler {
        return new FontsHandler(
            this.env.FONTS_BUCKET,
            new AppCheckVerifier(this.env.FIREBASE_PROJECT_NUMBER),
            this.env.APP_CHECK_MODE === AppCheckMode.Enforce ? AppCheckMode.Enforce : AppCheckMode.Log,
            { log: (record) => console.log(JSON.stringify(record)) },
        );
    }

    private async answerAsync(fontsHandler: FontsHandler, request: Request): Promise<Response> {
        try {
            return await fontsHandler.handleAsync(request);
        } catch (error) {
            console.error(JSON.stringify({ event: 'fonts_error', message: error instanceof Error ? error.message : 'unknown' }));
            return new Response('Something went wrong', { status: 500, headers: { 'cache-control': 'no-store' } });
        }
    }
}
