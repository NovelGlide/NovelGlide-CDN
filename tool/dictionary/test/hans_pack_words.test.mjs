import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    buildSimplifier, findMissingHansSenses, findUntranslatedHansSenses, groupHansWords, toHansPackWords,
    toTranslatedHansPackWords,
} from '../lib/hans_pack_words.mjs';

const CEDICT = [
    { trad: '番茄', simp: '番茄' }, { trad: '軟體', simp: '软体' }, { trad: '體', simp: '体' }, { trad: '貓', simp: '猫' },
    { trad: '避重就輕', simp: '避重就轻' }, { trad: '自暴自棄', simp: '自暴自弃' }, { trad: '軟', simp: '软' },
];
const simplify = buildSimplifier(CEDICT);

const toWord = (headword, ...senses) => ({ headword, senses: senses.map((s) => ({ pos: '', ...s })) });
const toRow = (headword, reading, definition, status = 'draft') => ({
    headword, reading, definition, example: `例句有${headword}。`, status,
});
const DROPPED = toRow('', '', '', 'dropped');

const WORDS = [
    toWord('西紅柿', { key: 'k1' }),
    toWord('番茄', { key: 'k2' }, { key: 'k3' }),
    toWord('軟體', { key: 'k4' }),
    toWord('里長伯', { key: 'k5' }),
    toWord('自暴自棄', { key: 'k6', allusion: '典故' }),
];
const HANS_ROWS = new Map([
    ['k1', toRow('番茄', 'Fan1 qie2', '一种蔬菜。')],
    ['k2', toRow('番茄', 'fan1 qie2', '一种红色果实。')],
    ['k3', toRow('番茄', 'fan1 qie2', '结番茄的植物。')],
    ['k4', toRow('软件', 'ruan3 jian4', '计算机程序。')],
    ['k5', DROPPED],
    ['k6', toRow('自暴自弃', 'zi4 bao4 zi4 qi4', '自己看不起自己。')],
]);
const ORIGINS = new Map([['k6', '出自《孟子》。']]);
const POS_ROWS = new Map([['k2', { pos: '名' }], ['k6', { pos: '動' }]]);

const group = (words = WORDS, hansRows = HANS_ROWS) => groupHansWords({ words, hansRows, posRows: POS_ROWS, simplify });

test('a word is simplified as CC-CEDICT pairs it, else character by character', () => {
    assert.equal(simplify('避重就輕'), '避重就轻');
    assert.equal(simplify('貓體'), '猫体');
    assert.equal(simplify('山'), '山');
});

test('every sense needs a row, and a kept idiom with an origin needs ours', () => {
    assert.deepEqual(findMissingHansSenses(WORDS, HANS_ROWS, ORIGINS), []);
    assert.deepEqual(findMissingHansSenses(WORDS, HANS_ROWS, new Map()), [{ headword: '自暴自棄', key: 'k6' }]);
    const partial = new Map([...HANS_ROWS].filter(([key]) => key !== 'k3'));
    assert.deepEqual(findMissingHansSenses(WORDS, partial, ORIGINS), [{ headword: '番茄', key: 'k3' }]);
});

test('a dropped idiom needs neither an origin nor a translation', () => {
    const rows = new Map([...HANS_ROWS, ['k6', DROPPED]]);
    assert.deepEqual(findMissingHansSenses(WORDS, rows, new Map()), []);
    const translated = new Map(['k1', 'k2', 'k3', 'k4'].map((key) => [key, {}]));
    assert.deepEqual(findUntranslatedHansSenses(WORDS, rows, translated, new Map()), []);
    assert.deepEqual(findUntranslatedHansSenses(WORDS, HANS_ROWS, translated, new Map()), [{ headword: '自暴自棄', key: 'k6' }]);
});

test('words with one mainland headword become one word, its own senses first, and a dropped sense goes', () => {
    const groups = group();
    assert.deepEqual(groups.map((g) => [g.headword, g.reading, g.senses.map((s) => s.key)]), [
        ['番茄', 'fan1 qie2', ['k2', 'k3', 'k1']],
        ['软件', 'ruan3 jian4', ['k4']],
        ['自暴自弃', 'zi4 bao4 zi4 qi4', ['k6']],
    ]);
});

test('two readings of one headword stay two words', () => {
    const words = [toWord('行', { key: 'a' }), toWord('行', { key: 'b' })];
    const rows = new Map([['a', toRow('行', 'xing2', '走。')], ['b', toRow('行', 'hang2', '行列。')]]);
    assert.deepEqual(group(words, rows).map((g) => g.reading), ['xing2', 'hang2']);
});

test('简→简 shows our definition, example and origin with 简 labels', () => {
    const words = toHansPackWords(group(), ORIGINS);
    assert.deepEqual(words[0].readings, [{ kind: 'pinyin', text: 'fān qié' }]);
    assert.deepEqual(words[0].senses[0], {
        pos: '名词', definition: '一种红色果实。', examples: ['例句有番茄。'], key: 'k2',
    });
    assert.equal(words[2].senses[0].definition, '自己看不起自己。\n\n典故：出自《孟子》。');
});

const translate = (glossLang, definitions, allusions = new Map([['k6', 'From the Mencius, as in 自暴自棄.']])) => {
    const rows = new Map(Object.entries(definitions).map(([key, definition]) => [key, { definition, equivalents: [`=${key}`] }]));
    const words = toTranslatedHansPackWords({
        groups: group(), glossLang, words: WORDS, hansRows: HANS_ROWS, rows, allusions, simplify,
    });
    return new Map(words.flatMap((word) => word.senses.map((sense) => [sense.key, sense])));
};

test('简→英 takes the 繁→英 row of the sense, with our example', () => {
    const senses = translate('en', { k1: 'A.', k2: 'A red fruit.', k3: 'C.', k4: 'D.', k5: 'E.', k6: 'F.' });
    assert.deepEqual(senses.get('k2'), {
        pos: 'noun', definition: 'A red fruit.', examples: ['例句有番茄。'], key: 'k2', translation: ['=k2'],
    });
    assert.equal(senses.get('k6').definition, 'F.\n\nOrigin: From the Mencius, as in 自暴自弃.');
});

test('a word the translation names is given as the 简 packs have it', () => {
    const en = translate('en', { k1: 'A.', k2: 'See 軟體.', k3: 'Unlike 避重就輕, plain.', k4: 'D.', k5: 'E.', k6: 'F.' });
    assert.equal(en.get('k2').definition, 'See 软件.');
    assert.equal(en.get('k3').definition, 'Unlike 避重就轻, plain.');
    const ja = translate('ja', { k1: 'あ。', k2: '「軟體」を参照。', k3: '軟體のこと。', k4: 'え。', k5: 'お。', k6: 'か。' });
    assert.equal(ja.get('k2').definition, '「软件」を参照。');
    assert.equal(ja.get('k3').definition, '軟體のこと。');
});

test('a pointer to its own word, or to a word the packs left out, gives that word\'s text', () => {
    const en = translate('en', { k1: 'See 番茄.', k2: 'A red fruit.', k3: 'C.', k4: 'See 里長伯.', k5: 'A ward chief.', k6: 'F.' });
    assert.equal(en.get('k1').definition, 'A red fruit.');
    assert.equal(en.get('k4').definition, 'A ward chief.');
});

test('pointers that loop still end', () => {
    const en = translate('en', { k1: 'See 番茄.', k2: 'See 西紅柿.', k3: 'C.', k4: 'D.', k5: 'E.', k6: 'F.' });
    assert.equal(en.get('k1').definition, 'See 番茄.');
});
