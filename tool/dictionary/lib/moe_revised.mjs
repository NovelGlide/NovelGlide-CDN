// =============================================================================
// tool/dictionary/lib/moe_revised.mjs
//
// The words of 教育部《重編國語辭典修訂本》 in the 繁 packs (spec 字典.md
// 「重編本的舊詞和古義」): the old words and old senses 簡編本 leaves out.
//
//   • Left out: a character that is only 「某」的異體字 (a consumer reads those
//     through the variant map), a reading that is only 「(一)之又音。」, a cell
//     with no definition, and a word a tap can't reach: more than
//     MAX_WORD_CHARS characters, or one outside the Han blocks a consumer
//     treats as Han (punctuation, and characters no common font has).
//   • A 釋義 cell groups its senses under 「[名]」「[動]」…, each group with one
//     sense or a list numbered 「1.」「2.」…. The text stays as 教育部 wrote it,
//     its quotations included; only a character given as a picture becomes
//     「□」, as in the 成語典 text.
//   • A word another 教育部 dictionary has too is kept with its whole entry,
//     unless both have one sense and say the same.
//   • Every word is a supplement (`isSupplement`): a consumer shows it under
//     the other entries of the same headword, or alone when there are none.
//   • Many characters only say 「參見「窵遠」條。」, or name several words,
//     「參見「娉婷」、「娉娉褭褭」條。」. The pack says that in its gloss
//     language, and a `forms` row leads to each word when no dictionary says
//     more of the character.
//   • 繁→英 and 繁→日 have a word once all its senses are written
//     (data/translations/revised-<lang>.tsv).
// =============================================================================
import { isAllHan } from '../reading-map/build_taiwan_reading_map.mjs';
import { replacePictures } from './moe_idioms.mjs';
import { toMoePackWords } from './moe_pack_words.mjs';
import { MOE_PARTS_OF_SPEECH, toMoeSenseKey } from './moe_senses.mjs';

// The longest word a consumer looks up, as in the reading map.
const MAX_WORD_CHARS = 8;
const KEY_MARK = '重編本';

const VARIANT_ONLY = /^(?:「.」、?)+的異體字。?$/u;
const READING_ONLY = /^[（(][一二三四五六七八九十]+[）)]之(?:又音|語音|讀音|或讀)。?$/u;
// 簡編本 writes the same as 「→玻璃」.
const REFERENCE = /^(?:參見((?:「[^」]+」、?)+)等?條。|→([^→，。]+))$/u;

const POINTER_TEXTS = Object.freeze({
    en: (words) => `See ${words.join(', ')}.`,
    ja: (words) => `${words.map((word) => `「${word}」`).join('')}を参照。`,
});

// 「[名]」, or 「[代、介]」, which takes the first. 嘆 is written 歎 elsewhere.
const POS_TAG = /^\[([^\]]{1,3})\]\s*(.*)$/u;
const toPos = (tag) => {
    const pos = tag.split('、')[0].replace('嘆', '歎');
    return MOE_PARTS_OF_SPEECH.includes(pos) ? pos : '';
};

const cleanLine = (line) => replacePictures(line).replace(/[ \t\u3000]+/g, ' ').trim();

// The senses of one 重編本 釋義 cell, in order: [{ pos, definition }].
export const splitRevisedSenses = (cell) => {
    const senses = [];
    let pos = '';
    let isGroupStart = true;
    for (const line of String(cell ?? '').replace(/_x000[dDaA]_/g, '').split('\n').map(cleanLine)) {
        const tag = POS_TAG.exec(line);
        const text = tag ? tag[2] : line;
        if (tag) {
            pos = toPos(tag[1]);
            isGroupStart = true;
        }
        if (text === '') {
            continue;
        }
        const numbered = /^\d+\.\s*(.*)$/u.exec(text);
        if (numbered || isGroupStart) {
            senses.push({ pos, definition: numbered ? numbered[1] : text });
        } else {
            senses.at(-1).definition += ` ${text}`;
        }
        isGroupStart = false;
    }
    return senses.filter((sense) => sense.definition !== '');
};

const findColumns = (header, names) => names.map((name) => {
    const at = header.indexOf(name);
    if (at < 0) {
        throw new Error(`重編本 column not found: "${name}"`);
    }
    return at;
});

// The words of `rows` (readRevisedRows, header included) that belong in a
// pack, in 重編本's order, shaped as readMoeWords's. Columns are found by
// name, so a renamed column fails loudly.
export const readRevisedWords = (rows) => {
    const [iWord, iZhuyin, iPinyin, iGloss] = findColumns(rows[0], ['字詞名', '注音一式', '漢語拼音', '釋義']);
    const words = [];
    for (const row of rows.slice(1)) {
        const headword = String(row[iWord] ?? '');
        if (!isAllHan(headword) || [...headword].length > MAX_WORD_CHARS) {
            continue;
        }
        const zhuyin = cleanLine(String(row[iZhuyin] ?? ''));
        const senses = splitRevisedSenses(row[iGloss])
            .filter(({ definition }) => !VARIANT_ONLY.test(definition) && !READING_ONLY.test(definition))
            .map(({ pos, definition }) => ({
                key: toMoeSenseKey(headword, zhuyin, `${KEY_MARK}\x1f${definition}`),
                pos,
                definition,
                examples: [],
            }));
        if (senses.length > 0) {
            words.push({ headword, zhuyin, pinyin: cleanLine(String(row[iPinyin] ?? '')), senses });
        }
    }
    return words;
};

