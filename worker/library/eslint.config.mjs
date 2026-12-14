import tseslint from 'typescript-eslint';
import kaiTw from '@kai-tw/eslint-config';

const sharedNamingOptions = kaiTw.configs.api
    .find((config) => config.rules?.['@typescript-eslint/naming-convention'])
    .rules['@typescript-eslint/naming-convention'].slice(1);

// Names an outside API fixes, kept as that API spells them.
const foreignPropertyNames = [
    // Worker bindings and variables (wrangler.jsonc, the deploy workflow)
    'LIBRARY_BUCKET',
    'LIBRARY_HOST',
    'FIREBASE_PROJECT_NUMBER',
    'APP_CHECK_MODE',
    // wrangler configuration keys
    'r2_buckets',
    'bucket_name',
    'custom_domain',
];

export default [
    { ignores: ['node_modules/**', '.wrangler/**'] },
    ...tseslint.configs.recommended,
    {
        languageOptions: {
            parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
        },
    },
    ...kaiTw.configs.api,
    {
        // ESLint takes a rule's options whole, so the shared ones are
        // repeated, then the foreign names.
        rules: {
            '@typescript-eslint/naming-convention': [
                'error',
                ...sharedNamingOptions,
                {
                    selector: ['objectLiteralProperty', 'typeProperty'],
                    format: null,
                    filter: { regex: `^(?:${foreignPropertyNames.join('|')})$`, match: true },
                },
            ],
        },
    },
    {
        // A test file's helpers and fakes sit beside its tests, and node:test
        // collects the promises its describe / it return.
        files: ['test/**'],
        rules: {
            '@kai-tw/no-top-level-function': 'off',
            '@typescript-eslint/no-floating-promises': [
                'error',
                { allowForKnownSafeCalls: [{ from: 'package', package: 'node:test', name: ['test', 'describe', 'it', 'before', 'beforeEach'] }] },
            ],
        },
    },
];
