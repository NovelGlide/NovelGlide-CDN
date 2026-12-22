#!/usr/bin/env node
// =============================================================================
// tool/dictionary/write_ja_senses.mjs
//
// Writes our own text for the 日 packs (lib/ja_senses.mjs) with a model that
// reads request files and leaves its answers beside them, such as Claude Code
// subagents. It calls no API.
//
// USAGE (from the repository root):
//   node tool/dictionary/write_ja_senses.mjs prepare
//       lists the senses with no row yet, common words first, and what the
//       checks need, in .build/dictionary/ja/.
//   node tool/dictionary/write_ja_senses.mjs start <run> --from <n> --count <n>
//       starts a run over that part of the list.
//   node tool/dictionary/write_ja_senses.mjs claim <run>
//       for an agent: names a request of the current step that nobody has
//       taken and where its answer goes, or says "none left".
//   node tool/dictionary/write_ja_senses.mjs check <run> <request>
//       for an agent: what is wrong with its answer to that request.
//   node tool/dictionary/write_ja_senses.mjs release <run>
//       gives back the taken requests that have no usable answer, once no
//       agent is working on them.
//   node tool/dictionary/write_ja_senses.mjs next <run>
//       takes the answers and writes the next step's requests. Repeat until it
//       says done.
//   node tool/dictionary/write_ja_senses.mjs apply <run> --model <model id>
//       adds the accepted rows to data/translations/ja*.tsv and lists the
//       senses that failed every round.
//
// A run's folder holds the guide of each step (write.md, review.md), the
// requests (<step><round>-<i>.jsonl) and the answers (the same name with
// .answer.json). A writer and a reviewer should be different agents.
// =============================================================================
import {
    appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildScriptCharSets, readTaiwanTerms } from './lib/english_translation_checks.mjs';
import { TRANSLATIONS_DIR } from './lib/english_translations.mjs';
import { readMainlandTerms } from './lib/hans_checks.mjs';
import { buildJaCheckContext } from './lib/ja_checks.mjs';
import { REVIEWER_GUIDE, WRITER_GUIDE } from './lib/ja_requests.mjs';
import {
    buildRequests, createJaRun, findAnswerProblems, listAcceptedLines, Outcome, Step, takeAnswers,
} from './lib/ja_run.mjs';
import { JA_FILES, readJaFile } from './lib/ja_senses.mjs';
import { buildJaItems } from './lib/ja_worklist.mjs';
import { loadCedict, loadJaFrequency, loadJmdictEntries } from './lib/sources.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_DIR = resolve(SCRIPT_DIR, '../../.build/dictionary/ja');

const readArg = (name) => {
    const at = process.argv.indexOf(`--${name}`);
    if (at < 0 || process.argv[at + 1] === undefined) {
        throw new Error(`--${name} is required`);
    }
    return process.argv[at + 1];
};

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
// Written aside, then moved: an agent may be reading the file.
const writeJson = (path, value) => {
    writeFileSync(`${path}.new`, `${JSON.stringify(value)}\n`);
    renameSync(`${path}.new`, path);
};

const prepare = () => {
    mkdirSync(WORK_DIR, { recursive: true });
    const entries = loadJmdictEntries();
    const files = Object.keys(JA_FILES).map(readJaFile);
    const items = buildJaItems({ entries, frequency: loadJaFrequency(), files });
    const { japaneseChars, hant, hans } = buildJaCheckContext({
        charSets: buildScriptCharSets(loadCedict()),
        taiwanTerms: readTaiwanTerms(),
        mainlandTerms: readMainlandTerms(),
        entries,
    });
    const toPlain = (script) => ({ ...script, foreignChars: [...script.foreignChars] });
    writeJson(resolve(WORK_DIR, 'items.json'), items);
    writeJson(resolve(WORK_DIR, 'context.json'), {
        japaneseChars: [...japaneseChars], hant: toPlain(hant), hans: toPlain(hans),
    });
    console.error(`${items.length} senses to write → ${WORK_DIR}`);
};

const readContext = () => {
    const { japaneseChars, hant, hans } = readJson(resolve(WORK_DIR, 'context.json'));
    const toScript = (script) => ({ ...script, foreignChars: new Set(script.foreignChars) });
    return { japaneseChars: new Set(japaneseChars), hant: toScript(hant), hans: toScript(hans) };
};

const readState = (runDir) => readJson(resolve(runDir, 'state.json'));
const toRequestName = (state, index) => `${state.step}${state.round}-${index}`;
const toAnswerPath = (runDir, name) => resolve(runDir, `${name}.answer.json`);
const toClaimPath = (runDir, name) => resolve(runDir, `${name}.claim`);
const readAnswerText = (runDir, name) => {
    const path = toAnswerPath(runDir, name);
    return existsSync(path) ? readFileSync(path, 'utf8') : '';
};

