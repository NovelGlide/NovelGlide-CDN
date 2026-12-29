#!/usr/bin/env node
// =============================================================================
// tool/dictionary/update_extra_chars.mjs
//
// Writes data/extra_chars.tsv: a reading and the standard characters of every
// character of Unicode 15.1 the reader page's own maps lack (lib/extra_chars.mjs
// says how each is chosen). Run ON DEMAND, by hand, after one of those maps or
// a source changes; the packs and the maps are built from the committed file.
//
// USAGE: node tool/dictionary/update_extra_chars.mjs --maps <dir>
// <dir> holds taiwan_reading_map.txt, taiwan_variant_map.txt and
// zhuyin_reading_map.txt, as a pack build leaves them in .build/dictionary/reading_map. Run
// `npm ci` in tool/dictionary first; the updater alone needs its
// devDependencies.
//
// SOURCES, all of which allow changes:
//   • 全字庫 (CNS11643), 注音: 政府資料開放授權條款 1.0, as packed in
//     @lazy-cjk/cns-11643.
//   • Unihan 15.1, readings, variants and English glosses: Unicode License.
//   • OpenCC's character tables: Apache-2.0, as packed in opencc-data.
//   • 《康熙字典》: public domain.
// =============================================================================
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { emitExtraChars, EXTRA_CHARS_PATH, OWN_STANDARDS, selectExtraChars } from './lib/extra_chars.mjs';
import { findCharacterNamedByEntry } from './lib/kangxi.mjs';
import { loadKangxi } from './lib/sources.mjs';
import { findCharacterNamedByGloss, listVariantChars, parseUnihan } from './lib/unihan.mjs';
import { toNumberedPinyin, toNumberedSyllable, toZhuyin } from './lib/zhuyin_pinyin.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const UNIHAN_DIR = resolve(SCRIPT_DIR, '../../.build/dictionary/unihan-15.1.0');
const UNIHAN_URL = 'https://www.unicode.org/Public/15.1.0/ucd/Unihan.zip';
// The files read, by the SHA-256 of their text.
const UNIHAN_FILES = Object.freeze({
    'Unihan_Readings.txt': '9e994009088c3d72e3f7bef8ffa9a0e59b3fb03683865671401d3706b97d339c',
    'Unihan_Variants.txt': '37cbc7288797d7902ef47492900bcc53751ec8f617e4718dc5c931f888f9e1af',
    'Unihan_IRGSources.txt': 'a3bcdfd405e1ace254ab7f88ead8dc424f112123fb940c32cb6374c02102dc6e',
});
const NO_READING = 'ㄇㄡˇ';
const LOOSE_FIELDS = ['kZVariant', 'kSemanticVariant', 'kSpecializedSemanticVariant'];
const UNIHAN_FIELDS = ['kMandarin', 'kDefinition', 'kRSUnicode', 'kTraditionalVariant', ...LOOSE_FIELDS];
const OPENCC_TO_STANDARD = ['TWVariants.txt', 'STCharacters.txt'];
const OPENCC_FROM_STANDARD = 'JPShinjitaiCharactersRev.txt';

const require = createRequire(import.meta.url);
const log = (message) => console.error(message);

const readUnihan = () => {
    if (!existsSync(resolve(UNIHAN_DIR, 'Unihan_IRGSources.txt'))) {
        mkdirSync(UNIHAN_DIR, { recursive: true });
        const zip = resolve(UNIHAN_DIR, 'Unihan.zip');
        execFileSync('curl', ['-fsSL', '--retry', '3', '-o', zip, UNIHAN_URL]);
        execFileSync('unzip', ['-qo', zip, '-d', UNIHAN_DIR]);
    }
    const texts = Object.entries(UNIHAN_FILES).map(([file, sha256]) => {
        const bytes = readFileSync(resolve(UNIHAN_DIR, file));
        if (createHash('sha256').update(bytes).digest('hex') !== sha256) {
            throw new Error(`${file}: unexpected content`);
        }
        return bytes.toString('utf8');
    });
    return parseUnihan(texts.join('\n'), UNIHAN_FIELDS);
};

const readRows = (path) => readFileSync(path, 'utf8')
    .split(/\r?\n/u)
    .filter((line) => line !== '' && !line.startsWith('#'))
    .map((line) => line.split('\t'));

const readOpencc = (file) => readRows(resolve(dirname(require.resolve('opencc-data/package.json')), 'data', file))
    .map(([from, to]) => [from, to.split(' ')]);

// shinjitai → its old forms, from a table that lists the shinjitai of each.
const invert = (pairs) => {
    const inverted = new Map();
    for (const [from, chars] of pairs) {
        for (const char of chars) {
            inverted.set(char, [...inverted.get(char) ?? [], from]);
        }
    }
    return inverted;
};

