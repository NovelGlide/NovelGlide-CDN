// Builds a Worker's deploy config: its committed wrangler.jsonc plus what this
// public repository must not name, read from the environment the deploy
// workflow sets from repository secrets:
//
//   <bucket variable>         the private R2 bucket the Worker reads, bound
//                             under the same name
//   <host variable>           the custom domain the Worker answers on; a
//                             Worker with none (null) answers on its
//                             workers.dev address, set in its wrangler.jsonc
//   FIREBASE_PROJECT_NUMBER   the audience App Check tokens are issued for
//
//   <extra variables>         anything else a Worker reads, passed on as they are
//
// Each Worker's scripts/write_deploy_config.mjs names its variables.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { DeployConfigError } from './deploy_config_error.mjs';

export class DeployConfigWriter {
    constructor(bucketVariable, hostVariable = null, extraVariables = []) {
        this._bucketVariable = bucketVariable;
        this._hostVariable = hostVariable;
        this._extraVariables = extraVariables;
    }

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
        const bucket = env[this._bucketVariable];
        const required = [this._bucketVariable, this._hostVariable, 'FIREBASE_PROJECT_NUMBER', ...this._extraVariables].filter((name) => name !== null);
        const missing = required.filter((name) => !env[name]);
        if (missing.length > 0) {
            throw new DeployConfigError(`missing ${missing.join(', ')}`);
        }
        if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) {
            throw new DeployConfigError(`${this._bucketVariable} is not an R2 bucket name`);
        }
        const host = this._hostVariable === null ? null : env[this._hostVariable];
        if (host !== null && !/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(host)) {
            throw new DeployConfigError(`${this._hostVariable} must be a bare host name`);
        }
        if (!/^\d+$/.test(env.FIREBASE_PROJECT_NUMBER)) {
            throw new DeployConfigError('FIREBASE_PROJECT_NUMBER must be the numeric project number');
        }
        return {
            ...base,
            $schema: undefined,
            r2_buckets: [{ binding: this._bucketVariable, bucket_name: bucket }],
            ...(host === null ? {} : { routes: [{ pattern: host, custom_domain: true }] }),
            vars: {
                ...base.vars,
                FIREBASE_PROJECT_NUMBER: env.FIREBASE_PROJECT_NUMBER,
                ...Object.fromEntries(this._extraVariables.map((name) => [name, env[name]])),
            },
        };
    }

    // Reads <workerDir>/wrangler.jsonc and writes the deploy config to `out`.
    writeDeployConfig(workerDir, out, env) {
        const base = this.readJsonc(readFileSync(join(workerDir, 'wrangler.jsonc'), 'utf8'));
        writeFileSync(out, `${JSON.stringify(this.buildDeployConfig(base, env), null, 2)}\n`);
        console.log(`wrote ${out}`);
    }
}
