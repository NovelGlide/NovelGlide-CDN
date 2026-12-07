import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    extractLatestCommit, extractLatestFilename, readPin, rewritePin,
} from '../update_sources.mjs';

const link = (name, text) => `<a href="download/${name}.zip" onclick="x()">${text}</a>`;

test('the 「下載」 link names the latest file; blank-text links are older releases', () => {
    const html = `${link('dict_idioms_2020_20260929', '\n下載')}${link('dict_idioms_2020_20260625', ' ')}`;
    assert.equal(
        extractLatestFilename(html, 'dict_idioms_2020', '成語典'),
        'dict_idioms_2020_20260929',
    );
});

test('the same file linked twice is one candidate', () => {
    const html = `${link('dict_concised_2014_20260929', '下載')}${link('dict_concised_2014_20260929', '下載')}`;
    assert.equal(
        extractLatestFilename(html, 'dict_concised_2014', '簡編本'),
        'dict_concised_2014_20260929',
    );
});

test('zero candidates fail closed', () => {
    assert.throws(
        () => extractLatestFilename('<html></html>', 'dict_idioms_2020', '成語典'),
        /found 0/,
    );
});

test('a changed release year in the name fails closed', () => {
    assert.throws(
        () => extractLatestFilename(link('dict_idioms_2021_20270101', '下載'), 'dict_idioms_2020', '成語典'),
        /found 0/,
    );
});

test('several different 「下載」 candidates fail closed', () => {
    const html = `${link('dict_idioms_2020_20260929', '下載')}${link('dict_idioms_2020_20260625', '下載')}`;
    assert.throws(
        () => extractLatestFilename(html, 'dict_idioms_2020', '成語典'),
        /found 2/,
    );
});

test('the commit answer must be exactly one 40-hex sha', () => {
    const sha = 'a'.repeat(40);
    assert.equal(extractLatestCommit([{ sha }], '重編'), sha);
    assert.throws(() => extractLatestCommit([], '重編'), /not one commit/);
    assert.throws(() => extractLatestCommit([{ sha: 'abc' }], '重編'), /not one commit/);
    assert.throws(() => extractLatestCommit({ message: 'rate limited' }, '重編'), /not one commit/);
});

test('a pin is rewritten in place and nothing else changes', () => {
    const source = "const A = 'old';\nconst B = 'keep';\n";
    assert.equal(readPin(source, 'A', 'x'), 'old');
    assert.equal(rewritePin(source, 'A', 'new$&', 'x'), "const A = 'new$&';\nconst B = 'keep';\n");
});

test('a pin line that is missing or duplicated fails closed', () => {
    assert.throws(() => readPin("const B = 'x';\n", 'A', 'x'), /matched 0/);
    assert.throws(() => rewritePin("const A = 'x';\nconst A = 'y';\n", 'A', 'z', 'x'), /matched 2/);
});
