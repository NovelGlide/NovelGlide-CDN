// =============================================================================
// tool/dictionary/lib/moe_worklist.mjs
//
// Which 教育部 senses a run of the model writes (spec 字典.md 「綜合字典」).
// Pure: prepare_translation.mjs reads the sources and the data files and
// hands them here.
//
//   • zh-Hant-en: every sense with no zh-Hant-en row yet, or one still to be
//     written again (REWRITE_STATUS). It also gives the part of speech of a
//     sense 教育部 gives none for.
//   • zh-Hant-ja: every sense with a zh-Hant-en row (whose part of speech it
//     takes) and no zh-Hant-ja row yet, or one still to be written again, so
//     the two packs show the same.
//   • A row written again keeps its part of speech, and its equivalents go
//     first in the hints.
//   • A run takes `count` of them in key order: the keys are hashes, so the
//     pick is spread over the whole dictionary, not its first radicals.
//   • Hints, for English: the CC-CEDICT glosses of the same 繁 word.
//   • A 成語典 idiom's sense (moe_idioms.mjs) also carries its allusion, which
//     the model reads for the facts and retells in its own words.
//
// The blind test (English only): a word 教育部 gives one sense and CC-CEDICT
// one entry, whose glosses are the reference the model does not see.
// =============================================================================
import { isRewriteRow } from './moe_translations.mjs';
import { DICT_GS } from './schema.mjs';

const MAX_HINTS = 8;
const MAX_REFERENCE = 3;

// CC-CEDICT's glosses by 繁 word: Map(trad → [[gloss, …] per entry]).
export const indexCedictGlosses = (cedict) => {
    const byTrad = new Map();
    for (const { trad, glosses } of cedict) {
        const list = byTrad.get(trad) ?? [];
        list.push(glosses.split(DICT_GS).filter((g) => !/^(CL|variant of|see )/i.test(g)));
        byTrad.set(trad, list);
    }
    return byTrad;
};

const toItem = (word, sense, pos, extra = {}) => ({
    id: sense.key,
    headword: word.headword,
    reading: word.zhuyin,
    pos,
    key: sense.key,
    definition: sense.definition,
    examples: sense.examples,
    ...(sense.allusion ? { allusion: sense.allusion } : {}),
    ...extra,
});

// The items of a write run of `pair`.
export const buildMoeItems = ({ pair, words, ownRows, posRows, cedictByTrad, count }) => {
    const items = [];
    for (const word of words) {
        for (const sense of word.senses) {
            const own = ownRows.get(sense.key);
            if (own && !isRewriteRow(own)) {
                continue;
            }
            const before = own?.equivalents ?? [];
            if (pair === 'zh-Hant-en') {
                const hints = [...new Set([...before, ...(cedictByTrad.get(word.headword) ?? []).flat()])]
                    .slice(0, MAX_HINTS);
                items.push(toItem(word, sense, own?.pos ?? sense.pos, hints.length ? { hints } : {}));
            } else if (posRows.has(sense.key)) {
                items.push(toItem(word, sense, posRows.get(sense.key).pos, before.length ? { hints: before } : {}));
            } else if (posRows.has(sense.key)) {
                items.push(toItem(word, sense, posRows.get(sense.key).pos));
            }
        }
    }
    return items.sort((a, b) => a.key.localeCompare(b.key)).slice(0, count);
};

// The items of an English blind test.
export const buildMoeBlindTestItems = ({ words, cedictByTrad, count }) => {
    const items = [];
    for (const word of words) {
        const entries = cedictByTrad.get(word.headword) ?? [];
        if (word.senses.length !== 1 || entries.length !== 1 || entries[0].length === 0) {
            continue;
        }
        const [sense] = word.senses;
        items.push(toItem(word, sense, sense.pos, { reference: entries[0].slice(0, MAX_REFERENCE) }));
    }
    return items.sort((a, b) => a.key.localeCompare(b.key)).slice(0, count);
};
