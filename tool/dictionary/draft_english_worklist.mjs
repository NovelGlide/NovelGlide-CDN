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
// The frequency list and the dump come from lib/english_worklist_inputs.mjs.
// =============================================================================
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { pickEquivalents, readTranslationFile, TRANSLATION_PAIRS } from './lib/english_translations.mjs';
import { buildReverseHints, buildWorklist, pickHeadwords } from './lib/english_worklist.mjs';
import { loadEnglishWordsAsync, PHRASE_WORD_RANK, readFrequency } from './lib/english_worklist_inputs.mjs';
import { DICT_GS } from './lib/schema.mjs';
import { loadCedict, loadJmdict } from './lib/sources.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_DIR = resolve(SCRIPT_DIR, '../../.build/dictionary');

const readArg = (name, fallback) => {
    const at = process.argv.indexOf(`--${name}`);
    return at >= 0 ? process.argv[at + 1] : fallback;
};

const main = async () => {
    const pair = readArg('pair', '');
    if (!TRANSLATION_PAIRS.includes(pair)) {
        throw new Error(`--pair must be one of ${TRANSLATION_PAIRS.join(', ')}`);
    }
    const wordCount = Number(readArg('words', '3000'));
    const phraseCount = Number(readArg('phrases', '1000'));

    const { wordsByHeadword, lemmaOf } = await loadEnglishWordsAsync(WORK_DIR);
    const headwords = pickHeadwords({
        frequency: readFrequency(WORK_DIR), wordsByHeadword, lemmaOf, wordCount, phraseCount, phraseWordRank: PHRASE_WORD_RANK,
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
