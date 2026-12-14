#!/usr/bin/env node
// Writes wrangler.deploy.json: the committed wrangler.jsonc plus what this
// public repository must not name, read from the environment the deploy
// workflow sets from repository variables and secrets:
//
//   LIBRARY_BUCKET            the private R2 bucket the library is uploaded to
//   LIBRARY_HOST              the custom domain the Worker answers on
//   FIREBASE_PROJECT_NUMBER   the audience App Check tokens are issued for
//
//   node scripts/write_deploy_config.mjs [--out wrangler.deploy.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { DeployConfigError } from './deploy_config_error.mjs';

const HERE = dirname(dirname(fileURLToPath(import.meta.url)));

export class DeployConfigWriter {
    // wrangler.jsonc allows comments; strip whole-line ones before parsing.
    readJsonc(text) {
        return JSON.parse(
            text
                .split('\n')
                .filter((line) => !/^\s*\/\//.test(line))
                .join('\n'),
        );
    }

    buildDeployConfig(base, env) {
        const missing = ['LIBRARY_BUCKET', 'LIBRARY_HOST', 'FIREBASE_PROJECT_NUMBER'].filter((name) => !env[name]);
        if (missing.length > 0) {
            throw new DeployConfigError(`missing ${missing.join(', ')}`);
        }
        if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(env.LIBRARY_BUCKET)) {
            throw new DeployConfigError('LIBRARY_BUCKET is not an R2 bucket name');
        }
        if (!/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(env.LIBRARY_HOST)) {
            throw new DeployConfigError('LIBRARY_HOST must be a bare host name');
        }
        if (!/^\d+$/.test(env.FIREBASE_PROJECT_NUMBER)) {
            throw new DeployConfigError('FIREBASE_PROJECT_NUMBER must be the numeric project number');
        }
        return {
            ...base,
            $schema: undefined,
            r2_buckets: [{ binding: 'LIBRARY_BUCKET', bucket_name: env.LIBRARY_BUCKET }],
            routes: [{ pattern: env.LIBRARY_HOST, custom_domain: true }],
            vars: { ...base.vars, FIREBASE_PROJECT_NUMBER: env.FIREBASE_PROJECT_NUMBER },
        };
    }
}

export const deployConfigWriter = new DeployConfigWriter();

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
    const { values } = parseArgs({ options: { out: { type: 'string', default: join(HERE, 'wrangler.deploy.json') } } });
    const base = deployConfigWriter.readJsonc(readFileSync(join(HERE, 'wrangler.jsonc'), 'utf8'));
    writeFileSync(values.out, `${JSON.stringify(deployConfigWriter.buildDeployConfig(base, process.env), null, 2)}\n`);
    console.log(`wrote ${values.out}`);
}
