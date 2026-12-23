import assert from 'node:assert/strict';
import { test } from 'node:test';

import { listPosClasses, toJaPosLabel } from '../lib/ja_pos.mjs';

test('JMdict\'s conjugation codes become one class', () => {
    assert.deepEqual(listPosClasses(['v5k-s', 'vi']), ['intransitive']);
    assert.deepEqual(listPosClasses(['v1', 'vt']), ['transitive']);
    assert.deepEqual(listPosClasses(['v5r', 'vt', 'vi']), ['verb']);
    assert.deepEqual(listPosClasses(['adj-i']), ['adjectiveI']);
});

test('at most two classes, without repeats, and の-adjectives are nouns', () => {
    assert.deepEqual(listPosClasses(['n', 'adj-no', 'adj-na', 'adv']), ['noun', 'adjectiveNa']);
    assert.deepEqual(listPosClasses(['unknown']), []);
});

test('the label is in the pack\'s own language', () => {
    const labels = Object.fromEntries(['ja', 'zh-Hant', 'zh-Hans', 'en'].map((lang) => [lang, toJaPosLabel(lang, ['n', 'vs', 'vt'])]));
    assert.deepEqual(labels, {
        ja: '名詞・他動詞', 'zh-Hant': '名詞、及物動詞', 'zh-Hans': '名词、及物动词', en: 'noun, transitive verb',
    });
    assert.equal(toJaPosLabel('ja', []), '');
});
