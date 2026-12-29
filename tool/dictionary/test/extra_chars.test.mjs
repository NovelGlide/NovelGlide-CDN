import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { emitExtraChars, EXTRA_CHARS_PATH, parseExtraChars, selectExtraChars } from '../lib/extra_chars.mjs';

const READINGS = new Map([['著', 'ㄓㄨˋ'], ['眾', 'ㄓㄨㄥˋ'], ['傻', 'ㄕㄚˇ'], ['井', 'ㄐㄧㄥˇ'], ['喜', 'ㄒㄧˇ'], ['樵', 'ㄑㄧㄠˊ']]);
const select = (chars, { own = {}, taiwan = {}, exact = {}, loose = {}, whole = {} } = {}) => selectExtraChars({
    chars,
    readings: READINGS,
    variants: new Map([['儍', ['傻']]]),
    listReadings: (char) => own[char] ?? [],
    findTaiwanReading: (char) => taiwan[char] ?? null,
    sources: [
        { listChars: (char) => exact[char] ?? [] },
        { listChars: (char) => loose[char] ?? [], isLoose: true },
        { listChars: (char) => whole[char] ?? [] },
    ],
});

test('a variant has the reading of its standard character, also through another variant', () => {
    const selected = select([...'衆傻儍㑃'], { exact: { 衆: ['眾'], 㑃: ['儍'] }, own: { 衆: ['ㄓㄨㄥ'] } });
    assert.deepEqual([...selected], [
        ['衆', { zhuyin: 'ㄓㄨㄥˋ', standards: ['眾'] }], ['㑃', { zhuyin: 'ㄕㄚˇ', standards: ['傻'] }],
    ]);
});

test('a pair of a loose source counts only when the two share a reading or the character has none', () => {
    const selected = select([...'藮甲㐂'], {
        own: { 藮: ['ㄑㄧㄠˊ'], 甲: ['ㄐㄧㄚˇ'] }, loose: { 藮: ['樵'], 甲: ['樵'], 㐂: ['喜'] },
    });
    assert.deepEqual(selected.get('藮').standards, ['樵']);
    assert.deepEqual(selected.get('甲'), { zhuyin: 'ㄐㄧㄚˇ', standards: [] });
    assert.deepEqual(selected.get('㐂').standards, ['喜']);
});

test('a variant of a variant has the standard characters of that one, whichever comes first', () => {
    const selected = select([...'甲乙丙'], { own: { 甲: ['ㄐㄧㄚˇ'] }, whole: { 甲: ['乙'], 乙: ['丙'] }, exact: { 丙: ['樵'] } });
    assert.deepEqual([...selected].map(([char, { zhuyin, standards }]) => [char, zhuyin, standards]), [
        ['甲', 'ㄑㄧㄠˊ', ['樵']], ['丙', 'ㄑㄧㄠˊ', ['樵']], ['乙', 'ㄑㄧㄠˊ', ['樵']],
    ]);
});

test('a rare character reads as Unihan says for Taiwan when 全字庫 has that reading, else as 全字庫 says first', () => {
    const selected = select([...'甲乙丙丁'], {
        own: { 甲: ['ㄧ', 'ㄦˋ'], 乙: ['ㄧ', 'ㄦˋ'] }, taiwan: { 甲: 'ㄦˋ', 乙: 'ㄙㄢ', 丙: 'ㄙˋ' },
    });
    assert.deepEqual([...selected].map(([char, { zhuyin }]) => char + zhuyin), ['甲ㄦˋ', '乙ㄧ', '丙ㄙˋ']);
});

test('丼 is a character of its own, and a compatibility ideograph is the one it is equivalent to', () => {
    const selected = select(['丼', '\uFA5F', '甲'], { own: { 丼: ['ㄉㄢˇ'] }, exact: { 丼: ['井'], 著: ['傻'] } });
    assert.deepEqual(selected.get('丼'), { zhuyin: 'ㄉㄢˇ', standards: [] });
    assert.deepEqual(selected.get('\uFA5F')?.standards, ['著']);
});

test('the file reads back as written, and another shape is refused', () => {
    const rows = [{ char: '𠮟', zhuyin: 'ㄔˋ', pinyin: 'chi4', mainlandPinyin: '', standards: ['叱', '喝'], english: '' }];
    assert.deepEqual(parseExtraChars(emitExtraChars(rows)), rows);
    assert.throws(() => parseExtraChars('甲\tㄐㄧㄚˇ\n'), /header/);
    assert.throws(() => parseExtraChars(`${emitExtraChars([])}甲\tㄐㄧㄚˇ\n`), /cells/);
});

test('the committed file reads the characters readers reported', () => {
    const byChar = new Map(parseExtraChars(readFileSync(EXTRA_CHARS_PATH, 'utf8')).map((row) => [row.char, row]));
    assert.equal([...'着衆淸𠮟尙㐂圀囦𣐈'].map((char) => byChar.get(char).standards[0]).join(''), '著眾清叱尚喜國淵柿');
    assert.equal(byChar.get('㐖').zhuyin, 'ㄒㄧㄝˊ');
    // 女字 is a woman's name, not the character 女.
    assert.deepEqual(byChar.get('嫬').standards, []);
    // 全字庫 gives a character it has no reading of 某's.
    assert.equal(byChar.has('㐇'), false);
});
