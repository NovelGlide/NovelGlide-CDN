// =============================================================================
// tool/dictionary/lib/hans_checks.mjs
//
// The automatic checks on what a model writes for the 简 packs
// (hans_senses.mjs). An answer that fails one goes back to be written again.
//
//   • Script: no character only Traditional uses.
//   • Words: no Taiwan term from data/mainland_terms.tsv.
//   • Reading: one CC-CEDICT gives the headword, when it lists the headword
//     (a single character may keep another: it lacks some, as 排 pai3);
//     otherwise one syllable per character.
//   • Example: one sentence that holds the headword.
//   • Our own words: the definition, the example and the origin are compared
//     with the 教育部 text (moe_overlap.mjs). A definition fails when it
//     shares MIN_SHARED_GRAMS or more 4-character runs with its headword's
//     教育部 text and they are HEAD_OVERLAP_LIMIT of its own, or any run of 8
//     with any 教育部 text. A shorter shared run is a phrase anyone would
//     write (「父亲的母亲」). An example fails on a run of 8 that does not touch
//     its headword: an idiom's own characters fill half such a run. An origin names
//     the same people, places and books as 教育部's, so it fails only when
//     ORIGIN_OVERLAP_LIMIT of its 4-character runs are shared.
// =============================================================================
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { findMainlandTerms, parseTaiwanTerms } from './english_translation_checks.mjs';
import { compareWithMoe, HEAD_OVERLAP_LIMIT, normalizeForCompare } from './moe_overlap.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const MAINLAND_TERMS_PATH = resolve(SCRIPT_DIR, '../data/mainland_terms.tsv');

export const MIN_SHARED_GRAMS = 3;
export const ORIGIN_OVERLAP_LIMIT = 0.3;
export const MAX_DEFINITION_CHARS = 150;
export const MAX_EXAMPLE_CHARS = 60;

// The Taiwan terms, in the shape taiwan_terms.tsv's parser gives: here the
// term to find is the Taiwan one.
export const readMainlandTerms = () => parseTaiwanTerms(readFileSync(MAINLAND_TERMS_PATH, 'utf8'))
    .map(({ mainland, taiwan, exceptions }) => ({ mainland, taiwan, exceptions }));

const SYLLABLE = /^(?:[A-Za-z]|[a-zü:]+[1-5])$/iu;

// CC-CEDICT's readings by Simplified word: Map(simp → [pinyin, …]). A capital
// marks a name (Wang2); a reading listed both ways is kept in lower case.
export const indexCedictReadings = (cedict) => {
    const bySimp = new Map();
    for (const { simp, pinyin } of cedict) {
        const list = bySimp.get(simp) ?? [];
        const at = list.findIndex((other) => other.toLowerCase() === pinyin.toLowerCase());
        if (at < 0) {
            list.push(pinyin);
        } else if (pinyin === pinyin.toLowerCase()) {
            list[at] = pinyin;
        }
        bySimp.set(simp, list);
    }
    return bySimp;
};

const toReadingKey = (reading) => reading.toLowerCase().replace(/u:|v/g, 'ü').replace(/\s+/g, ' ').trim();

// Readings of words CC-CEDICT doesn't list, though it lists another word written
// the same way: its 降服 is "to surrender" (xiang2 fu2), not the lighter
// mourning. Each one was checked by hand.
const HOMOGRAPH_READINGS = new Map([
    ['降服', 'jiang4 fu2'],
    ['相称', 'xiang1 cheng1'],
    ['褶子', 'xue2 zi5'],
    ['暖暖', 'xuan1 xuan1'],
    ['呼号', 'hu1 hao4'],
    ['肚子', 'du3 zi5'],
    ['大家', 'da4 gu1'],
    ['应付', 'ying1 fu4'],
    ['应选', 'ying1 xuan3'],
    ['难兄难弟', 'nan2 xiong1 nan2 di4'],
    ['重犯', 'chong2 fan4'],
    ['睡觉', 'shui4 jue2'],
    ['哀乐', 'ai1 le4'],
    ['一行', 'yi1 hang2'],
    ['出处', 'chu1 chu3'],
    ['疑难', 'yi2 nan4'],
]);

