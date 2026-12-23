import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    buildJaReviewRequest, buildJaWriteRequest, chunkBySeq, chunkForWrite, readJaReviewAnswer, readJaWriteAnswer,
} from '../lib/ja_requests.mjs';
import {
    buildRequests, createJaRun, findAnswerProblems, listAcceptedLines, Outcome, Step, takeAnswers,
} from '../lib/ja_run.mjs';

const toItem = (n, extra = {}) => ({
    key: `00000000000${n}`, seq: `${n}`, word: '橋', reading: 'はし', forms: ['橋', 'はし'], pos: ['n'],
    meaning: 'bridge', note: '', ...extra,
});
const SCRIPT = { foreignChars: new Set(), foreignTerms: [] };
const CONTEXT = { japaneseChars: new Set(['橋', '川', '渡']), hant: SCRIPT, hans: SCRIPT };
const simplify = (text) => text.replaceAll('橋', '桥').replaceAll('築', '筑');
const entry = (n, extra = {}) => Object.values({
    n, j: '川を渡るもの。', e: '橋を渡る。', t: '橋', td: '跨越河流的建築。', s: '桥', sd: '跨越河流的建筑。', ...extra,
}).join('|');
const write = (...lines) => lines.join('\n');

test('the senses of an entry stay in one request', () => {
    const items = [toItem(1), toItem(2), toItem(2), toItem(3)];
    assert.deepEqual(chunkBySeq(items, 2).map((chunk) => chunk.map((item) => item.seq)), [['1'], ['2', '2'], ['3']]);
    assert.deepEqual(chunkForWrite([]), []);
});

test('a request holds one kind of word, and an entry goes with its first sense', () => {
    const chunks = chunkForWrite([
        toItem(1), toItem(2, { meaning: 'pine (species of conifer)' }), toItem(1, { note: 'comp' }),
        toItem(3, { note: 'historical; organization' }), toItem(4, { note: 'abbreviation' }), toItem(5, { note: 'med' }),
    ]);
    assert.deepEqual(chunks.map(({ kind, items }) => [kind, items.map((item) => item.seq).join('')]),
        [['words', '11'], ['species', '2'], ['names', '3'], ['shortened', '4'], ['terms', '5']]);
});

