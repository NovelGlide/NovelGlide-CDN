import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    findMainWord, listEntryWords, listRankedWords, parseFrequencyList, parseJmdictEntries,
} from '../lib/jmdict_senses.mjs';

const toElements = (name, texts) => texts.map((text) => `<${name}>${text}</${name}>`).join('\n');
const toSense = ({ pos = [], gloss, ...rest }) => `<sense>
${toElements('pos', pos.map((code) => `&${code};`))}
${Object.entries(rest).map(([name, texts]) => toElements(name, texts)).join('\n')}
${toElements('gloss', gloss)}
</sense>`;
const toKanji = (text, extra = '') => `<k_ele>\n<keb>${text}</keb>\n${extra}</k_ele>`;
const toKana = (text, extra = '') => `<r_ele>\n<reb>${text}</reb>\n${extra}</r_ele>`;
const toEntry = (seq, forms, senses) => `<entry>\n<ent_seq>${seq}</ent_seq>\n${forms.join('\n')}\n${
    senses.map(toSense).join('\n')}\n</entry>`;
const parseOne = (...args) => parseJmdictEntries(toEntry(...args))[0];
const NO_FREQUENCY = new Map();

test('an entry keeps its forms, their marks and its senses', () => {
    const entry = parseOne(1, [
        toKanji('橋', '<ke_pri>nf02</ke_pri>\n'), toKana('はし', '<re_pri>ichi1</re_pri>\n'),
    ], [{ pos: ['n'], misc: ['&arch;'], s_inf: ['a &amp; b'], gloss: ['bridge', 'span'] }]);
    assert.equal(entry.seq, '1');
    assert.deepEqual(entry.kanji, [{ text: '橋', info: [], priorities: ['nf02'] }]);
    assert.deepEqual(entry.kana[0].priorities, ['ichi1']);
    const [{ key, ...sense }] = entry.senses;
    assert.match(key, /^[0-9a-f]{12}$/);
    assert.deepEqual(sense, {
        pos: ['n'], glosses: ['bridge', 'span'], notes: ['a & b'], tags: ['arch'], onlyKanji: [], onlyKana: [],
    });
});

test('a sense with no part of speech has the one before it', () => {
    const { senses } = parseOne(1, [toKana('あ')], [{ pos: ['n', 'vs'], gloss: ['a'] }, { gloss: ['b'] }]);
    assert.deepEqual(senses[1].pos, ['n', 'vs']);
});

test('a key names the entry and its glosses, and tells two equal senses apart', () => {
    const read = (seq, ...glosses) => parseOne(seq, [toKana('あ')], glosses.map((gloss) => ({ gloss: [gloss] })))
        .senses.map((sense) => sense.key);
    const [first, second] = read(1, 'a', 'a');
    assert.notEqual(first, second);
    assert.deepEqual(read(1, 'new', 'a'), [read(1, 'new')[0], first]);
    assert.notEqual(read(2, 'a')[0], first);
});

test('each kanji form is a word with the readings and senses it may have', () => {
    const entry = parseOne(1, [
        toKanji('降り'), toKanji('下り'), toKana('おり'), toKana('ふり', '<re_restr>降り</re_restr>\n'),
    ], [{ stagk: ['下り'], gloss: ['descent'] }, { stagr: ['ふり'], gloss: ['rainfall'] }]);
    assert.deepEqual(listEntryWords(entry).map(({ headword, readings, senses }) => [
        headword, readings, senses.map((sense) => sense.glosses[0]),
    ]), [
        ['降り', ['おり', 'ふり'], ['rainfall']],
        ['下り', ['おり'], ['descent']],
    ]);
});

test('a kana form is a word when it has no kanji, stands alone, or is the usual way to write a sense', () => {
    const listHeadwords = (...args) => listEntryWords(parseOne(...args))
        .map(({ headword, senses }) => `${headword} ${senses.length}`);
    const senses = [{ misc: ['&uk;'], gloss: ['thanks'] }, { gloss: ['welcome'] }];
    assert.deepEqual(listHeadwords(1, [toKana('コンピューター')], senses), ['コンピューター 2']);
    assert.deepEqual(listHeadwords(1, [toKanji('有難う'), toKana('ありがとう')], senses), ['有難う 2', 'ありがとう 1']);
    assert.deepEqual(listHeadwords(1, [toKanji('亜'), toKana('あ'), toKana('ア', '<re_nokanji/>\n')], [{ gloss: ['a'] }]),
        ['亜 1', 'ア 1']);
});

test('words are ranked by JMdict\'s marks first, then by the frequency list', () => {
    const entries = parseJmdictEntries([
        toEntry(1, [toKanji('家'), toKana('や')], [{ gloss: ['shop'] }]),
        toEntry(2, [toKanji('家', '<ke_pri>nf01</ke_pri>\n'), toKana('いえ')], [{ gloss: ['house'] }]),
        toEntry(3, [toKanji('猫'), toKana('ねこ')], [{ gloss: ['cat'] }]),
        toEntry(4, [toKanji('瑪瑙'), toKana('めのう')], [{ gloss: ['agate'] }]),
        toEntry(5, [toKanji('家', '<ke_inf>&sK;</ke_inf>\n'), toKana('うち')], [{ gloss: ['home'] }]),
    ].join('\n'));
    assert.deepEqual(listRankedWords(entries, parseFrequencyList('家 90\n猫 80\n')).map((word) => word.readings[0]),
        ['いえ', 'や', 'ねこ', 'めのう', 'うち']);
});

test('of two words as common, the one whose entry lists the form earlier comes first', () => {
    const entries = [
        parseOne(1, [toKanji('元'), toKanji('本'), toKana('もと')], [{ gloss: ['origin'] }]),
        parseOne(2, [toKanji('本'), toKana('ほん')], [{ gloss: ['book'] }]),
    ];
    const words = listRankedWords(entries, parseFrequencyList('本 90\n')).filter((word) => word.headword === '本');
    assert.deepEqual(words.map((word) => word.readings[0]), ['ほん', 'もと']);
});

test('the main word is the common form, or the kana when the first sense is usually written so', () => {
    const forms = [toKanji('有難う'), toKana('ありがとう')];
    const find = (sense, frequency) => findMainWord(parseOne(1, forms, [sense]), frequency).headword;
    assert.equal(find({ misc: ['&uk;'], gloss: ['thanks'] }, NO_FREQUENCY), 'ありがとう');
    assert.equal(find({ gloss: ['thanks'] }, NO_FREQUENCY), '有難う');
    const searchOnly = parseOne(1, [toKanji('嗚呼', '<ke_inf>&sK;</ke_inf>\n'), toKana('ああ')], [{ misc: ['&uk;'], gloss: ['ah'] }]);
    assert.equal(findMainWord(searchOnly, NO_FREQUENCY).headword, 'ああ');
});
