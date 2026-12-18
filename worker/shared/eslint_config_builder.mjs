// The ESLint config every Worker here uses: the shared @kai-tw/eslint-config
// (api), plus the names an outside API fixes, which each package lists.
import tseslint from 'typescript-eslint';
import kaiTw from '@kai-tw/eslint-config';

export class EslintConfigBuilder {
    build(rootDir, foreignPropertyNames) {
        const sharedNamingOptions = kaiTw.configs.api
            .find((config) => config.rules?.['@typescript-eslint/naming-convention'])
            .rules['@typescript-eslint/naming-convention'].slice(1);
        return [
            { ignores: ['node_modules/**', '.wrangler/**'] },
            ...tseslint.configs.recommended,
            {
                languageOptions: {
                    parserOptions: { projectService: true, tsconfigRootDir: rootDir },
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
    }
}

export const eslintConfigBuilder = new EslintConfigBuilder();
