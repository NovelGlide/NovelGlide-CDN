// =============================================================================
// tool/dictionary/lib/english_worklist_inputs.mjs
//
// What a worklist of English senses is picked from: the Kaikki English dump
// (each headword with its senses, each inflected form with its headword) and
// the frequency list that orders the work. Shared by draft_english_worklist.mjs
// and prepare_translation.mjs.
//
// The frequency list is FrequencyWords' English 50k list (OpenSubtitles,
// hermitdave/FrequencyWords, MIT), pinned by commit; it only orders the work
// and nothing of it ships.
// =============================================================================
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import { fetchEnglishDump, readDumpAsync } from './english_wiktionary.mjs';
import { keepPresentDaySenses } from './english_worklist.mjs';

const FREQUENCY_COMMIT = '525f9b560de45753a5ea01069454e72e9aa541c6';
const FREQUENCY_URL = `https://raw.githubusercontent.com/hermitdave/FrequencyWords/${FREQUENCY_COMMIT}/content/2018/en/en_50k.txt`;

// Phrase words must be among this many commonest words.
export const PHRASE_WORD_RANK = 5000;

// The commonest English words, most common first, lower case.
export const readFrequency = (workDir) => {
    const path = resolve(workDir, 'frequency', `en_50k-${FREQUENCY_COMMIT.slice(0, 12)}.txt`);
    if (!existsSync(path)) {
        mkdirSync(dirname(path), { recursive: true });
        execFileSync('curl', ['-fsSL', '--retry', '3', '-o', path, FREQUENCY_URL]);
    }
    return readFileSync(path, 'utf8').split('\n').map((line) => line.split(' ')[0]).filter((w) => w !== '');
};

// The English words of the dump with a present-day sense, by headword, and each inflected form's
// headwords (went → [go]).
export const loadEnglishWordsAsync = async (workDir) => {
    const parsed = await readDumpAsync(fetchEnglishDump(workDir).path);
    const wordsByHeadword = new Map(keepPresentDaySenses(parsed.words).map((w) => [w.headword, w]));
    const lemmaOf = new Map();
    for (const { form, lemma } of parsed.forms) {
        // A form can have several rows for one lemma.
        lemmaOf.set(form, [...new Set([...(lemmaOf.get(form) ?? []), lemma])]);
    }
    return { wordsByHeadword, lemmaOf };
};
