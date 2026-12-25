import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildReverseHints, buildWorklist, keepPresentDaySenses, pickHeadwords, SENSES_PER_WORD, toGlossKey } from '../lib/english_worklist.mjs';

const word = (headword, senses) => [headword, { headword, senses }];
const sense = (key, extra = {}) => ({ key, pos: 'verb', definition: `Sense ${key}.`, examples: [], ...extra });

test('a gloss key drops case, a leading "to" and parentheses', () => {
    assert.equal(toGlossKey('To Give up (something)'), 'give up');
    assert.equal(toGlossKey('(colloquial)'), '');
    assert.equal(toGlossKey('tomato'), 'tomato');
});

test('reverse hints: the words whose gloss is the headword, by language, each once', () => {
    const hints = buildReverseHints(
        [{ trad: '放棄', simp: '放弃', glosses: 'to give up\x1dto abandon' }, { trad: '放棄', simp: '放弃', glosses: 'give up' }],
        [{ surface: '諦める', glosses: 'to give up' }],
        '\x1d',
    );
    assert.deepEqual(hints.zhHant.get('give up'), ['放棄']);
    assert.deepEqual(hints.zhHans.get('abandon'), ['放弃']);
    assert.deepEqual(hints.ja.get('give up'), ['諦める']);
});

test('headwords: frequency order, capitalized too, forms to their headword, then common phrases', () => {
    const wordsByHeadword = new Map([
        word('i', [sense('a')]), word('I', [sense('b')]), word('go', [sense('c')]), word('dog', [sense('d')]),
        word('give up', [sense('e', { wiktionary: { ja: ['x'] } })]), word('go dog', [sense('f')]),
        word('give in', [sense('g', { wiktionary: { ja: ['y'] } })]),
    ]);
    const lemmaOf = new Map([['went', ['go']], ['gave', ['give']]]);
    const picked = pickHeadwords({
        frequency: ['i', 'went', 'go', 'give', 'up', 'in', 'dog'], wordsByHeadword, lemmaOf, wordCount: 4, phraseCount: 1, phraseWordRank: 5,
    });
    assert.deepEqual(picked, ['i', 'I', 'go', 'dog', 'give up']);
});

test('worklist: the first senses of each headword with no equivalent yet, with hints', () => {
    const senses = Array.from({ length: SENSES_PER_WORD + 1 }, (_, i) => sense(`k${i}`, i === 0 ? { wiktionary: { ja: ['諦める'] } } : {}));
    const rows = buildWorklist({
        pair: 'en-ja',
        headwords: ['give up'],
        wordsByHeadword: new Map([word('give up', senses)]),
        hints: { ja: new Map([['give up', ['断念する']]]), zhHant: new Map(), zhHans: new Map() },
        hasEquivalent: (s) => s.key === 'k1',
    });
    assert.deepEqual(rows.map((r) => r.key), ['k0', 'k2']);
    assert.deepEqual(rows[0].wiktionary, ['諦める']);
    assert.deepEqual(rows[0].reverse, ['断念する']);
    assert.deepEqual(rows[1].wiktionary, []);
});

test('archaic senses are left out, and a word that has no others', () => {
    const words = keepPresentDaySenses([
        { headword: 'made', senses: [{ key: 'grub', isArchaic: true }] },
        { headword: 'make', senses: [{ key: 'verse', isArchaic: true }, { key: 'build', isArchaic: false }] },
    ]);
    assert.deepEqual(words, [{ headword: 'make', senses: [{ key: 'build', isArchaic: false }] }]);
});
