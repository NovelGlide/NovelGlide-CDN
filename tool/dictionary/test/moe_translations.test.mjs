import assert from 'node:assert/strict';
import { test } from 'node:test';

import { TRANSLATION_SEPARATOR } from '../lib/english_translations.mjs';
import {
    isMoePair, isRewriteRow, MAX_ALLUSION_CHARS, MAX_DEFINITION_CHARS, MOE_ALLUSION_HEADER, MOE_TRANSLATION_HEADER,
    parseMoeAllusionFile, parseMoeTranslationFile, REWRITE_STATUS, toMoeAllusionLine, toMoeTranslationLine,
    toWrittenRows,
} from '../lib/moe_translations.mjs';

const HEADER = MOE_TRANSLATION_HEADER.join('\t');
const row = (cells = {}) => Object.values({
    headword: '書', reading: 'ㄕㄨ', pos: '名', key: 'abcdef012345', translation: `book${TRANSLATION_SEPARATOR}volume`,
    definition: 'A bound written work.', source: 'model:claude-sonnet-5-5', status: 'draft', ...cells,
}).join('\t');

test('the 繁 pairs are the translated ones', () => {
    assert.ok(isMoePair('zh-Hant-en'));
    assert.ok(isMoePair('zh-Hant-ja'));
    assert.ok(!isMoePair('en-zh-Hant'));
});

test('a data file parses into rows by key, comments skipped', () => {
    const rows = parseMoeTranslationFile(`${HEADER}\n# note\n${row()}\n`, 'x.tsv');
    assert.deepEqual(rows.get('abcdef012345'), {
        headword: '書', reading: 'ㄕㄨ', pos: '名', key: 'abcdef012345', equivalents: ['book', 'volume'],
        definition: 'A bound written work.', source: 'model:claude-sonnet-5-5', status: 'draft',
    });
});

test('a bad header or row fails loudly', () => {
    assert.throws(() => parseMoeTranslationFile('', 'x.tsv'), /header/);
    const bad = (cells) => () => parseMoeTranslationFile(`${HEADER}\n${row(cells)}`, 'x.tsv');
    assert.throws(bad({ key: 'xyz' }), /12 hex/);
    assert.throws(bad({ pos: 'noun' }), /part of speech/);
    assert.throws(bad({ source: 'me' }), /source/);
    assert.throws(bad({ status: 'done' }), /status/);
    assert.throws(bad({ translation: ' ' }), /equivalents/);
    assert.throws(bad({ definition: 'x'.repeat(MAX_DEFINITION_CHARS + 1) }), /definition/);
    assert.throws(() => parseMoeTranslationFile(`${HEADER}\n${row()}\n${row()}`, 'x.tsv'), /twice/);
    assert.throws(() => parseMoeTranslationFile(`${HEADER}\n書\tㄕㄨ`, 'x.tsv'), /cells/);
});

test('a written item becomes a draft line the parser reads back', () => {
    const line = toMoeTranslationLine(
        { headword: '書', reading: 'ㄕㄨ', key: 'abcdef012345' },
        { equivalents: ['book'], definition: 'A bound written work.', pos: '名' },
        'claude-sonnet-5-5',
    );
    const rows = parseMoeTranslationFile(`${HEADER}\n${line}`, 'x.tsv');
    assert.equal(rows.get('abcdef012345').status, 'draft');
    assert.deepEqual(rows.get('abcdef012345').equivalents, ['book']);
});

test('an allusion file parses into allusions by key, and a written one reads back', () => {
    const header = MOE_ALLUSION_HEADER.join('\t');
    const line = toMoeAllusionLine({ key: 'abcdef012345' }, 'A fable of Zhuangzi.');
    const allusions = parseMoeAllusionFile(`${header}\n# a comment\n${line}\n`, 'x');
    assert.deepEqual([...allusions], [['abcdef012345', 'A fable of Zhuangzi.']]);
});

test('a bad allusion file fails loudly', () => {
    const header = MOE_ALLUSION_HEADER.join('\t');
    assert.throws(() => parseMoeAllusionFile('key\n', 'x'), /header/);
    assert.throws(() => parseMoeAllusionFile(`${header}\nabcdef012345\n`, 'x'), /1 cells/);
    assert.throws(() => parseMoeAllusionFile(`${header}\nxyz\tA fable.\n`, 'x'), /12 hex/);
    assert.throws(() => parseMoeAllusionFile(`${header}\nabcdef012345\t \n`, 'x'), /1 to/);
    assert.throws(
        () => parseMoeAllusionFile(`${header}\nabcdef012345\t${'a'.repeat(MAX_ALLUSION_CHARS + 1)}\n`, 'x'),
        /1 to/,
    );
    assert.throws(
        () => parseMoeAllusionFile(`${header}\nabcdef012345\tA.\nabcdef012345\tB.\n`, 'x'),
        /given twice/,
    );
});

test('a row still to be written again parses, and a pack does not show it', () => {
    const rows = parseMoeTranslationFile(
        `${HEADER}\n${row({ status: REWRITE_STATUS })}\n${row({ key: '0123456789ab' })}\n`, 'x.tsv',
    );
    assert.ok(isRewriteRow(rows.get('abcdef012345')));
    assert.ok(!isRewriteRow(rows.get('0123456789ab')));
    assert.deepEqual([...toWrittenRows(rows).keys()], ['0123456789ab']);
});
