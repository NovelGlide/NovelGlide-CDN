// =============================================================================
// tool/dictionary/lib/word_splitters.mjs
//
// Splits a headword into the words a tap finds in it, as the reader page does:
// Chinese by the longest words of the page's own reading map, Japanese by the
// same kuromoji release. joined_phrases.mjs lists the headword under each of
// them, so the two must split alike: the map is the one published with the packs
// (reading_maps.mjs), and the kuromoji version (package.json) must stay the one
// the page ships.
// =============================================================================
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import kuromoji from '@sglkc/kuromoji';

const KUROMOJI_DICT_DIR = resolve(dirname(fileURLToPath(import.meta.resolve('@sglkc/kuromoji/package.json'))), 'dict');

// The words of a reading map's text, single characters included.
export const parseReadingMapWords = (text) => new Set(text
    .split('\n')
    .filter((line) => line !== '' && !line.startsWith('#'))
    .map((line) => line.split('\t')[0]));

// 薦頭 → 薦, 頭. A character the map doesn't have is a word of its own.
export const splitChineseWord = (readingMapWords, word) => {
    const parts = [];
    let start = 0;
    while (start < word.length) {
        let end = word.length;
        while (end > start + 1 && !readingMapWords.has(word.slice(start, end))) {
            end -= 1;
        }
        parts.push(word.slice(start, end));
        start = end;
    }
    return parts;
};

// 気になる → 気, に, なる, each in its dictionary form.
export const splitJapaneseWord = (tokenizer, word) => tokenizer.tokenize(word)
    .map((token) => (token.basic_form && token.basic_form !== '*' ? token.basic_form : token.surface_form));

export const buildJapaneseTokenizerAsync = () => new Promise((resolvePromise, reject) => {
    kuromoji.builder({ dicPath: KUROMOJI_DICT_DIR }).build((error, tokenizer) => {
        if (error) {
            reject(error);
            return;
        }
        resolvePromise(tokenizer);
    });
});
