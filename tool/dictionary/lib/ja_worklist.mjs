// =============================================================================
// tool/dictionary/lib/ja_worklist.mjs
//
// The senses of the 日 packs, common words first, as the items a run writes
// (ja_run.mjs), and which of them the next run takes.
// =============================================================================
import { TRANSLATION_SEPARATOR } from './english_translations.mjs';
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

export const buildJaItems = ({ entries, frequency }) => entries
    .map((entry) => ({ entry, best: findMainWord(entry, frequency) }))
    .filter(({ best }) => best !== undefined)
    .sort((a, b) => rankWord(a.best, frequency) - rankWord(b.best, frequency))
    .flatMap(({ entry, best }) => toItems(entry, best));

const toMeaningId = ({ pos, meaning, note }) => [pos.join(','), meaning, note].join('\t');
const splitWords = (cell) => cell.split(TRANSLATION_SEPARATOR).filter((word) => word !== '');

// The next senses to write: the first `count` or so of `items` that have no
// row in `files` ({ <file name>: Map(key → row) }) and are not in `taken`,
// whole entries, and only those `isWanted` lets through.
//
// Many words have one sense with the very meaning of another word's. Only the
// first of them is taken; once it has a row, a later run takes the others with
// that row's text as `twin`, so they cost an example each.
export const pickJaItems = ({ items, files, taken, count, isWanted = () => true }) => {
    const hasRow = (item) => Object.values(files).every((rows) => rows.has(item.key));
    const senseCounts = new Map();
    for (const { seq } of items) {
        senseCounts.set(seq, (senseCounts.get(seq) ?? 0) + 1);
    }
    const isAlone = (item) => senseCounts.get(item.seq) === 1;
    const twins = new Map();
    for (const item of items.filter((candidate) => isAlone(candidate) && hasRow(candidate))) {
        const [ja, hant, hans] = ['ja', 'ja-zh-Hant', 'ja-zh-Hans'].map((name) => files[name].get(item.key));
        twins.set(toMeaningId(item), {
            ja: ja.definition,
            hant: splitWords(hant.translation),
            hantDefinition: hant.definition,
            hans: splitWords(hans.translation),
            hansDefinition: hans.definition,
        });
    }
    const open = new Set(items.filter((item) => isAlone(item) && taken.has(item.key)).map(toMeaningId));
    const picked = [];
    for (const item of items) {
        if (picked.length >= count && picked.at(-1).seq !== item.seq) {
            break;
        }
        const id = toMeaningId(item);
        if (hasRow(item) || taken.has(item.key) || (isAlone(item) && open.has(id)) || !isWanted(item)) {
            continue;
        }
        if (!isAlone(item)) {
            picked.push(item);
        } else if (twins.has(id)) {
            picked.push({ ...item, twin: twins.get(id) });
        } else {
            open.add(id);
            picked.push(item);
        }
    }
    return picked;
};
