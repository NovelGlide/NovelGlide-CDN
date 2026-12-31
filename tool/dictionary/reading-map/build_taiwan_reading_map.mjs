#!/usr/bin/env node
// =============================================================================
// tool/dictionary/reading-map/build_taiwan_reading_map.mjs
//
// Generates the TAIWAN reading map (taiwan_reading_map.txt) — the data behind
// a consumer's 台灣注音 reading mode. Run ON DEMAND.
//
// USAGE: node tool/dictionary/reading-map/build_taiwan_reading_map.mjs [--out <dir>]
// The map is written to <dir>, default: next to this script. Run `npm ci` in
// tool/dictionary first.
//
// WHY: CC-CEDICT (the 大陸 / 漢語拼音 path) encodes mainland Putonghua readings,
// systematically wrong for Taiwan (息→ㄒㄧ should ㄒㄧˊ; 故事→大陸輕聲 should ㄍㄨˋㄕˋ;
// 了 default should ˙ㄌㄜ). This map sources TAIWAN-standard readings from the
// 教育部《國語辭典簡編本》 (primary, modern-usage subset) with the 《重編國語辭典
// 修訂本》 filling single-character gaps, and the runtime FMM segments it.
//
// OUTPUT FORMAT (a build INPUT for a consumer):
//   <surface>\t<本調>[\t<讀音>]      one entry per line
// 本調 (col1) is the citation reading shown when 口語變調 is OFF; the optional 讀音
// (col2) is the read-aloud (變調) form shown when ON — present ONLY on 成語典 idiom
// lines. col2's PRESENCE marks the surface as an idiom whose reading is
// authoritative: the engine emits it verbatim and skips the generic 一/不 sandhi
// rule (so 數一數二 stays 本調, 一毛不拔 becomes ㄧˋ — both per 成語典, no rule guesswork).
// Each 注音 is per-Han-character, one syllable per character joined by a single ASCII
// space; 輕聲 carries a LEADING ˙ (教育部 convention, e.g. ˙ㄌㄜ). Readings are
// reproduced VERBATIM from 教育部 — only the inter-syllable separator is normalised
// (簡編本/成語典 use full-width 　, 重編 uses ASCII space → single ASCII space).
// Single-character lines are per-character DEFAULTS; multi-character lines are word
// segmentation anchors (簡編本 words are kept WHOLE — NOT pruned — so the FMM can
// segment e.g. 系統｜一致 correctly; pruning once dropped the segmentation sandhi needs).
//
// SOURCES + merge priority (v2 — WORD_OVERRIDES > IDIOM_OVERRIDES > 成語典 > 簡編本 > 重編):
//   • 成語典 (idioms): the AUTHORITY for idiom readings (Taiwan-colloquial, e.g.
//     血=ㄒㄧㄝˇ, 場=ㄔㄤˇ — not the 重編 文言 forms); supplies the read-aloud col2 via
//     its inline 「（變）」 marker, overriding 簡編本 on overlap.
//   • 簡編本 (concised): single-char defaults AND every word as a segmentation
//     anchor (no longer pruned).
//   • 重編 (revised): single-char defaults ONLY, for chars 簡編本 lacks. Its ~161k
//     entries include archaic words/readings, so its WORDS are intentionally NOT
//     added — they would mis-read modern prose, defeating the 簡編本-modern intent.
//   • `多音排序` is the dictionary's SENSE order, NOT a frequency rank (了
//     排序1=ㄌㄧㄠˇ, ˙ㄌㄜ=排序2). So a char whose everyday reading
//     isn't its first is corrected by CHAR_OVERRIDES — each override value is verified to be one of the char's
//     OWN 簡編本 readings (verbatim, never invented).
//
// LICENSE: 教育部 dictionaries are 創用CC 姓名標示-禁止改作 3.0 臺灣 (CC BY-ND 3.0 TW).
// 教育部 使用說明 §一(四) exempts 字碼改換 / non-content-altering format conversion
// from the no-derivatives clause, so reshaping the UNALTERED readings into this map
// is permitted; the header stamps the required attribution. Readings ship verbatim.
// =============================================================================
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
    existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import readXlsxFile from 'read-excel-file/node';

import { resolveOutDir } from '../lib/out_dir.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = execFileSync('git', ['-C', SCRIPT_DIR, 'rev-parse', '--show-toplevel'])
    .toString()
    .trim();

// 簡編本 (concised): a single XLSX inside the official zip. The dated filename
// changes on each 教育部 release; tool/dictionary/reading-map/update_sources.mjs
// rewrites these pins (filename and SHA-256) in place.
const CSLD_FILE = 'dict_concised_2014_20260929';
const CSLD_URL = `https://language.moe.gov.tw/001/Upload/Files/site_content/M0001/respub/download/${CSLD_FILE}.zip`;
const CSLD_CACHE_DIR = resolve(REPO_ROOT, '.build/dictionary/moedict');
const CSLD_XLSX = resolve(CSLD_CACHE_DIR, `${CSLD_FILE}.xlsx`);

