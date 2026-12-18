import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    assignScripts, collapseScriptPairs, createParseStats, dedupeSenses, findJunkKind, joinGlossParts, parseRecord,
} from '../lib/wiktionary_zh.mjs';

const MANDARIN = [{ zh_pron: 'péngyǒu', tags: ['Mandarin'] }];

const buildRecord = (fields) => ({ word: '朋友', lang_code: 'zh', pos: 'noun', sounds: MANDARIN, ...fields });

test('a Mandarin sense of a Han headword is kept, with its old tag', () => {
    const stats = createParseStats();
    const senses = parseRecord(buildRecord({
        senses: [{ glosses: ['同學'] }, { glosses: ['群臣'], tags: ['archaic'] }],
    }), stats);
    assert.deepEqual(senses.map((s) => [s.gloss, s.old]), [['同學', false], ['群臣', true]]);
    assert.equal(stats.kept, 2);
});

test('non-Han headwords, other languages and romanization pages are dropped', () => {
    const stats = createParseStats();
    assert.deepEqual(parseRecord(buildRecord({ word: 'pengyou', senses: [{ glosses: ['x'] }] }), stats), []);
    assert.deepEqual(parseRecord(buildRecord({ lang_code: 'ja', senses: [{ glosses: ['x'] }] }), stats), []);
    assert.deepEqual(parseRecord(buildRecord({ pos: 'romanization', senses: [{ glosses: ['x'] }] }), stats), []);
    assert.equal(stats.nonHanHead, 1);
    assert.equal(stats.nonZhLang, 1);
    assert.equal(stats.romanization, 1);
});

test('a sense tagged with another variety is dropped, unless also tagged Mandarin', () => {
    const stats = createParseStats();
    const senses = parseRecord(buildRecord({
        senses: [
            { glosses: ['粵語義'], tags: ['Cantonese'] },
            { glosses: ['兩者皆是'], tags: ['Cantonese', 'Mandarin'] },
            { glosses: ['閩語義'], raw_tags: ['閩南語'] },
        ],
    }), stats);
    assert.deepEqual(senses.map((s) => s.gloss), ['兩者皆是']);
    assert.equal(stats.topolectSense, 2);
});

test('an entry whose readings include no Mandarin one is dropped', () => {
    const stats = createParseStats();
    const senses = parseRecord(buildRecord({
        sounds: [{ zh_pron: 'pang4 jau5', tags: ['Cantonese'] }],
        senses: [{ glosses: ['朋友'] }],
    }), stats);
    assert.deepEqual(senses, []);
    assert.equal(stats.noMandarinReading, 1);
});

test('junk text is recognised', () => {
    assert.equal(findJunkKind('關於「朋友」的發音和釋義，請見「朋友」。__NOTITLECONVERT__'), 'pointerPage');
    assert.equal(findJunkKind('{{rfdef|zh}}'), 'placeholder');
    assert.equal(findJunkKind('==日語=='), null);
    assert.equal(findJunkKind('====日語===='), 'wikitextDump');
    assert.equal(findJunkKind('有{{l|zh|字}}'), 'templateLeftover');
    assert.equal(findJunkKind('同學'), null);
});

test('gloss parts join from the general to the specific', () => {
    assert.equal(joinGlossParts(['動物。', '貓科']), '動物：貓科');
    assert.equal(joinGlossParts(['同學']), '同學');
});

test('a Traditional page takes its Simplified form from its forms, else from t2s', () => {
    const senses = [
        { word: '圖書館', simpForms: [], tradForms: [] },
        { word: '乾', simpForms: ['干'], tradForms: [] },
    ];
    assignScripts(senses, new Map([['圖書館', '图书馆'], ['乾', '干']]), []);
    assert.deepEqual(senses.map((s) => [s.trad, s.simp]), [[['圖書館'], ['图书馆']], [['乾'], ['干']]]);
});

test('a Simplified page takes its Traditional form from its forms, else from CC-CEDICT, never s2t', () => {
    const senses = [
        { word: '发', simpForms: [], tradForms: ['發', '髮'] },
        { word: '台风', simpForms: [], tradForms: [] },
        { word: '咖啡', simpForms: [], tradForms: [] },
    ];
    const cedict = [{ trad: '颱風', simp: '台风' }, { trad: '咖啡', simp: '咖啡' }];
    assignScripts(senses, new Map([['发', '发'], ['台风', '台风'], ['咖啡', '咖啡']]), cedict);
    assert.deepEqual(senses.map((s) => [s.trad, s.simp]), [
        [['發', '髮'], ['发']],
        [['颱風'], ['台风']],
        [['咖啡'], ['咖啡']],
    ]);
});

test('the same headword and definition, punctuation aside, is one sense', () => {
    const unique = dedupeSenses([
        { trad: ['朋友'], hans: '同学。' },
        { trad: ['朋友'], hans: '同学' },
        { trad: ['朋儕'], hans: '同学' },
    ]);
    assert.equal(unique.length, 2);
});

test('a Traditional／Simplified pair that t2s made equal is written once', () => {
    assert.equal(collapseScriptPairs('化学／化学 (huàxué)的简称'), '化学 (huàxué)的简称');
    assert.equal(collapseScriptPairs('甲／乙'), '甲／乙');
});
