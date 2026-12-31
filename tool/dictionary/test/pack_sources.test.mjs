import assert from 'node:assert/strict';
import { test } from 'node:test';

import { APP_LANGUAGES, findPackSources, findReadingNames, findReadingSources } from '../lib/pack_sources.mjs';

const PACKS = [
    'zh-Hant-zh-Hant', 'zh-Hant-en', 'zh-Hans-en', 'zh-Hans-zh-Hans', 'zh-Hans-ja', 'ja-ja', 'ja-en',
    'ja-zh-Hant', 'ja-zh-Hans', 'en-en',
];

test('every pack the build makes lists its sources, each with a name, a licence and an https url', () => {
    for (const key of PACKS) {
        const sources = findPackSources(key);
        assert.ok(sources.length > 0, key);
        for (const { name, license, url } of sources) {
            assert.ok(name.length > 0, key);
            assert.ok(license.length > 0, key);
            assert.match(url, /^https:\/\//, key);
        }
    }
});

test('a source with a text in Chinese has it in every language of the app', () => {
    // A book title on its own is the same in every language.
    const isTranslated = (text) => /\p{Script=Han}/u.test(text) && !/^《[^》]+》$/u.test(text);
    for (const key of PACKS) {
        for (const { name, names, license, licenses } of findPackSources(key)) {
            assert.equal(names !== undefined, isTranslated(name), `${key}: ${name}`);
            assert.ok(licenses !== undefined || !isTranslated(license), `${key}: ${license}`);
            for (const texts of [names, licenses].filter((entry) => entry !== undefined)) {
                assert.deepEqual(Object.keys(texts), APP_LANGUAGES);
                assert.ok(Object.values(texts).every((text) => text.length > 0));
            }
        }
    }
});

test('a pack with no sources listed fails the build', () => {
    assert.throws(() => findPackSources('ko-en'), /ko-en/);
});

test('each call hands back its own copies', () => {
    const first = findPackSources('zh-Hant-en');
    first[0].name = 'changed';
    assert.notEqual(findPackSources('zh-Hant-en')[0].name, 'changed');
});

test('an English → 日 / 繁 / 简 pack lists Wiktionary and CMUdict, then where its equivalents came from, once each', () => {
    const names = (sources) => sources.map((s) => s.name);
    assert.deepEqual(names(findPackSources('en-ja', [])), ['Wiktionary', 'CMUdict']);
    assert.deepEqual(names(findPackSources('en-ja', new Set(['wiktionary', 'jmdict', 'model:claude-opus-5-5', 'novelglide']))),
        ['Wiktionary', 'CMUdict', 'JMdict', 'NovelGlide']);
    assert.deepEqual(names(findPackSources('en-zh-Hans', ['cc-cedict', 'ejdict'])), ['Wiktionary', 'CMUdict', 'CC-CEDICT', 'EJDict-hand']);
    assert.throws(() => findPackSources('en-zh-Hant', ['somewhere']), /somewhere/);
});

test('every 日 pack lists JMdict, then our own text', () => {
    for (const key of PACKS.filter((pack) => pack.startsWith('ja-'))) {
        assert.deepEqual(findPackSources(key).map((s) => s.name), ['JMdict', 'NovelGlide'], key);
    }
});

test('a translated 繁 pack lists 教育部, then the translations\' source', () => {
    assert.deepEqual(findPackSources('zh-Hant-ja', ['model:claude-sonnet-5-5']).map((s) => s.name).slice(0, 3), [
        '教育部《國語辭典簡編本》、《成語典》', '教育部《重編國語辭典修訂本》', 'NovelGlide',
    ]);
    assert.deepEqual(findPackSources('zh-Hant-en', ['model:claude-sonnet-5-5']).map((s) => s.name).slice(2, 4), [
        'NovelGlide', 'CC-CEDICT',
    ]);
    assert.throws(() => findPackSources('zh-Hant-en', ['someone']), /someone/);
});

test('a reading file with no sources listed fails the build', () => {
    assert.throws(() => findReadingSources('jyutping'), /jyutping/);
});

test('a reading file with no names listed fails the build', () => {
    assert.throws(() => findReadingNames('jyutping'), /jyutping/);
});