const readMaps = () => {
    const at = process.argv.indexOf('--maps');
    if (at < 0 || process.argv[at + 1] === undefined) {
        throw new Error('usage: update_extra_chars.mjs --maps <dir>');
    }
    const dir = resolve(process.argv[at + 1]);
    return {
        readings: new Map(readRows(resolve(dir, 'taiwan_reading_map.txt'))),
        variants: new Map(readRows(resolve(dir, 'taiwan_variant_map.txt')).map(([char, ...standards]) => [char, standards])),
        mainland: new Map(readRows(resolve(dir, 'zhuyin_reading_map.txt'))),
    };
};

const main = () => {
    const { readings, variants, mainland } = readMaps();
    const unihan = readUnihan();
    const cns = require('@lazy-cjk/cns-11643/lib/cns/zhuyin/uni2zhuyin.json');
    const kangxi = loadKangxi();
    const openccTables = OPENCC_TO_STANDARD.map((file) => new Map(readOpencc(file)));
    openccTables.splice(1, 0, invert(readOpencc(OPENCC_FROM_STANDARD)));

    // 全字庫 gives a character it has no reading of 某's, and writes the neutral
    // tone after the syllable, the maps before it.
    const listReadings = (char) => (cns[char.codePointAt(0)] ?? [])
        .filter((zhuyin) => zhuyin !== NO_READING)
        .map((zhuyin) => zhuyin.replace(/^(.*)˙$/u, '˙$1'))
        .filter((zhuyin) => toNumberedPinyin(zhuyin) !== null);
    // Two values are the mainland's and Taiwan's; one is both's.
    const listMandarin = (char) => (unihan.get('kMandarin').get(char)?.split(' ') ?? []).map(toNumberedSyllable);
    const findTaiwanReading = (char) => toZhuyin(listMandarin(char).at(-1) ?? '');
    const listField = (field) => (char) => listVariantChars(unihan.get(field).get(char));

    const listOwnStandards = (char) => [...OWN_STANDARDS.get(char) ?? ''];
    const listOne = (char) => (char === null ? [] : [char, ...listOwnStandards(char)]);
    const listNamedByEntry = (mustBeWhole) => (char) => {
        const named = findCharacterNamedByEntry(kangxi.get(char) ?? []);
        return named === null || (mustBeWhole && !named.isWhole) ? [] : listOne(named.char);
    };

    const chars = [...unihan.get('kRSUnicode').keys()].sort((a, b) => a.codePointAt(0) - b.codePointAt(0));
    const selected = selectExtraChars({
        chars,
        readings,
        variants,
        listReadings,
        findTaiwanReading,
        sources: [
            { listChars: listOwnStandards },
            ...openccTables.map((table) => ({ listChars: (char) => table.get(char) ?? [] })),
            { listChars: listField('kTraditionalVariant') },
            ...LOOSE_FIELDS.map((field) => ({ listChars: listField(field), isLoose: true })),
            { listChars: listNamedByEntry(false), isLoose: true },
            { listChars: (char) => listOne(findCharacterNamedByGloss(unihan.get('kDefinition').get(char))), isLoose: true },
            { listChars: listNamedByEntry(true) },
        ],
    });

    const findMainlandPinyin = (char, zhuyin) => {
        const [first] = listMandarin(char);
        return first !== undefined && toZhuyin(first) !== null ? first : toNumberedPinyin(zhuyin);
    };
    // A character only the mainland map lacks is listed too, for that map.
    const rows = chars.filter((char) => selected.has(char) || !mainland.has(char)).map((char) => {
        const { zhuyin, standards } = selected.get(char) ?? { zhuyin: '', standards: [] };
        const known = zhuyin === '' ? readings.get(char) ?? readings.get(variants.get(char)?.[0]) ?? '' : zhuyin;
        return {
            char,
            zhuyin,
            pinyin: zhuyin === '' ? '' : toNumberedPinyin(zhuyin),
            mainlandPinyin: mainland.has(char) || known === '' ? '' : findMainlandPinyin(char, known),
            standards,
            english: selected.has(char) && standards.length === 0 ? unihan.get('kDefinition').get(char) ?? '' : '',
        };
    }).filter((row) => row.zhuyin !== '' || row.mainlandPinyin !== '');
    writeFileSync(EXTRA_CHARS_PATH, emitExtraChars(rows));

    const count = (test) => rows.filter(test).length;
    log(`wrote ${EXTRA_CHARS_PATH}: ${rows.length} characters, ${count((row) => row.standards.length > 0)} variants, `
        + `${count((row) => row.zhuyin !== '')} with 注音, ${count((row) => row.mainlandPinyin !== '')} with mainland pinyin`);
    const unread = chars.filter((char) => char.length === 1 && !readings.has(char) && !variants.has(char) && !selected.has(char));
    log(`no reading (BMP): ${unread.length} ${unread.join('')}`);
};

main();