// 重編 (revised): g0v's xz-compressed JSON (char-default fallback only). Pinned
// to a commit, not a branch: a branch moves and would break the SHA-256 pin below.
// The cache names carry the commit so a re-pin never reuses the old download.
const REVISED_COMMIT = '925fa834d228d7e781d1bf9b6d0a7fe718cea308';
const REVISED_URL = `https://github.com/g0v/moedict-data/raw/${REVISED_COMMIT}/dict-revised.json.xz`;
const REVISED_XZ = resolve(CSLD_CACHE_DIR, `dict-revised-${REVISED_COMMIT.slice(0, 12)}.json.xz`);
const REVISED_JSON = resolve(CSLD_CACHE_DIR, `dict-revised-${REVISED_COMMIT.slice(0, 12)}.json`);

// 重編 (revised) as 教育部 publishes it: a single XLSX inside the official zip.
// build_taiwan_variant_map.mjs reads it for its 「…的異體字」 rows,
// build_taiwan_word_readings.mjs for its readings, and build_packs.mjs for its
// words; the pin lives here because update_sources.mjs re-pins every source in this one file.
const REVISED_XLSX_FILE = 'dict_revised_2015_20260929';
const REVISED_ZIP_URL = `https://language.moe.gov.tw/001/Upload/Files/site_content/M0001/respub/download/${REVISED_XLSX_FILE}.zip`;
const REVISED_XLSX = resolve(CSLD_CACHE_DIR, `${REVISED_XLSX_FILE}.xlsx`);

// 成語典 (idioms): a single XLSX inside the official zip — the AUTHORITY for idiom
// readings (教育部, Taiwan-colloquial: 血=ㄒㄧㄝˇ, 場=ㄔㄤˇ, not the 重編 文言 forms).
// Its 注音 column carries the read-aloud (變調) form inline via a 「（變）」 marker.
const IDIOMS_FILE = 'dict_idioms_2020_20260929';
const IDIOMS_URL = `https://language.moe.gov.tw/001/Upload/Files/site_content/M0001/respub/download/${IDIOMS_FILE}.zip`;
const IDIOMS_XLSX = resolve(CSLD_CACHE_DIR, `${IDIOMS_FILE}.xlsx`);

// Build-input integrity. Each download is pinned to the exact
// upstream artifact this map was derived from — a mismatch means upstream
// changed (re-pin only after VERIFYING the new release) or the transfer was
// tampered/corrupt; either way fail closed rather than parse unknown bytes.
// Re-pin: `node tool/dictionary/reading-map/update_sources.mjs --write`.
const CSLD_ZIP_SHA256 = '5bab99dac44ad7a6ccdcf481e770e8aca05ede7445c4cc25b8199e0e5df64cf2';
const REVISED_XZ_SHA256 = '5cc4ec0efd7e549621edf9b46d261989230c1729d9dc2c8e2056f4b21c8a93da';
const REVISED_ZIP_SHA256 = '65a24fff76d0fbfa078541f39761bb9f302bdf7ad6bb48be4ce1052d1b49f609';
const IDIOMS_ZIP_SHA256 = '33dc230ceb126cccfe3dc6e17e3b38b99618b8d6c6ff85ee911493065dc2850e';

// Decompression ceilings (zip-bomb guard) — the decompressed input is rejected
// past a generous bound (簡編本 XLSX ~7 MB, 重編 JSON ~80 MB today) before it
// reaches the parser, so a crafted archive can't exhaust memory at parse time.
const MAX_CSLD_XLSX_BYTES = 20 * 1024 * 1024;
const MAX_REVISED_JSON_BYTES = 160 * 1024 * 1024;
const MAX_IDIOMS_XLSX_BYTES = 20 * 1024 * 1024;
const MAX_REVISED_XLSX_BYTES = 80 * 1024 * 1024;

const OUT_FILE = 'taiwan_reading_map.txt';

// Han = the BMP Han blocks, inside what a consumer treats as Han. Astral Han
// is excluded so the runtime's UTF-16 code-unit advance stays index-aligned.
const HAN_CHAR = /^[㐀-鿿豈-﫿]$/;

// Longest map key (in characters); caps the runtime FMM probe window.
const MAX_WORD_LEN = 8;

// Output safety ceilings (fail-closed). v2 keeps every 簡編本 word (no pruning) +
// 成語典 idioms + char defaults (~53k entries, ~1 MB) — exceeding these signals a
// parse/format regression.
const MAX_ENTRIES = 80000;
const MAX_BYTES = 2 * 1024 * 1024;
// Malformed-row drop-rate ceiling: > this fraction of candidate words dropped for
// syllable-count mismatch signals the 注音 separator / column shape drifted.
const MAX_DROP_RATE = 0.02;

