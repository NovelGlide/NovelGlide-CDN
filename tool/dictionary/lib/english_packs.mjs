// =============================================================================
// tool/dictionary/lib/english_packs.mjs
//
// Builds the English packs from kaikki.org's English Wiktionary dump: English
// → English, and English → 日 / 繁 / 简, which are the same words and senses
// with an equivalent added to each sense that has one
// (english_translations.mjs). Each pack is cut into shards of at most
// MAX_SHARD_BYTES (see shard_key.mjs for the rule and pack_schema.mjs for
// the file). Each shard is one manifest item with a `shard` field; the app
// downloads only the shards a lookup needs.
//
// The equivalents from our own data files are checked first
// (english_translation_checks.mjs): one that fails fails the build. A data
// row whose sense is gone from the dump is listed, not fatal: Wiktionary
// rewords definitions, and moving the row to the new sense is a person's job.
//
// kaikki.org replaces the dump every week under the same address and keeps no
// old ones, so the build uses the dump of the day and writes its
// Last-Modified date and sha256 into every shard's meta table.
//
// What goes into which shard:
//   • a word, its IPA and senses → the shard of its headword;
//   • a form row (`went` → `go`) → the shard of the form;
//   • a phrase row (`up` → `give up`) → the shard of the word.
// So one lookup reads the shard of the tapped word first, and the shard of
// the lemma or the phrase after it when that is another one.
// =============================================================================
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
    createReadStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';

import { fillUsIpa, loadCmudict } from './cmudict.mjs';
import { countPackRows, createPackDb, PACK_FORMAT } from './pack_schema.mjs';
import { createEnglishCollector, createEnglishParseStats, parseEnglishRecord } from './kaikki_en.mjs';
import { checkEquivalent, checkTranslationRows } from './english_translation_checks.mjs';
import { pickEquivalents, readTranslationFile, TRANSLATION_PAIRS } from './english_translations.mjs';
import { findPackSources } from './pack_sources.mjs';
import { planShards, toShardKey } from './shard_key.mjs';

const DUMP_URL = 'https://kaikki.org/dictionary/English/kaikki.org-dictionary-English.jsonl.gz';
const MAX_DUMP_GZ_BYTES = 2 * 1024 * 1024 * 1024;

export const MAX_SHARD_BYTES = 3 * 1024 * 1024;

// Floors for the whole pair: a parse that silently loses most of the dump
// fails the build. Measured 2026-12: 618k words, 811k senses.
export const ENGLISH_MIN_ROWS = { words: 500000, senses: 650000, forms: 300000, phrases: 100000 };

// The planner's first guess of how large a shard's rows make its file, then
// shrunk until every built shard fits.
const FIRST_BUDGET_RATIO = 1.3;
const BUDGET_SHRINK = 0.85;
const MAX_ATTEMPTS = 6;

const log = (msg) => console.error(msg);
const bytes = (text) => Buffer.byteLength(text, 'utf8');

export const fetchEnglishDump = (workDir) => {
    const dir = resolve(workDir, 'kaikki_en');
    const gz = resolve(dir, 'kaikki.org-dictionary-English.jsonl.gz');
    const dateFile = resolve(dir, 'last-modified');
    if (existsSync(gz) && existsSync(dateFile)) {
        log('    cached dump');
    } else {
        mkdirSync(dir, { recursive: true });
        const headers = execFileSync('curl', ['-fsSIL', '--retry', '3', DUMP_URL]).toString();
        const modified = [...headers.matchAll(/^last-modified:\s*(.+)$/gim)].at(-1)?.[1]?.trim();
        log(`    fetching ${DUMP_URL}`);
        const part = `${gz}.part`;
        execFileSync('curl', ['-fsSL', '--retry', '3', '-o', part, DUMP_URL]);
        if (statSync(part).size > MAX_DUMP_GZ_BYTES) {
            throw new Error(`English dump is ${statSync(part).size} bytes, over the ${MAX_DUMP_GZ_BYTES} cap`);
        }
        renameSync(part, gz);
        writeFileSync(dateFile, `${modified ?? ''}\n`);
    }
    const lastModified = readFileSync(dateFile, 'utf8').trim();
    const sha256 = createHash('sha256').update(readFileSync(gz)).digest('hex');
    return { path: gz, lastModified, sha256 };
};

