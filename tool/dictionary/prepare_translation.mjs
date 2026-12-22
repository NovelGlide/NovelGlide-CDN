#!/usr/bin/env node
// =============================================================================
// tool/dictionary/prepare_translation.mjs
//
// Gets one run of the model that writes English equivalents ready (spec
// 字典.md 「模型怎麼寫」): the items to send and what the checks need. It
// downloads and parses the sources, so it runs without the API key, in its
// own job; translate/run_translation.mjs then needs nothing but these files.
//
// USAGE:
//   node tool/dictionary/prepare_translation.mjs --pair en-zh-Hant --mode write [--count 1000]
//   node tool/dictionary/prepare_translation.mjs --pair en-ja --mode blindtest [--count 200]
//   node tool/dictionary/prepare_translation.mjs --pair zh-Hant-en --mode write [--count 1000]
//
//   write      the next `count` senses of the worklist (lib/english_worklist.mjs):
//              the commonest 3,000 words and 1,000 phrases, the senses with no
//              equivalent yet. Each run takes the next ones, because a sense
//              written by an earlier run has its row in the data file.
//   blindtest  `count` senses whose equivalents the pack already takes from
//              Wiktionary, with those equivalents as the reference the model
//              does not see.
//
// The zh-Hant-en and zh-Hant-ja pairs translate the 教育部 senses of the 繁
// packs instead (spec 字典.md 「綜合字典」, lib/moe_worklist.mjs). Their blind
// test is English only, against CC-CEDICT.
//
// Output (.build/dictionary/translate/<pair>/):
//   items.json    [{ id, headword, pos, key, definition, examples, hints, allusion?, reference? }]
//   context.json  the check context of lib/english_translation_checks.mjs, as JSON
// =============================================================================
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildScriptCharSets, checkEquivalent, readTaiwanTerms } from './lib/english_translation_checks.mjs';
import { pickEquivalents, readTranslationFile, TRANSLATION_PAIRS } from './lib/english_translations.mjs';
import { buildReverseHints, buildWorklist, pickHeadwords, SENSES_PER_WORD, toGlossKey } from './lib/english_worklist.mjs';
import { loadEnglishWordsAsync, PHRASE_WORD_RANK, readFrequency } from './lib/english_worklist_inputs.mjs';
import { pickBlindTestItems } from './lib/translation_batch.mjs';
import { DICT_GS } from './lib/schema.mjs';
import { loadCedict, loadIdioms, loadJmdict, loadMoedict } from './lib/sources.mjs';
import { readCsldRows, readRevisedJson } from './reading-map/build_taiwan_reading_map.mjs';
import { mergeIdiomWords, toIdiomWords } from './lib/moe_idioms.mjs';
import { buildRevisedPosIndex, readMoeWords } from './lib/moe_senses.mjs';
import {
    isMoePair, MOE_POS_PAIR, MOE_TRANSLATION_PAIRS, readMoeTranslationFile,
} from './lib/moe_translations.mjs';
import { buildMoeBlindTestItems, buildMoeItems, indexCedictGlosses } from './lib/moe_worklist.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_DIR = resolve(SCRIPT_DIR, '../../.build/dictionary');
const WORDS = 3000;
const PHRASES = 1000;
const MAX_HINTS = 8;
const MODES = ['write', 'blindtest'];

const readArg = (name, fallback) => {
    const at = process.argv.indexOf(`--${name}`);
    return at >= 0 ? process.argv[at + 1] : fallback;
};

// The 教育部 words a 繁 equivalent must be one of, as build_packs.mjs reads them.
const loadMoeWordsAsync = async () => {
    const moedict = await loadMoedict();
    const { idioms } = await loadIdioms();
    const words = new Set([...moedict.bySurface.keys(), ...idioms.keys()]);
    for (const entry of readRevisedJson()) {
        if (typeof entry?.title === 'string' && entry.title !== '') {
            words.add(entry.title);
        }
    }
    return words;
};

const writeOutput = (pair, mode, items, context) => {
    const outDir = resolve(WORK_DIR, 'translate', pair);
    mkdirSync(outDir, { recursive: true });
    writeFileSync(resolve(outDir, 'items.json'), `${JSON.stringify(items)}\n`);
    writeFileSync(resolve(outDir, 'context.json'), `${JSON.stringify({
        hantOnly: [...context.charSets.hantOnly],
        hansOnly: [...context.charSets.hansOnly],
        taiwanTerms: context.taiwanTerms,
        moeWords: [...context.moeWords],
    })}\n`);
    console.error(`${pair} ${mode}: ${items.length} items → ${outDir}`);
};

