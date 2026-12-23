// =============================================================================
// tool/dictionary/lib/jmdict_senses.mjs
//
// JMdict's entries with their senses kept apart (spec 字典.md 「綜合字典」):
// the base every 日 pack shares, so 日→日, 日→繁, 日→簡 and 日→英 show the same
// senses of a word in the same order. (sources.mjs parses the same file into
// flat rows of glosses, for the reverse hints of the English packs.)
//
// A sense has no id in JMdict, so its key is a hash of the entry's number and
// its English glosses. JMdict changes every day: a sense whose glosses are
// reworded gets a new key, its row no longer matches, and it shows its English
// glosses until it is written again.
// =============================================================================
import { createHash } from 'node:crypto';

const XML_ENTITIES = [
    [/&lt;/g, '<'], [/&gt;/g, '>'], [/&quot;/g, '"'], [/&apos;/g, "'"], [/&amp;/g, '&'],
];
const decodeXml = (text) => XML_ENTITIES.reduce((acc, [re, ch]) => acc.replace(re, ch), text);

// The texts of each <name> element in `xml`.
const readTexts = (xml, name) => [...xml.matchAll(new RegExp(`<${name}(?: [^>]*)?>([^<]*)</${name}>`, 'g'))]
    .map((m) => decodeXml(m[1]).trim())
    .filter((text) => text !== '');
// The same for an element whose text is one entity (&v1;): the entity's name.
const readCodes = (xml, name) => readTexts(xml, name).map((text) => text.replace(/^&|;$/g, ''));
const readBlocks = (xml, name) => [...xml.matchAll(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, 'g'))].map((m) => m[1]);

const toKey = (seq, glosses, nth) => createHash('sha256')
    .update([seq, ...glosses, ...(nth > 0 ? [`#${nth}`] : [])].join('\x1f'))
    .digest('hex')
    .slice(0, 12);

const readSenses = (seq, xml) => {
    const counts = new Map();
    let pos = [];
    return readBlocks(xml, 'sense').map((block) => {
        // A sense that names no part of speech has the previous one's.
        const ownPos = readCodes(block, 'pos');
        pos = ownPos.length > 0 ? ownPos : pos;
        const glosses = readTexts(block, 'gloss');
        const id = glosses.join('\x1f');
        const nth = counts.get(id) ?? 0;
        counts.set(id, nth + 1);
        return {
            key: toKey(seq, glosses, nth),
            pos,
            glosses,
            notes: readTexts(block, 's_inf'),
            tags: ['misc', 'field', 'dial'].flatMap((name) => readCodes(block, name)),
            // The forms this sense is limited to; none means all.
            onlyKanji: readTexts(block, 'stagk'),
            onlyKana: readTexts(block, 'stagr'),
        };
    }).filter((sense) => sense.glosses.length > 0);
};

// Every entry of JMdict_e: { seq, kanji: [{ text, info, priorities }],
// kana: [{ text, info, priorities, onlyKanji, isAlone }], senses }.
export const parseJmdictEntries = (xml) => readBlocks(xml, 'entry').map((entry) => {
    const [seq] = readTexts(entry, 'ent_seq');
    return {
        seq,
        kanji: readBlocks(entry, 'k_ele').map((block) => ({
            text: readTexts(block, 'keb')[0], info: readCodes(block, 'ke_inf'), priorities: readTexts(block, 'ke_pri'),
        })),
        kana: readBlocks(entry, 'r_ele').map((block) => ({
            text: readTexts(block, 'reb')[0],
            info: readCodes(block, 're_inf'),
            priorities: readTexts(block, 're_pri'),
            onlyKanji: readTexts(block, 're_restr'),
            // A kana form that is not a reading of the kanji forms.
            isAlone: block.includes('<re_nokanji'),
        })),
        senses: readSenses(seq, entry),
    };
}).filter((entry) => entry.kana.length > 0 && entry.senses.length > 0);

// The forms JMdict lists only so that a search finds the entry.
export const isSearchOnly = (form) => form.info.some((code) => code.toLowerCase() === 'sk');

const usuallyKana = (sense) => sense.tags.includes('uk');

