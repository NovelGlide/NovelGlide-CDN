import assert from 'node:assert/strict';
import { test } from 'node:test';

import { emitExtraMaps } from '../build_extra_maps.mjs';

const row = (char, zhuyin, standards = '', mainlandPinyin = '') => ({
    char, zhuyin, pinyin: '', mainlandPinyin, standards: [...standards], english: '',
});
const readLines = (file) => emitExtraMaps([
    row('㐖', 'ㄒㄧㄝˊ', '', 'xie2'), row('着', '˙ㄓㄜ', '著'), row('录', 'ㄌㄨˋ', '錄彔'), row('𠮟', 'ㄔˋ', '叱'), row('乙', '', '', 'yi3'),
    row('\uFA6C', 'ㄏㄨㄟ', '𤋮'),
]).get(file).split('\n').filter((line) => line !== '' && !line.startsWith('#'));

test('a variant is in the variant map only, unless it or its standard takes two UTF-16 units', () => {
    assert.deepEqual(readLines('taiwan_extra_variant_map.txt'), ['着\t著', '录\t錄\t彔']);
    assert.deepEqual(readLines('taiwan_extra_reading_map.txt'), ['㐖\tㄒㄧㄝˊ', '𠮟\tㄔˋ', '\uFA6C\tㄏㄨㄟ']);
});

test('the mainland map has the characters that lack a mainland reading', () => {
    assert.deepEqual(readLines('pinyin_extra_reading_map.txt'), ['㐖\txie2', '乙\tyi3']);
});
