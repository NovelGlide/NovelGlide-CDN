// Builds a Worker's deploy config: its committed wrangler.jsonc plus what this
// public repository must not name, read from the environment the deploy
// workflow sets from repository secrets:
//
//   <bucket variable>         the private R2 bucket the Worker reads, bound
//                             under the same name
//   <host variable>           the host the Worker answers on: its own custom
//                             domain, or, given a path prefix, a route for
//                             https://<host>/<prefix>/* on a host another
//                             Worker owns (a route there takes precedence
//                             over that Worker's custom domain)
//   FIREBASE_PROJECT_NUMBER   the audience App Check tokens are issued for
//
// Each Worker's scripts/write_deploy_config.mjs names its two variables.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { DeployConfigError } from './deploy_config_error.mjs';

export class DeployConfigWriter {
    constructor(bucketVariable, hostVariable, pathPrefix = null) {
        this._bucketVariable = bucketVariable;
        this._hostVariable = hostVariable;
        this._pathPrefix = pathPrefix;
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
        const host = env[this._hostVariable];
        const missing = [this._bucketVariable, this._hostVariable, 'FIREBASE_PROJECT_NUMBER'].filter((name) => !env[name]);
        if (missing.length > 0) {
            throw new DeployConfigError(`missing ${missing.join(', ')}`);
        }
        if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) {
            throw new DeployConfigError(`${this._bucketVariable} is not an R2 bucket name`);
        }
        if (!/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(host)) {
            throw new DeployConfigError(`${this._hostVariable} must be a bare host name`);
        }
        if (!/^\d+$/.test(env.FIREBASE_PROJECT_NUMBER)) {
            throw new DeployConfigError('FIREBASE_PROJECT_NUMBER must be the numeric project number');
        }
        return {
            ...base,
            $schema: undefined,
            r2_buckets: [{ binding: this._bucketVariable, bucket_name: bucket }],
            routes: [this.buildRoute(host)],
            vars: { ...base.vars, FIREBASE_PROJECT_NUMBER: env.FIREBASE_PROJECT_NUMBER },
        };
    }

    // A route's zone is the host's registrable domain (its last two labels).
    buildRoute(host) {
        if (this._pathPrefix === null) {
            return { pattern: host, custom_domain: true };
        }
        return { pattern: `${host}/${this._pathPrefix}/*`, zone_name: host.split('.').slice(-2).join('.') };
    }

    // Reads <workerDir>/wrangler.jsonc and writes the deploy config to `out`.
    writeDeployConfig(workerDir, out, env) {
        const base = this.readJsonc(readFileSync(join(workerDir, 'wrangler.jsonc'), 'utf8'));
        writeFileSync(out, `${JSON.stringify(this.buildDeployConfig(base, env), null, 2)}\n`);
        console.log(`wrote ${out}`);
    }
}
