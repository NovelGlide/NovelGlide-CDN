// =============================================================================
// tool/dictionary/lib/hans_run.mjs
//
// One run of the model that writes the 简 packs' senses, as a state that moves
// from step to step. Pure: write_hans_senses.mjs saves the requests, reads the
// answers and saves the state.
//
//   write   the pending items are written, then checked (hans_checks.mjs);
//   review  what passed is judged by another request;
//   write   what failed either is written again, with the answer and why;
//   …       until nothing is pending or MAX_ROUNDS writes are done.
//
// An item with no answer stays pending and costs no round of its own.
// =============================================================================
import { formatHansRow } from './hans_senses.mjs';
import { checkHansAnswer, findCopiedText, settleReading } from './hans_checks.mjs';
import {
    buildHansReviewRequest, buildHansWriteRequest, chunkForReview, chunkForWrite, readHansReviewAnswer,
    readHansWriteAnswer,
} from './hans_requests.mjs';

export const Step = Object.freeze({ Write: 'write', Review: 'review', Done: 'done' });
export const Outcome = Object.freeze({
    Pending: 'pending', Written: 'written', Accepted: 'accepted', Failed: 'failed',
});

const MAX_ROUNDS = 3;

export const createHansRun = (items) => ({
    step: Step.Write,
    round: 1,
    items,
    // key → { outcome, answer?, problem? }
    results: Object.fromEntries(items.map((item) => [item.key, { outcome: Outcome.Pending }])),
    // The chunks the current step's requests carry, as keys.
    chunks: [],
});

const itemsWith = (state, outcome) => state.items.filter((item) => state.results[item.key].outcome === outcome);

// The requests of the current step, as texts; their chunks are kept in the
// state for takeAnswers.
export const planRequests = (state) => {
    const isWrite = state.step === Step.Write;
    const items = itemsWith(state, isWrite ? Outcome.Pending : Outcome.Written).map((item) => {
        const { answer, problem } = state.results[item.key];
        return isWrite
            ? { ...item, ...(answer ? { rejected: { ...answer, problem } } : {}) }
            : { ...item, answer };
    });
    const chunks = isWrite ? chunkForWrite(items) : chunkForReview(items);
    state.chunks = chunks.map((chunk) => chunk.map((item) => item.key));
    return chunks.map(isWrite ? buildHansWriteRequest : buildHansReviewRequest);
};

// Checks the answers of a write step, all together (the overlap check reads
// the whole 教育部 corpus once), and records them.
const takeWritten = (state, written, context) => {
    const kept = written.filter(({ answer }) => !answer.dropReason);
    const copied = findCopiedText(
        kept.map(({ item, answer }) => ({ ...answer, traditional: item.simplified })), context.corpus,
    );
    const copiedByKey = new Map(kept.map(({ item }, i) => [item.key, copied[i]]));
    for (const { item, answer } of written) {
        if (answer.dropReason) {
            state.results[item.key] = { outcome: Outcome.Written, answer };
            continue;
        }
        const { reading, problem } = settleReading(answer.headword, answer.reading, context.readingsBySimp);
        const problems = [
            ...(problem ? [problem] : []),
            ...checkHansAnswer(answer, item.englishOrigin !== '', context),
            ...copiedByKey.get(item.key),
        ];
        state.results[item.key] = {
            outcome: problems.length > 0 ? Outcome.Pending : Outcome.Written,
            answer: { ...answer, reading },
            ...(problems.length > 0 ? { problem: problems.join('; ') } : {}),
        };
    }
};

const takeVerdicts = (state, verdicts) => {
    for (const { item, problem } of verdicts) {
        const { answer } = state.results[item.key];
        state.results[item.key] = problem === ''
            ? { outcome: Outcome.Accepted, answer }
            : { outcome: Outcome.Pending, answer, problem };
    }
};

const moveOn = (state) => {
    if (itemsWith(state, Outcome.Written).length > 0) {
        state.step = Step.Review;
        return;
    }
    const pending = itemsWith(state, Outcome.Pending);
    if (pending.length === 0 || state.round === MAX_ROUNDS) {
        pending.forEach((item) => { state.results[item.key].outcome = Outcome.Failed; });
        state.step = Step.Done;
        return;
    }
    state.step = Step.Write;
    state.round += 1;
};

// Takes the answer texts of the current step's requests (undefined for one not
// answered) and moves to the next step. `context` is { hantOnly,
// mainlandTerms, readingsBySimp, corpus }. Returns what went wrong with an
// answer as a whole, one line each. While a request has no usable answer the
// step stays, so its file can be written again.
export const takeAnswers = (state, texts, context) => {
    const byKey = new Map(state.items.map((item) => [item.key, item]));
    const failures = [];
    const taken = [];
    state.chunks.forEach((keys, i) => {
        const chunk = keys.map((key) => byKey.get(key));
        try {
            const read = state.step === Step.Write ? readHansWriteAnswer : readHansReviewAnswer;
            read(texts[i], chunk).forEach((entry, at) => {
                if (entry === null) {
                    failures.push(`request ${i}: no answer for item ${at + 1}`);
                    return;
                }
                taken.push({ item: chunk[at], entry });
            });
        } catch (error) {
            failures.push(`request ${i}: ${error.message}`);
        }
    });
    if (failures.length > 0) {
        return failures;
    }
    if (state.step === Step.Write) {
        takeWritten(state, taken.map(({ item, entry }) => ({ item, answer: entry })), context);
    } else {
        takeVerdicts(state, taken.map(({ item, entry }) => ({ item, problem: entry })));
    }
    moveOn(state);
    return [];
};

// The data-file lines of the accepted items, and [key, origin] of those with
// an origin.
export const listAcceptedRows = (state, source) => {
    const accepted = itemsWith(state, Outcome.Accepted);
    const lines = accepted.map((item) => {
        const { answer } = state.results[item.key];
        const isDropped = Boolean(answer.dropReason);
        return formatHansRow({
            headword: isDropped ? '' : answer.headword,
            reading: isDropped ? '' : answer.reading,
            key: item.key,
            definition: isDropped ? '' : answer.definition,
            example: isDropped ? '' : answer.example,
            traditional: item.word,
            source,
            status: isDropped ? 'dropped' : 'draft',
        });
    });
    const origins = accepted
        .map((item) => [item.key, state.results[item.key].answer.origin])
        .filter(([, origin]) => origin);
    return { lines, origins };
};
