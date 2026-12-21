#!/usr/bin/env node
// =============================================================================
// tool/dictionary/translate/run_translation.mjs
//
// Sends one run of the model that writes English equivalents through the
// Message Batches API and takes the answers back (spec 字典.md 「模型怎麼寫」).
// The stages and what each does are in ../lib/translation_run.mjs; this file
// only talks to the API and keeps the state on disk.
//
// It runs in the job that can reach the API (Workload Identity Federation,
// fetch_identity_token.sh), which installs nothing but this folder's one
// dependency (the Anthropic SDK) and runs nothing but this repo's code: the
// sources were downloaded and read by prepare_translation.mjs in a job that
// can't.
//
// USAGE (from the repo root):
//   node tool/dictionary/translate/run_translation.mjs start --dir <dir> --pair <pair> --mode write|blindtest \
//        --write-model <id> [--review-model <id>]
//   node tool/dictionary/translate/run_translation.mjs advance --dir <dir> [--wait-minutes 300]
//
//   start    reads <dir>/items.json and <dir>/context.json, sends the first
//            stage and writes <dir>/state.json.
//   advance  waits for the stage in flight; when its batches end, takes the
//            answers and sends the next stage, until the run is done or
//            --wait-minutes pass. Run it again, with the same state, to go on.
//            When the run is done it writes <dir>/result.json.
//
// The state's stage is printed last, alone on its line, for the workflow.
// =============================================================================
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import Anthropic from '@anthropic-ai/sdk';

import {
    addUsage, createRunState, finishStage, planStage, readCheckContext, Stage, summarizeBlindTest,
    summarizeWrite, toBatchParams,
} from '../lib/translation_run.mjs';
import { JUDGE_MODEL, readAnswer, toCustomId, WRITE_MODELS } from '../lib/translation_batch.mjs';
import { TRANSLATION_PAIRS } from '../lib/english_translations.mjs';
import { MOE_TRANSLATION_PAIRS } from '../lib/moe_translations.mjs';

const POLL_MS = 60_000;

const readArg = (name, fallback) => {
    const at = process.argv.indexOf(`--${name}`);
    return at >= 0 ? process.argv[at + 1] : fallback;
};

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const writeJson = (path, value) => writeFileSync(path, `${JSON.stringify(value, null, 1)}\n`);
const sleepAsync = (ms) => new Promise((done) => { setTimeout(done, ms); });

// Sends the current stage's batches and records them in the state. A stage
// with nothing to send finishes at once, and the next one is tried.
const sendStageAsync = async (client, state, context) => {
    while (state.stage !== Stage.Done) {
        const planned = planStage(state);
        if (planned.length === 0) {
            finishStage(state, [], [], context);
            continue;
        }
        state.batches = [];
        for (const batch of planned) {
            const params = toBatchParams(state, batch);
            const created = await client.messages.batches.create({
                requests: params.map((p, index) => ({ custom_id: toCustomId(batch.kind, index), params: p })),
            });
            state.batches.push({
                batchId: created.id,
                model: batch.model,
                kind: batch.kind,
                chunkIds: batch.chunks.map((chunk) => chunk.map((item) => item.id)),
            });
            console.error(`${state.stage}: sent ${params.length} ${batch.kind} requests to ${batch.model} (${created.id})`);
        }
        return;
    }
};

// The answers of one ended batch: { ids, get(id) } over all its chunks.
const collectBatchAsync = async (client, state, batch) => {
    const found = new Map();
    let failed = 0;
    for await (const entry of await client.messages.batches.results(batch.batchId)) {
        const index = Number(entry.custom_id.slice(entry.custom_id.lastIndexOf('-') + 1));
        const chunk = (batch.chunkIds[index] ?? []).map((id) => ({ id }));
        if (entry.result.type !== 'succeeded') {
            failed += 1;
            continue;
        }
        const { message } = entry.result;
        // A judge request runs on the judge model, whatever candidate it scores.
        addUsage(state, batch.kind === 'judge' ? JUDGE_MODEL : batch.model, message.usage);
        const text = message.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
        if (message.stop_reason !== 'end_turn' || text === '') {
            failed += 1;
            continue;
        }
        try {
            for (const [id, answer] of readAnswer(text, chunk)) {
                found.set(id, answer);
            }
        } catch {
            failed += 1;
        }
    }
    if (failed > 0) {
        console.error(`${batch.batchId}: ${failed} requests gave no usable answer; their items count as unanswered`);
    }
    return { ids: batch.chunkIds.flat(), get: (id) => found.get(id) };
};