// The items of a zh-Hant-* run: the 教育部 senses (lib/moe_worklist.mjs), the
// 成語典 idioms' among them as the packs show them. The blind test keeps to
// the 簡編本 words it was first run on.
const prepareMoeAsync = async (pair, mode, count) => {
    if (mode === 'blindtest' && pair !== MOE_POS_PAIR) {
        throw new Error(`the blind test of the 教育部 senses is ${MOE_POS_PAIR} only`);
    }
    const cedict = loadCedict();
    const words = readMoeWords(await readCsldRows(), buildRevisedPosIndex(readRevisedJson()));
    const cedictByTrad = indexCedictGlosses(cedict);
    const items = mode === 'blindtest'
        ? buildMoeBlindTestItems({ words, cedictByTrad, count })
        : buildMoeItems({
            pair, cedictByTrad, count,
            words: mergeIdiomWords(words, toIdiomWords((await loadIdioms()).idioms)),
            ownRows: readMoeTranslationFile(pair),
            posRows: readMoeTranslationFile(MOE_POS_PAIR),
        });
    const context = { charSets: buildScriptCharSets(cedict), taiwanTerms: readTaiwanTerms(), moeWords: new Set() };
    writeOutput(pair, mode, items, context);
};

const main = async () => {
    const pair = readArg('pair', '');
    const mode = readArg('mode', 'write');
    const pairs = [...TRANSLATION_PAIRS, ...MOE_TRANSLATION_PAIRS];
    if (!pairs.includes(pair) || !MODES.includes(mode)) {
        throw new Error(`--pair must be one of ${pairs.join(', ')}; --mode one of ${MODES.join(', ')}`);
    }
    const count = Number(readArg('count', mode === 'write' ? '1000' : '200'));
    if (isMoePair(pair)) {
        await prepareMoeAsync(pair, mode, count);
        return;
    }

    const cedict = loadCedict();
    const context = {
        charSets: buildScriptCharSets(cedict),
        taiwanTerms: readTaiwanTerms(),
        moeWords: pair === 'en-zh-Hant' ? await loadMoeWordsAsync() : new Set(),
    };
    // The build shows a 繁 equivalent Wiktionary does not tag as Taiwan's only
    // when it passes the checks; the worklist and the reference follow it.
    const isHantAccepted = (word) => checkEquivalent('en-zh-Hant', word, context, false).length === 0;

    const { wordsByHeadword, lemmaOf } = await loadEnglishWordsAsync(WORK_DIR);
    const frequency = readFrequency(WORK_DIR);
    const hints = buildReverseHints(cedict, loadJmdict(), DICT_GS);
    const own = readTranslationFile(pair);

    let items;
    if (mode === 'write') {
        const headwords = pickHeadwords({
            frequency, wordsByHeadword, lemmaOf, wordCount: WORDS, phraseCount: PHRASES, phraseWordRank: PHRASE_WORD_RANK,
        });
        const rows = buildWorklist({
            pair, headwords, wordsByHeadword, hints,
            hasEquivalent: (sense) => pickEquivalents(pair, sense, own, isHantAccepted) !== null,
        });
        items = rows.slice(0, count).map((row) => ({
            id: row.key,
            headword: row.headword,
            pos: row.pos,
            key: row.key,
            definition: row.definition,
            examples: row.examples,
            hints: [...new Set([...row.wiktionary, ...row.reverse])].slice(0, MAX_HINTS),
        }));
    } else {
        const headwords = pickHeadwords({
            frequency, wordsByHeadword, lemmaOf, wordCount: WORDS, phraseCount: 0, phraseWordRank: PHRASE_WORD_RANK,
        });
        const reverse = hints[{ 'en-ja': 'ja', 'en-zh-Hant': 'zhHant', 'en-zh-Hans': 'zhHans' }[pair]];
        const candidates = [];
        for (const headword of headwords) {
            for (const sense of wordsByHeadword.get(headword).senses.slice(0, SENSES_PER_WORD)) {
                const picked = pickEquivalents(pair, sense, new Map(), isHantAccepted);
                if (picked) {
                    candidates.push({
                        id: sense.key,
                        headword,
                        pos: sense.pos,
                        key: sense.key,
                        definition: sense.definition,
                        examples: sense.examples,
                        // The reverse hints only: Wiktionary's own words are the answer.
                        hints: (reverse.get(toGlossKey(headword)) ?? []).slice(0, MAX_HINTS),
                        reference: picked.equivalents,
                    });
                }
            }
        }
        items = pickBlindTestItems(candidates, count);
    }

    writeOutput(pair, mode, items, context);
};

main().catch((e) => { console.error(e); process.exit(1); });
