// =============================================================================
// tool/dictionary/lib/moe_senses.mjs
//
// The senses of the 繁 packs (spec 字典.md 「綜合字典」): every 繁 pack, 繁→繁,
// 繁→英 and 繁→日, shows the same senses, those of 教育部《國語辭典簡編本》, in
// its order. 繁→繁 shows the 教育部 text; 繁→英 and 繁→日 show each sense
// translated (moe_translations.mjs).
//
//   • A 簡編本 釋義 cell numbers its senses「1.」「2.」…; a cell with no number
//     is one sense. A line with no number after a sense stays with that
//     sense, but a note on the whole word in full-width brackets after the
//     senses (「（原「八」字口語…）」, how it was read) is dropped.
//   • A sense split into「(1)」「(2)」… keeps them in one definition, each
//     with its own definition text, and takes its examples from them in
//     order.
//   • 「[例]」starts an example: the definition is the text before the first
//     one, and a sense keeps its first two examples. A「△」list of other
//     forms and the「◎」mark end an example and are dropped.
//   • 簡編本 gives no part of speech. 《重編國語辭典》 gives one for many
//     single characters: the sense takes the type of the 重編本 definition of
//     the same character and reading that shares the most of its wording, or
//     the only type when all of that reading's definitions share it. Every
//     other sense has no part of speech until the model gives one. A
//     definition that names its own word class first (「量詞。」「介詞。」)
//     takes that class, before 重編本 is asked.
// =============================================================================
import { createHash } from 'node:crypto';

// The parts of speech a 繁 sense may carry: the types 重編本 uses (嘆 is
// written 歎 there), in the order the model is shown them.
export const MOE_PARTS_OF_SPEECH = Object.freeze([
    '名', '動', '形', '副', '代', '介', '連', '助', '歎', '擬', '量', '綴',
]);

const MAX_EXAMPLES = 2;
const EXAMPLE_MARK = '[例]';
// A 重編本 definition must share at least this share of a sense's character
// pairs to lend it its type.
const MIN_OVERLAP = 0.5;

// A sense's key: the headword, its 注音 and the definition, hashed. The
// translation data files find a sense by it, so a reworded definition in a
// new 教育部 release gets a new key and its old row is listed for review.
export const toMoeSenseKey = (headword, zhuyin, definition) => createHash('sha256')
    .update(`${headword}\x1f${zhuyin}\x1f${definition}`)
    .digest('hex')
    .slice(0, 12);

const squashSpaces = (text) => text.replace(/[ \t\u3000]+/g, ' ').trim();

// Cleans a definition: the「◎」mark dropped, a「§英bar」loanword note kept
// as its word.
const cleanDefinition = (text) => squashSpaces(text
    .replace(/◎/g, '')
    .replace(/§英\s*([^[\s\u3000]+)/g, '（英語 $1）'));

// An example ends at a「△」list of other forms or a「◎」mark.
const cleanExample = (text) => squashSpaces(text.split(/[△◎]/)[0]);

// One part of a sense from its text: the definition before the first
// 「[例]」, then each example after it.
const toPart = (text) => {
    const [definition, ...examples] = text.split(EXAMPLE_MARK);
    return {
        definition: cleanDefinition(definition.split(/\s△/)[0]),
        examples: examples.map(cleanExample).filter((e) => e !== '').slice(0, MAX_EXAMPLES),
    };
};

// One sense from its text, its「(1)」「(2)」parts joined.
const toSense = (text) => {
    const [intro, ...parts] = text.split(/\s*\(\d+\)\s*/);
    if (parts.length === 0) {
        return toPart(text);
    }
    const subs = parts.map(toPart);
    return {
        definition: squashSpaces([
            cleanDefinition(intro),
            ...subs.map((sub, i) => `(${i + 1}) ${sub.definition}`),
        ].join(' ')),
        examples: subs.flatMap((sub) => sub.examples).slice(0, MAX_EXAMPLES),
    };
};

// A note on the whole word, after the senses: one full-width bracket.
const isWordNote = (line) => /^（.*）$/.test(line);

// The senses of one 簡編本 釋義 cell, in order.
export const splitMoeSenses = (cell) => {
    const lines = String(cell ?? '')
        .replace(/_x000[dDaA]_/g, '')
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '');
    const texts = [];
    for (const line of lines) {
        const numbered = /^\d+\.\s*(.*)$/.exec(line);
        if (!numbered && texts.length > 0 && isWordNote(line)) {
            continue;
        }
        if (numbered || texts.length === 0) {
            texts.push(numbered ? numbered[1] : line);
        } else {
            texts[texts.length - 1] += ` ${line}`;
        }
    }
    return texts.map(toSense).filter((sense) => sense.definition !== '');
};

