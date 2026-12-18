#!/usr/bin/env node
// =============================================================================
// tool/dictionary/update_hans_glosses.mjs
//
// Writes tool/dictionary/data/zh_wiktionary_hans.tsv, the Simplified Chinese
// definitions the 简→简 pack is built from, out of the Chinese Wiktionary
// (CC BY-SA 4.0) as kaikki.org extracts it.
//
// kaikki.org replaces its dump every week under the same address, so the build
// cannot pin it. This script is run by hand instead, and its output is
// committed: the build reads the committed file, and a refresh shows up as a
// reviewable diff. The header records the dump's date and sha256.
//
// Steps: read every Mandarin sense of a Han headword (lib/wiktionary_zh.mjs),
// give it both scripts, convert the definition with opencc t2s, drop
// duplicates, then drop what was copied from the Ministry of Education
// dictionaries (lib/moe_overlap.mjs).
//
// USAGE:  node tool/dictionary/update_hans_glosses.mjs [--refresh]
//   --refresh  download the dump again even when one is cached.
// Needs opencc, bsdtar and xz, like build_packs.mjs.
// =============================================================================
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
    createReadStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createGunzip } from 'node:zlib';

import { filterMoeCopies, listMoeSegments } from './lib/moe_overlap.mjs';
import { assertOpenccAvailable, t2sBatch } from './lib/opencc.mjs';
import { loadCedict } from './lib/sources.mjs';
import {
    assignScripts, collapseScriptPairs, createParseStats, dedupeSenses, parseRecord,
} from './lib/wiktionary_zh.mjs';
import { readCsldRows, readIdiomsRows, readRevisedJson } from './reading-map/build_taiwan_reading_map.mjs';
import { HANS_GLOSSES_PATH, writeHansGlosses } from './lib/hans_glosses.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_DIR = resolve(SCRIPT_DIR, '../../.build/dictionary/zh_wiktionary');
const DUMP_URL = 'https://kaikki.org/zhwiktionary/raw-wiktextract-data.jsonl.gz';
const DUMP_PAGE = 'https://kaikki.org/zhwiktionary/rawdata.html';
const DUMP_GZ = resolve(WORK_DIR, 'raw-wiktextract-data.jsonl.gz');
const DUMP_DATE = resolve(WORK_DIR, 'dump-date.txt');

// The dump is about 220 MB compressed and 1.9 GB as JSONL; refuse far more.
const MAX_DUMP_GZ_BYTES = 1024 * 1024 * 1024;
// Fewer kept senses than this means the dump's shape changed.
const MIN_KEPT_SENSES = 50000;

// opencc takes one batch through a pipe; keep each batch moderate.
const T2S_BATCH = 50000;

const log = (msg) => console.error(msg);

const t2sAll = (strings) => {
    const out = [];
    for (let i = 0; i < strings.length; i += T2S_BATCH) {
        out.push(...t2sBatch(strings.slice(i, i + T2S_BATCH)));
    }
    return out;
};

const fetchDump = (refresh) => {
    if (!refresh && existsSync(DUMP_GZ) && existsSync(DUMP_DATE)) {
        log('    cached dump');
        return;
    }
    mkdirSync(WORK_DIR, { recursive: true });
    const page = execFileSync('curl', ['-fsSL', '--retry', '3', DUMP_PAGE]).toString();
    const date = page.match(/dated\s*(\d{4}-\d{2}-\d{2})/);
    if (date === null) {
        throw new Error(`no dump date on ${DUMP_PAGE}`);
    }
    log(`    fetching ${DUMP_URL}`);
    const part = `${DUMP_GZ}.part`;
    execFileSync('curl', ['-fsSL', '--retry', '3', '-o', part, DUMP_URL]);
    if (statSync(part).size > MAX_DUMP_GZ_BYTES) {
        throw new Error(`dump is ${statSync(part).size} bytes, over the ${MAX_DUMP_GZ_BYTES} cap`);
    }
    renameSync(part, DUMP_GZ);
    writeFileSync(DUMP_DATE, `${date[1]}\n`);
};

const readSensesAsync = async () => {
    const stats = createParseStats();
    const senses = [];
    const lines = createInterface({ input: createReadStream(DUMP_GZ).pipe(createGunzip()), crlfDelay: Infinity });
    for await (const line of lines) {
        if (line !== '') {
            senses.push(...parseRecord(JSON.parse(line), stats));
        }
    }
    return { senses, stats };
};

const main = async () => {
    assertOpenccAvailable();
    log('=== 简→简 definitions from the Chinese Wiktionary');
    fetchDump(process.argv.includes('--refresh'));
    const dumpDate = readFileSync(DUMP_DATE, 'utf8').trim();
    const dumpSha256 = createHash('sha256').update(readFileSync(DUMP_GZ)).digest('hex');
    log(`    dump ${dumpDate}, sha256 ${dumpSha256}`);

    log('--- reading senses');
    const { senses, stats } = await readSensesAsync();
    log(`    ${JSON.stringify(stats)}`);

    log('--- scripts');
    const titles = [...new Set(senses.map((s) => s.word))];
    const titleT2s = new Map(t2sAll(titles).map((t, i) => [titles[i], t]));
    assignScripts(senses, titleT2s, loadCedict());
    t2sAll(senses.map((s) => s.gloss)).forEach((hans, i) => {
        senses[i].hans = collapseScriptPairs(hans);
    });
    const unique = dedupeSenses(senses);
    log(`    ${unique.length} senses after removing ${senses.length - unique.length} duplicates`);

    log('--- MOE overlap');
    const segments = listMoeSegments(await readCsldRows(), await readIdiomsRows(), readRevisedJson());
    log(`    ${segments.length} MOE segments`);
    const { kept, stats: filterStats } = filterMoeCopies(unique, segments, t2sAll);
    log(`    ${JSON.stringify(filterStats)}`);
    if (kept.length < MIN_KEPT_SENSES) {
        throw new Error(`only ${kept.length} senses kept (< ${MIN_KEPT_SENSES}); the dump's shape likely changed`);
    }

    writeHansGlosses(kept, { dumpDate, dumpSha256 });
    log(`=== Done: ${kept.length} senses → ${HANS_GLOSSES_PATH}`);
};

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
