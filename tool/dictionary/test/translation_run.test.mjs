import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
    buildJudgeParams, buildReviewParams, buildWriteParams, chunkItems, fromCustomId, isReferenceMatch,
    pickBlindTestItems, readAnswer, readEquivalents, toCustomId, toTranslationLine,
} from '../lib/translation_batch.mjs';
import {
    createRunState, finishStage, planStage, readCheckContext, Stage, summarizeBlindTest, summarizeWrite,
    toBatchParams,
} from '../lib/translation_run.mjs';

const CONTEXT = readCheckContext({
    hantOnly: ['貓', '軟'],
    hansOnly: ['猫', '软'],
    taiwanTerms: [{ mainland: '质量', taiwan: '品質', exceptions: [] }],
    moeWords: ['貓', '貓咪', '品質'],
});

const item = (id, extra = {}) => ({
    id, headword: `word${id}`, pos: 'noun', key: id.padStart(12, '0'), definition: `sense ${id}`, examples: [], hints: [],
    ...extra,
});

// The answers of planned batches, built from id → entry per batch.
const answersOf = (planned, entries) => planned.map((batch, i) => {
    const ids = batch.chunks.flat().map((it) => it.id);
    const found = entries[i] ?? {};
    return { ids, get: (id) => found[id] };
});

