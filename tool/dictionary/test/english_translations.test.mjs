import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    MAX_EQUIVALENTS, parseTranslationFile, pickEquivalents, readTranslationFile, readWiktionaryEquivalents, toSenseKey,
    TRANSLATION_HEADER, TRANSLATION_PAIRS,
} from '../lib/english_translations.mjs';

const HEADER = TRANSLATION_HEADER.join('\t');
const KEY = toSenseKey('give up', 'verb', 'To stop trying.');
const row = (...cells) => cells.join('\t');

test('a sense key is 12 hex digits of its headword, part of speech and definition', () => {
    assert.match(KEY, /^[0-9a-f]{12}$/);
    assert.equal(toSenseKey('give up', 'verb', 'To stop trying.'), KEY);
    assert.notEqual(toSenseKey('give up', 'verb', 'To stop trying!'), KEY);
    assert.notEqual(toSenseKey('give up', 'noun', 'To stop trying.'), KEY);
});

test('a data file is read into rows by key, comments skipped, equivalents split on 、', () => {
    const rows = parseTranslationFile([
        '# comment',
        HEADER,
        row('give up', 'verb', KEY, '諦める、断念する', 'model:claude-opus-5-5', 'draft'),
    ].join('\n'), 'x.tsv');
    assert.deepEqual(rows.get(KEY), {
        headword: 'give up', pos: 'verb', key: KEY, equivalents: ['諦める', '断念する'], source: 'model:claude-opus-5-5', status: 'draft',
    });
});

test('a mistake in a data file fails, naming the file and row', () => {
    const bad = (line) => () => parseTranslationFile(`${HEADER}\n${line}`, 'x.tsv');
    assert.throws(() => parseTranslationFile('headword\tpos', 'x.tsv'), /header/);
    assert.throws(bad(row('go', 'verb', KEY, 'x', 'wiktionary')), /x\.tsv row 1: 5 cells/);
    assert.throws(bad(row('go', 'verb', 'nothex', 'x', 'wiktionary', 'draft')), /not 12 hex/);
    assert.throws(bad(row('go', 'verb', KEY, 'x', 'somewhere', 'draft')), /unknown source/);
    assert.throws(bad(row('go', 'verb', KEY, 'x', 'model:', 'draft')), /unknown source/);
    assert.throws(bad(row('go', 'verb', KEY, 'x', 'wiktionary', 'done')), /unknown status/);
    assert.throws(bad(row('go', 'verb', KEY, '、', 'wiktionary', 'draft')), /0 equivalents/);
    assert.throws(bad(row('go', 'verb', KEY, Array(MAX_EQUIVALENTS + 1).fill('a').join('、'), 'wiktionary', 'draft')), /4 equivalents/);
    assert.throws(() => parseTranslationFile([HEADER, row('go', 'verb', KEY, 'a', 'wiktionary', 'draft'), row('go', 'verb', KEY, 'b', 'wiktionary', 'draft')].join('\n'), 'x.tsv'), /given twice/);
});

test('the committed data files parse', () => {
    for (const pair of TRANSLATION_PAIRS) {
        assert.ok(readTranslationFile(pair) instanceof Map, pair);
    }
});

test('Wiktionary equivalents: Japanese, Mandarin split into 繁 and 简, Taiwan and mainland tags', () => {
    const found = readWiktionaryEquivalents({
        translations: [
            { lang_code: 'ja', word: '諦める' },
            { lang_code: 'ja', word: '諦める' },
            { lang_code: 'cmn', word: '放棄 /放弃' },
            { lang_code: 'cmn', word: '軟體', tags: ['Taiwan'] },
            { lang_code: 'cmn', word: '軟件 /软件', tags: ['Mainland-China'] },
            { lang_code: 'cmn', word: '' },
            { lang_code: 'fr', word: 'abandonner' },
        ],
    });
    assert.deepEqual(found, {
        ja: ['諦める'],
        zhHant: ['放棄', '軟體'],
        zhHans: ['放弃', '軟體', '软件'],
        zhTaiwan: ['軟體'],
    });
    assert.deepEqual(readWiktionaryEquivalents({}), { ja: [], zhHant: [], zhHans: [], zhTaiwan: [] });
});

test('at most three equivalents are kept per language', () => {
    const found = readWiktionaryEquivalents({ translations: ['a', 'b', 'c', 'd'].map((word) => ({ lang_code: 'ja', word })) });
    assert.deepEqual(found.ja, ['a', 'b', 'c']);
});

test('our own row wins over Wiktionary; 繁 takes Taiwan-tagged first, else only accepted words', () => {
    const wiktionary = { ja: ['手放す'], zhHant: ['放棄', '丟掉'], zhHans: ['放弃'], zhTaiwan: [] };
    const sense = { key: KEY, wiktionary };
    const own = new Map([[KEY, { equivalents: ['諦める'], source: 'novelglide' }]]);
    const accept = (word) => word === '放棄';
    assert.deepEqual(pickEquivalents('en-ja', sense, own, accept), { equivalents: ['諦める'], source: 'novelglide' });
    assert.deepEqual(pickEquivalents('en-ja', sense, new Map(), accept), { equivalents: ['手放す'], source: 'wiktionary' });
    assert.deepEqual(pickEquivalents('en-zh-Hans', sense, new Map(), accept), { equivalents: ['放弃'], source: 'wiktionary' });
    assert.deepEqual(pickEquivalents('en-zh-Hant', sense, new Map(), accept), { equivalents: ['放棄'], source: 'wiktionary' });
    const tagged = { key: KEY, wiktionary: { ...wiktionary, zhTaiwan: ['丟掉'] } };
    assert.deepEqual(pickEquivalents('en-zh-Hant', tagged, new Map(), () => false), { equivalents: ['丟掉'], source: 'wiktionary' });
    assert.equal(pickEquivalents('en-zh-Hant', sense, new Map(), () => false), null);
    assert.equal(pickEquivalents('en-ja', { key: KEY }, new Map(), accept), null);
});
