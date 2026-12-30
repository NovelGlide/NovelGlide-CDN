import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildCharDefaults, buildWordReadings, parseCedict } from '../build_reading_map.mjs';

// pinyin-pro's reading of each character by itself.
const NAMES = {
    前: 'qian2', 面: 'mian4', 的: 'de5', 了: 'liao3', 解: 'jie3', 新: 'xin1', 市: 'shi4', 長: 'zhang3', 长: 'chang2',
    當: 'dang1', 当: 'dang1', 年: 'nian2', 銀: 'yin2', 银: 'yin2', 行: 'xing2', 家: 'jia1', 服: 'fu2', 士: 'shi4', 好: 'hao3', 許: 'xu1', 许: 'xu3',
};
const LINES = [
    '前面 前面 [qian2 mian4] /ahead/',
    '面的 面的 [mian4 di1] /minivan taxi/',
    '了 了 [le5] /(completed action marker)/',
    '了 了 [liao3] /to finish/',
    '了解 了解 [liao3 jie3] /to understand/',
    '當年 当年 [dang1 nian2] /in those days/',
    '當年 当年 [dang4 nian2] /that very same year/',
    '新市 新市 [Xin1 shi4] /Xinshi, a place/',
    '市長 市长 [shi4 zhang3] /mayor/',
    '服士 服士 [Fu2 shi4] /a name/',
    '服士 服士 [fu2 shi5] /a word/',
    '銀行 银行 [yin2 hang2] /bank/',
    '銀行家 银行家 [yin2 hang2 jia1] /banker/',
    '好了面 好了面 [hao3 liao3 mian4] /read otherwise than its characters/',
    'AA制 AA制 [A A zhi4] /to split the bill/',
    '好了面家 好了面家 [hao3 liao3 mian4 jia1] /read as its first three characters/',
    '許 许 [Xu3] /surname Xu/',
    '許 许 [xu3] /to allow/',
    '# a comment',
];
const build = (lines) => {
    const records = parseCedict(lines.join('\r\n'));
    const charDefaults = buildCharDefaults(records, (char) => NAMES[char] ?? '');
    return { charDefaults, words: buildWordReadings(records, charDefaults) };
};

test('a character has the reading of running text, not that of its name', () => {
    assert.equal(build(LINES).charDefaults.get('了'), 'le5');
    assert.equal(build(LINES).charDefaults.get('前'), 'qian2');
});

test('a character never gets a reading CC-CEDICT does not list for it', () => {
    assert.equal(build(LINES).charDefaults.get('許'), 'xu3');
});

test('a word of two characters stays also where the characters read it right', () => {
    const { words } = build(LINES);
    assert.equal(words.get('前面'), 'qian2 mian4');
    assert.equal(words.get('了解'), 'liao3 jie3');
});

test('characters that only happen to stand side by side are no word', () => {
    assert.equal(build(LINES).words.has('面的'), false);
});

test('a word has the reading running text has most, in both scripts', () => {
    const { words } = build(LINES);
    assert.equal(words.get('當年'), 'dang1 nian2');
    assert.equal(words.get('当年'), 'dang1 nian2');
});

test('a name stays out unless its characters read it wrong, and gives way to a word', () => {
    const { words } = build(LINES);
    assert.equal(words.has('新市'), false);
    assert.equal(words.get('市长'), 'shi4 zhang3');
    assert.equal(words.get('服士'), 'fu2 shi5');
});

test('a longer word stays only where the shorter ones read it wrong', () => {
    const { words } = build(LINES);
    assert.equal(words.has('銀行家'), false);
    assert.equal(words.get('好了面'), 'hao3 liao3 mian4');
    assert.equal(words.has('好了面家'), false);
});

test('a pinned reading CC-CEDICT no longer lists fails the build', () => {
    assert.throws(() => build(['了 了 [liao3] /to finish/']), /了: CC-CEDICT doesn't list le5/);
    assert.throws(() => build(['當年 当年 [dang4 nian2] /that very same year/']), /當年: CC-CEDICT doesn't list dang1 nian2/);
});
