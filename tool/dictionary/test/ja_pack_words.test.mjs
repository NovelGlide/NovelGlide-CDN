import assert from 'node:assert/strict';
import { test } from 'node:test';

import { toJaPackWords } from '../lib/ja_pack_words.mjs';

const WORDS = [{
    headword: '橋',
    readings: ['はし', 'きょう'],
    senses: [
        { key: 'a', pos: ['n'], glosses: ['bridge; span', 'overpass'], notes: ['over water'] },
        { key: 'b', pos: ['n'], glosses: ['pons', 'pons Varolii'], notes: [] },
    ],
}];
const EXAMPLES = new Map([['a', { definition: '川を渡るための建造物。', example: '橋を渡る。' }]]);
const build = (glossLang, rows) => toJaPackWords({ words: WORDS, glossLang, rows, examples: EXAMPLES })[0];

test('日→英 has JMdict\'s glosses as equivalents, its note, and our example', () => {
    const { headword, readings, senses } = build('en', new Map());
    assert.equal(headword, '橋');
    assert.deepEqual(readings, [{ kind: 'kana', text: 'はし' }, { kind: 'kana', text: 'きょう' }]);
    assert.deepEqual(senses, [
        { pos: 'noun', examples: ['橋を渡る。'], key: 'a', definition: 'over water', translation: ['bridge', 'span', 'overpass'] },
        { pos: 'noun', examples: [], key: 'b', definition: '', translation: ['pons', 'pons Varolii'] },
    ]);
});

test('日→日 has our definition; a sense with no row shows the English glosses', () => {
    assert.deepEqual(build('ja', EXAMPLES).senses, [
        { pos: '名詞', examples: ['橋を渡る。'], key: 'a', definition: '川を渡るための建造物。' },
        { pos: '名詞', examples: [], key: 'b', definition: 'pons; pons Varolii' },
    ]);
});

test('日→繁 has our equivalents, and none for a row without any', () => {
    const rows = new Map([
        ['a', { translation: '橋、橋梁', definition: '跨越河流的建築。' }],
        ['b', { translation: '', definition: '腦的一部分。' }],
    ]);
    const { senses } = build('zh-Hant', rows);
    assert.deepEqual(senses[0].translation, ['橋', '橋梁']);
    assert.equal(senses[1].translation, undefined);
    assert.equal(senses[1].definition, '腦的一部分。');
});
