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
                'CREATE TABLE words (id INTEGER PRIMARY KEY, headword TEXT);',
                'CREATE TABLE readings (word_id INTEGER, ord INTEGER, kind TEXT, text TEXT);',
                "INSERT INTO words VALUES (1, '蚋'), (2, '蚋'), (3, '蚋'), (4, '同'), (5, '同'), (6, '本');",
                "INSERT INTO readings VALUES (1, 0, 'zhuyin', 'ㄖㄨㄟˋ'), (1, 1, 'pinyin', 'ruì'), (2, 0, 'zhuyin', 'ㄌㄚˋ'), (2, 1, 'pinyin', 'là');",
                "INSERT INTO readings VALUES (3, 0, 'zhuyin', 'ㄖㄨㄟˋ'), (3, 1, 'pinyin', 'ruì');",
                "INSERT INTO readings VALUES (4, 0, 'zhuyin', 'ㄊㄨㄥˊ'), (4, 1, 'pinyin', 'tóng'), (5, 0, 'zhuyin', 'ㄊㄨㄥˊ'), (5, 1, 'pinyin', 'tóng');",
                "INSERT INTO readings VALUES (6, 0, 'kana', 'ほん'), (6, 1, 'kana', 'もと');",
            ].join('\n'),
        });
        const readings = readReadings(dbPath);
        assert.deepEqual(readings.get('蚋'), ['ㄌㄚˋ / là', 'ㄖㄨㄟˋ / ruì']);
        assert.deepEqual(readings.get('同'), ['ㄊㄨㄥˊ / tóng']);
        assert.deepEqual(readings.get('本'), [' / ほん、もと']);
        assert.equal(readings.size, 3);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
