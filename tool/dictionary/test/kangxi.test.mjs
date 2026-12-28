import assert from 'node:assert/strict';
import { test } from 'node:test';

import { findSameCharacter, parseKangxi } from '../lib/kangxi.mjs';

const read = (char, text) => parseKangxi(`${char}\t\t《康熙字典》〈子集上〉【乙字部】頁84第16${text}\n`).get(char);

test('a sense keeps what the character means, without its sounds and the dictionary it is taken from', () => {
    assert.deepEqual(read('㐖', '【集韻】奚結切，音頁。\uEAB1㐖毒，國名。\uEAB1\uEAB1'), ['㐖毒，國名。']);
    assert.deepEqual(read('敡', '【廣韻】【集韻】以豉切【正韻】以智切，𠀤音易。【說文】侮也。'), ['侮也。']);
    assert.deepEqual(read('搲', '【集韻】烏瓜切，音蛙。手捉物也。又【類篇】烏瓦切。吳俗謂手爬物曰搲。　又【集韻】烏化切。吳人謂牽挽曰搲。'), [
        '手捉物也。吳俗謂手爬物曰搲。', '吳人謂牽挽曰搲。',
    ]);
});

test('a quoted work and a commentary keep their names', () => {
    assert.deepEqual(read('藁', '【荀子·正名篇】屋室廬庾葭藁蓐。【註】以藁爲席。'), ['《荀子·正名篇》屋室廬庾葭藁蓐。〔註〕以藁爲席。']);
    assert.deepEqual(read('𡔚', '【籀文】塵字。'), ['籀文塵字。']);
    assert.deepEqual(read('𢗘', '【【說文】長箋】同忽。'), ['同忽。']);
});

test('the old forms, the corrections, pointers to other entries and repeated sentences are left out', () => {
    assert.deepEqual(read('甲', '〔古文〕：乙丙。【說文】木名。【玉篇】木名。詳木部某字註。　又【說文】木名。　考證：改作某。'), ['木名。']);
});

test('a sentence with a character Unicode lacks is left out, and an entry with nothing else has no senses', () => {
    assert.deepEqual(read('甲', '與\uE85A同。水名。'), ['水名。']);
    assert.equal(read('孞', '【搜真玉鏡】音信。'), undefined);
    assert.equal(parseKangxi('not an entry\n').size, 0);
});

test('findSameCharacter names the character an entry only equates this one with', () => {
    assert.equal(findSameCharacter(['同懶。']), '懶');
    assert.equal(findSameCharacter(['俗盲字。']), '盲');
    assert.equal(findSameCharacter(['魙字之譌。']), '魙');
    assert.equal(findSameCharacter(['與苑同。']), '苑');
    assert.equal(findSameCharacter(['同嬾。《後漢·王丹傳》每歲農時。']), null);
    assert.equal(findSameCharacter(['同井。', '姓。']), null);
    assert.equal(findSameCharacter([]), null);
});
