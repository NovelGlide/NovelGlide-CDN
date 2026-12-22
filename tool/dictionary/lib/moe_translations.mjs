// =============================================================================
// tool/dictionary/lib/moe_translations.mjs
//
// The English and Japanese of each 教育部 sense (spec 字典.md 「綜合字典」): the
// 繁→英 and 繁→日 packs show the senses of 繁→繁 (moe_senses.mjs), each with
// its equivalents and a definition of our own. 教育部's text is CC BY-ND, so
// the definition is written in the model's own words, never translated
// (spec 「釋義自己寫，不翻譯原文」). A sense not yet written has no row here;
// the build lists it.
//
// The part of speech: the 教育部 data gives one for some senses
// (moe_senses.mjs). The zh-Hant-en rows carry it for every sense, from there
// or from the model, and every 繁 pack takes it from them, so the three
// packs show the same.
//
// The data files are one row per sense, tab-separated, with a header:
//   headword  reading  pos  key  translation  definition  source  status
//   • reading      the 注音 of the word, as 簡編本 writes it
//   • key          moe_senses.mjs's toMoeSenseKey
//   • translation  1 to MAX_EQUIVALENTS equivalents, joined by
//                  TRANSLATION_SEPARATOR
//   • definition   our own definition of the sense
//   • source       `model:<model id>`, or `novelglide` for a row we wrote
//   • status       draft or reviewed (reviewed: a person checked it), or
//                  REWRITE_STATUS: a row written before 2026-12-22, whose
//                  definition translates 教育部's. It counts as missing
//                  until it is written again, and its equivalents and part
//                  of speech are kept as hints for that.
// =============================================================================
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
    isModelSource, MAX_EQUIVALENTS, TRANSLATION_SEPARATOR, TRANSLATION_STATUSES, TRANSLATIONS_DIR,
} from './english_translations.mjs';
import { MOE_PARTS_OF_SPEECH } from './moe_senses.mjs';

// The 繁 packs whose senses are translated, by their manifest pair.
export const MOE_TRANSLATION_PAIRS = Object.freeze(['zh-Hant-en', 'zh-Hant-ja']);

// The pair whose rows give every 繁 sense its part of speech.
export const MOE_POS_PAIR = 'zh-Hant-en';

export const MOE_TRANSLATION_HEADER = Object.freeze([
    'headword', 'reading', 'pos', 'key', 'translation', 'definition', 'source', 'status',
]);

// The longest definition, in characters. It only stops an answer that runs
// on: a definition is usually one or two short sentences.
export const MAX_DEFINITION_CHARS = 1000;

export const isMoePair = (pair) => MOE_TRANSLATION_PAIRS.includes(pair);

// The status of a row whose definition (and allusion) must be written again.
export const REWRITE_STATUS = 'translated';

const MOE_TRANSLATION_STATUSES = new Set([...TRANSLATION_STATUSES, REWRITE_STATUS]);

export const isRewriteRow = (row) => row?.status === REWRITE_STATUS;

// The rows a pack may show: `rows` without those still to be written again.
export const toWrittenRows = (rows) => new Map([...rows].filter(([, row]) => !isRewriteRow(row)));

const splitEquivalents = (text) => text
    .split(TRANSLATION_SEPARATOR)
    .map((t) => t.trim())
    .filter((t) => t !== '');

