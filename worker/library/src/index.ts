// Entry point of the library Worker. The bucket binding, the custom domain and
// FIREBASE_PROJECT_NUMBER are set when it is deployed
// (scripts/write_deploy_config.mjs), so this repository names none of them.
import { AppCheckVerifier } from './app_check.ts';
import { AppCheckMode, type LibraryBucket, LibraryHandler } from './library_handler.ts';

interface Env {
    LIBRARY_BUCKET: LibraryBucket;
    FIREBASE_PROJECT_NUMBER?: string;
    APP_CHECK_MODE?: string;
}

let handler: LibraryHandler | undefined;

const createHandler = (env: Env): LibraryHandler =>
    new LibraryHandler(
        env.LIBRARY_BUCKET,
        caches.default,
        new AppCheckVerifier(env.FIREBASE_PROJECT_NUMBER),
        env.APP_CHECK_MODE === AppCheckMode.Enforce ? AppCheckMode.Enforce : AppCheckMode.Log,
        { log: (record) => console.log(JSON.stringify(record)) },
    );

export default {
    async fetch(request: Request, env: Env, context: ExecutionContext): Promise<Response> {
        handler ??= createHandler(env);
        try {
            return await handler.handleAsync(request, context);
        } catch (error) {
            console.error(JSON.stringify({ event: 'library_error', message: error instanceof Error ? error.message : 'unknown' }));
            return new Response('Something went wrong', { status: 500, headers: { 'cache-control': 'no-store' } });
        }
    },
} satisfies ExportedHandler<Env>;
