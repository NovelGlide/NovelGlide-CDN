import assert from 'node:assert/strict';
import { test } from 'node:test';

import { findPackSources } from '../lib/pack_sources.mjs';

const PACKS = ['zh-Hant-zh-Hant', 'zh-Hant-en', 'zh-Hans-en', 'zh-Hans-zh-Hans', 'ja-en', 'en-en'];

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

test('a pack with no sources listed fails the build', () => {
    assert.throws(() => findPackSources('ko-en'), /ko-en/);
});

test('each call hands back its own copies', () => {
    const first = findPackSources('zh-Hant-en');
    first[0].name = 'changed';
    assert.notEqual(findPackSources('zh-Hant-en')[0].name, 'changed');
});
