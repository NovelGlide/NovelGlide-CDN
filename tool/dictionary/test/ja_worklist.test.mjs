import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildJaItems, pickJaItems } from '../lib/ja_worklist.mjs';

const toForm = (text, priorities = []) => ({ text, info: [], priorities });
const toKana = (text) => ({ ...toForm(text), onlyKanji: [], isAlone: false });
const toSense = (key, extra = {}) => ({
    key, pos: ['n'], glosses: [`meaning of ${key}`], notes: [], tags: [], onlyKanji: [], onlyKana: [], ...extra,
});
const RARE = { seq: '1', kanji: [toForm('瑪瑙')], kana: [toKana('めのう')], senses: [toSense('rare')] };
const COMMON = {
    seq: '2',
    kanji: [toForm('降り', ['nf01']), toForm('下り')],
    kana: [toKana('おり'), toKana('ふり')],
    senses: [
        toSense('main', { tags: ['arch', 'unlisted'], notes: ['a note'] }),
        toSense('other', { onlyKanji: ['下り'], onlyKana: ['ふり'] }),
    ],
};
const ITEMS = buildJaItems({ entries: [RARE, COMMON], frequency: new Map() });

test('common words come first, with their forms and what the writer must know', () => {
    assert.deepEqual(ITEMS.map((item) => item.key), ['main', 'other', 'rare']);
    assert.deepEqual(ITEMS[0], {
        key: 'main', seq: '2', word: '降り', reading: 'おり', forms: ['降り', '下り', 'おり', 'ふり'], pos: ['n'],
        meaning: 'meaning of main', note: 'archaic; unlisted; a note',
    });
});

test('a sense limited to some forms has one of those as its word and reading', () => {
    const { word, reading, note } = ITEMS[1];
    assert.deepEqual([word, reading], ['下り', 'ふり']);
    assert.equal(note, 'only for 下り; only when read ふり');
});

const toFiles = (...keys) => Object.fromEntries(['ja', 'ja-zh-Hant', 'ja-zh-Hans'].map((name) => [
    name, new Map(keys.map((key) => [key, { definition: `${name} ${key}`, translation: '一、二' }])),
]));
const pick = (items, { files = toFiles(), taken = [], count = 9, isWanted } = {}) => pickJaItems({
    items, files, taken: new Set(taken), count, isWanted,
});
const toKeys = (items) => items.map((item) => item.key);

test('a run takes whole entries that have no row and are in no other run', () => {
    assert.deepEqual(toKeys(pick(ITEMS, { count: 1 })), ['main', 'other']);
    assert.deepEqual(toKeys(pick(ITEMS, { files: toFiles('main') })), ['other', 'rare']);
    assert.deepEqual(toKeys(pick(ITEMS, { taken: ['main', 'other'] })), ['rare']);
    assert.deepEqual(toKeys(pick(ITEMS, { isWanted: (item) => item.seq === '1' })), ['rare']);
    assert.equal(pick(ITEMS, { files: { ...toFiles('main', 'other', 'rare'), ja: new Map() } }).length, 3);
});

test('words with the same meaning wait for the first of them, then share its text', () => {
    const rare = ITEMS[2];
    const items = [rare, { ...rare, key: 'twin', seq: '3' }, { ...rare, key: 'archaic', seq: '4', note: 'archaic' }];
    assert.deepEqual(toKeys(pick(items)), ['rare', 'archaic']);
    assert.deepEqual(toKeys(pick(items, { taken: ['rare'] })), ['archaic']);
    const [twin] = pick(items, { files: toFiles('rare') });
    assert.deepEqual([twin.key, twin.twin], ['twin', {
        ja: 'ja rare', hant: ['一', '二'], hantDefinition: 'ja-zh-Hant rare', hans: ['一', '二'], hansDefinition: 'ja-zh-Hans rare',
    }]);
});
