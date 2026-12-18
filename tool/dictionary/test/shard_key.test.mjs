import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
    findShard, KEY_LENGTH, planShards, toShardKey,
} from '../lib/shard_key.mjs';

const corpus = JSON.parse(readFileSync(new URL('../data/shard_key_corpus.json', import.meta.url), 'utf8'));

test('every case in the shared corpus gives its key', () => {
    assert.equal(corpus.keyLength, KEY_LENGTH);
    for (const { word, key } of corpus.cases) {
        assert.equal(toShardKey(word), key, word);
    }
});

test('a word finds the longest shard name that prefixes its key', () => {
    const names = ['_', 's', 'sa', 'sc', 'sch', 's_'];
    assert.equal(findShard(toShardKey('school'), names), 'sch');
    assert.equal(findShard(toShardKey('scar'), names), 'sc');
    assert.equal(findShard(toShardKey('sun'), names), 's');
    assert.equal(findShard(toShardKey('s'), names), 's_');
    assert.equal(findShard(toShardKey('12th'), names), '_');
    assert.throws(() => findShard(toShardKey('apple'), names), /no shard covers/);
});

const item = (word, size = 1) => ({ key: toShardKey(word), word, size });
const sizeOf = (i) => i.size;
const wordsOf = (plan) => Object.fromEntries([...plan].map(([name, items]) => [name, items.map((i) => i.word)]));

test('a shard that fits stays one per first character, and every first character has one', () => {
    const plan = planShards([item('apple'), item('ant'), item('bee')], sizeOf, 10);
    assert.equal(plan.size, 27);
    assert.deepEqual(wordsOf(plan).a, ['apple', 'ant']);
    assert.deepEqual(wordsOf(plan).z, []);
});

test('a shard too large hands its largest groups to longer names until the rest fits', () => {
    const items = [item('sa', 5), item('sb', 1), item('sc', 3), item('sca', 1), item('s', 1)];
    const plan = wordsOf(planShards(items, sizeOf, 4));
    assert.deepEqual(plan.sa___, ['sa']);
    assert.equal(plan.sa, undefined);
    assert.deepEqual(plan.sc, ['sc', 'sca']);
    assert.deepEqual(plan.s, ['sb', 's']);
    assert.equal(plan.sb, undefined);
    for (const { key } of items) {
        const name = findShard(key, Object.keys(plan));
        assert.ok(plan[name].some((i) => toShardKey(i) === key));
    }
});

test('a name KEY_LENGTH long is never cut, however large', () => {
    const plan = wordsOf(planShards([item('aaaaa', 9), item('aaaaab', 9)], sizeOf, 1));
    assert.deepEqual(plan.aaaaa, ['aaaaa', 'aaaaab']);
});
