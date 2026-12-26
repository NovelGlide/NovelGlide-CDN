// =============================================================================
// tool/dictionary/lib/english_wiktionary.mjs
//
// Reads the words of the packs whose book language is English from kaikki.org's
// English Wiktionary dump: English → English, and English → 日 / 繁 / 简, which
// are the same words and senses with an equivalent added to each sense that has
// one (english_translations.mjs). pack_shards.mjs writes them, as it does every
// other pack.
//
// The equivalents from our own data files are checked first
// (english_translation_checks.mjs): one that fails fails the build. A data
// row whose sense is gone from the dump is listed, not fatal: Wiktionary
// rewords definitions, and moving the row to the new sense is a person's job.
//
// kaikki.org replaces the dump every week under the same address and keeps no
// old ones, so the build uses the dump of the day and logs its Last-Modified
// date and sha256. Neither goes into a shard: they change every week, and would
// rename every file, the ones whose words didn't change included.
// =============================================================================
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
    createReadStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';

import { fillUsIpa, loadCmudict } from './cmudict.mjs';
import { createEnglishCollector, createEnglishParseStats, parseEnglishRecord } from './kaikki_en.mjs';
import { readReviewedLinks } from './english_links.mjs';
import { checkTranslationRows, isHantWordAccepted } from './english_translation_checks.mjs';
import { pickEquivalents, readTranslationFile, TRANSLATION_PAIRS } from './english_translations.mjs';
import { findPackSources } from './pack_sources.mjs';

const DUMP_URL = 'https://kaikki.org/dictionary/English/kaikki.org-dictionary-English.jsonl.gz';
const MAX_DUMP_GZ_BYTES = 2 * 1024 * 1024 * 1024;

const log = (msg) => console.error(msg);

export const fetchEnglishDump = (workDir) => {
    const dir = resolve(workDir, 'kaikki_en');
    const gz = resolve(dir, 'kaikki.org-dictionary-English.jsonl.gz');
    const dateFile = resolve(dir, 'last-modified');
    if (existsSync(gz) && existsSync(dateFile)) {
        log('    cached dump');
    } else {
        mkdirSync(dir, { recursive: true });
        const headers = execFileSync('curl', ['-fsSIL', '--retry', '3', DUMP_URL]).toString();
        const modified = [...headers.matchAll(/^last-modified:\s*(.+)$/gim)].at(-1)?.[1]?.trim();
        log(`    fetching ${DUMP_URL}`);
        const part = `${gz}.part`;
        execFileSync('curl', ['-fsSL', '--retry', '3', '-o', part, DUMP_URL]);
        if (statSync(part).size > MAX_DUMP_GZ_BYTES) {
            throw new Error(`English dump is ${statSync(part).size} bytes, over the ${MAX_DUMP_GZ_BYTES} cap`);
        }
        renameSync(part, gz);
        writeFileSync(dateFile, `${modified ?? ''}\n`);
    }
    const lastModified = readFileSync(dateFile, 'utf8').trim();
    const sha256 = createHash('sha256').update(readFileSync(gz)).digest('hex');
    return { path: gz, lastModified, sha256 };
};

export const readDumpAsync = async (path) => {
    const stats = createEnglishParseStats();
    const collector = createEnglishCollector(readReviewedLinks());
    const lines = createInterface({ input: createReadStream(path).pipe(createGunzip()), crlfDelay: Infinity });
    for await (const line of lines) {
        if (line !== '') {
            collector.add(parseEnglishRecord(JSON.parse(line), stats));
        }
    }
    return { stats, ...collector.finish() };
};

// A parsed word in the pack's shape: its IPA as readings, US and UK first.
export const toPackWord = (word) => ({
    headword: word.headword,
    readings: [
        ['ipa_us', word.ipaUs], ['ipa_uk', word.ipaUk], ['ipa', word.ipaOther],
    ].filter(([, text]) => text !== '').map(([kind, text]) => ({ kind, text })),
    senses: word.senses,
    isRegional: word.isRegional,
});

// The words of `pair`: every word and sense of `words`, each sense with the
// equivalents it has in that pair. Returns the words, the sources the
// equivalents came from, how many senses have one, and the data rows that
// matched no sense.
export const addEquivalents = (pair, words, ownRows, isHantAccepted) => {
    const usedSources = new Set();
    const matched = new Set();
    let sensesWithEquivalents = 0;
    const withEquivalents = words.map((word) => ({
        ...word,
        senses: word.senses.map((sense) => {
            const picked = pickEquivalents(pair, sense, ownRows, isHantAccepted);
            if (ownRows.has(sense.key)) {
                matched.add(sense.key);
            }
            if (picked === null) {
                return sense;
            }
            usedSources.add(picked.source);
            sensesWithEquivalents += 1;
            return { ...sense, translation: picked.equivalents };
        }),
    }));
    const unmatched = [...ownRows.values()].filter((row) => !matched.has(row.key));
    return { words: withEquivalents, usedSources, sensesWithEquivalents, unmatched };
};

// Yields the packs one by one, each as buildPackShards takes it: the words of
// all four at once would not fit in memory. `checkContext` is what
// english_translation_checks.mjs needs: the script character sets, the Taiwan
// terms and the 教育部 words.
export async function* readEnglishPacksAsync({ workDir, checkContext }) {
    log('--- English Wiktionary (kaikki.org)');
    const failures = [];
    const ownRowsByPair = new Map();
    for (const pair of TRANSLATION_PAIRS) {
        const rows = readTranslationFile(pair);
        failures.push(...checkTranslationRows(pair, rows, checkContext));
        ownRowsByPair.set(pair, rows);
    }
    if (failures.length > 0) {
        throw new Error(`equivalents failed their checks:\n  ${failures.join('\n  ')}`);
    }

    const dump = fetchEnglishDump(workDir);
    log(`    dump ${dump.lastModified}, sha256 ${dump.sha256}`);
    const parsed = await readDumpAsync(dump.path);
    log(`    ${parsed.words.length} words, ${parsed.forms.length} forms (${parsed.formsWithoutLemma} without a kept lemma), ${parsed.phrases.length} phrase rows`);
    log(`    ${JSON.stringify(parsed.stats)}`);
    log(`    US IPA from CMUdict for ${fillUsIpa(parsed.words, loadCmudict(workDir))} words Wiktionary gives none`);

    const shared = {
        sourceLang: 'en',
        forms: parsed.forms,
        phrases: parsed.phrases,
        packOptions: { marksUsage: true },
        meta: {
            source: 'English Wiktionary via kaikki.org (CC BY-SA 4.0)',
        },
    };
    yield {
        ...shared, pair: 'en-en', glossLang: 'en', words: parsed.words.map(toPackWord), sources: findPackSources('en-en'),
    };

    const isHantAccepted = (word) => isHantWordAccepted(word, checkContext.moeWords, checkContext);
    for (const pair of TRANSLATION_PAIRS) {
        const added = addEquivalents(pair, parsed.words, ownRowsByPair.get(pair), isHantAccepted);
        const senses = parsed.words.reduce((n, w) => n + w.senses.length, 0);
        log(`    ${pair}: ${added.sensesWithEquivalents} of ${senses} senses have an equivalent (${[...added.usedSources].join(', ')})`);
        for (const row of added.unmatched) {
            log(`    ${pair}: data row matches no sense, move or delete it: ${row.headword} (${row.pos}, ${row.key})`);
        }
        yield {
            ...shared,
            pair,
            glossLang: pair.slice('en-'.length),
            words: added.words.map(toPackWord),
            sources: findPackSources(pair, added.usedSources),
        };
    }
}
