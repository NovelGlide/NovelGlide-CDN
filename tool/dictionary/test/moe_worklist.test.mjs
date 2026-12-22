import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildMoeBlindTestItems, buildMoeItems, indexCedictGlosses } from '../lib/moe_worklist.mjs';
import { DICT_GS } from '../lib/schema.mjs';

const sense = (key, pos = '') => ({ key, pos, definition: `釋義${key}`, examples: [] });
const WORDS = [
    { headword: '書', zhuyin: 'ㄕㄨ', senses: [sense('bbbbbbbbbbbb', '名'), sense('aaaaaaaaaaaa')] },
    { headword: '貓', zhuyin: 'ㄇㄠ', senses: [sense('cccccccccccc')] },
];
const CEDICT = indexCedictGlosses([
    { trad: '書', glosses: ['book', 'letter', 'CL:本[ben3]', 'variant of 疏'].join(DICT_GS) },
    { trad: '貓', glosses: ['cat'].join(DICT_GS) },
]);

test('CC-CEDICT glosses by 繁 word drop classifiers and cross-references', () => {
    assert.deepEqual(CEDICT.get('書'), [['book', 'letter']]);
});

test('English: every untranslated sense, in key order, with hints', () => {
    const items = buildMoeItems({
        pair: 'zh-Hant-en', words: WORDS, ownRows: new Map([['cccccccccccc', {}]]), posRows: new Map(),
        cedictByTrad: CEDICT, count: 10,
    });
    assert.deepEqual(items.map((i) => i.key), ['aaaaaaaaaaaa', 'bbbbbbbbbbbb']);
    assert.deepEqual(items[0], {
        id: 'aaaaaaaaaaaa', headword: '書', reading: 'ㄕㄨ', pos: '', key: 'aaaaaaaaaaaa',
        definition: '釋義aaaaaaaaaaaa', examples: [], hints: ['book', 'letter'],
    });
    assert.equal(items[1].pos, '名');
});

test('Japanese: only senses with an English row, taking its part of speech', () => {
    const items = buildMoeItems({
        pair: 'zh-Hant-ja', words: WORDS, ownRows: new Map(), posRows: new Map([['aaaaaaaaaaaa', { pos: '動' }]]),
        cedictByTrad: CEDICT, count: 10,
    });
    assert.deepEqual(items.map((i) => [i.key, i.pos]), [['aaaaaaaaaaaa', '動']]);
    assert.equal(items[0].hints, undefined);
});

test('a run takes `count` items', () => {
    const items = buildMoeItems({
        pair: 'zh-Hant-en', words: WORDS, ownRows: new Map(), posRows: new Map(), cedictByTrad: new Map(), count: 1,
    });
    assert.deepEqual(items.map((i) => i.key), ['aaaaaaaaaaaa']);
    assert.equal(items[0].hints, undefined);
});

test('blind test: one-sense words with one CC-CEDICT entry, its glosses the reference', () => {
    const items = buildMoeBlindTestItems({ words: WORDS, cedictByTrad: CEDICT, count: 10 });
    assert.deepEqual(items.map((i) => [i.headword, i.reference]), [['貓', ['cat']]]);
});

test('an idiom\'s item carries its allusion for the model to translate', () => {
    const idiom = { headword: '朝三暮四', zhuyin: 'ㄓㄠ', senses: [{ ...sense('dddddddddddd'), allusion: '莊子的寓言。' }] };
    const [item] = buildMoeItems({
        pair: 'zh-Hant-en', words: [idiom], ownRows: new Map(), posRows: new Map(), cedictByTrad: CEDICT, count: 10,
    });
    assert.equal(item.allusion, '莊子的寓言。');
});

test('a row still to be written again comes back, keeping its part of speech, its equivalents first in the hints', () => {
    const ownRows = new Map([
        ['aaaaaaaaaaaa', { pos: '動', equivalents: ['to write', 'book'], status: 'translated' }],
        ['bbbbbbbbbbbb', { pos: '名', equivalents: ['book'], status: 'draft' }],
        ['cccccccccccc', { pos: '名', equivalents: ['cat'], status: 'reviewed' }],
    ]);
    const items = buildMoeItems({ pair: 'zh-Hant-en', words: WORDS, ownRows, posRows: new Map(), cedictByTrad: CEDICT, count: 10 });
    assert.deepEqual(items.map((i) => [i.key, i.pos, i.hints]), [['aaaaaaaaaaaa', '動', ['to write', 'book', 'letter']]]);
});

test('Japanese: a row still to be written again comes back with its equivalents as hints', () => {
    const items = buildMoeItems({
        pair: 'zh-Hant-ja', words: WORDS,
        ownRows: new Map([
            ['aaaaaaaaaaaa', { pos: '名', equivalents: ['本'], status: 'translated' }],
            ['bbbbbbbbbbbb', { pos: '名', equivalents: ['書物'], status: 'draft' }],
        ]),
        posRows: new Map([['aaaaaaaaaaaa', { pos: '名' }], ['bbbbbbbbbbbb', { pos: '名' }], ['cccccccccccc', { pos: '名' }]]),
        cedictByTrad: CEDICT, count: 10,
    });
    assert.deepEqual(items.map((i) => [i.key, i.hints]), [['aaaaaaaaaaaa', ['本']], ['cccccccccccc', undefined]]);
});