const saveStep = (runDir, state) => {
    if (state.step !== Step.Done) {
        buildRequests(state).forEach((text, i) => {
            writeFileSync(resolve(runDir, `${toRequestName(state, i)}.jsonl`), text);
        });
    }
    writeJson(resolve(runDir, 'state.json'), state);
    const counts = {};
    for (const { outcome } of Object.values(state.results)) {
        counts[outcome] = (counts[outcome] ?? 0) + 1;
    }
    const what = state.step === Step.Done ? Step.Done : `${state.step}${state.round}: ${state.chunks.length} requests`;
    console.error(`${what} ${JSON.stringify(counts)}`);
};

const start = (runDir) => {
    if (existsSync(resolve(runDir, 'state.json'))) {
        throw new Error(`${runDir} already holds a run`);
    }
    const from = Number(readArg('from'));
    const items = readJson(resolve(WORK_DIR, 'items.json')).slice(from, from + Number(readArg('count')));
    mkdirSync(runDir, { recursive: true });
    writeFileSync(resolve(runDir, `${Step.Write}.md`), WRITER_GUIDE);
    writeFileSync(resolve(runDir, `${Step.Review}.md`), REVIEWER_GUIDE);
    saveStep(runDir, createJaRun(items));
};

// Whether this call is the first to take the request.
const takeClaim = (runDir, name) => {
    try {
        writeFileSync(toClaimPath(runDir, name), '', { flag: 'wx' });
        return true;
    } catch (error) {
        if (error.code === 'EEXIST') {
            return false;
        }
        throw error;
    }
};

const claim = (runDir) => {
    const state = readState(runDir);
    const name = state.chunks.map((_, i) => toRequestName(state, i)).find((n) => takeClaim(runDir, n));
    console.log(name === undefined
        ? 'none left'
        : `request ${name}\nread:   ${resolve(runDir, `${name}.jsonl`)}\nanswer: ${toAnswerPath(runDir, name)}`);
};

const check = (runDir) => {
    const state = readState(runDir);
    const name = process.argv[4];
    const index = state.chunks.findIndex((_, i) => toRequestName(state, i) === name);
    if (index < 0) {
        throw new Error(`"${name}" is not a request of the current step`);
    }
    const { problems } = findAnswerProblems(state, index, readAnswerText(runDir, name), readContext());
    console.log(problems.length === 0 ? 'ok' : problems.join('\n'));
};

const release = (runDir) => {
    const state = readState(runDir);
    const context = readContext();
    const names = state.chunks.map((_, i) => toRequestName(state, i));
    const open = names.filter((name, i) => !findAnswerProblems(state, i, readAnswerText(runDir, name), context).isUsable);
    open.forEach((name) => rmSync(toClaimPath(runDir, name), { force: true }));
    console.error(`${open.length} of ${names.length} requests to answer: ${open.join(' ')}`);
};

const next = (runDir) => {
    const state = readState(runDir);
    const texts = state.chunks.map((_, i) => readAnswerText(runDir, toRequestName(state, i)));
    const failures = takeAnswers(state, texts, readContext());
    if (failures.length > 0) {
        throw new Error(`${state.step}${state.round} is not complete:\n${failures.join('\n')}`);
    }
    saveStep(runDir, state);
};

const apply = (runDir) => {
    const state = readState(runDir);
    if (state.step !== Step.Done) {
        throw new Error(`the run is still at ${state.step}${state.round}`);
    }
    const lines = listAcceptedLines(state, `model:${readArg('model')}`);
    for (const [name, header] of Object.entries(JA_FILES)) {
        const path = resolve(TRANSLATIONS_DIR, `${name}.tsv`);
        const own = readJaFile(name);
        const fresh = lines[name].filter((line) => !own.has(line.split('\t')[header.indexOf('key')]));
        if (!existsSync(path)) {
            writeFileSync(path, `${header.join('\t')}\n`);
        }
        appendFileSync(path, fresh.map((line) => `${line}\n`).join(''));
        console.error(`${name}: ${fresh.length} rows added, ${readJaFile(name).size} in all`);
    }
    for (const item of state.items) {
        const { outcome, problem } = state.results[item.key];
        if (outcome === Outcome.Failed) {
            console.error(`failed: ${item.word} ${item.key}: ${problem}`);
        }
    }
};

const main = () => {
    const [command, run] = process.argv.slice(2);
    const commands = { start, claim, check, release, next, apply };
    if (command === 'prepare') {
        prepare();
        return;
    }
    if (!Object.hasOwn(commands, command ?? '') || !/^[\w-]+$/.test(run ?? '')) {
        throw new Error(`usage: write_ja_senses.mjs prepare | ${Object.keys(commands).join(' | ')} <run>`);
    }
    commands[command](resolve(WORK_DIR, run));
};

main();
