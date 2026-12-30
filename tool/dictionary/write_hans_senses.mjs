#!/usr/bin/env node
// =============================================================================
// tool/dictionary/write_hans_senses.mjs
//
// Writes the senses of the 简 packs (lib/hans_senses.mjs) with a model that
// reads request files and leaves its answers beside them, such as Claude Code
// subagents. It calls no API.
//
// USAGE (from the repository root):
//   node tool/dictionary/write_hans_senses.mjs prepare
//       lists the senses with no row yet and what the checks need, in
//       .build/dictionary/hans/. Needs the opencc CLI.
//   node tool/dictionary/write_hans_senses.mjs start <run> --from <n> --count <n>
//       starts a run over that part of the list.
//   node tool/dictionary/write_hans_senses.mjs next <run>
//       takes the answers and writes the next step's requests. Repeat until it
//       says done. An answer file missing or not readable is named, and the
//       step waits for it.
//   node tool/dictionary/write_hans_senses.mjs apply <run> --model <model id>
//       adds the accepted rows to data/translations/zh-Hans*.tsv and lists the
//       senses that failed every round.
//
// The requests of a step are .build/dictionary/hans/<run>/<step><round>-<i>.md;
// the answer to one is the same name with .json. A request says itself what to
// answer: a writer and a reviewer should be different agents.
// =============================================================================
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildScriptCharSets } from './lib/english_translation_checks.mjs';
import { TRANSLATIONS_DIR } from './lib/english_translations.mjs';
import { indexCedictReadings, readMainlandTerms } from './lib/hans_checks.mjs';
import {
    createHansRun, listAcceptedRows, Outcome, planRequests, Step, takeAnswers,
} from './lib/hans_run.mjs';
import { HANS_HEADER, HANS_NAME, readHansFile } from './lib/hans_senses.mjs';
import { buildHansItems } from './lib/hans_worklist.mjs';
import { mergeIdiomWords, toIdiomWords } from './lib/moe_idioms.mjs';
import { listMoeSegments, normalizeMoeSegments } from './lib/moe_overlap.mjs';
import { buildRevisedPosIndex, readMoeWords } from './lib/moe_senses.mjs';
import { readOwnWords } from './lib/own_senses.mjs';
import {
    MOE_ALLUSION_HEADER, MOE_POS_PAIR, readMoeAllusionFile, readMoeTranslationFile, toMoeAllusionLine,
} from './lib/moe_translations.mjs';
import { assertOpenccAvailable, t2sBatch } from './lib/opencc.mjs';
import { loadCedict, loadIdioms } from './lib/sources.mjs';
import { readCsldRows, readIdiomsRows, readRevisedJson } from './reading-map/build_taiwan_reading_map.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_DIR = resolve(SCRIPT_DIR, '../../.build/dictionary/hans');
const T2S_BATCH = 20000;

const readArg = (name) => {
    const at = process.argv.indexOf(`--${name}`);
    if (at < 0 || process.argv[at + 1] === undefined) {
        throw new Error(`--${name} is required`);
    }
    return process.argv[at + 1];
};

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const writeJson = (path, value) => writeFileSync(path, `${JSON.stringify(value)}\n`);

const t2sAll = (strings) => {
    const out = [];
    for (let i = 0; i < strings.length; i += T2S_BATCH) {
        out.push(...t2sBatch(strings.slice(i, i + T2S_BATCH)));
    }
    return out;
};

// Each headword's plain conversion: CC-CEDICT's when it pairs the word with
// one Simplified form, else opencc's.
const buildSimplifiedByWord = (words, cedict) => {
    const formsByTrad = new Map();
    for (const { trad, simp } of cedict) {
        formsByTrad.set(trad, (formsByTrad.get(trad) ?? new Set()).add(simp));
    }
    const headwords = [...new Set(words.map((word) => word.headword))];
    return new Map(t2sAll(headwords).map((converted, i) => {
        const forms = [...formsByTrad.get(headwords[i]) ?? []];
        return [headwords[i], forms.length === 1 ? forms[0] : converted];
    }));
};

// Characters CC-CEDICT simplifies but the mainland standard keeps (扞格).
const MAINLAND_KEPT = new Set(['扞']);

