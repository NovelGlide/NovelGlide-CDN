// =============================================================================
// tool/dictionary/lib/hans_worklist.mjs
//
// The senses a run of the model writes for the 简 packs (hans_senses.mjs), as
// the items hans_requests.mjs puts in its requests. Pure:
// write_hans_senses.mjs reads the sources and hands them here.
//
// An item is one 教育部 sense that has no row yet:
//   { key, word, simplified, readings, taiwanReading, pos, english,
//     englishOrigin, definition, allusion }
// `english` and `englishOrigin` are our own, from the zh-Hant-en rows, whose
// part of speech every pack shares; `definition` and `allusion` are 教育部's,
// for the reviewer and the overlap check.
// =============================================================================

// 「See 避重就輕.」: a sense our English only points to another word for.
const POINTER = /^See ([^\s.]+)\.?$/u;
// Pointers may chain; a loop must end.
const MAX_POINTERS = 4;

// Our English of each sense: its equivalents, then its definition. A
// definition that only points to another word gives that word's.
const buildEnglishReader = (words, englishRows) => {
    const firstKeyOf = new Map();
    for (const word of words) {
        if (!firstKeyOf.has(word.headword)) {
            firstKeyOf.set(word.headword, word.senses[0].key);
        }
    }
    const resolve = (row, depth = 0) => {
        const target = englishRows.get(firstKeyOf.get(POINTER.exec(row.definition)?.[1]));
        return target && depth < MAX_POINTERS ? resolve(target, depth + 1) : row.definition;
    };
    return (row) => `${row.equivalents.join('; ')}. ${resolve(row)}`;
};

// The items of the senses of `words` (mergeIdiomWords) with no row in
// `hansRows`, in the dictionary's order. `simplifiedByWord` maps each headword
// to its plain conversion, `readingsBySimp` is indexCedictReadings.
export const buildHansItems = ({
    words, hansRows, englishRows, englishAllusions, simplifiedByWord, readingsBySimp,
}) => {
    const readEnglish = buildEnglishReader(words, englishRows);
    return words.flatMap((word) => word.senses
        .filter((sense) => !hansRows.has(sense.key))
        .map((sense) => {
            const row = englishRows.get(sense.key);
            if (!row) {
                throw new Error(`${word.headword}: no zh-Hant-en row for sense ${sense.key}`);
            }
            const simplified = simplifiedByWord.get(word.headword);
            return {
                key: sense.key,
                word: word.headword,
                simplified,
                readings: readingsBySimp.get(simplified) ?? [],
                taiwanReading: word.pinyin,
                pos: row.pos,
                english: readEnglish(row),
                englishOrigin: sense.allusion ? englishAllusions.get(sense.key) ?? '' : '',
                definition: sense.definition,
                allusion: sense.allusion ?? '',
            };
        }));
};
