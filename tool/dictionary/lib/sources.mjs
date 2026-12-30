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
import { createHash } from 'node:crypto';
import {
    existsSync, mkdirSync, readFileSync, renameSync, statSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseFrequencyList, parseJmdictEntries } from './jmdict_senses.mjs';
import { parseKangxi } from './kangxi.mjs';
import { DICT_GS } from './schema.mjs';
import { parseReadingMapWords } from './word_splitters.mjs';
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

// FrequencyWords (OpenSubtitles, hermitdave/FrequencyWords): Japanese words by how often
// subtitles use them. Only the order of words is taken from it. Pinned to a commit.
const JA_FREQUENCY_URL = 'https://raw.githubusercontent.com/hermitdave/FrequencyWords/525f9b560de45753a5ea01069454e72e9aa541c6/content/2018/ja/ja_full.txt';
const JA_FREQUENCY_TXT = resolve(WORK_DIR, 'frequency_words/ja_full.txt');

// The reading map that splits the text of each Chinese source language on the
// reader page.
const READING_MAP_FILES = Object.freeze({ 'zh-Hant': 'taiwan_reading_map.txt', 'zh-Hans': 'zhuyin_reading_map.txt' });

// 《康熙字典》 as text, one entry per line (the text itself is public domain).
// Pinned to a commit and checked by SHA-256.
const KANGXI_URL = 'https://raw.githubusercontent.com/7468696e6b/kangxiDictText/b6d94ad625a8a332a44a3b4d5133d08e18c95ff4/kangxizidian-v3f.txt';
const KANGXI_SHA256 = 'c8758d3cf693315a4ed2d0d2b49b9a77fce1c8fd7562fd5b8b36b07abecae8a7';
const KANGXI_TXT = resolve(WORK_DIR, 'kangxi/kangxizidian-v3f.txt');

// What the counts of the Chinese words are taken from
// (update_chinese_word_counts.mjs), each pinned and checked by SHA-256.
const JIEBA_URL = 'https://raw.githubusercontent.com/fxsjy/jieba/67fa2e36e72f69d9134b8a1037b83fbb070b9775/extra_dict/dict.txt.big';
const JIEBA_SHA256 = 'b16011275c42955ccd81fc1adecc93a59dbb7926af69d93fc95d4943d40f6aad';
const TREEBANKS = Object.freeze({
    'zh-Hant': {
        url: 'https://raw.githubusercontent.com/UniversalDependencies/UD_Chinese-GSD/d01c0c04c7de341c85212f30c184d9b16a516ccc/zh_gsd-ud-train.conllu',
        sha256: 'e49c17c615b3492073825a5c2abcd68b5087d58686db0f314553ba103d3c65e9',
    },
    'zh-Hans': {
        url: 'https://raw.githubusercontent.com/UniversalDependencies/UD_Chinese-GSDSimp/b79a1c2f7ba7f9b264808d91c6886a67b7f847a3/zh_gsdsimp-ud-train.conllu',
        sha256: 'afa9d230acde5173c779d9a1b270a1da0c2174df47fbc74151c4c9958d113d02',
    },
});
// Project Gutenberg's numbers: 鏡花緣, 水滸傳, 封神演義, 儒林外史, 山水情.
const NOVELS = Object.freeze({
    23818: '0296d48102077d9a5aa5885f48978b3b002e2434721fc2a72f2c70c3aa22bfee',
    23863: '9d5b723b57f462545d412593870e7f48157829777b9329350a29bc44fd654789',
    23910: '390430ad7210e038614a50fe6e435be1ebb378f86017e0ab9a29558564b064fc',
    24032: '98a08c88b154cfef2e6a4436f124b1e29254839c04cf0bc4538ce1fc87610393',
    25146: '817c00335f2f577f54e2af293ac57927622bdbc88f226ccc6d998b27bba8ffa3',
});

// ── fetch (cached) ────────────────────────────────────────────────────────────

// Download `url` to `downloadPath`, unless `outPath` holds an earlier download
// already. Returns whether it downloaded.
const fetchFile = (url, outPath, downloadPath = outPath) => {
    if (existsSync(outPath) && statSync(outPath).size > 0) {
        console.error(`    cached: ${outPath.split('/').pop()}`);
        return false;
    }
    mkdirSync(dirname(outPath), { recursive: true });
    console.error(`    fetching: ${url}`);
    // Under another name until it is whole, so a broken download is not reused.
    execFileSync('curl', ['-fsSL', '--retry', '3', '-o', `${outPath}.part`, url]);
    renameSync(`${outPath}.part`, downloadPath);
    return true;
};