const prepareAsync = async () => {
    assertOpenccAvailable();
    mkdirSync(WORK_DIR, { recursive: true });
    const cedict = loadCedict();
    const csldRows = await readCsldRows();
    const revised = readRevisedJson();
    const words = mergeIdiomWords(
        [...readMoeWords(csldRows, buildRevisedPosIndex(revised)), ...readOwnWords()],
        toIdiomWords((await loadIdioms()).idioms),
    );
    const readingsBySimp = indexCedictReadings(cedict);
    const items = buildHansItems({
        words,
        hansRows: readHansFile(),
        englishRows: readMoeTranslationFile(MOE_POS_PAIR),
        englishAllusions: readMoeAllusionFile(MOE_POS_PAIR),
        simplifiedByWord: buildSimplifiedByWord(words, cedict),
        readingsBySimp,
    });
    writeJson(resolve(WORK_DIR, 'items.json'), items);
    writeJson(resolve(WORK_DIR, 'context.json'), {
        hantOnly: [...buildScriptCharSets(cedict).hantOnly].filter((c) => !MAINLAND_KEPT.has(c)),
        readings: [...readingsBySimp],
        corpus: normalizeMoeSegments(listMoeSegments(csldRows, await readIdiomsRows(), revised), t2sAll),
    });
    console.error(`${items.length} senses to write → ${WORK_DIR}`);
};

const readContext = () => {
    const { hantOnly, readings, corpus } = readJson(resolve(WORK_DIR, 'context.json'));
    return {
        hantOnly: new Set(hantOnly), readingsBySimp: new Map(readings), corpus, mainlandTerms: readMainlandTerms(),
    };
};

const toRequestName = (state, index) => `${state.step}${state.round}-${index}`;

const countOutcomes = (state) => {
    const counts = {};
    for (const { outcome } of Object.values(state.results)) {
        counts[outcome] = (counts[outcome] ?? 0) + 1;
    }
    return JSON.stringify(counts);
};

const saveStep = (runDir, state) => {
    const requests = state.step === Step.Done ? [] : planRequests(state);
    requests.forEach((text, i) => writeFileSync(resolve(runDir, `${toRequestName(state, i)}.md`), text));
    writeJson(resolve(runDir, 'state.json'), state);
    console.error(state.step === Step.Done
        ? `done ${countOutcomes(state)}`
        : `${state.step}${state.round}: ${requests.length} requests ${countOutcomes(state)}`);
};

const start = (runDir) => {
    if (existsSync(resolve(runDir, 'state.json'))) {
        throw new Error(`${runDir} already holds a run`);
    }
    const from = Number(readArg('from'));
    const items = readJson(resolve(WORK_DIR, 'items.json')).slice(from, from + Number(readArg('count')));
    mkdirSync(runDir, { recursive: true });
    saveStep(runDir, createHansRun(items));
};

const next = (runDir) => {
    const state = readJson(resolve(runDir, 'state.json'));
    const texts = state.chunks.map((_, i) => {
        const path = resolve(runDir, `${toRequestName(state, i)}.json`);
        return existsSync(path) ? readFileSync(path, 'utf8') : undefined;
    });
    const failures = takeAnswers(state, texts, readContext());
    if (failures.length > 0) {
        throw new Error(`${state.step}${state.round} is not complete:\n${failures.join('\n')}`);
    }
    saveStep(runDir, state);
};

// Adds `lines` to a data file, with its header when it is new.
const appendLines = (name, header, lines) => {
    const path = resolve(TRANSLATIONS_DIR, name);
    if (lines.length === 0) {
        return;
    }
    if (!existsSync(path)) {
        writeFileSync(path, `${header.join('\t')}\n`);
    }
    appendFileSync(path, `${lines.join('\n')}\n`);
};

const apply = (runDir) => {
    const state = readJson(resolve(runDir, 'state.json'));
    if (state.step !== Step.Done) {
        throw new Error(`the run is still at ${state.step}${state.round}`);
    }
    const own = readHansFile();
    const { lines, origins } = listAcceptedRows(state, `model:${readArg('model')}`);
    const keyColumn = HANS_HEADER.indexOf('key');
    const fresh = lines.filter((line) => !own.has(line.split('\t')[keyColumn]));
    appendLines(`${HANS_NAME}.tsv`, HANS_HEADER, fresh);
    const ownOrigins = readMoeAllusionFile(HANS_NAME);
    appendLines(`${HANS_NAME}.allusions.tsv`, MOE_ALLUSION_HEADER, origins
        .filter(([key]) => !ownOrigins.has(key))
        .map(([key, origin]) => toMoeAllusionLine({ key }, origin)));
    console.error(`${fresh.length} rows added, ${readHansFile().size} in all`);
    for (const item of state.items) {
        const { outcome, problem } = state.results[item.key];
        if (outcome === Outcome.Failed) {
            console.error(`failed: ${item.word} ${item.key}: ${problem}`);
        }
    }
};

const main = async () => {
    const [command, run] = process.argv.slice(2);
    const commands = { start, next, apply };
    if (command === 'prepare') {
        await prepareAsync();
        return;
    }
    if (!Object.hasOwn(commands, command ?? '') || !/^[\w-]+$/.test(run ?? '')) {
        throw new Error('usage: write_hans_senses.mjs prepare | start <run> | next <run> | apply <run>');
    }
    commands[command](resolve(WORK_DIR, run));
};

main().catch((error) => { console.error(error); process.exit(1); });
