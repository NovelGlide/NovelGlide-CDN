#!/usr/bin/env node
// =============================================================================
// tool/dictionary/reading-map/build_reading_map.mjs
//
// Generates the traditional-native Chinese reading map (zhuyin_reading_map.txt)
// — the data behind a consumer's "zhuyin-pro" reading engine. Run ON DEMAND
// (not in the dictionary pack build).
//
// USAGE: node tool/dictionary/reading-map/build_reading_map.mjs [--out <dir>]
// The map is written to <dir>, default: next to this script. Run `npm ci` in
// tool/dictionary first.
//
// WHY: pinyin-pro's polyphonic (破音字) dictionary is SIMPLIFIED-keyed, so on
// TRADITIONAL books multi-character polyphonic words read wrong (銀行→xíng not
// háng, 音樂→lè not yuè, …). CC-CEDICT IS keyed on the traditional surface with
// correct WORD-level readings, so we derive a compact reading map from it and
// segment in JS (forward-maximum-matching) at runtime.
//
// OUTPUT FORMAT (a build INPUT for a consumer):
//   <surface>\t<numbered-pinyin>            one entry per line
// Numbered pinyin is CANONICAL: lowercase, ü (never u:/v), neutral tone = 5,
// space-separated, exactly one syllable per Han character. Single-character
// lines are the per-character DEFAULTS; multi-character lines are PRUNED to only
// the words whose reading differs from the concatenation of their characters'
// defaults (the polyphonic-disambiguating set — 銀行 kept, 圖書館 dropped).
//
// LICENSE: the emitted map is DERIVED from CC-CEDICT (CC BY-SA 4.0); the
// share-alike obligation carries to the derived file (header stamps it). The
// per-character defaults are resolved with pinyin-pro (MIT) at build time, so a
// consumer needs no pinyin-pro at runtime.
// =============================================================================
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { pinyin } from 'pinyin-pro';

import { resolveOutDir } from '../lib/out_dir.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = execFileSync('git', ['-C', SCRIPT_DIR, 'rev-parse', '--show-toplevel'])
    .toString()
    .trim();

const CEDICT_URL = 'https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz';
const CEDICT_CACHE = resolve(REPO_ROOT, '.build/dictionary/cc_cedict/cedict.txt');
const OUT_FILE = 'zhuyin_reading_map.txt';

// Han = the BMP ranges a consumer treats as Han (/[㐀-鿿豈-﫿]/). Astral Han
// (Ext-B+) is excluded on BOTH sides so the runtime's UTF-16-code-unit
// advance stays index-aligned.
const HAN_CHAR = /^[㐀-鿿豈-﫿]$/;

// Longest map key (in characters). Disambiguating words are almost all ≤4 Han;
// capping keeps the runtime FMM probe window small and bounds maxLen.
const MAX_WORD_LEN = 8;

// Corrections for pinyin-pro's isolated-character defaults that are wrong for
// modern Mandarin (its 於 defaults to the archaic wū, not yú). Canonical numbered
// form. Feeds BOTH the default table AND the pruning comparison so they agree.
// Keep tiny + only obvious errors.
const CHAR_OVERRIDES = {
    於: 'yu2',
};

// Canonicalise one numbered-pinyin syllable: lowercase, u:/v → ü, neutral
// tone 0 → 5 (CC-CEDICT already uses 5; pinyin-pro emits 0). A trailing digit is
// the tone; an absent digit is treated as neutral (5).
const canonSyllable = (syllable) => {
    const lowered = syllable.toLowerCase().replace(/u:/g, 'ü').replace(/v/g, 'ü');
    const m = lowered.match(/^([a-zü]+)([0-5]?)$/);
    if (!m) {
        return lowered;
    }
    const base = m[1];
    const tone = m[2] === '' || m[2] === '0' ? '5' : m[2];
    return base + tone;
};

const canonReading = (reading) => reading.trim().split(/\s+/).map(canonSyllable).join(' ');

const isAllHan = (surface) => {
    const chars = [...surface];
    return chars.every((c) => HAN_CHAR.test(c));
};

// Fetch + decompress CC-CEDICT into the shared cache if it isn't already there
// (the bash pipeline's dict_fetch_gz caches it at the same path).
const ensureCedict = () => {
    if (existsSync(CEDICT_CACHE) && statSync(CEDICT_CACHE).size > 0) {
        return;
    }
    console.error(`fetching CC-CEDICT → ${CEDICT_CACHE}`);
    mkdirSync(dirname(CEDICT_CACHE), { recursive: true });
    execFileSync('bash', ['-c',
        `curl -fsSL --retry 3 -o "${CEDICT_CACHE}.gz" "${CEDICT_URL}" && gunzip -f "${CEDICT_CACHE}.gz"`]);
};

