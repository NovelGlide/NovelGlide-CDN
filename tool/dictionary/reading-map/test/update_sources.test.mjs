import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    assertArchiveType, extractLatestCommit, extractLatestFilename, readPin, repinText, rewritePin,
} from '../update_sources.mjs';

const buildLink = (name, text) => `<a href="download/${name}.zip" onclick="x()">${text}</a>`;

test('the 「下載」 link names the latest file; blank-text links are older releases', () => {
    const html = `${buildLink('dict_idioms_2020_20260929', '\n下載')}${buildLink('dict_idioms_2020_20260625', ' ')}`;
    assert.equal(
        extractLatestFilename(html, 'dict_idioms_2020', '成語典'),
        'dict_idioms_2020_20260929',
    );
});

test('the same file linked twice is one candidate', () => {
    const html = `${buildLink('dict_concised_2014_20260929', '下載')}${buildLink('dict_concised_2014_20260929', '下載')}`;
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
        () => extractLatestFilename(buildLink('dict_idioms_2021_20270101', '下載'), 'dict_idioms_2020', '成語典'),
        /found 0/,
    );
});

test('several different 「下載」 candidates fail closed', () => {
    const html = `${buildLink('dict_idioms_2020_20260929', '下載')}${buildLink('dict_idioms_2020_20260625', '下載')}`;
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

test('a download that is not the source\'s archive type stops the run', () => {
    const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00]);
    const xz = Buffer.from([0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00, 0x01]);
    assert.doesNotThrow(() => assertArchiveType(zip, 'moe', '簡編本'));
    assert.doesNotThrow(() => assertArchiveType(xz, 'g0v', '重編'));
    assert.throws(() => assertArchiveType(xz, 'moe', '簡編本'), /not a zip archive/);
    assert.throws(() => assertArchiveType(zip, 'g0v', '重編'), /not a xz archive/);
    assert.throws(() => assertArchiveType(Buffer.from('<html>404</html>'), 'moe', '簡編本'), /not a zip archive/);
});

test('pins are rewritten only when every source measured; a later failure returns no text', async () => {
    const pins = "const A_FILE = 'a0';\nconst A_SHA = 's0';\nconst B_FILE = 'b0';\nconst B_SHA = 't0';\n";
    const sources = [
        { label: 'A', fileConstant: 'A_FILE', shaConstant: 'A_SHA' },
        { label: 'B', fileConstant: 'B_FILE', shaConstant: 'B_SHA' },
    ];
    const outdated = [{ source: sources[0], latest: 'a1' }, { source: sources[1], latest: 'b1' }];

    const done = await repinText(pins, outdated, async (source, latest) => `hash-${source.label}-${latest}`);
    assert.equal(
        done,
        "const A_FILE = 'a1';\nconst A_SHA = 'hash-A-a1';\nconst B_FILE = 'b1';\nconst B_SHA = 'hash-B-b1';\n",
    );

    const measured = [];
    await assert.rejects(
        repinText(pins, outdated, async (source) => {
            measured.push(source.label);
            if (source.label === 'B') {
                throw new Error('B download failed');
            }
            return 'hash-A';
        }),
        /B download failed/,
    );
    assert.deepEqual(measured, ['A', 'B']);
});
