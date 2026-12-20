#!/usr/bin/env node
// =============================================================================
// tool/dictionary/draft_english_worklist.mjs
//
// Writes the worklist of English senses that need an equivalent in one pair
// (lib/english_worklist.mjs): the commonest words and phrases first, the
// senses that already have one left out, with the hints the other
// dictionaries give. The file is a working copy for whoever writes the
// equivalents; it is never committed.
//
// USAGE:
//   node tool/dictionary/draft_english_worklist.mjs --pair en-ja [--words 3000] [--phrases 1000]
// Output: .build/dictionary/worklist/<pair>.tsv, columns
//   key  headword  pos  definition  examples  wiktionary  reverse
// (examples, wiktionary and reverse joined by " | ").
//
// The frequency list is FrequencyWords' English 50k list (OpenSubtitles,
// hermitdave/FrequencyWords), pinned by commit; it only orders the work and
// nothing of it ships.
// =============================================================================
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { fetchEnglishDump, readDumpAsync } from './lib/english_packs.mjs';
import { pickEquivalents, readTranslationFile, TRANSLATION_PAIRS } from './lib/english_translations.mjs';
import { buildReverseHints, buildWorklist, pickHeadwords } from './lib/english_worklist.mjs';
import { DICT_GS } from './lib/schema.mjs';
import { loadCedict, loadJmdict } from './lib/sources.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_DIR = resolve(SCRIPT_DIR, '../../.build/dictionary');
const FREQUENCY_COMMIT = '525f9b560de45753a5ea01069454e72e9aa541c6';
const FREQUENCY_URL = `https://raw.githubusercontent.com/hermitdave/FrequencyWords/${FREQUENCY_COMMIT}/content/2018/en/en_50k.txt`;
// Phrase words must be among this many commonest words.
const PHRASE_WORD_RANK = 5000;

const readArg = (name, fallback) => {
    const at = process.argv.indexOf(`--${name}`);
    return at >= 0 ? process.argv[at + 1] : fallback;
};

const readFrequency = () => {
    const path = resolve(WORK_DIR, 'frequency', `en_50k-${FREQUENCY_COMMIT.slice(0, 12)}.txt`);
    if (!existsSync(path)) {
        mkdirSync(dirname(path), { recursive: true });
        execFileSync('curl', ['-fsSL', '--retry', '3', '-o', path, FREQUENCY_URL]);
    }
    return readFileSync(path, 'utf8').split('\n').map((line) => line.split(' ')[0]).filter((w) => w !== '');
};

const main = async () => {
    const pair = readArg('pair', '');
    if (!TRANSLATION_PAIRS.includes(pair)) {
        throw new Error(`--pair must be one of ${TRANSLATION_PAIRS.join(', ')}`);
    }
    const wordCount = Number(readArg('words', '3000'));
    const phraseCount = Number(readArg('phrases', '1000'));

    const parsed = await readDumpAsync(fetchEnglishDump(WORK_DIR).path);
    const wordsByHeadword = new Map(parsed.words.map((w) => [w.headword, w]));
    const lemmaOf = new Map();
    for (const { form, lemma } of parsed.forms) {
        lemmaOf.set(form, [...(lemmaOf.get(form) ?? []), lemma]);
    }
    const headwords = pickHeadwords({
        frequency: readFrequency(), wordsByHeadword, lemmaOf, wordCount, phraseCount, phraseWordRank: PHRASE_WORD_RANK,
    });
    const own = readTranslationFile(pair);
    // Only a Taiwan-tagged 繁 equivalent counts as given here: the 教育部
    // check the build runs needs sources this script does not load, so a
    // sense the build might take from Wiktionary is listed as well.
    const hasEquivalent = (sense) => pickEquivalents(pair, sense, own, () => false) !== null;
    const rows = buildWorklist({
        pair, headwords, wordsByHeadword, hints: buildReverseHints(loadCedict(), loadJmdict(), DICT_GS), hasEquivalent,
    });

    const out = resolve(WORK_DIR, 'worklist', `${pair}.tsv`);
    mkdirSync(dirname(out), { recursive: true });
    const clean = (text) => text.replace(/[\t\n]+/g, ' ');
    writeFileSync(out, [
        'key\theadword\tpos\tdefinition\texamples\twiktionary\treverse',
        ...rows.map((r) => [r.key, r.headword, r.pos, r.definition, r.examples.join(' | '), r.wiktionary.join(' | '), r.reverse.join(' | ')]
            .map(clean).join('\t')),
    ].join('\n') + '\n');
    console.error(`${pair}: ${headwords.length} headwords, ${rows.length} senses to write → ${out}`);
};

main().catch((e) => { console.error(e); process.exit(1); });
