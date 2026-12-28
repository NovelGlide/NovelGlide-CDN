// =============================================================================
// tool/dictionary/lib/moe_idioms.mjs
//
// The 教育部《成語典》 idioms as words of the 繁 packs (spec 字典.md 「成語典的
// 成語」): every idiom, also one 簡編本 has, is built on 成語典, with one sense
// in every gloss language.
//
//   • Definition: the 【釋義】 cell. The「△」list of related idioms after it is
//     dropped, as are the 「※」「＃」 marks (their text, where a wording comes
//     from, stays) and the numbered quotations「01.」「02.」… a variant's
//     cell ends with. A character 成語典 gives only as a picture
//     (「&25cd1.jpg;」) becomes「□」, in the allusion too.
//   • Allusion: the 【典故說明】 cell, '' when the idiom has none. It is shown
//     after the definition as its own paragraph, and translated with it.
//   • Examples: the first two sentences of 用法說明's examples, in Chinese.
//   • No part of speech: the model gives one, as for a 簡編本 sense with none.
//   • The key hashes the headword, its 注音 and the definition, marked as
//     成語典's, so it never meets a 簡編本 sense's key.
// =============================================================================
import { toMoeSenseKey } from './moe_senses.mjs';

const MAX_EXAMPLES = 2;
const KEY_MARK = '成語典';

const PICTURE = /&[^;\s]{1,30}\.(?:gif|jpg|png);/gu;
const MISSING_CHARACTER = '□';

// A text with each pictured character as「□」.
export const replacePictures = (text) => text.replace(PICTURE, MISSING_CHARACTER);

// A 【釋義】 cell without the related-idiom list, the marks and the quotations.
export const cleanIdiomDefinition = (text) => replacePictures(text)
    .replace(/\s*△.*$/u, '')
    .replace(/\s*01\..*$/u, '')
    .replace(/[※＃]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();

// The example sentences of 用法說明's cells: a cell may hold several
// sentences, separated by a space after the closing punctuation.
export const splitIdiomExamples = (cells) => cells
    .flatMap((cell) => cell.split(/(?<=[。！？」])\s+/u))
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence !== '')
    .slice(0, MAX_EXAMPLES);

// The 成語典 key of a sense.
export const toIdiomSenseKey = (headword, zhuyin, definition) => toMoeSenseKey(
    headword, zhuyin, `${KEY_MARK}\x1f${definition}`,
);

// The words of `idioms` (sources.mjs loadIdioms): [{ headword, zhuyin,
// pinyin, senses: [{ key, pos, definition, allusion, examples }] }], in
// 成語典's order.
export const toIdiomWords = (idioms) => [...idioms].map(([headword, idiom]) => {
    const definition = cleanIdiomDefinition(idiom.definition);
    return {
        headword,
        zhuyin: idiom.zhuyin,
        pinyin: idiom.pinyin,
        senses: [{
            key: toIdiomSenseKey(headword, idiom.zhuyin, definition),
            pos: '',
            definition,
            allusion: replacePictures(idiom.allusion).trim(),
            examples: splitIdiomExamples(idiom.examples),
        }],
    };
});

// The 簡編本 words (moe_senses.mjs readMoeWords) whose headword is no idiom:
// 成語典 wins a headword both have, so the 簡編本 senses of those words are
// never shown and need no translation.
export const removeIdiomHeadwords = (moeWords, idiomWords) => {
    const idiomHeadwords = new Set(idiomWords.map((word) => word.headword));
    return moeWords.filter((word) => !idiomHeadwords.has(word.headword));
};

// The words of every 繁 pack: the 簡編本 words whose headword is no idiom,
// then the idiom words.
export const mergeIdiomWords = (moeWords, idiomWords) => {
    return [...removeIdiomHeadwords(moeWords, idiomWords), ...idiomWords];
};
