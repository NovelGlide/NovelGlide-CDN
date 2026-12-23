import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
    findKeyRule, findShard, HASH_KEY_ALPHABET, KEY_LENGTH, planShards, SPELLING_KEY_ALPHABET, toHashKey, toSpellingKey,
} from '../lib/shard_key.mjs';

const corpus = JSON.parse(readFileSync(new URL('../data/shard_key_corpus.json', import.meta.url), 'utf8'));

test('every case in the shared corpus gives its key', () => {
    assert.equal(corpus.keyLength, KEY_LENGTH);
    for (const { word, key } of corpus.cases) {
        assert.equal(toSpellingKey(word), key, word);
    }
});

test('every hash case in the shared corpus gives its key', () => {
    for (const { word, key } of corpus.hashCases) {
        assert.equal(toHashKey(word), key, word);
        assert.match(key, /^[a-z]{5}$/);
    }
});

test('a word and its lower-case spelling have the same hash key', () => {
    assert.equal(toHashKey('T恤'), toHashKey('t恤'));
    assert.equal(toHashKey('Ｔシャツ'), toHashKey('ｔシャツ'));
});

test('hash keys spread words evenly over the first letters', () => {
    const counts = new Map();
    for (let code = 0x4e00; code < 0x4e00 + 20000; code += 1) {
        const first = toHashKey(String.fromCodePoint(code))[0];
        counts.set(first, (counts.get(first) ?? 0) + 1);
    }
    assert.equal(counts.size, HASH_KEY_ALPHABET.length);
    const average = 20000 / HASH_KEY_ALPHABET.length;
    assert.ok(Math.max(...counts.values()) < average * 1.2);
    assert.ok(Math.min(...counts.values()) > average * 0.8);
});

test('a word finds the longest shard name that prefixes its key', () => {
    const names = ['_', 's', 'sa', 'sc', 'sch', 's_'];
    assert.equal(findShard(toSpellingKey('school'), names), 'sch');
    assert.equal(findShard(toSpellingKey('scar'), names), 'sc');
    assert.equal(findShard(toSpellingKey('sun'), names), 's');
    assert.equal(findShard(toSpellingKey('s'), names), 's_');
    assert.equal(findShard(toSpellingKey('12th'), names), '_');
    assert.throws(() => findShard(toSpellingKey('apple'), names), /no shard covers/);
});

const item = (word, size = 1) => ({ key: toSpellingKey(word), word, size });
const sizeOf = (i) => i.size;
const wordsOf = (plan) => Object.fromEntries([...plan].map(([name, items]) => [name, items.map((i) => i.word)]));

test('a shard that fits stays one per first character, and every first character has one', () => {
    const plan = planShards([item('apple'), item('ant'), item('bee')], sizeOf, 10, SPELLING_KEY_ALPHABET);
    assert.equal(plan.size, 27);
    assert.deepEqual(wordsOf(plan).a, ['apple', 'ant']);
    assert.deepEqual(wordsOf(plan).z, []);
});

test('a shard too large hands its largest groups to longer names until the rest fits', () => {
    const items = [item('sa', 5), item('sb', 1), item('sc', 3), item('sca', 1), item('s', 1)];
    const plan = wordsOf(planShards(items, sizeOf, 4, SPELLING_KEY_ALPHABET));
    assert.deepEqual(plan.sa___, ['sa']);
    assert.equal(plan.sa, undefined);
    assert.deepEqual(plan.sc, ['sc', 'sca']);
    assert.deepEqual(plan.s, ['sb', 's']);
    assert.equal(plan.sb, undefined);
    for (const { key } of items) {
        const name = findShard(key, Object.keys(plan));
        assert.ok(plan[name].some((i) => toSpellingKey(i) === key));
    }
});

test('a name KEY_LENGTH long is never cut, however large', () => {
    const plan = wordsOf(planShards([item('aaaaa', 9), item('aaaaab', 9)], sizeOf, 1, SPELLING_KEY_ALPHABET));
    assert.deepEqual(plan.aaaaa, ['aaaaa', 'aaaaab']);
});
