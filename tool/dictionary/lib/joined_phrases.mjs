// =============================================================================
// tool/dictionary/lib/joined_phrases.mjs
//
// The `phrases` rows of the Chinese and Japanese packs (spec 字典.md
// 「各語言走同一段流程找較長的詞」): each headword a tap finds only parts of,
// listed under every one of those parts (薦頭 under 薦 and 頭), as an English
// phrase is under its words.
// =============================================================================

// Punctuation, symbols and spaces: a consumer joins no words across them.
const BREAK = /[\p{P}\p{S}\p{Z}]/u;

// The reader page goes through the text by UTF-16 unit, so it can't join a
// character of two units (𫗦) with others.
const TWO_UNIT_CHARACTER = /[\u{10000}-\u{10FFFF}]/u;

// 2 or 3 kana are nearly always grammar (には, である), not a word to offer.
const MAX_GRAMMAR_KANA = 3;
const KANA_ONLY = /^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u;
const isGrammarKana = (word) => word.length <= MAX_GRAMMAR_KANA && KANA_ONLY.test(word);

// `splitWord` gives the words a tap finds in a headword (word_splitters.mjs).
// They are listed in lower case, as a consumer asks for them.
export const listJoinedPhrases = (headwords, splitWord) => [...new Set(headwords)]
    .filter((phrase) => !BREAK.test(phrase) && !TWO_UNIT_CHARACTER.test(phrase) && !isGrammarKana(phrase))
    .flatMap((phrase) => {
        const parts = splitWord(phrase);
        return parts.length < 2 ? [] : [...new Set(parts.map((part) => part.toLowerCase()))]
            .map((word) => ({ word, phrase }));
    });