// The reading to store for `headword`, given the one written. CC-CEDICT's
// reading of a word wins: its spelling of the written one when it lists that,
// or its only reading when it lists another. Three cases leave the written
// reading as it is, if it has a syllable per character: a word CC-CEDICT
// doesn't list, one of HOMOGRAPH_READINGS, and a single character, where
// CC-CEDICT leaves out the readings of rare senses (排 pai3).
// Returns { reading, problem }.
export const settleReading = (headword, written, readingsBySimp) => {
    if (HOMOGRAPH_READINGS.get(headword) === written) {
        return { reading: written, problem: '' };
    }
    const listed = readingsBySimp.get(headword) ?? [];
    const characters = [...headword.replace(/[^\p{L}\p{N}]/gu, '')];
    const match = listed.find((reading) => toReadingKey(reading) === toReadingKey(written))
        ?? (listed.length === 1 && characters.length > 1 ? listed[0] : undefined);
    if (match !== undefined) {
        // CC-CEDICT may list only the name (Long2 de2, a county) of a word the
        // sense uses as a common one: the writer's lower case stands.
        return { reading: written === written.toLowerCase() ? match.toLowerCase() : match, problem: '' };
    }
    if (listed.length > 1 && characters.length > 1) {
        return { reading: written, problem: `the reading must be one of CC-CEDICT's: ${listed.join(' / ')}` };
    }
    const syllables = written.replace(/,/g, ' ').split(/\s+/).filter((s) => s !== '');
    if (syllables.length !== characters.length || !syllables.every((s) => SYLLABLE.test(s))) {
        return { reading: written, problem: 'the reading must be numbered pinyin, one syllable per character' };
    }
    return { reading: syllables.join(' '), problem: '' };
};

// What is wrong with one text: its script and its words.
const findTextProblems = (name, text, { hantOnly, mainlandTerms }) => {
    const problems = [];
    const wrong = [...new Set([...text].filter((c) => hantOnly.has(c)))];
    if (wrong.length > 0) {
        problems.push(`${name}: Traditional characters ${wrong.join('')}`);
    }
    for (const term of findMainlandTerms(text, mainlandTerms)) {
        problems.push(`${name}: Taiwan term ${term.mainland} (mainland: ${term.taiwan})`);
    }
    return problems;
};

const isTooLong = (text, max) => [...text].length > max;

// What is wrong with one written answer on its own, as a list of reasons.
// `context` is { hantOnly, mainlandTerms }.
export const checkHansAnswer = ({ headword, definition, example, origin }, isOriginWanted, context) => {
    const problems = ['headword', 'definition', 'example', 'origin']
        .flatMap((name) => findTextProblems(name, { headword, definition, example, origin }[name], context));
    if (headword === '') {
        problems.push('no headword');
    }
    if (definition === '' || isTooLong(definition, MAX_DEFINITION_CHARS)) {
        problems.push(`the definition must have 1 to ${MAX_DEFINITION_CHARS} characters`);
    }
    if (example === '' || isTooLong(example, MAX_EXAMPLE_CHARS)) {
        problems.push(`the example must have 1 to ${MAX_EXAMPLE_CHARS} characters`);
    } else if (!example.includes(headword)) {
        problems.push(`the example must hold "${headword}" exactly`);
    }
    if (isOriginWanted && origin === '') {
        problems.push('no origin');
    }
    return problems;
};

// Stands for the headword in an example: no 教育部 text holds it.
const HEADWORD_MARK = '\uE000';
const TOO_CLOSE = 'too close to the text of a copyrighted dictionary';

// Compares written answers with the 教育部 text. `answers`: [{ headword,
// traditional, definition, example, origin }] (`traditional` through t2s);
// `corpus` from normalizeMoeSegments. Returns a list of reasons per answer.
export const findCopiedText = (answers, corpus) => {
    const heads = answers.map((a) => [...new Set([a.headword, a.traditional].map(normalizeForCompare))]);
    const compare = (name, toText = normalizeForCompare) => compareWithMoe(
        answers.map((a, i) => ({ text: toText(a[name], a), heads: heads[i] })), corpus,
    );
    const definitions = compare('definition');
    const examples = compare('example', (text, { headword }) => normalizeForCompare(text)
        .replaceAll(normalizeForCompare(headword), HEADWORD_MARK));
    const origins = compare('origin');
    return answers.map((_, i) => {
        const problems = [];
        const { grams, sharedGrams, copiedRun } = definitions[i];
        if (copiedRun !== '') {
            problems.push(`definition: ${TOO_CLOSE} (「${copiedRun}」); say it another way`);
        } else if (sharedGrams >= MIN_SHARED_GRAMS && sharedGrams / grams >= HEAD_OVERLAP_LIMIT) {
            problems.push(`definition: ${TOO_CLOSE}; say it another way`);
        }
        if (examples[i].copiedRun !== '') {
            problems.push(`example: ${TOO_CLOSE} (「${examples[i].copiedRun}」); write another sentence`);
        }
        const origin = origins[i];
        if (origin.grams > 0 && origin.sharedGrams / origin.grams >= ORIGIN_OVERLAP_LIMIT) {
            problems.push(`origin: ${TOO_CLOSE}; tell it another way`);
        }
        return problems;
    });
};
