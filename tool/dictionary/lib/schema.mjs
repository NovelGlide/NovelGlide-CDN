// =============================================================================
// tool/dictionary/lib/schema.mjs
//
// The v2 dictionary PACK schema + the pack writer, used by the production
// builder (build_packs.mjs). It was once shared with a test-fixture builder so
// the two could not drift in shape; that builder belonged to the v1 bundled-db
// era and was deleted with it.
//
// PACK MODEL (Dictionary v2)
// ──────────────────────────
// The single bundled dictionary.db (v1) is replaced by N download-on-demand
// PACKS, one per (sourceLang, glossLang) pair — storageKey
// `dictionary/<source>-<gloss>.<sha>.db`. sourceLang/glossLang are therefore
// PACK-LEVEL constants (carried by the manifest + the data source that opened
// the pack), NOT row columns — so the row schema is just the entry payload:
//
//   entries(surface, reading_zhuyin, reading_pinyin, glosses)
//     • surface         the exact word/char tapped (the lookup key)
//     • reading_zhuyin  注音 (繁 source only), per-Han-char, single ASCII space;
//                       '' when the source script has no 注音 (简 / ja)
//     • reading_pinyin  the phonetic reading: 拼音 (zh, per-char space-joined)
//                       or かな (ja, '|'-joined readings); '' when none
//     • glosses         '|'-joined definitions
//   + idx_entries_surface — B-tree for the exact-match `WHERE surface = ?`
//
// A polyphone (單字多音) is represented as MULTIPLE rows sharing one surface,
// each its own reading + glosses; the lookup returns them all and the card
// groups them. No FTS5: v2 lookup is exact-word, which a plain index serves —
// FTS5 MATCH can't do exact CJK match (it false-prefixes 圖書館→圖書館員) and
// was only ever there for v1's (now removed) substring search.
//
// Default rollback journal (NOT WAL): each pack is opened read-only as a lone
// file, so it must be self-contained — a WAL db needs -wal/-shm sidecars the
// download never ships.
// =============================================================================
import { execFileSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';

// Field separator for the import records: ASCII Unit Separator (0x1F). It never
// occurs in dictionary text, so importing under `.mode ascii` (which performs
// NO quote processing, unlike tabs/csv) parses every row literally.
export const DICT_FS = '\x1f';

// In-cell multi-value separator: ASCII Group Separator (0x1D). Joins multiple
// glosses (and multiple ja kana readings) inside one column. A control char is
// used — NOT '|' — because CC-CEDICT gloss text itself contains '|' (the 個|个
// trad/simp classifier notation), which would otherwise mis-split. A consumer
// splits glosses / readings on this same separator.
export const DICT_GS = '\x1d';

// The pack record column order. A record line is these joined by DICT_FS;
// build the line with `encodeRecord` so producers can't drift from the schema.
export const RECORD_COLUMNS = ['surface', 'reading_zhuyin', 'reading_pinyin', 'glosses'];

// sqlite3 — prefer the Homebrew build on macOS (the system sqlite3 may lack
// the features the build relies on).
const resolveSqlite3 = () => {
    const brew = '/opt/homebrew/opt/sqlite/bin/sqlite3';
    if (process.platform === 'darwin' && existsSync(brew)) {
        return brew;
    }
    return 'sqlite3';
};

export const SQLITE3 = resolveSqlite3();

// Encode one pack row to a DICT_FS-joined record line (no trailing newline).
// Every field is coerced to a string; newlines/CR are stripped so each record
// maps to exactly one imported row, and DICT_FS is stripped defensively so a
// stray separator in upstream data can never shift columns.
export const encodeRecord = ({ surface, readingZhuyin, readingPinyin, glosses }) => {
    const clean = (v) => String(v ?? '').replace(/[\r\n\x1f]+/g, ' ').trim();
    return [clean(surface), clean(readingZhuyin), clean(readingPinyin), clean(glosses)].join(DICT_FS);
};

// Build a fresh pack db at `dbPath` from the DICT_FS records file at
// `recordsPath`: create the table, bulk `.import`, build the surface index
// (AFTER import — cheaper), then VACUUM + ANALYZE. One sqlite3 invocation; a
// non-zero exit throws (execFileSync). `.import` reads the records file under
// `.mode ascii` with DICT_FS fields + newline rows.
export const createPackDb = (dbPath, recordsPath) => {
    rmSync(dbPath, { force: true });

    const script = [
        'PRAGMA synchronous=OFF;',
        'PRAGMA journal_mode=DELETE;',
        'CREATE TABLE entries (',
        '  surface         TEXT NOT NULL,',
        '  reading_zhuyin  TEXT NOT NULL,',
        '  reading_pinyin  TEXT NOT NULL,',
        '  glosses         TEXT NOT NULL',
        ');',
        '.mode ascii',
        `.separator "${DICT_FS}" "\\n"`,
        `.import "${recordsPath}" entries`,
        'CREATE INDEX idx_entries_surface ON entries(surface);',
        'VACUUM;',
        'ANALYZE;',
        '',
    ].join('\n');

    execFileSync(SQLITE3, [dbPath], { input: script });
};

// Count rows in a built pack (verification + stats).
export const countEntries = (dbPath) => {
    const out = execFileSync(SQLITE3, [dbPath, 'SELECT COUNT(*) FROM entries;']).toString().trim();
    return Number(out);
};
