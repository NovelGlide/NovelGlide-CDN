import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    buildRevisedPosIndex, findNamedPos, findRevisedPos, readMoeWords, splitMoeSenses, toMoeSenseKey,
} from '../lib/moe_senses.mjs';

test('a sense key is 12 hex digits and changes with the definition', () => {
    const key = toMoeSenseKey('書', 'ㄕㄨ', '裝訂成冊的著作。');
    assert.match(key, /^[0-9a-f]{12}$/);
    assert.equal(toMoeSenseKey('書', 'ㄕㄨ', '裝訂成冊的著作。'), key);
    assert.notEqual(toMoeSenseKey('書', 'ㄕㄨ', '書信。'), key);
});

test('a cell splits on its numbered senses; a line with no number stays with its sense', () => {
    const senses = splitMoeSenses('1.裝訂成冊的著作。\n補充說明。\n2.書信。[例]家書_x000D_');
    assert.deepEqual(senses, [
        { definition: '裝訂成冊的著作。 補充說明。', examples: [] },
        { definition: '書信。', examples: ['家書'] },
    ]);
});

test('a cell with no number is one sense, and keeps its first two examples', () => {
    assert.deepEqual(splitMoeSenses('寫字。[例]書寫[例]書法[例]振筆直書'), [
        { definition: '寫字。', examples: ['書寫', '書法'] },
    ]);
});

test('a note on the whole word after the senses is dropped', () => {
    assert.deepEqual(splitMoeSenses('1.數目。\n（原「八」字口語讀音。）').map((s) => s.definition), ['數目。']);
});

test('(1)(2) parts stay in one definition and lend their examples in order', () => {
    const [sense] = splitMoeSenses('1.動詞。(1)寫。[例]書寫 (2)記載。[例]書之於冊[例]大書特書');
    assert.equal(sense.definition, '動詞。 (1) 寫。 (2) 記載。');
    assert.deepEqual(sense.examples, ['書寫', '書之於冊']);
});

test('△ lists and ◎ marks are cut, and a §英 loanword is kept as its word', () => {
    const [sense] = splitMoeSenses('酒館。§英bar[例]去酒吧喝酒△酒店◎');
    assert.equal(sense.definition, '酒館。（英語 bar）');
    assert.deepEqual(sense.examples, ['去酒吧喝酒']);
});

test('an empty cell has no sense', () => {
    assert.deepEqual(splitMoeSenses(undefined), []);
    assert.deepEqual(splitMoeSenses(' \n '), []);
});

test('a definition that names its word class takes it', () => {
    assert.equal(findNamedPos('量詞。計算書本的單位。'), '量');
    assert.equal(findNamedPos('代名詞。你。'), '代');
    assert.equal(findNamedPos('寫字。'), '');
});

const REVISED = [
    { title: '書', heteronyms: [{ bopomofo: 'ㄕㄨ', definitions: [
        { type: '名', def: '裝訂成冊的著作。' },
        { type: '動', def: '寫、記載。' },
    ] }] },
    { title: '貓', heteronyms: [{ bopomofo: 'ㄇㄠ', definitions: [{ type: '名', def: '動物名。' }, { type: '名', def: '姓。' }] }] },
    { title: '書本', heteronyms: [{ bopomofo: 'ㄕㄨ ㄅㄣˇ', definitions: [{ type: '名', def: '書籍。' }] }] },
    { title: '無', heteronyms: [{ bopomofo: 'ㄨˊ', definitions: [{ def: '沒有。' }] }] },
];

test('重編本 types single characters by reading, words and untyped readings are left out', () => {
    const index = buildRevisedPosIndex(REVISED);
    assert.deepEqual([...index.keys()], ['書|ㄕㄨ', '貓|ㄇㄠ']);
});

test('重編本 lends the only type, or the one whose wording overlaps most', () => {
    const index = buildRevisedPosIndex(REVISED);
    assert.equal(findRevisedPos(index, '貓', 'ㄇㄠ', '哺乳動物。'), '名');
    assert.equal(findRevisedPos(index, '書', 'ㄕㄨ', '裝訂成冊的著作。'), '名');
    assert.equal(findRevisedPos(index, '書', 'ㄕㄨ', '書信。'), '');
    assert.equal(findRevisedPos(index, '書', 'ㄕㄨˋ', '裝訂成冊的著作。'), '');
});

test('words come with their senses, keys and parts of speech, columns found by name', () => {
    const rows = [
        ['字詞名', '注音一式', '漢語拼音', '釋義'],
        ['書', 'ㄕㄨ', 'shū', '1.裝訂成冊的著作。[例]一本書\n2.量詞。計算書的單位。'],
        ['', 'ㄅ', 'b', '空。'],
        ['空', 'ㄎㄨㄥ', 'kōng', ''],
    ];
    const words = readMoeWords(rows, buildRevisedPosIndex(REVISED));
    assert.equal(words.length, 1);
    assert.equal(words[0].headword, '書');
    assert.deepEqual(words[0].senses.map((s) => s.pos), ['名', '量']);
    assert.equal(words[0].senses[0].key, toMoeSenseKey('書', 'ㄕㄨ', '裝訂成冊的著作。'));
    assert.throws(() => readMoeWords([['字詞名']], new Map()), /注音一式/);
});

test('a word our dictionary reads otherwise keeps the keys of its senses', () => {
    const header = ['字詞名', '注音一式', '漢語拼音', '釋義'];
    const [remember] = readMoeWords([header, ['記得', 'ㄐㄧˋ　˙ㄉㄜ', 'jì de', '不忘掉。']], new Map());
    assert.equal(remember.zhuyin, 'ㄐㄧˋ ㄉㄜˊ');
    assert.equal(remember.pinyin, 'jì dé');
    assert.equal(remember.senses[0].key, toMoeSenseKey('記得', 'ㄐㄧˋ ˙ㄉㄜ', '不忘掉。'));
});
