#!/usr/bin/env node
// Writes wrangler.deploy.json: the committed wrangler.jsonc plus the bucket
// (DICTIONARY_BUCKET), the route https://<DICTIONARY_HOST>/dictionaries/* on a
// host another Worker already serves (no host of its own), and
// FIREBASE_PROJECT_NUMBER, read from the environment the deploy workflow sets
// (../shared/scripts/deploy_config_writer.mjs).
//
//   node scripts/write_deploy_config.mjs [--out wrangler.deploy.json]
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { DeployConfigWriter } from '../../shared/scripts/deploy_config_writer.mjs';

const HERE = dirname(dirname(fileURLToPath(import.meta.url)));

export const deployConfigWriter = new DeployConfigWriter('DICTIONARY_BUCKET', 'DICTIONARY_HOST', 'dictionaries');

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
    const { values } = parseArgs({ options: { out: { type: 'string', default: join(HERE, 'wrangler.deploy.json') } } });
    deployConfigWriter.writeDeployConfig(HERE, values.out, process.env);
}
