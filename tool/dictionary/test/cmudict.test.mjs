import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fillUsIpa, parseCmudict, toIpa } from '../lib/cmudict.mjs';

test('ARPAbet to IPA: vowels by stress, a stress mark before the syllable onset, none in one syllable', () => {
    assert.equal(toIpa('G OW1'), '/ɡoʊ/');
    assert.equal(toIpa('S T R AO1 NG'), '/stɹɔŋ/');
    assert.equal(toIpa('AH0 B AW1 T'), '/əˈbaʊt/');
    assert.equal(toIpa('W AO1 T ER0'), '/ˈwɔtɚ/');
    assert.equal(toIpa('AH2 N D ER0 S T AE1 N D'), '/ˌʌndɚˈstænd/');
    assert.equal(toIpa('IH0 K S P L EY1 N'), '/ɪkˈspleɪn/');
    assert.equal(toIpa('B ER1 D'), '/bɝd/');
    assert.equal(toIpa('S IH1 NG ER0'), '/ˈsɪŋɚ/');
    assert.equal(toIpa('X AA1'), null);
    assert.equal(toIpa('AA9'), null);
});

test('parse: the first pronunciation of a word, lower-cased, comments dropped', () => {
    const words = parseCmudict([
        'read R EH1 D',
        'read(2) R IY1 D',
        'Paris P EH1 R IH0 S # place',
        'bad X',
        '',
    ].join('\n'));
    assert.deepEqual([...words], [['read', '/ɹɛd/'], ['paris', '/ˈpɛɹɪs/']]);
});

test('US IPA is filled only where Wiktionary gives none, by the lower-cased headword', () => {
    const words = [
        { headword: 'Water', ipaUs: '' },
        { headword: 'go', ipaUs: '/ɡoʊ/' },
        { headword: 'give up', ipaUs: '' },
    ];
    const cmudict = new Map([['water', '/ˈwɔtɚ/'], ['go', '/ɡo/']]);
    assert.equal(fillUsIpa(words, cmudict), 1);
    assert.deepEqual(words.map((w) => w.ipaUs), ['/ˈwɔtɚ/', '/ɡoʊ/', '']);
});
