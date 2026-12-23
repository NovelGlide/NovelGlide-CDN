import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildTextSimplifier, listSimplifierPairs } from '../lib/ja_simplifier.mjs';

const CEDICT = [
    { trad: '乾', simp: '干' }, { trad: '餅乾', simp: '饼干' }, { trad: '乾坤', simp: '乾坤' }, { trad: '產業', simp: '产业' },
    { trad: '不同長', simp: '不同' },
];
const simplify = buildTextSimplifier(listSimplifierPairs(CEDICT));

test('a listed word decides over its characters', () => {
    assert.equal(simplify('餅乾和乾坤，乾'), '饼干和乾坤，干');
});

test('quotes and the particle 著 follow the mainland, and a Japanese word in quotes stays', () => {
    assert.equal(simplify('看著「產業」，「產業の米」'), '看着“产业”，“產業の米”');
});
