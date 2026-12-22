// =============================================================================
// tool/dictionary/lib/translation_batch.mjs
//
// The requests and answers of the model that writes English equivalents
// (spec 字典.md 「模型怎麼寫」), and that translates the 教育部 senses of the
// 繁 packs into English and Japanese (「綜合字典」, the zh-Hant-* pairs: each
// answer also gives the definition translated, the part of speech where
// 教育部 gives none, and a 成語典 idiom's allusion translated). Pure: no
// network and no file. The runner (translate/run_translation.mjs) sends what
// these build through the Message Batches API and hands the answers back
// here.
//
// Three kinds of request, each over a chunk of items:
//   • write: the equivalents of each sense, in the pair's language;
//   • review: whether each written equivalent is right for its sense;
//   • judge (blind test only): whether a model's equivalent is acceptable,
//     given the reference Wiktionary gives.
// Every answer is JSON in a fixed schema (structured outputs), keyed by the
// item's id, so an answer that names an id the chunk doesn't hold, or leaves
// one out, is noticed rather than trusted.
// =============================================================================

import { MAX_EQUIVALENTS, TRANSLATION_SEPARATOR } from './english_translations.mjs';
import { toMaxEquivalentChars } from './english_translation_checks.mjs';
import { MOE_PARTS_OF_SPEECH } from './moe_senses.mjs';
import { isMoePair, MAX_DEFINITION_CHARS, MOE_POS_PAIR } from './moe_translations.mjs';

// Items per request: small enough that one bad answer costs little, large
// enough that the shared instructions are a small part of each request.
export const ITEMS_PER_REQUEST = 25;
// The Chinese a request may carry, definitions and allusions together: a
// chunk of idioms, whose allusions run to hundreds of characters, closes
// early so the answer fits in MAX_TOKENS.
export const MAX_CHUNK_CHARS = 3000;
export const MAX_TOKENS = 16000;
export const EFFORT = 'medium';
export const JUDGE_MODEL = 'claude-opus-5-5';
export const WRITE_MODELS = ['claude-sonnet-5-5', 'claude-opus-5-5'];

const JAPANESE_RULES = [
    'Write natural modern Japanese, with kanji and kana as a Japanese dictionary writes the word.',
    'Give the dictionary form of verbs and adjectives (e.g. 諦める, 美しい).',
];

const LANGUAGE_RULES = {
    'en-ja': JAPANESE_RULES,
    'zh-Hant-ja': [
        ...JAPANESE_RULES,
        'Write the translated definition in the plain style of a Japanese dictionary (である調, never です/ます), e.g. 文字や絵が書かれた冊子。',
    ],
    'zh-Hant-en': [
        'Write natural, plain English as a learner\'s dictionary does.',
        'Give a verb with "to" (to walk), as Chinese–English dictionaries do.',
        'Write no Chinese characters in the equivalents.',
    ],
    'en-zh-Hant': [
        'Write Traditional Chinese exactly as it is used in Taiwan (Taiwan Mandarin, as in the Ministry of Education dictionaries).',
        'Never use Mainland China terms (write 軟體, 記憶體, 計程車, 品質, 資訊; never their Mainland counterparts).',
        'Write the Taiwan word directly; never write Simplified Chinese and convert it.',
        'Give each equivalent as a dictionary headword: no 的 or 地 after an adjective or adverb (write 可怕, not 可怕的).',
    ],
    'en-zh-Hans': [
        'Write Simplified Chinese as it is used in Mainland China (Putonghua).',
        'Give each equivalent as a dictionary headword: no 的 or 地 after an adjective or adverb (write 可怕, not 可怕的).',
    ],
};

const toCommonRules = (pair) => [
    `Give 1 to ${MAX_EQUIVALENTS} equivalents for each item, the most common first.`,
    `Each equivalent is a word or a short phrase of at most ${toMaxEquivalentChars(pair)} characters: no explanations, no parentheses, no notes, no romanization.`,
    'Match the specific sense given by the definition and the part of speech, not the headword\'s most common meaning.',
    'If the language has no word for the sense, give the shortest natural phrase that a bilingual dictionary would print.',
    'The hints, when given, are words other dictionaries list for the headword; they may be wrong or belong to another sense.',
];

