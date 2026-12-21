#!/usr/bin/env node
// =============================================================================
// tool/dictionary/diff_pack_readings.mjs
//
// Lists the reading differences between two builds of one dictionary pack, for
// a human to review before the new pins are merged.
//
// USAGE: node tool/dictionary/diff_pack_readings.mjs <old.db> <new.db> [--limit <n>]
//
// A surface's readings are the set of (注音, 拼音) pairs of its words. Reported:
//   added      surfaces only in the new pack
//   removed    surfaces only in the old pack
//   changed    surfaces in both whose reading set differs
// Definitions are not compared; this is about readings only.
// =============================================================================
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DICT_FS, SQLITE3 } from './lib/schema.mjs';

const DEFAULT_LIMIT = 20;
const MAX_QUERY_OUTPUT_BYTES = 256 * 1024 * 1024;

// surface -> sorted list of distinct "注音 / 拼音" strings, one per word of
// the pack (a 單字多音 surface has several words). A Japanese word's kana
// readings stand in the 拼音 place, joined by "、".
export const readReadings = (dbPath) => {
    const output = execFileSync(
        SQLITE3,
        ['-readonly', '-separator', DICT_FS, dbPath,
            'SELECT w.id, w.headword, r.kind, r.text FROM words w LEFT JOIN readings r ON r.word_id = w.id ORDER BY w.id, r.ord'],
        { encoding: 'utf8', maxBuffer: MAX_QUERY_OUTPUT_BYTES },
    );
    const words = new Map();
    for (const line of output.split('\n')) {
        if (line === '') {
            continue;
        }
        const [id, surface, kind, text] = line.split(DICT_FS);
        const word = words.get(id) ?? { surface, zhuyin: [], other: [] };
        if (kind === 'zhuyin') {
            word.zhuyin.push(text);
        } else if (kind) {
            word.other.push(text);
        }
        words.set(id, word);
    }
    const bySurface = new Map();
    for (const { surface, zhuyin, other } of words.values()) {
        const readings = bySurface.get(surface) ?? new Set();
        readings.add(`${zhuyin.join('、')} / ${other.join('、')}`);
        bySurface.set(surface, readings);
    }
    return new Map([...bySurface].map(([surface, readings]) => [surface, [...readings].sort()]));
};

export const diffReadings = (oldReadings, newReadings) => {
    const added = [];
    const removed = [];
    const changed = [];
    for (const [surface, readings] of newReadings) {
        const before = oldReadings.get(surface);
        if (before === undefined) {
            added.push({ surface, after: readings });
        } else if (before.join('\n') !== readings.join('\n')) {
            changed.push({ surface, before, after: readings });
        }
    }
    for (const [surface, readings] of oldReadings) {
        if (!newReadings.has(surface)) {
            removed.push({ surface, before: readings });
        }
    }
    return { added, removed, changed };
};

const describe = ({ surface, before, after }) => {
    const parts = [surface];
    if (before !== undefined) {
        parts.push(`old: ${before.join(' ; ')}`);
    }
    if (after !== undefined) {
        parts.push(`new: ${after.join(' ; ')}`);
    }
    return parts.join('  |  ');
};

const main = () => {
    const args = process.argv.slice(2);
    const limitAt = args.indexOf('--limit');
    const limit = limitAt === -1 ? DEFAULT_LIMIT : Number(args.splice(limitAt, 2)[1]);
    if (args.length !== 2 || !Number.isInteger(limit) || limit < 0) {
        throw new Error('usage: diff_pack_readings.mjs <old.db> <new.db> [--limit <n>]');
    }
    for (const path of args) {
        if (!existsSync(path)) {
            throw new Error(`no such file: ${path}`);
        }
    }
    const { added, removed, changed } = diffReadings(readReadings(args[0]), readReadings(args[1]));
    console.log(`added: ${added.length}\nremoved: ${removed.length}\nchanged: ${changed.length}`);
    for (const [title, items] of [['changed', changed], ['added', added], ['removed', removed]]) {
        console.log(`\n== ${title} (first ${Math.min(limit, items.length)} of ${items.length})`);
        for (const item of items.slice(0, limit)) {
            console.log(describe(item));
        }
    }
};

// Run only as a CLI, not when imported by tests.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try {
        main();
    } catch (error) {
        console.error(error.message);
        process.exit(1);
    }
}
