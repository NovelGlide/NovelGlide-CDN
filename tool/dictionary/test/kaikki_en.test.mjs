import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    createEnglishCollector, createEnglishParseStats, listPhraseWords, MAX_EXAMPLE_CHARS, parseEnglishRecord, readIpa,
} from '../lib/kaikki_en.mjs';
import { parseReviewedLinks } from '../lib/english_links.mjs';
import { toSenseKey } from '../lib/english_translations.mjs';

const parse = (record) => parseEnglishRecord({ lang_code: 'en', ...record }, createEnglishParseStats());

// The rows the records make, with `reviewed` as the reviewed links.
const collect = (records, reviewed = '') => {
    const collector = createEnglishCollector(parseReviewedLinks(reviewed));
    records.forEach((record) => collector.add(parse(record)));
    return collector.finish();
};
const toLink = ({ form, lemma, kind }) => ({ form, lemma, kind });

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
            { glosses: ['simple past of go'], tags: ['form-of', 'past'], form_of: [{ word: 'go' }] },
            { glosses: ['A path.'], tags: ['rare'] },
        ],
    });
    assert.deepEqual(went.senses, []);
    assert.deepEqual(went.forms, [{
        form: 'went', lemma: 'go', kind: 'inflection', pos: 'verb', note: 'simple past of go', isListed: false,
    }]);
    const color = parse({ word: 'colour', pos: 'noun', senses: [{ glosses: ['x'], alt_of: [{ word: 'color' }] }] });
    assert.deepEqual(color.forms.map(toLink), [{ form: 'colour', lemma: 'color', kind: 'other' }]);
});

test('senses: raw gloss with its labels, dropped tags, usage examples only', () => {
    const long = 'x'.repeat(MAX_EXAMPLE_CHARS + 1);
    const go = parse({
        word: 'go', pos: 'verb',
        forms: [{ form: 'goes', tags: ['present'] }, { form: 'went', tags: ['past'] }, { form: 'has gone' }, { form: 'go', tags: ['canonical'] }, { form: 'en-verb', tags: ['inflection-template'] }],
        senses: [
            {
                glosses: ['To move.', 'To walk.'], raw_glosses: ['To move.', '(intransitive) To walk.'],
                examples: [{ text: 'Quote.', type: 'quotation' }, { text: long }, { text: 'Go\nhome.' }, { text: 'Go now.' }, { text: 'Third.' }],
            },
            { glosses: ['Old sense.'], tags: ['archaic', 'rare'] },
            { glosses: ['Rare sense.'], tags: ['rare'] },
            { tags: ['no-gloss'] },
        ],
    });
    assert.deepEqual(go.senses, [{
        pos: 'verb', definition: '(intransitive) To walk.', examples: ['Go home.', 'Go now.'], key: toSenseKey('go', 'verb', '(intransitive) To walk.'),
        isArchaic: false,
    }, {
        pos: 'verb', definition: 'Old sense.', examples: [], key: toSenseKey('go', 'verb', 'Old sense.'), isArchaic: true,
    }]);
    assert.deepEqual(go.forms.map(toLink), [
        { form: 'goes', lemma: 'go', kind: 'inflection' }, { form: 'went', lemma: 'go', kind: 'inflection' },
    ]);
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
        { word: 'go', pos: 'verb', sounds: [{ tags: ['US'], ipa: '/ɡoʊ/' }], forms: [{ form: 'went', tags: ['past'] }], senses: [{ glosses: ['To move.'] }] },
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
    assert.deepEqual(out.forms, [{ form: 'went', lemma: 'go', kind: 'inflection', pos: '', note: '' }]);
    assert.equal(out.formsWithoutLemma, 1);
    assert.deepEqual(out.phrases, [{ word: 'give', phrase: 'give up' }, { word: 'up', phrase: 'give up' }]);
});

