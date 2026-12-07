import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { diffReadings, readReadings } from '../../diff_pack_readings.mjs';
import { SQLITE3 } from '../../lib/schema.mjs';

test('added, removed and changed surfaces are told apart; equal ones are not listed', () => {
    const before = new Map([['同', ['a']], ['舊', ['b']], ['改', ['c']]]);
    const after = new Map([['同', ['a']], ['新', ['d']], ['改', ['e']]]);
    const diff = diffReadings(before, after);

    assert.deepEqual(diff.added, [{ surface: '新', after: ['d'] }]);
    assert.deepEqual(diff.removed, [{ surface: '舊', before: ['b'] }]);
    assert.deepEqual(diff.changed, [{ surface: '改', before: ['c'], after: ['e'] }]);
});

test('readReadings lists each surface once with its distinct readings sorted', () => {
    const dir = mkdtempSync(join(tmpdir(), 'readings-'));
    try {
        const dbPath = join(dir, 'pack.db');
        execFileSync(SQLITE3, [dbPath], {
            input: [
                'CREATE TABLE entries (surface TEXT, reading_zhuyin TEXT, reading_pinyin TEXT);',
                "INSERT INTO entries VALUES ('蚋', 'ㄖㄨㄟˋ', 'ruì'), ('蚋', 'ㄌㄚˋ', 'là'), ('蚋', 'ㄖㄨㄟˋ', 'ruì');",
                "INSERT INTO entries VALUES ('同', 'ㄊㄨㄥˊ', 'tóng'), ('同', 'ㄊㄨㄥˊ', 'tóng');",
            ].join('\n'),
        });
        const readings = readReadings(dbPath);
        assert.deepEqual(readings.get('蚋'), ['ㄌㄚˋ / là', 'ㄖㄨㄟˋ / ruì']);
        assert.deepEqual(readings.get('同'), ['ㄊㄨㄥˊ / tóng']);
        assert.equal(readings.size, 2);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
