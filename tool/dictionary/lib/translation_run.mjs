// =============================================================================
// tool/dictionary/lib/translation_run.mjs
//
// The steps of one run of the model that writes English equivalents (spec
// 字典.md 「模型怎麼寫」), as a state that moves from stage to stage. Pure: the
// runner (translate/run_translation.mjs) sends the requests a stage plans,
// waits for the batch, hands the answers back here and saves the state, so a
// run that stops can go on from where it was.
//
// Write mode, for the items prepare_translation.mjs picked:
//   write1   the write model writes every item;
//            the checks (english_translation_checks.mjs) run on what it wrote;
//   review1  the review model judges what passed, without the writer's reasons;
//   write2   what failed the checks or the review, or got no answer, is
//            written again, with the rejected answer and why;
//            the checks run again: what still fails is not written;
//   review2  the review model judges the rewrites: what it still rejects is
//            listed for Kai, not written;
//   done.
//
// Blind-test mode, for items whose reference equivalents Wiktionary gives:
//   write    every candidate model writes every item;
//   judge    an answer that shares no equivalent with the reference goes to
//            the judge, which sees the reference;
//   done.    A model passes a language at PASS_RATE.
// =============================================================================

import { keepListedEquivalents } from './english_translation_checks.mjs';
import {
    isMoePair, MAX_ALLUSION_CHARS, MAX_DEFINITION_CHARS, toMoeAllusionLine, toMoeTranslationLine,
} from './moe_translations.mjs';
import {
    buildJudgeParams, buildReviewParams, buildWriteParams, chunkItems, isReferenceMatch, readAllusion, readDefinition, readEquivalents,
    readPos, toTranslationLine,
} from './translation_batch.mjs';

export const PASS_RATE = 0.95;

export const Stage = Object.freeze({
    Write1: 'write1',
    Review1: 'review1',
    Write2: 'write2',
    Review2: 'review2',
    Write: 'write',
    Judge: 'judge',
    Done: 'done',
});

const NO_ANSWER = 'no answer';

// The check context of english_translation_checks.mjs from the JSON
// prepare_translation.mjs wrote.
export const readCheckContext = (json) => ({
    charSets: { hantOnly: new Set(json.hantOnly), hansOnly: new Set(json.hansOnly) },
    taiwanTerms: json.taiwanTerms,
    moeWords: new Set(json.moeWords),
});

export const createRunState = ({ pair, mode, items, writeModels, reviewModel }) => ({
    version: 1,
    pair,
    mode,
    writeModels,
    reviewModel,
    stage: mode === 'blindtest' ? Stage.Write : Stage.Write1,
    items,
    // Write mode: id → { equivalents, problem, outcome }.
    results: {},
    // Blind test: model → id → { equivalents, verdict }.
    blind: Object.fromEntries((mode === 'blindtest' ? writeModels : []).map((model) => [model, {}])),
    // The batches of the stage in flight: [{ batchId, model, kind, chunks }].
    batches: [],
    usage: {},
});

const itemsByIds = (state, ids) => {
    const wanted = new Set(ids);
    return state.items.filter((item) => wanted.has(item.id));
};

const idsWith = (state, outcome) => Object.entries(state.results)
    .filter(([, result]) => result.outcome === outcome)
    .map(([id]) => id);

// What the current stage sends: one entry per batch, { model, kind, chunks },
// each chunk an array of items ready for translation_batch.mjs's builders.
// An empty list means the stage has nothing to send and finishStage can run
// at once.
export const planStage = (state) => {
    const [writeModel] = state.writeModels;
    switch (state.stage) {
    case Stage.Write1:
        return [{ model: writeModel, kind: 'write', chunks: chunkItems(state.items) }];
    case Stage.Review1:
    case Stage.Review2: {
        const items = itemsByIds(state, idsWith(state, 'checked')).map((item) => ({
            ...item,
            equivalents: state.results[item.id].equivalents,
            translatedDefinition: state.results[item.id].definition,
            translatedAllusion: state.results[item.id].allusion,
            writtenPos: state.results[item.id].pos,
        }));
        return items.length ? [{ model: state.reviewModel, kind: 'review', chunks: chunkItems(items) }] : [];
    }
    case Stage.Write2: {
        const items = itemsByIds(state, idsWith(state, 'rejected')).map((item) => {
            const { outcome: _outcome, ...rejected } = state.results[item.id];
            return { ...item, rejected };
        });
        return items.length ? [{ model: writeModel, kind: 'write', chunks: chunkItems(items) }] : [];
    }
    case Stage.Write:
        return state.writeModels.map((model) => ({ model, kind: 'write', chunks: chunkItems(state.items) }));
    case Stage.Judge:
        return state.writeModels.flatMap((model) => {
            const items = state.items
                .filter((item) => state.blind[model][item.id].verdict === 'judge')
                .map((item) => ({ ...item, equivalents: state.blind[model][item.id].equivalents }));
            return items.length ? [{ model, kind: 'judge', chunks: chunkItems(items) }] : [];
        });
    default:
        return [];
    }
};

