import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    createEnglishCollector, createEnglishParseStats, listPhraseWords, MAX_EXAMPLE_CHARS, parseEnglishRecord, readIpa,
} from '../lib/kaikki_en.mjs';
import { toSenseKey } from '../lib/english_translations.mjs';

const parse = (record) => parseEnglishRecord({ lang_code: 'en', ...record }, createEnglishParseStats());

test('IPA: US and UK by tag, phonemic before phonetic, untagged kept apart', () => {
    assert.deepEqual(readIpa({
        sounds: [
            { tags: ['US'], ipa: '[wɛnʔ]' }, { tags: ['US'], ipa: '/wɛnt/' },
            { tags: ['Received-Pronunciation'], ipa: '/wɛnt/' }, { audio: 'x.ogg', tags: ['US'] },
            { ipa: '/went/' },
        ],
    }), { ipaUs: '/wɛnt/', ipaUk: '/wɛnt/', ipaOther: '/went/' });
    assert.deepEqual(readIpa({}), { ipaUs: '', ipaUk: '', ipaOther: '' });
});

test('names and other languages are dropped', () => {
    const stats = createEnglishParseStats();
    assert.equal(parseEnglishRecord({ lang_code: 'en', pos: 'name', word: 'Paris', senses: [] }, stats), null);
    assert.equal(parseEnglishRecord({ lang_code: 'fr', pos: 'noun', word: 'chat', senses: [] }, stats), null);
    assert.equal(stats.names, 1);
    assert.equal(stats.otherLanguage, 1);
});

test('a form-of or alt-of sense becomes a form row, not a sense', () => {
    const went = parse({
        word: 'went', pos: 'verb',
        senses: [
            { glosses: ['simple past of go'], tags: ['form-of'], form_of: [{ word: 'go' }] },
            { glosses: ['A path.'], tags: ['obsolete'] },
        ],
    });
    assert.deepEqual(went.senses, []);
    assert.deepEqual(went.forms, [{ form: 'went', lemma: 'go' }]);
    const color = parse({ word: 'colour', pos: 'noun', senses: [{ glosses: ['x'], alt_of: [{ word: 'color' }] }] });
    assert.deepEqual(color.forms, [{ form: 'colour', lemma: 'color' }]);
});

test('senses: raw gloss with its labels, dropped tags, usage examples only', () => {
    const long = 'x'.repeat(MAX_EXAMPLE_CHARS + 1);
    const go = parse({
        word: 'go', pos: 'verb',
        forms: [{ form: 'goes' }, { form: 'went' }, { form: 'has gone' }, { form: 'go', tags: ['canonical'] }, { form: 'en-verb', tags: ['inflection-template'] }],
        senses: [
            {
                glosses: ['To move.', 'To walk.'], raw_glosses: ['To move.', '(intransitive) To walk.'],
                examples: [{ text: 'Quote.', type: 'quotation' }, { text: long }, { text: 'Go\nhome.' }, { text: 'Go now.' }, { text: 'Third.' }],
            },
            { glosses: ['Old sense.'], tags: ['archaic'] },
            { glosses: ['Rare sense.'], tags: ['rare'] },
            { tags: ['no-gloss'] },
        ],
    });
    assert.deepEqual(go.senses, [{
        pos: 'verb', definition: '(intransitive) To walk.', examples: ['Go home.', 'Go now.'], key: toSenseKey('go', 'verb', '(intransitive) To walk.'),
    }]);
    assert.deepEqual(go.forms, [{ form: 'goes', lemma: 'go' }, { form: 'went', lemma: 'go' }]);
});

test('a sense keeps the equivalents its Wiktionary translation table gives, and none when it has none', () => {
    const up = parse({
        word: 'give up', pos: 'verb',
        senses: [
            { glosses: ['To surrender.'], translations: [{ lang_code: 'ja', word: '降参する' }, { lang_code: 'cmn', word: '投降' }] },
            { glosses: ['To stop.'], translations: [{ lang_code: 'fr', word: 'arrêter' }] },
        ],
    });
    assert.deepEqual(up.senses[0].wiktionary, { ja: ['降参する'], zhHant: ['投降'], zhHans: ['投降'], zhTaiwan: [] });
    assert.equal(up.senses[1].wiktionary, undefined);
});

test('phrase words: lower-cased, punctuation trimmed, articles and placeholders left out', () => {
    assert.deepEqual(listPhraseWords('give up'), ['give', 'up']);
    assert.deepEqual(listPhraseWords("give someone the slip"), ['give', 'slip']);
    assert.deepEqual(listPhraseWords('Rock and roll!'), ['rock', 'roll']);
    assert.deepEqual(listPhraseWords("bite one's tongue"), ['bite', 'tongue']);
    assert.deepEqual(listPhraseWords('go'), []);
});

test('the collector merges parts of speech and keeps only forms whose lemma is a word', () => {
    const collector = createEnglishCollector();
    const stats = createEnglishParseStats();
    for (const record of [
        { word: 'go', pos: 'verb', sounds: [{ tags: ['US'], ipa: '/ɡoʊ/' }], forms: [{ form: 'went' }], senses: [{ glosses: ['To move.'] }] },
        { word: 'go', pos: 'noun', sounds: [{ tags: ['UK'], ipa: '/ɡəʊ/' }], senses: [{ glosses: ['A turn.'] }] },
        { word: 'went', pos: 'verb', senses: [{ glosses: ['past of go'], form_of: [{ word: 'go' }] }, { glosses: ['p'], form_of: [{ word: 'wend' }] }] },
        { word: 'give up', pos: 'verb', senses: [{ glosses: ['To quit.'] }] },
    ]) {
        collector.add(parseEnglishRecord({ lang_code: 'en', ...record }, stats));
    }
    const out = collector.finish();
    assert.deepEqual(out.words.map((w) => [w.headword, w.ipaUs, w.ipaUk, w.senses.map((s) => s.pos)]), [
        ['go', '/ɡoʊ/', '/ɡəʊ/', ['verb', 'noun']],
        ['give up', '', '', ['verb']],
    ]);
    assert.deepEqual(out.forms, [{ form: 'went', lemma: 'go' }]);
    assert.equal(out.formsWithoutLemma, 1);
    assert.deepEqual(out.phrases, [{ word: 'give', phrase: 'give up' }, { word: 'up', phrase: 'give up' }]);
});
