// =============================================================================
// tool/dictionary/lib/reading_maps.mjs
//
// Generates every reading map of the reader page into one folder, from the
// sources the packs of the same build use, so the page reads and splits its
// text as the packs do. Each map has its own generator in ../reading-map/, run
// here as a command, in the order they need each other: the word readings are
// computed from the zhuyin map and the context rules.
// =============================================================================
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const TOOL_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// The readings that depend on the text around a word, written by hand: one file
// for the zhuyin and one for the pinyin.
export const CONTEXT_RULES_PATHS = Object.freeze([
    resolve(TOOL_DIR, 'data/taiwan_context_rules.txt'),
    resolve(TOOL_DIR, 'data/pinyin_context_rules.txt'),
]);

export const generateReadingMaps = (outDir) => {
    const run = (script, ...args) => execFileSync(
        process.execPath,
        [resolve(TOOL_DIR, 'reading-map', script), ...args, '--out', outDir],
        { stdio: 'inherit' },
    );
    rmSync(outDir, { recursive: true, force: true });
    mkdirSync(outDir, { recursive: true });
    CONTEXT_RULES_PATHS.forEach((path) => copyFileSync(path, resolve(outDir, basename(path))));
    run('build_taiwan_reading_map.mjs');
    run('build_taiwan_variant_map.mjs');
    run('build_extra_maps.mjs');
    run('build_reading_map.mjs');
    run('build_taiwan_word_readings.mjs', '--data', outDir);
};
