// =============================================================================
// tool/dictionary/lib/moe_pack_words.mjs
//
// The words of the 繁 packs built on the 教育部 senses (spec 字典.md
// 「綜合字典」): 繁→繁, 繁→英 and 繁→日 show the same senses of each
// 簡編本 word, in its order, with the same part of speech and examples.
//
//   • 繁→繁: the 教育部 definition, its examples and quotations taken out
//     (moe_examples.mjs). They join the examples in every gloss language.
//   • 繁→英, 繁→日: each sense's equivalents and its translated definition
//     from data/translations/<pair>.tsv (moe_translations.mjs). The examples
//     stay in Chinese.
//   • Part of speech: the zh-Hant-en row's, else the one 教育部 gives
//     (moe_senses.mjs), written as a label in the pack's gloss language.
//   • A 成語典 idiom (moe_idioms.mjs): its sense's allusion follows the
//     definition as its own paragraph, headed 典故 / Origin / 由来; 繁→英 and
//     繁→日 take the translated allusion from <pair>.allusions.tsv.
//   • A translated pack is built only when every sense has its row (see
//     findMissingSenses): a pack with gaps would show fewer senses than 繁→繁.
// =============================================================================
import { pickExamples, splitExamples } from './moe_examples.mjs';
import { toToneMarkedPinyin } from './pinyin_tone_marks.mjs';

// What heads the allusion paragraph, by gloss language.
const ALLUSION_HEADS = Object.freeze({ 'zh-Hant': '典故：', 'zh-Hans': '典故：', en: 'Origin: ', ja: '由来：' });

// A definition with its allusion paragraph, when there is one.
export const toDefinitionWithAllusion = (glossLang, definition, allusion) => (allusion
    ? `${definition}\n\n${ALLUSION_HEADS[glossLang]}${allusion}`
    : definition);

// The part-of-speech label of each MOE_PARTS_OF_SPEECH code, by gloss language.
const POS_LABELS = Object.freeze({
    'zh-Hant': {
        名: '名詞', 動: '動詞', 形: '形容詞', 副: '副詞', 代: '代名詞', 介: '介詞',
        連: '連詞', 助: '助詞', 歎: '歎詞', 擬: '狀聲詞', 量: '量詞', 綴: '詞綴',
    },
    'zh-Hans': {
        名: '名词', 動: '动词', 形: '形容词', 副: '副词', 代: '代词', 介: '介词',
        連: '连词', 助: '助词', 歎: '叹词', 擬: '拟声词', 量: '量词', 綴: '词缀',
    },
    en: {
        名: 'noun', 動: 'verb', 形: 'adjective', 副: 'adverb', 代: 'pronoun', 介: 'preposition',
        連: 'conjunction', 助: 'particle', 歎: 'interjection', 擬: 'onomatopoeia', 量: 'classifier', 綴: 'affix',
    },
    ja: {
        名: '名詞', 動: '動詞', 形: '形容詞', 副: '副詞', 代: '代名詞', 介: '介詞',
        連: '接続詞', 助: '助詞', 歎: '感動詞', 擬: '擬声語', 量: '量詞', 綴: '接辞',
    },
});

// The label of `pos` in `glossLang`, '' for none.
export const toPosLabel = (glossLang, pos) => {
    const labels = POS_LABELS[glossLang];
    if (!labels) {
        throw new Error(`no part-of-speech labels for "${glossLang}"`);
    }
    return pos ? labels[pos] ?? '' : '';
};

// The senses of `words` that have no row in `rows`, or have an allusion
// with no translation in `allusions`: [{ headword, key }].
export const findMissingSenses = (words, rows, allusions = new Map()) => words.flatMap((word) => word.senses
    .filter((sense) => !rows.has(sense.key) || (Boolean(sense.allusion) && !allusions.has(sense.key)))
    .map((sense) => ({ headword: word.headword, key: sense.key })));

const toReadings = (word) => [
    ...(word.zhuyin ? [{ kind: 'zhuyin', text: word.zhuyin }] : []),
    ...(word.pinyin ? [{ kind: 'pinyin', text: toToneMarkedPinyin(word.pinyin) }] : []),
];

// The pack words of `words` (readMoeWords, mergeIdiomWords) for `glossLang`.
// `posRows` are the zh-Hant-en rows; `rows` and `allusions` are the pack's
// own translation rows and translated allusions, required for a gloss
// language other than zh-Hant. `definitions` are the longer texts 重編本 has for
// some senses, by key (moe_merge.mjs).
export const toMoePackWords = ({ words, glossLang, posRows, rows, allusions = new Map(), definitions = new Map() }) => {
    const isOwnLanguage = glossLang === 'zh-Hant';
    return words.map((word) => ({
        headword: word.headword,
        readings: toReadings(word),
        senses: word.senses.map((sense) => {
            const pos = toPosLabel(glossLang, posRows.get(sense.key)?.pos ?? sense.pos);
            const { definition, lines, quotes } = splitExamples(definitions.get(sense.key) ?? sense.definition);
            const examples = pickExamples({ examples: sense.examples, lines, quotes });
            if (isOwnLanguage) {
                return {
                    pos,
                    definition: toDefinitionWithAllusion(glossLang, definition, sense.allusion),
                    examples,
                    key: sense.key,
                };
            }
            const row = rows.get(sense.key);
            if (!row) {
                throw new Error(`${glossLang}: no translation of ${word.headword} sense ${sense.key}`);
            }
            const allusion = sense.allusion ? allusions.get(sense.key) : '';
            if (allusion === undefined) {
                throw new Error(`${glossLang}: no translated allusion of ${word.headword} sense ${sense.key}`);
            }
            return {
                pos,
                definition: toDefinitionWithAllusion(glossLang, row.definition, allusion),
                examples,
                key: sense.key,
                translation: row.equivalents,
            };
        }),
    }));
};
