// =============================================================================
// tool/dictionary/lib/moe_merge.mjs
//
// Puts what 重編本 says into the entries of the 繁 packs. The pack is one
// dictionary and 重編本 a source of it, so a word has one entry per reading,
// whichever sources its senses come from.
//
//   • An entry is a headword and its 注音. A reading only 重編本 has is an entry
//     of its own, after the headword's others.
//   • A sense goes after the senses of its part of speech, or, when the entry
//     has none, starts that group at the end. 重編本 gives most words no part of
//     speech: such a sense takes the entry's when the entry has only one, and
//     otherwise comes last with none.
//   • A meaning both sources word alike is one sense. It is alike when one text
//     begins with the whole of the other, or when they differ only in their
//     examples and quotations. Another name (「也作「覆姓」」) is no
//     example. The longer text is kept as it is written; no text is put together
//     from two. The packs take its examples out later (moe_examples.mjs).
// =============================================================================
import { listReferences } from './moe_revised.mjs';

const toHanText = (text) => text.replace(/[^\p{Script=Han}]/gu, '');

// A sentence that quotes a book: 「《禮記．月令》：「…」」, 「唐．杜甫〈…〉詩：「…」」.
const QUOTATION = /[》〉][^。「]{0,6}：「/u;

// What a sense says before its first example or quotation, Chinese characters
// only, or the words it refers to.
const toExplanation = (sense) => {
    const sentences = sense.definition.split(/如：/u)[0].split(/(?<=。)/u);
    const end = sentences.findIndex((sentence, at) => QUOTATION.test(sentence) || (at > 0 && sentence.startsWith('如')));
    return listReferences(sense).join('') || toHanText(sentences.slice(0, end < 0 ? undefined : end).join(''));
};

// Whether `text` is one or more whole sentences at the start of `longerText`.
const isLeadingText = (text, longerText) => longerText.startsWith(text)
    && (text.length === longerText.length || /[。！？」』）]$/u.test(text));

// The other names a text gives: 「也作「覆姓」」, 「也稱為「矢量」」.
const listOtherNames = (text) => [...text.matchAll(/(?:也|亦|或|又|簡)(?:作|稱為|稱)「([^」]+)」/gu)].map(([, name]) => name);

// Whether the shorter of the two texts gives a name the longer one lacks.
const losesOtherName = (text, otherText) => {
    const [shorter, longer] = text.length < otherText.length ? [text, otherText] : [otherText, text];
    return listOtherNames(shorter).some((name) => !longer.includes(name));
};

const isSameMeaning = (sense, otherSense) => (
    toExplanation(sense) !== '' && toExplanation(sense) === toExplanation(otherSense)
        && !losesOtherName(sense.definition, otherSense.definition))
    || isLeadingText(sense.definition, otherSense.definition)
    || isLeadingText(otherSense.definition, sense.definition);

// Some rows leave out the space between two syllables.
const toReadingKey = (zhuyin) => zhuyin.replace(/\s/gu, '');

// The base sense of the same reading that says the same as `sense` of `word`.
const findSameSense = (word, sense, baseWords) => baseWords
    .filter((base) => toReadingKey(base.zhuyin) === toReadingKey(word.zhuyin))
    .flatMap((base) => base.senses)
    .find((base) => isSameMeaning(base, sense));

// Splits `words` (readRevisedWords) into what `baseWords` (mergeIdiomWords) don't
// say yet and what they do: `words`, with only their new senses, and
// `definitions`, Map(key of a base sense → the longer text for it).
export const separateNewSenses = (words, baseWords) => {
    const baseByHeadword = Map.groupBy(baseWords, (word) => word.headword);
    const definitions = new Map();
    const newWords = words.map((word) => ({
        ...word,
        senses: word.senses.filter((sense) => {
            const same = findSameSense(word, sense, baseByHeadword.get(word.headword) ?? []);
            if (same && sense.definition.length > (definitions.get(same.key) ?? same.definition).length
                && listReferences(sense).length === 0) {
                definitions.set(same.key, sense.definition);
            }
            return !same;
        }),
    })).filter((word) => word.senses.length > 0);
    return { words: newWords, definitions };
};

const readZhuyin = (word) => word.readings.find(({ kind }) => kind === 'zhuyin')?.text ?? '';

// `senses` in their order, with each of `newSenses` after the last one of its
// part of speech.
const addSenses = (senses, newSenses) => {
    const partsOfSpeech = new Set(senses.map((sense) => sense.pos));
    const [onlyPos] = partsOfSpeech.size === 1 ? partsOfSpeech : [''];
    const merged = [...senses];
    const unlabelled = [];
    for (const sense of newSenses) {
        const pos = sense.pos || onlyPos;
        if (pos === '') {
            unlabelled.push(sense);
            continue;
        }
        const last = merged.findLastIndex((other) => other.pos === pos);
        merged.splice(last < 0 ? merged.length : last + 1, 0, { ...sense, pos });
    }
    return [...merged, ...unlabelled];
};

// The pack words `packWords` with `newWords`, both as toMoePackWords returns
// them, put in: into the entry with the same headword and 注音, else as entries
// of their own.
export const mergePackWords = (packWords, newWords) => {
    const toEntryKey = (word) => `${word.headword}\x1f${toReadingKey(readZhuyin(word))}`;
    const entries = new Map();
    const merged = [];
    for (const word of [...packWords, ...newWords]) {
        const key = toEntryKey(word);
        const entry = entries.get(key);
        if (entry) {
            entry.senses = addSenses(entry.senses, word.senses);
        } else {
            const copy = { ...word };
            entries.set(key, copy);
            merged.push(copy);
        }
    }
    return merged;
};
