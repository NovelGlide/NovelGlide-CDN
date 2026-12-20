// =============================================================================
// tool/dictionary/lib/english_schema.mjs
//
// The English pack schema: one SQLite file per shard (see shard_key.mjs).
// Unlike the Chinese and Japanese packs (schema.mjs), an English entry has
// parts of speech, IPA, examples, forms that point at it and phrases, so it
// has its own tables:
//
//   meta(key, value)                       format, pair, shard, source dump
//   words(id, headword, ipa_us, ipa_uk, ipa_other)
//     • headword  as Wiktionary spells it (case kept: `Paris`, `the`)
//     • ipa_*     US / UK transcription, and one with no accent tag; '' when none
//   senses(word_id, ord, pos, definition, examples, sense_key, translation)
//     • ord       order within the word, as the dictionary gives it
//     • examples  DICT_GS-joined usage examples, two at most
//     • sense_key the sense's key (english_translations.mjs), which a reader's
//                 report of a wrong equivalent names
//     • translation  DICT_GS-joined equivalents in the pack's gloss language,
//                 three at most; '' in English → English and for a sense with
//                 none yet
//   forms(form, lemma)       `went` → `go`; the lemma's word may be in another shard
//   phrases(word, phrase)    `up` → `give up`; the phrase's word may be in another shard
//
// Each table has an index on the column a lookup asks by. Rollback journal,
// not WAL, as for the other packs: a pack is opened read-only as one file.
// =============================================================================
import { execFileSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';

import { DICT_FS, DICT_GS, SQLITE3 } from './schema.mjs';

export const ENGLISH_PACK_FORMAT = '2';

const clean = (v) => String(v ?? '').replace(/[\r\n\x1f]+/g, ' ').trim();
const toLines = (rows) => `${rows.map((cells) => cells.map(clean).join(DICT_FS)).join('\n')}\n`;

// Writes a shard to `dbPath`. `words` carry their senses; ids are given here,
// in order, from 1.
export const createEnglishPackDb = (dbPath, { meta, words, forms, phrases }) => {
    rmSync(dbPath, { force: true });
    const tables = {
        meta: Object.entries(meta).map(([key, value]) => [key, value]),
        words: words.map((w, i) => [i + 1, w.headword, w.ipaUs, w.ipaUk, w.ipaOther]),
        senses: words.flatMap((w, i) => w.senses.map((s, ord) => [
            i + 1, ord, s.pos, s.definition, s.examples.join(DICT_GS), s.key, (s.translation ?? []).join(DICT_GS),
        ])),
        forms: forms.map((f) => [f.form, f.lemma]),
        phrases: phrases.map((p) => [p.word, p.phrase]),
    };
    const files = Object.fromEntries(Object.keys(tables).map((name) => [name, `${dbPath}.${name}.records`]));
    for (const [name, rows] of Object.entries(tables)) {
        writeFileSync(files[name], rows.length === 0 ? '' : toLines(rows));
    }
    const importIf = (name) => (tables[name].length === 0 ? '' : `.import "${files[name]}" ${name}`);
    const script = [
        'PRAGMA synchronous=OFF;',
        'PRAGMA journal_mode=DELETE;',
        'CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);',
        'CREATE TABLE words (id INTEGER PRIMARY KEY, headword TEXT NOT NULL, ipa_us TEXT NOT NULL, ipa_uk TEXT NOT NULL, ipa_other TEXT NOT NULL);',
        'CREATE TABLE senses (word_id INTEGER NOT NULL, ord INTEGER NOT NULL, pos TEXT NOT NULL, definition TEXT NOT NULL, examples TEXT NOT NULL, sense_key TEXT NOT NULL, translation TEXT NOT NULL);',
        'CREATE TABLE forms (form TEXT NOT NULL, lemma TEXT NOT NULL);',
        'CREATE TABLE phrases (word TEXT NOT NULL, phrase TEXT NOT NULL);',
        '.mode ascii',
        `.separator "${DICT_FS}" "\\n"`,
        ...Object.keys(tables).map(importIf),
        'CREATE INDEX idx_words_headword ON words(headword);',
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

// Row counts of a built shard, for the checks and the log.
export const countEnglishRows = (dbPath) => {
    const out = execFileSync(SQLITE3, [dbPath,
        'SELECT (SELECT COUNT(*) FROM words) || \' \' || (SELECT COUNT(*) FROM senses) || \' \' || (SELECT COUNT(*) FROM forms) || \' \' || (SELECT COUNT(*) FROM phrases);',
    ]).toString().trim().split(' ').map(Number);
    return { words: out[0], senses: out[1], forms: out[2], phrases: out[3] };
};
