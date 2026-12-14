import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { deployConfigWriter } from '../scripts/write_deploy_config.mjs';

const base = deployConfigWriter.readJsonc(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
const env = { LIBRARY_BUCKET: 'my-library', LIBRARY_HOST: 'library.example.com', FIREBASE_PROJECT_NUMBER: '123' };

describe('deploy config', () => {
    it('keeps the committed config free of a bucket, host or project', () => {
        assert.equal(base.r2_buckets, undefined);
        assert.equal(base.routes, undefined);
        assert.equal(base.vars.FIREBASE_PROJECT_NUMBER, undefined);
        assert.equal(base.workers_dev, false);
        assert.equal(base.vars.APP_CHECK_MODE, 'log');
    });

    it('adds them from the environment', () => {
        const config = deployConfigWriter.buildDeployConfig(base, env);
        assert.deepEqual(config.r2_buckets, [{ binding: 'LIBRARY_BUCKET', bucket_name: 'my-library' }]);
        assert.deepEqual(config.routes, [{ pattern: 'library.example.com', custom_domain: true }]);
        assert.equal(config.vars.FIREBASE_PROJECT_NUMBER, '123');
        assert.equal(config.vars.APP_CHECK_MODE, 'log');
    });

    it('refuses missing or malformed values', () => {
        assert.throws(() => deployConfigWriter.buildDeployConfig(base, { ...env, LIBRARY_BUCKET: '' }), /missing LIBRARY_BUCKET/);
        assert.throws(() => deployConfigWriter.buildDeployConfig(base, { ...env, LIBRARY_HOST: 'https://x.com/' }), /bare host/);
        assert.throws(() => deployConfigWriter.buildDeployConfig(base, { ...env, FIREBASE_PROJECT_NUMBER: 'my-project' }), /numeric/);
    });
});
