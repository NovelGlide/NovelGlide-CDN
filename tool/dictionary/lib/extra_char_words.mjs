// =============================================================================
// tool/dictionary/lib/extra_char_words.mjs
//
// The variant and rare characters in the 繁 packs (spec 字典.md 「中文的異體字和
// 生僻字」), those the words of a pack leave out:
//   • a character none of its standard ones explains is a word of its own: with
//     《康熙字典》's text in 繁→繁, with Unihan's English gloss in 繁→英. No
//     source has one in Japanese, so 繁→日 gets none;
//   • a variant (着, 衆, 儍) is a `forms` row to each standard character the
//     pack has, as `labor` is to `labour`. A variant that is a headword too
//     (台) keeps to its own entry.
// =============================================================================
import { toToneMarkedPinyin } from './pinyin_tone_marks.mjs';

const listHeadwords = (packWords) => new Set(packWords.map((word) => word.headword));

const toSenses = (row, glossLang, kangxi) => {
    if (glossLang === 'zh-Hant') {
        return (kangxi.get(row.char) ?? []).map((definition) => ({ definition }));
    }
    const translation = row.english.split(';').map((gloss) => gloss.trim()).filter((gloss) => gloss !== '');
    return glossLang === 'en' && translation.length > 0 ? [{ translation }] : [];
};

// `extraChars` are the rows of data/extra_chars.tsv, `kangxi` character →
// senses (parseKangxi), `packWords` the words the pack has so far.
export const listRareCharWords = ({ extraChars, kangxi, packWords, glossLang }) => {
    const headwords = listHeadwords(packWords);
    return extraChars
        .filter((row) => row.zhuyin !== '' && ![row.char, ...row.standards].some((char) => headwords.has(char)))
        .map((row) => ({
            headword: row.char,
            readings: [
                { kind: 'zhuyin', text: row.zhuyin },
                { kind: 'pinyin', text: toToneMarkedPinyin(row.pinyin) },
            ],
            senses: toSenses(row, glossLang, kangxi),
        }))
        .filter((word) => word.senses.length > 0);
};

// `variants` are 教育部's own (character → standard characters, as
// parseVariantRows gives them); `packWords` all the words of the pack.
export const listVariantForms = ({ variants, extraChars, packWords }) => {
    const headwords = listHeadwords(packWords);
    return [...variants, ...extraChars.map((row) => [row.char, row.standards])]
        .filter(([char]) => !headwords.has(char))
        .flatMap(([form, standards]) => standards
            .filter((standard) => headwords.has(standard))
            .map((lemma) => ({ form, lemma })));
};