const indexByHeadword = (words) => Map.groupBy(words, (word) => word.headword);

// The words a sense only points to; none when it says anything else.
const listReferences = (sense) => {
    const [, quoted = '', arrowed] = REFERENCE.exec(sense.definition) ?? [];
    return arrowed ? [arrowed] : [...quoted.matchAll(/「([^」]+)」/gu)].map((match) => match[1]);
};

// What a sense says before its first example or quotation, Chinese characters
// only, or the words it refers to.
const toComparedText = (sense) => listReferences(sense).join('')
    || sense.definition.split(/如：|《/u)[0].replace(/[^\p{Script=Han}]/gu, '');

// Whether `word` says no more than one of `baseWords`, the entries of the same
// headword: one sense each, in the same words or referring to the same word.
const isRepeated = (word, baseWords) => word.senses.length === 1 && baseWords.some((base) => (
    base.senses.length === 1 && toComparedText(base.senses[0]) === toComparedText(word.senses[0])));

// `words` in English or Japanese: the words whose every sense
// has its row, each reference to words the pack has as 「See 窵遠.」. A
// reference to any word it lacks is dropped, and so is one under a headword
// that has its own entry in `baseByHeadword`.
const listTranslatedWords = ({ words, baseByHeadword, glossLang, rows, posRows }) => {
    const isWritten = (word) => word.senses.every((sense) => listReferences(sense).length > 0 || rows.has(sense.key));
    const written = [...indexByHeadword(words).values()].filter((entries) => entries.every(isWritten)).flat();
    const headwords = new Set([
        ...baseByHeadword.keys(),
        ...written.filter((word) => word.senses.some((sense) => rows.has(sense.key))).map((word) => word.headword),
    ]);
    const isShown = (word, sense) => rows.has(sense.key)
        || (listReferences(sense).every((lemma) => headwords.has(lemma)) && !baseByHeadword.has(word.headword));
    const pointers = new Map(written.flatMap((word) => word.senses)
        .filter((sense) => !rows.has(sense.key))
        .map((sense) => [sense.key, { definition: POINTER_TEXTS[glossLang](listReferences(sense)), equivalents: [] }]));
    const shown = written
        .map((word) => ({ ...word, senses: word.senses.filter((sense) => isShown(word, sense)) }))
        .filter((word) => word.senses.length > 0);
    return toMoePackWords({ words: shown, glossLang, posRows, rows: new Map([...rows, ...pointers]) });
};

// The pack words of `words` (readRevisedWords) for `glossLang`. `baseWords`
// are the 簡編本 and 成語典 words (mergeIdiomWords), `rows` those of
// revised-<glossLang>.tsv and `posRows` those of revised-en.tsv, which give
// the part of speech.
export const listRevisedPackWords = ({ words, baseWords, glossLang, rows = new Map(), posRows = new Map() }) => {
    const baseByHeadword = indexByHeadword(baseWords);
    const kept = words.filter((word) => !isRepeated(word, baseByHeadword.get(word.headword) ?? []));
    const packWords = glossLang === 'zh-Hant'
        ? toMoePackWords({ words: kept, glossLang, posRows, rows })
        : listTranslatedWords({ words: kept, baseByHeadword, glossLang, rows, posRows });
    return packWords.map((word) => ({ ...word, isSupplement: true }));
};

// The `forms` rows of a pack: 窵 → 窵遠 for each headword of `words`
// (readRevisedWords) that every 教育部 entry only refers elsewhere, those of
// `moeWords` (mergeIdiomWords) too, when `packWords`, all the words of the
// pack, have it and what it refers to.
export const listReferenceForms = ({ words, moeWords, packWords }) => {
    const moeByHeadword = indexByHeadword(moeWords);
    const packHeadwords = new Set(packWords.map((word) => word.headword));
    return [...indexByHeadword(words)].flatMap(([headword, entries]) => {
        const referencesBySense = [...entries, ...moeByHeadword.get(headword) ?? []]
            .flatMap((word) => word.senses.map(listReferences));
        const references = referencesBySense.flat();
        const isReferenceOnly = referencesBySense.every((lemmas) => lemmas.length > 0)
            && references.every((lemma) => lemma !== headword && packHeadwords.has(lemma));
        return packHeadwords.has(headword) && isReferenceOnly
            ? [...new Set(references)].map((lemma) => ({ form: headword, lemma }))
            : [];
    });
};
