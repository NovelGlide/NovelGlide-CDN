import assert from 'node:assert/strict';
import { test } from 'node:test';

import { emitVariantText, parseVariantRows } from '../build_taiwan_variant_map.mjs';

const HEADER = ['字詞名', '注音一式', '釋義'];

test('a character the dictionary calls a variant maps to its standard one', () => {
    const variants = parseVariantRows([HEADER, ['儍', null, '「傻」的異體字。'], ['傻', 'ㄕㄚˇ', '愚笨。']]);
    assert.deepEqual([...variants], [['儍', ['傻']]]);
});

test('several standard characters, in one row or in several, keep their order without repeats', () => {
    const variants = parseVariantRows([
        HEADER,
        ['机', 'ㄐㄧ', '「几」、「機」的異體字。'],
        ['机', null, '「機」的異體字。'],
    ]);
    assert.deepEqual(variants.get('机'), ['几', '機']);
});

test('a quote in another sentence is not a standard character', () => {
    const variants = parseVariantRows([HEADER, ['甲', 'ㄐㄧㄚˇ', '通「乙」。「丙」的異體字。']]);
    assert.deepEqual(variants.get('甲'), ['丙']);
});

test('words and characters outside the BMP are left out', () => {
    const variants = parseVariantRows([
        HEADER, ['𦆿', null, '「襮」的異體字。'], ['儍瓜', null, '「傻」的異體字。'], ['襮', null, '「𦆿」的異體字。'],
    ]);
    assert.equal(variants.size, 0);
});

test('a renamed column stops the build', () => {
    assert.throws(() => parseVariantRows([['字詞名', '解釋']]), /column not found: "釋義"/);
});

test('the file credits its source and lists one variant per line', () => {
    const text = emitVariantText(new Map([['机', ['几', '機']]]), { file: 'rev_file', stamp: '2026-12-28' });
    assert.match(text, /創用CC 姓名標示-禁止改作 3\.0 臺灣/);
    assert.match(text, /\(檔 rev_file\)/);
    assert.ok(!text.includes('tool/dictionary/reading-map'), 'no path of this repository appears in the output');
    assert.ok(text.endsWith('\n机\t几\t機\n'));
});