const LANGUAGE_NAMES = {
    'en-ja': 'Japanese',
    'en-zh-Hant': 'Traditional Chinese (Taiwan)',
    'en-zh-Hans': 'Simplified Chinese (Mainland China)',
    'zh-Hant-en': 'English',
    'zh-Hant-ja': 'Japanese',
};

// What the model does with a part of speech the item gives. The one a
// zh-Hant-en item gives was matched from 重編本 and is sometimes another
// sense's, so the model corrects it; every other pair takes the one its
// zh-Hant-en row settled, so all languages show the same.
const toGivenPosRule = (pair) => (pair === MOE_POS_PAIR
    ? 'When the item gives one, keep it unless it plainly does not fit this sense: it was matched from another dictionary and is sometimes wrong.'
    : 'When the item gives one, return it unchanged.');

// How a definition that only points to another word reads in each pair.
const CROSS_REFERENCES = Object.freeze({
    'zh-Hant-en': 'See 行行.',
    'zh-Hant-ja': '「行行」を参照。',
});

// What the model does with one 教育部 sense, besides the common rules.
const toMoeRules = (pair) => [
    'Each item is one sense of a word in 教育部《國語辭典簡編本》, the Taiwan Ministry of Education dictionary: the headword, its 注音 and 拼音, the Chinese definition and its examples.',
    'Give the equivalents of the headword in this sense, and the definition translated faithfully and completely: every part of it, however long.',
    `The translated definition has at most ${MAX_DEFINITION_CHARS} characters; keep any (1) (2) parts it has.`,
    `A definition that only points to another word ("→行行") is translated as "${CROSS_REFERENCES[pair]}" with the equivalents of the headword in that sense.`,
    `Give the part of speech as one of ${MOE_PARTS_OF_SPEECH.join(' ')} (名 noun, 動 verb, 形 adjective, 副 adverb, 代 pronoun, 介 preposition, 連 conjunction, 助 particle, 歎 interjection, 擬 onomatopoeia, 量 measure word, 綴 affix). ${toGivenPosRule(pair)}`,
    'Do not translate the examples; they show how the word is used.',
    'An item that gives an allusion (典故) is an idiom from 教育部《成語典》, the Ministry of Education idiom dictionary; the allusion tells the story or text the idiom comes from. Translate it into allusion faithfully and completely, every part of it, however long, as one paragraph. Give an empty allusion for an item that has none.',
];

const WRITE_SCHEMA = {
    type: 'object',
    properties: {
        items: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                    equivalents: { type: 'array', items: { type: 'string' } },
                },
                required: ['id', 'equivalents'],
                additionalProperties: false,
            },
        },
    },
    required: ['items'],
    additionalProperties: false,
};

const MOE_WRITE_SCHEMA = {
    type: 'object',
    properties: {
        items: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                    pos: { type: 'string', enum: [...MOE_PARTS_OF_SPEECH] },
                    equivalents: { type: 'array', items: { type: 'string' } },
                    definition: { type: 'string' },
                    allusion: { type: 'string' },
                },
                required: ['id', 'pos', 'equivalents', 'definition', 'allusion'],
                additionalProperties: false,
            },
        },
    },
    required: ['items'],
    additionalProperties: false,
};

const REVIEW_SCHEMA = {
    type: 'object',
    properties: {
        items: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                    ok: { type: 'boolean' },
                    problem: { type: 'string' },
                },
                required: ['id', 'ok', 'problem'],
                additionalProperties: false,
            },
        },
    },
    required: ['items'],
    additionalProperties: false,
};

const JUDGE_SCHEMA = {
    type: 'object',
    properties: {
        items: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                    acceptable: { type: 'boolean' },
                },
                required: ['id', 'acceptable'],
                additionalProperties: false,
            },
        },
    },
    required: ['items'],
    additionalProperties: false,
};

// The Chinese an item carries.
const countChars = (item) => [...String(item.definition ?? '')].length + [...String(item.allusion ?? '')].length;

// The items in chunks of at most `size`, in order. A chunk also closes
// before it would carry more than `maxChars` (one item alone may).
export const chunkItems = (items, size = ITEMS_PER_REQUEST, maxChars = MAX_CHUNK_CHARS) => {
    const chunks = [];
    let chunk = [];
    let chars = 0;
    for (const item of items) {
        const itemChars = countChars(item);
        if (chunk.length === size || (chunk.length > 0 && chars + itemChars > maxChars)) {
            chunks.push(chunk);
            chunk = [];
            chars = 0;
        }
        chunk.push(item);
        chars += itemChars;
    }
    if (chunk.length > 0) {
        chunks.push(chunk);
    }
    return chunks;
};