export const readDumpAsync = async (path) => {
    const stats = createEnglishParseStats();
    const collector = createEnglishCollector();
    const lines = createInterface({ input: createReadStream(path).pipe(createGunzip()), crlfDelay: Infinity });
    for await (const line of lines) {
        if (line !== '') {
            collector.add(parseEnglishRecord(JSON.parse(line), stats));
        }
    }
    return { stats, ...collector.finish() };
};

// Every row as a plan item: its shard key and an estimate of its bytes.
const toPlanItems = ({ words, forms, phrases }) => [
    ...words.map((word) => ({
        kind: 'word',
        key: toShardKey(word.headword),
        row: word,
        size: 24 + bytes(word.headword) * 2 + bytes(word.ipaUs) + bytes(word.ipaUk) + bytes(word.ipaOther)
            + word.senses.reduce((sum, s) => sum + 30 + bytes(s.pos) + bytes(s.definition)
                + s.examples.reduce((n, e) => n + bytes(e), 0)
                + (s.translation ?? []).reduce((n, t) => n + bytes(t) + 1, 0), 0),
    })),
    ...forms.map((row) => ({ kind: 'form', key: toShardKey(row.form), row, size: 12 + (bytes(row.form) + bytes(row.lemma)) * 2 })),
    ...phrases.map((row) => ({ kind: 'phrase', key: toShardKey(row.word), row, size: 12 + (bytes(row.word) + bytes(row.phrase)) * 2 })),
];

// A parsed word in the pack's shape: its IPA as readings, US and UK first.
export const toPackWord = (word) => ({
    headword: word.headword,
    readings: [
        ['ipa_us', word.ipaUs], ['ipa_uk', word.ipaUk], ['ipa', word.ipaOther],
    ].filter(([, text]) => text !== '').map(([kind, text]) => ({ kind, text })),
    senses: word.senses,
});

const toShardRows = (items) => ({
    words: items.filter((i) => i.kind === 'word').map((i) => toPackWord(i.row)),
    forms: items.filter((i) => i.kind === 'form').map((i) => i.row),
    phrases: items.filter((i) => i.kind === 'phrase').map((i) => i.row),
});

const sha256File = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

// Builds every shard of `plan` into `dir`; returns each shard's path and size.
const buildShards = (plan, dir, meta) => {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const built = [];
    for (const [shard, items] of plan) {
        const dbPath = resolve(dir, `${shard}.db`);
        createPackDb(dbPath, { meta: { ...meta, shard }, ...toShardRows(items) });
        built.push({ shard, dbPath, sizeBytes: statSync(dbPath).size });
    }
    return built;
};

// Builds the shards of `pair` from `parsed` into `outDir`; returns their
// manifest items and the row totals.
const buildPairShards = ({ pair, parsed, meta, outDir, sources }) => {
    const items = toPlanItems(parsed);
    const workShards = resolve(outDir, `.${pair}`);
    let budget = MAX_SHARD_BYTES * FIRST_BUDGET_RATIO;
    let built = null;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
        const plan = planShards(items, (item) => item.size, budget);
        built = buildShards(plan, workShards, { ...meta, pair });
        const largest = Math.max(...built.map((b) => b.sizeBytes));
        log(`    ${pair} attempt ${attempt}: ${built.length} shards, largest ${(largest / 1024 / 1024).toFixed(2)} MB`);
        if (largest <= MAX_SHARD_BYTES) {
            break;
        }
        if (attempt === MAX_ATTEMPTS) {
            throw new Error(`${pair}: a shard is still ${largest} bytes after ${MAX_ATTEMPTS} attempts (cap ${MAX_SHARD_BYTES})`);
        }
        budget *= BUDGET_SHRINK;
    }

    const [sourceLang, ...gloss] = pair.split('-');
    const totals = { words: 0, senses: 0, forms: 0, phrases: 0 };
    const manifest = [];
    for (const { shard, dbPath, sizeBytes } of built) {
        const rows = countPackRows(dbPath);
        for (const key of Object.keys(totals)) {
            totals[key] += rows[key];
        }
        const sha = sha256File(dbPath);
        const name = `${pair}.${shard}.${sha}.db`;
        renameSync(dbPath, resolve(outDir, name));
        manifest.push({ id: `dictionary/${name}`, sha256: sha, sizeBytes, sourceLang, glossLang: gloss.join('-'), shard, sources });
    }
    rmSync(workShards, { recursive: true, force: true });
    for (const [key, floor] of Object.entries(ENGLISH_MIN_ROWS)) {
        if (totals[key] < floor) {
            throw new Error(`${pair}: ${totals[key]} ${key} < floor ${floor} (parse regression)`);
        }
    }
    const totalBytes = manifest.reduce((sum, m) => sum + m.sizeBytes, 0);
    log(`    ${pair}: ${manifest.length} shards, ${JSON.stringify(totals)}, ${(totalBytes / 1024 / 1024).toFixed(1)} MB`);
    return manifest;
};

