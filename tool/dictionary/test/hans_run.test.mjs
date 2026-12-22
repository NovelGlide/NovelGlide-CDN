import assert from 'node:assert/strict';
import { test } from 'node:test';

import { chunkHansItems, readHansReviewAnswer, readHansWriteAnswer } from '../lib/hans_requests.mjs';
import { createHansRun, listAcceptedRows, Outcome, planRequests, Step, takeAnswers } from '../lib/hans_run.mjs';
import { buildHansItems } from '../lib/hans_worklist.mjs';

const toItem = (key, word, extra = {}) => ({
    key, word, simplified: word, readings: [], taiwanReading: '', pos: '動', english: 'to go. To move.',
    englishOrigin: '', definition: '教育部的說法', allusion: '', ...extra,
});
const CONTEXT = { hantOnly: new Set(), mainlandTerms: [], readingsBySimp: new Map(), corpus: [] };
const write = (...items) => JSON.stringify({ items });
const entry = (n, h = '走') => ({ n, h, p: 'zou3', d: '迈步向前。', e: `我们${h}吧。` });

test('the senses of one word stay in one chunk, and an origin weighs more', () => {
    const items = [toItem('a', '甲'), toItem('b', '乙'), toItem('c', '乙'), toItem('d', '丙', { englishOrigin: 'Once.' })];
    assert.deepEqual(chunkHansItems(items, 2).map((chunk) => chunk.map((i) => i.key)), [['a'], ['b', 'c'], ['d']]);
});

test('the writer never sees 教育部\'s text, and the reviewer does', () => {
    const state = createHansRun([toItem('a', '走')]);
    const [writeRequest] = planRequests(state);
    assert.ok(!writeRequest.includes('教育部的說法'));
    assert.ok(writeRequest.includes('to go. To move.'));
    assert.deepEqual(takeAnswers(state, [write(entry(1))], CONTEXT), []);
    assert.equal(state.step, Step.Review);
    assert.ok(planRequests(state)[0].includes('教育部的說法'));
});

test('a rejected answer is written again with the reason, then accepted', () => {
    const state = createHansRun([toItem('a', '走'), toItem('b', '跑')]);
    planRequests(state);
    takeAnswers(state, [write(entry(1), { n: 2, x: 'Taiwan only' })], CONTEXT);
    planRequests(state);
    takeAnswers(state, ['{"ok":[2],"bad":[{"n":1,"problem":"too vague"}]}'], CONTEXT);
    assert.deepEqual([state.step, state.round], [Step.Write, 2]);
    assert.match(planRequests(state)[0], /"problem":"too vague"/);
    takeAnswers(state, [write(entry(1))], CONTEXT);
    planRequests(state);
    takeAnswers(state, ['{"ok":[1],"bad":[]}'], CONTEXT);
    assert.equal(state.step, Step.Done);
    const { lines, origins } = listAcceptedRows(state, 'model:m');
    assert.deepEqual(lines.map((line) => line.split('\t').at(-1)), ['draft', 'dropped']);
    assert.deepEqual(origins, []);
});

test('an answer that fails the checks goes back without a review, and fails after the last round', () => {
    const state = createHansRun([toItem('a', '走')]);
    for (const round of [1, 2, 3]) {
        assert.deepEqual([state.step, state.round], [Step.Write, round]);
        planRequests(state);
        takeAnswers(state, [write({ ...entry(1), e: '没有。' })], CONTEXT);
    }
    assert.equal(state.step, Step.Done);
    assert.equal(state.results.a.outcome, Outcome.Failed);
    assert.deepEqual(listAcceptedRows(state, 'model:m').lines, []);
});

test('the step waits until every request has a whole answer', () => {
    const state = createHansRun([toItem('a', '走'), toItem('b', '跑')]);
    planRequests(state);
    assert.equal(takeAnswers(state, [undefined], CONTEXT).length, 1);
    assert.match(takeAnswers(state, [write(entry(1))], CONTEXT)[0], /no answer for item 2/);
    assert.equal(state.step, Step.Write);
});

test('a verdict must name an item once', () => {
    assert.deepEqual(readHansReviewAnswer('{"ok":[1,2],"bad":[{"n":2,"problem":"x"}]}', [{}, {}, {}]), ['', null, null]);
    assert.equal(readHansWriteAnswer(write({ ...entry(1), o: 'told' }), [toItem('a', '走')])[0].origin, '');
});

test('the worklist skips written senses and follows a pointer to its meaning', () => {
    const words = [
        { headword: '甲', pinyin: 'jiǎ', senses: [{ key: 'a', definition: '→乙' }, { key: 'z', definition: '' }] },
        { headword: '乙', pinyin: 'yǐ', senses: [{ key: 'b', definition: '第二', allusion: '典故' }] },
    ];
    const items = buildHansItems({
        words,
        hansRows: new Map([['z', {}]]),
        englishRows: new Map([
            ['a', { pos: '名', equivalents: ['one'], definition: 'See 乙.' }], ['b', { pos: '名', equivalents: ['two'], definition: 'The second.' }],
        ]),
        englishAllusions: new Map([['b', 'Once upon a time.']]),
        simplifiedByWord: new Map([['甲', '甲'], ['乙', '乙']]),
        readingsBySimp: new Map(),
    });
    assert.deepEqual(items.map((i) => [i.key, i.english, i.englishOrigin]), [
        ['a', 'one. The second.', ''], ['b', 'two. The second.', 'Once upon a time.'],
    ]);
});
