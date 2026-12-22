// =============================================================================
// tool/dictionary/lib/ja_worklist.mjs
//
// The senses of the 日 packs that have no row of ours yet, common words first,
// as the items a run writes (ja_run.mjs).
// =============================================================================
import { findMainWord, isSearchOnly, rankWord } from './jmdict_senses.mjs';

const MAX_FORMS = 6;

// What a tag means to a writer, for the tags that change what to write.
const TAG_NAMES = new Map(Object.entries({
    arch: 'archaic', obs: 'obsolete', dated: 'dated', hist: 'historical', rare: 'rare', col: 'colloquial',
    sl: 'slang', 'net-sl': 'Internet slang', 'm-sl': 'manga slang', vulg: 'vulgar', derog: 'derogatory',
    X: 'vulgar', sens: 'sensitive', chn: "children's language", fam: 'familiar', fem: 'used by women',
    male: 'used by men', hon: 'honorific (尊敬語)', hum: 'humble (謙譲語)', pol: 'polite (丁寧語)',
    form: 'formal or literary', poet: 'poetical', joc: 'jocular', euph: 'euphemistic', id: 'idiom',
    proverb: 'proverb', yoji: '四字熟語', 'on-mim': 'onomatopoeic or mimetic', abbr: 'abbreviation',
    uk: 'usually written in kana',
}));

// The form of a sense that is limited to some: `main` when it is one of them.
const pickForm = (only, main) => (only.length === 0 || only.includes(main) ? main : only[0]);

const toItems = (entry, best) => {
    const forms = [...new Set([...entry.kanji, ...entry.kana].filter((form) => !isSearchOnly(form)).map((f) => f.text))];
    const reading = best.readings[0] ?? entry.kana[0].text;
    return entry.senses.map((sense) => ({
        key: sense.key,
        seq: entry.seq,
        word: pickForm(sense.onlyKanji, best.headword),
        reading: pickForm(sense.onlyKana, reading),
        forms: forms.slice(0, MAX_FORMS),
        pos: sense.pos,
        meaning: sense.glosses.join('; '),
        note: [
            ...sense.tags.map((tag) => TAG_NAMES.get(tag) ?? tag),
            ...sense.notes,
            ...(sense.onlyKanji.length > 0 ? [`only for ${sense.onlyKanji.join('、')}`] : []),
            ...(sense.onlyKana.length > 0 ? [`only when read ${sense.onlyKana.join('、')}`] : []),
        ].join('; '),
    }));
};

// The senses with no row in every one of `files` (Maps by key).
export const buildJaItems = ({ entries, frequency, files }) => entries
    .map((entry) => ({ entry, best: findMainWord(entry, frequency) }))
    .filter(({ best }) => best !== undefined)
    .sort((a, b) => rankWord(a.best, frequency) - rankWord(b.best, frequency))
    .flatMap(({ entry, best }) => toItems(entry, best))
    .filter((item) => !files.every((rows) => rows.has(item.key)));
