// =============================================================================
// tool/dictionary/lib/extra_char_words.mjs
//
// The variant and rare characters in the 繁 packs, those the words of a pack leave out:
//   • a character none of its standard ones explains is a word of its own: with
//     《康熙字典》's text in 繁→繁, with Unihan's English gloss in 繁→英. No
//     source has one in Japanese, so 繁→日 gets none. An entry of
//     《康熙字典》 that only names another rare character (同搲) is followed by
//     that one's text;
//   • a variant (着, 衆, 儍) is a `forms` row to each standard character the
//     pack has, as `labor` is to `labour`. A variant that is a headword too
//     (台) keeps to its own entry.
// =============================================================================
import { findCharacterNamedByEntry } from './kangxi.mjs';
import { toToneMarkedPinyin } from './pinyin_tone_marks.mjs';

const listHeadwords = (packWords) => new Set(packWords.map((word) => word.headword));

// `senses`, and those of the character they only name, if any.
const listFollowedSenses = (kangxi, char, seen = new Set([char])) => {
    const senses = kangxi.get(char) ?? [];
    const named = findCharacterNamedByEntry(senses);
    if (named === null || !named.isWhole || seen.has(named.char)) {
        return senses;
    }
    return [...senses, ...listFollowedSenses(kangxi, named.char, seen.add(named.char))];
};

// Parted at each `;` outside parentheses, without the code points Unihan names
// beside a character: 「(same as U+738A 玊) jade; a surname」.
const listGlosses = (english) => (english.replace(/U\+[\dA-F]+ /gu, '').match(/(?:\([^)]*\)|[^;])+/gu) ?? [])
    .map((gloss) => gloss.trim())
    .filter((gloss) => gloss !== '');

const toSenses = (row, glossLang, kangxi) => {
    if (glossLang === 'zh-Hant') {
        return listFollowedSenses(kangxi, row.char).map((definition) => ({ definition }));
    }
    const translation = listGlosses(row.english);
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