const isShownFor = (sense, kanji, kana) => (sense.onlyKanji.length === 0 || sense.onlyKanji.includes(kanji))
    && (sense.onlyKana.length === 0 || kana.some((text) => sense.onlyKana.includes(text)));

// The words an entry gives a pack: [{ headword, form, readings, senses }].
// Each kanji form is one, with the readings and senses it may have. A kana
// form is one when the entry has no kanji, when the form stands alone, or for
// the senses usually written in kana (有難う is met as ありがとう).
export const listEntryWords = (entry) => {
    const shownKana = entry.kana.filter((kana) => !isSearchOnly(kana));
    const kanjiWords = entry.kanji.map((form) => {
        const readings = shownKana
            .filter((kana) => !kana.isAlone && (kana.onlyKanji.length === 0 || kana.onlyKanji.includes(form.text)))
            .map((kana) => kana.text);
        return {
            headword: form.text,
            form,
            readings,
            senses: entry.senses.filter((sense) => isShownFor(sense, form.text, readings)),
        };
    });
    const kanaWords = shownKana.map((form) => ({
        headword: form.text,
        form,
        readings: [form.text],
        senses: entry.senses.filter((sense) => (entry.kanji.length === 0 || form.isAlone || usuallyKana(sense))
            && (sense.onlyKana.length === 0 || sense.onlyKana.includes(form.text))),
    }));
    return [...kanjiWords, ...kanaWords].filter((word) => word.senses.length > 0);
};

const UNRANKED = 1e6;
const UNMARKED = 30000;

// How common a form is, lower first: by JMdict's own marks (nf01 is the 500
// most frequent words of its newspaper count, ichi1 / news1 / spec1 / gai1 a
// common word) and the form's place in a frequency list (`frequency`:
// Map(word → place)). The list counts a spelling whatever it stands for, so a
// form JMdict doesn't mark ranks after the marked ones: 家 is いえ before や.
const rankForm = (form, frequency) => {
    const marks = form.priorities.map((mark) => {
        const count = /^nf(\d+)$/.exec(mark);
        return count ? Number(count[1]) * 500 : { 1: 12000, 2: 24000 }[mark.at(-1)] ?? UNRANKED;
    });
    const place = frequency.get(form.text) ?? UNRANKED;
    const rank = marks.length > 0 ? Math.min(place, ...marks) : place + UNMARKED;
    return isSearchOnly(form) || form.info.includes('rK') ? rank + UNRANKED : rank;
};

// How common each word of an entry is, for the order of words that share a
// headword: the app shows the first (辛い, 人気).
export const rankWord = (word, frequency) => rankForm(word.form, frequency);

// The word that stands for an entry: its most common one. Of two as common,
// the kana one when the first sense is usually written so.
export const findMainWord = (entry, frequency) => {
    const words = listEntryWords(entry).filter((word) => !isSearchOnly(word.form));
    const isKanaFirst = usuallyKana(entry.senses[0]);
    return words
        .map((word) => ({
            word, rank: rankWord(word, frequency), isPreferred: isKanaFirst === (word.readings[0] === word.headword),
        }))
        .sort((a, b) => a.rank - b.rank || Number(b.isPreferred) - Number(a.isPreferred))[0]?.word;
};

// How far down its entry's list a word's form stands: 本 is the first form of
// ほん and the second of もと.
const findFormPlace = (entry, { form }) => Math.max(entry.kanji.indexOf(form), entry.kana.indexOf(form));

// The words of every entry, common first. Of two as common, the one whose form
// its entry lists earlier; then in JMdict's order.
export const listRankedWords = (entries, frequency) => entries
    .flatMap((entry) => listEntryWords(entry).map((word) => ({
        ...word, rank: rankWord(word, frequency), place: findFormPlace(entry, word),
    })))
    .sort((a, b) => a.rank - b.rank || a.place - b.place);

// A frequency list, one `word count` per line, most frequent first.
export const parseFrequencyList = (text) => new Map(text.split('\n')
    .map((line) => line.split(' ')[0])
    .filter((word) => word !== '')
    .map((word, i) => [word, i + 1]));
