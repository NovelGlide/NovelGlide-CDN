import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    buildScriptCharSets, checkEquivalent, checkTranslationRows, findMainlandTerms, isHantWordAccepted, MAX_ENGLISH_EQUIVALENT_CHARS,
    MAX_EQUIVALENT_CHARS, toMaxEquivalentChars,
    parseTaiwanTerms, readTaiwanTerms,
} from '../lib/english_translation_checks.mjs';

const charSets = buildScriptCharSets([
    { trad: '軟體', simp: '软体' },
    { trad: '後來', simp: '后来' },
    { trad: '皇后', simp: '皇后' },
    { trad: '放棄', simp: '放弃' },
    { trad: '長長', simp: '长' },
]);
const taiwanTerms = parseTaiwanTerms('# c\n軟件\t軟體\n內存\t記憶體\t內存在\n');
const context = { charSets, taiwanTerms };

test('script sets: a character is one script\'s only when the other never uses it', () => {
    assert.ok(charSets.hantOnly.has('軟'));
    assert.ok(charSets.hansOnly.has('软'));
    assert.ok(charSets.hantOnly.has('後'));
    assert.ok(!charSets.hansOnly.has('后'), '后 is also Traditional (皇后)');
    assert.ok(!charSets.hantOnly.has('放'));
    assert.ok(!charSets.hantOnly.has('長'), 'pairs of different lengths are skipped');
});

test('Taiwan terms: a mainland term is found unless it sits in an exception', () => {
    assert.deepEqual(findMainlandTerms('應用軟件', taiwanTerms).map((t) => t.taiwan), ['軟體']);
    assert.deepEqual(findMainlandTerms('內存在其中', taiwanTerms), []);
    assert.deepEqual(findMainlandTerms('內存在、內存', taiwanTerms).map((t) => t.taiwan), ['記憶體']);
    assert.throws(() => parseTaiwanTerms('軟件\n'), /bad line/);
});

test('the committed Taiwan terms file parses', () => {
    assert.ok(readTaiwanTerms().length > 0);
});

test('繁: no Simplified-only character, no mainland term', () => {
    assert.deepEqual(checkEquivalent('en-zh-Hant', '放棄', context), []);
    assert.match(checkEquivalent('en-zh-Hant', '放弃', context).join(), /Simplified-only characters 弃/);
    assert.match(checkEquivalent('en-zh-Hant', '軟件', context).join(), /mainland term 軟件 \(Taiwan: 軟體\)/);
});

test('a Wiktionary 繁 word is taken only when 教育部 lists it and it passes the checks', () => {
    const moeWords = new Set(['放棄', '軟件']);
    assert.equal(isHantWordAccepted('放棄', moeWords, context), true);
    assert.equal(isHantWordAccepted('丟掉', moeWords, context), false);
    assert.equal(isHantWordAccepted('軟件', moeWords, context), false);
});

test('简: no Traditional-only character; 日: length only', () => {
    assert.deepEqual(checkEquivalent('en-zh-Hans', '放弃', context), []);
    assert.match(checkEquivalent('en-zh-Hans', '放棄', context).join(), /Traditional-only characters 棄/);
    assert.deepEqual(checkEquivalent('en-ja', '放棄する', context), []);
    assert.match(checkEquivalent('en-ja', 'あ'.repeat(MAX_EQUIVALENT_CHARS + 1), context).join(), /longer than/);
    assert.deepEqual(checkEquivalent('en-ja', 'あ'.repeat(MAX_EQUIVALENT_CHARS), context), []);
});

test('every failing equivalent of a data file is listed with its row', () => {
    const rows = new Map([
        ['aaaaaaaaaaaa', { headword: 'give up', pos: 'verb', key: 'aaaaaaaaaaaa', equivalents: ['放棄', '丟掉', '放弃'], status: 'draft' }],
    ]);
    assert.deepEqual(checkTranslationRows('en-zh-Hant', rows, context), [
        'en-zh-Hant give up (verb, aaaaaaaaaaaa) "放弃": Simplified-only characters 弃',
    ]);
});

test('an English equivalent may be longer than a Chinese or Japanese one', () => {
    const context = { charSets: { hantOnly: new Set(), hansOnly: new Set() }, taiwanTerms: [] };
    assert.equal(toMaxEquivalentChars('en-ja'), MAX_EQUIVALENT_CHARS);
    assert.equal(toMaxEquivalentChars('zh-Hant-en'), MAX_ENGLISH_EQUIVALENT_CHARS);
    assert.deepEqual(checkEquivalent('zh-Hant-en', 'to have tears in one\'s eyes', context), []);
    assert.match(checkEquivalent('zh-Hant-en', 'a'.repeat(MAX_ENGLISH_EQUIVALENT_CHARS + 1), context).join(), /longer than 40/);
});
