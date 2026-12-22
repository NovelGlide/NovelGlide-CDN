// =============================================================================
// tool/dictionary/lib/ja_senses.mjs
//
// Our own text for the 日 packs (spec 字典.md 「綜合字典」): for each JMdict
// sense (jmdict_senses.mjs) a definition and an example in Japanese, and the
// equivalents and a definition in 繁 and in 简, each written in that language
// by a model (ja_requests.mjs). 繁 is never made from 简, nor 简 from 繁.
//
// data/translations/ has a file per language, one row per sense,
// tab-separated, with a header:
//   ja.tsv                        headword reading key definition example source status
//   ja-zh-Hant.tsv, ja-zh-Hans.tsv  headword reading key translation definition source status
//   • headword, reading  the entry's most common ones, for whoever reads the
//                        file; the packs take theirs from JMdict
//   • key          the JMdict sense's key
//   • translation  up to three equivalents joined by 、; empty for a sense no
//                  word answers (a particle)
//   • source       `model:<model id>`, or `novelglide` for a row we wrote
//   • status       draft, or reviewed (a person checked it)
// =============================================================================
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
    isModelSource, TRANSLATION_SEPARATOR, TRANSLATION_STATUSES, TRANSLATIONS_DIR,
} from './english_translations.mjs';

export const JA_HEADER = Object.freeze([
    'headword', 'reading', 'key', 'definition', 'example', 'source', 'status',
]);
export const JA_CHINESE_HEADER = Object.freeze([
    'headword', 'reading', 'key', 'translation', 'definition', 'source', 'status',
]);

// The files by name, with their columns.
export const JA_FILES = Object.freeze({
    ja: JA_HEADER, 'ja-zh-Hant': JA_CHINESE_HEADER, 'ja-zh-Hans': JA_CHINESE_HEADER,
});

const MAY_BE_EMPTY = new Set(['translation']);

const findRowProblem = (row) => {
    const empty = Object.keys(row).filter((name) => row[name] === '' && !MAY_BE_EMPTY.has(name));
    if (empty.length > 0) {
        return `no ${empty.join(', ')}`;
    }
    if (!/^[0-9a-f]{12}$/.test(row.key)) {
        return `key "${row.key}" is not 12 hex digits`;
    }
    if (row.source !== 'novelglide' && !isModelSource(row.source)) {
        return `unknown source "${row.source}"`;
    }
    return TRANSLATION_STATUSES.has(row.status) ? '' : `unknown status "${row.status}"`;
};

// Parses the data file `name`: Map(key → row). Throws on a bad header or row:
// the file may be hand-edited, and a silent skip would hide the mistake.
export const parseJaFile = (text, name) => {
    const header = JA_FILES[name];
    const lines = text.split('\n').filter((line) => line !== '');
    if (lines[0] !== header.join('\t')) {
        throw new Error(`${name}.tsv: the first line must be the header ${header.join(' ')}`);
    }
    const rows = new Map();
    for (const [index, line] of lines.slice(1).entries()) {
        const where = `${name}.tsv row ${index + 1}`;
        const cells = line.split('\t').map((cell) => cell.trim());
        if (cells.length !== header.length) {
            throw new Error(`${where}: ${cells.length} cells, want ${header.length}`);
        }
        const row = Object.fromEntries(header.map((column, i) => [column, cells[i]]));
        const problem = rows.has(row.key) ? `key ${row.key} is given twice` : findRowProblem(row);
        if (problem !== '') {
            throw new Error(`${where}: ${problem}`);
        }
        rows.set(row.key, row);
    }
    return rows;
};

// The data file `name`; an absent file is an empty one.
export const readJaFile = (name) => {
    const path = resolve(TRANSLATIONS_DIR, `${name}.tsv`);
    return existsSync(path) ? parseJaFile(readFileSync(path, 'utf8'), name) : new Map();
};

// The lines of an accepted answer (ja_requests.mjs), by file name.
export const toJaLines = (item, answer, source) => {
    const shared = { headword: item.word, reading: item.reading, key: item.key, source, status: 'draft' };
    const rows = {
        ja: { ...shared, definition: answer.ja, example: answer.example },
        'ja-zh-Hant': { ...shared, translation: answer.hant.join(TRANSLATION_SEPARATOR), definition: answer.hantDefinition },
        'ja-zh-Hans': { ...shared, translation: answer.hans.join(TRANSLATION_SEPARATOR), definition: answer.hansDefinition },
    };
    return Object.fromEntries(Object.entries(JA_FILES)
        .map(([name, header]) => [name, header.map((column) => rows[name][column]).join('\t')]));
};
