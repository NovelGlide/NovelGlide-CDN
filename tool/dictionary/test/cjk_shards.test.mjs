import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';

import { buildCjkShards } from '../lib/cjk_shards.mjs';
import { SQLITE3 } from '../lib/schema.mjs';
import { findShard, toHashKey } from '../lib/shard_key.mjs';

const toWord = (headword, definition = `${headword}的意思`) => ({
    headword,
    readings: [{ kind: 'zhuyin', text: 'ㄕㄨ' }],
    senses: [{ pos: '名', definition, examples: [], key: '', translation: [] }],
});
const WORDS = Array.from({ length: 300 }, (_, i) => toWord(String.fromCodePoint(0x4e00 + i)));

const withOutDir = (run) => {
    const outDir = mkdtempSync(join(tmpdir(), 'cjk-shards-'));
    try {
        return run(outDir);
    } finally {
        rmSync(outDir, { recursive: true, force: true });
    }
};
const build = (outDir, words, options = {}) => buildCjkShards({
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
