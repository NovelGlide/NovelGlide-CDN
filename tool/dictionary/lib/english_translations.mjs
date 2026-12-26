// =============================================================================
// tool/dictionary/lib/english_translations.mjs
//
// The Japanese and Chinese equivalents the English → 日 / 繁 / 简 packs add to
// each Wiktionary sense. The packs are the English → English pack with one
// more column: a sense with no equivalent still shows its English definition,
// so every pack has every word from day one.
//
// Where an equivalent comes from, first match wins (spec 字典.md, 「翻譯從哪裡來」):
//   1. our own rows in data/translations/<pair>.tsv, which may also override
//      or correct what Wiktionary gives;
//   2. the Wiktionary translation table of the sense (kaikki.org keeps it per
//      sense). For 繁 only an equivalent Wiktionary tags as Taiwan's, or one
//      that passes the 繁 checks (english_translation_checks.mjs), is taken.
// A sense is found by its key: the headword, part of speech and definition,
// hashed (toSenseKey). Wiktionary senses have no stable id, so a reworded
// definition gets a new key, and its row in the data file no longer matches:
// the build lists those rows, for someone to move to the new sense or delete.
//
// The data files are one row per sense, tab-separated, with a header:
//   headword  pos  key  translation  source  status
//   • translation  one or more equivalents, joined by TRANSLATION_SEPARATOR
//   • source       where it comes from (TRANSLATION_SOURCES); a model's draft
//                  is `model:<model id>`
//   • status       draft or reviewed (reviewed: a person checked it)
// =============================================================================
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
export const TRANSLATIONS_DIR = resolve(SCRIPT_DIR, '../data/translations');

// The packs that add equivalents, by their manifest pair, with the language
// of the equivalents.
export const TRANSLATION_PAIRS = ['en-ja', 'en-zh-Hant', 'en-zh-Hans'];

export const TRANSLATION_HEADER = ['headword', 'pos', 'key', 'translation', 'source', 'status'];
export const TRANSLATION_SEPARATOR = '、';
export const TRANSLATION_STATUSES = new Set(['draft', 'reviewed']);

// The sources a data row may name. The ids are what the manifest's source
// list is built from (english_wiktionary.mjs), so a new one needs its entry in
// pack_sources.mjs too.
export const TRANSLATION_SOURCES = new Set([
    'wiktionary', 'jmdict', 'ejdict', 'cc-cedict', 'novelglide',
]);
const MODEL_SOURCE = /^model:[A-Za-z0-9._-]+$/;

// The most equivalents a sense shows.
export const MAX_EQUIVALENTS = 3;

export const toSenseKey = (headword, pos, definition) => createHash('sha256')
    .update(`${headword}\x1f${pos}\x1f${definition}`)
    .digest('hex')
    .slice(0, 12);

export const isModelSource = (source) => MODEL_SOURCE.test(source);

const splitEquivalents = (text) => text
    .split(TRANSLATION_SEPARATOR)
    .map((t) => t.trim())
    .filter((t) => t !== '');

// Parses one data file. Throws on a bad header, a row with the wrong number
// of cells, an unknown source or status, an empty translation, or a key given
// twice: the file is hand-edited, and a silent skip would hide the mistake.
export const parseTranslationFile = (text, name) => {
    const lines = text.split('\n').filter((line) => line !== '' && !line.startsWith('#'));
    if (lines.length === 0 || lines[0] !== TRANSLATION_HEADER.join('\t')) {
        throw new Error(`${name}: the first line must be the header ${TRANSLATION_HEADER.join(' ')}`);
    }
    const rows = new Map();
    for (const [index, line] of lines.slice(1).entries()) {
        const where = `${name} row ${index + 1}`;
        const cells = line.split('\t');
        if (cells.length !== TRANSLATION_HEADER.length) {
            throw new Error(`${where}: ${cells.length} cells, want ${TRANSLATION_HEADER.length}`);
        }
        const [headword, pos, key, translation, source, status] = cells.map((c) => c.trim());
        if (!/^[0-9a-f]{12}$/.test(key)) {
            throw new Error(`${where}: key "${key}" is not 12 hex digits`);
        }
        if (!TRANSLATION_SOURCES.has(source) && !isModelSource(source)) {
            throw new Error(`${where}: unknown source "${source}"`);
        }
        if (!TRANSLATION_STATUSES.has(status)) {
            throw new Error(`${where}: unknown status "${status}"`);
        }
        const equivalents = splitEquivalents(translation);
        if (equivalents.length === 0 || equivalents.length > MAX_EQUIVALENTS) {
            throw new Error(`${where}: ${equivalents.length} equivalents, want 1 to ${MAX_EQUIVALENTS}`);
        }
        if (rows.has(key)) {
            throw new Error(`${where}: key ${key} is given twice`);
        }
        rows.set(key, { headword, pos, key, equivalents, source, status });
    }
    return rows;
};

// The data file of `pair`; an absent file is an empty one.
export const readTranslationFile = (pair) => {
    const path = resolve(TRANSLATIONS_DIR, `${pair}.tsv`);
    return existsSync(path) ? parseTranslationFile(readFileSync(path, 'utf8'), `${pair}.tsv`) : new Map();
};

// Wiktionary's equivalents of one sense, as kaikki.org gives them in
// `sense.translations`: { ja, zhHant, zhHans, zhTaiwan }, each a list.
// Mandarin is written "繁 /简" (one form when both are the same); an
// equivalent tagged Taiwan goes to zhTaiwan as well, one tagged as the
// mainland's goes to neither 繁 list.
export const readWiktionaryEquivalents = (sense) => {
    const found = { ja: [], zhHant: [], zhHans: [], zhTaiwan: [] };
    const push = (list, word) => {
        if (word !== '' && !list.includes(word) && list.length < MAX_EQUIVALENTS) {
            list.push(word);
        }
    };
    for (const t of sense.translations ?? []) {
        const word = String(t.word ?? '').replace(/\s+/g, ' ').trim();
        if (word === '') {
            continue;
        }
        if (t.lang_code === 'ja') {
            push(found.ja, word);
            continue;
        }
        if (t.lang_code !== 'cmn') {
            continue;
        }
        const [hant, hans = hant] = word.split(/\s*\/\s*/).map((w) => w.trim());
        const tags = t.tags ?? [];
        push(found.zhHans, hans);
        if (tags.some((tag) => tag.startsWith('Mainland'))) {
            continue;
        }
        push(found.zhHant, hant);
        if (tags.includes('Taiwan')) {
            push(found.zhTaiwan, hant);
        }
    }
    return found;
};

// The equivalents of one sense in `pair`, and where they come from: our own
// row first, then Wiktionary's. `isHantAccepted(word)` says whether a 繁
// equivalent Wiktionary does not tag as Taiwan's may be shown. Returns null
// for a sense with none.
export const pickEquivalents = (pair, sense, ownRows, isHantAccepted) => {
    const own = ownRows.get(sense.key);
    if (own) {
        return { equivalents: own.equivalents, source: own.source };
    }
    const wiki = sense.wiktionary;
    if (!wiki) {
        return null;
    }
    let equivalents = [];
    if (pair === 'en-ja') {
        equivalents = wiki.ja;
    } else if (pair === 'en-zh-Hans') {
        equivalents = wiki.zhHans;
    } else if (pair === 'en-zh-Hant') {
        equivalents = wiki.zhTaiwan.length > 0 ? wiki.zhTaiwan : wiki.zhHant.filter(isHantAccepted);
    }
    return equivalents.length > 0 ? { equivalents, source: 'wiktionary' } : null;
};
