import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readMoeAllusionFile } from '../lib/moe_translations.mjs';
import { formatHansRow, HANS_HEADER, HANS_NAME, isDroppedRow, parseHansFile, readHansFile } from '../lib/hans_senses.mjs';

const ROW = {
    headword: '软件', reading: 'ruan3 jian4', key: '0123456789ab', definition: '计算机程序的总称。',
    example: '这个软件很好用。', traditional: '軟體', source: 'model:claude-opus-5-6', status: 'draft',
};
const DROPPED = {
    ...ROW, headword: '', reading: '', definition: '', example: '', traditional: '里長伯', key: 'ba9876543210', status: 'dropped',
};
const toFile = (...rows) => [HANS_HEADER.join('\t'), ...rows.map(formatHansRow)].join('\n');

test('rows read back as they were written, by key', () => {
    const rows = parseHansFile(toFile(ROW, DROPPED));
    assert.deepEqual(rows.get(ROW.key), ROW);
    assert.equal(isDroppedRow(rows.get(DROPPED.key)), true);
    assert.equal(isDroppedRow(rows.get(ROW.key)), false);
});

test('a bad file is refused, naming what is wrong', () => {
    assert.throws(() => parseHansFile('headword\n'), /first line/);
    assert.throws(() => parseHansFile(`${toFile(ROW)}\tmore`), /9 cells/);
    for (const [cells, message] of [
        [{ key: 'xyz' }, /key "xyz"/],
        [{ source: 'someone' }, /unknown source/],
        [{ status: 'done' }, /unknown status/],
        [{ definition: '' }, /needs a headword/],
        [{ example: '没有这个词。' }, /does not hold "软件"/],
    ]) {
        assert.throws(() => parseHansFile(toFile({ ...ROW, ...cells })), message);
    }
    assert.throws(() => parseHansFile(toFile(ROW, ROW)), /given twice/);
});

test('the committed file is well formed, and each origin belongs to a kept sense', () => {
    const rows = readHansFile();
    assert.ok(rows.size > 0);
    for (const key of readMoeAllusionFile(HANS_NAME).keys()) {
        assert.ok(rows.has(key) && !isDroppedRow(rows.get(key)), key);
    }
});
