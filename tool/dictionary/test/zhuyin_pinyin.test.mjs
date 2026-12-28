import assert from 'node:assert/strict';
import { test } from 'node:test';

import { toNumberedPinyin, toToneNumber, toZhuyin } from '../lib/zhuyin_pinyin.mjs';

const PAIRS = [
    ['ㄑㄧㄡ', 'qiu1'], ['ㄓˊ', 'zhi2'], ['ㄩˇ', 'yu3'], ['ㄌㄩˋ', 'lü4'], ['˙ㄓㄜ', 'zhe5'], ['ㄨㄥ', 'weng1'],
    ['ㄓㄨㄥˋ', 'zhong4'], ['ㄒㄩㄥ', 'xiong1'], ['ㄦˊ', 'er2'], ['ㄐㄩㄢˇ', 'juan3'],
];

test('注音 and numbered pinyin convert both ways', () => {
    for (const [zhuyin, pinyin] of PAIRS) {
        assert.equal(toNumberedPinyin(zhuyin), pinyin);
        assert.equal(toZhuyin(pinyin), zhuyin);
    }
});

test('what is no syllable gives null', () => {
    assert.equal(toNumberedPinyin('ㄅㄎ'), null);
    assert.equal(toZhuyin(''), null);
});

test('toToneNumber reads a tone mark', () => {
    assert.equal(toToneNumber('líng'), 'ling2');
    assert.equal(toToneNumber('zhe'), 'zhe5');
});
