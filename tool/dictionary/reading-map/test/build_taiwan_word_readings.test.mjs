import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    CHANCE_WORDS, emitWordReadingsText, listWordReadings, parseContextRules, parseReadingMap, parseRevisedWordReadings,
} from '../build_taiwan_word_readings.mjs';

const HEADER = ['字詞名', '注音一式', '釋義'];
const READING_MAP = parseReadingMap([
    '# header', '嘮\tㄌㄠˊ', '叨\tㄉㄠ', '一\tㄧ', '個\tㄍㄜˋ', '那\tㄋㄚˋ', '的\t˙ㄉㄜ', '是\tㄕˋ', '白\tㄅㄞˊ',
    '子\t˙ㄗ', '夥計\tㄏㄨㄛˇ ㄐㄧˋ', '一毛不拔\tㄧ ㄇㄠˊ ㄅㄨˋ ㄅㄚˊ\tㄧˋ ㄇㄠˊ ㄅㄨˋ ㄅㄚˊ', '',
].join('\n'));

const listFrom = (rows, rulesText = '') => [...listWordReadings({
    readingsByWord: parseRevisedWordReadings([HEADER, ...rows]),
    readingMap: READING_MAP,
    rulesByWord: parseContextRules(rulesText),
})];

test('a word the map would read another way takes the reading of the dictionary', () => {
    assert.deepEqual(
        listFrom([['嘮嘮叨叨', 'ㄌㄠˊ　˙ㄌㄠ　ㄉㄠ　ㄉㄠ', '']]),
        [['嘮嘮叨叨', 'ㄌㄠˊ ˙ㄌㄠ ㄉㄠ ㄉㄠ']],
    );
});

test('a word the map lists, or reads right already, is left out', () => {
    assert.deepEqual(listFrom([['夥計', 'ㄏㄨㄛˇ ˙ㄐㄧ', ''], ['嘮叨', 'ㄌㄠˊ ㄉㄠ', '']]), []);
});

test('a word with several readings takes the one closest to the map, or none when the map has one of them', () => {
    assert.deepEqual(
        listFrom([['那個', 'ㄋㄚˇ ˙ㄍㄜ', ''], ['那個', 'ㄋㄚˋ ˙ㄍㄜ', '']]),
        [['那個', 'ㄋㄚˋ ˙ㄍㄜ']],
    );
    assert.deepEqual(listFrom([['那個', 'ㄋㄚˇ ㄍㄜˋ', ''], ['那個', 'ㄋㄚˋ ㄍㄜˋ', '']]), []);
});

test('a word with a character the map lacks takes the reading of the dictionary', () => {
    assert.deepEqual(listFrom([['個䶮', 'ㄍㄜˋ ㄧㄢˇ', '']]), [['個䶮', 'ㄍㄜˋ ㄧㄢˇ']]);
});

test('the context rules count as the reading of the map', () => {
    const rule = '子\t白\t\tㄗˇ\n';
    assert.deepEqual(listFrom([['白子', 'ㄅㄞˊ ㄗˇ', '']]), [['白子', 'ㄅㄞˊ ㄗˇ']]);
    assert.deepEqual(listFrom([['白子', 'ㄅㄞˊ ㄗˇ', '']], rule), []);
    assert.deepEqual(listFrom([['白子', 'ㄅㄞˊ ˙ㄗ', '']], rule), [['白子', 'ㄅㄞˊ ˙ㄗ']]);
    assert.deepEqual(listFrom([['白子', 'ㄅㄞˊ ˙ㄗ', '']], `子\t白\t\t-\n${rule}`), []);
});

test('a word a rule can read wrong next to other text is listed, though it is right by itself', () => {
    const rows = [['白子個', 'ㄅㄞˊ ˙ㄗ ㄍㄜˋ', '']];
    const expected = [['白子個', 'ㄅㄞˊ ˙ㄗ ㄍㄜˋ']];
    assert.deepEqual(listFrom(rows, '白\t那\t\tㄅㄛˊ\n'), expected);
    assert.deepEqual(listFrom(rows, '個\t\t是\t˙ㄍㄜ\n'), expected);
    // The rest of a pattern can stand outside the word.
    assert.deepEqual(listFrom(rows, '子\t那白\t\tㄗˇ\n'), expected);
    assert.deepEqual(listFrom(rows, '子\t\t個是\tㄗˇ\n'), expected);
    // A rule the characters of the word rule out changes nothing.
    assert.deepEqual(listFrom(rows, '子\t那\t\tㄗˇ\n子\t\t是\tㄗˇ\n'), []);
});

