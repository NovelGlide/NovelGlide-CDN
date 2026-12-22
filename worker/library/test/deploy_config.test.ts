import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { deployConfigWriter } from '../scripts/write_deploy_config.mjs';

const base = deployConfigWriter.readJsonc(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
const env = { LIBRARY_BUCKET: 'my-library', FIREBASE_PROJECT_NUMBER: '123' };

describe('deploy config', () => {
    it('keeps the committed config free of a bucket, host or project, on workers.dev only', () => {
        assert.equal(base.r2_buckets, undefined);
        assert.equal(base.routes, undefined);
        assert.equal(base.vars.FIREBASE_PROJECT_NUMBER, undefined);
        assert.equal(base.workers_dev, true);
        assert.equal(base.preview_urls, false);
        assert.equal(base.vars.APP_CHECK_MODE, 'log');
    });

    it('adds them from the environment', () => {
        const config = deployConfigWriter.buildDeployConfig(base, env);
        assert.deepEqual(config.r2_buckets, [{ binding: 'LIBRARY_BUCKET', bucket_name: 'my-library' }]);
        assert.equal(config.routes, undefined);
        assert.equal(config.workers_dev, true);
        assert.equal(config.vars.FIREBASE_PROJECT_NUMBER, '123');
        assert.deepEqual(config.triggers, base.triggers);
        assert.deepEqual(config.analytics_engine_datasets, base.analytics_engine_datasets);
        assert.deepEqual(config.analytics, base.analytics);
        assert.equal(config.vars.APP_CHECK_MODE, 'log');
    });

    it('refuses missing or malformed values', () => {
        assert.throws(() => deployConfigWriter.buildDeployConfig(base, { ...env, LIBRARY_BUCKET: '' }), /missing LIBRARY_BUCKET/);
        assert.throws(() => deployConfigWriter.buildDeployConfig(base, { ...env, LIBRARY_BUCKET: 'My_Bucket' }), /R2 bucket name/);
        assert.throws(() => deployConfigWriter.buildDeployConfig(base, { ...env, FIREBASE_PROJECT_NUMBER: 'my-project' }), /numeric/);
    });
});