// The build params of one planned batch's requests, in chunk order.
export const toBatchParams = (state, planned) => planned.chunks.map((chunk) => {
    if (planned.kind === 'write') {
        return buildWriteParams(state.pair, planned.model, chunk);
    }
    if (planned.kind === 'review') {
        return buildReviewParams(state.pair, planned.model, chunk);
    }
    return buildJudgeParams(state.pair, chunk);
});

// A written answer after the checks: the equivalents kept (a 繁 word the
// 教育部 dictionaries do not list is dropped) and what is wrong with them,
// '' when nothing is. An answer left with nothing is no answer.
const checkAnswer = (pair, written, context) => {
    const { kept, problems } = keepListedEquivalents(pair, written, context);
    const dropped = written.filter((word) => !kept.includes(word));
    if (kept.length === 0) {
        return { equivalents: kept, dropped, problem: NO_ANSWER };
    }
    return { equivalents: kept, dropped, problem: problems.join('; ') };
};

const HAN = /\p{Script=Han}/u;

// What is wrong with the rest of a 教育部 sense's answer: its translated
// definition, allusion (for an idiom that has one) and part of speech, and
// Chinese characters in an English equivalent. '' when nothing is.
const checkMoeAnswer = (pair, item, { equivalents, definition, allusion, pos }) => {
    const problems = [];
    if (definition === '') {
        problems.push('no translated definition');
    } else if ([...definition].length > MAX_DEFINITION_CHARS) {
        problems.push(`definition longer than ${MAX_DEFINITION_CHARS} characters`);
    }
    if (item.allusion && allusion === '') {
        problems.push('no translated allusion');
    } else if ([...allusion].length > MAX_ALLUSION_CHARS) {
        problems.push(`allusion longer than ${MAX_ALLUSION_CHARS} characters`);
    }
    if (pos === '') {
        problems.push('no part of speech');
    }
    if (pair === 'zh-Hant-en') {
        for (const word of equivalents.filter((w) => HAN.test(w))) {
            problems.push(`"${word}": Chinese characters in an English equivalent`);
        }
    }
    return problems.join('; ');
};

// Write answers → results, after the checks. `final` is the second round:
// a failure is no longer sent back.
const takeWriteAnswers = (state, answers, context, final) => {
    const isMoe = isMoePair(state.pair);
    for (const id of answers.ids) {
        const entry = answers.get(id);
        const checked = checkAnswer(state.pair, readEquivalents(entry), context);
        const result = { equivalents: checked.equivalents, problem: checked.problem };
        if (isMoe) {
            const item = state.items.find((it) => it.id === id);
            result.definition = readDefinition(entry);
            result.allusion = item.allusion ? readAllusion(entry) : '';
            result.pos = readPos(state.pair, item, entry);
            const more = entry ? checkMoeAnswer(state.pair, item, result) : '';
            result.problem = [result.problem, more].filter((p) => p !== '').join('; ');
        }
        let outcome = 'checked';
        if (result.problem !== '') {
            outcome = final ? 'unwritten' : 'rejected';
        }
        state.results[id] = { ...result, outcome };
    }
};

// Review answers → results. An item the review leaves out counts as not ok.
const takeReviewAnswers = (state, answers, final) => {
    for (const id of answers.ids) {
        const entry = answers.get(id);
        const result = state.results[id];
        if (entry?.ok === true) {
            result.outcome = 'accepted';
        } else {
            result.outcome = final ? 'forKai' : 'rejected';
            result.problem = entry ? String(entry.problem || 'rejected by the review') : NO_ANSWER;
        }
    }
};

const takeBlindWrites = (state, model, answers, context) => {
    for (const id of answers.ids) {
        const item = state.items.find((it) => it.id === id);
        const { equivalents, dropped, problem } = checkAnswer(state.pair, readEquivalents(answers.get(id)), context);
        let verdict = 'judge';
        if (problem !== '') {
            verdict = equivalents.length ? 'failedChecks' : 'noAnswer';
        } else if (isReferenceMatch(equivalents, item.reference)) {
            verdict = 'match';
        }
        state.blind[model][id] = { equivalents, dropped, verdict, problem };
    }
};