// The words of `pair`: every word and sense of `words`, each sense with the
// equivalents it has in that pair. Returns the words, the sources the
// equivalents came from, how many senses have one, and the data rows that
// matched no sense.
export const addEquivalents = (pair, words, ownRows, isHantAccepted) => {
    const usedSources = new Set();
    const matched = new Set();
    let sensesWithEquivalents = 0;
    const withEquivalents = words.map((word) => ({
        ...word,
        senses: word.senses.map((sense) => {
            const picked = pickEquivalents(pair, sense, ownRows, isHantAccepted);
            if (ownRows.has(sense.key)) {
                matched.add(sense.key);
            }
            if (picked === null) {
                return sense;
            }
            usedSources.add(picked.source);
            sensesWithEquivalents += 1;
            return { ...sense, translation: picked.equivalents };
        }),
    }));
    const unmatched = [...ownRows.values()].filter((row) => !matched.has(row.key));
    return { words: withEquivalents, usedSources, sensesWithEquivalents, unmatched };
};

// Builds the English packs into `outDir` and returns their manifest items.
// `checkContext` is what english_translation_checks.mjs needs: the script
// character sets, the Taiwan terms and the 教育部 words.
export const buildEnglishPacksAsync = async ({ workDir, outDir, checkContext }) => {
    log('--- English Wiktionary (kaikki.org)');
    const failures = [];
    const ownRowsByPair = new Map();
    for (const pair of TRANSLATION_PAIRS) {
        const rows = readTranslationFile(pair);
        failures.push(...checkTranslationRows(pair, rows, checkContext));
        ownRowsByPair.set(pair, rows);
    }
    if (failures.length > 0) {
        throw new Error(`equivalents failed their checks:\n  ${failures.join('\n  ')}`);
    }

    const dump = fetchEnglishDump(workDir);
    log(`    dump ${dump.lastModified}, sha256 ${dump.sha256}`);
    const parsed = await readDumpAsync(dump.path);
    log(`    ${parsed.words.length} words, ${parsed.forms.length} forms (${parsed.formsWithoutLemma} without a kept lemma), ${parsed.phrases.length} phrase rows`);
    log(`    ${JSON.stringify(parsed.stats)}`);
    log(`    US IPA from CMUdict for ${fillUsIpa(parsed.words, loadCmudict(workDir))} words Wiktionary gives none`);

    const meta = {
        format: PACK_FORMAT,
        source: 'English Wiktionary via kaikki.org (CC BY-SA 4.0)',
        dump_last_modified: dump.lastModified,
        dump_sha256: dump.sha256,
    };
    const manifest = buildPairShards({ pair: 'en-en', parsed, meta, outDir, sources: findPackSources('en-en') });

    const isHantAccepted = (word) => checkEquivalent('en-zh-Hant', word, checkContext, false).length === 0;
    for (const pair of TRANSLATION_PAIRS) {
        const added = addEquivalents(pair, parsed.words, ownRowsByPair.get(pair), isHantAccepted);
        const senses = parsed.words.reduce((n, w) => n + w.senses.length, 0);
        log(`    ${pair}: ${added.sensesWithEquivalents} of ${senses} senses have an equivalent (${[...added.usedSources].join(', ')})`);
        for (const row of added.unmatched) {
            log(`    ${pair}: data row matches no sense, move or delete it: ${row.headword} (${row.pos}, ${row.key})`);
        }
        manifest.push(...buildPairShards({
            pair,
            parsed: { ...parsed, words: added.words },
            meta,
            outDir,
            sources: findPackSources(pair, added.usedSources),
        }));
    }
    return manifest;
};
