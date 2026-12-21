// =============================================================================
// tool/dictionary/lib/schema.mjs
//
// The separators and the sqlite3 binary every pack writer shares. The pack
// tables themselves are in pack_schema.mjs.
// =============================================================================
import { existsSync } from 'node:fs';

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
