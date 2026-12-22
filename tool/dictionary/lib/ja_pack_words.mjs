// =============================================================================
// tool/dictionary/lib/ja_pack_words.mjs
//
// The words of the 日 packs. All four have the same words and senses, from
// JMdict (jmdict_senses.mjs), and the same example, ours (ja_senses.mjs):
//
//   • 日→英: JMdict's glosses as the equivalents, its usage note as the
//     definition.
//   • 日→日: our definition.
//   • 日→繁, 日→简: our equivalents and definition.
//
// A sense we have no row for yet shows JMdict's English glosses as its
// definition, so no pack has fewer words than 日→英.
// =============================================================================
import { TRANSLATION_SEPARATOR } from './english_translations.mjs';
import { toJaPosLabel } from './ja_pos.mjs';

const ENGLISH = 'en';

const toEnglishText = (sense) => ({
    definition: sense.notes.join('; '),
    translation: sense.glosses.flatMap((gloss) => gloss.split(';')).map((gloss) => gloss.trim()).filter((g) => g !== ''),
});

const toOwnText = (sense, row) => {
    if (row === undefined) {
        return { definition: sense.glosses.join('; ') };
    }
    return {
        definition: row.definition,
        ...(row.translation ? { translation: row.translation.split(TRANSLATION_SEPARATOR) } : {}),
    };
};

// The pack words of `words` (listRankedWords) in `glossLang`. `rows` are the
// rows of that language's file, `examples` those of ja.tsv.
export const toJaPackWords = ({ words, glossLang, rows, examples }) => words.map(({ headword, readings, senses }) => ({
    headword,
    readings: readings.map((text) => ({ kind: 'kana', text })),
    senses: senses.map((sense) => ({
        pos: toJaPosLabel(glossLang, sense.pos),
        examples: examples.has(sense.key) ? [examples.get(sense.key).example] : [],
        key: sense.key,
        ...(glossLang === ENGLISH ? toEnglishText(sense) : toOwnText(sense, rows.get(sense.key))),
    })),
}));
