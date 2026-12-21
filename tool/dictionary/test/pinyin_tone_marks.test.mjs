import assert from 'node:assert/strict';
import { test } from 'node:test';

import { toToneMarkedPinyin, toToneMarkedSyllable } from '../lib/pinyin_tone_marks.mjs';

test('each tone puts its mark on the vowel the rules name', () => {
    assert.equal(toToneMarkedSyllable('ma1'), 'mā');
    assert.equal(toToneMarkedSyllable('ma2'), 'má');
    assert.equal(toToneMarkedSyllable('ma3'), 'mǎ');
    assert.equal(toToneMarkedSyllable('ma4'), 'mà');
    assert.equal(toToneMarkedSyllable('xie4'), 'xiè');
    assert.equal(toToneMarkedSyllable('gou3'), 'gǒu');
    assert.equal(toToneMarkedSyllable('liu2'), 'liú');
    assert.equal(toToneMarkedSyllable('gui4'), 'guì');
    assert.equal(toToneMarkedSyllable('er2'), 'ér');
});

test('the neutral tone has no mark, and erhua r5 is r', () => {
    assert.equal(toToneMarkedSyllable('de5'), 'de');
    assert.equal(toToneMarkedSyllable('r5'), 'r');
});

test('u: and v are ü, marked when it carries the tone', () => {
    assert.equal(toToneMarkedSyllable('lu:4'), 'lǜ');
    assert.equal(toToneMarkedSyllable('nv3'), 'nǚ');
    assert.equal(toToneMarkedSyllable('lu:e4'), 'lüè');
    assert.equal(toToneMarkedSyllable('Lu:3'), 'Lǚ');
});

test('upper case is kept', () => {
    assert.equal(toToneMarkedSyllable('Zhong1'), 'Zhōng');
    assert.equal(toToneMarkedSyllable('A1'), 'Ā');
});

test('a syllable with no vowel marks its first letter', () => {
    assert.equal(toToneMarkedSyllable('m2'), 'ḿ');
    assert.equal(toToneMarkedSyllable('ng4'), 'ǹg');
});

test('what is not a numbered syllable is kept as it is', () => {
    assert.equal(toToneMarkedSyllable('xíng'), 'xíng');
    assert.equal(toToneMarkedSyllable('·'), '·');
    assert.equal(toToneMarkedSyllable('A'), 'A');
    assert.equal(toToneMarkedSyllable('ma6'), 'ma6');
});

test('a whole reading converts syllable by syllable', () => {
    assert.equal(toToneMarkedPinyin('zhong1 guo2 ren2'), 'zhōng guó rén');
    assert.equal(toToneMarkedPinyin('ka3 la1 O K'), 'kǎ lā O K');
    assert.equal(toToneMarkedPinyin(''), '');
    assert.equal(toToneMarkedPinyin(undefined), '');
});
