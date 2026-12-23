// =============================================================================
// tool/dictionary/lib/ja_run.mjs
//
// One run of the model that writes the 日 packs' text, as a state that moves
// from step to step. Pure: write_ja_senses.mjs saves the requests and reads
// the answers.
//
//   write   the pending senses are written, then checked (ja_checks.mjs);
//   review  what passed is judged by someone else;
//   write   what failed either is written again, with the answer and why;
//   …       until nothing is pending or MAX_ROUNDS writes are done.
// =============================================================================
import { checkJaAnswer } from './ja_checks.mjs';
import {
    buildJaReviewRequest, buildJaWriteRequest, chunkForReview, chunkForWrite, readJaReviewAnswer, readJaWriteAnswer,
} from './ja_requests.mjs';
import { JA_FILES, toJaLines } from './ja_senses.mjs';

export const Step = Object.freeze({ Write: 'write', Review: 'review', Done: 'done' });
export const Outcome = Object.freeze({
    Pending: 'pending', Written: 'written', Accepted: 'accepted', Failed: 'failed',
});

const MAX_ROUNDS = 3;

const itemsWith = (state, outcome) => state.items.filter((item) => state.results[item.key].outcome === outcome);

// The items of the current step, with what its request says about each.
const listStepItems = (state) => {
    if (state.step === Step.Write) {
        return itemsWith(state, Outcome.Pending).map((item) => {
            const { answer, problem } = state.results[item.key];
            return { ...item, ...(answer ? { rejected: { answer, problem } } : {}) };
        });
    }
    return itemsWith(state, Outcome.Written).map((item) => ({ ...item, answer: state.results[item.key].answer }));
};

const planChunks = (state) => {
    const items = listStepItems(state);
    const chunks = state.step === Step.Write ? chunkForWrite(items) : chunkForReview(items);
    state.chunks = chunks.map((chunk) => ({ kind: chunk.kind, keys: chunk.items.map((item) => item.key) }));
};

// `results` holds what is known of some items already, such as an answer that
// was written but not reviewed; the others are to be written.
export const createJaRun = (items, results = {}) => {
    const state = {
        step: Step.Write,
        round: 1,
        items,
        // key → { outcome, answer?, problem? }
        results: Object.fromEntries(items.map((item) => [item.key, results[item.key] ?? { outcome: Outcome.Pending }])),
        // The requests of the current step: [{ kind, keys }], by sense key.
        chunks: [],
    };
    if (itemsWith(state, Outcome.Written).length > 0) {
        state.step = Step.Review;
    }
    planChunks(state);
    return state;
};

// The request texts of the current step, one per chunk. `simplify` is that of
// buildTextSimplifier (ja_simplifier.mjs).
export const buildRequests = (state, simplify) => {
    const byKey = new Map(listStepItems(state).map((item) => [item.key, item]));
    const build = state.step === Step.Write ? buildJaWriteRequest : buildJaReviewRequest;
    return state.chunks.map(({ keys }) => build(keys.map((key) => byKey.get(key)), simplify));
};

const readAnswer = (state, index, text) => {
    const byKey = new Map(state.items.map((item) => [item.key, item]));
    const chunk = state.chunks[index].keys.map((key) => byKey.get(key));
    const entries = (state.step === Step.Write ? readJaWriteAnswer : readJaReviewAnswer)(text, chunk);
    return chunk.map((item, i) => ({ item, entry: entries[i] }));
};

// What is wrong with the answer to request `index`, one line each: what makes
// it unusable, and for a write step what the checks say, by sense number.
export const findAnswerProblems = (state, index, text, context) => {
    let answers;
    try {
        answers = readAnswer(state, index, text);
    } catch (error) {
        return { isUsable: false, problems: [error.message] };
    }
    const missing = answers.flatMap(({ entry }, i) => (entry === null ? [`${i + 1}: no whole answer`] : []));
    if (missing.length > 0 || state.step !== Step.Write) {
        return { isUsable: missing.length === 0, problems: missing };
    }
    return {
        isUsable: true,
        problems: answers.flatMap(({ item, entry }, i) => checkJaAnswer(item, entry, context)
            .map((problem) => `${i + 1} (${item.word}): ${problem}`)),
    };
};

const moveOn = (state) => {
    if (itemsWith(state, Outcome.Written).length > 0) {
        state.step = Step.Review;
    } else if (itemsWith(state, Outcome.Pending).length === 0 || state.round === MAX_ROUNDS) {
        itemsWith(state, Outcome.Pending).forEach((item) => { state.results[item.key].outcome = Outcome.Failed; });
        state.step = Step.Done;
    } else {
        state.step = Step.Write;
        state.round += 1;
    }
    planChunks(state);
};

const toResult = (state, item, entry, context) => {
    if (state.step === Step.Review) {
        const { answer } = state.results[item.key];
        return entry === '' ? { outcome: Outcome.Accepted, answer } : { outcome: Outcome.Pending, answer, problem: entry };
    }
    const problems = checkJaAnswer(item, entry, context);
    return problems.length === 0
        ? { outcome: Outcome.Written, answer: entry }
        : { outcome: Outcome.Pending, answer: entry, problem: problems.join('; ') };
};

// Takes the answer texts of the current step (undefined for one not there)
// and moves to the next step. Returns the requests with no usable answer, one
// line each; while there is one, nothing changes.
export const takeAnswers = (state, texts, context) => {
    const failures = state.chunks.flatMap((_, i) => {
        const { isUsable, problems } = findAnswerProblems(state, i, texts[i] ?? '', context);
        return isUsable ? [] : [`request ${i}: ${problems.join('; ')}`];
    });
    if (failures.length > 0) {
        return failures;
    }
    const answers = state.chunks.flatMap((_, i) => readAnswer(state, i, texts[i]));
    for (const { item, entry } of answers) {
        state.results[item.key] = toResult(state, item, entry, context);
    }
    moveOn(state);
    return [];
};

// The data-file lines of the accepted senses: { <file name>: [line, …] }.
export const listAcceptedLines = (state, source) => {
    const lines = Object.fromEntries(Object.keys(JA_FILES).map((name) => [name, []]));
    for (const item of itemsWith(state, Outcome.Accepted)) {
        for (const [name, line] of Object.entries(toJaLines(item, state.results[item.key].answer, source))) {
            lines[name].push(line);
        }
    }
    return lines;
};
