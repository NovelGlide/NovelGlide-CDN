import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    checkHansAnswer, findCopiedText, indexCedictReadings, readMainlandTerms, settleReading,
} from '../lib/hans_checks.mjs';
import { normalizeMoeSegments } from '../lib/moe_overlap.mjs';

const READINGS = indexCedictReadings([
    { simp: '王', pinyin: 'Wang2' }, { simp: '王', pinyin: 'wang2' }, { simp: '王', pinyin: 'wang4' },
    { simp: '龙的', pinyin: 'Long2 de2' }, { simp: '奔命', pinyin: 'ben1 ming4' }, { simp: '排', pinyin: 'pai2' },
    { simp: '东西', pinyin: 'dong1 xi1' }, { simp: '东西', pinyin: 'dong1 xi5' }, { simp: '女红', pinyin: 'nu:3 gong1' },
]);
const settle = (headword, written) => settleReading(headword, written, READINGS);

test('a reading listed as a name and as a word is kept in lower case, once', () => {
    assert.deepEqual(READINGS.get('王'), ['wang2', 'wang4']);
});

test('CC-CEDICT\'s reading of a word wins', () => {
    assert.deepEqual(settle('奔命', 'ben4 ming4'), { reading: 'ben1 ming4', problem: '' });
    assert.deepEqual(settle('女红', 'nü3 gong1'), { reading: 'nu:3 gong1', problem: '' });
    assert.deepEqual(settle('龙的', 'long2 de2'), { reading: 'long2 de2', problem: '' });
    assert.match(settle('东西', 'dong1 xi3').problem, /dong1 xi1 \/ dong1 xi5/);
});

test('a single character may have a reading CC-CEDICT does not list', () => {
    assert.deepEqual(settle('排', 'pai3'), { reading: 'pai3', problem: '' });
    assert.match(settle('排', 'pai').problem, /numbered pinyin/);
});

test('a different word written like one CC-CEDICT lists keeps its own reading', () => {
    const readings = new Map([['降服', ['xiang2 fu2']]]);
    assert.equal(settleReading('降服', 'jiang4 fu2', readings).reading, 'jiang4 fu2');
    assert.equal(settleReading('降服', 'xiang2 fu2', readings).reading, 'xiang2 fu2');
});

test('a word CC-CEDICT does not list needs a syllable per character', () => {
    assert.deepEqual(settle('甲乙，丙', 'jia3 yi3, bing3'), { reading: 'jia3 yi3 bing3', problem: '' });
    assert.match(settle('甲乙', 'jia3').problem, /one syllable per character/);
});

const CONTEXT = { hantOnly: new Set(['體', '軟']), mainlandTerms: readMainlandTerms() };
const ANSWER = { headword: '软件', definition: '计算机程序。', example: '这个软件很好用。', origin: '' };
const check = (cells, isOriginWanted = false) => checkHansAnswer({ ...ANSWER, ...cells }, isOriginWanted, CONTEXT);

test('an answer in mainland Simplified passes', () => {
    assert.deepEqual(check({}), []);
});

test('Traditional characters, Taiwan terms, a missing headword and a missing origin are found', () => {
    assert.match(check({ definition: '軟體。' }).join(), /definition: Traditional characters 軟體/);
    assert.match(check({ definition: '用计程车载客。' }).join(), /Taiwan term/);
    assert.match(check({ example: '没有这个词。' }).join(), /must hold "软件"/);
    assert.match(check({}, true).join(), /no origin/);
    assert.match(check({ definition: '' }).join(), /1 to/);
    assert.match(check({ example: `软件${'很'.repeat(80)}` }).join(), /1 to/);
});

const CORPUS = normalizeMoeSegments(
    [{ head: '山', text: '地面上由土石構成的高聳部分' }, { head: '水', text: '他每天清晨都到河邊去打水回家' }],
    (texts) => texts.map((t) => t.replaceAll('構', '构').replaceAll('聳', '耸').replaceAll('邊', '边')),
);
const findCopied = (cells) => findCopiedText([{ headword: '山', traditional: '山', definition: '', example: '', origin: '', ...cells }], CORPUS)[0];

test('our own words pass, 教育部\'s do not', () => {
    assert.deepEqual(findCopied({ definition: '比四周高出许多的石头和泥土。', example: '我们一早就去爬山。' }), []);
    assert.match(findCopied({ definition: '地面上由土石构成的高地。' }).join(), /definition: too close/);
    assert.match(findCopied({ example: '山里人每天清晨都到河边去打水。' }).join(), /example: too close/);
    assert.match(findCopied({ origin: '地面上由土石构成。' }).join(), /origin: too close/);
});