const writeResult = (dir, state) => {
    const result = state.mode === 'blindtest'
        ? { mode: state.mode, pair: state.pair, models: summarizeBlindTest(state), usage: state.usage }
        : { mode: state.mode, pair: state.pair, model: state.writeModels[0], reviewModel: state.reviewModel,
            ...summarizeWrite(state), usage: state.usage };
    writeJson(resolve(dir, 'result.json'), result);
};

const startAsync = async (client, dir) => {
    const pair = readArg('pair', '');
    const mode = readArg('mode', 'write');
    const pairs = [...TRANSLATION_PAIRS, ...MOE_TRANSLATION_PAIRS];
    if (!pairs.includes(pair) || !['write', 'blindtest'].includes(mode)) {
        throw new Error(`--pair must be one of ${pairs.join(', ')}; --mode write or blindtest`);
    }
    const writeModel = readArg('write-model', WRITE_MODELS[0]);
    if (!WRITE_MODELS.includes(writeModel)) {
        throw new Error(`--write-model must be one of ${WRITE_MODELS.join(', ')}`);
    }
    const items = readJson(resolve(dir, 'items.json'));
    const context = readCheckContext(readJson(resolve(dir, 'context.json')));
    const state = createRunState({
        pair,
        mode,
        items,
        writeModels: mode === 'blindtest' ? WRITE_MODELS : [writeModel],
        reviewModel: readArg('review-model', 'claude-opus-5-5'),
    });
    await sendStageAsync(client, state, context);
    writeJson(resolve(dir, 'state.json'), state);
    return state;
};

const advanceAsync = async (client, dir) => {
    const deadline = Date.now() + Number(readArg('wait-minutes', '300')) * 60_000;
    const state = readJson(resolve(dir, 'state.json'));
    const context = readCheckContext(readJson(resolve(dir, 'context.json')));
    while (state.stage !== Stage.Done) {
        const statuses = await Promise.all(state.batches.map((b) => client.messages.batches.retrieve(b.batchId)));
        if (statuses.every((s) => s.processing_status === 'ended')) {
            const answers = [];
            for (const batch of state.batches) {
                answers.push(await collectBatchAsync(client, state, batch));
            }
            finishStage(state, state.batches, answers, context);
            await sendStageAsync(client, state, context);
            writeJson(resolve(dir, 'state.json'), state);
            continue;
        }
        if (Date.now() + POLL_MS > deadline) {
            break;
        }
        await sleepAsync(POLL_MS);
    }
    if (state.stage === Stage.Done) {
        writeResult(dir, state);
    }
    writeJson(resolve(dir, 'state.json'), state);
    return state;
};

const main = async () => {
    const command = process.argv[2];
    const dir = resolve(readArg('dir', ''));
    if (!existsSync(resolve(dir, 'items.json'))) {
        throw new Error(`--dir ${dir} has no items.json (run prepare_translation.mjs first)`);
    }
    // Credentials come from the environment: the federation variables the
    // workflows set (ANTHROPIC_FEDERATION_RULE_ID, ANTHROPIC_ORGANIZATION_ID,
    // ANTHROPIC_IDENTITY_TOKEN_FILE), or ANTHROPIC_API_KEY for a local run.
    const client = new Anthropic();
    let state;
    if (command === 'start') {
        state = await startAsync(client, dir);
    } else if (command === 'advance') {
        state = await advanceAsync(client, dir);
    } else {
        throw new Error('the command must be start or advance');
    }
    console.log(state.stage);
};

main().catch((e) => { console.error(e); process.exit(1); });
