// =============================================================================
// tool/dictionary/lib/chinese_word_model.mjs
//
// Turns a list of Chinese words and how often each one is used into the
// dictionary files kuromoji cuts text with. The engine is the one the reader
// page uses for Japanese, unchanged: it takes, of all the ways to cut a
// sentence into words of its dictionary, the one with the lowest total cost.
//
// The cost of a word as a part of speech is -log(its share of all words of that
// part of speech), so a common word is cheap; the cost of two neighbours is
// -log(how often the second part of speech follows the first). WORD_PENALTY is
// added to every word, which favours fewer, longer words: without it the words
// of a headword are cut apart more often than a reader expects.
//
// No part of speech is written in the published files: only the words and the
// costs are.
// =============================================================================
import DictionaryBuilder from '@sglkc/kuromoji/src/dict/builder/DictionaryBuilder.js';
import Tokenizer from '@sglkc/kuromoji/src/Tokenizer.js';

// Noun, name, verb, adjective, adverb, number, measure word, pronoun,
// preposition, conjunction, particle, position, modal particle, idiom, other.
export const TAGS = Object.freeze(['N', 'NR', 'V', 'A', 'D', 'M', 'Q', 'R', 'P', 'C', 'U', 'F', 'Y', 'I', 'X']);
// Kuromoji's id 0 is both the start and the end of a sentence.
export const SENTENCE_EDGE = '^';
const EDGE_AND_TAGS = [SENTENCE_EDGE, ...TAGS];

const HAN_WORD = /^[\u3400-\u9fff]+$/u;
const IDIOM_LENGTH = 4;
// What a word nobody counted gets: rarer than any counted one.
export const UNCOUNTED = 0.05;
const COST_UNIT = 100;
const WORD_PENALTY = 8;
const UNKNOWN_COST = 1800;
const CHARACTER_CLASSES = Object.freeze([
    'DEFAULT 0 1 0', 'SPACE 0 1 0', 'KANJI 0 0 1', '0x0020 SPACE', '0x3400..0x9FFF KANJI',
]);

// Whether kuromoji can hold `word`: it takes no character outside the BMP.
export const isListableWord = (word) => HAN_WORD.test(word);

const sumValues = (counts) => Object.values(counts).reduce((sum, count) => sum + count, 0);

export const toDefaultTagCounts = (word, total = UNCOUNTED) => (
    word.length >= IDIOM_LENGTH ? { I: total } : { N: total * 0.6, V: total * 0.4 }
);

const toTagTotals = (wordCounts) => {
    const totals = {};
    for (const counts of wordCounts.values()) {
        for (const [tag, count] of Object.entries(counts)) {
            totals[tag] = (totals[tag] ?? 0) + count;
        }
    }
    return totals;
};

const toCost = (share) => Math.round(-Math.log(share) * COST_UNIT);

// The matrix.def lines: the cost of each part of speech after another.
const listConnectionLines = (followCounts) => {
    const lines = [`${EDGE_AND_TAGS.length} ${EDGE_AND_TAGS.length}`];
    EDGE_AND_TAGS.forEach((tag, id) => {
        const total = sumValues(followCounts[tag]);
        EDGE_AND_TAGS.forEach((next, nextId) => {
            lines.push(`${id} ${nextId} ${toCost(followCounts[tag][next] / total)}`);
        });
    });
    return lines;
};

// The kuromoji dictionary of `words`. `wordCounts` is Map(word → { tag: count })
// and may lack words; `followCounts` is { tag: { next tag: count } }. With
// `keepsTags`, a token says its part of speech in `pos`.
export const buildWordDictionary = ({
    words, wordCounts, followCounts, wordPenalty = WORD_PENALTY, keepsTags = false,
}) => {
    // Sorted, so the same words give the same files.
    const counted = new Map([...words].filter(isListableWord).sort()
        .map((word) => [word, wordCounts.get(word) ?? toDefaultTagCounts(word)]));
    const totals = toTagTotals(counted);
    const builder = new DictionaryBuilder();
    for (const [word, counts] of counted) {
        for (const [tag, count] of Object.entries(counts)) {
            const id = TAGS.indexOf(tag) + 1;
            const cost = toCost(count / totals[tag]) + wordPenalty * COST_UNIT;
            builder.addTokenInfoDictionary([word, id, id, cost, keepsTags ? tag : ''].join(','));
        }
    }
    listConnectionLines(followCounts).forEach((line) => builder.putCostMatrixLine(line));
    CHARACTER_CLASSES.forEach((line) => builder.putCharDefLine(line));
    ['DEFAULT', 'SPACE', 'KANJI'].forEach((name) => builder.putUnkDefLine(
        [name, 1, 1, UNKNOWN_COST + wordPenalty * COST_UNIT, keepsTags ? TAGS[0] : ''].join(','),
    ));
    return builder.build();
};

export const buildWordTokenizer = (options) => new Tokenizer(buildWordDictionary(options));

// The files kuromoji loads, not compressed: Map(name without .dat.gz → bytes).
export const listDictionaryFiles = ({ trie, token_info_dictionary: known, connection_costs: costs, unknown_dictionary: unknown }) => {
    const characters = unknown.character_definition;
    const toBytes = (array) => Buffer.from(array.buffer, array.byteOffset, array.byteLength);
    return new Map(Object.entries({
        base: trie.bc.getBaseBuffer(),
        check: trie.bc.getCheckBuffer(),
        tid: known.dictionary.buffer,
        tid_pos: known.pos_buffer.buffer,
        tid_map: known.targetMapToBuffer(),
        cc: costs.buffer,
        unk: unknown.dictionary.buffer,
        unk_pos: unknown.pos_buffer.buffer,
        unk_map: unknown.targetMapToBuffer(),
        unk_char: characters.character_category_map,
        unk_compat: characters.compatible_category_map,
        unk_invoke: characters.invoke_definition_map.toBuffer(),
    }).map(([name, array]) => [name, toBytes(array)]));
};
