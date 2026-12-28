import assert from 'node:assert/strict';
import { test } from 'node:test';

import { listReferenceForms, listRevisedPackWords, readRevisedWords, splitRevisedSenses } from '../lib/moe_revised.mjs';

const HEADER = ['字詞名', '注音一式', '漢語拼音', '釋義'];
const readRows = (...rows) => readRevisedWords([HEADER, ...rows]);

const REVISED = readRows(
    ['窵', 'ㄉㄧㄠˋ', 'diào', '參見「窵遠」條。'],
    ['窵遠', 'ㄉㄧㄠˋ ㄩㄢˇ', 'diào yuǎn', '遠隔。《警世通言》：「山東王尚書窵遠無干。」'],
    ['玻', 'ㄅㄛ', 'bō', '參見「玻璃」條。'],
    ['鈔', 'ㄔㄠ', 'chāo', '[名]\n1.紙幣。\n[動]\n1.掠取。\n2.謄寫。'],
    ['書房', 'ㄕㄨ ㄈㄤˊ', 'shū fáng', '讀書的房間。如：「他在書房。」'],
);
const MOE = [
    { headword: '玻', senses: [{ definition: '→玻璃' }] },
    { headword: '玻璃', senses: [{ definition: '一種透明的材料。' }] },
    { headword: '鈔', senses: [{ definition: '紙幣。' }, { definition: '選錄而編成的書。' }] },
    { headword: '書房', senses: [{ definition: '讀書的房間。' }] },
];
const findKey = (headword, at = 0) => REVISED.find((word) => word.headword === headword).senses[at].key;

test('a cell gives its senses in order, each with the part of speech of its group', () => {
    assert.deepEqual(splitRevisedSenses('[名]_x000D_\n1.草。《莊子》：「麋鹿食薦。」_x000D_\n2.蓆。\n[動]喘氣。\n[代、介]\n之於。'), [
        { pos: '名', definition: '草。《莊子》：「麋鹿食薦。」' },
        { pos: '名', definition: '蓆。' },
        { pos: '動', definition: '喘氣。' },
        { pos: '代', definition: '之於。' },
    ]);
    assert.deepEqual(splitRevisedSenses('[嘆]\n喂！'), [{ pos: '歎', definition: '喂！' }]);
});

test('a line with no number stays with the sense before it, and a pictured character becomes □', () => {
    assert.deepEqual(splitRevisedSenses('1.多。\n（口語讀成陽平。）\n2.&91dd._104_0.gif;氏。'), [
        { pos: '', definition: '多。 （口語讀成陽平。）' },
        { pos: '', definition: '□氏。' },
    ]);
});

test('rows that explain nothing, or that no tap can reach, are left out', () => {
    const words = readRows(
        ['儍', '', '', '「傻」的異體字。'],
        ['机', '', '', '「几」、「機」的異體字。'],
        ['鈔', 'ㄔㄠˋ', 'chào', '(一)之又音。'],
        ['空', 'ㄎㄨㄥ', 'kōng', null],
        ['百尺竿頭，更進一步', '', '', '比喻努力。'],
        ['巴基斯坦伊斯蘭共和國', '', '', '國名。'],
        ['\u{F4033}', 'ㄅㄛ', 'bō', '無法顯示的字。'],
        ['薦頭', 'ㄐㄧㄢˋ ˙ㄊㄡ', 'jiàn tou', '介紹傭工的人。'],
    );
    assert.deepEqual(words.map((word) => word.headword), ['薦頭']);
    assert.equal(words[0].zhuyin, 'ㄐㄧㄢˋ ˙ㄊㄡ');
    assert.throws(() => readRevisedWords([['字詞名']]), /注音一式/);
});

test('繁→繁 has every word as a supplement, but not one 簡編本 says the same of', () => {
    const words = listRevisedPackWords({ words: REVISED, baseWords: MOE, glossLang: 'zh-Hant' });
    assert.deepEqual(words.map((word) => word.headword), ['窵', '窵遠', '鈔']);
    assert.ok(words.every((word) => word.isSupplement));
    assert.deepEqual(words[2].senses.map((sense) => [sense.pos, sense.definition]), [
        ['名詞', '紙幣。'], ['動詞', '掠取。'], ['動詞', '謄寫。'],
    ]);
});

test('繁→英 and 繁→日 have a word once every sense is written, and say what a reference points to', () => {
    const listHeadwords = (rows, glossLang = 'en') => listRevisedPackWords({
        words: REVISED, baseWords: MOE, glossLang, rows, posRows: rows,
    });
    const toRow = (definition) => ({ pos: '動', equivalents: [definition], definition });
    assert.deepEqual(listHeadwords(new Map([[findKey('鈔'), toRow('money')]])), []);

    const rows = new Map([[findKey('窵遠'), toRow('far away')]]);
    const [reference, word] = listHeadwords(rows);
    assert.equal(reference.headword, '窵');
    assert.deepEqual(reference.senses.map((sense) => sense.definition), ['See 窵遠.']);
    assert.equal(word.headword, '窵遠');
    assert.equal(word.senses[0].pos, 'verb');
    assert.ok(word.isSupplement);
    assert.equal(listHeadwords(rows, 'ja')[0].senses[0].definition, '「窵遠」を参照。');
});

test('a character that every dictionary only refers elsewhere leads to that word, if the pack has it', () => {
    const packWords = [...REVISED, ...MOE];
    const listForms = (words, pack = packWords) => listReferenceForms({ words, moeWords: MOE, packWords: pack });
    assert.deepEqual(listForms(REVISED), [{ form: '窵', lemma: '窵遠' }, { form: '玻', lemma: '玻璃' }]);
    assert.deepEqual(listForms(REVISED, MOE), [{ form: '玻', lemma: '玻璃' }]);
    // 鈔 says more of itself in 簡編本.
    assert.deepEqual(listForms(readRows(['鈔', 'ㄔㄠ', 'chāo', '參見「玻璃」條。'])), []);
});

test('a character that refers to several words leads to each of them, if the pack has them all', () => {
    const words = readRows(['玻', 'ㄅㄛ', 'bō', '參見「玻璃」、「窵遠」等條。']);
    const listForms = (packWords) => listReferenceForms({ words, moeWords: MOE, packWords });
    assert.deepEqual(listForms([...REVISED, ...MOE]), [
        { form: '玻', lemma: '玻璃' }, { form: '玻', lemma: '窵遠' },
    ]);
    assert.deepEqual(listForms(MOE), []);

    const [reference] = listRevisedPackWords({
        words: readRows(['娉', 'ㄆㄧㄥ', 'pīng', '參見「玻璃」、「書房」條。']), baseWords: MOE, glossLang: 'en',
    });
    assert.equal(reference.senses[0].definition, 'See 玻璃, 書房.');
});
