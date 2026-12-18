import assert from 'node:assert/strict';
import { test } from 'node:test';

import { filterMoeCopies, listMoeSegments, normalizeForCompare } from '../lib/moe_overlap.mjs';

// The tests write both sides in Simplified already, so t2s is the identity.
const identity = (strings) => strings;
const buildSense = (head, hans, old = false) => ({ trad: [head], simp: [head], hans, old });
const keptOf = (senses, segments) => filterMoeCopies(senses, segments, identity).kept.map((s) => s.hans);

test('comparison ignores punctuation, width, case and variant characters', () => {
    assert.equal(normalizeForCompare('看着，ＡＢ（著）'), '看着ab着');
});

test('rule 1: 30% of the 4-character runs in the same headword\'s MOE text drops a sense', () => {
    // A 13-character sense has 10 runs of 4; 6 shared characters share 3 runs.
    const sense = buildSense('学校', '教书学习的场所也是孩子们读');
    assert.deepEqual(keptOf([sense], [{ head: '学校', text: '教书学习的场' }]), []);
    assert.deepEqual(keptOf([sense], [{ head: '学校', text: '教书学习的' }]), [sense.hans]);
});

test('rule 1 only compares with the same headword', () => {
    const sense = buildSense('学校', '教书学习的场所孩子');
    const text = '教书学习的场所';
    assert.deepEqual(keptOf([sense], [{ head: '学堂', text }]), [sense.hans]);
    assert.deepEqual(keptOf([sense], [{ head: '学校', text }]), []);
});

test('rule 2: a run of 8 characters shared with any MOE text drops a sense', () => {
    const sense = buildSense('马后炮', '象棋术语在同一条线上将帅必死无疑而且很长');
    const segments = [{ head: '别的词', text: '前面不同在同一条线上将帅必后面不同' }];
    assert.deepEqual(keptOf([sense], segments), []);
    const seven = [{ head: '别的词', text: '前面不同在同一条线上将后面不同' }];
    assert.deepEqual(keptOf([sense], seven), [sense.hans]);
});

test('rule 3: a 6- or 7-character sense found whole in any MOE text is dropped', () => {
    const sense = buildSense('拓土开疆', '开拓领土和疆界');
    assert.deepEqual(keptOf([sense], [{ head: '别的词', text: '比喻开拓领土和疆界的功业' }]), []);
});

test('a sense under 4 characters is always kept', () => {
    const sense = buildSense('辣酱', '辣椒酱');
    assert.deepEqual(keptOf([sense], [{ head: '辣酱', text: '辣椒酱' }]), ['辣椒酱']);
});

test('a headword left with old senses only, after a current one was dropped, is dropped whole', () => {
    const senses = [
        buildSense('银行', '一种金融机构以存款放款为业务'),
        buildSense('银行', '制造银器的行业', true),
        buildSense('朋友', '同学', false),
        buildSense('朋友', '群臣', true),
    ];
    const segments = [{ head: '银行', text: '一种金融机构以存款放款为业务' }];
    const { kept, stats } = filterMoeCopies(senses, segments, identity);
    assert.deepEqual(kept.map((s) => s.hans), ['同学', '群臣']);
    assert.equal(stats.onlyOldLeft, 1);
});

test('a headword with only old senses from the start keeps them', () => {
    const senses = [buildSense('尤异', '珍稀奇特的物品', true)];
    assert.deepEqual(keptOf(senses, []), ['珍稀奇特的物品']);
});

test('MOE segments come from the Ministry\'s own columns, not quotations', () => {
    const csld = [['字詞名', '釋義'], ['朋友', '彼此有交情的人。_x000D_同學。']];
    const idiomHeader = ['成語', '釋義', '典源注解', '典故說明', '用法說明-語義說明', '用法說明-使用類別',
        '用法說明-例句', '辨識-形音辨誤', '辨識-同', '辨識-異', '辨識-例句', '典源'];
    const idioms = [idiomHeader, ['拓土開疆', '開拓領土', '', '', '', '', '', '', '', '', '', '史記原文']];
    const revised = [{ title: '銀行', heteronyms: [{ definitions: [{ def: '金融機構', example: ['如：去銀行'], quote: ['古書'] }] }] }];
    assert.deepEqual(listMoeSegments(csld, idioms, revised).map((s) => `${s.head}:${s.text}`), [
        '朋友:彼此有交情的人。', '朋友:同學。', '拓土開疆:開拓領土', '銀行:金融機構', '銀行:如：去銀行',
    ]);
});

test('a missing MOE column fails loudly', () => {
    assert.throws(() => listMoeSegments([['字詞名']], [], []), /column not found: 釋義/);
});
