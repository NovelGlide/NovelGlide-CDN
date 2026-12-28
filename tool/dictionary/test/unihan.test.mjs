import assert from 'node:assert/strict';
import { test } from 'node:test';

import { findCharacterNamedByGloss, listVariantChars, parseUnihan } from '../lib/unihan.mjs';

test('parseUnihan reads the fields asked for by character', () => {
    const fields = parseUnihan('# U+7740\tkMandarin\tx\nU+7740\tkMandarin\tzhe\nU+20B9F\tkDefinition\tto scold\nU+7740\tkOther\t1\n', ['kMandarin', 'kDefinition']);
    assert.deepEqual([...fields.get('kMandarin')], [['着', 'zhe']]);
    assert.deepEqual([...fields.get('kDefinition')], [['𠮟', 'to scold']]);
});

test('listVariantChars drops where a pair comes from', () => {
    assert.deepEqual(listVariantChars('U+8457<kFenn,kMatthews U+4E95'), ['著', '井']);
    assert.deepEqual(listVariantChars(undefined), []);
});

test('findCharacterNamedByGloss reads the character a gloss starts with calling this one a form of', () => {
    assert.equal(findCharacterNamedByGloss('(same as 作) to make; to do'), '作');
    assert.equal(findCharacterNamedByGloss('(J) non-standard form of U+559C 喜, to like'), '喜');
    assert.equal(findCharacterNamedByGloss('(non-classical of 凶) cruel'), '凶');
    assert.equal(findCharacterNamedByGloss('a tree, (same as 栚) a piece of board'), null);
    assert.equal(findCharacterNamedByGloss('(corrupted form) a whip'), null);
    assert.equal(findCharacterNamedByGloss(undefined), null);
});