// What the model is told of one item. Only the fields that matter to the
// sense, so the same item always reads the same.
const describeItem = (item, extra = {}) => ({
    id: item.id,
    headword: item.headword,
    ...(item.reading ? { reading: item.reading } : {}),
    pos: item.pos,
    definition: item.definition,
    ...(item.examples?.length ? { examples: item.examples } : {}),
    ...(item.hints?.length ? { hints: item.hints } : {}),
    ...(item.allusion ? { allusion: item.allusion } : {}),
    ...extra,
});

const buildParams = (model, system, user, schema) => ({
    model,
    max_tokens: MAX_TOKENS,
    output_config: { effort: EFFORT, format: { type: 'json_schema', schema } },
    system,
    messages: [{ role: 'user', content: user }],
});

const writeSystem = (pair) => (isMoePair(pair)
    ? [
        `You translate the senses of a Traditional Chinese dictionary into ${LANGUAGE_NAMES[pair]} for a bilingual dictionary in an ebook reader.`,
        ...toMoeRules(pair),
        ...LANGUAGE_RULES[pair],
        ...toCommonRules(pair),
        'Answer every item, by its id.',
    ]
    : [
        `You write the ${LANGUAGE_NAMES[pair]} equivalents of English senses for a bilingual learner's dictionary in an ebook reader.`,
        ...LANGUAGE_RULES[pair],
        ...toCommonRules(pair),
        'Answer every item, by its id.',
    ]).join('\n');

// What an item rejected earlier carries back to the writer.
const toRejected = (pair, rejected) => (isMoePair(pair)
    ? {
        pos: rejected.pos,
        equivalents: rejected.equivalents,
        definition: rejected.definition,
        ...(rejected.allusion ? { allusion: rejected.allusion } : {}),
        problem: rejected.problem,
    }
    : { equivalents: rejected.equivalents, problem: rejected.problem });

// The write request for `chunk` of `pair`. An item with `rejected` (a
// rejected earlier answer and why) is written again with that in view.
export const buildWriteParams = (pair, model, chunk) => buildParams(
    model,
    writeSystem(pair),
    `${isMoePair(pair) ? 'Translate these senses into' : 'Write the equivalents of these senses in'} ${LANGUAGE_NAMES[pair]}:\n${JSON.stringify(chunk.map((item) => describeItem(item, item.rejected
        ? { rejected: toRejected(pair, item.rejected) }
        : {})), null, 1)}`,
    isMoePair(pair) ? MOE_WRITE_SCHEMA : WRITE_SCHEMA,
);

// What the review is shown of a written item.
const toReviewed = (pair, item) => (isMoePair(pair)
    ? {
        written: {
            pos: item.writtenPos,
            equivalents: item.equivalents,
            definition: item.translatedDefinition,
            ...(item.translatedAllusion ? { allusion: item.translatedAllusion } : {}),
        },
    }
    : { equivalents: item.equivalents });

const reviewIntro = (pair) => (isMoePair(pair)
    ? [
        `You review the ${LANGUAGE_NAMES[pair]} translations of the senses of a Traditional Chinese dictionary (教育部《國語辭典簡編本》), written for a bilingual dictionary.`,
        'An item is ok only if the part of speech fits the sense, every equivalent is a correct, natural word for this specific sense, the translated definition says what the Chinese definition says, completely and in natural language, and, for an idiom of 教育部《成語典》 that gives an allusion (典故), the translated allusion says all the allusion says, following these rules:',
    ]
    : [
        `You review the ${LANGUAGE_NAMES[pair]} equivalents of English senses written for a bilingual learner's dictionary.`,
        'An item is ok only if every equivalent is a correct, natural word for this specific sense and part of speech, and follows these rules:',
    ]);

// The review request for `chunk` of `pair`: each item carries the
// equivalents written for it, and nothing of why.
export const buildReviewParams = (pair, model, chunk) => buildParams(
    model,
    [
        ...reviewIntro(pair),
        ...LANGUAGE_RULES[pair],
        ...toCommonRules(pair).slice(1, 3),
        'When an item is not ok, say in one short English sentence what is wrong; when it is ok, leave problem empty.',
        'Answer every item, by its id.',
    ].join('\n'),
    `Review these ${isMoePair(pair) ? 'translations' : 'equivalents'}:\n${JSON.stringify(chunk.map((item) => describeItem(item, toReviewed(pair, item))), null, 1)}`,
    REVIEW_SCHEMA,
);

