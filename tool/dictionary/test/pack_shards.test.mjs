import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';

import { toCjkPackWords } from '../lib/cjk_pack_words.mjs';
import { buildPackShards } from '../lib/pack_shards.mjs';
import { SQLITE3 } from '../lib/schema.mjs';
import { findShard, toHashKey, toSpellingKey } from '../lib/shard_key.mjs';

const toWord = (headword, definition = `${headword}的意思`) => ({
    headword,
    readings: [{ kind: 'zhuyin', text: 'ㄕㄨ' }],
    senses: [{ pos: '名', definition, examples: [], key: '', translation: [] }],
});
const WORDS = Array.from({ length: 300 }, (_, i) => toWord(String.fromCodePoint(0x4e00 + i)));

const withOutDir = (run) => {
    const outDir = mkdtempSync(join(tmpdir(), 'pack-shards-'));
    try {
        return run(outDir);
    } finally {
        rmSync(outDir, { recursive: true, force: true });
    }
};
const build = (outDir, words, options = {}) => buildPackShards({
    pair: 'zh-Hant-zh-Hant', sourceLang: 'zh-Hant', glossLang: 'zh-Hant', words, sources: [], outDir, ...options,
});
const query = (outDir, item, sql) => execFileSync(SQLITE3, [join(outDir, basename(item.id)), sql]).toString().trim();

test('a pack is cut into one shard per letter, each holding the words whose key it names', () => withOutDir((outDir) => {
    const { manifest, totals } = build(outDir, WORDS);
    assert.equal(manifest.length, 26);
    assert.equal(totals.words, WORDS.length);
    assert.deepEqual(readdirSync(outDir).sort(), manifest.map((item) => basename(item.id)).sort());
    const names = manifest.map((item) => item.shard);
    for (const { headword } of WORDS.slice(0, 20)) {
        const item = manifest.find((m) => m.shard === findShard(toHashKey(headword), names));
        assert.equal(query(outDir, item, `SELECT definition FROM words JOIN senses ON word_id = id WHERE headword = '${headword}'`), `${headword}的意思`);
    }
}));

test('every reading of a character stays in one shard, in order', () => withOutDir((outDir) => {
    const { manifest } = build(outDir, [toWord('行', '走'), toWord('書'), toWord('行', '行列')]);
    const item = manifest.find((m) => m.shard === toHashKey('行')[0]);
    assert.equal(query(outDir, item, "SELECT definition FROM words JOIN senses ON word_id = id WHERE headword = '行' ORDER BY id"), '走\n行列');
}));

test('a new build renames only the shard whose words changed', () => withOutDir((outDir) => {
    const before = build(outDir, WORDS).manifest;
    const after = build(outDir, WORDS.map((w, i) => (i === 0 ? toWord(w.headword, '新的意思') : w))).manifest;
    const changed = after.filter((item, i) => item.id !== before[i].id).map((item) => item.shard);
    assert.deepEqual(changed, [toHashKey(WORDS[0].headword)[0]]);
}));

test('a shard over the cap is cut again until every file fits', () => withOutDir((outDir) => {
    const words = WORDS.map((w) => toWord(w.headword, '長'.repeat(4000)));
    const { manifest, totals } = build(outDir, words, { maxShardBytes: 128 * 1024 });
    assert.ok(manifest.length > 26);
    assert.ok(manifest.every((item) => item.sizeBytes <= 128 * 1024));
    assert.equal(totals.words, words.length);
}));

test('a pack that cannot fit the cap fails the build', () => withOutDir((outDir) => {
    assert.throws(() => build(outDir, WORDS, { maxShardBytes: 1024 }), /still \d+ bytes after/);
}));

test('an English pack is cut by spelling; a form goes with the form and a phrase with its word', () => withOutDir((outDir) => {
    const toEnglish = (headword) => ({ ...toWord(headword), readings: [{ kind: 'ipa_us', text: '/x/' }] });
    const { manifest, totals } = build(outDir, [toEnglish('go'), toEnglish('give up'), toEnglish('12th')], {
        pair: 'en-en',
        sourceLang: 'en',
        glossLang: 'en',
        forms: [{ form: 'went', lemma: 'go' }],
        phrases: [{ word: 'up', phrase: 'give up' }],
    });
    const names = manifest.map((item) => item.shard);
    const queryShardOf = (word, sql) => query(outDir, manifest.find((m) => m.shard === findShard(toSpellingKey(word), names)), sql);
    assert.equal(manifest.length, 27);
    assert.deepEqual(totals, { words: 3, readings: 3, senses: 3, forms: 1, phrases: 1 });
    assert.equal(queryShardOf('go', 'SELECT headword FROM words ORDER BY id'), 'go\ngive up');
    assert.equal(queryShardOf('12th', 'SELECT headword FROM words'), '12th');
    assert.equal(queryShardOf('went', 'SELECT lemma FROM forms'), 'go');
    assert.equal(queryShardOf('up', 'SELECT phrase FROM phrases'), 'give up');
}));

test('the meta table holds the format, what the caller adds, the pair and the shard', () => withOutDir((outDir) => {
    const { manifest } = build(outDir, WORDS, { meta: { source: 'a source' } });
    assert.equal(query(outDir, manifest[0], 'SELECT key, value FROM meta'), 'format|3\nsource|a source\npair|zh-Hant-zh-Hant\nshard|a');
}));

test('a pack with fewer rows than its floor fails the build', () => withOutDir((outDir) => {
    assert.throws(() => build(outDir, WORDS, { minRows: { words: WORDS.length + 1 } }), /300 words < floor 301/);
    assert.equal(build(outDir, WORDS, { minRows: { words: WORDS.length } }).totals.words, WORDS.length);
}));

test('a word from any source is cut, though its senses have only some columns', () => withOutDir((outDir) => {
    const words = [
        ...toCjkPackWords('zh-Hant', 'zh-Hant', [{ surface: '書', readingZhuyin: 'ㄕㄨ', readingPinyin: 'shū', glosses: '著作' }]),
        ...toCjkPackWords('zh-Hant', 'en', [{ surface: '圖', readingZhuyin: '', readingPinyin: '', glosses: 'picture' }]),
    ];
    const { totals } = build(outDir, words);
    assert.deepEqual([totals.words, totals.senses], [2, 2]);
}));
