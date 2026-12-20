// =============================================================================
// tool/dictionary/lib/cmudict.mjs
//
// The CMU Pronouncing Dictionary (CMUdict, © Carnegie Mellon University,
// BSD-2-Clause): American pronunciations of about 135k words in ARPAbet. The
// English packs take a word's US IPA from it when Wiktionary gives none
// (spec 字典.md, 「音標的來源」), converted to IPA here.
//
// Pinned by commit and sha256: the file at another commit, or a changed file,
// fails the build until the pin is moved on purpose.
// =============================================================================
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';

const CMUDICT_COMMIT = '74790861f652b15e4ac49015a90074ad62a27690';
const CMUDICT_SHA256 = '81917843c7f44ce2b094ac63873c2c7a4cf802040792c455ba3ca406891c3d22';
const CMUDICT_URL = `https://raw.githubusercontent.com/cmusphinx/cmudict/${CMUDICT_COMMIT}/cmudict.dict`;

const VOWELS = new Map([
    ['AA', 'ɑ'], ['AE', 'æ'], ['AO', 'ɔ'], ['AW', 'aʊ'], ['AY', 'aɪ'], ['EH', 'ɛ'], ['EY', 'eɪ'],
    ['IH', 'ɪ'], ['IY', 'i'], ['OW', 'oʊ'], ['OY', 'ɔɪ'], ['UH', 'ʊ'], ['UW', 'u'],
]);
const CONSONANTS = new Map([
    ['B', 'b'], ['CH', 'tʃ'], ['D', 'd'], ['DH', 'ð'], ['F', 'f'], ['G', 'ɡ'], ['HH', 'h'], ['JH', 'dʒ'],
    ['K', 'k'], ['L', 'l'], ['M', 'm'], ['N', 'n'], ['NG', 'ŋ'], ['P', 'p'], ['R', 'ɹ'], ['S', 's'],
    ['SH', 'ʃ'], ['T', 't'], ['TH', 'θ'], ['V', 'v'], ['W', 'w'], ['Y', 'j'], ['Z', 'z'], ['ZH', 'ʒ'],
]);

// Consonant clusters English starts a syllable with, so a stress mark goes
// before the whole cluster (/ˈstɹɔŋ/), not inside it.
const ONSETS = new Set([
    'P R', 'P L', 'B R', 'B L', 'T R', 'D R', 'K R', 'K L', 'G R', 'G L', 'F R', 'F L', 'TH R', 'SH R',
    'S P', 'S T', 'S K', 'S M', 'S N', 'S L', 'S W', 'S F', 'T W', 'D W', 'K W', 'G W', 'TH W',
    'P Y', 'B Y', 'F Y', 'M Y', 'K Y', 'V Y', 'HH Y',
    'S P R', 'S T R', 'S K R', 'S P L', 'S K W', 'S K Y', 'S P Y',
]);

const toVowel = (base, stress) => {
    if (base === 'AH') {
        return stress === '0' ? 'ə' : 'ʌ';
    }
    if (base === 'ER') {
        return stress === '0' ? 'ɚ' : 'ɝ';
    }
    return VOWELS.get(base);
};

// The onset of the syllable whose vowel is at `vowelAt`: the longest run of
// consonants before it that is one consonant or a cluster in ONSETS.
const findOnsetStart = (phones, vowelAt, previousVowelAt) => {
    let start = vowelAt;
    while (start - 1 > previousVowelAt) {
        const run = phones.slice(start - 1, vowelAt).map((p) => p.base);
        if (run.length > 1 && !ONSETS.has(run.join(' '))) {
            break;
        }
        if (run.length === 1 && run[0] === 'NG') {
            break;
        }
        start -= 1;
    }
    return start;
};

// ARPAbet phones (`S AO1 F T W EH2 R`) as IPA between slashes (/ˈsɔftˌwɛɹ/).
// A word of one syllable gets no stress mark, as in Wiktionary. Null when a
// phone is unknown.
export const toIpa = (arpabet) => {
    const phones = arpabet.trim().split(/\s+/).map((p) => {
        const m = /^([A-Z]+)([012])?$/.exec(p);
        return m ? { base: m[1], stress: m[2] ?? null } : null;
    });
    if (phones.some((p) => p === null || (p.stress === null ? !CONSONANTS.has(p.base) : toVowel(p.base, p.stress) === undefined))) {
        return null;
    }
    const vowels = phones.map((p, i) => (p.stress === null ? -1 : i)).filter((i) => i >= 0);
    const marks = new Map();
    if (vowels.length > 1) {
        vowels.forEach((at, n) => {
            const mark = { 1: 'ˈ', 2: 'ˌ' }[phones[at].stress];
            if (mark) {
                marks.set(findOnsetStart(phones, at, n === 0 ? -1 : vowels[n - 1]), mark);
            }
        });
    }
    const ipa = phones.map((p, i) => (marks.get(i) ?? '')
        + (p.stress === null ? CONSONANTS.get(p.base) : toVowel(p.base, p.stress))).join('');
    return `/${ipa}/`;
};

// Parses cmudict.dict into lower-cased word → IPA, taking each word's first
// pronunciation (`read`, not `read(2)`) and skipping comments.
export const parseCmudict = (text) => {
    const words = new Map();
    for (const line of text.split('\n')) {
        const m = /^(\S+?)(\(\d+\))?\s+([^#]+?)\s*(#.*)?$/.exec(line);
        if (!m || m[2] !== undefined) {
            continue;
        }
        const word = m[1].toLowerCase();
        const ipa = toIpa(m[3]);
        if (ipa !== null && !words.has(word)) {
            words.set(word, ipa);
        }
    }
    return words;
};

export const loadCmudict = (workDir) => {
    const dir = resolve(workDir, 'cmudict');
    const path = resolve(dir, `cmudict-${CMUDICT_COMMIT.slice(0, 12)}.dict`);
    if (!existsSync(path)) {
        mkdirSync(dir, { recursive: true });
        execFileSync('curl', ['-fsSL', '--retry', '3', '-o', `${path}.part`, CMUDICT_URL]);
        renameSync(`${path}.part`, path);
    }
    const bytes = readFileSync(path);
    const sha = createHash('sha256').update(bytes).digest('hex');
    if (sha !== CMUDICT_SHA256) {
        throw new Error(`CMUdict at ${CMUDICT_COMMIT} has sha256 ${sha}, pinned ${CMUDICT_SHA256}`);
    }
    return parseCmudict(bytes.toString('utf8'));
};

// Fills the US IPA of each word Wiktionary gives none from CMUdict; returns
// how many it filled. Only a word CMUdict has as written, lower-cased, is
// filled: a phrase has no entry.
export const fillUsIpa = (words, cmudict) => {
    let filled = 0;
    for (const word of words) {
        if (word.ipaUs === '') {
            const ipa = cmudict.get(word.headword.toLowerCase());
            if (ipa !== undefined) {
                word.ipaUs = ipa;
                filled += 1;
            }
        }
    }
    return filled;
};
