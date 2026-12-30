import assert from 'node:assert/strict';
import { test } from 'node:test';

import { findMissingSenses, toMoePackWords, toPosLabel } from '../lib/moe_pack_words.mjs';

const WORDS = [{
    headword: '書', zhuyin: 'ㄕㄨ', pinyin: 'shū',
    senses: [
        { key: 'aaaaaaaaaaaa', pos: '名', definition: '裝訂成冊的著作。', examples: ['一本書'] },
        { key: 'bbbbbbbbbbbb', pos: '', definition: '寫字。', examples: [] },
    ],
}];
const EN_ROWS = new Map([
    ['aaaaaaaaaaaa', { pos: '名', equivalents: ['book'], definition: 'A bound written work.' }],
    ['bbbbbbbbbbbb', { pos: '動', equivalents: ['to write'], definition: 'To write characters.' }],
]);

test('part-of-speech labels follow the gloss language', () => {
    assert.equal(toPosLabel('zh-Hant', '名'), '名詞');
    assert.equal(toPosLabel('zh-Hans', '動'), '动词');
    assert.equal(toPosLabel('en', '量'), 'classifier');
    assert.equal(toPosLabel('ja', '連'), '接続詞');
    assert.equal(toPosLabel('en', ''), '');
    assert.throws(() => toPosLabel('fr', '名'), /fr/);
});

test('繁→繁 shows the 教育部 senses, taking the English rows\' part of speech', () => {
    const [word] = toMoePackWords({ words: WORDS, glossLang: 'zh-Hant', posRows: EN_ROWS, rows: new Map() });
    assert.deepEqual(word.readings, [{ kind: 'zhuyin', text: 'ㄕㄨ' }, { kind: 'pinyin', text: 'shū' }]);
    assert.deepEqual(word.senses, [
        { pos: '名詞', definition: '裝訂成冊的著作。', examples: ['一本書'], key: 'aaaaaaaaaaaa' },
        { pos: '動詞', definition: '寫字。', examples: [], key: 'bbbbbbbbbbbb' },
    ]);
});

test('a longer text from 重編本 is what 繁→繁 shows, and its examples are in every pack', () => {
    const definitions = new Map([['bbbbbbbbbbbb', '寫字。如：「大書特書」。']]);
    const [hant] = toMoePackWords({ words: WORDS, glossLang: 'zh-Hant', posRows: EN_ROWS, rows: new Map(), definitions });
    assert.deepEqual(hant.senses.map(({ definition }) => definition), ['裝訂成冊的著作。', '寫字。']);
    assert.deepEqual(hant.senses[1].examples, ['大書特書']);
    const [en] = toMoePackWords({ words: WORDS, glossLang: 'en', posRows: EN_ROWS, rows: EN_ROWS, definitions });
    assert.equal(en.senses[1].definition, 'To write characters.');
    assert.deepEqual(en.senses[1].examples, ['大書特書']);
});

test('繁→英 shows the same senses, translated, with the Chinese examples', () => {
    const [word] = toMoePackWords({ words: WORDS, glossLang: 'en', posRows: EN_ROWS, rows: EN_ROWS });
    assert.deepEqual(word.senses[0], {
        pos: 'noun', definition: 'A bound written work.', examples: ['一本書'], key: 'aaaaaaaaaaaa', translation: ['book'],
    });
    assert.equal(word.senses[1].pos, 'verb');
});

test('a translated pack needs every sense\'s row', () => {
    const partial = new Map([...EN_ROWS].slice(0, 1));
    assert.deepEqual(findMissingSenses(WORDS, partial), [{ headword: '書', key: 'bbbbbbbbbbbb' }]);
    assert.deepEqual(findMissingSenses(WORDS, EN_ROWS), []);
    assert.throws(() => toMoePackWords({ words: WORDS, glossLang: 'ja', posRows: EN_ROWS, rows: partial }), /bbbbbbbbbbbb/);
});

const IDIOM = [{
    headword: '朝三暮四', zhuyin: 'ㄓㄠ ㄙㄢ ㄇㄨˋ ㄙˋ', pinyin: 'zhāo sān mù sì',
    senses: [{ key: 'cccccccccccc', pos: '', definition: '比喻反覆無常。', allusion: '莊子的寓言。', examples: ['他老是朝三暮四。'] }],
}];
const IDIOM_ROWS = new Map([['cccccccccccc', { pos: '形', equivalents: ['fickle'], definition: 'Changeable.' }]]);

test('an idiom\'s allusion follows its definition as a paragraph headed in the gloss language', () => {
    const [zh] = toMoePackWords({ words: IDIOM, glossLang: 'zh-Hant', posRows: IDIOM_ROWS, rows: new Map() });
    assert.equal(zh.senses[0].definition, '比喻反覆無常。\n\n典故：莊子的寓言。');
    assert.equal(zh.senses[0].pos, '形容詞');
    const allusions = new Map([['cccccccccccc', 'A fable of Zhuangzi.']]);
    const [en] = toMoePackWords({ words: IDIOM, glossLang: 'en', posRows: IDIOM_ROWS, rows: IDIOM_ROWS, allusions });
    assert.equal(en.senses[0].definition, 'Changeable.\n\nOrigin: A fable of Zhuangzi.');
    assert.deepEqual(en.senses[0].examples, ['他老是朝三暮四。']);
    const [ja] = toMoePackWords({
        words: IDIOM, glossLang: 'ja', posRows: IDIOM_ROWS, rows: IDIOM_ROWS, allusions: new Map([['cccccccccccc', '荘子の寓話。']]),
    });
    assert.equal(ja.senses[0].definition, 'Changeable.\n\n由来：荘子の寓話。');
});

test('an idiom with no allusion shows its definition alone', () => {
    const words = [{ ...IDIOM[0], senses: [{ ...IDIOM[0].senses[0], allusion: '' }] }];
    const [en] = toMoePackWords({ words, glossLang: 'en', posRows: IDIOM_ROWS, rows: IDIOM_ROWS });
    assert.equal(en.senses[0].definition, 'Changeable.');
});

test('a translated pack refuses an idiom whose allusion has no translation', () => {
    assert.throws(
        () => toMoePackWords({ words: IDIOM, glossLang: 'en', posRows: IDIOM_ROWS, rows: IDIOM_ROWS }),
        /no translated allusion of 朝三暮四/,
    );
    assert.deepEqual(findMissingSenses(IDIOM, IDIOM_ROWS), [{ headword: '朝三暮四', key: 'cccccccccccc' }]);
    assert.deepEqual(findMissingSenses(IDIOM, IDIOM_ROWS, new Map([['cccccccccccc', 'A fable.']])), []);
});