// `多音排序` is sense-order, not frequency, so a character whose everyday reading
// isn't its first one must be pinned: the neutral-tone 語助詞 (else 了→ㄌㄧㄠˇ,
// 的→ㄉㄧˋ leak in as the standalone default), and everyday words such as 還 (first
// ㄏㄨㄢˊ, "give back") or 都 (first ㄉㄨ, "capital"). Each value MUST be one of that
// char's own 簡編本 readings (verified at build — an unmatched override is dropped + warned, never invented).
// Curated by the maintainer. Ambiguous chars (地/得/子/頭/什/呀) keep the dictionary
// default deliberately: the renderer picks their reading by the text around them
// (its taiwan_context_rules.txt). Word readings are unaffected (了解→ㄌㄧㄠˇ ㄐㄧㄝˇ via FMM).
export const CHAR_OVERRIDES = {
    了: '˙ㄌㄜ', 的: '˙ㄉㄜ', 著: '˙ㄓㄜ', 們: '˙ㄇㄣ', 麼: '˙ㄇㄜ', 呢: '˙ㄋㄜ',
    吧: '˙ㄅㄚ', 啊: '˙ㄚ', 嘛: '˙ㄇㄚ', 啦: '˙ㄌㄚ', 囉: '˙ㄌㄛ',
    那: 'ㄋㄚˋ',
    哩: '˙ㄌㄧ', 罷: '˙ㄅㄚ', 兒: 'ㄦ', 阿: 'ㄚ',
    還: 'ㄏㄞˊ', 都: 'ㄉㄡ', 給: 'ㄍㄟˇ', 沒: 'ㄇㄟˊ', 更: 'ㄍㄥˋ', 倒: 'ㄉㄠˋ',
    曾: 'ㄘㄥˊ', 樂: 'ㄌㄜˋ', 嚇: 'ㄒㄧㄚˋ', 乾: 'ㄍㄢ', 彈: 'ㄊㄢˊ',
    倆: 'ㄌㄧㄚˇ', 占: 'ㄓㄢˋ', 吭: 'ㄎㄥ', 哦: 'ㄛˊ', 喔: 'ㄛ', 噢: 'ㄛ',
    埤: 'ㄆㄧˊ', 塞: 'ㄙㄞ', 姊: 'ㄐㄧㄝˇ', 姥: 'ㄌㄠˇ', 娜: 'ㄋㄚˋ', 娩: 'ㄇㄧㄢˇ',
    帖: 'ㄊㄧㄝˇ', 怔: 'ㄌㄥˋ', 悖: 'ㄅㄟˋ', 扛: 'ㄎㄤˊ', 摟: 'ㄌㄡˇ', 撈: 'ㄌㄠ',
    杓: 'ㄕㄠˊ', 桔: 'ㄐㄩˊ', 楞: 'ㄌㄥˋ', 沮: 'ㄐㄩˇ', 漲: 'ㄓㄤˇ', 炮: 'ㄆㄠˋ',
    盛: 'ㄕㄥˋ', 祇: 'ㄓˇ', 秘: 'ㄇㄧˋ', 累: 'ㄌㄟˋ', 繆: 'ㄇㄧㄠˋ', 翹: 'ㄑㄧㄠˋ',
    臊: 'ㄙㄠˋ', 莎: 'ㄕㄚ', 菲: 'ㄈㄟ', 虫: 'ㄔㄨㄥˊ', 蜚: 'ㄈㄟ', 褶: 'ㄓㄜˊ',
    趿: 'ㄊㄚ', 逮: 'ㄉㄞˇ', 鎬: 'ㄍㄠˇ',
};

// Maintainer-curated WORD readings, for three kinds of polyphonic compound:
//   • one in NEITHER 簡編本 NOR 重編 (著裝, 變調), which neither the word map nor the
//     char-default fallback reads right;
//   • one 簡編本 lists, whose first reading isn't the one modern prose uses: 東西
//     (first "east and west"), and 那裡 / 那些 / 那樣 / 那般 (first the question
//     word, now mostly written 哪), and 所長 (first "what one is good at", now mostly
//     the head of an institute). The value is another of 簡編本's own readings of
//     that word;
//   • 記得, which 簡編本 gives only as ㄐㄧˋ ˙ㄉㄜ and the maintainer pinned to ㄉㄜˊ.
// Each value COMPOSES the 教育部 per-character readings (no reading is invented —
// every syllable is one of that char's 教育部 readings; this only pins WHICH reading
// the compound uses, e.g. 著=ㄓㄨㄛˊ not the ˙ㄓㄜ default). Extend as edge cases
// surface. These bypass pruning (always emitted as word entries).
export const WORD_OVERRIDES = {
    著裝: 'ㄓㄨㄛˊ ㄓㄨㄤ',
    變調: 'ㄅㄧㄢˋ ㄉㄧㄠˋ',
    記得: 'ㄐㄧˋ ㄉㄜˊ',
    東西: 'ㄉㄨㄥ ˙ㄒㄧ',
    那裡: 'ㄋㄚˋ ㄌㄧˇ',
    那些: 'ㄋㄚˋ ㄒㄧㄝ',
    那樣: 'ㄋㄚˋ ㄧㄤˋ',
    那般: 'ㄋㄚˋ ㄅㄢ',
    所長: 'ㄙㄨㄛˇ ㄓㄤˇ',
};

