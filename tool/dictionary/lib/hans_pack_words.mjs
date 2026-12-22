// =============================================================================
// tool/dictionary/lib/hans_pack_words.mjs
//
// The words of the 简 packs (spec 字典.md 「簡體中文」), built on the rows of
// hans_senses.mjs: 简→简, 简→英 and 简→日 show the same senses of each word, in
// the same order, with the same part of speech and example.
//
//   • 简→简: our own definition, and an idiom's origin after it, headed 典故.
//   • 简→英, 简→日: the equivalents, definition and origin of the 繁→英 and
//     繁→日 rows with the same sense key. They name Chinese words as the 繁
//     packs spell them (「See 避重就輕.」), so each is turned into the word the
//     简 packs have for it. A definition that would then point to nothing, or
//     to its own word, takes the text it pointed to.
//   • Several 教育部 words may be one mainland word (番茄 and 西紅柿, 爐 and
//     鑪): their senses make one word per headword and reading, those of the
//     word whose plain conversion is the headword first.
//   • The word shows the reading in lower case when any of its senses has it
//     so: a capital marks a name.
// =============================================================================
import { isDroppedRow } from './hans_senses.mjs';
import { toDefinitionWithAllusion, toPosLabel } from './moe_pack_words.mjs';
import { toToneMarkedPinyin } from './pinyin_tone_marks.mjs';

// The whole of a definition that only points to another word, by gloss
// language, and each pointer or Chinese word inside a longer text.
const POINTERS = Object.freeze({
    en: /^See ([^\s.]+)\.?$/u,
    ja: /^「([^」]+)」を参照。?$/u,
});
const CHINESE_WORDS = Object.freeze({
    en: /\p{Script=Han}+/gu,
    ja: /(?<=「)[^」]+(?=」を参照)/gu,
});
// Pointers may chain; a loop must end.
const MAX_POINTERS = 4;

// The senses of `words` (mergeIdiomWords) that have no row in `hansRows`, or
// an allusion with no origin of ours in `origins`: [{ headword, key }]. A
// dropped sense needs no origin.
export const findMissingHansSenses = (words, hansRows, origins) => words.flatMap((word) => word.senses
    .filter((sense) => {
        const row = hansRows.get(sense.key);
        return !row || (Boolean(sense.allusion) && !isDroppedRow(row) && !origins.has(sense.key));
    })
    .map((sense) => ({ headword: word.headword, key: sense.key })));

// The kept senses of `words` that a 简→`glossLang` pack can't show, because
// the 繁 pair's `rows` or `allusions` lack them: [{ headword, key }].
export const findUntranslatedHansSenses = (words, hansRows, rows, allusions) => words.flatMap((word) => word.senses
    .filter((sense) => !isDroppedRow(hansRows.get(sense.key))
        && (!rows.has(sense.key) || (Boolean(sense.allusion) && !allusions.has(sense.key))))
    .map((sense) => ({ headword: word.headword, key: sense.key })));

// Turns Traditional Chinese into Simplified with CC-CEDICT's pairs: a word it
// lists as a whole, else character by character.
export const buildSimplifier = (cedict) => {
    const byWord = new Map();
    for (const { trad, simp } of cedict) {
        if (!byWord.has(trad)) {
            byWord.set(trad, simp);
        }
    }
    return (text) => byWord.get(text) ?? [...text].map((c) => byWord.get(c) ?? c).join('');
};

const isLowerCase = (text) => text === text.toLowerCase();

// The words of the 简 packs before a gloss language is chosen: [{ headword,
// reading, senses: [{ key, pos, row, hasAllusion }] }], in the dictionary's
// order. `posRows` are the zh-Hant-en rows.
export const groupHansWords = ({ words, hansRows, posRows, simplify }) => {
    const groups = new Map();
    for (const word of words) {
        for (const sense of word.senses) {
            const row = hansRows.get(sense.key);
            if (isDroppedRow(row)) {
                continue;
            }
            const id = `${row.headword}\t${row.reading.toLowerCase()}`;
            const group = groups.get(id) ?? { headword: row.headword, reading: row.reading, own: [], others: [] };
            if (isLowerCase(row.reading)) {
                group.reading = row.reading;
            }
            const isOwnWord = simplify(word.headword) === row.headword;
            (isOwnWord ? group.own : group.others).push({
                key: sense.key,
                pos: posRows.get(sense.key)?.pos ?? sense.pos,
                row,
                hasAllusion: Boolean(sense.allusion),
            });
            groups.set(id, group);
        }
    }
    return [...groups.values()].map(({ headword, reading, own, others }) => ({
        headword, reading, senses: [...own, ...others],
    }));
};

// Reads a 繁 pair's texts for the 简 packs: (key, text) → the text with the
// 简 packs' words in it.
const buildTextReader = ({ glossLang, words, hansRows, rows, simplify }) => {
    const firstByHeadword = new Map();
    for (const word of words) {
        if (!firstByHeadword.has(word.headword)) {
            firstByHeadword.set(word.headword, word.senses[0].key);
        }
    }
    const toHansWord = (traditional) => {
        const row = hansRows.get(firstByHeadword.get(traditional));
        return row && !isDroppedRow(row) ? row.headword : simplify(traditional);
    };
    const read = (key, text, depth = 0) => {
        const targetKey = firstByHeadword.get(POINTERS[glossLang].exec(text)?.[1]);
        const target = hansRows.get(targetKey);
        const isLost = target !== undefined
            && (isDroppedRow(target) || target.headword === hansRows.get(key).headword);
        if (isLost && rows.has(targetKey) && depth < MAX_POINTERS) {
            return read(key, rows.get(targetKey).definition, depth + 1);
        }
        return text.replace(CHINESE_WORDS[glossLang], toHansWord);
    };
    return read;
};

// The pack words of `groups` (groupHansWords) for 简→简. `origins` are our own.
export const toHansPackWords = (groups, origins) => groups.map(({ headword, reading, senses }) => ({
    headword,
    readings: [{ kind: 'pinyin', text: toToneMarkedPinyin(reading) }],
    senses: senses.map(({ key, pos, row, hasAllusion }) => ({
        pos: toPosLabel('zh-Hans', pos),
        definition: toDefinitionWithAllusion('zh-Hans', row.definition, hasAllusion ? origins.get(key) : ''),
        examples: [row.example],
        key,
    })),
}));

// The pack words of `groups` for 简→`glossLang`, from the 繁 pair's `rows` and
// `allusions`.
export const toTranslatedHansPackWords = ({
    groups, glossLang, words, hansRows, rows, allusions, simplify,
}) => {
    const read = buildTextReader({ glossLang, words, hansRows, rows, simplify });
    return groups.map(({ headword, reading, senses }) => ({
        headword,
        readings: [{ kind: 'pinyin', text: toToneMarkedPinyin(reading) }],
        senses: senses.map(({ key, pos, row, hasAllusion }) => ({
            pos: toPosLabel(glossLang, pos),
            definition: toDefinitionWithAllusion(
                glossLang, read(key, rows.get(key).definition), hasAllusion ? read(key, allusions.get(key)) : '',
            ),
            examples: [row.example],
            key,
            translation: rows.get(key).equivalents,
        })),
    }));
};
