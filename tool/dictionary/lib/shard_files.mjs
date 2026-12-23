// =============================================================================
// tool/dictionary/lib/shard_files.mjs
//
// Writes one pack as shard files of at most MAX_SHARD_BYTES each: plans the cut
// (shard_key.mjs), builds every shard (pack_schema.mjs), and plans again with a
// smaller budget while one is too large. Each shard is named after its content,
// `<pair>.<shard>.<sha256>.db`, and becomes one manifest item with a `shard`
// field.
//
// A shard's bytes depend only on its rows and on `meta`, so a shard nothing
// changed in keeps its name in the next build and no device downloads it again.
// That's why the Chinese and Japanese packs put no build or source date in
// `meta`.
// =============================================================================
import { createHash } from 'node:crypto';
import {
    mkdirSync, readFileSync, renameSync, rmSync, statSync,
} from 'node:fs';
import { resolve } from 'node:path';

import { countPackRows, createPackDb } from './pack_schema.mjs';
import { KEY_ALPHABET, planShards } from './shard_key.mjs';

export const MAX_SHARD_BYTES = 3 * 1024 * 1024;

// The planner's first guess of how large a shard's rows make its file, then
// shrunk until every built shard fits.
const FIRST_BUDGET_RATIO = 1.3;
const BUDGET_SHRINK = 0.85;
const MAX_ATTEMPTS = 6;

const log = (msg) => console.error(msg);
const toMegabytes = (size) => (size / 1024 / 1024).toFixed(2);
const sha256File = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

// Builds every shard of `plan` into `dir`; returns each shard's path and size.
const buildShards = ({ plan, dir, meta, toRows, packOptions }) => {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const built = [];
    for (const [shard, items] of plan) {
        const dbPath = resolve(dir, `${shard}.db`);
        createPackDb(dbPath, { ...packOptions, meta: { ...meta, shard }, ...toRows(items) });
        built.push({ shard, dbPath, sizeBytes: statSync(dbPath).size });
    }
    return built;
};

// Builds the pack `pair` from `items` (each with a `key` and an estimated
// `size`) into `outDir`. `toRows` turns a shard's items into the tables
// createPackDb takes, `firstCharacters` are the characters a key can start
// with, and `packOptions` go to createPackDb as they are. Returns the manifest
// items and the row totals.
export const buildShardFiles = ({
    pair, sourceLang, glossLang, items, toRows, meta, outDir, sources,
    firstCharacters = KEY_ALPHABET, packOptions = {}, maxShardBytes = MAX_SHARD_BYTES,
}) => {
    const dir = resolve(outDir, `.${pair}`);
    let budget = maxShardBytes * FIRST_BUDGET_RATIO;
    let built = null;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
        const plan = planShards(items, (item) => item.size, budget, firstCharacters);
        built = buildShards({ plan, dir, meta: { ...meta, pair }, toRows, packOptions });
        const largest = Math.max(...built.map((b) => b.sizeBytes));
        log(`    ${pair} attempt ${attempt}: ${built.length} shards, largest ${toMegabytes(largest)} MB`);
        if (largest <= maxShardBytes) {
            break;
        }
        if (attempt === MAX_ATTEMPTS) {
            throw new Error(`${pair}: a shard is still ${largest} bytes after ${MAX_ATTEMPTS} attempts (cap ${maxShardBytes})`);
        }
        budget *= BUDGET_SHRINK;
    }

    const totals = { words: 0, readings: 0, senses: 0, forms: 0, phrases: 0 };
    const manifest = [];
    for (const { shard, dbPath, sizeBytes } of built) {
        const rows = countPackRows(dbPath);
        for (const table of Object.keys(totals)) {
            totals[table] += rows[table];
        }
        const sha = sha256File(dbPath);
        const name = `${pair}.${shard}.${sha}.db`;
        renameSync(dbPath, resolve(outDir, name));
        manifest.push({ id: `dictionary/${name}`, sha256: sha, sizeBytes, sourceLang, glossLang, shard, sources });
    }
    rmSync(dir, { recursive: true, force: true });
    const totalBytes = manifest.reduce((sum, m) => sum + m.sizeBytes, 0);
    log(`    ${pair}: ${manifest.length} shards, ${JSON.stringify(totals)}, ${toMegabytes(totalBytes)} MB`);
    return { manifest, totals };
};