// Parses one data file. Throws on a bad header or row: the file may be
// hand-edited, and a silent skip would hide the mistake.
export const parseMoeTranslationFile = (text, name) => {
    const lines = text.split('\n').filter((line) => line !== '' && !line.startsWith('#'));
    if (lines.length === 0 || lines[0] !== MOE_TRANSLATION_HEADER.join('\t')) {
        throw new Error(`${name}: the first line must be the header ${MOE_TRANSLATION_HEADER.join(' ')}`);
    }
    const rows = new Map();
    for (const [index, line] of lines.slice(1).entries()) {
        const where = `${name} row ${index + 1}`;
        const cells = line.split('\t');
        if (cells.length !== MOE_TRANSLATION_HEADER.length) {
            throw new Error(`${where}: ${cells.length} cells, want ${MOE_TRANSLATION_HEADER.length}`);
        }
        const [headword, reading, pos, key, translation, definition, source, status] = cells.map((c) => c.trim());
        if (!/^[0-9a-f]{12}$/.test(key)) {
            throw new Error(`${where}: key "${key}" is not 12 hex digits`);
        }
        if (!MOE_PARTS_OF_SPEECH.includes(pos)) {
            throw new Error(`${where}: unknown part of speech "${pos}"`);
        }
        if (source !== 'novelglide' && !isModelSource(source)) {
            throw new Error(`${where}: unknown source "${source}"`);
        }
        if (!MOE_TRANSLATION_STATUSES.has(status)) {
            throw new Error(`${where}: unknown status "${status}"`);
        }
        const equivalents = splitEquivalents(translation);
        if (equivalents.length === 0 || equivalents.length > MAX_EQUIVALENTS) {
            throw new Error(`${where}: ${equivalents.length} equivalents, want 1 to ${MAX_EQUIVALENTS}`);
        }
        if (definition === '' || [...definition].length > MAX_DEFINITION_CHARS) {
            throw new Error(`${where}: the definition must have 1 to ${MAX_DEFINITION_CHARS} characters`);
        }
        if (rows.has(key)) {
            throw new Error(`${where}: key ${key} is given twice`);
        }
        rows.set(key, { headword, reading, pos, key, equivalents, definition, source, status });
    }
    return rows;
};

// The data file of `pair`; an absent file is an empty one.
export const readMoeTranslationFile = (pair) => {
    const path = resolve(TRANSLATIONS_DIR, `${pair}.tsv`);
    return existsSync(path) ? parseMoeTranslationFile(readFileSync(path, 'utf8'), `${pair}.tsv`) : new Map();
};

// A data-file line for one written item.
export const toMoeTranslationLine = (item, { equivalents, definition, pos }, model) => [
    item.headword,
    item.reading,
    pos,
    item.key,
    equivalents.join(TRANSLATION_SEPARATOR),
    definition,
    `model:${model}`,
    'draft',
].join('\t');

// The translated allusions of the 成語典 idioms (spec 字典.md 「成語典的成語」),
// in their own file, <pair>.allusions.tsv, one row per sense that has one:
//   key  allusion
// The sense's row in <pair>.tsv carries its source and status; the
// allusion has no length limit but MAX_ALLUSION_CHARS, which only stops an
// answer that runs on (the longest 典故說明 is 1,122 characters).
export const MOE_ALLUSION_HEADER = Object.freeze(['key', 'allusion']);
export const MAX_ALLUSION_CHARS = 8000;

// Parses one allusion file. Throws on a bad header or row, as
// parseMoeTranslationFile does.
export const parseMoeAllusionFile = (text, name) => {
    const lines = text.split('\n').filter((line) => line !== '' && !line.startsWith('#'));
    if (lines.length === 0 || lines[0] !== MOE_ALLUSION_HEADER.join('\t')) {
        throw new Error(`${name}: the first line must be the header ${MOE_ALLUSION_HEADER.join(' ')}`);
    }
    const allusions = new Map();
    for (const [index, line] of lines.slice(1).entries()) {
        const where = `${name} row ${index + 1}`;
        const cells = line.split('\t');
        if (cells.length !== MOE_ALLUSION_HEADER.length) {
            throw new Error(`${where}: ${cells.length} cells, want ${MOE_ALLUSION_HEADER.length}`);
        }
        const [key, allusion] = cells.map((c) => c.trim());
        if (!/^[0-9a-f]{12}$/.test(key)) {
            throw new Error(`${where}: key "${key}" is not 12 hex digits`);
        }
        if (allusion === '' || [...allusion].length > MAX_ALLUSION_CHARS) {
            throw new Error(`${where}: the allusion must have 1 to ${MAX_ALLUSION_CHARS} characters`);
        }
        if (allusions.has(key)) {
            throw new Error(`${where}: key ${key} is given twice`);
        }
        allusions.set(key, allusion);
    }
    return allusions;
};

// The allusion file of `pair`; an absent file is an empty one.
export const readMoeAllusionFile = (pair) => {
    const path = resolve(TRANSLATIONS_DIR, `${pair}.allusions.tsv`);
    return existsSync(path) ? parseMoeAllusionFile(readFileSync(path, 'utf8'), `${pair}.allusions.tsv`) : new Map();
};

// An allusion-file line for one written item.
export const toMoeAllusionLine = (item, allusion) => [item.key, allusion].join('\t');
