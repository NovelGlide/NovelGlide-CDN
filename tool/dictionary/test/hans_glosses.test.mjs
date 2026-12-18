import assert from 'node:assert/strict';
import { test } from 'node:test';

import { formatHansGlosses, parseHansGlosses } from '../lib/hans_glosses.mjs';

const META = { dumpDate: '2026-12-01', dumpSha256: 'abc' };

test('the file round-trips, sorted by page with each page\'s senses in order', () => {
    const senses = [
        { simp: ['朋友'], trad: ['朋友'], hans: '同学' },
        { simp: ['发'], trad: ['發', '髮'], hans: '头发' },
        { simp: ['朋友'], trad: ['朋友'], hans: '群臣' },
    ];
    const text = formatHansGlosses(senses, META);
    assert.match(text, /^# .*\n/);
    assert.match(text, /dump 2026-12-01, raw-wiktextract-data\.jsonl\.gz sha256 abc\./);
    assert.deepEqual(parseHansGlosses(text), [senses[0], senses[2], senses[1]].sort((a, b) => (a.trad[0] < b.trad[0] ? -1 : 1)));
});

test('a malformed line fails loudly', () => {
    assert.throws(() => parseHansGlosses('朋友\t同学\n'), /malformed line/);
    assert.throws(() => parseHansGlosses('朋友\t\t同学\n'), /malformed line/);
});
