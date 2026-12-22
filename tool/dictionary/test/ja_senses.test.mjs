import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    JA_CHINESE_HEADER, JA_FILES, JA_HEADER, parseJaFile, readJaFile, toJaLines,
} from '../lib/ja_senses.mjs';

const KEY = '0123456789ab';
const toFile = (header, ...rows) => [header, ...rows].map((cells) => `${cells.join('\t')}\n`).join('');
const JA_ROW = ['橋', 'はし', KEY, '川を渡るための建造物。', '橋を渡る。', 'model:m', 'draft'];
const CHINESE_ROW = ['橋', 'はし', KEY, '', '跨越河流的建築。', 'novelglide', 'reviewed'];

test('a file is read by sense key, and only the equivalents may be empty', () => {
    assert.equal(parseJaFile(toFile(JA_HEADER, JA_ROW), 'ja').get(KEY).example, '橋を渡る。');
    assert.equal(parseJaFile(toFile(JA_CHINESE_HEADER, CHINESE_ROW), 'ja-zh-Hant').get(KEY).translation, '');
    assert.throws(() => parseJaFile(toFile(JA_HEADER, JA_ROW.with(4, '')), 'ja'), /row 1: no example/);
});

test('a hand-edited mistake is named, not skipped', () => {
    const parse = (...rows) => () => parseJaFile(toFile(JA_HEADER, ...rows), 'ja');
    assert.throws(() => parseJaFile(toFile(JA_CHINESE_HEADER, CHINESE_ROW), 'ja'), /first line must be the header/);
    assert.throws(parse(JA_ROW, JA_ROW), /row 2: key 0123456789ab is given twice/);
    assert.throws(parse(JA_ROW.with(2, 'xyz')), /not 12 hex digits/);
    assert.throws(parse(JA_ROW.with(5, 'someone')), /unknown source/);
    assert.throws(parse(JA_ROW.with(6, 'done')), /unknown status/);
    assert.throws(parse(JA_ROW.slice(1)), /6 cells, want 7/);
});

test('the lines of an answer read back as the rows of the three files', () => {
    const lines = toJaLines({ word: '橋', reading: 'はし', key: KEY }, {
        ja: '川を渡るための建造物。', example: '橋を渡る。', hant: ['橋', '橋梁'], hantDefinition: '跨越河流的建築。',
        hans: ['桥'], hansDefinition: '跨越河流的建筑。',
    }, 'model:m');
    const rows = Object.fromEntries(Object.keys(JA_FILES).map((name) => [
        name, parseJaFile(`${JA_FILES[name].join('\t')}\n${lines[name]}\n`, name).get(KEY),
    ]));
    assert.equal(rows.ja.definition, '川を渡るための建造物。');
    assert.equal(rows['ja-zh-Hant'].translation, '橋、橋梁');
    assert.equal(rows['ja-zh-Hans'].definition, '跨越河流的建筑。');
    assert.equal(rows['ja-zh-Hans'].status, 'draft');
});

test('the committed files parse and hold the same senses', () => {
    const [ja, ...chinese] = Object.keys(JA_FILES).map((name) => new Set(readJaFile(name).keys()));
    assert.ok(ja.size > 0);
    for (const keys of chinese) {
        assert.equal(keys.symmetricDifference(ja).size, 0);
    }
});
