#!/usr/bin/env node
// =============================================================================
// tool/dictionary/apply_translation.mjs
//
// Takes the result of one run of translate/run_translation.mjs (spec 字典.md
// 「模型怎麼寫」) to where a person sees it. It needs no API key and runs in
// its own job.
//
// USAGE:
//   node tool/dictionary/apply_translation.mjs --result <dir>/result.json --body <file>
//
//   write      adds the accepted rows to data/translations/<pair>.tsv (status
//              draft, source model:<id>; a key the file already has is left
//              alone, unless its row is still to be written again, which the
//              new row replaces with its allusion) and writes the pull request body to <file>: the counts,
//              the sample for review, what the review still rejects and what
//              was not written.
//   blindtest  changes no file and writes the report to <file>.
// =============================================================================
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { readTranslationFile, TRANSLATIONS_DIR } from './lib/english_translations.mjs';
import {
    isMoePair, isRewriteRow, MOE_ALLUSION_HEADER, MOE_TRANSLATION_HEADER, readMoeAllusionFile,
    readMoeTranslationFile,
} from './lib/moe_translations.mjs';
import { PASS_RATE } from './lib/translation_run.mjs';

// The items a person reviews out of each run (spec: 200 of about 1,000).
const SAMPLE_SIZE = 200;
// GitHub's limit on a pull request body is 65,536 characters.
const MAX_LIST_ROWS = 150;

const readArg = (name) => {
    const at = process.argv.indexOf(`--${name}`);
    return at >= 0 ? process.argv[at + 1] : '';
};

const cell = (text) => String(text).replace(/\|/g, '\\|').replace(/\s+/g, ' ');

const toTable = (rows, columns) => {
    if (rows.length === 0) {
        return 'None.\n';
    }
    const shown = rows.slice(0, MAX_LIST_ROWS);
    const lines = [
        `| ${columns.map(([title]) => title).join(' | ')} |`,
        `| ${columns.map(() => '---').join(' | ')} |`,
        ...shown.map((row) => `| ${columns.map(([, pick]) => cell(pick(row))).join(' | ')} |`),
    ];
    const more = rows.length > shown.length ? `\n…and ${rows.length - shown.length} more.\n` : '';
    return `${lines.join('\n')}\n${more}`;
};

const formatUsage = (usage) => Object.entries(usage)
    .map(([model, u]) => `- ${model}: ${u.input_tokens.toLocaleString('en')} input, ${u.output_tokens.toLocaleString('en')} output tokens`)
    .join('\n');

// The rows to review: spread over the run by key, not the first ones.
const pickSample = (rows) => [...rows]
    .sort((a, b) => a.key.localeCompare(b.key))
    .slice(0, SAMPLE_SIZE);

// Drops from the file at `path` every data line whose key (column `column`)
// is in `keys`; the header and comments stay.
const dropLines = (path, keys, column) => {
    if (keys.size === 0 || !existsSync(path)) {
        return;
    }
    const kept = readFileSync(path, 'utf8').split('\n')
        .filter((line) => line === '' || line.startsWith('#') || !keys.has(line.split('\t')[column]));
    writeFileSync(path, kept.join('\n'));
};

// Writes the allusions of the `freshKeys` rows to the pair's allusion file
// (a key it already has is skipped, unless it is in `rewrittenKeys`: the
// old allusion goes with the old row); returns how many it wrote.
const appendAllusions = (result, freshKeys, rewrittenKeys) => {
    const path = resolve(TRANSLATIONS_DIR, `${result.pair}.allusions.tsv`);
    dropLines(path, rewrittenKeys, 0);
    const own = readMoeAllusionFile(result.pair);
    const lines = (result.allusionLines ?? [])
        .filter((line) => {
            const [key] = line.split('\t');
            return freshKeys.has(key) && !own.has(key);
        });
    if (lines.length > 0) {
        if (!existsSync(path)) {
            writeFileSync(path, `${MOE_ALLUSION_HEADER.join('\t')}\n`);
        }
        appendFileSync(path, `${lines.join('\n')}\n`);
    }
    return lines.length;
};

