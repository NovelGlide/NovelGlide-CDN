import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildJaCheckContext, checkJaAnswer } from '../lib/ja_checks.mjs';

const CONTEXT = buildJaCheckContext({
    charSets: { hansOnly: new Set(['说', '软']), hantOnly: new Set(['說', '軟']) },
    taiwanTerms: [],
    mainlandTerms: [],
    entries: [{ kanji: [{ text: '食物口入飲込毎朝仕手勉強' }] }],
});
const ITEM = { word: '食べる', reading: 'たべる', forms: ['食べる', 'たべる'] };
const ANSWER = {
    ja: '食物を口に入れて飲み込む。', example: '毎朝パンを食べた。',
    hant: ['吃'], hantDefinition: '把食物放進嘴裡吞下。', hans: ['吃'], hansDefinition: '把食物放进嘴里咽下。',
};
const check = (cells, item = {}) => checkJaAnswer({ ...ITEM, ...item }, { ...ANSWER, ...cells }, CONTEXT).join('\n');

test('a sound answer passes', () => {
    assert.equal(check({}), '');
    assert.equal(check({ hant: [], hans: [] }), '');
});

test('the Japanese must be Japanese sentences', () => {
    assert.match(check({ ja: '' }), /j must have 1 to 150/);
    assert.match(check({ ja: '食物を口に入れる' }), /j must be a Japanese sentence/);
    assert.match(check({ ja: '食物を说く。' }), /j: characters not used in Japanese 说/);
    assert.match(check({ example: `${'毎朝'.repeat(40)}食べる。` }), /e must have 1 to 60/);
});

test('the example must hold the word, conjugated or in the other kana', () => {
    const holds = (word, example) => check({ example }, { word, reading: word, forms: [word] }) === '';
    assert.ok(holds('勉強する', '毎朝、勉強した。'));
    assert.ok(holds('仕手', '仕手がいる。'));
    assert.ok(holds('シテ', 'してがいる。'));
    assert.ok(holds('する', '毎朝したい。'));
    assert.match(check({ example: '毎朝パンを飲み込む。' }), /e must hold 食べる/);
});

test('each Chinese text has its own script', () => {
    assert.match(check({ hant: ['说'] }), /t: characters of the other script 说/);
    assert.match(check({ hansDefinition: '軟的。' }), /sd: characters of the other script 軟/);
    assert.equal(check({ hansDefinition: '也写作“軟”。' }), '');
});

test('equivalents are at most three single words', () => {
    assert.match(check({ hant: ['吃', '食', '用', '嚐'] }), /t: more than 3/);
    assert.match(check({ hant: ['吃、食'] }), /must be one Chinese word/);
    assert.match(check({ hans: ['食べる'] }), /must be one Chinese word/);
});

test('a Chinese definition quotes its kana and has full-width marks', () => {
    assert.match(check({ hantDefinition: '同たべる。' }), /td: kana outside quotes/);
    assert.equal(check({ hantDefinition: '同「たべる」。' }), '');
    assert.match(check({ hantDefinition: '吃,吞下。' }), /td: half-width punctuation/);
    assert.match(check({ hantDefinition: '' }), /td must have 1 to 120/);
});