// Maintainer-curated 本調-enumeration idioms ABSENT from 教育部《成語典》 (a curated dict
// that omits some common idioms). Their 一 is enumerative (一…二 parallel) → 本調, but
// with no 成語典 col2 the generic rule would wrongly sandhi it (一→ㄧˋ). Each carries
// { benDiao, readAloud }: 本調 (col1, citation — what 口語變調 OFF shows) + the
// read-aloud form (col2, ON — with any 不 sandhi already applied: 說一不二 不→ㄅㄨˊ
// before 二). Readings COMPOSE 教育部 簡編本 per-char readings (none invented). This is
// the mitigation for the 成語典 gap — extend as review surfaces more.
export const IDIOM_OVERRIDES = {
    獨一無二: { benDiao: 'ㄉㄨˊ ㄧ ㄨˊ ㄦˋ', readAloud: 'ㄉㄨˊ ㄧ ㄨˊ ㄦˋ' },
    說一不二: { benDiao: 'ㄕㄨㄛ ㄧ ㄅㄨˋ ㄦˋ', readAloud: 'ㄕㄨㄛ ㄧ ㄅㄨˊ ㄦˋ' },
    殺一儆百: { benDiao: 'ㄕㄚ ㄧ ㄐㄧㄥˇ ㄅㄞˇ', readAloud: 'ㄕㄚ ㄧ ㄐㄧㄥˇ ㄅㄞˇ' },
};

export const isAllHan = (surface) => {
    const chars = [...surface];
    return chars.length > 0 && chars.every((c) => HAN_CHAR.test(c));
};

// Normalise a 教育部 注音 string to the canonical per-character form: split on any
// whitespace (簡編本 full-width 　 / 重編 ASCII space), drop empties, rejoin with a
// single ASCII space. The per-character 注音 itself is untouched (verbatim).
export const normalizeReading = (raw) => String(raw ?? '')
    .split(/[\s　]+/)
    .filter((s) => s !== '')
    .join(' ');

export const syllableCount = (normalized) => (normalized === '' ? 0 : normalized.split(' ').length);

// ── pure parsers ────────────────────────────────────────────────────────────

// Parse 簡編本 rows (raw array-of-arrays incl. header). Returns single-character
// entries grouped by char (each {order, zhuyin}) + the multi-character word map.
// The header is asserted by column NAME (the column-drift guard — a renamed/moved
// 教育部 column fails the build loudly instead of silently emitting a wrong map).
export const parseCsld = (rows) => {
    const header = rows[0];
    const col = (name) => {
        const i = header.indexOf(name);
        if (i < 0) {
            throw new Error(`簡編本 column not found: "${name}" (header drift — headers: ${JSON.stringify(header)})`);
        }
        return i;
    };
    const iWord = col('字詞名');
    const iOrder = col('多音排序');
    const iZhuyin = col('注音一式');

    const charEntries = new Map(); // char -> [{ order, zhuyin }]
    const words = new Map(); // surface -> { order, zhuyin }
    let malformed = 0;
    let wordCandidates = 0;

    for (let r = 1; r < rows.length; r += 1) {
        const row = rows[r];
        const surface = row[iWord];
        const zhuyin = normalizeReading(row[iZhuyin]);
        const order = Number(row[iOrder]) || 0;
        if (typeof surface !== 'string' || surface === '' || zhuyin === '' || !isAllHan(surface)) {
            continue;
        }
        const chars = [...surface];
        if (chars.length === 1) {
            const list = charEntries.get(surface) ?? [];
            list.push({ order, zhuyin });
            charEntries.set(surface, list);
        } else {
            if (chars.length > MAX_WORD_LEN) {
                continue;
            }
            wordCandidates += 1;
            if (syllableCount(zhuyin) !== chars.length) {
                malformed += 1; // 注音 syllable count ≠ Han count → separator/format drift
                continue;
            }
            // Polyphonic word (rare): keep the lowest 多音排序 (the primary sense).
            const existing = words.get(surface);
            if (existing === undefined || order < existing.order) {
                words.set(surface, { order, zhuyin });
            }
        }
    }
    return {
        charEntries,
        words: new Map([...words].map(([k, v]) => [k, v.zhuyin])),
        stats: { malformed, wordCandidates },
    };
};