// The word classes a 簡編本 definition may open with, and their part of speech.
const NAMED_CLASSES = [
    ['量詞', '量'], ['介詞', '介'], ['助詞', '助'], ['連詞', '連'], ['代名詞', '代'], ['代詞', '代'],
    ['副詞', '副'], ['歎詞', '歎'], ['嘆詞', '歎'], ['狀聲詞', '擬'], ['詞綴', '綴'],
];

// The part of speech a definition names for itself, or ''.
export const findNamedPos = (definition) => NAMED_CLASSES
    .find(([name]) => definition.startsWith(name))?.[1] ?? '';

const toZhuyinKey = (zhuyin) => String(zhuyin ?? '').replace(/[\s\u3000]+/g, '');

// 重編本's typed definitions by character and reading: `字|注音` → [{ def, type }].
export const buildRevisedPosIndex = (revised) => {
    const index = new Map();
    for (const entry of revised) {
        if (typeof entry?.title !== 'string' || [...entry.title].length !== 1) {
            continue;
        }
        for (const heteronym of entry.heteronyms ?? []) {
            const definitions = (heteronym.definitions ?? [])
                .map((d) => ({ def: String(d.def ?? ''), type: String(d.type ?? '') }));
            if (definitions.some((d) => d.type !== '')) {
                index.set(`${entry.title}|${toZhuyinKey(heteronym.bopomofo)}`, definitions);
            }
        }
    }
    return index;
};

const toHanPairs = (text) => {
    const han = [...text.replace(/[^\p{Script=Han}]/gu, '')];
    const pairs = new Set();
    for (let i = 0; i + 1 < han.length; i += 1) {
        pairs.add(han[i] + han[i + 1]);
    }
    return pairs;
};

// The part of speech 重編本 lends a sense of `headword` read `zhuyin`, or ''.
export const findRevisedPos = (index, headword, zhuyin, definition) => {
    const definitions = index.get(`${headword}|${toZhuyinKey(zhuyin)}`);
    if (!definitions) {
        return '';
    }
    const types = new Set(definitions.map((d) => d.type));
    if (types.size === 1) {
        return MOE_PARTS_OF_SPEECH.includes([...types][0]) ? [...types][0] : '';
    }
    const wanted = toHanPairs(definition);
    let best = { share: 0, type: '' };
    for (const { def, type } of definitions) {
        if (!MOE_PARTS_OF_SPEECH.includes(type)) {
            continue;
        }
        const theirs = toHanPairs(def);
        const shared = [...wanted].filter((pair) => theirs.has(pair)).length;
        const share = shared / Math.max(1, wanted.size);
        if (share > best.share) {
            best = { share, type };
        }
    }
    return best.share >= MIN_OVERLAP ? best.type : '';
};

// The readings of our own dictionary where they differ from 教育部's, the same as
// the reader page's (WORD_OVERRIDES of build_taiwan_reading_map.mjs; Kai
// 2026-12-29).
const OWN_READINGS = new Map([
    ['記得', { zhuyin: 'ㄐㄧˋ ㄉㄜˊ', pinyin: 'jì dé' }],
]);

// `word` with our own reading, when it has one.
export const toOwnReading = (word) => ({ ...word, ...OWN_READINGS.get(word.headword) });

// The 簡編本 words with their senses: [{ headword, zhuyin, pinyin, senses:
// [{ key, pos, definition, examples }] }], in the 簡編本's order. Columns are
// found by name, so a renamed column fails loudly.
export const readMoeWords = (rows, posIndex) => {
    const header = rows[0];
    const col = (name) => {
        const at = header.indexOf(name);
        if (at < 0) {
            throw new Error(`簡編本 column not found: "${name}"`);
        }
        return at;
    };
    const iWord = col('字詞名');
    const iZhuyin = col('注音一式');
    const iPinyin = col('漢語拼音');
    const iGloss = col('釋義');
    const words = [];
    for (const row of rows.slice(1)) {
        const headword = row[iWord];
        if (typeof headword !== 'string' || headword === '') {
            continue;
        }
        const zhuyin = squashSpaces(String(row[iZhuyin] ?? ''));
        const senses = splitMoeSenses(row[iGloss]).map((sense) => ({
            key: toMoeSenseKey(headword, zhuyin, sense.definition),
            pos: findNamedPos(sense.definition) || findRevisedPos(posIndex, headword, zhuyin, sense.definition),
            ...sense,
        }));
        if (senses.length > 0) {
            words.push(toOwnReading({ headword, zhuyin, pinyin: squashSpaces(String(row[iPinyin] ?? '')), senses }));
        }
    }
    return words;
};
