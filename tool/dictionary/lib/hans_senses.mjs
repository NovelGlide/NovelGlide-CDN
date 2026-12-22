// =============================================================================
// tool/dictionary/lib/hans_senses.mjs
//
// The senses of the 简 packs (spec 字典.md 「簡體中文」): the 教育部 senses of
// the 繁 packs, in the same split, order and part of speech, each under the
// headword the mainland uses. Only those facts are 教育部's. The definition,
// the example and an idiom's origin are written by a model for this
// dictionary: 教育部's text is CC BY-ND, so none of it is converted or
// reworded here (hans_checks.mjs compares every row with it).
//
// data/translations/zh-Hans.tsv has one row per 教育部 sense, tab-separated,
// with a header:
//   headword    the mainland headword, in Simplified; '' for a sense the
//               packs leave out (status `dropped`)
//   reading     its 拼音 with tone numbers, as CC-CEDICT writes it
//   key         the 教育部 sense's key (moe_senses.mjs, moe_idioms.mjs), which
//               the zh-Hant-en and zh-Hant-ja rows share
//   definition  our own definition
//   example     our own example sentence, which holds the headword
//   traditional the 教育部 headword the sense comes from
//   source      `model:<model id>`, or `novelglide` for a row we wrote
//   status      draft, reviewed (a person checked it), or dropped: Taiwan
//               alone uses the word and the mainland has none for it, or
//               another row already gives the same sense of the same headword
//
// An idiom's origin is in zh-Hans.allusions.tsv, in the form of the 繁 pairs'
// allusion files (moe_translations.mjs).
// =============================================================================
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { isModelSource, TRANSLATION_STATUSES, TRANSLATIONS_DIR } from './english_translations.mjs';

// The name of the data files and of the source language's own pack rows.
export const HANS_NAME = 'zh-Hans';

export const HANS_HEADER = Object.freeze([
    'headword', 'reading', 'key', 'definition', 'example', 'traditional', 'source', 'status',
]);

export const DROPPED_STATUS = 'dropped';

const HANS_STATUSES = new Set([...TRANSLATION_STATUSES, DROPPED_STATUS]);

export const isDroppedRow = (row) => row.status === DROPPED_STATUS;

// What is wrong with the cells of a row that is not dropped, '' when nothing.
const findRowProblem = ({ headword, reading, definition, example }) => {
    if (headword === '' || reading === '' || definition === '' || example === '') {
        return 'a row that is not dropped needs a headword, a reading, a definition and an example';
    }
    return example.includes(headword) ? '' : `the example does not hold "${headword}"`;
};

// Parses the data file: Map(key → row). Throws on a bad header or row: the
// file may be hand-edited, and a silent skip would hide the mistake.
export const parseHansFile = (text) => {
    const lines = text.split('\n').filter((line) => line !== '' && !line.startsWith('#'));
    if (lines[0] !== HANS_HEADER.join('\t')) {
        throw new Error(`${HANS_NAME}.tsv: the first line must be the header ${HANS_HEADER.join(' ')}`);
    }
    const rows = new Map();
    for (const [index, line] of lines.slice(1).entries()) {
        const where = `${HANS_NAME}.tsv row ${index + 1}`;
        const cells = line.split('\t').map((cell) => cell.trim());
        if (cells.length !== HANS_HEADER.length) {
            throw new Error(`${where}: ${cells.length} cells, want ${HANS_HEADER.length}`);
        }
        const row = Object.fromEntries(HANS_HEADER.map((name, i) => [name, cells[i]]));
        if (!/^[0-9a-f]{12}$/.test(row.key)) {
            throw new Error(`${where}: key "${row.key}" is not 12 hex digits`);
        }
        if (row.source !== 'novelglide' && !isModelSource(row.source)) {
            throw new Error(`${where}: unknown source "${row.source}"`);
        }
        if (!HANS_STATUSES.has(row.status)) {
            throw new Error(`${where}: unknown status "${row.status}"`);
        }
        const problem = isDroppedRow(row) ? '' : findRowProblem(row);
        if (problem !== '') {
            throw new Error(`${where}: ${problem}`);
        }
        if (rows.has(row.key)) {
            throw new Error(`${where}: key ${row.key} is given twice`);
        }
        rows.set(row.key, row);
    }
    return rows;
};

// The data file; an absent file is an empty one.
export const readHansFile = () => {
    const path = resolve(TRANSLATIONS_DIR, `${HANS_NAME}.tsv`);
    return existsSync(path) ? parseHansFile(readFileSync(path, 'utf8')) : new Map();
};

export const formatHansRow = (row) => HANS_HEADER.map((name) => row[name]).join('\t');