// Parse 重編 JSON. Returns single-character defaults (first heteronym's bopomofo)
// ONLY — its words are intentionally excluded (archaic). PUA/rare titles like
// "{[8ff0]}" are skipped (not all-Han).
export const parseRevised = (json) => {
    const chars = new Map(); // char -> zhuyin
    for (const entry of json) {
        const title = entry?.title;
        if (typeof title !== 'string' || [...title].length !== 1 || !isAllHan(title)) {
            continue;
        }
        const bopomofo = normalizeReading(entry?.heteronyms?.[0]?.bopomofo);
        if (bopomofo === '' || syllableCount(bopomofo) !== 1) {
            continue;
        }
        if (!chars.has(title)) {
            chars.set(title, bopomofo);
        }
    }
    return { chars };
};

// 「（變）」 marker splitting the citation reading from the read-aloud (變調) form in
// the 成語典 注音 column (full- or half-width parens; verified single-occurrence —
// no idiom carries multiple 「（變）」 / 又音).
export const IDIOM_BIAN_MARKER = /[（(]變[）)]/;

// Parse 成語典 rows (raw array-of-arrays incl. header). Returns the idiom map —
// surface → { benDiao, readAloud } — where 本調 is the citation reading and 讀音 is
// the read-aloud (變調) form (= 本調 when the idiom carries no 「（變）」 marker). The
// header is asserted by column NAME (column-drift guard, like parseCsld). Non-Han
// surfaces (~16 PUA / variant titles) and over-long surfaces are skipped; a 本調
// whose syllable count ≠ Han count is dropped (format drift), and a malformed 變調
// falls back to 本調 (fail-safe — never breaks the 1:1 reading↔char invariant).
export const parseIdioms = (rows) => {
    const header = rows[0];
    const col = (name) => {
        const i = header.indexOf(name);
        if (i < 0) {
            throw new Error(`成語典 column not found: "${name}" (header drift — headers: ${JSON.stringify(header)})`);
        }
        return i;
    };
    const iWord = col('成語');
    const iZhuyin = col('注音');

    const idioms = new Map(); // surface -> { benDiao, readAloud }
    let malformed = 0;
    let droppedReadAloud = 0;
    let candidates = 0;

    for (let r = 1; r < rows.length; r += 1) {
        const surface = rows[r][iWord];
        const rawZhuyin = rows[r][iZhuyin];
        if (typeof surface !== 'string' || surface === '' || !isAllHan(surface)
            || typeof rawZhuyin !== 'string' || rawZhuyin === '') {
            continue;
        }
        const chars = [...surface];
        if (chars.length > MAX_WORD_LEN) {
            continue;
        }
        candidates += 1;

        // Split 本調 from the read-aloud (變調) form on 「（變）」.
        const parts = rawZhuyin.split(IDIOM_BIAN_MARKER);
        const benDiao = normalizeReading(parts[0]);
        if (syllableCount(benDiao) !== chars.length) {
            malformed += 1; // 注音 syllable count ≠ Han count → separator/format drift
            continue;
        }

        // Read-aloud form: the 變調 syllables when present + well-formed, else 本調.
        let readAloud = benDiao;
        if (parts.length >= 2) {
            const variant = normalizeReading(parts[1]);
            if (parts.length === 2 && syllableCount(variant) === chars.length) {
                readAloud = variant;
            } else {
                droppedReadAloud += 1; // malformed / multiple 「（變）」 — keep 本調 (fail-safe)
            }
        }
        idioms.set(surface, { benDiao, readAloud });
    }
    return { idioms, stats: { malformed, droppedReadAloud, candidates } };
};

// Build the per-character default table: CHAR_OVERRIDES (verified against the
// char's own 簡編本 readings) → 簡編本 lowest 多音排序 → 重編 first heteronym.
export const buildCharDefaults = (csldCharEntries, revisedChars) => {
    const defaults = new Map();
    const warnings = [];
    for (const [char, entries] of csldCharEntries) {
        const override = CHAR_OVERRIDES[char];
        if (override !== undefined) {
            if (entries.some((e) => e.zhuyin === override)) {
                defaults.set(char, override);
                continue;
            }
            warnings.push(`override ${char}→${override} not among 簡編本 readings ${JSON.stringify(entries.map((e) => e.zhuyin))}; using default`);
        }
        // Lowest 多音排序 = the primary sense (monophonic entries are order 0).
        const primary = entries.reduce((a, b) => (b.order < a.order ? b : a));
        defaults.set(char, primary.zhuyin);
    }
    // 重編 fills chars 簡編本 lacks entirely.
    let revisedFill = 0;
    for (const [char, zhuyin] of revisedChars) {
        if (!defaults.has(char)) {
            defaults.set(char, zhuyin);
            revisedFill += 1;
        }
    }
    // Overrides for chars absent from 簡編本 single-char entries (shouldn't happen
    // for the curated 語助詞 set, but assert so a bad override surfaces).
    for (const char of Object.keys(CHAR_OVERRIDES)) {
        if (!csldCharEntries.has(char)) {
            warnings.push(`override char ${char} has no 簡編本 single-char entry`);
        }
    }
    return { defaults, revisedFill, warnings };
};