// Parse CC-CEDICT lines → { trad, simp, reading } records. The upstream line
// format is `Trad Simp [pin1 yin1] /gloss/`, CRLF-terminated, `#` for comments.
const parseCedict = (text) => {
    const records = [];
    for (const rawLine of text.split('\n')) {
        const line = rawLine.replace(/\r/g, '');
        if (line === '' || line.startsWith('#')) {
            continue;
        }
        const bi = line.indexOf('[');
        const ei = line.indexOf(']');
        if (bi < 0 || ei < 0 || ei < bi) {
            continue;
        }
        const head = line.slice(0, bi).trim().split(' ');
        const trad = head[0];
        const simp = head.length >= 2 ? head[1] : head[0];
        const reading = line.slice(bi + 1, ei).trim();
        if (!trad || !reading) {
            continue;
        }
        records.push({ trad, simp, reading });
    }
    return records;
};

const main = () => {
    const outPath = resolve(resolveOutDir(process.argv, SCRIPT_DIR), OUT_FILE);
    ensureCedict();
    const records = parseCedict(readFileSync(CEDICT_CACHE, 'utf8'));
    console.error(`parsed ${records.length} CC-CEDICT records`);

    // ── 1. Per-character default table — every unique BMP-Han character across
    //       all surfaces, default reading from pinyin-pro (override-corrected).
    const chars = new Set();
    for (const { trad, simp } of records) {
        for (const c of [...trad, ...simp]) {
            if (HAN_CHAR.test(c)) {
                chars.add(c);
            }
        }
    }
    const charDefault = new Map();
    for (const c of chars) {
        if (CHAR_OVERRIDES[c]) {
            charDefault.set(c, CHAR_OVERRIDES[c]);
            continue;
        }
        const got = pinyin(c, { toneType: 'num', type: 'array' })[0] ?? '';
        // pinyin-pro echoes the char itself when it has no reading — skip those.
        if (got && got !== c) {
            charDefault.set(c, canonSyllable(got));
        }
    }
    console.error(`char defaults: ${charDefault.size}`);

    // ── 2. Pruned word map — keep a multi-char surface iff its reading differs
    //       from the concatenation of its characters' defaults. Drop non-Han,
    //       over-length, and syllable-count-mismatched (erhua fusion) entries.
    const words = new Map();
    const stats = { nonHan: 0, lenCap: 0, sylMismatch: 0, noDefault: 0, sameAsDefault: 0, conflict: 0 };
    for (const { trad, simp, reading } of records) {
        const canon = canonReading(reading);
        const syllables = canon.split(' ');
        for (const surface of new Set([trad, simp])) {
            const surfaceChars = [...surface];
            if (surfaceChars.length < 2) {
                continue;
            }
            if (surfaceChars.length > MAX_WORD_LEN || !isAllHan(surface)) {
                stats.nonHan += surfaceChars.length > MAX_WORD_LEN ? 0 : 1;
                stats.lenCap += surfaceChars.length > MAX_WORD_LEN ? 1 : 0;
                continue;
            }
            if (syllables.length !== surfaceChars.length) {
                stats.sylMismatch += 1;
                continue;
            }
            const defaults = surfaceChars.map((c) => charDefault.get(c));
            if (defaults.some((d) => d === undefined)) {
                stats.noDefault += 1;
                continue;
            }
            if (defaults.join(' ') === canon) {
                stats.sameAsDefault += 1;
                continue;
            }
            const existing = words.get(surface);
            if (existing === undefined) {
                words.set(surface, canon);
            } else if (existing !== canon) {
                // Surface already kept with a different reading — a genuinely
                // polyphonic WORD (rare). Keep the first; the second is dropped.
                stats.conflict += 1;
            }
        }
    }
    console.error(`words kept: ${words.size} | dropped: ${JSON.stringify(stats)}`);

    // ── 3. Emit — header (BY-SA attribution + provenance) then sorted lines.
    const stamp = new Date().toISOString().slice(0, 10);
    const lines = [
        '# NovelGlide Chinese reading map (zhuyin-pro engine data).',
        '# DERIVED FROM CC-CEDICT (https://cc-cedict.org), licensed CC BY-SA 4.0;',
        '# this derived file inherits the BY-SA share-alike obligation.',
        '# Per-character defaults resolved with pinyin-pro (MIT) at build time.',
        `# Generated by NovelGlide's reading-map generator (kept outside this repo) on ${stamp}`,
        '# Format: <surface>\\t<numbered-pinyin>  (lowercase, ü, neutral tone = 5).',
        `# ${charDefault.size} char defaults + ${words.size} disambiguating words.`,
    ];
    const charLines = [...charDefault.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    const wordLines = [...words.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    for (const [surface, reading] of [...charLines, ...wordLines]) {
        lines.push(`${surface}\t${reading}`);
    }
    const out = lines.join('\n') + '\n';
    writeFileSync(outPath, out);

    const sizeKb = (statSync(outPath).size / 1024).toFixed(0);
    console.error(`wrote ${outPath} (${sizeKb} KB, ${charLines.length + wordLines.length} entries)`);
};

main();
