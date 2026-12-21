// =============================================================================
// tool/dictionary/lib/translation_batch.mjs
//
// The requests and answers of the model that writes English equivalents
// (spec 字典.md 「模型怎麼寫」). Pure: no network and no file. The runner
// (translate/run_translation.mjs) sends what these build through the
// Message Batches API and hands the answers back here.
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
import { MAX_EQUIVALENT_CHARS } from './english_translation_checks.mjs';

// Items per request: small enough that one bad answer costs little, large
// enough that the shared instructions are a small part of each request.
export const ITEMS_PER_REQUEST = 25;
export const MAX_TOKENS = 16000;
export const EFFORT = 'medium';
export const JUDGE_MODEL = 'claude-opus-5-5';
export const WRITE_MODELS = ['claude-sonnet-5-5', 'claude-opus-5-5'];

const LANGUAGE_RULES = {
    'en-ja': [
        'Write natural modern Japanese, with kanji and kana as a Japanese dictionary writes the word.',
        'Give the dictionary form of verbs and adjectives (e.g. 諦める, 美しい).',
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

const COMMON_RULES = [
    `Give 1 to ${MAX_EQUIVALENTS} equivalents for each item, the most common first.`,
    `Each equivalent is a word or a short phrase of at most ${MAX_EQUIVALENT_CHARS} characters: no explanations, no parentheses, no notes, no romanization.`,
    'Match the specific sense given by the definition and the part of speech, not the headword\'s most common meaning.',
    'If the language has no word for the sense, give the shortest natural phrase that a bilingual dictionary would print.',
    'The hints, when given, are words other dictionaries list for the headword; they may be wrong or belong to another sense.',
];

const LANGUAGE_NAMES = { 'en-ja': 'Japanese', 'en-zh-Hant': 'Traditional Chinese (Taiwan)', 'en-zh-Hans': 'Simplified Chinese (Mainland China)' };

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

// The items in chunks of `size`, in order.
export const chunkItems = (items, size = ITEMS_PER_REQUEST) => {
    const chunks = [];
    for (let i = 0; i < items.length; i += size) {
        chunks.push(items.slice(i, i + size));
    }
    return chunks;
};

// What the model is told of one item. Only the fields that matter to the
// sense, so the same item always reads the same.
const describeItem = (item, extra = {}) => ({
    id: item.id,
    headword: item.headword,
    pos: item.pos,
    definition: item.definition,
    ...(item.examples?.length ? { examples: item.examples } : {}),
    ...(item.hints?.length ? { hints: item.hints } : {}),
    ...extra,
});

const buildParams = (model, system, user, schema) => ({
    model,
    max_tokens: MAX_TOKENS,
    output_config: { effort: EFFORT, format: { type: 'json_schema', schema } },
    system,
    messages: [{ role: 'user', content: user }],
});

const writeSystem = (pair) => [
    `You write the ${LANGUAGE_NAMES[pair]} equivalents of English senses for a bilingual learner's dictionary in an ebook reader.`,
    ...LANGUAGE_RULES[pair],
    ...COMMON_RULES,
    'Answer every item, by its id.',
].join('\n');

// The write request for `chunk` of `pair`. An item with `rejected` (a
// rejected earlier answer and why) is written again with that in view.
export const buildWriteParams = (pair, model, chunk) => buildParams(
    model,
    writeSystem(pair),
    `Write the ${LANGUAGE_NAMES[pair]} equivalents of these senses:\n${JSON.stringify(chunk.map((item) => describeItem(item, item.rejected
        ? { rejected: { equivalents: item.rejected.equivalents, problem: item.rejected.problem } }
        : {})), null, 1)}`,
    WRITE_SCHEMA,
);

// The review request for `chunk` of `pair`: each item carries the
// equivalents written for it, and nothing of why.
export const buildReviewParams = (pair, model, chunk) => buildParams(
    model,
    [
        `You review the ${LANGUAGE_NAMES[pair]} equivalents of English senses written for a bilingual learner's dictionary.`,
        'An item is ok only if every equivalent is a correct, natural word for this specific sense and part of speech, and follows these rules:',
        ...LANGUAGE_RULES[pair],
        ...COMMON_RULES.slice(1, 3),
        'When an item is not ok, say in one short English sentence what is wrong; when it is ok, leave problem empty.',
        'Answer every item, by its id.',
    ].join('\n'),
    `Review these equivalents:\n${JSON.stringify(chunk.map((item) => describeItem(item, { equivalents: item.equivalents })), null, 1)}`,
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
