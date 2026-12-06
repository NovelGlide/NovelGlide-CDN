// =============================================================================
// tool/dictionary/lib/sources.mjs
//
// Fetch + parse the three upstream dictionary sources into structured records
// the pack assembler (build_packs.mjs) joins across:
//
//   • 教育部《國語辭典簡編本》 (繁中) — the AUTHORITY for all Chinese readings +
//     definitions. Reused via the SHA-pinned fetch in the reading-map pipeline
//     (readCsldRows); parsed here for the dictionary columns 注音一式 / 漢語拼音
//     / 釋義 (the reading-map only needed 注音). CC BY-ND 3.0 TW (verbatim +
//     format-conversion exempt, 使用說明 §一(四)).
//   • 教育部《成語典》 (繁中 idioms) — UNIONed into the 繁 packs (idioms win a surface
//     collision with 簡編本). Reused via the same SHA-pinned reading-map fetch
//     (readIdiomsRows); parsed here for 成語 / 注音 / 漢語拼音 / 釋義 / 典故說明 /
//     用法說明-例句 (the reading-map only needed 注音). Same CC BY-ND 3.0 TW.
//   • CC-CEDICT (MDBG) — the 繁/简 BRIDGE (each line carries both forms), the
//     大陸 reading for 简 packs, and English glosses. CC BY-SA 4.0.
//   • JMdict_e (EDRDG) — Japanese → English. CC BY-SA 4.0.
//
// Each source download is CACHED under .build/dictionary/<name>/ so iterating
// the assembler never re-pulls tens of MB. Parsers are pure (rows/text in,
// records out); fetch is the only I/O.
// =============================================================================
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DICT_GS } from './schema.mjs';
import {
    IDIOM_BIAN_MARKER, isAllHan, normalizeReading, readCsldRows, readIdiomsRows, syllableCount,
} from '../reading-map/build_taiwan_reading_map.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = execFileSync('git', ['-C', SCRIPT_DIR, 'rev-parse', '--show-toplevel'])
    .toString()
    .trim();
const WORK_DIR = resolve(REPO_ROOT, '.build/dictionary');

// CC-CEDICT (MDBG) — Traditional Simplified [pin1 yin1] /gloss/gloss/.
const CEDICT_URL = 'https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz';
const CEDICT_TXT = resolve(WORK_DIR, 'cc_cedict/cedict.txt');

// JMdict_e (EDRDG / Jim Breen). www host (the EDRDG TLS cert covers only www).
const JMDICT_URL = 'https://www.edrdg.org/pub/Nihongo/JMdict_e.gz';
const JMDICT_XML = resolve(WORK_DIR, 'jmdict/JMdict_e');

// ── fetch (cached) ────────────────────────────────────────────────────────────

// Download a gzipped source + decompress to `outPath`, reusing a non-empty
// cache hit. The .db is always rebuilt from the cache, so the cache never makes
// a pack stale — delete .build/dictionary/ to force a fresh pull.
const fetchGz = (url, outPath) => {
    if (existsSync(outPath) && statSync(outPath).size > 0) {
        console.error(`    cached: ${outPath.split('/').pop()}`);
        return;
    }
    mkdirSync(dirname(outPath), { recursive: true });
    console.error(`    fetching: ${url}`);
    const gz = `${outPath}.gz`;
    execFileSync('curl', ['-fsSL', '--retry', '3', '-o', gz, url]);
    execFileSync('gunzip', ['-f', gz]);
};

// ── 教育部 簡編本 (繁中) ────────────────────────────────────────────────────────

