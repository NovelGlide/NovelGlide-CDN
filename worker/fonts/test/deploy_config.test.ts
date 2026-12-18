import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { deployConfigWriter } from '../scripts/write_deploy_config.mjs';

const base = deployConfigWriter.readJsonc(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
const env = { FONTS_BUCKET: 'my-fonts', FIREBASE_PROJECT_NUMBER: '123' };

describe('deploy config', () => {
    it('keeps the committed config free of a bucket or project, on workers.dev only', () => {
        assert.equal(base.r2_buckets, undefined);
        assert.equal(base.routes, undefined);
        assert.deepEqual(base.vars, { APP_CHECK_MODE: 'log' });
        assert.equal(base.workers_dev, true);
        assert.equal(base.preview_urls, false);
    });

    it('adds them from the environment', () => {
        const config = deployConfigWriter.buildDeployConfig(base, env);
        assert.deepEqual(config.r2_buckets, [{ binding: 'FONTS_BUCKET', bucket_name: 'my-fonts' }]);
        assert.equal(config.routes, undefined);
        assert.equal(config.workers_dev, true);
        assert.deepEqual(config.vars, { APP_CHECK_MODE: 'log', FIREBASE_PROJECT_NUMBER: '123' });
    });

    it('refuses missing or malformed values', () => {
        assert.throws(() => deployConfigWriter.buildDeployConfig(base, { ...env, FONTS_BUCKET: '' }), /missing FONTS_BUCKET/);
        assert.throws(() => deployConfigWriter.buildDeployConfig(base, { ...env, FONTS_BUCKET: 'My_Bucket' }), /FONTS_BUCKET is not an R2 bucket name/);
        assert.throws(() => deployConfigWriter.buildDeployConfig(base, { ...env, FIREBASE_PROJECT_NUMBER: 'my-project' }), /numeric/);
    });
});
