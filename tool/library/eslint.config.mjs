import tseslint from 'typescript-eslint';
import kaiTw from '@kai-tw/eslint-config';

export default [
    { ignores: ['dist/**', 'node_modules/**'] },
    ...tseslint.configs.recommended,
    {
        languageOptions: {
            parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
        },
    },
    ...kaiTw.configs.api,
    {
        // A test file's helpers sit beside its tests, and node:test's
        // describe / it may go unawaited.
        files: ['test/**'],
        rules: {
            '@kai-tw/no-top-level-function': 'off',
            '@typescript-eslint/no-floating-promises': 'off',
        },
    },
];
