import { eslintConfigBuilder } from '../shared/eslint_config_builder.mjs';

// Names an outside API fixes, kept as that API spells them.
export default eslintConfigBuilder.build(import.meta.dirname, [
    // Worker bindings and variables (wrangler.jsonc, the deploy workflow)
    'LIBRARY_BUCKET',
    'FIREBASE_PROJECT_NUMBER',
    'APP_CHECK_MODE',
    'BOOK_DOWNLOADS',
    'CLOUDFLARE_ACCOUNT_ID',
    'ANALYTICS_API_TOKEN',
    // wrangler configuration keys
    'r2_buckets',
    'bucket_name',
]);