// Download a gzipped source + decompress to `outPath`, reusing a non-empty
// cache hit. The .db is always rebuilt from the cache, so the cache never makes
// a pack stale — delete .build/dictionary/ to force a fresh pull.
const fetchGz = (url, outPath) => {
    if (fetchFile(url, outPath, `${outPath}.gz`)) {
        execFileSync('gunzip', ['-f', `${outPath}.gz`]);
    }
};

// The text at `url`, cached at `path`; anything but the pinned content throws.
const readPinnedText = (url, path, sha256) => {
    fetchFile(url, path);
    const text = readFileSync(path, 'utf8');
    const actual = createHash('sha256').update(text).digest('hex');
    if (actual !== sha256) {
        throw new Error(`${path.split('/').pop()} SHA-256 mismatch: got ${actual}, expected ${sha256}`);
    }
    return text;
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
// surface → { zhuyin, pinyin, definition, allusion, examples } (the 釋義 and
// 典故說明 cells, one line each, and the 用法說明 example cells; moe_idioms.mjs
// makes the sense of them). Distinct from the reading-map's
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

    const idioms = new Map(); // surface -> { zhuyin, pinyin, definition, allusion, examples }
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

        const allusion = cleanIdiomCell(rows[r][iAllusion]);
        const examples = String(rows[r][iExamples] ?? '')
            .split(IDIOM_CELL_ESCAPE)
            .map((e) => e.replace(/\s+/g, ' ').trim())
            .filter((e) => e !== '');

        // Fail closed on a duplicate headword rather than silently dropping the
        // earlier sense's content (a plain Map.set overwrite has no counter/check).
        // The current pin has none; a future multi-sense re-pin would need
        // aggregation (cf. parseMoedict's 多音 array), a decision for whoever
        // re-pins — surfaced here loudly instead of shipping degraded content.
        if (idioms.has(surface)) {
            throw new Error(`成語典 duplicate headword: "${surface}" — parseIdiomsDict keeps one sense per surface; a multi-sense re-pin needs aggregation (see parseMoedict's 多音 handling)`);
        }
        idioms.set(surface, { zhuyin, pinyin, definition, allusion, examples });
    }

    return { idioms, stats: { candidates, blanked } };
};

export const loadIdioms = async () => parseIdiomsDict(await readIdiomsRows());

// ── CC-CEDICT (繁/简 bridge + 大陸 reading + English) ──────────────────────────

// Parse CC-CEDICT into one record per line: the 繁 (trad) + 简 (simp) forms,
// the 大陸 pinyin (numbered, verbatim — cjk_pack_words.mjs turns it into tone
// marks when it writes a pack), and the '|'-joined English glosses.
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

// JMdict with the senses of each entry kept apart (jmdict_senses.mjs).
export const loadJmdictEntries = () => {
    fetchGz(JMDICT_URL, JMDICT_XML);
    return parseJmdictEntries(readFileSync(JMDICT_XML, 'utf8'));
};

// Map(word → place) of the Japanese frequency list, 1 the most frequent.
export const loadJaFrequency = () => {
    fetchFile(JA_FREQUENCY_URL, JA_FREQUENCY_TXT);
    return parseFrequencyList(readFileSync(JA_FREQUENCY_TXT, 'utf8'));
};

// The words of the reader page's reading map for `sourceLang`, from the maps in
// `mapDir` (reading_maps.mjs).
export const loadReadingMapWords = (mapDir, sourceLang) => parseReadingMapWords(
    readFileSync(resolve(mapDir, READING_MAP_FILES[sourceLang]), 'utf8'),
);

// character → its senses in 《康熙字典》.
export const loadKangxi = () => parseKangxi(readPinnedText(KANGXI_URL, KANGXI_TXT, KANGXI_SHA256));

// ── Chinese word counts ───────────────────────────────────────────────────────

// The words of a script as build_packs.mjs leaves them, one a line.
export const toChineseWordsPath = (script) => resolve(WORK_DIR, `chinese_words/${script}.txt`);

export const loadJiebaWordList = () => readPinnedText(
    JIEBA_URL, resolve(WORK_DIR, 'chinese_word_counts/jieba.txt'), JIEBA_SHA256,
);

export const loadChineseTreebank = (script) => {
    const { url, sha256 } = TREEBANKS[script];
    return readPinnedText(url, resolve(WORK_DIR, `chinese_word_counts/${url.split('/').pop()}`), sha256);
};

// The texts of the novels, with the line breaks inside a sentence taken out.
export const loadChineseNovels = () => Object.entries(NOVELS).map(([id, sha256]) => readPinnedText(
    `https://www.gutenberg.org/cache/epub/${id}/pg${id}.txt`,
    resolve(WORK_DIR, `chinese_word_counts/pg${id}.txt`),
    sha256,
).replaceAll('\r', '').replace(/(?<=[\u3400-\u9fff，。])\n(?=[\u3400-\u9fff])/gu, ''));