test('an other link has one row for each thing Wiktionary says of it, its own words before ours', () => {
    const out = collect([
        { word: 'bee', pos: 'noun', forms: [{ form: 'been', tags: ['dialectal', 'plural'] }], senses: [{ glosses: ['An insect.'] }] },
        { word: 'bein', pos: 'adj', forms: [{ form: 'been', tags: ['alternative'] }], senses: [{ glosses: ['Wealthy.'] }] },
        { word: 'be', pos: 'verb', senses: [{ glosses: ['To exist.'] }] },
        {
            word: 'been', pos: 'verb',
            senses: [
                { glosses: ['past participle of be'], tags: ['participle', 'past'], form_of: [{ word: 'be' }] },
                { glosses: ['(Southern US or African-American Vernacular) remote past form of be.'] },
            ],
        },
        { word: 'been', pos: 'noun', senses: [{ glosses: ['x'], raw_glosses: ['(UK dialectal) plural of bee'], tags: ['UK', 'dialectal', 'plural'], form_of: [{ word: 'bee' }] }] },
    ]);
    assert.deepEqual(out.forms, [
        { form: 'been', lemma: 'bee', kind: 'other', pos: 'noun', note: '(UK dialectal) plural of bee' },
        { form: 'been', lemma: 'bein', kind: 'other', pos: 'adj', note: 'Alternative form of bein.' },
        { form: 'been', lemma: 'be', kind: 'inflection', pos: '', note: '' },
    ]);
    assert.deepEqual(out.words.map((word) => [word.headword, word.isRegional]), [
        ['bee', false], ['bein', false], ['be', false], ['been', true],
    ]);
});

test('the reviewed kind wins over the tags, and a link reviewed as none is left out', () => {
    const records = [
        { word: 'grey', pos: 'adj', forms: [{ form: 'gray', tags: ['alternative'] }], senses: [{ glosses: ['A colour.'] }] },
        { word: 'gray', pos: 'adj', forms: [{ form: 'grey', tags: ['alternative'] }], senses: [{ glosses: ['A color.'] }] },
    ];
    assert.deepEqual(collect(records).forms.map((row) => row.kind), ['other', 'other']);
    assert.deepEqual(collect(records, 'grey\tgray\tregional\ngray\tgrey\tnone\n').forms, [
        { form: 'grey', lemma: 'gray', kind: 'regional', pos: '', note: '' },
    ]);
});

test('what a word without senses points at counts as the word itself', () => {
    const out = collect([
        { word: 'labour', pos: 'noun', senses: [{ glosses: ['Work.'] }] },
        { word: 'labor', pos: 'noun', senses: [{ glosses: ['Alternative spelling of labour.'], tags: ['alt-of', 'alternative'], alt_of: [{ word: 'labour' }] }] },
    ]);
    assert.deepEqual(out.forms, [{ form: 'labor', lemma: 'labour', kind: 'regional', pos: '', note: '' }]);
});

test('a word without senses that inflects another keeps its other links apart', () => {
    const out = collect([
        { word: 'tank', pos: 'noun', senses: [{ glosses: ['A container.'] }] },
        { word: 'thanks', pos: 'intj', senses: [{ glosses: ['Thank you.'] }] },
        { word: 'tanks', pos: 'noun', senses: [{ glosses: ['plural of tank'], tags: ['form-of', 'plural'], form_of: [{ word: 'tank' }] }] },
        { word: 'tanks', pos: 'intj', senses: [{ glosses: ['Pronunciation spelling of thanks.'], tags: ['alt-of', 'pronunciation-spelling'], alt_of: [{ word: 'thanks' }] }] },
    ]);
    assert.deepEqual(out.forms, [
        { form: 'tanks', lemma: 'tank', kind: 'inflection', pos: '', note: '' },
        { form: 'tanks', lemma: 'thanks', kind: 'other', pos: 'intj', note: 'Pronunciation spelling of thanks.' },
    ]);
});

test('a word is regional by its present-day senses only, and not when it has none', () => {
    const out = collect([
        { word: 'pictures', pos: 'noun', senses: [{ glosses: ['(UK, Ireland) cinema'] }, { glosses: ['(obsolete) A play.'], tags: ['obsolete'] }] },
        { word: 'made', pos: 'noun', senses: [{ glosses: ['(UK dialectal or obsolete) A grub.'], tags: ['UK', 'dialectal', 'obsolete'] }] },
        { word: 'lift', pos: 'noun', senses: [{ glosses: ['(UK) An elevator.'] }, { glosses: ['The act of lifting (US).'] }] },
    ]);
    assert.deepEqual(out.words.map((word) => word.isRegional), [true, false, false]);
});
