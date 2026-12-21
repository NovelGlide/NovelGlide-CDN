import assert from 'node:assert/strict';
import { test } from 'node:test';

import { toCjkPackWords } from '../lib/cjk_pack_words.mjs';

test('中→中: one word per reading row, glosses become definitions', () => {
    const words = toCjkPackWords('zh-Hant', 'zh-Hant', [
        { surface: '行', readingZhuyin: 'ㄒㄧㄥˊ', readingPinyin: 'xing2', glosses: '走路。\x1d可以。' },
        { surface: '行', readingZhuyin: 'ㄏㄤˊ', readingPinyin: 'hang2', glosses: '行列。' },
    ]);
    assert.deepEqual(words, [
        {
            headword: '行',
            readings: [{ kind: 'zhuyin', text: 'ㄒㄧㄥˊ' }, { kind: 'pinyin', text: 'xing2' }],
            senses: [{ definition: '走路。' }, { definition: '可以。' }],
        },
        {
            headword: '行',
            readings: [{ kind: 'zhuyin', text: 'ㄏㄤˊ' }, { kind: 'pinyin', text: 'hang2' }],
            senses: [{ definition: '行列。' }],
        },
    ]);
});

test('中→英 and 日→英: glosses split on ";" into equivalents; kana readings each a reading', () => {
    assert.deepEqual(toCjkPackWords('zh-Hans', 'en', [
        { surface: '书', readingZhuyin: '', readingPinyin: 'shu1', glosses: 'book; letter\x1d ; ' },
    ]), [{
        headword: '书',
        readings: [{ kind: 'pinyin', text: 'shu1' }],
        senses: [{ translation: ['book', 'letter'] }],
    }]);
    assert.deepEqual(toCjkPackWords('ja', 'en', [
        { surface: '本', readingZhuyin: '', readingPinyin: 'ほん\x1dもと', glosses: 'book; volume' },
    ]), [{
        headword: '本',
        readings: [{ kind: 'kana', text: 'ほん' }, { kind: 'kana', text: 'もと' }],
        senses: [{ translation: ['book', 'volume'] }],
    }]);
});

test('a row with no reading keeps its senses and has no readings', () => {
    assert.deepEqual(toCjkPackWords('zh-Hans', 'zh-Hans', [
        { surface: '书', readingZhuyin: '', readingPinyin: '', glosses: '成本的著作。' },
    ])[0].readings, []);
});
