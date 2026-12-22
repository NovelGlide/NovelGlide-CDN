// =============================================================================
// tool/dictionary/lib/ja_checks.mjs
//
// The automatic checks on what a model writes for the 日 packs
// (ja_senses.mjs). An answer that fails one goes back to be written again.
//
//   • 日: the definition and the example hold kana and end a sentence, and use
//     no Han character JMdict does not (a Chinese form such as 说 or 說). The
//     example holds a written form of the word, or its stem.
//   • 繁: no Simplified-only character, no mainland term
//     (data/taiwan_terms.tsv). 简: the mirror (data/mainland_terms.tsv).
//   • Equivalents: at most three, short, without kana or a mark that joins two.
//   • Chinese definitions: one short text. What stands in quotes there may be
//     Japanese, so it is not checked for its script.
// =============================================================================
import { findMainlandTerms, MAX_EQUIVALENT_CHARS } from './english_translation_checks.mjs';
import { MAX_EQUIVALENTS } from './english_translations.mjs';

export const MAX_JA_DEFINITION_CHARS = 150;
export const MAX_JA_EXAMPLE_CHARS = 60;
export const MAX_CHINESE_DEFINITION_CHARS = 120;

const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const HAN = /\p{Script=Han}/u;
const TRAILING_HIRAGANA = /\p{Script=Hiragana}+$/u;
const IRREGULAR_VERB = /(?:する|くる)$/u;
const SENTENCE_END = /[。！？」』…]$/u;
const QUOTED = /[「『“][^」』”]*[」』”]/gu;
const JOINING_MARK = /[、，,;；/／|]/u;
const HALF_WIDTH_MARK = /\p{Script=Han}[,;:?!]|[,;:?!]\p{Script=Han}/u;

const countChars = (text) => [...text].length;

// A word may be written in either kana in an example (仕手 as シテ).
const toHiragana = (text) => text.replace(/[ァ-ヶ]/gu, (c) => String.fromCodePoint(c.codePointAt(0) - 0x60));

// The part of a written form that stays when it is conjugated: 食べる → 食,
// くださる → くださ, ようにする → ように. A form of one character stays whole,
// and する or くる alone leaves nothing, so any example passes.
const toStem = (form) => {
    if (IRREGULAR_VERB.test(form)) {
        return form.replace(IRREGULAR_VERB, '');
    }
    const stem = form.replace(TRAILING_HIRAGANA, '');
    return stem !== '' ? stem : [...form].slice(0, Math.max(1, countChars(form) - 1)).join('');
};

const checkJapanese = (name, text, max, japaneseChars) => {
    const problems = [];
    if (text === '' || countChars(text) > max) {
        problems.push(`${name} must have 1 to ${max} characters`);
    }
    if (text !== '' && (!KANA.test(text) || !SENTENCE_END.test(text))) {
        problems.push(`${name} must be a Japanese sentence that ends in 。`);
    }
    const wrong = [...new Set([...text].filter((c) => HAN.test(c) && !japaneseChars.has(c)))];
    if (wrong.length > 0) {
        problems.push(`${name}: characters not used in Japanese ${wrong.join('')}`);
    }
    return problems;
};

const checkChinese = (name, text, { foreignChars, foreignTerms }) => {
    const own = text.replace(QUOTED, '');
    const wrong = [...new Set([...own].filter((c) => foreignChars.has(c)))];
    return [
        ...(wrong.length > 0 ? [`${name}: characters of the other script ${wrong.join('')}`] : []),
        ...findMainlandTerms(own, foreignTerms)
            .map(({ mainland, taiwan }) => `${name}: "${mainland}" is not used there, use ${taiwan}`),
    ];
};

const checkEquivalents = (name, words, script) => [
    ...(words.length > MAX_EQUIVALENTS ? [`${name}: more than ${MAX_EQUIVALENTS} equivalents`] : []),
    ...words.flatMap((word) => [
        ...(word === '' || countChars(word) > MAX_EQUIVALENT_CHARS
            ? [`${name}: "${word}" must have 1 to ${MAX_EQUIVALENT_CHARS} characters`] : []),
        ...(KANA.test(word) || JOINING_MARK.test(word) ? [`${name}: "${word}" must be one Chinese word`] : []),
        ...checkChinese(name, word, script),
    ]),
];

const checkChineseDefinition = (name, text, script) => [
    ...(text === '' || countChars(text) > MAX_CHINESE_DEFINITION_CHARS
        ? [`${name} must have 1 to ${MAX_CHINESE_DEFINITION_CHARS} characters`] : []),
    ...(KANA.test(text.replace(QUOTED, '')) ? [`${name}: kana outside quotes`] : []),
    ...(HALF_WIDTH_MARK.test(text) ? [`${name}: half-width punctuation`] : []),
    ...checkChinese(name, text, script),
];

// What the checks compare with, from the sources: `charSets` of
// buildScriptCharSets, the two term lists, and every entry of JMdict.
export const buildJaCheckContext = ({ charSets, taiwanTerms, mainlandTerms, entries }) => ({
    japaneseChars: new Set(entries.flatMap((entry) => entry.kanji.flatMap((form) => [...form.text]))),
    hant: { foreignChars: charSets.hansOnly, foreignTerms: taiwanTerms },
    hans: { foreignChars: charSets.hantOnly, foreignTerms: mainlandTerms },
});

// What is wrong with one written answer, as a list of reasons.
export const checkJaAnswer = (item, answer, { japaneseChars, hant, hans }) => {
    const example = toHiragana(answer.example);
    const holdsWord = [item.word, item.reading, ...item.forms].some((form) => example.includes(toStem(toHiragana(form))));
    return [
        ...checkJapanese('j', answer.ja, MAX_JA_DEFINITION_CHARS, japaneseChars),
        ...checkJapanese('e', answer.example, MAX_JA_EXAMPLE_CHARS, japaneseChars),
        ...(holdsWord ? [] : [`e must hold ${item.word}`]),
        ...checkEquivalents('t', answer.hant, hant),
        ...checkChineseDefinition('td', answer.hantDefinition, hant),
        ...checkEquivalents('s', answer.hans, hans),
        ...checkChineseDefinition('sd', answer.hansDefinition, hans),
    ];
};
