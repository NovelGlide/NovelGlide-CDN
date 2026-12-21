import assert from 'node:assert/strict';
import { test } from 'node:test';

import { findMissingSenses, toMoePackWords, toPosLabel } from '../lib/moe_pack_words.mjs';

const WORDS = [{
    headword: '書', zhuyin: 'ㄕㄨ', pinyin: 'shū',
    senses: [
        { key: 'aaaaaaaaaaaa', pos: '名', definition: '裝訂成冊的著作。', examples: ['一本書'] },
        { key: 'bbbbbbbbbbbb', pos: '', definition: '寫字。', examples: [] },
    ],
}];
const EN_ROWS = new Map([
    ['aaaaaaaaaaaa', { pos: '名', equivalents: ['book'], definition: 'A bound written work.' }],
    ['bbbbbbbbbbbb', { pos: '動', equivalents: ['to write'], definition: 'To write characters.' }],
]);

test('part-of-speech labels follow the gloss language', () => {
    assert.equal(toPosLabel('zh-Hant', '名'), '名詞');
    assert.equal(toPosLabel('en', '量'), 'classifier');
    assert.equal(toPosLabel('ja', '連'), '接続詞');
    assert.equal(toPosLabel('en', ''), '');
    assert.throws(() => toPosLabel('fr', '名'), /fr/);
});

test('繁→繁 shows the 教育部 senses, taking the English rows\' part of speech', () => {
    const [word] = toMoePackWords({ words: WORDS, glossLang: 'zh-Hant', posRows: EN_ROWS, rows: new Map() });
    assert.deepEqual(word.readings, [{ kind: 'zhuyin', text: 'ㄕㄨ' }, { kind: 'pinyin', text: 'shū' }]);
    assert.deepEqual(word.senses, [
        { pos: '名詞', definition: '裝訂成冊的著作。', examples: ['一本書'], key: 'aaaaaaaaaaaa' },
        { pos: '動詞', definition: '寫字。', examples: [], key: 'bbbbbbbbbbbb' },
    ]);
});

test('繁→英 shows the same senses, translated, with the Chinese examples', () => {
    const [word] = toMoePackWords({ words: WORDS, glossLang: 'en', posRows: EN_ROWS, rows: EN_ROWS });
    assert.deepEqual(word.senses[0], {
        pos: 'noun', definition: 'A bound written work.', examples: ['一本書'], key: 'aaaaaaaaaaaa', translation: ['book'],
    });
    assert.equal(word.senses[1].pos, 'verb');
});

test('a translated pack needs every sense\'s row', () => {
    const partial = new Map([...EN_ROWS].slice(0, 1));
    assert.deepEqual(findMissingSenses(WORDS, partial), [{ headword: '書', key: 'bbbbbbbbbbbb' }]);
    assert.deepEqual(findMissingSenses(WORDS, EN_ROWS), []);
    assert.throws(() => toMoePackWords({ words: WORDS, glossLang: 'ja', posRows: EN_ROWS, rows: partial }), /bbbbbbbbbbbb/);
});
