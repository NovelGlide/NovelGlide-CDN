#!/usr/bin/env node
// =============================================================================
// tool/dictionary/build_packs.mjs
//
// Builds the Dictionary v2 PACK set — one SQLite db per (sourceLang, glossLang)
// pair — plus the manifest that a consumer's signed-asset pipeline downloads.
// Replaces the v1 single-bundled-db builder; the packs are download-on-demand
// build artifacts (never committed), produced at release time + uploaded behind
// the dictionary asset delegation.
//
// PACKS (source → gloss; English is the floor — unsupported pairs fall back to
// the source's en pack at runtime, so every source ships an en pack):
//   繁→繁 · 繁→简 · 繁→英      (教育部 簡編本 + 成語典: reading + 釋義/內容; 简 = opencc t2s)
//   简→繁 · 简→简 · 简→英      (CC-CEDICT simp/大陸拼音/英 bridge → 教育部 釋義/成語內容)
//   日→英                      (JMdict)
//
// A consumer keeps its own list of the pairs; it does not read this file.
//
// SOURCING:
//   • ALL Chinese readings + definitions are 教育部 (繁, authoritative). 简 glosses
//     are opencc t2s of the 教育部 釋義 (= 萌典 approach; the SAFE 繁→简 direction,
//     applied ONLY to gloss text — surfaces come native: 繁 from 教育部, 简 from
//     CC-CEDICT, so the dangerous s2t direction is never used).
//   • 繁 universe = 教育部 簡編本; 简 universe = CC-CEDICT simp; ja = JMdict.
//   • 繁 reading = 教育部 注音 + 漢語拼音 (verbatim). 简 reading = CC-CEDICT 大陸
//     拼音 (numbered, verbatim — accented formatting is a deferred ticket).
//
// SCOPE: 教育部 = 簡編本 (45k modern defined words) ∪《成語典》(idioms — 釋義 +
// 典故說明 + 用法說明-例句; an idiom wins a 繁 surface collision). 重編 gloss
// coverage stays a deliberate follow-up (keeps packs small + uses verified columns).
//
// USAGE:  node tool/dictionary/build_packs.mjs   (idempotent; caches downloads)
// =============================================================================
import { createHash } from 'node:crypto';
import {
    mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { assertOpenccAvailable, t2sBatch } from './lib/opencc.mjs';
import { countEntries, createPackDb, DICT_GS, encodeRecord } from './lib/schema.mjs';
import {
    loadCedict, loadIdioms, loadJmdict, loadMoedict,
} from './lib/sources.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_DIR = resolve(SCRIPT_DIR, '../../.build/dictionary');
const OUT_DIR = resolve(WORK_DIR, 'dist');

// asset_storage hard ceiling (_maxAssetBytes) — a pack over this can't download.
const MAX_PACK_BYTES = 64 * 1024 * 1024;
// Floor row counts — a pack far below signals a parse/join regression (empty or
// half-built pack) and fails the build closed rather than shipping a stub.
// Floors are set just under the measured counts. 繁→繁 / 繁→簡 draw only from the
// two SHA-pinned 教育部 sources (簡編本 ∪ 成語典), so their counts are deterministic
// → a tight floor pins the idiom UNION (a dropped-idiom regression falls to ~45k).
// The CC-CEDICT-bound packs (繁→英, 简→*, ja) get looser floors that tolerate an
// upstream refresh while still catching an empty / half-built pack.
const MIN_ROWS = {
    'zh-Hant-zh-Hant': 48000,
    'zh-Hant-zh-Hans': 48000,
    'zh-Hant-en': 30000,
    'zh-Hans-zh-Hant': 35000,
    'zh-Hans-zh-Hans': 35000,
    'zh-Hans-en': 80000,
    'ja-en': 100000,
};

// 成語典 reading blank-rate ceiling (fail-closed). A 本調 whose syllable count ≠
// Han-char count is emitted with an EMPTY reading (so a consumer's per-char
// reading view renders bare glyphs instead of misaligned ruby). Only ~0.02% of
// idioms legitimately blank; a spike means the 注音 column shape drifted — mirror
// the reading-map's MAX_DROP_RATE fail-closed check rather than WARN-and-ship.
const MAX_READING_BLANK_RATE = 0.02;

const log = (msg) => console.error(msg);
const packKey = (source, gloss) => `${source}-${gloss}`;

// Merge multiple GS-gloss strings into one deduped GS-string — for collapsing
// the several CC-CEDICT entries (or 教育部 多音 senses) that share one head into
// a single gloss cell.
const mergeGlosses = (glossStrings) => {
    const seen = new Set();
    for (const s of glossStrings) {
        for (const g of s.split(DICT_GS)) {
            if (g !== '') {
                seen.add(g);
            }
        }
    }
    return [...seen].join(DICT_GS);
};

// ── pack assembly ─────────────────────────────────────────────────────────────

// The 繁 gloss cell for one idiom, per gloss script. 繁: its labeled segments
// joined verbatim by DICT_GS. 简: each segment t2s'd INDIVIDUALLY then joined —
// the 0x1D DICT_GS control char is never fed to opencc (mirrors the 简-bridge's
// per-gloss t2s). Every segment is in the shared glossT2s map (main folds them in).
const idiomGlossHant = (idiom) => idiom.glossSegments.join(DICT_GS);
const idiomGlossHans = (idiom, glossT2s) => idiom.glossSegments
    .map((seg) => glossT2s.get(seg) ?? seg)
    .join(DICT_GS);

// Build all 7 packs' record arrays from the parsed sources + the 教育部 gloss→简
// t2s map. Returns Map<packKey, { sourceLang, glossLang, records }> where each
// record is the encodeRecord shape { surface, readingZhuyin, readingPinyin, glosses }.
const assemblePacks = (moedict, idioms, cedict, jmdict, glossT2s) => {
    const packs = new Map();
    const add = (sourceLang, glossLang, record) => {
        const key = packKey(sourceLang, glossLang);
        const pack = packs.get(key) ?? { sourceLang, glossLang, records: [] };
        pack.records.push(record);
        packs.set(key, pack);
    };

    // 繁 head → its CC-CEDICT English glosses (the 繁→英 join).
    const cedictByTrad = new Map();
    for (const e of cedict) {
        const list = cedictByTrad.get(e.trad) ?? [];
        list.push(e);
        cedictByTrad.set(e.trad, list);
    }

    // 繁-source packs — universe = 教育部 簡編本 ∪《成語典》(idioms win a surface
    // collision); reading from 教育部, gloss in each script.
    const tradSurfaces = new Set([...moedict.bySurface.keys(), ...idioms.keys()]);
    for (const surface of tradSurfaces) {
        const enGloss = mergeGlosses((cedictByTrad.get(surface) ?? []).map((e) => e.glosses));
        const idiom = idioms.get(surface);

        // 成語典 wins: one row/pack — its 本調 reading + labeled content blob.
        if (idiom !== undefined) {
            add('zh-Hant', 'zh-Hant', { surface, readingZhuyin: idiom.zhuyin, readingPinyin: idiom.pinyin, glosses: idiomGlossHant(idiom) });
            add('zh-Hant', 'zh-Hans', { surface, readingZhuyin: idiom.zhuyin, readingPinyin: idiom.pinyin, glosses: idiomGlossHans(idiom, glossT2s) });
            if (enGloss !== '') {
                add('zh-Hant', 'en', { surface, readingZhuyin: idiom.zhuyin, readingPinyin: idiom.pinyin, glosses: enGloss });
            }
            continue;
        }

        // 簡編本 entry (per 多音 row) — surface is guaranteed present here (it is in
        // the union but not an idiom, so it came from 簡編本).
        for (const { zhuyin, pinyin, gloss } of moedict.bySurface.get(surface)) {
            add('zh-Hant', 'zh-Hant', { surface, readingZhuyin: zhuyin, readingPinyin: pinyin, glosses: gloss });
            add('zh-Hant', 'zh-Hans', { surface, readingZhuyin: zhuyin, readingPinyin: pinyin, glosses: glossT2s.get(gloss) ?? '' });

            // 繁→英: 教育部 reading + CC-CEDICT English; skip when no English exists.
            if (enGloss !== '') {
                add('zh-Hant', 'en', { surface, readingZhuyin: zhuyin, readingPinyin: pinyin, glosses: enGloss });
            }
        }
    }

    // 简-source packs — universe = CC-CEDICT simp; reading = 大陸拼音 (CC-CEDICT).
    // 简→繁 / 简→简 bridge to 教育部 by the entry's OWN 繁 head (authoritative
    // per-entry 繁/简 pairing, never blind s2t); the 繁 head may be a 簡編本 word or
    // a《成語典》idiom (idioms win); no 教育部 head → floor to 简→英.
    for (const { trad, simp, pinyin, glosses } of cedict) {
        add('zh-Hans', 'en', { surface: simp, readingZhuyin: '', readingPinyin: pinyin, glosses });

        const idiom = idioms.get(trad);
        const moe = moedict.bySurface.get(trad);
        if (idiom === undefined && moe === undefined) {
            // No 教育部 head (簡編本 or 成語典) for this 繁 form: 简→繁/简→简 fall back
            // to the en floor.
            continue;
        }
        const tradGlossHant = idiom !== undefined
            ? idiomGlossHant(idiom)
            : mergeGlosses(moe.map((e) => e.gloss));
        const tradGlossHans = idiom !== undefined
            ? idiomGlossHans(idiom, glossT2s)
            : mergeGlosses(moe.map((e) => glossT2s.get(e.gloss) ?? ''));
        add('zh-Hans', 'zh-Hant', { surface: simp, readingZhuyin: '', readingPinyin: pinyin, glosses: tradGlossHant });
        add('zh-Hans', 'zh-Hans', { surface: simp, readingZhuyin: '', readingPinyin: pinyin, glosses: tradGlossHans });
    }

    // ja-source pack — JMdict surfaces; reading = かな ('|'-joined) in the pinyin slot.
    for (const { surface, kana, glosses } of jmdict) {
        add('ja', 'en', { surface, readingZhuyin: '', readingPinyin: kana, glosses });
    }

    return packs;
};

// ── write + manifest ──────────────────────────────────────────────────────────

const sha256File = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

const main = async () => {
    log('=== Building Dictionary v2 packs ===');
    assertOpenccAvailable();

    // Load sources (cached downloads).
    log('--- 教育部 簡編本');
    const moedict = await loadMoedict();
    log(`    ${moedict.stats.surfaces} surfaces, ${moedict.stats.kept} entries`);

    log('--- 教育部《成語典》');
    const { idioms, stats: idiomStats } = await loadIdioms();
    const blankRate = idiomStats.candidates === 0 ? 0 : idiomStats.blanked / idiomStats.candidates;
    log(`    ${idioms.size} idioms (reading blanked: ${idiomStats.blanked}/${idiomStats.candidates} = ${(blankRate * 100).toFixed(1)}%)`);
    if (blankRate > MAX_READING_BLANK_RATE) {
        throw new Error(`成語典 reading blank-rate ${(blankRate * 100).toFixed(1)}% > ${MAX_READING_BLANK_RATE * 100}% — 注音 column shape likely drifted`);
    }

    log('--- CC-CEDICT');
    const cedict = loadCedict();
    log(`    ${cedict.length} entries`);

    log('--- JMdict');
    const jmdict = loadJmdict();
    log(`    ${jmdict.length} surface rows`);

    // One opencc t2s pass over every distinct 繁 gloss → 简 (shared by 繁→简 and
    // 简→简): 簡編本 釋義 + every《成語典》content segment (labeled — each
    // segment t2s'd individually so DICT_GS never reaches opencc).
    log('--- opencc t2s (教育部 釋義 + 成語典 內容 → 简)');
    const idiomSegments = [...idioms.values()].flatMap((e) => e.glossSegments);
    const uniqueGlosses = [...new Set([
        ...[...moedict.bySurface.values()].flat().map((e) => e.gloss),
        ...idiomSegments,
    ])];
    const converted = t2sBatch(uniqueGlosses);
    const glossT2s = new Map(uniqueGlosses.map((g, i) => [g, converted[i]]));
    log(`    ${uniqueGlosses.length} glosses converted`);

    // Assemble + write each pack; collect manifest rows.
    const packs = assemblePacks(moedict, idioms, cedict, jmdict, glossT2s);
    rmSync(OUT_DIR, { recursive: true, force: true });
    mkdirSync(OUT_DIR, { recursive: true });

    const manifest = [];
    for (const [key, { sourceLang, glossLang, records }] of [...packs].sort((a, b) => a[0].localeCompare(b[0]))) {
        const recordsPath = resolve(OUT_DIR, `${key}.records`);
        const dbPath = resolve(OUT_DIR, `${key}.db`);
        writeFileSync(recordsPath, `${records.map(encodeRecord).join('\n')}\n`);
        createPackDb(dbPath, recordsPath);
        rmSync(recordsPath, { force: true });

        const rows = countEntries(dbPath);
        const sizeBytes = statSync(dbPath).size;
        const floor = MIN_ROWS[key] ?? 0;
        if (rows < floor) {
            throw new Error(`pack ${key}: ${rows} rows < floor ${floor} (parse/join regression)`);
        }
        if (sizeBytes > MAX_PACK_BYTES) {
            throw new Error(`pack ${key}: ${sizeBytes} bytes > ${MAX_PACK_BYTES} cap (split needed)`);
        }
        const sha = sha256File(dbPath);
        // Content-address on disk (like build_fonts.sh) so the publish
        // `aws s3 sync` maps dist 1:1 onto R2 — the file name must equal the
        // basename a consumer resolves from the manifest id via p.basename(id).
        const addressedName = `${key}.${sha}.db`;
        renameSync(dbPath, resolve(OUT_DIR, addressedName));
        manifest.push({
            id: `dictionary/${addressedName}`,
            sha256: sha,
            sizeBytes,
            sourceLang,
            glossLang,
        });
        log(`    ${key}: ${rows} rows, ${(sizeBytes / 1024 / 1024).toFixed(1)} MB`);
    }

    // Versioned catalog envelope ({version, generation, items}) — the
    // shape a consumer parses. `generation` is the monotonic publish
    // counter the signing/publish step bumps + signs; emitted as 1
    // for the first publish.
    const catalog = { version: 1, generation: 1, items: manifest };
    writeFileSync(resolve(OUT_DIR, 'manifest.json'), `${JSON.stringify(catalog, null, 2)}\n`);
    log(`=== Done: ${manifest.length} packs → ${OUT_DIR}`);
};

main().catch((e) => { console.error(e); process.exit(1); });
