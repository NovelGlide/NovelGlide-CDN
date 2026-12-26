// =============================================================================
// tool/dictionary/lib/pack_shards.mjs
//
// Writes one pack, of any language pair, as shard files of at most
// MAX_SHARD_BYTES each (spec 字典.md 「字典包的分片」): gives every row its
// shard key, plans the cut (shard_key.mjs), builds every shard
// (pack_schema.mjs), and plans again with a smaller budget while one is too
// large. Each shard is named after its content, `<pair>.<shard>.<sha256>.db`,
// and becomes one manifest item with a `shard` field; the app downloads only
// the shards a lookup needs.
//
// What goes into which shard:
//   • a word, its readings and senses → the shard of its headword;
//   • a form row (`went` → `go`) → the shard of the form;
//   • a phrase row (`up` → `give up`) → the shard of the word.
// So one lookup reads the shard of the tapped word first, and the shard of
// the lemma or the phrase after it when that is another one.
//
// Only the key differs between languages, and shard_key.mjs picks it by the
// source language.
//
// A shard's bytes depend only on its rows and on `meta`, so a shard nothing
// changed in keeps its name in the next build and no device downloads it again.
// That's why `meta` never holds a build or source date, nor a source file's
// hash. `estimateWordSize` decides where a large shard is cut, so changing it
// renames published files.
// =============================================================================
import { createHash } from 'node:crypto';
import {
    mkdirSync, readFileSync, renameSync, rmSync, statSync,
} from 'node:fs';
import { resolve } from 'node:path';

import { countPackRows, createPackDb, PACK_FORMAT } from './pack_schema.mjs';
import { findKeyRule, planShards } from './shard_key.mjs';

export const MAX_SHARD_BYTES = 3 * 1024 * 1024;

// The planner's first guess of how large a shard's rows make its file, then
// shrunk until every built shard fits.
const FIRST_BUDGET_RATIO = 1.3;
const BUDGET_SHRINK = 0.85;
const MAX_ATTEMPTS = 6;

const log = (msg) => console.error(msg);
const toMegabytes = (size) => (size / 1024 / 1024).toFixed(2);
const sha256File = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
// A sense lists only the columns it has, as createPackDb allows.
const countBytes = (text) => Buffer.byteLength(text ?? '', 'utf8');
const sumSizes = (list, sizeOf) => list.reduce((sum, item) => sum + sizeOf(item), 0);

// Roughly what a word's rows take in the file.
const estimateWordSize = (word) => 24 + countBytes(word.headword) * 2
    + sumSizes(word.readings, (reading) => countBytes(reading.text))
    + sumSizes(word.senses, (sense) => 30 + countBytes(sense.pos) + countBytes(sense.definition)
        + sumSizes(sense.examples ?? [], countBytes)
        + sumSizes(sense.translation ?? [], (text) => countBytes(text) + 1));

// The same for a row of two texts, a form or a phrase.
const estimatePairSize = (first, second) => 12 + (countBytes(first) + countBytes(second)) * 2;

// A form row may also say how the two relate.
const estimateFormSize = (form) => estimatePairSize(form.form, form.lemma)
    + sumSizes([form.kind, form.pos, form.note], countBytes);

// Every row as a plan item: the table it goes in, its shard key and an
// estimate of its bytes.
const toPlanItems = ({ words, forms, phrases }, toKey) => [
    ...words.map((row) => ({ table: 'words', key: toKey(row.headword), row, size: estimateWordSize(row) })),
    ...forms.map((row) => ({ table: 'forms', key: toKey(row.form), row, size: estimateFormSize(row) })),
    ...phrases.map((row) => ({ table: 'phrases', key: toKey(row.word), row, size: estimatePairSize(row.word, row.phrase) })),
];

const toTables = (items) => Object.fromEntries(['words', 'forms', 'phrases'].map(
    (table) => [table, items.filter((item) => item.table === table).map((item) => item.row)],
));

// Builds every shard of `plan` into `dir`; returns each shard's path and size.
const buildShards = ({ plan, dir, meta, packOptions }) => {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const built = [];
    for (const [shard, items] of plan) {
        const dbPath = resolve(dir, `${shard}.db`);
        createPackDb(dbPath, { ...packOptions, meta: { ...meta, shard }, ...toTables(items) });
        built.push({ shard, dbPath, sizeBytes: statSync(dbPath).size });
    }
    return built;
};

// Builds the pack `pair` into `outDir`. `words`, `forms` and `phrases` are the
// rows createPackDb takes, `meta` what the pack's meta table says beside its
// format, pair and shard, `packOptions` go to createPackDb as they are, and
// `minRows` (table → rows) are floors for the whole pack: a parse that silently
// loses most of a source fails the build. Returns the manifest items and the
// row totals.
export const buildPackShards = ({
    pair, sourceLang, glossLang, words, forms = [], phrases = [], sources, outDir,
    meta = {}, packOptions = {}, minRows = {}, maxShardBytes = MAX_SHARD_BYTES,
}) => {
    const { toKey, firstCharacters } = findKeyRule(sourceLang);
    const items = toPlanItems({ words, forms, phrases }, toKey);
    const dir = resolve(outDir, `.${pair}`);
    let budget = maxShardBytes * FIRST_BUDGET_RATIO;
    let built = null;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
        const plan = planShards(items, (item) => item.size, budget, firstCharacters);
        built = buildShards({ plan, dir, meta: { format: PACK_FORMAT, ...meta, pair }, packOptions });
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
    log(`    ${pair}: ${manifest.length} shards, ${JSON.stringify(totals)}, ${toMegabytes(sumSizes(manifest, (m) => m.sizeBytes))} MB`);
    for (const [table, floor] of Object.entries(minRows)) {
        if (totals[table] < floor) {
            throw new Error(`${pair}: ${totals[table]} ${table} < floor ${floor} (parse/join regression)`);
        }
    }
    return { manifest, totals };
};