test('a word with several readings, or a pair led by a particle, is left to the rules', () => {
    const rule = '是\t\t那\t˙ㄕ\n';
    assert.deepEqual(listFrom([['白是', 'ㄅㄞˊ ㄕˋ', '']], rule), [['白是', 'ㄅㄞˊ ㄕˋ']]);
    assert.deepEqual(listFrom([['白是', 'ㄅㄞˊ ㄕˋ', ''], ['白是', 'ㄅㄛˊ ㄕˋ', '']], rule), []);
    assert.deepEqual(listFrom([['子是', '˙ㄗ ㄕˋ', '']], rule), []);
    assert.deepEqual(listFrom([['子是', 'ㄗˇ ㄕˋ', '']], rule), [['子是', 'ㄗˇ ㄕˋ']]);
});

test('two words that only meet by chance are left out', () => {
    assert.ok(CHANCE_WORDS.has('的是'));
    assert.deepEqual(listFrom([['的是', 'ㄉㄧˊ ㄕˋ', '']]), []);
});

test('only readings of one syllable a character are read, without the read-aloud form and notes', () => {
    const readings = parseRevisedWordReadings([
        HEADER,
        ['一個', 'ㄧ ˙ㄍㄜ （變）ㄧˊ ˙ㄍㄜ', ''],
        ['那個', '（語音）ㄋㄟˋ ˙ㄍㄜ_x000d_', ''],
        ['個兒', 'ㄍㄜˋㄦ', ''],
        ['個', 'ㄍㄜˋ', ''],
        ['一二三四五六七八九', 'ㄧ ㄦˋ ㄙㄢ ㄙˋ ㄨˇ ㄌㄧㄡˋ ㄑㄧ ㄅㄚ ㄐㄧㄡˇ', ''],
        ['一，二', 'ㄧ ， ㄦˋ', ''],
    ]);
    assert.deepEqual([...readings], [['一個', ['ㄧ ˙ㄍㄜ']], ['那個', ['ㄋㄟˋ ˙ㄍㄜ']]]);
});

test('a renamed column stops the build', () => {
    assert.throws(() => parseRevisedWordReadings([['字詞名', '注音']]), /column not found: "注音一式"/);
});

test('the file credits its source and lists one word per line', () => {
    const text = emitWordReadingsText(new Map([['那個', 'ㄋㄚˋ ˙ㄍㄜ'], ['一個', 'ㄧ ˙ㄍㄜ']]), { file: 'rev_file', stamp: '2026-12-28' });
    assert.match(text, /創用CC 姓名標示-禁止改作 3\.0 臺灣/);
    assert.match(text, /\(檔 rev_file\)/);
    assert.ok(!text.includes('tool/dictionary/reading-map'), 'no path of this repository appears in the output');
    assert.ok(text.endsWith('\n一個\tㄧ ˙ㄍㄜ\n那個\tㄋㄚˋ ˙ㄍㄜ\n'));
});

test('a word that is only wrong because it holds a listed one is listed too, whichever comes first', () => {
    const rows = [['白子個', 'ㄅㄞˊ ˙ㄗ ㄍㄜˋ', ''], ['子個', 'ㄗˇ ㄍㄜˋ', ''], ['子個是', 'ㄗˇ ㄍㄜˋ ㄕˋ', '']];
    const expected = [['子個', 'ㄗˇ ㄍㄜˋ'], ['子個是', 'ㄗˇ ㄍㄜˋ ㄕˋ'], ['白子個', 'ㄅㄞˊ ˙ㄗ ㄍㄜˋ']];
    assert.deepEqual(listFrom(rows).sort(), expected);
    assert.deepEqual(listFrom(rows.toReversed()).sort(), expected);
});