describe('translation_batch', () => {
    it('chunks items in order', () => {
        assert.deepEqual(chunkItems([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
        assert.deepEqual(chunkItems([], 2), []);
    });

    it('closes a chunk before it carries too much Chinese, but never leaves an item out', () => {
        const long = (id) => ({ id, definition: '釋'.repeat(10), allusion: '典'.repeat(30) });
        const chunks = chunkItems([long('1'), long('2'), long('3'), long('4')], 25, 100);
        assert.deepEqual(chunks.map((c) => c.map((it) => it.id)), [['1', '2'], ['3', '4']]);
        assert.deepEqual(chunkItems([long('1')], 25, 10).map((c) => c.length), [1]);
    });

    it('builds a write request with the schema, the rules and a rejected answer', () => {
        const params = buildWriteParams('en-zh-Hant', 'claude-sonnet-5-5', [
            item('1', { hints: ['貓'], rejected: { equivalents: ['猫'], problem: 'Simplified' } }),
        ]);
        assert.equal(params.model, 'claude-sonnet-5-5');
        assert.equal(params.output_config.format.type, 'json_schema');
        assert.match(params.system, /Taiwan/);
        const sent = JSON.parse(params.messages[0].content.slice(params.messages[0].content.indexOf('[')));
        assert.deepEqual(sent[0].rejected, { equivalents: ['猫'], problem: 'Simplified' });
        assert.deepEqual(sent[0].hints, ['貓']);
        assert.equal(sent[0].key, undefined, 'the model is not told the key');
    });

    it('tells each 教育部 pair how a cross-reference reads in its language', () => {
        assert.match(buildWriteParams('zh-Hant-en', 'claude-sonnet-5-5', [item('1')]).system, /"See 行行\."/);
        const ja = buildWriteParams('zh-Hant-ja', 'claude-sonnet-5-5', [item('1')]).system;
        assert.match(ja, /"「行行」を参照。"/);
        assert.doesNotMatch(ja, /See 行行/);
    });

    it('builds review and judge requests', () => {
        const review = buildReviewParams('en-ja', 'claude-opus-5-5', [{ ...item('1'), equivalents: ['猫'] }]);
        assert.match(review.messages[0].content, /"equivalents"/);
        const judge = buildJudgeParams('en-ja', [{ ...item('1'), reference: ['猫'], equivalents: ['ネコ'] }]);
        assert.equal(judge.model, 'claude-opus-5-5');
        assert.match(judge.messages[0].content, /"reference"/);
        assert.match(judge.messages[0].content, /"candidates"/);
    });

    it('round-trips custom ids', () => {
        assert.equal(toCustomId('write', 12), 'write-12');
        assert.equal(fromCustomId('write-12'), 12);
    });

    it('reads only the chunk\'s ids from an answer, the first of each', () => {
        const answer = readAnswer(JSON.stringify({ items: [
            { id: '1', equivalents: ['a'] }, { id: '1', equivalents: ['b'] }, { id: '9', equivalents: ['c'] },
        ] }), [item('1'), item('2')]);
        assert.deepEqual([...answer.keys()], ['1']);
        assert.deepEqual(answer.get('1').equivalents, ['a']);
        assert.throws(() => readAnswer('{}', []));
        assert.throws(() => readAnswer('not json', []));
    });

    it('cleans equivalents', () => {
        assert.deepEqual(readEquivalents({ equivalents: [' 貓 ', '', '貓', 'a、b', 'x  y', 'c', 'd'] }), ['貓', 'x y', 'c']);
        assert.deepEqual(readEquivalents(undefined), []);
    });

    it('matches the reference without spaces', () => {
        assert.equal(isReferenceMatch(['ネ コ'], ['ネコ']), true);
        assert.equal(isReferenceMatch(['犬'], ['ネコ']), false);
    });

    it('picks blind-test items by key', () => {
        const picked = pickBlindTestItems([{ key: 'c' }, { key: 'a' }, { key: 'b' }], 2);
        assert.deepEqual(picked.map((p) => p.key), ['a', 'b']);
    });

    it('writes a data-file line', () => {
        assert.equal(
            toTranslationLine(item('1'), ['貓', '貓咪'], 'claude-sonnet-5-5'),
            'word1\tnoun\t000000000001\t貓、貓咪\tmodel:claude-sonnet-5-5\tdraft',
        );
    });
});

describe('translation_run, write mode', () => {
    const start = (items) => createRunState({
        pair: 'en-zh-Hant', mode: 'write', items, writeModels: ['claude-sonnet-5-5'], reviewModel: 'claude-opus-5-5',
    });

    it('writes, checks, reviews, rewrites and reviews again', () => {
        // 1 passes everything; 2 fails the checks, then passes; 3 is rejected
        // by the review twice; 4 gets no answer twice; 5 is rejected once,
        // then accepted; 6 fails the checks twice.
        const state = start(['1', '2', '3', '4', '5', '6'].map((id) => item(id)));
        assert.equal(state.stage, Stage.Write1);

        let planned = planStage(state);
        assert.equal(planned.length, 1);
        assert.equal(planned[0].kind, 'write');
        assert.equal(planned[0].model, 'claude-sonnet-5-5');
        finishStage(state, planned, answersOf(planned, [{
            1: { equivalents: ['貓'] },
            2: { equivalents: ['猫'] },
            3: { equivalents: ['品質'] },
            5: { equivalents: ['貓咪'] },
            6: { equivalents: ['质量'] },
        }]), CONTEXT);
        assert.equal(state.stage, Stage.Review1);
        assert.equal(state.results['2'].outcome, 'rejected');
        assert.match(state.results['2'].problem, /Simplified-only/);
        assert.equal(state.results['4'].problem, 'no answer');

        planned = planStage(state);
        assert.equal(planned[0].kind, 'review');
        assert.equal(planned[0].model, 'claude-opus-5-5');
        assert.deepEqual(planned[0].chunks.flat().map((it) => it.id), ['1', '3', '5']);
        finishStage(state, planned, answersOf(planned, [{
            1: { ok: true, problem: '' },
            3: { ok: false, problem: 'wrong sense' },
            5: { ok: false, problem: '' },
        }]), CONTEXT);
        assert.equal(state.stage, Stage.Write2);

        planned = planStage(state);
        const rewrite = planned[0].chunks.flat();
        assert.deepEqual(rewrite.map((it) => it.id), ['2', '3', '4', '5', '6']);
        assert.deepEqual(rewrite.find((it) => it.id === '3').rejected, { equivalents: ['品質'], problem: 'wrong sense' });
        assert.equal(rewrite.find((it) => it.id === '5').rejected.problem, 'rejected by the review');
        finishStage(state, planned, answersOf(planned, [{
            2: { equivalents: ['貓'] },
            3: { equivalents: ['品質'] },
            5: { equivalents: ['貓咪'] },
            6: { equivalents: ['軟质'] },
        }]), CONTEXT);
        assert.equal(state.stage, Stage.Review2);
        assert.equal(state.results['6'].outcome, 'unwritten');
        assert.equal(state.results['4'].outcome, 'unwritten');

        planned = planStage(state);
        assert.deepEqual(planned[0].chunks.flat().map((it) => it.id), ['2', '3', '5']);
        finishStage(state, planned, answersOf(planned, [{
            2: { ok: true, problem: '' },
            3: { ok: false, problem: 'still wrong' },
            5: { ok: true, problem: '' },
        }]), CONTEXT);
        assert.equal(state.stage, Stage.Done);
        assert.deepEqual(planStage(state), []);

        const summary = summarizeWrite(state);
        assert.deepEqual(summary.lines.map((l) => l.split('\t')[0]), ['word1', 'word2', 'word5']);
        assert.deepEqual(summary.accepted.map((r) => r.definition), ['sense 1', 'sense 2', 'sense 5']);
        assert.deepEqual(summary.forKai.map((r) => [r.headword, r.problem]), [['word3', 'still wrong']]);
        assert.deepEqual(summary.unwritten.map((r) => r.headword), ['word4', 'word6']);
    });

    it('counts an item the review leaves out as rejected', () => {
        const state = start([item('1')]);
        let planned = planStage(state);
        finishStage(state, planned, answersOf(planned, [{ 1: { equivalents: ['貓'] } }]), CONTEXT);
        planned = planStage(state);
        finishStage(state, planned, answersOf(planned, [{}]), CONTEXT);
        assert.equal(state.results['1'].outcome, 'rejected');
        assert.equal(state.results['1'].problem, 'no answer');
    });

    it('has nothing to plan for a stage with no item', () => {
        const state = start([item('1')]);
        let planned = planStage(state);
        finishStage(state, planned, answersOf(planned, [{ 1: { equivalents: ['貓'] } }]), CONTEXT);
        planned = planStage(state);
        finishStage(state, planned, answersOf(planned, [{ 1: { ok: true } }]), CONTEXT);
        assert.equal(state.stage, Stage.Write2);
        assert.deepEqual(planStage(state), []);
    });

    it('builds the params of a planned batch', () => {
        const state = start([item('1'), item('2')]);
        const [planned] = planStage(state);
        const params = toBatchParams(state, planned);
        assert.equal(params.length, 1);
        assert.match(params[0].messages[0].content, /word2/);
    });
});

describe('translation_run, blind test', () => {
    it('scores each model by match, judge and checks', () => {
        const models = ['claude-sonnet-5-5', 'claude-opus-5-5'];
        const items = ['1', '2', '3', '4'].map((id) => item(id, { reference: ['貓'] }));
        const state = createRunState({ pair: 'en-zh-Hant', mode: 'blindtest', items, writeModels: models });
        assert.equal(state.stage, Stage.Write);

        let planned = planStage(state);
        assert.deepEqual(planned.map((b) => b.model), models);
        finishStage(state, planned, answersOf(planned, [
            { 1: { equivalents: ['貓'] }, 2: { equivalents: ['貓咪'] }, 3: { equivalents: ['猫'] } },
            { 1: { equivalents: ['貓'] }, 2: { equivalents: ['貓'] }, 3: { equivalents: ['貓'] }, 4: { equivalents: ['貓'] } },
        ]), CONTEXT);
        assert.equal(state.stage, Stage.Judge);

        planned = planStage(state);
        assert.equal(planned.length, 1, 'the second model needs no judge');
        assert.equal(planned[0].kind, 'judge');
        assert.deepEqual(planned[0].chunks.flat().map((it) => [it.id, it.equivalents]), [['2', ['貓咪']]]);
        finishStage(state, planned, answersOf(planned, [{ 2: { acceptable: true } }]), CONTEXT);
        assert.equal(state.stage, Stage.Done);

        const report = summarizeBlindTest(state);
        const { judged, ...counts } = report['claude-sonnet-5-5'];
        assert.deepEqual(counts, {
            match: 1, acceptable: 1, wrong: 0, failedChecks: 1, noAnswer: 1, judge: 0, total: 4, rate: 0.5, passed: false,
        });
        assert.deepEqual(judged.map((j) => [j.headword, j.equivalents, j.verdict]), [
            ['word2', ['貓咪'], 'acceptable'], ['word3', ['猫'], 'failedChecks'], ['word4', [], 'noAnswer'],
        ]);
        assert.deepEqual(judged[0].reference, ['貓']);
        assert.deepEqual(report['claude-opus-5-5'].judged, []);
        assert.equal(report['claude-opus-5-5'].rate, 1);
        assert.equal(report['claude-opus-5-5'].passed, true);
    });

    it('drops unlisted 繁 words before scoring, and an answer left with none is no answer', () => {
        const state = createRunState({
            pair: 'en-zh-Hant', mode: 'blindtest',
            items: [item('1', { reference: ['貓'] }), item('2', { reference: ['貓'] })],
            writeModels: ['claude-sonnet-5-5'],
        });
        const planned = planStage(state);
        finishStage(state, planned, answersOf(planned, [
            { 1: { equivalents: ['貓', '喵星人'] }, 2: { equivalents: ['喵星人'] } },
        ]), CONTEXT);
        assert.deepEqual(state.blind['claude-sonnet-5-5']['1'], {
            equivalents: ['貓'], dropped: ['喵星人'], verdict: 'match', problem: '',
        });
        const judged = summarizeBlindTest(state)['claude-sonnet-5-5'].judged;
        assert.deepEqual(judged.map((j) => [j.headword, j.equivalents, j.dropped, j.verdict]), [
            ['word2', [], ['喵星人'], 'noAnswer'],
        ]);
    });

    it('counts a judge that gives no answer as wrong', () => {
        const state = createRunState({
            pair: 'en-ja', mode: 'blindtest', items: [item('1', { reference: ['猫'] })], writeModels: ['claude-sonnet-5-5'],
        });
        let planned = planStage(state);
        finishStage(state, planned, answersOf(planned, [{ 1: { equivalents: ['ネコ'] } }]), CONTEXT);
        planned = planStage(state);
        finishStage(state, planned, answersOf(planned, [{}]), CONTEXT);
        assert.equal(summarizeBlindTest(state)['claude-sonnet-5-5'].wrong, 1);
    });
});

describe('translation_run, a 教育部 pair', () => {
    const moeItem = (id, pos = '') => ({
        id, headword: `字${id}`, reading: 'ㄗˋ', pos, key: id.padStart(12, '0'), definition: `釋義${id}`, examples: [],
    });
    const start = (items) => createRunState({
        pair: 'zh-Hant-en', mode: 'write', items, writeModels: ['claude-sonnet-5-5'], reviewModel: 'claude-opus-5-5',
    });

    it('checks the definition, the part of speech and Chinese in English, then writes full rows', () => {
        // 1 passes; 2 has no definition; 3 gives an unknown part of speech;
        // 4 corrects the part of speech it was given; 5 writes Chinese in English.
        const state = start([moeItem('1'), moeItem('2'), moeItem('3'), moeItem('4', '動'), moeItem('5')]);
        let planned = planStage(state);
        finishStage(state, planned, answersOf(planned, [{
            1: { pos: '名', equivalents: ['letter'], definition: 'A written message.' },
            2: { pos: '名', equivalents: ['book'], definition: ' ' },
            3: { pos: 'noun', equivalents: ['book'], definition: 'A book.' },
            4: { pos: '名', equivalents: ['to write'], definition: 'To write.' },
            5: { pos: '名', equivalents: ['書 book'], definition: 'A book.' },
        }]), CONTEXT);
        assert.equal(state.results['2'].problem, 'no translated definition');
        assert.equal(state.results['3'].problem, 'no part of speech');
        assert.equal(state.results['4'].pos, '名');
        assert.match(state.results['5'].problem, /Chinese characters/);

        planned = planStage(state);
        const reviewed = planned[0].chunks.flat();
        assert.deepEqual(reviewed.map((it) => it.id), ['1', '4']);
        assert.equal(reviewed[0].translatedDefinition, 'A written message.');
        assert.equal(reviewed[0].writtenPos, '名');
        finishStage(state, planned, answersOf(planned, [{ 1: { ok: true }, 4: { ok: true } }]), CONTEXT);

        planned = planStage(state);
        assert.deepEqual(planned[0].chunks.flat().map((it) => it.id), ['2', '3', '5']);
        finishStage(state, planned, answersOf(planned, [{}]), CONTEXT);
        planned = planStage(state);
        assert.deepEqual(planned, []);

        const summary = summarizeWrite(state);
        assert.deepEqual(summary.lines, [
            '字1\tㄗˋ\t名\t000000000001\tletter\tA written message.\tmodel:claude-sonnet-5-5\tdraft',
            '字4\tㄗˋ\t名\t000000000004\tto write\tTo write.\tmodel:claude-sonnet-5-5\tdraft',
        ]);
        assert.deepEqual(summary.accepted.map((r) => r.translatedDefinition), ['A written message.', 'To write.']);
    });

    it('keeps the part of speech a zh-Hant-ja item was given', () => {
        const state = createRunState({
            pair: 'zh-Hant-ja', mode: 'write', items: [moeItem('1', '動')],
            writeModels: ['claude-sonnet-5-5'], reviewModel: 'claude-opus-5-5',
        });
        const planned = planStage(state);
        finishStage(state, planned, answersOf(planned, [{
            1: { pos: '名', equivalents: ['書く'], definition: '書くこと。' },
        }]), CONTEXT);
        assert.equal(state.results['1'].pos, '動');
    });

    it('lets only zh-Hant-en correct the part of speech it was given', () => {
        const [en] = toBatchParams(start([moeItem('1')]), planStage(start([moeItem('1')]))[0]);
        assert.match(en.system, /keep it unless it plainly does not fit/);
        const ja = createRunState({
            pair: 'zh-Hant-ja', mode: 'write', items: [moeItem('1', '動')],
            writeModels: ['claude-sonnet-5-5'], reviewModel: 'claude-opus-5-5',
        });
        const [jaParams] = toBatchParams(ja, planStage(ja)[0]);
        assert.match(jaParams.system, /return it unchanged/);
        assert.doesNotMatch(jaParams.system, /plainly does not fit/);
    });

    it('asks an idiom for its allusion, checks it, has it reviewed and writes it apart', () => {
        const idiom = (id, allusion) => ({ ...moeItem(id), allusion });
        const state = start([idiom('1', '莊子的寓言。'), idiom('2', '列子的故事。'), moeItem('3')]);
        let planned = planStage(state);
        const [params] = toBatchParams(state, planned[0]);
        assert.match(params.system, /allusion/);
        assert.match(params.messages[0].content, /莊子的寓言/);
        finishStage(state, planned, answersOf(planned, [{
            1: { pos: '形', equivalents: ['fickle'], definition: 'Changeable.', allusion: ' A fable of\nZhuangzi. ' },
            2: { pos: '形', equivalents: ['fickle'], definition: 'Changeable.', allusion: '' },
            3: { pos: '名', equivalents: ['word'], definition: 'A word.', allusion: 'Made up.' },
        }]), CONTEXT);
        assert.equal(state.results['1'].allusion, 'A fable of Zhuangzi.');
        assert.equal(state.results['2'].problem, 'no translated allusion');
        assert.equal(state.results['3'].allusion, '', 'an item with no allusion keeps none');

        planned = planStage(state);
        const reviewed = planned[0].chunks.flat();
        assert.equal(reviewed[0].translatedAllusion, 'A fable of Zhuangzi.');
        const [review] = toBatchParams(state, planned[0]);
        assert.match(review.messages[0].content, /A fable of Zhuangzi/);
        assert.match(review.system, /allusion/);
        finishStage(state, planned, answersOf(planned, [{ 1: { ok: true }, 3: { ok: true } }]), CONTEXT);

        planned = planStage(state);
        assert.equal(planned[0].chunks.flat()[0].rejected.problem, 'no translated allusion');
        finishStage(state, planned, answersOf(planned, [{}]), CONTEXT);

        const summary = summarizeWrite(state);
        assert.equal(summary.lines.length, 2);
        assert.deepEqual(summary.allusionLines, ['000000000001\tA fable of Zhuangzi.']);
        assert.equal(summary.accepted[0].translatedAllusion, 'A fable of Zhuangzi.');
    });

    it('builds a write request that asks for the part of speech and the definition', () => {
        const state = start([moeItem('1')]);
        const [planned] = planStage(state);
        const [params] = toBatchParams(state, planned);
        assert.match(params.messages[0].content, /字1/);
        assert.match(JSON.stringify(params), /definition/);
        assert.match(JSON.stringify(params), /"名"/);
    });
});