// The blind test's judge request: is each candidate an acceptable
// equivalent of the sense, given the reference equivalents?
export const buildJudgeParams = (pair, chunk) => buildParams(
    JUDGE_MODEL,
    [
        `You judge ${LANGUAGE_NAMES[pair]} equivalents of English senses for a bilingual learner's dictionary.`,
        'An item is acceptable when at least one candidate is a correct, natural equivalent of this specific sense, even if it differs from the reference.',
        ...LANGUAGE_RULES[pair],
        'Answer every item, by its id.',
    ].join('\n'),
    `Judge these candidates against the reference equivalents:\n${JSON.stringify(chunk.map((item) => describeItem(item, {
        reference: item.reference,
        candidates: item.equivalents,
    })), null, 1)}`,
    JUDGE_SCHEMA,
);

// The custom id of request `index` of `stage`: the runner finds the chunk
// of an answer by it, as answers come back in any order.
export const toCustomId = (stage, index) => `${stage}-${index}`;
export const fromCustomId = (customId) => Number(customId.slice(customId.lastIndexOf('-') + 1));

// An equivalent as stored: one space between words, no separator inside.
const cleanEquivalent = (word) => String(word).replace(/\s+/g, ' ').trim();

// The answer text of one request, read against its chunk: a Map from item
// id to the answer entry. Ids the chunk does not hold are dropped; an item
// the answer leaves out is simply missing from the map. Throws on text that
// is not the schema's JSON, which the caller counts as no answer.
export const readAnswer = (text, chunk) => {
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed?.items)) {
        throw new Error('answer has no items');
    }
    const ids = new Set(chunk.map((item) => item.id));
    const answers = new Map();
    for (const entry of parsed.items) {
        if (ids.has(entry?.id) && !answers.has(entry.id)) {
            answers.set(entry.id, entry);
        }
    }
    return answers;
};

// The equivalents of a write answer entry: cleaned, empty ones and repeats
// dropped, at most MAX_EQUIVALENTS, none holding the file's separator.
export const readEquivalents = (entry) => {
    const words = [];
    for (const raw of entry?.equivalents ?? []) {
        const word = cleanEquivalent(raw);
        if (word !== '' && !word.includes(TRANSLATION_SEPARATOR) && !words.includes(word)) {
            words.push(word);
        }
    }
    return words.slice(0, MAX_EQUIVALENTS);
};

// The translated definition of a write answer entry, one line.
export const readDefinition = (entry) => String(entry?.definition ?? '').replace(/\s+/g, ' ').trim();

// The translated allusion of a write answer entry, one line.
export const readAllusion = (entry) => String(entry?.allusion ?? '').replace(/\s+/g, ' ').trim();

// The part of speech of a write answer entry for `item` in `pair`. On
// zh-Hant-en the answer's wins when it is a known one (toGivenPosRule); on
// any other pair the item's own wins when it has one. Else the answer's when
// it is a known one, else ''.
export const readPos = (pair, item, entry) => {
    const answered = MOE_PARTS_OF_SPEECH.includes(entry?.pos) ? entry.pos : '';
    if (item.pos && !(pair === MOE_POS_PAIR && answered)) {
        return item.pos;
    }
    return answered;
};

// Whether a candidate matches the reference outright: an equivalent the
// reference also lists, compared without spaces.
const squash = (word) => word.replace(/\s+/g, '');
export const isReferenceMatch = (equivalents, reference) => {
    const wanted = new Set(reference.map(squash));
    return equivalents.some((word) => wanted.has(squash(word)));
};

// Picks the blind-test items: senses whose equivalents the pack already
// takes from Wiktionary, `count` of them, spread by key so the pick does
// not depend on the order the dump lists words in.
export const pickBlindTestItems = (candidates, count) => [...candidates]
    .sort((a, b) => a.key.localeCompare(b.key))
    .slice(0, count);

// A data-file line for one written item.
export const toTranslationLine = (item, equivalents, model) => [
    item.headword,
    item.pos,
    item.key,
    equivalents.join(TRANSLATION_SEPARATOR),
    `model:${model}`,
    'draft',
].join('\t');
