// =============================================================================
// tool/dictionary/lib/pack_schema.mjs
//
// The pack schema every language pair uses (format 3, spec 字典.md
// 「字典包格式」): one SQLite file per pack, or per shard for the English
// pairs (see shard_key.mjs).
//
//   meta(key, value)                       format, pair, shard, source
//   words(id, headword)
//     • headword  as the source spells it (case kept: `Paris`). A Chinese
//                 character with several readings (單字多音) is one row per
//                 reading, each with its own readings and senses.
//   readings(word_id, ord, kind, text)
//     • kind      one of READING_KINDS: IPA (US, UK, no accent named), 注音,
//                 拼音 or kana
//   senses(word_id, ord, pos, definition, examples, sense_key, translation)
//     • ord       order within the word, as the dictionary gives it
//     • pos       part of speech; '' when the source has none
//     • definition  the explanation in the book's own language (English for
//                 English, 中文 for 中→中), or, for a translated 教育部 sense
//                 (繁→英, 繁→日), in the gloss language; '' when the sense has
//                 only equivalents (日→英). The one column that may hold a
//                 line break: a 成語典 idiom's allusion is a paragraph of its
//                 own (moe_pack_words.mjs)
//     • examples  DICT_GS-joined usage examples, two at most
//     • sense_key the sense's key (english_translations.mjs, or moe_senses.mjs
//                 for a 教育部 sense), which a reader's report of a wrong
//                 equivalent names; '' for the other sources
//     • translation  DICT_GS-joined equivalents in the pack's gloss language;
//                 '' when the gloss language is the book's own and for a sense
//                 with none yet
//   forms(form, lemma)       `went` → `go`; the lemma's word may be in another shard
//   phrases(word, phrase)    `up` → `give up`; the phrase's word may be in another shard
//
// Each table has an index on the column a lookup asks by. Rollback journal,
// not WAL: a pack is opened read-only as one file, so it must not need
// -wal/-shm sidecars the download never ships.
// =============================================================================
import { execFileSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';

import { DICT_FS, DICT_GS, SQLITE3 } from './schema.mjs';

export const PACK_FORMAT = '3';

// The kinds of reading a pack may hold, in the order a word lists them.
export const READING_KINDS = Object.freeze(['ipa_us', 'ipa_uk', 'ipa', 'zhuyin', 'pinyin', 'kana']);

// Records are imported one per RECORD_SEPARATOR, so a cell may keep a line
// break. A cell of MULTILINE_COLUMNS keeps the blank line between two
// paragraphs; any other line break becomes a space, as in every other cell.
const RECORD_SEPARATOR = '\x1e';
const MULTILINE_COLUMNS = Object.freeze({ senses: [3] });

const clean = (v) => String(v ?? '').replace(/[\r\n\x1e\x1f]+/g, ' ').trim();
const cleanMultiline = (v) => String(v ?? '')
    .split(/\r?\n[ \t]*\r?\n\s*/)
    .map(clean)
    .filter((paragraph) => paragraph !== '')
    .join('\n\n');
const toLines = (rows, multiline = []) => rows
    .map((cells) => cells.map((cell, i) => (multiline.includes(i) ? cleanMultiline(cell) : clean(cell))).join(DICT_FS))
    .map((line) => `${line}${RECORD_SEPARATOR}`)
    .join('');

// Writes a pack to `dbPath`. Each word is { headword, readings: [{ kind,
// text }], senses: [{ pos, definition, examples, key, translation }] }; ids
// are given here, in order, from 1. A reading with an unknown kind or no text
// throws: the app shows only the kinds it knows.
export const createPackDb = (dbPath, { meta, words, forms = [], phrases = [] }) => {
    rmSync(dbPath, { force: true });
    for (const word of words) {
        for (const { kind, text } of word.readings) {
            if (!READING_KINDS.includes(kind) || clean(text) === '') {
                throw new Error(`pack ${dbPath}: bad reading ${kind} "${text}" of "${word.headword}"`);
            }
        }
    }
    const tables = {
        meta: Object.entries(meta).map(([key, value]) => [key, value]),
        words: words.map((w, i) => [i + 1, w.headword]),
        readings: words.flatMap((w, i) => w.readings.map((r, ord) => [i + 1, ord, r.kind, r.text])),
        senses: words.flatMap((w, i) => w.senses.map((s, ord) => [
            i + 1, ord, s.pos ?? '', s.definition ?? '', (s.examples ?? []).join(DICT_GS), s.key ?? '',
            (s.translation ?? []).join(DICT_GS),
        ])),
        forms: forms.map((f) => [f.form, f.lemma]),
        phrases: phrases.map((p) => [p.word, p.phrase]),
    };
    const files = Object.fromEntries(Object.keys(tables).map((name) => [name, `${dbPath}.${name}.records`]));
    for (const [name, rows] of Object.entries(tables)) {
        writeFileSync(files[name], rows.length === 0 ? '' : toLines(rows, MULTILINE_COLUMNS[name]));
    }
    const importIf = (name) => (tables[name].length === 0 ? '' : `.import "${files[name]}" ${name}`);
    const script = [
        'PRAGMA synchronous=OFF;',
        'PRAGMA journal_mode=DELETE;',
        'CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);',
        'CREATE TABLE words (id INTEGER PRIMARY KEY, headword TEXT NOT NULL);',
        'CREATE TABLE readings (word_id INTEGER NOT NULL, ord INTEGER NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL);',
        'CREATE TABLE senses (word_id INTEGER NOT NULL, ord INTEGER NOT NULL, pos TEXT NOT NULL, definition TEXT NOT NULL, examples TEXT NOT NULL, sense_key TEXT NOT NULL, translation TEXT NOT NULL);',
        'CREATE TABLE forms (form TEXT NOT NULL, lemma TEXT NOT NULL);',
        'CREATE TABLE phrases (word TEXT NOT NULL, phrase TEXT NOT NULL);',
        '.mode ascii',
        `.separator "${DICT_FS}" "${RECORD_SEPARATOR}"`,
        ...Object.keys(tables).map(importIf),
        'CREATE INDEX idx_words_headword ON words(headword);',
        'CREATE INDEX idx_readings_word ON readings(word_id);',
        'CREATE INDEX idx_senses_word ON senses(word_id);',
        'CREATE INDEX idx_forms_form ON forms(form);',
        'CREATE INDEX idx_phrases_word ON phrases(word);',
        'VACUUM;',
        'ANALYZE;',
        '',
    ].join('\n');
    execFileSync(SQLITE3, [dbPath], { input: script });
    for (const file of Object.values(files)) {
        rmSync(file, { force: true });
    }
};

// Row counts of a built pack, for the checks and the log.
export const countPackRows = (dbPath) => {
    const tables = ['words', 'readings', 'senses', 'forms', 'phrases'];
    const sql = `SELECT ${tables.map((t) => `(SELECT COUNT(*) FROM ${t})`).join(" || ' ' || ")};`;
    const out = execFileSync(SQLITE3, [dbPath, sql]).toString().trim().split(' ').map(Number);
    return Object.fromEntries(tables.map((t, i) => [t, out[i]]));
};
