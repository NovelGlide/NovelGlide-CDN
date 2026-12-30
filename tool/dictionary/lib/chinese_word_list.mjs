// =============================================================================
// tool/dictionary/lib/chinese_word_list.mjs
//
// The words the reader page cuts a Chinese text into when a reader taps it, one
// list per script: every headword of the packs of that script and every word of
// its reading maps, so a tap finds the words the dictionary has, plus the
// numbers with a measure word (一本) no dictionary lists. How often each is used
// comes from the committed files of update_chinese_word_counts.mjs.
// =============================================================================
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import { isNumberAndMeasure, parseWordCounts } from './chinese_word_counts.mjs';
import { buildWordDictionary, isListableWord, listDictionaryFiles } from './chinese_word_model.mjs';
import { parseReadingMapWords } from './word_splitters.mjs';

const DATA_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../data');

// The word list of each script, by the notation its file has in the manifest,
// with the reading maps of the script and the fewest words the list may have:
// far fewer means a source broke.
export const WORD_LISTS = Object.freeze({
    'traditional-chinese-words': Object.freeze({
        script: 'zh-Hant',
        readingMaps: Object.freeze(['taiwan_reading_map.txt', 'taiwan_extra_reading_map.txt']),
        minWords: 165000,
    }),
    'simplified-chinese-words': Object.freeze({
        script: 'zh-Hans',
        readingMaps: Object.freeze(['zhuyin_reading_map.txt', 'pinyin_extra_reading_map.txt']),
        minWords: 190000,
    }),
});

export const toWordCountsPath = (script) => resolve(DATA_DIR, `chinese_word_counts.${script}.tsv`);

// The words of the script of `notation`, sorted: `headwords` ∪ its reading maps,
// from `readMap` (map file → its text).
export const listScriptWords = (notation, headwords, readMap) => {
    const words = new Set([...headwords].filter(isListableWord));
    for (const file of WORD_LISTS[notation].readingMaps) {
        for (const word of parseReadingMapWords(readMap(file))) {
            if (isListableWord(word)) {
                words.add(word);
            }
        }
    }
    return [...words].sort();
};

// The kuromoji files of a word list: Map(file name → bytes).
export const buildWordListFiles = (notation, words, minWords = WORD_LISTS[notation].minWords) => {
    if (words.length < minWords) {
        throw new Error(`${notation}: ${words.length} words, expected ${minWords} or more`);
    }
    const counts = parseWordCounts(readFileSync(toWordCountsPath(WORD_LISTS[notation].script), 'utf8'));
    const listed = new Set(words);
    [...counts.wordCounts.keys()].filter(isNumberAndMeasure).forEach((word) => listed.add(word));
    const files = listDictionaryFiles(buildWordDictionary({ words: listed, ...counts }));
    return new Map([...files].map(([name, bytes]) => [`${name}.dat.gz`, gzipSync(bytes, { level: 9 })]));
};
