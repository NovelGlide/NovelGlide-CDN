import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    buildJaWriteRequest, chunkBySeq, chunkForWrite, readJaReviewAnswer, readJaWriteAnswer,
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
const entry = (n, extra = {}) => ({
    n, j: '川を渡るもの。', e: '橋を渡る。', t: ['橋'], td: '跨越河流的建築。', s: ['桥'], sd: '跨越河流的建筑。', ...extra,
});
const write = (...items) => JSON.stringify({ items });
const readLines = (request) => request.trim().split('\n').map((line) => JSON.parse(line));

test('the senses of an entry stay in one request', () => {
    const items = [toItem(1), toItem(2), toItem(2), toItem(3)];
    assert.deepEqual(chunkBySeq(items, 2).map((chunk) => chunk.map((item) => item.seq)), [['1'], ['2', '2'], ['3']]);
    assert.deepEqual(chunkForWrite([]), []);
});

test('a write request has a line per word, and a sense read another way has its own', () => {
    const lines = readLines(buildJaWriteRequest([
        toItem(1, { note: 'archaic' }), toItem(1), toItem(1, { reading: 'きょう' }), toItem(2),
    ]));
    assert.deepEqual(lines.map((line) => [line.reading, line.senses.map((sense) => sense.n)]),
        [['はし', [1, 2]], ['きょう', [3]], ['はし', [4]]]);
    assert.deepEqual(lines[0].forms, ['はし']);
    assert.deepEqual(lines[0].senses[0], { n: 1, pos: 'n', meaning: 'bridge', note: 'archaic' });
});

test('an answer is read by number, and what it leaves out is null', () => {
    const [first, second] = readJaWriteAnswer(write(entry(1, { t: ' 橋 ', td: 'a\nb' })), [{}, {}]);
    assert.deepEqual([first.hant, first.hantDefinition, second], [['橋'], 'a b', null]);
    assert.deepEqual(readJaReviewAnswer('{"ok":[1,2],"bad":[{"n":2,"problem":"x"},{"n":3}]}', [{}, {}, {}, {}]),
        ['', null, 'rejected by the review', null]);
});

test('a rejected answer is written again with the reason, then accepted', () => {
    const state = createJaRun([toItem(1), toItem(2)]);
    assert.deepEqual(takeAnswers(state, [write(entry(1), entry(2))], CONTEXT), []);
    assert.equal(state.step, Step.Review);
    assert.equal(readLines(buildRequests(state)[0])[0].e, '橋を渡る。');
    takeAnswers(state, ['{"ok":[2],"bad":[{"n":1,"problem":"too vague"}]}'], CONTEXT);
    assert.deepEqual([state.step, state.round], [Step.Write, 2]);
    const [{ senses: [{ rejected }] }] = readLines(buildRequests(state)[0]);
    assert.deepEqual([rejected.j, rejected.problem], ['川を渡るもの。', 'too vague']);
    takeAnswers(state, [write(entry(1))], CONTEXT);
    takeAnswers(state, ['{"ok":[1],"bad":[]}'], CONTEXT);
    assert.equal(state.step, Step.Done);
    const lines = listAcceptedLines(state, 'model:m');
    assert.deepEqual(Object.values(lines).map((rows) => rows.length), [2, 2, 2]);
    assert.equal(lines['ja-zh-Hans'][0], '橋\tはし\t000000000001\t桥\t跨越河流的建筑。\tmodel:m\tdraft');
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
    assert.match(takeAnswers(state, [write(entry(1))], CONTEXT)[0], /request 0: 2: no answer/);
    assert.equal(state.step, Step.Write);
});

test('a writer is told what the checks say, sense by sense', () => {
    const state = createJaRun([toItem(1), toItem(2)]);
    const problems = findAnswerProblems(state, 0, write(entry(1), entry(2, { e: '川を渡る。' })), CONTEXT);
    assert.deepEqual(problems, { isUsable: true, problems: ['2 (橋): e must hold 橋'] });
    assert.equal(findAnswerProblems(state, 0, 'not JSON', CONTEXT).isUsable, false);
});
