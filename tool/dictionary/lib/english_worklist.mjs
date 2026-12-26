// =============================================================================
// tool/dictionary/lib/english_worklist.mjs
//
// Picks the senses of the English packs that need an equivalent written, in
// the order a reader is most likely to look them up, and gathers what the
// other dictionaries say about each, for whoever writes the equivalent (a
// person, or a model whose draft a person then reviews: spec 字典.md,
// 「翻譯從哪裡來」「品質把關」). The worklist is a working file, never
// committed and never shipped; what is written from it goes into
// data/translations/<pair>.tsv.
//
//   • Words: by a frequency list, the word as written and capitalized
//     (`i` and `I`), or else each form taken to its headword (went → go),
//     the first SENSES_PER_WORD senses of each.
//   • Phrases: headwords of more than one word, every word of them common,
//     that Wiktionary gives a Japanese or Chinese translation (a sign the
//     phrase is well known), commonest words first.
//   • A sense that already has an equivalent in the pair (our own row, or one
//     the pack takes from Wiktionary) is left out.
//   • Hints: the sense's Wiktionary equivalents, and the words whose English
//     gloss in CC-CEDICT (简, 繁) or JMdict (日) is the headword itself.
// =============================================================================

export const SENSES_PER_WORD = 3;

// The language of each pair's equivalents, as the reverse hints are keyed.
const HINT_LANGUAGE = { 'en-ja': 'ja', 'en-zh-Hant': 'zhHant', 'en-zh-Hans': 'zhHans' };

// An English gloss as the reverse index keys it: lower case, no "to " before
// a verb, nothing in parentheses, one space between words.
export const toGlossKey = (gloss) => gloss
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/^\s*to\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();

// English gloss → the words that gloss it, from CC-CEDICT ({ trad, simp,
// glosses }) and JMdict ({ surface, glosses }), glosses DICT_GS-joined.
export const buildReverseHints = (cedict, jmdict, separator) => {
    const hints = { ja: new Map(), zhHant: new Map(), zhHans: new Map() };
    const add = (map, gloss, word) => {
        const key = toGlossKey(gloss);
        if (key === '') {
            return;
        }
        const list = map.get(key) ?? [];
        if (!list.includes(word)) {
            list.push(word);
        }
        map.set(key, list);
    };
    for (const { trad, simp, glosses } of cedict) {
        for (const gloss of glosses.split(separator)) {
            add(hints.zhHant, gloss, trad);
            add(hints.zhHans, gloss, simp);
        }
    }
    for (const { surface, glosses } of jmdict) {
        for (const gloss of glosses.split(separator)) {
            add(hints.ja, gloss, surface);
        }
    }
    return hints;
};

// The words with only their present-day senses. Archaic ones are not what a
// reader most likely looks up, and a word with nothing else (made, a grub) must
// not stand in for its headword (make).
export const keepPresentDaySenses = (words) => words
    .map((word) => ({ ...word, senses: word.senses.filter((sense) => !sense.isArchaic) }))
    .filter((word) => word.senses.length > 0);

// The headwords to work on, in order: each word of `frequency` (most common
// first) taken to its headword through `lemmaOf`, kept once, at most
// `wordCount`; then at most `phraseCount` phrases.
export const pickHeadwords = ({ frequency, wordsByHeadword, lemmaOf, wordCount, phraseCount, phraseWordRank }) => {
    const picked = [];
    const seen = new Set();
    for (const form of frequency) {
        if (picked.length >= wordCount) {
            break;
        }
        // A frequency list is lower-cased: `i` is both the letter and `I`.
        const written = [form, form.charAt(0).toUpperCase() + form.slice(1)].filter((w) => wordsByHeadword.has(w));
        for (const headword of written.length > 0 ? written : (lemmaOf.get(form) ?? [])) {
            if (wordsByHeadword.has(headword) && !seen.has(headword) && picked.length < wordCount) {
                seen.add(headword);
                picked.push(headword);
            }
        }
    }
    const rank = new Map(frequency.slice(0, phraseWordRank).map((w, i) => [w, i]));
    const phrases = [...wordsByHeadword.values()]
        .filter((w) => w.headword.includes(' ') && w.senses.some((s) => s.wiktionary))
        .map((w) => ({ headword: w.headword, ranks: w.headword.toLowerCase().split(' ').map((p) => rank.get(p)) }))
        .filter((p) => p.ranks.every((r) => r !== undefined))
        .sort((a, b) => Math.max(...a.ranks) - Math.max(...b.ranks) || a.headword.localeCompare(b.headword))
        .slice(0, phraseCount)
        .map((p) => p.headword);
    return [...picked, ...phrases];
};

// The worklist rows of `pair` for `headwords`: each sense with no equivalent
// yet, with its hints. `hasEquivalent(sense)` says whether the pack already
// gives it one.
export const buildWorklist = ({ pair, headwords, wordsByHeadword, hints, hasEquivalent }) => {
    const rows = [];
    const reverse = hints[HINT_LANGUAGE[pair]];
    for (const headword of headwords) {
        const word = wordsByHeadword.get(headword);
        for (const sense of word.senses.slice(0, SENSES_PER_WORD)) {
            if (hasEquivalent(sense)) {
                continue;
            }
            const wiki = sense.wiktionary?.[HINT_LANGUAGE[pair]] ?? [];
            rows.push({
                headword,
                pos: sense.pos,
                key: sense.key,
                definition: sense.definition,
                examples: sense.examples,
                wiktionary: wiki,
                reverse: (reverse.get(toGlossKey(headword)) ?? []).slice(0, 8),
            });
        }
    }
    return rows;
};