// Build the word segmentation + reading map (v2). Merge priority, low→high (last
// write wins): 簡編本 → 成語典 → IDIOM_OVERRIDES → WORD_OVERRIDES.
//   • 簡編本 words are kept WHOLE — NOT pruned. The FMM needs every word as a
//     segmentation anchor (系統｜一致); pruning the "reading == char-default concat"
//     ones once dropped exactly that. col1 only (readAloud null).
//   • 成語典 idioms override 簡編本 on overlap with the authoritative reading and
//     carry the read-aloud col2 (its presence = "idiom — emit verbatim, skip the
//     generic 一/不 rule").
//   • IDIOM_OVERRIDES (maintainer-curated 本調-enumeration idioms 成語典 omits) override
//     成語典/簡編本 with a read-aloud col2, so branch A suppresses the generic 一 rule.
//   • WORD_OVERRIDES (maintainer-curated word readings) win over everything;
//     col1 only, syllable-count-validated.
export const buildWordMap = (csldWords, idioms) => {
    const map = new Map(); // surface -> { benDiao, readAloud: string | null }
    const stats = {
        csld: 0, idioms: 0, idiomsOverlapCsld: 0, idiomOverrides: 0, overrides: 0,
    };

    // 簡編本: every word as a segmentation anchor (citation reading, no col2).
    for (const [surface, zhuyin] of csldWords) {
        map.set(surface, { benDiao: zhuyin, readAloud: null });
        stats.csld += 1;
    }

    // 成語典: authoritative idiom reading + read-aloud col2; overrides 簡編本.
    for (const [surface, entry] of idioms) {
        if (map.has(surface)) {
            stats.idiomsOverlapCsld += 1;
        }
        map.set(surface, { benDiao: entry.benDiao, readAloud: entry.readAloud });
        stats.idioms += 1;
    }

    // 成語典-gap idiom overrides (maintainer-curated 本調-enumeration idioms 成語典 omits):
    // idiom entries (col2 = read-aloud) so branch A suppresses the generic 一 rule.
    for (const [surface, { benDiao, readAloud }] of Object.entries(IDIOM_OVERRIDES)) {
        const col1 = normalizeReading(benDiao);
        const col2 = normalizeReading(readAloud);
        const n = [...surface].length;
        if (!isAllHan(surface) || syllableCount(col1) !== n || syllableCount(col2) !== n) {
            throw new Error(`IDIOM_OVERRIDES malformed: ${surface}`);
        }
        map.set(surface, { benDiao: col1, readAloud: col2 });
        stats.idiomOverrides += 1;
    }

    // WORD_OVERRIDES: curated word readings — highest priority, always win.
    for (const [surface, raw] of Object.entries(WORD_OVERRIDES)) {
        const zhuyin = normalizeReading(raw);
        if (!isAllHan(surface) || syllableCount(zhuyin) !== [...surface].length) {
            throw new Error(`WORD_OVERRIDES malformed: ${surface}→${raw}`);
        }
        map.set(surface, { benDiao: zhuyin, readAloud: null });
        stats.overrides += 1;
    }

    return { map, stats };
};

