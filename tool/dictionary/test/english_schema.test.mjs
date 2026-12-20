import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { countEnglishRows, createEnglishPackDb } from '../lib/english_schema.mjs';
import { SQLITE3 } from '../lib/schema.mjs';

test('a shard holds its words with senses, forms and phrases, and each table has the index a lookup asks by', () => {
    const dir = mkdtempSync(join(tmpdir(), 'en-shard-'));
    const db = join(dir, 'g.db');
    try {
        createEnglishPackDb(db, {
            meta: { format: '1', shard: 'g' },
            words: [{
                headword: 'go', ipaUs: '/ɡoʊ/', ipaUk: '/ɡəʊ/', ipaOther: '',
                senses: [
                    { pos: 'verb', definition: 'To move.', examples: ['Go home.', 'Go now.'], key: 'aaaaaaaaaaaa', translation: ['行く', '去る'] },
                    { pos: 'noun', definition: 'A turn.', examples: [], key: 'bbbbbbbbbbbb' },
                ],
            }],
            forms: [{ form: 'goes', lemma: 'go' }],
            phrases: [{ word: 'go', phrase: 'go on' }],
        });
        assert.deepEqual(countEnglishRows(db), { words: 1, senses: 2, forms: 1, phrases: 1 });
        const query = (sql) => execFileSync(SQLITE3, [db, sql]).toString().trim();
        assert.equal(query("SELECT s.ord || ':' || s.pos || ':' || s.examples FROM words w JOIN senses s ON s.word_id = w.id WHERE w.headword = 'go' ORDER BY s.ord;"),
            '0:verb:Go home.\x1dGo now.\n1:noun:');
        assert.equal(query("SELECT s.sense_key || ':' || s.translation FROM senses s ORDER BY s.ord;"),
            'aaaaaaaaaaaa:行く\x1d去る\nbbbbbbbbbbbb:');
        assert.equal(query("SELECT value FROM meta WHERE key = 'shard';"), 'g');
        assert.equal(query("SELECT group_concat(name, ' ') FROM (SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%' ORDER BY name);"),
            'idx_forms_form idx_phrases_word idx_senses_word idx_words_headword');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('an empty table is created and left empty', () => {
    const dir = mkdtempSync(join(tmpdir(), 'en-shard-'));
    const db = join(dir, 'x.db');
    try {
        createEnglishPackDb(db, { meta: { format: '1' }, words: [], forms: [], phrases: [] });
        assert.deepEqual(countEnglishRows(db), { words: 0, senses: 0, forms: 0, phrases: 0 });
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
