import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildJaItems } from '../lib/ja_worklist.mjs';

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
const build = (files) => buildJaItems({ entries: [RARE, COMMON], frequency: new Map(), files });

test('common words come first, with their forms and what the writer must know', () => {
    const items = build([new Map()]);
    assert.deepEqual(items.map((item) => item.key), ['main', 'other', 'rare']);
    assert.deepEqual(items[0], {
        key: 'main', seq: '2', word: '降り', reading: 'おり', forms: ['降り', '下り', 'おり', 'ふり'], pos: ['n'],
        meaning: 'meaning of main', note: 'archaic; unlisted; a note',
    });
});

test('a sense limited to some forms has one of those as its word and reading', () => {
    const { word, reading, note } = build([new Map()])[1];
    assert.deepEqual([word, reading], ['下り', 'ふり']);
    assert.equal(note, 'only for 下り; only when read ふり');
});

test('a sense stays on the list until every file has its row', () => {
    const rows = new Map([['main', {}]]);
    assert.equal(build([rows, new Map()]).length, 3);
    assert.deepEqual(build([rows, rows]).map((item) => item.key), ['other', 'rare']);
});