// Parse the 簡編本 rows into surface → readings (the dictionary shape). A
// polyphone (多音) word appears under multiple 多音排序 → multiple entries; each
// carries its own 注音 / 漢語拼音 / 釋義. Columns are looked up BY NAME (the
// column-drift guard — a renamed/moved 教育部 column fails loudly). Reading
// columns are normalised to per-char single-ASCII-space (verbatim syllables).
export const parseMoedict = (rows) => {
    const header = rows[0];
    const col = (name) => {
        const i = header.indexOf(name);
        if (i < 0) {
            throw new Error(`簡編本 column not found: "${name}" (header drift — headers: ${JSON.stringify(header)})`);
        }
        return i;
    };
    const iWord = col('字詞名');
    const iZhuyin = col('注音一式');
    const iPinyin = col('漢語拼音');
    const iGloss = col('釋義');

    const bySurface = new Map(); // 繁 surface -> [{ zhuyin, pinyin, gloss }]
    let kept = 0;

    for (let r = 1; r < rows.length; r += 1) {
        const surface = rows[r][iWord];
        // 教育部 釋義 cells carry literal Excel escapes (_x000D_ = CR) between
        // senses; strip them + any real newline, then collapse whitespace runs.
        const gloss = String(rows[r][iGloss] ?? '')
            .replace(/_x00(0d|0a)_/gi, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        if (typeof surface !== 'string' || surface === '' || gloss === '') {
            continue;
        }
        const zhuyin = normalizeReading(rows[r][iZhuyin]);
        const pinyin = normalizeReading(rows[r][iPinyin]);

        const list = bySurface.get(surface) ?? [];
        list.push({ zhuyin, pinyin, gloss });
        bySurface.set(surface, list);
        kept += 1;
    }

    return { bySurface, stats: { kept, surfaces: bySurface.size } };
};

export const loadMoedict = async () => parseMoedict(await readCsldRows());

// ── 教育部《成語典》(繁中 idioms) ───────────────────────────────────────────────

// Per-idiom display content labels (the release-approved subset: 釋義 + 典故說明
// + 用法說明-例句; the scholarly 典源 / 注解 / 書證 / 辨識 columns are excluded).
const IDIOM_LABEL_DEFINITION = '【釋義】';
const IDIOM_LABEL_ALLUSION = '【典故】';
const IDIOM_LABEL_EXAMPLES = '【例句】';
// 教育部 cells carry literal Excel escapes (_x000D_ = CR, _x000A_ = LF) between
// senses; the 用法說明-例句 cell also uses _x000D_ to SEPARATE its examples.
const IDIOM_CELL_ESCAPE = /_x00(?:0d|0a)_/gi;

// Collapse a 教育部 content cell to one line (strip the Excel escapes + real
// whitespace runs) — same shape as parseMoedict's 釋義 cleaner.
const cleanIdiomCell = (raw) => String(raw ?? '')
    .replace(IDIOM_CELL_ESCAPE, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// Parse 成語典 rows (raw array-of-arrays incl. header) into the DICTIONARY shape:
// surface → { zhuyin, pinyin, glossSegments }. Distinct from the reading-map's
// parseIdioms (which extracts only 本調/變調 readings for the FMM) — here we also
// pull the display content (釋義 / 典故說明 / 用法說明-例句) and keep only the 本調
// reading (the citation form before 「（變）」). Columns are looked up BY NAME (the
// column-drift guard). The 本調 reading is emitted per-character ONLY when its
// syllable count matches the surface's Han-char count: a consumer zips the
// reading onto each glyph, so a mismatch would misalign the ruby
// — on mismatch the reading is blanked (→ bare glyphs) and counted, so a 注音-column
// shape drift surfaces downstream as a blank-rate spike (fail-closed).
export const parseIdiomsDict = (rows) => {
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
    const iPinyin = col('漢語拼音');
    const iDefinition = col('釋義');
    const iAllusion = col('典故說明');
    const iExamples = col('用法說明-例句');

    const idioms = new Map(); // surface -> { zhuyin, pinyin, glossSegments }
    let candidates = 0;
    let blanked = 0;

    for (let r = 1; r < rows.length; r += 1) {
        const surface = rows[r][iWord];
        const definition = cleanIdiomCell(rows[r][iDefinition]);
        // Skip non-Han variant titles (~16 PUA forms) and any entry lacking a
        // 釋義 (not a dictionary entry — mirrors parseMoedict's gloss guard).
        if (typeof surface !== 'string' || surface === '' || !isAllHan(surface) || definition === '') {
            continue;
        }
        candidates += 1;
        const charCount = [...surface].length;

        // 本調 reading: citation form before 「（變）」, per column; emit per-char
        // only when the syllable count matches the glyph count (else blank).
        const zhuyinBenDiao = normalizeReading(String(rows[r][iZhuyin] ?? '').split(IDIOM_BIAN_MARKER)[0]);
        const pinyinBenDiao = normalizeReading(String(rows[r][iPinyin] ?? '').split(IDIOM_BIAN_MARKER)[0]);
        const zhuyin = syllableCount(zhuyinBenDiao) === charCount ? zhuyinBenDiao : '';
        const pinyin = syllableCount(pinyinBenDiao) === charCount ? pinyinBenDiao : '';
        if (zhuyin === '' || pinyin === '') {
            blanked += 1;
        }

        // Content segments (each becomes one DICT_GS unit → one display line):
        // 【釋義】…, 【典故】…, then a bare 【例句】 label + one 「・」 bullet per example.
        const glossSegments = [`${IDIOM_LABEL_DEFINITION}${definition}`];
        const allusion = cleanIdiomCell(rows[r][iAllusion]);
        if (allusion !== '') {
            glossSegments.push(`${IDIOM_LABEL_ALLUSION}${allusion}`);
        }
        const examples = String(rows[r][iExamples] ?? '')
            .split(IDIOM_CELL_ESCAPE)
            .map((e) => e.replace(/\s+/g, ' ').trim())
            .filter((e) => e !== '');
        if (examples.length > 0) {
            glossSegments.push(IDIOM_LABEL_EXAMPLES);
            for (const example of examples) {
                glossSegments.push(`・${example}`);
            }
        }

        // Fail closed on a duplicate headword rather than silently dropping the
        // earlier sense's content (a plain Map.set overwrite has no counter/check).
        // The current pin has none; a future multi-sense re-pin would need
        // aggregation (cf. parseMoedict's 多音 array), a decision for whoever
        // re-pins — surfaced here loudly instead of shipping degraded content.
        if (idioms.has(surface)) {
            throw new Error(`成語典 duplicate headword: "${surface}" — parseIdiomsDict keeps one sense per surface; a multi-sense re-pin needs aggregation (see parseMoedict's 多音 handling)`);
        }
        idioms.set(surface, { zhuyin, pinyin, glossSegments });
    }

    return { idioms, stats: { candidates, blanked } };
};

export const loadIdioms = async () => parseIdiomsDict(await readIdiomsRows());

// ── CC-CEDICT (繁/简 bridge + 大陸 reading + English) ──────────────────────────

// Parse CC-CEDICT into one record per line: the 繁 (trad) + 简 (simp) forms,
// the 大陸 pinyin (numbered, verbatim — the numbered→accented polish is the
// deferred reading-format ticket), and the '|'-joined English glosses.
export const parseCedict = (txt) => {
    const entries = []; // { trad, simp, pinyin, glosses }

    for (const raw of txt.split('\n')) {
        const line = raw.replace(/\r/g, '');
        if (line === '' || line.startsWith('#')) {
            continue;
        }
        const bi = line.indexOf('[');
        const ei = line.indexOf(']');
        if (bi < 0 || ei < bi) {
            continue;
        }
        const head = line.slice(0, bi).trim().split(/\s+/);
        const trad = head[0];
        const simp = head[1] ?? head[0];
        const pinyin = line.slice(bi + 1, ei).trim();
        const glosses = line.slice(ei + 1)
            .replace(/^\s*\/+/, '')
            .replace(/\/+\s*$/, '')
            .split('/')
            .map((g) => g.trim())
            .filter((g) => g !== '')
            .join(DICT_GS);
        if (trad === '' || pinyin === '' || glosses === '') {
            continue;
        }
        entries.push({ trad, simp, pinyin, glosses });
    }

    return entries;
};

export const loadCedict = () => {
    fetchGz(CEDICT_URL, CEDICT_TXT);
    return parseCedict(readFileSync(CEDICT_TXT, 'utf8'));
};

// ── JMdict (日→英) ─────────────────────────────────────────────────────────────

const XML_ENTITIES = [
    [/&lt;/g, '<'], [/&gt;/g, '>'], [/&quot;/g, '"'], [/&apos;/g, "'"], [/&amp;/g, '&'],
];
const stripTags = (s) => s.replace(/<[^>]*>/g, '').trim();
const decodeXml = (s) => XML_ENTITIES.reduce((acc, [re, ch]) => acc.replace(re, ch), s);

// Parse JMdict_e (one element per line) with a single-pass state machine, like
// the v1 awk module. Per <entry>: collect kanji forms (<keb>), readings (<reb>,
// kana), and English <gloss>; each kanji form becomes its own surface row with
// the '|'-joined readings + glosses, and a kana-only entry uses its first
// reading as the surface.
export const parseJmdict = (xml) => {
    const entries = []; // { surface, kana, glosses }
    let kebs = [];
    let rebs = [];
    let glosses = [];

    const flush = () => {
        if (rebs.length === 0 || glosses.length === 0) {
            return;
        }
        const kana = rebs.join(DICT_GS);
        const gloss = glosses.join(DICT_GS);
        const surfaces = kebs.length > 0 ? kebs : [rebs[0]];
        for (const surface of surfaces) {
            entries.push({ surface, kana, glosses: gloss });
        }
    };

    for (const line of xml.split('\n')) {
        if (line.includes('<entry>')) {
            kebs = [];
            rebs = [];
            glosses = [];
            continue;
        }
        if (line.includes('</entry>')) {
            flush();
            continue;
        }
        if (line.includes('<keb>')) {
            const t = stripTags(line);
            if (t !== '') {
                kebs.push(t);
            }
            continue;
        }
        if (line.includes('<reb>')) {
            const t = stripTags(line);
            if (t !== '') {
                rebs.push(t);
            }
            continue;
        }
        if (line.includes('<gloss')) {
            // JMdict_e is English-only; skip any tagged non-English gloss defensively.
            if (line.includes('xml:lang="') && !line.includes('xml:lang="eng"')) {
                continue;
            }
            const t = decodeXml(stripTags(line));
            if (t !== '') {
                glosses.push(t);
            }
        }
    }

    return entries;
};

export const loadJmdict = () => {
    fetchGz(JMDICT_URL, JMDICT_XML);
    return parseJmdict(readFileSync(JMDICT_XML, 'utf8'));
};
