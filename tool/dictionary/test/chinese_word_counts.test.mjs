import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import {
    countWords, formatWordCounts, isNumberAndMeasure, parseJiebaWords, parseTreebank, parseWordCounts,
} from '../lib/chinese_word_counts.mjs';
import { toWordCountsPath } from '../lib/chinese_word_list.mjs';
import { buildWordTokenizer, SENTENCE_EDGE, TAGS } from '../lib/chinese_word_model.mjs';

const toTreebankLine = ([word, upos, xpos], index) => `${index + 1}\t${word}\t_\t${upos}\t${xpos}`;
const TREEBANK = `# text\n${[['今', 'NOUN', 'NN'], ['天氣', 'NOUN', 'NN'], ['很', 'ADV', 'RB'], ['好', 'ADJ', 'JJ'], ['。', 'PUNCT', '.']]
    .map(toTreebankLine).join('\n')}\n\n`;
const JIEBA = '今天 600 t\n天氣 600 n\n一張 60 m\nT恤 4 n\n天氣 60 x\n';

test('a number with its measure word is known by its characters', () => {
    assert.ok(['一本', '幾個', '两只'].every(isNumberAndMeasure));
    assert.ok(!['一本書', '本書', '一'].some(isNumberAndMeasure));
});

test("jieba's words are read with their counts, a word on two lines as one, words that are not Chinese left out", () => {
    assert.deepEqual([...parseJiebaWords(JIEBA)], [
        ['今天', { count: 600, tags: { N: 600 } }],
        ['天氣', { count: 660, tags: { N: 600 } }],
        ['一張', { count: 60, tags: { M: 60 } }],
    ]);
});

test('a treebank gives the parts of speech of its words and what follows what, up to a punctuation mark', () => {
    const { wordTags, followCounts } = parseTreebank(TREEBANK);
    assert.deepEqual([...wordTags.keys()], ['今', '天氣', '很', '好']);
    assert.equal(followCounts[SENTENCE_EDGE].N, 1.5);
    assert.equal(followCounts.N.N, 1.5);
    assert.equal(followCounts.A[SENTENCE_EDGE], 1.5);
});

describe('countWords', () => {
    const words = ['今', '今天', '天', '天氣', '氣', '很', '好', '窵遠'];
    const count = (novels = []) => countWords({
        words, jiebaWords: parseJiebaWords(JIEBA), treebank: parseTreebank(TREEBANK), novels,
    });
    const sum = (counts) => Object.values(counts).reduce((total, each) => total + each, 0);

    test("the words are those asked for and jieba's numbers with a measure word", () => {
        assert.deepEqual([...count().wordCounts.keys()], [...words, '一張']);
    });

    test('a word the novels use counts more than without them', () => {
        assert.ok(sum(count(['窵遠窵遠，窵遠']).wordCounts.get('窵遠')) > sum(count().wordCounts.get('窵遠')));
    });

    test('the file gives back what was counted, without the words nobody counted', () => {
        const counts = count();
        const text = formatWordCounts(counts, ['credits']);
        const read = parseWordCounts(text);
        assert.match(text, /^# credits\n/u);
        assert.ok(!read.wordCounts.has('窵遠'));
        assert.deepEqual(Object.keys(read.wordCounts.get('一張')), ['M']);
        assert.equal(read.followCounts.N.N, counts.followCounts.N.N);
    });
});

describe('the committed counts', () => {
    const cut = (script, words, text) => buildWordTokenizer({
        words, ...parseWordCounts(readFileSync(toWordCountsPath(script), 'utf8')),
    }).tokenize(text).map((token) => token.surface_form);

    test('a sentence is cut as it is read, not at the longest word from its start', () => {
        const hant = ['一張', '張', '机', '一', '今', '今天', '天', '天氣', '氣', '很', '好', '後', '後進', '進', '進行', '行', '的'];
        assert.deepEqual(cut('zh-Hant', hant, '今天氣很好'), ['今', '天氣', '很', '好']);
        assert.deepEqual(cut('zh-Hant', hant, '一張机'), ['一張', '机']);
        assert.deepEqual(cut('zh-Hant', hant, '後進行的'), ['後', '進行', '的']);
        const hans = ['目', '目今', '今', '今天', '天', '天气', '气', '炎热', '炎', '热'];
        assert.deepEqual(cut('zh-Hans', hans, '目今天气炎热'), ['目今', '天气', '炎热']);
    });

    test('a character the list lacks is a word of its own, and rare words are kept whole', () => {
        assert.deepEqual(cut('zh-Hant', ['道路', '窵遠', '遠', '道', '路'], '道路窵遠𫗦'), ['道路', '窵遠', '𫗦']);
    });

    test('every part of speech has a cost after every other', () => {
        for (const script of ['zh-Hant', 'zh-Hans']) {
            const { followCounts } = parseWordCounts(readFileSync(toWordCountsPath(script), 'utf8'));
            const tags = [SENTENCE_EDGE, ...TAGS];
            assert.deepEqual(Object.keys(followCounts), tags);
            tags.forEach((tag) => assert.ok(tags.every((next) => followCounts[tag][next] > 0), tag));
        }
    });
});
