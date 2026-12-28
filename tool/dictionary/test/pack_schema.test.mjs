import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { countPackRows, createPackDb } from '../lib/pack_schema.mjs';
import { SQLITE3 } from '../lib/schema.mjs';

test('a shard holds its words with senses, forms and phrases, and each table has the index a lookup asks by', () => {
    const dir = mkdtempSync(join(tmpdir(), 'en-shard-'));
    const db = join(dir, 'g.db');
    try {
        createPackDb(db, {
            meta: { format: '1', shard: 'g' },
            words: [{
                headword: 'go', readings: [{ kind: 'ipa_us', text: '/ɡoʊ/' }, { kind: 'ipa_uk', text: '/ɡəʊ/' }],
                senses: [
                    { pos: 'verb', definition: 'To move.', examples: ['Go home.', 'Go now.'], key: 'aaaaaaaaaaaa', translation: ['行く', '去る'] },
                    { pos: 'noun', definition: 'A turn.', examples: [], key: 'bbbbbbbbbbbb' },
                ],
            }],
            forms: [{ form: 'goes', lemma: 'go' }],
            phrases: [{ word: 'go', phrase: 'go on' }],
        });
        assert.deepEqual(countPackRows(db), { words: 1, readings: 2, senses: 2, forms: 1, phrases: 1 });
        const query = (sql) => execFileSync(SQLITE3, [db, sql]).toString().trim();
        assert.equal(query("SELECT s.ord || ':' || s.pos || ':' || s.examples FROM words w JOIN senses s ON s.word_id = w.id WHERE w.headword = 'go' ORDER BY s.ord;"),
            '0:verb:Go home.\x1dGo now.\n1:noun:');
        assert.equal(query("SELECT s.sense_key || ':' || s.translation FROM senses s ORDER BY s.ord;"),
            'aaaaaaaaaaaa:行く\x1d去る\nbbbbbbbbbbbb:');
        assert.equal(query("SELECT value FROM meta WHERE key = 'shard';"), 'g');
        assert.equal(query("SELECT kind || ':' || text FROM readings ORDER BY ord;"), 'ipa_us:/ɡoʊ/\nipa_uk:/ɡəʊ/');
        assert.equal(query("SELECT group_concat(name, ' ') FROM (SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%' ORDER BY name);"),
            'idx_forms_form idx_phrases_word idx_readings_word idx_senses_word idx_words_headword');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('the usage columns are only in a pack that marks usage', () => {
    const dir = mkdtempSync(join(tmpdir(), 'en-shard-'));
    try {
        const pack = {
            meta: { format: '3' },
            words: [{ headword: 'been', isRegional: true, readings: [], senses: [{ definition: 'Now.' }, { definition: 'Once.', isArchaic: true }] }],
            forms: [{ form: 'been', lemma: 'bee', kind: 'other', pos: 'noun', note: 'plural of bee' }],
        };
        const build = (name, options) => {
            const db = join(dir, name);
            createPackDb(db, { ...pack, ...options });
            return (sql) => execFileSync(SQLITE3, [db, sql]).toString().trim();
        };
        const marked = build('marked.db', { marksUsage: true });
        assert.equal(marked('SELECT headword, is_regional FROM words;'), 'been|1');
        assert.equal(marked('SELECT definition, is_archaic FROM senses ORDER BY ord;'), 'Now.|0\nOnce.|1');
        assert.equal(marked('SELECT form, lemma, kind, pos, note FROM forms;'), 'been|bee|other|noun|plural of bee');
        const plain = build('plain.db', {});
        assert.equal(plain("SELECT group_concat(name) FROM pragma_table_info('forms');"), 'form,lemma');
        assert.equal(plain("SELECT count(*) FROM pragma_table_info('senses') WHERE name = 'is_archaic';"), '0');
        assert.throws(() => build('both.db', { marksUsage: true, sharesSenses: true }), /no usage columns/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('the supplement column is only in a pack that marks supplements', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pack-'));
    try {
        const words = [
            { headword: '鈔', readings: [], senses: [{ definition: '紙幣。' }] },
            { headword: '鈔', isSupplement: true, readings: [], senses: [{ definition: '謄寫。' }] },
        ];
        const build = (name, options) => {
            const db = join(dir, name);
            createPackDb(db, { meta: { format: '3' }, words, ...options });
            return (sql) => execFileSync(SQLITE3, [db, sql]).toString().trim();
        };
        assert.equal(build('marked.db', { marksSupplements: true })('SELECT id, is_supplement FROM words;'), '1|0\n2|1');
        assert.equal(build('plain.db', {})("SELECT group_concat(name) FROM pragma_table_info('words');"), 'id,headword');
        assert.throws(() => build('both.db', { marksSupplements: true, sharesSenses: true }), /no usage columns/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a pack that shares senses, or is stored as UTF-16, answers the same questions', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pack-'));
    try {
        const bridge = { pos: '名詞', definition: '川を渡る\n\nもの。', examples: ['橋を渡る。'], key: 'aaaaaaaaaaaa', translation: ['橋', '橋梁'] };
        const words = [['橋', 'はし'], ['梁', 'はし'], ['橋', 'きょう']].map(([headword, text], i) => ({
            headword, readings: [{ kind: 'kana', text }], senses: i === 2 ? [{ definition: '脳の一部。' }, bridge] : [bridge],
        }));
        const lookUp = (name, options) => {
            const db = join(dir, name);
            createPackDb(db, { meta: { format: '3' }, words, ...options });
            const query = (sql) => execFileSync(SQLITE3, [db, sql]).toString();
            return {
                counts: countPackRows(db),
                found: [
                    query("SELECT id, headword FROM words WHERE headword = '橋' ORDER BY id;"),
                    query('SELECT word_id, kind, text FROM readings WHERE word_id = 3 ORDER BY ord;'),
                    query('SELECT word_id, pos, definition, examples, sense_key, translation FROM senses WHERE word_id = 3 ORDER BY ord;'),
                ],
                encoding: query('PRAGMA encoding;').trim(),
                texts: options.sharesSenses ? query('SELECT count(*) FROM sense_texts;').trim() : '',
            };
        };
        const plain = lookUp('plain.db', {});
        const shared = lookUp('shared.db', { sharesSenses: true });
        const utf16 = lookUp('utf16.db', { sharesSenses: true, isCjkText: true });
        assert.match(plain.found[2], /川を渡る\n\nもの。/);
        for (const pack of [shared, utf16]) {
            assert.deepEqual(pack.found, plain.found);
            assert.deepEqual(pack.counts, plain.counts);
            assert.equal(pack.texts, '2');
        }
        assert.deepEqual([plain, shared, utf16].map((pack) => pack.encoding), ['UTF-8', 'UTF-8', 'UTF-16le']);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('an empty table is created and left empty', () => {
    const dir = mkdtempSync(join(tmpdir(), 'en-shard-'));
    const db = join(dir, 'x.db');
    try {
        createPackDb(db, { meta: { format: '1' }, words: [], forms: [], phrases: [] });
        assert.deepEqual(countPackRows(db), { words: 0, readings: 0, senses: 0, forms: 0, phrases: 0 });
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a reading of an unknown kind or with no text is refused', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pack-'));
    try {
        for (const reading of [{ kind: 'romaji', text: 'hon' }, { kind: 'kana', text: ' ' }]) {
            assert.throws(() => createPackDb(join(dir, 'x.db'), {
                meta: {}, words: [{ headword: '本', readings: [reading], senses: [] }],
            }), /bad reading/);
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a definition keeps the blank line between paragraphs; every other line break is a space', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pack-'));
    const db = join(dir, 'x.db');
    try {
        createPackDb(db, {
            meta: {},
            words: [{
                headword: '朝三暮四\n',
                readings: [],
                senses: [
                    { pos: '形\n容', definition: '比喻\n反覆無常。\n\n\n典故：莊子的\r\n寓言。\n', examples: ['一\n句'] },
                    { pos: '', definition: '\n\n只有一段。' },
                ],
            }],
        });
        const query = (sql) => execFileSync(SQLITE3, [db, sql]).toString();
        assert.equal(query("SELECT headword || '|' FROM words;"), '朝三暮四|\n');
        assert.equal(
            query("SELECT pos || '|' || definition || '|' || examples FROM senses ORDER BY ord;"),
            '形 容|比喻 反覆無常。\n\n典故：莊子的 寓言。|一 句\n|只有一段。|\n',
        );
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
