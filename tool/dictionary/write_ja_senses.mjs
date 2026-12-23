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
//       lists the senses, common words first, and what the checks need, in
//       .build/dictionary/ja/.
//   node tool/dictionary/write_ja_senses.mjs start <run> --count <n> [--kind <kind>]
//       starts a run over the next senses that have no row and are in no other
//       run, all or of one kind (KIND_HINTS in lib/ja_requests.mjs).
//   node tool/dictionary/write_ja_senses.mjs take <run> [<kind>]
//       for an agent: prints a request of the current step that nobody has
//       taken, or "none left".
//   node tool/dictionary/write_ja_senses.mjs submit <run> <request> [--last]
//       for an agent: takes its answer from standard input. Prints what is
//       wrong with it, for the agent to send those lines again, or, when it is
//       good, the next request (none with --last).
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
// requests (<step><round>/<kind>/<i>.txt) and the answers (the same name with
// .answer.txt). An agent makes one call per request, so it reads its context
// again as few times as can be. A writer and a reviewer should be different
// agents.
// =============================================================================
import {
    appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildScriptCharSets, readTaiwanTerms } from './lib/english_translation_checks.mjs';
import { TRANSLATIONS_DIR } from './lib/english_translations.mjs';
import { readMainlandTerms } from './lib/hans_checks.mjs';
import { buildJaCheckContext } from './lib/ja_checks.mjs';
import { findKind, KIND_HINTS, REVIEWER_GUIDE, WRITER_GUIDE } from './lib/ja_requests.mjs';
import {
    buildRequests, createJaRun, findAnswerProblems, listAcceptedLines, Outcome, Step, takeAnswers,
} from './lib/ja_run.mjs';
import { JA_FILES, readJaFile } from './lib/ja_senses.mjs';
import { buildTextSimplifier, listSimplifierPairs } from './lib/ja_simplifier.mjs';
import { buildJaItems, pickJaItems } from './lib/ja_worklist.mjs';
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
    const cedict = loadCedict();
    const items = buildJaItems({ entries, frequency: loadJaFrequency() });
    const { japaneseChars, hant, hans } = buildJaCheckContext({
        charSets: buildScriptCharSets(cedict),
        taiwanTerms: readTaiwanTerms(),
        mainlandTerms: readMainlandTerms(),
        entries,
    });
    const toPlain = (script) => ({ ...script, foreignChars: [...script.foreignChars] });
    writeJson(resolve(WORK_DIR, 'items.json'), items);
    writeJson(resolve(WORK_DIR, 'context.json'), {
        japaneseChars: [...japaneseChars],
        hant: toPlain(hant),
        hans: toPlain(hans),
        simplifierPairs: listSimplifierPairs(cedict),
    });
    console.error(`${items.length} senses → ${WORK_DIR}`);
};

const readContext = () => {
    const { japaneseChars, hant, hans, simplifierPairs } = readJson(resolve(WORK_DIR, 'context.json'));
    const toScript = (script) => ({ ...script, foreignChars: new Set(script.foreignChars) });
    return {
        japaneseChars: new Set(japaneseChars),
        hant: toScript(hant),
        hans: toScript(hans),
        simplify: buildTextSimplifier(simplifierPairs),
    };
};

const readState = (runDir) => readJson(resolve(runDir, 'state.json'));
const toRequestName = (state, index) => `${state.step}${state.round}/${state.chunks[index].kind}/${index}`;
const listRequestNames = (state) => state.chunks.map((_, i) => toRequestName(state, i));
const toRequestPath = (runDir, name) => resolve(runDir, `${name}.txt`);
const toAnswerPath = (runDir, name) => resolve(runDir, `${name}.answer.txt`);
const toClaimPath = (runDir, name) => resolve(runDir, `${name}.claim`);
const readAnswerText = (runDir, name) => {
    const path = toAnswerPath(runDir, name);
    return existsSync(path) ? readFileSync(path, 'utf8') : '';
};

