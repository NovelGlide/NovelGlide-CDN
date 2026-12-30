import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readHansFile } from '../lib/hans_senses.mjs';
import { readMoeTranslationFile } from '../lib/moe_translations.mjs';
import { parseOwnWords, readOwnWords } from '../lib/own_senses.mjs';

const HEADER = 'headword\tzhuyin\tpinyin\tpos\tdefinition\texample';
const ROW = '打折\tㄉㄚˇ ㄕㄜˊ\tdǎ shé\t動\t打斷。\t腿都打折了。';

test('the rows of one headword and reading are one word', () => {
    const [word, ...others] = parseOwnWords(`${HEADER}\n# a note\n${ROW}\n${ROW.replace('打斷。', '打裂。')}\n`);
    assert.deepEqual(others, []);
    assert.deepEqual([word.headword, word.zhuyin, word.pinyin], ['打折', 'ㄉㄚˇ ㄕㄜˊ', 'dǎ shé']);
    assert.deepEqual(word.senses.map(({ definition }) => definition), ['打斷。', '打裂。']);
    assert.deepEqual(word.senses[0].examples, ['腿都打折了。']);
    assert.notEqual(word.senses[0].key, word.senses[1].key);
});

test('a bad header or row stops the build', () => {
    assert.throws(() => parseOwnWords(ROW), /header/);
    assert.throws(() => parseOwnWords(`${HEADER}\n${ROW}\textra`), /7 cells/);
    assert.throws(() => parseOwnWords(`${HEADER}\n${ROW.replace('打斷。', '')}`), /"definition" is empty/);
    assert.throws(() => parseOwnWords(`${HEADER}\n${ROW.replace('動', '詞')}`), /part of speech/);
    assert.throws(() => parseOwnWords(`${HEADER}\n${ROW.replace('都打折', '都斷')}`), /does not hold/);
});

test('every sense of the shipped file is written in English, Japanese and Simplified Chinese', () => {
    const files = [readMoeTranslationFile('zh-Hant-en'), readMoeTranslationFile('zh-Hant-ja'), readHansFile()];
    for (const { key } of readOwnWords().flatMap((word) => word.senses)) {
        assert.ok(files.every((rows) => rows.has(key)), key);
    }
});