test('a write request has a line per word, and a sense read another way has its own', () => {
    const request = buildJaWriteRequest([
        toItem(1, { note: 'archaic', forms: ['橋', 'はし', '梁'] }), toItem(1), toItem(1, { reading: 'きょう' }), toItem(2),
    ]);
    assert.equal(request, [
        '橋【はし】 (梁)', '1  n | bridge | archaic', '2  n | bridge', '橋【きょう】 (はし)', '3  n | bridge', '橋【はし】', '4  n | bridge', '',
    ].join('\n'));
    assert.match(buildJaWriteRequest([toItem(1, { note: 'abbreviation' })]), /^# Abbreviations/);
});

test('an answer is read by number, a later line counts, and what it leaves out is null', () => {
    const text = write(entry(1), entry(1, { t: ' 橋 、桥', td: 'a' }), '2|too|few', '9|x');
    const [first, ...others] = readJaWriteAnswer(text, [toItem(1), toItem(2), toItem(3)]);
    assert.deepEqual([first.hant, first.hantDefinition, others], [['橋', '桥'], 'a', [null, null]]);
});

test('a sense that shares the text of another word needs only its example', () => {
    const twin = { ja: '川を渡るもの。', hant: ['橋'], hantDefinition: '建築。', hans: ['桥'], hansDefinition: '建筑。' };
    assert.match(buildJaWriteRequest([toItem(1, { twin })]), /same: 川を渡るもの。\|橋\|建築。/);
    assert.deepEqual(readJaWriteAnswer('1|=|橋だ。\n2|=|橋だ。', [toItem(1, { twin }), toItem(2)]),
        [{ ...twin, example: '橋だ。' }, null]);
});

test('a review names what it rejects, and counts only when it says all was read', () => {
    const chunk = [toItem(1), toItem(2), toItem(3)];
    assert.deepEqual(readJaReviewAnswer('2 t: wrong word\n3\nread 3\n', chunk), ['', 't: wrong word', 'rejected by the review']);
    assert.deepEqual(readJaReviewAnswer('2 t: wrong word', chunk), [null, null, null]);
    assert.throws(() => readJaReviewAnswer('all good\nread 3', chunk), /names no entry/);
});

test('a review request shows Simplified text with the same words as =', () => {
    const [answer] = readJaWriteAnswer(entry(1), [toItem(1)]);
    assert.equal(buildJaReviewRequest([{ ...toItem(1), answer }], simplify),
        '1 橋【はし】 n | bridge\nj 川を渡るもの。\ne 橋を渡る。\nt 橋 | 跨越河流的建築。\ns =\n');
    assert.match(buildJaReviewRequest([{ ...toItem(1), answer: { ...answer, hans: ['桥梁'] } }], simplify), /\ns 桥梁 \| =\n/);
});

test('a rejected answer is written again with the reason, then accepted', () => {
    const state = createJaRun([toItem(1), toItem(2)]);
    assert.deepEqual(takeAnswers(state, [write(entry(1), entry(2))], CONTEXT), []);
    assert.equal(state.step, Step.Review);
    assert.match(buildRequests(state, simplify)[0], /^e 橋を渡る。$/m);
    takeAnswers(state, ['1 too vague\nread 2'], CONTEXT);
    assert.deepEqual([state.step, state.round], [Step.Write, 2]);
    assert.match(buildRequests(state, simplify)[0], /rejected: 川を渡るもの。\|.* → too vague/);
    takeAnswers(state, [write(entry(1))], CONTEXT);
    takeAnswers(state, ['read 1'], CONTEXT);
    assert.equal(state.step, Step.Done);
    const lines = listAcceptedLines(state, 'model:m');
    assert.deepEqual(Object.values(lines).map((rows) => rows.length), [2, 2, 2]);
    assert.equal(lines['ja-zh-Hans'][0], '橋\tはし\t000000000001\t桥\t跨越河流的建筑。\tmodel:m\tdraft');
});

test('a run can start with answers that wait for a review', () => {
    const [answer] = readJaWriteAnswer(entry(1), [toItem(1)]);
    const state = createJaRun([toItem(1), toItem(2)], { [toItem(1).key]: { outcome: Outcome.Written, answer } });
    assert.deepEqual([state.step, state.chunks[0].keys], [Step.Review, [toItem(1).key]]);
    takeAnswers(state, ['read 1'], CONTEXT);
    assert.deepEqual([state.step, state.chunks[0].keys], [Step.Write, [toItem(2).key]]);
});

test('an answer that fails the checks goes back without a review, and fails after the last round', () => {
    const state = createJaRun([toItem(1)]);
    for (const round of [1, 2, 3]) {
        assert.deepEqual([state.step, state.round], [Step.Write, round]);
        takeAnswers(state, [write(entry(1, { e: '川を渡る。' }))], CONTEXT);
    }
    assert.equal(state.step, Step.Done);
    assert.equal(state.results['000000000001'].outcome, Outcome.Failed);
    assert.deepEqual(listAcceptedLines(state, 'model:m').ja, []);
});

test('the step waits until every request has a whole answer', () => {
    const state = createJaRun([toItem(1), toItem(2)]);
    assert.equal(takeAnswers(state, [undefined], CONTEXT).length, 1);
    assert.match(takeAnswers(state, [write(entry(1))], CONTEXT)[0], /request 0: 2: no whole answer/);
    assert.equal(state.step, Step.Write);
});

test('a writer is told what the checks say, sense by sense', () => {
    const state = createJaRun([toItem(1), toItem(2)]);
    const problems = findAnswerProblems(state, 0, write(entry(1), entry(2, { e: '川を渡る。' })), CONTEXT);
    assert.deepEqual(problems, { isUsable: true, problems: ['2 (橋): e must hold 橋'] });
    assert.equal(findAnswerProblems(state, 0, 'not an answer', CONTEXT).isUsable, false);
});