const saveStep = (runDir, state, { simplify }) => {
    if (state.step !== Step.Done) {
        buildRequests(state, simplify).forEach((text, i) => {
            const path = toRequestPath(runDir, toRequestName(state, i));
            mkdirSync(dirname(path), { recursive: true });
            writeFileSync(path, text);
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

// The senses other runs are at work on.
const listTakenKeys = () => {
    const states = readdirSync(WORK_DIR)
        .map((name) => resolve(WORK_DIR, name))
        .filter((dir) => existsSync(resolve(dir, 'state.json')))
        .map(readState)
        .filter((state) => state.step !== Step.Done);
    return new Set(states.flatMap((state) => state.items.map((item) => item.key)));
};

const start = (runDir) => {
    if (existsSync(resolve(runDir, 'state.json'))) {
        throw new Error(`${runDir} already holds a run`);
    }
    const kind = process.argv.includes('--kind') ? readArg('kind') : '';
    if (kind !== '' && !Object.hasOwn(KIND_HINTS, kind)) {
        throw new Error(`--kind must be one of ${Object.keys(KIND_HINTS).join(', ')}`);
    }
    const items = pickJaItems({
        items: readJson(resolve(WORK_DIR, 'items.json')),
        files: Object.fromEntries(Object.keys(JA_FILES).map((name) => [name, readJaFile(name)])),
        taken: listTakenKeys(),
        count: Number(readArg('count')),
        isWanted: (item) => kind === '' || findKind(item) === kind,
    });
    mkdirSync(runDir, { recursive: true });
    writeFileSync(resolve(runDir, `${Step.Write}.md`), WRITER_GUIDE);
    writeFileSync(resolve(runDir, `${Step.Review}.md`), REVIEWER_GUIDE);
    saveStep(runDir, createJaRun(items), readContext());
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

const printNextRequest = (runDir, state, kind) => {
    const name = listRequestNames(state)
        .find((candidate, i) => (kind === undefined || state.chunks[i].kind === kind) && takeClaim(runDir, candidate));
    console.log(name === undefined ? 'none left' : `request ${name}\n${readFileSync(toRequestPath(runDir, name), 'utf8')}`);
};

const take = (runDir) => {
    printNextRequest(runDir, readState(runDir), process.argv[4]);
};

const submit = (runDir) => {
    const state = readState(runDir);
    const [name, option] = process.argv.slice(4);
    const index = listRequestNames(state).indexOf(name);
    if (index < 0) {
        throw new Error(`"${name}" is not a request of the current step`);
    }
    // Lines sent again are added to those of a write answer, where the last one
    // for a sense counts; a review is sent whole.
    const before = state.step === Step.Write ? readAnswerText(runDir, name) : '';
    const text = `${before}${readFileSync(0, 'utf8').trim()}\n`;
    writeFileSync(toAnswerPath(runDir, name), text);
    const { problems } = findAnswerProblems(state, index, text, readContext());
    if (problems.length > 0) {
        console.log(problems.join('\n'));
        return;
    }
    console.log('ok, saved');
    if (option !== '--last') {
        printNextRequest(runDir, state, state.chunks[index].kind);
    }
};

const release = (runDir) => {
    const state = readState(runDir);
    const context = readContext();
    const names = listRequestNames(state);
    const open = names.filter((name, i) => !findAnswerProblems(state, i, readAnswerText(runDir, name), context).isUsable);
    open.forEach((name) => rmSync(toClaimPath(runDir, name), { force: true }));
    console.error(`${open.length} of ${names.length} requests to answer: ${open.join(' ')}`);
};

const next = (runDir) => {
    const state = readState(runDir);
    const context = readContext();
    const texts = listRequestNames(state).map((name) => readAnswerText(runDir, name));
    const failures = takeAnswers(state, texts, context);
    if (failures.length > 0) {
        throw new Error(`${state.step}${state.round} is not complete:\n${failures.join('\n')}`);
    }
    saveStep(runDir, state, context);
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
    const commands = { start, take, submit, release, next, apply };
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
