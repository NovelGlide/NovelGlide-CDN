import { eslintConfigBuilder } from '../shared/eslint_config_builder.mjs';

// Names an outside API fixes, kept as that API spells them.
export default eslintConfigBuilder.build(import.meta.dirname, [
    // Worker bindings and variables (wrangler.jsonc, the deploy workflow)
    'DICTIONARY_BUCKET',
    'DICTIONARY_HOST',
    'FIREBASE_PROJECT_NUMBER',
    // wrangler configuration keys
    'r2_buckets',
    'bucket_name',
    'custom_domain',
    'zone_name',
]);
