// =============================================================================
// tool/dictionary/lib/own_senses.mjs
//
// The senses no 教育部 dictionary has, written for this one (spec 字典.md
// 「自己補的義項」): 打折 read ㄉㄚˇ ㄕㄜˊ, to break by hitting. A sense is one
// row of data/own_senses.tsv, tab-separated, with a header:
//   headword  zhuyin  pinyin  pos  definition  example
//   • zhuyin, pinyin  the reading, as 簡編本 writes them
//   • pos             one of MOE_PARTS_OF_SPEECH
//   • example         a sentence that holds the headword
//
// The words are shaped as readMoeWords's and take the same way into the 繁
// and 简 packs, so each sense also needs its row in zh-Hant-en.tsv,
// zh-Hant-ja.tsv and zh-Hans.tsv (test/own_senses.test.mjs checks it).
// =============================================================================
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { MOE_PARTS_OF_SPEECH, toMoeSenseKey } from './moe_senses.mjs';

const OWN_SENSES_PATH = resolve(fileURLToPath(new URL('../data/own_senses.tsv', import.meta.url)));

const HEADER = Object.freeze(['headword', 'zhuyin', 'pinyin', 'pos', 'definition', 'example']);

// What is wrong with a row, '' when nothing.
const findRowProblem = (row) => {
    const empty = HEADER.find((name) => row[name] === '');
    if (empty) {
        return `"${empty}" is empty`;
    }
    if (!MOE_PARTS_OF_SPEECH.includes(row.pos)) {
        return `unknown part of speech "${row.pos}"`;
    }
    return row.example.includes(row.headword) ? '' : `the example does not hold "${row.headword}"`;
};

// Parses the data file: one word per headword and reading, in the file's
// order. Throws on a bad header or row: the file is written by hand, and a
// silent skip would hide the mistake.
export const parseOwnWords = (text) => {
    const lines = text.split('\n').filter((line) => line !== '' && !line.startsWith('#'));
    if (lines[0] !== HEADER.join('\t')) {
        throw new Error(`own_senses.tsv: the first line must be the header ${HEADER.join(' ')}`);
    }
    const words = new Map();
    for (const [index, line] of lines.slice(1).entries()) {
        const cells = line.split('\t').map((cell) => cell.trim());
        const row = Object.fromEntries(HEADER.map((name, i) => [name, cells[i] ?? '']));
        const problem = cells.length === HEADER.length ? findRowProblem(row) : `${cells.length} cells, want ${HEADER.length}`;
        if (problem !== '') {
            throw new Error(`own_senses.tsv row ${index + 1}: ${problem}`);
        }
        const id = `${row.headword}\t${row.zhuyin}`;
        const word = words.get(id) ?? { headword: row.headword, zhuyin: row.zhuyin, pinyin: row.pinyin, senses: [] };
        word.senses.push({
            key: toMoeSenseKey(row.headword, row.zhuyin, row.definition),
            pos: row.pos,
            definition: row.definition,
            examples: [row.example],
        });
        words.set(id, word);
    }
    return [...words.values()];
};

export const readOwnWords = () => parseOwnWords(readFileSync(OWN_SENSES_PATH, 'utf8'));
