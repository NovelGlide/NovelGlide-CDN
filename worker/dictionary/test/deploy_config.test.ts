import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { deployConfigWriter } from '../scripts/write_deploy_config.mjs';

const base = deployConfigWriter.readJsonc(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
const env = { DICTIONARY_BUCKET: 'my-dictionaries', DICTIONARY_HOST: 'library.example.com', FIREBASE_PROJECT_NUMBER: '123' };

describe('deploy config', () => {
    it('keeps the committed config free of a bucket, host or project', () => {
        assert.equal(base.r2_buckets, undefined);
        assert.equal(base.routes, undefined);
        assert.equal(base.vars, undefined);
        assert.equal(base.workers_dev, false);
        assert.equal(base.preview_urls, false);
    });

    it('adds them from the environment', () => {
        const config = deployConfigWriter.buildDeployConfig(base, env);
        assert.deepEqual(config.r2_buckets, [{ binding: 'DICTIONARY_BUCKET', bucket_name: 'my-dictionaries' }]);
        assert.deepEqual(config.routes, [{ pattern: 'library.example.com/dictionaries/*', zone_name: 'example.com' }]);
        assert.deepEqual(config.vars, { FIREBASE_PROJECT_NUMBER: '123' });
    });

    it('refuses missing or malformed values', () => {
        assert.throws(() => deployConfigWriter.buildDeployConfig(base, { ...env, DICTIONARY_BUCKET: '' }), /missing DICTIONARY_BUCKET/);
        assert.throws(() => deployConfigWriter.buildDeployConfig(base, { ...env, DICTIONARY_BUCKET: 'My_Bucket' }), /DICTIONARY_BUCKET is not an R2 bucket name/);
        assert.throws(() => deployConfigWriter.buildDeployConfig(base, { ...env, DICTIONARY_HOST: 'https://x.com/' }), /DICTIONARY_HOST must be a bare host/);
        assert.throws(() => deployConfigWriter.buildDeployConfig(base, { ...env, FIREBASE_PROJECT_NUMBER: 'my-project' }), /numeric/);
    });
});