const applyWrite = (result) => {
    const isMoe = isMoePair(result.pair);
    const own = isMoe ? readMoeTranslationFile(result.pair) : readTranslationFile(result.pair);
    // The key's column: after the reading in a 教育部 file.
    const keyOf = (line) => line.split('\t')[isMoe ? 3 : 2];
    // A row still to be written again is replaced, so the old one goes first.
    const fresh = result.lines.filter((line) => !own.has(keyOf(line)) || isRewriteRow(own.get(keyOf(line))));
    const rewrittenKeys = new Set(fresh.map(keyOf).filter((key) => own.has(key)));
    const path = resolve(TRANSLATIONS_DIR, `${result.pair}.tsv`);
    dropLines(path, rewrittenKeys, 3);
    if (fresh.length > 0) {
        if (isMoe && !existsSync(path)) {
            writeFileSync(path, `${MOE_TRANSLATION_HEADER.join('\t')}\n`);
        }
        appendFileSync(path, `${fresh.join('\n')}\n`);
    }
    const freshKeys = new Set(fresh.map(keyOf));
    const allusions = appendAllusions(result, freshKeys, rewrittenKeys);
    const accepted = result.accepted.filter((row) => freshKeys.has(row.key));
    return [
        `Adds ${fresh.length} model-written ${result.pair} equivalents as \`draft\` rows (source \`model:${result.model}\`), each checked by the automatic checks and accepted by a review with ${result.reviewModel}.`,
        '',
        `- Written and accepted: ${fresh.length}${rewrittenKeys.size > 0 ? ` (${rewrittenKeys.size} of them replace a row whose definition was translated)` : ''}${fresh.length < result.lines.length ? ` (${result.lines.length - fresh.length} skipped: the file already has their key)` : ''}`,
        ...(allusions > 0 ? [`- With an allusion, written to \`${result.pair}.allusions.tsv\`: ${allusions}`] : []),
        `- Still rejected by the review after a rewrite, not written: ${result.forKai.length}`,
        `- Failed the checks after a rewrite, or no answer, not written: ${result.unwritten.length}`,
        '',
        '### Tokens',
        formatUsage(result.usage),
        '',
        `<details><summary>Sample for review (${Math.min(SAMPLE_SIZE, fresh.length)} rows)</summary>`,
        '',
        toTable(pickSample(accepted), [
            ['Headword', (r) => r.headword], ['POS', (r) => r.pos], ['Definition', (r) => r.definition],
            ['Equivalents', (r) => r.equivalents.join('、')],
            ...(isMoe ? [['Written definition', (r) => r.translatedDefinition ?? '']] : []),
            ['Key', (r) => r.key],
        ]),
        '</details>',
        '',
        '<details><summary>Rejected by the review</summary>',
        '',
        toTable(result.forKai, [
            ['Headword', (r) => r.headword], ['POS', (r) => r.pos], ['Definition', (r) => r.definition],
            ['Equivalents', (r) => r.equivalents.join('、')], ['Problem', (r) => r.problem],
        ]),
        '</details>',
        '',
        '<details><summary>Not written</summary>',
        '',
        toTable(result.unwritten, [
            ['Headword', (r) => r.headword], ['POS', (r) => r.pos], ['Definition', (r) => r.definition],
            ['Equivalents', (r) => r.equivalents.join('、')], ['Problem', (r) => r.problem],
        ]),
        '</details>',
        '',
    ].join('\n');
};

const reportBlindTest = (result) => [
    `## Blind test: ${result.pair}`,
    '',
    `A model passes at ${Math.round(PASS_RATE * 100)}% correct: an answer sharing an equivalent with Wiktionary's, or one the judge accepts.`,
    '',
    toTable(Object.entries(result.models).map(([model, r]) => ({ model, ...r })), [
        ['Model', (r) => r.model],
        ['Correct', (r) => `${r.match + r.acceptable} / ${r.total} (${(r.rate * 100).toFixed(1)}%)`],
        ['Same as reference', (r) => r.match],
        ['Judge accepted', (r) => r.acceptable],
        ['Wrong', (r) => r.wrong],
        ['Failed the checks', (r) => r.failedChecks],
        ['No answer', (r) => r.noAnswer + r.judge],
        ['Passed', (r) => (r.passed ? 'yes' : 'no')],
    ]),
    ...Object.entries(result.models).flatMap(([model, r]) => [
        `<details><summary>${model}: the ${r.judged.length} answers that differ from Wiktionary's</summary>`,
        '',
        toTable(r.judged, [
            ['Headword', (x) => x.headword], ['POS', (x) => x.pos], ['Definition', (x) => x.definition],
            ['Wiktionary', (x) => x.reference.join('、')], ['Model', (x) => x.equivalents.join('、')],
            ['Dropped (not in 教育部)', (x) => (x.dropped ?? []).join('、')],
            ['Verdict', (x) => x.verdict],
        ]),
        '</details>',
        '',
    ]),
    '### Tokens',
    formatUsage(result.usage),
    '',
].join('\n');

const main = () => {
    const result = JSON.parse(readFileSync(readArg('result'), 'utf8'));
    const body = result.mode === 'blindtest' ? reportBlindTest(result) : applyWrite(result);
    writeFileSync(readArg('body'), body);
    console.error(body);
};

main();