const takeJudgeAnswers = (state, model, answers) => {
    for (const id of answers.ids) {
        const entry = answers.get(id);
        state.blind[model][id].verdict = entry?.acceptable === true ? 'acceptable' : 'wrong';
    }
};

const NEXT_STAGE = {
    [Stage.Write1]: Stage.Review1,
    [Stage.Review1]: Stage.Write2,
    [Stage.Write2]: Stage.Review2,
    [Stage.Review2]: Stage.Done,
    [Stage.Write]: Stage.Judge,
    [Stage.Judge]: Stage.Done,
};

// Takes the answers of the stage's batches and moves to the next stage.
// `answers[i]` belongs to `planned[i]`: { ids, get(id) }, where ids are all
// the items the batch asked about and get(id) is the answer entry, or
// undefined when there was none (an errored request, an item left out).
export const finishStage = (state, planned, answers, context) => {
    planned.forEach((batch, i) => {
        const got = answers[i];
        switch (state.stage) {
        case Stage.Write1:
        case Stage.Write2:
            takeWriteAnswers(state, got, context, state.stage === Stage.Write2);
            break;
        case Stage.Review1:
        case Stage.Review2:
            takeReviewAnswers(state, got, state.stage === Stage.Review2);
            break;
        case Stage.Write:
            takeBlindWrites(state, batch.model, got, context);
            break;
        default:
            takeJudgeAnswers(state, batch.model, got);
        }
    });
    state.stage = NEXT_STAGE[state.stage];
    state.batches = [];
    return state;
};

// Token use, added up per model.
export const addUsage = (state, model, usage) => {
    const total = state.usage[model] ?? { input_tokens: 0, output_tokens: 0 };
    total.input_tokens += usage?.input_tokens ?? 0;
    total.output_tokens += usage?.output_tokens ?? 0;
    state.usage[model] = total;
};

// What a finished write run gives: the data-file lines of the accepted items
// and the allusion-file lines of those that have an allusion (and the items
// themselves, for the sample a person reviews), what the review still
// rejects, and what was not written and why.
export const summarizeWrite = (state) => {
    const [writeModel] = state.writeModels;
    const lines = [];
    const allusionLines = [];
    const accepted = [];
    const forKai = [];
    const unwritten = [];
    for (const item of state.items) {
        const result = state.results[item.id];
        const row = {
            headword: item.headword, pos: result?.pos || item.pos, key: item.key, definition: item.definition,
            equivalents: result?.equivalents ?? [], problem: result?.problem ?? NO_ANSWER,
            ...(result?.definition ? { translatedDefinition: result.definition } : {}),
            ...(result?.allusion ? { translatedAllusion: result.allusion } : {}),
        };
        if (result?.outcome === 'accepted') {
            lines.push(isMoePair(state.pair)
                ? toMoeTranslationLine(item, result, writeModel)
                : toTranslationLine(item, result.equivalents, writeModel));
            if (result.allusion) {
                allusionLines.push(toMoeAllusionLine(item, result.allusion));
            }
            accepted.push(row);
        } else if (result?.outcome === 'forKai') {
            forKai.push(row);
        } else {
            unwritten.push(row);
        }
    }
    return { lines, allusionLines, accepted, forKai, unwritten };
};

// What a finished blind test gives, per model: the counts, the rate, and
// every answer that didn't match the reference outright, so a person can
// check the judge.
export const summarizeBlindTest = (state) => Object.fromEntries(state.writeModels.map((model) => {
    const counts = { match: 0, acceptable: 0, wrong: 0, failedChecks: 0, noAnswer: 0, judge: 0 };
    const judged = [];
    for (const item of state.items) {
        const answer = state.blind[model][item.id];
        const verdict = answer?.verdict ?? 'noAnswer';
        counts[verdict] += 1;
        if (verdict !== 'match') {
            judged.push({
                headword: item.headword, pos: item.pos, definition: item.definition,
                reference: item.reference, equivalents: answer?.equivalents ?? [],
                dropped: answer?.dropped ?? [], verdict,
            });
        }
    }
    const correct = counts.match + counts.acceptable;
    const rate = state.items.length ? correct / state.items.length : 0;
    return [model, { ...counts, total: state.items.length, rate, passed: rate >= PASS_RATE, judged }];
}));
