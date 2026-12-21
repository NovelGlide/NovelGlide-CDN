// =============================================================================
// tool/dictionary/lib/english_translation_checks.mjs
//
// The automatic checks on the equivalents of the English → 日 / 繁 / 简 packs
// (spec 字典.md, 「品質把關」). A row of our own data files that fails one
// fails the build; a Wiktionary 繁 equivalent that fails one is just not
// shown.
//
//   • 繁 has no character only Simplified uses, 简 none only Traditional
//     uses. Detected, never converted: 繁 is never made from 简.
//   • 繁 has no mainland term from data/taiwan_terms.tsv.
//   • 繁 is a word of the 教育部 dictionaries (簡編本, 重編本, 成語典). A
//     reviewed row may skip this one: a person has checked a word the
//     dictionaries do not list (a new loanword, a phrase).
//   • Every equivalent is at most toMaxEquivalentChars(pair) long: an
//     equivalent is a word or a short phrase, not a definition. English
//     (zh-Hant-en) spells a phrase with more letters than Chinese or
//     Japanese, so it gets a longer limit.
//
// A model's answer is a list of up to three equivalents. A 繁 word the
// 教育部 dictionaries do not list is dropped from it rather than failing it
// (keepListedEquivalents): what is kept is still all listed, and the answer
// fails only when nothing is left or a kept word breaks another check.
// =============================================================================
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
export const TAIWAN_TERMS_PATH = resolve(SCRIPT_DIR, '../data/taiwan_terms.tsv');

export const MAX_EQUIVALENT_CHARS = 20;
export const MAX_ENGLISH_EQUIVALENT_CHARS = 40;

// The longest equivalent `pair` allows, in characters.
export const toMaxEquivalentChars = (pair) => (pair.endsWith('-en') ? MAX_ENGLISH_EQUIVALENT_CHARS : MAX_EQUIVALENT_CHARS);

export const NOT_A_MOE_WORD = 'not a word of the 教育部 dictionaries (needs review)';

// The characters only one script uses, from CC-CEDICT's paired forms: a
// character that differs between a word's Traditional and Simplified form
// belongs to that side, unless the other side also uses it somewhere
// (後 is Traditional, 后 is both).
export const buildScriptCharSets = (cedict) => {
    const hant = new Set();
    const hans = new Set();
    const both = new Set();
    for (const { trad, simp } of cedict) {
        const t = [...trad];
        const s = [...simp];
        if (t.length !== s.length) {
            continue;
        }
        for (let i = 0; i < t.length; i += 1) {
            if (t[i] === s[i]) {
                both.add(t[i]);
            } else {
                hant.add(t[i]);
                hans.add(s[i]);
            }
        }
    }
    const hantOnly = new Set([...hant].filter((c) => !hans.has(c) && !both.has(c)));
    const hansOnly = new Set([...hans].filter((c) => !hant.has(c) && !both.has(c)));
    return { hantOnly, hansOnly };
};

// Parses data/taiwan_terms.tsv: `mainland  taiwan  exceptions`, the
// exceptions (words that contain the mainland term but are fine) joined by
// 、. Lines starting with # are comments.
export const parseTaiwanTerms = (text) => text
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.startsWith('#'))
    .map((line) => {
        const [mainland, taiwan, exceptions = ''] = line.split('\t').map((c) => c.trim());
        if (!mainland || !taiwan) {
            throw new Error(`taiwan_terms.tsv: bad line "${line}"`);
        }
        return { mainland, taiwan, exceptions: exceptions.split('、').filter((e) => e !== '') };
    });

export const readTaiwanTerms = () => parseTaiwanTerms(readFileSync(TAIWAN_TERMS_PATH, 'utf8'));

// The mainland terms in `text`, each { mainland, taiwan }, skipping a match
// that sits inside one of the term's exceptions.
export const findMainlandTerms = (text, terms) => terms.filter(({ mainland, exceptions }) => {
    let from = text.indexOf(mainland);
    while (from >= 0) {
        const inException = exceptions.some((e) => {
            const at = text.indexOf(e, Math.max(0, from - e.length + 1));
            return at >= 0 && at <= from && from + mainland.length <= at + e.length;
        });
        if (!inException) {
            return true;
        }
        from = text.indexOf(mainland, from + 1);
    }
    return false;
});

// What is wrong with one equivalent, as a list of reasons ([] when nothing).
// `context` is { charSets, taiwanTerms, moeWords }; `isReviewed` lets a 繁
// word the 教育部 dictionaries do not list through.
export const checkEquivalent = (pair, word, context, isReviewed) => {
    const problems = [];
    const maxChars = toMaxEquivalentChars(pair);
    if ([...word].length > maxChars) {
        problems.push(`longer than ${maxChars} characters`);
    }
    if (pair === 'en-zh-Hans') {
        const wrong = [...word].filter((c) => context.charSets.hantOnly.has(c));
        if (wrong.length > 0) {
            problems.push(`Traditional-only characters ${wrong.join('')}`);
        }
    }
    if (pair === 'en-zh-Hant') {
        const wrong = [...word].filter((c) => context.charSets.hansOnly.has(c));
        if (wrong.length > 0) {
            problems.push(`Simplified-only characters ${wrong.join('')}`);
        }
        for (const term of findMainlandTerms(word, context.taiwanTerms)) {
            problems.push(`mainland term ${term.mainland} (Taiwan: ${term.taiwan})`);
        }
        if (!isReviewed && !context.moeWords.has(word)) {
            problems.push(NOT_A_MOE_WORD);
        }
    }
    return problems;
};

// A model's equivalents without the ones whose only problem is that the
// 教育部 dictionaries do not list them, and what the others break, one line
// per problem. Every equivalent is dropped when none is listed: the answer
// then has nothing to show and the caller treats it as no answer.
export const keepListedEquivalents = (pair, words, context) => {
    const kept = [];
    const problems = [];
    for (const word of words) {
        const found = checkEquivalent(pair, word, context, false);
        if (found.length === 1 && found[0] === NOT_A_MOE_WORD) {
            continue;
        }
        kept.push(word);
        problems.push(...found.map((problem) => `"${word}": ${problem}`));
    }
    return { kept, problems };
};

// Checks every row of a data file; returns one line per problem.
export const checkTranslationRows = (pair, rows, context) => {
    const failures = [];
    for (const row of rows.values()) {
        for (const word of row.equivalents) {
            for (const problem of checkEquivalent(pair, word, context, row.status === 'reviewed')) {
                failures.push(`${pair} ${row.headword} (${row.pos}, ${row.key}) "${word}": ${problem}`);
            }
        }
    }
    return failures;
};