// Assemble the final committed text (header + sorted lines). char defaults are
// col1-only (`char\t注音`); word entries are `surface\t本調`, or — for 成語典 idioms —
// `surface\t本調\t讀音` (col2 = read-aloud 變調 form).
export const emitMapText = (charDefaults, wordMap, meta) => {
    const idiomCount = [...wordMap.values()].filter((e) => e.readAloud !== null).length;
    const lines = [
        '# NovelGlide Taiwan reading map (台灣注音, 教育部讀音引擎).',
        '# DERIVED FROM 教育部《成語典》(idiom readings) + 《國語辭典簡編本》(words + char defaults)',
        '#   + 《重編國語辭典修訂本》(single-char fallback);',
        '# 中華民國教育部 (Ministry of Education, R.O.C.), 創用CC 姓名標示-禁止改作 3.0 臺灣 (CC BY-ND 3.0 TW).',
        '# Readings reproduced VERBATIM (format conversion only, per 教育部 使用說明 §一(四)); not modified.',
        `#   成語典 https://dict.idioms.moe.edu.tw/ (檔 ${meta.idiomsFile})  簡編本 https://dict.concised.moe.edu.tw/ (檔 ${meta.csldFile})  重編 https://dict.revised.moe.edu.tw/`,
        `# Generated by NovelGlide's reading-map generator (kept outside this repo) on ${meta.stamp}`,
        '# Format: <surface>\\t<本調>[\\t<讀音>]  (per-char, single ASCII space; 輕聲 = leading ˙;',
        '#   col2 讀音 = read-aloud 變調 form, present on 成語典 idiom lines only).',
        `# ${charDefaults.size} char defaults + ${wordMap.size} words (${idiomCount} 成語典 idioms w/ 讀音).`,
    ];
    const charLines = [...charDefaults.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    for (const [char, reading] of charLines) {
        lines.push(`${char}\t${reading}`);
    }
    const wordLines = [...wordMap.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    for (const [surface, entry] of wordLines) {
        lines.push(entry.readAloud === null
            ? `${surface}\t${entry.benDiao}`
            : `${surface}\t${entry.benDiao}\t${entry.readAloud}`);
    }
    return `${lines.join('\n')}\n`;
};

// ── I/O (impure) ──────────────────────────────────────────────────────────────

const verifySha256 = (path, expected, label) => {
    const actual = createHash('sha256').update(readFileSync(path)).digest('hex');
    if (actual !== expected) {
        throw new Error(
            `${label} SHA-256 mismatch — got ${actual}, expected ${expected}. `
            + 'Upstream changed or the download is corrupt/tampered; re-pin '
            + 'only after verifying the new release.',
        );
    }
};

const assertSizeUnder = (path, maxBytes, label) => {
    const size = statSync(path).size;
    if (size > maxBytes) {
        throw new Error(`${label} decompressed to ${size} bytes, over the ${maxBytes} cap (zip-bomb guard).`);
    }
};

const ensureCsldXlsx = () => {
    if (existsSync(CSLD_XLSX) && statSync(CSLD_XLSX).size > 0) {
        return;
    }
    console.error(`fetching 簡編本 → ${CSLD_XLSX}`);
    mkdirSync(CSLD_CACHE_DIR, { recursive: true });
    const zip = resolve(CSLD_CACHE_DIR, `${CSLD_FILE}.zip`);
    execFileSync('curl', ['-fsSL', '--retry', '3', '-o', zip, CSLD_URL]);
    verifySha256(zip, CSLD_ZIP_SHA256, '簡編本 zip');
    execFileSync('bsdtar', ['-xf', zip, '-C', CSLD_CACHE_DIR]);
    if (!existsSync(CSLD_XLSX)) {
        throw new Error(`簡編本 XLSX not found after unzip: ${CSLD_XLSX}`);
    }
    assertSizeUnder(CSLD_XLSX, MAX_CSLD_XLSX_BYTES, '簡編本 XLSX');
};

const ensureRevisedJson = () => {
    if (existsSync(REVISED_JSON) && statSync(REVISED_JSON).size > 0) {
        return;
    }
    console.error(`fetching 重編 → ${REVISED_JSON}`);
    mkdirSync(CSLD_CACHE_DIR, { recursive: true });
    execFileSync('curl', ['-fsSL', '--retry', '3', '-o', REVISED_XZ, REVISED_URL]);
    verifySha256(REVISED_XZ, REVISED_XZ_SHA256, '重編 .xz');
    execFileSync('bash', ['-c', `xz -dc "${REVISED_XZ}" > "${REVISED_JSON}"`]);
    assertSizeUnder(REVISED_JSON, MAX_REVISED_JSON_BYTES, '重編 JSON');
};

const ensureIdiomsXlsx = () => {
    if (existsSync(IDIOMS_XLSX) && statSync(IDIOMS_XLSX).size > 0) {
        return;
    }
    console.error(`fetching 成語典 → ${IDIOMS_XLSX}`);
    mkdirSync(CSLD_CACHE_DIR, { recursive: true });
    const zip = resolve(CSLD_CACHE_DIR, `${IDIOMS_FILE}.zip`);
    execFileSync('curl', ['-fsSL', '--retry', '3', '-o', zip, IDIOMS_URL]);
    verifySha256(zip, IDIOMS_ZIP_SHA256, '成語典 zip');
    execFileSync('bsdtar', ['-xf', zip, '-C', CSLD_CACHE_DIR]);
    if (!existsSync(IDIOMS_XLSX)) {
        throw new Error(`成語典 XLSX not found after unzip: ${IDIOMS_XLSX}`);
    }
    assertSizeUnder(IDIOMS_XLSX, MAX_IDIOMS_XLSX_BYTES, '成語典 XLSX');
};

const ensureRevisedXlsx = () => {
    if (existsSync(REVISED_XLSX) && statSync(REVISED_XLSX).size > 0) {
        return;
    }
    console.error(`fetching 重編 XLSX → ${REVISED_XLSX}`);
    mkdirSync(CSLD_CACHE_DIR, { recursive: true });
    const zip = resolve(CSLD_CACHE_DIR, `${REVISED_XLSX_FILE}.zip`);
    execFileSync('curl', ['-fsSL', '--retry', '3', '-o', zip, REVISED_ZIP_URL]);
    verifySha256(zip, REVISED_ZIP_SHA256, '重編 zip');
    execFileSync('bsdtar', ['-xf', zip, '-C', CSLD_CACHE_DIR]);
    if (!existsSync(REVISED_XLSX)) {
        throw new Error(`重編 XLSX not found after unzip: ${REVISED_XLSX}`);
    }
    assertSizeUnder(REVISED_XLSX, MAX_REVISED_XLSX_BYTES, '重編 XLSX');
};

// Exported so the Dictionary v2 pack builder (tool/dictionary/lib/sources.mjs)
// reuses this SHA-pinned, cached 簡編本 fetch instead of duplicating the pin.
export const readCsldRows = async () => {
    ensureCsldXlsx();
    // read-excel-file returns the workbook as [{ sheet, data }] (one entry per
    // sheet); unwrap to the raw array-of-arrays (header in row 0). The by-name
    // header assert in parseCsld is the column-drift guard.
    const wb = await readXlsxFile(CSLD_XLSX);
    return Array.isArray(wb[0]) ? wb : wb[0].data;
};

export const readIdiomsRows = async () => {
    ensureIdiomsXlsx();
    // Same workbook shape as 簡編本: read-excel-file returns [{ sheet, data }];
    // unwrap to the raw array-of-arrays (header row 0). parseIdioms's by-name
    // header assert is the column-drift guard.
    const wb = await readXlsxFile(IDIOMS_XLSX);
    return Array.isArray(wb[0]) ? wb : wb[0].data;
};

// Exported so the 简→简 gloss generator (tool/dictionary/update_hans_glosses.mjs)
// compares Wiktionary against the same SHA-pinned 重編本 snapshot.
export const readRevisedJson = () => {
    ensureRevisedJson();
    return JSON.parse(readFileSync(REVISED_JSON, 'utf8'));
};

// Exported for the generators beside it and build_packs.mjs: the official 重編 release, with the
// file name it is credited by.
export const readRevisedRows = async () => {
    ensureRevisedXlsx();
    const wb = await readXlsxFile(REVISED_XLSX);
    return { file: REVISED_XLSX_FILE, rows: Array.isArray(wb[0]) ? wb : wb[0].data };
};

const main = async () => {
    const outPath = resolve(resolveOutDir(process.argv, SCRIPT_DIR), OUT_FILE);
    const rows = await readCsldRows();
    const csld = parseCsld(rows);
    console.error(`簡編本: ${csld.charEntries.size} chars, ${csld.words.size} words (malformed dropped: ${csld.stats.malformed}/${csld.stats.wordCandidates})`);

    const csldDropRate = csld.stats.wordCandidates === 0 ? 0 : csld.stats.malformed / csld.stats.wordCandidates;
    if (csldDropRate > MAX_DROP_RATE) {
        throw new Error(`簡編本 malformed word drop-rate ${(csldDropRate * 100).toFixed(1)}% > ${MAX_DROP_RATE * 100}% — 注音 separator/column shape likely drifted`);
    }

    const { idioms, stats: idiomStats } = parseIdioms(await readIdiomsRows());
    console.error(`成語典: ${idioms.size} idioms (malformed dropped: ${idiomStats.malformed}/${idiomStats.candidates}, 變調 dropped: ${idiomStats.droppedReadAloud})`);

    const idiomDropRate = idiomStats.candidates === 0 ? 0 : idiomStats.malformed / idiomStats.candidates;
    if (idiomDropRate > MAX_DROP_RATE) {
        throw new Error(`成語典 malformed drop-rate ${(idiomDropRate * 100).toFixed(1)}% > ${MAX_DROP_RATE * 100}% — 注音 column shape likely drifted`);
    }

    const revised = parseRevised(readRevisedJson());
    console.error(`重編: ${revised.chars.size} single-char readings (fallback)`);

    const { defaults, revisedFill, warnings } = buildCharDefaults(csld.charEntries, revised.chars);
    warnings.forEach((w) => console.error(`WARN ${w}`));
    console.error(`char defaults: ${defaults.size} (重編 filled ${revisedFill})`);

    const { map: wordMap, stats } = buildWordMap(csld.words, idioms);
    console.error(`words: ${wordMap.size} | ${JSON.stringify(stats)}`);

    const total = defaults.size + wordMap.size;
    if (total > MAX_ENTRIES) {
        throw new Error(`entry count ${total} > ${MAX_ENTRIES} ceiling`);
    }

    const stamp = new Date().toISOString().slice(0, 10);
    const out = emitMapText(defaults, wordMap, { stamp, csldFile: CSLD_FILE, idiomsFile: IDIOMS_FILE });
    if (Buffer.byteLength(out, 'utf8') > MAX_BYTES) {
        throw new Error(`output ${Buffer.byteLength(out, 'utf8')} bytes > ${MAX_BYTES} ceiling`);
    }

    // Atomic emit: write a sibling .tmp then rename (same dir → same filesystem,
    // no cross-mount EXDEV; a throw before this point never leaves a partial map).
    const tmp = `${outPath}.tmp`;
    writeFileSync(tmp, out);
    renameSync(tmp, outPath);
    const sizeKb = (statSync(outPath).size / 1024).toFixed(0);
    console.error(`wrote ${outPath} (${sizeKb} KB, ${total} entries)`);
};

// Run only as a CLI, not when imported by tests.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((e) => { console.error(e); process.exit(1); });
}
