import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addEquivalents, toPackWord } from '../lib/english_wiktionary.mjs';

const words = [
    {
        headword: 'give up',
        senses: [
            { key: 'aaaaaaaaaaaa', pos: 'verb', definition: 'To surrender.', wiktionary: { ja: ['降参する'], zhHant: ['投降'], zhHans: ['投降'], zhTaiwan: [] } },
            { key: 'bbbbbbbbbbbb', pos: 'verb', definition: 'To stop.' },
        ],
    },
];

test('each sense gets its equivalents; the sources used, the count and the unmatched rows are reported', () => {
    const own = new Map([
        ['bbbbbbbbbbbb', { headword: 'give up', pos: 'verb', key: 'bbbbbbbbbbbb', equivalents: ['やめる'], source: 'model:claude-opus-5-5' }],
        ['cccccccccccc', { headword: 'gone', pos: 'verb', key: 'cccccccccccc', equivalents: ['x'], source: 'novelglide' }],
    ]);
    const added = addEquivalents('en-ja', words, own, () => true);
    assert.deepEqual(added.words[0].senses.map((s) => s.translation), [['降参する'], ['やめる']]);
    assert.deepEqual([...added.usedSources], ['wiktionary', 'model:claude-opus-5-5']);
    assert.equal(added.sensesWithEquivalents, 2);
    assert.deepEqual(added.unmatched.map((r) => r.key), ['cccccccccccc']);
    assert.equal(words[0].senses[1].translation, undefined, 'the shared words are not changed');
});

test('a sense with no equivalent is kept as it is, so the pack still has every word', () => {
    const added = addEquivalents('en-zh-Hant', words, new Map(), () => false);
    assert.equal(added.words[0].senses.length, 2);
    assert.deepEqual(added.words[0].senses.map((s) => s.translation), [undefined, undefined]);
    assert.equal(added.sensesWithEquivalents, 0);
});

test('a word goes into the pack with its IPA as readings, US and UK first', () => {
    const senses = [{ pos: 'verb', definition: 'To move.', examples: [], key: 'k' }];
    assert.deepEqual(toPackWord({ headword: 'go', ipaUs: '/ɡoʊ/', ipaUk: '/ɡəʊ/', ipaOther: '/ɡo/', senses, isRegional: false }), {
        headword: 'go',
        readings: [{ kind: 'ipa_us', text: '/ɡoʊ/' }, { kind: 'ipa_uk', text: '/ɡəʊ/' }, { kind: 'ipa', text: '/ɡo/' }],
        senses,
        isRegional: false,
    });
    assert.deepEqual(toPackWord({ headword: 'give up', ipaUs: '', ipaUk: '', ipaOther: '', senses }).readings, []);
});
