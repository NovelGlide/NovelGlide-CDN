#!/usr/bin/env node
// =============================================================================
// tool/dictionary/build_packs.mjs
//
// Builds the Dictionary v2 PACK set — one per (sourceLang, glossLang) pair, cut
// into SQLite files of at most 3 MB (shards; lib/pack_shards.mjs), one manifest
// item per shard with a `shard` field — plus the manifest that a consumer's
// signed-asset pipeline downloads.
// Replaces the v1 single-bundled-db builder; the packs are download-on-demand
// build artifacts (never committed), produced at release time + uploaded behind
// the dictionary asset delegation.
//
// PACKS (source → gloss; English is the floor — unsupported pairs fall back to
// the source's en pack at runtime, so every source ships an en pack):
//   繁→繁 · 繁→英 · 繁→日 (教育部 簡編本 + 成語典: reading + 釋義/內容, then the old
//                       words and senses of 重編本: lib/moe_revised.mjs; 英 and
//                       日 = our own rows on the same senses)
//   简→简 · 简→英 · 简→日 (our own headwords, definitions and examples on the 繁
//                       packs' senses: lib/hans_senses.mjs; 英 and 日 are the
//                       繁→英 and 繁→日 rows of the same sense. A word they lack
//                       comes from the Chinese Wiktionary (简) or CC-CEDICT
//                       (英). 简→日 waits until every sense is in Japanese)
//   日→日 · 日→英 · 日→繁 · 日→简 (JMdict's words and senses, common words first:
//                       lib/jmdict_senses.mjs; 英 = its glosses, the others =
//                       our own definitions, equivalents and examples:
//                       lib/ja_senses.mjs. A sense with no row of ours yet
//                       shows JMdict's English glosses)
//   英→英              (English Wiktionary via kaikki.org:
//                       lib/english_wiktionary.mjs)
//   英→日 · 英→繁 · 英→简 (the same, with an equivalent per sense from our own
//                       data/translations/ files and Wiktionary's translation
//                       tables: lib/english_translations.mjs; checked by
//                       lib/english_translation_checks.mjs)
//
// The Chinese and Japanese packs also list each headword a tap finds only parts
// of under those parts (薦頭 under 薦 and 頭), as the English ones do their
// phrases: lib/joined_phrases.mjs.
//
// A consumer keeps its own list of the pairs; it does not read this file.
//
// SOURCING:
//   • 繁 readings + definitions are 教育部 (authoritative), verbatim. They are
//     CC BY-ND, so they are never converted into Simplified: there is no 繁→简
//     pack, and no 简→繁 pack built by bridging a 简 word to 教育部 text.
//   • The 简 packs take only facts from 教育部: which senses a word has, in
//     which order, and an idiom's origin. The text is ours
//     (data/translations/zh-Hans.tsv), compared with 教育部's before it is
//     kept (lib/hans_checks.mjs).
//   • A mainland word with no row of ours (内卷) takes its 简→简 definitions
//     from the Chinese Wiktionary (CC BY-SA), minus what was copied from
//     教育部, read from the committed
//     tool/dictionary/data/zh_wiktionary_hans.tsv (update_hans_glosses.mjs).
//   • 繁 universe = 教育部 簡編本 ∪ 成語典 ∪ 重編本 (繁→英 and 繁→日 take a
//     重編本 word once all its senses are written); 简→英 universe = our rows ∪
//     CC-CEDICT simp; 简→简 universe = our rows ∪ the Wiktionary file;
//     简→日 universe = our rows; ja = JMdict, for all four packs.
//   • The variant and rare characters 教育部 does not explain come from
//     data/extra_chars.tsv and 《康熙字典》 (lib/extra_char_words.mjs).
//   • 日 words are ordered by JMdict's own marks and the FrequencyWords list,
//     because the app shows the first of the words that share a spelling.
//   • 繁 reading = 教育部 注音 + 漢語拼音 (verbatim). 简 reading = CC-CEDICT 大陸
//     拼音 (numbered, verbatim — accented formatting is a deferred ticket).
//
// SCOPE: 教育部 = 簡編本 (45k modern defined words) ∪《成語典》(idioms — 釋義 +
// 典故說明 + 用法說明-例句; an idiom wins a 繁 surface collision) ∪《重編國語辭典
// 修訂本》, whose new senses go into the other two's entries (lib/moe_merge.mjs).
//
// The same run generates the reading maps of the reader page and the word lists
// it cuts Chinese text with, and writes them as reading files with a manifest of
// their own (lib/reading_files.mjs).
//
// USAGE:  node tool/dictionary/build_packs.mjs   (idempotent; caches downloads)
// =============================================================================
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildScriptCharSets, readTaiwanTerms } from './lib/english_translation_checks.mjs';
import { readEnglishPacksAsync } from './lib/english_wiktionary.mjs';
import { readCsldRows, readRevisedJson, readRevisedRows } from './reading-map/build_taiwan_reading_map.mjs';
import { parseVariantRows } from './reading-map/build_taiwan_variant_map.mjs';
import { readHansGlosses } from './lib/hans_glosses.mjs';
import { WORD_LISTS } from './lib/chinese_word_list.mjs';
import { toCjkPackWords } from './lib/cjk_pack_words.mjs';
import {
    buildSimplifier, findMissingHansSenses, findUntranslatedHansSenses, groupHansWords, toHansPackWords,
    toTranslatedHansPackWords,
} from './lib/hans_pack_words.mjs';
import { HANS_NAME, readHansFile } from './lib/hans_senses.mjs';
import { EXTRA_CHARS_PATH, parseExtraChars } from './lib/extra_chars.mjs';
import { listRareCharWords, listVariantForms } from './lib/extra_char_words.mjs';
import { toJaPackWords } from './lib/ja_pack_words.mjs';
import { readJaFile } from './lib/ja_senses.mjs';
import { listRankedWords } from './lib/jmdict_senses.mjs';
import { listJoinedPhrases } from './lib/joined_phrases.mjs';
import { mergeIdiomWords, removeIdiomHeadwords, toIdiomWords } from './lib/moe_idioms.mjs';
import { findMissingSenses, toMoePackWords } from './lib/moe_pack_words.mjs';
import { mergePackWords, separateNewSenses } from './lib/moe_merge.mjs';
import { listReferenceForms, listRevisedPackWords, readRevisedWords } from './lib/moe_revised.mjs';
import { buildRevisedPosIndex, readMoeWords } from './lib/moe_senses.mjs';
import { readOwnWords } from './lib/own_senses.mjs';
import {
    MOE_POS_PAIR, readMoeAllusionFile, readMoeTranslationFile, toWrittenRows,
} from './lib/moe_translations.mjs';
import { DICT_GS } from './lib/schema.mjs';
import {
    loadCedict, loadIdioms, loadJaFrequency, loadJmdictEntries, loadKangxi, loadMoedict, loadReadingMapWords,
    toChineseWordsPath,
} from './lib/sources.mjs';
import { buildPackShards } from './lib/pack_shards.mjs';
import { findPackSources } from './lib/pack_sources.mjs';
import { listWordsByNotation, writeReadingFiles } from './lib/reading_files.mjs';
import { generateReadingMaps } from './lib/reading_maps.mjs';
import { buildJapaneseTokenizerAsync, splitChineseWord, splitJapaneseWord } from './lib/word_splitters.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_DIR = resolve(SCRIPT_DIR, '../../.build/dictionary');
const OUT_DIR = resolve(WORK_DIR, 'dist');
const READING_MAP_DIR = resolve(WORK_DIR, 'reading_map');

// Floor row counts — a pack far below signals a parse/join regression (empty or
// half-built pack) and fails the build closed rather than shipping a stub.
// Floors are set just under the measured counts. 繁→繁 draws only from the
// SHA-pinned sources (教育部's three and 《康熙字典》) and a committed file, so its
// counts are deterministic; without 重編本 it falls to ~79k words.
// 简→简 and 简→日 read committed files, so their counts only move with those.
// 简→英 is CC-CEDICT and our own words: under its floor, ours are missing.
// The packs bound to CC-CEDICT (繁→英, 简→英) and JMdict (日) get looser
// floors that tolerate an upstream refresh while still catching an empty /
// half-built pack. A `phrases` floor catches a reading map or a tokenizer that
// no longer splits as the reader page does.
// The English packs come from one dump each build fetches anew (measured
// 2026-12: 618k words, 811k senses), so every table of theirs has a floor.
const ENGLISH_WIKTIONARY_MIN_ROWS = { words: 500000, senses: 650000, forms: 300000, phrases: 100000 };
const MIN_ROWS = {
    'zh-Hant-zh-Hant': { words: 187000, senses: 270000, forms: 14000, phrases: 270000 },
    'zh-Hant-en': { words: 48000, forms: 9500 },
    'zh-Hant-ja': { words: 48000, forms: 9500 },
    'zh-Hans-zh-Hans': { words: 70000, phrases: 112000 },
    'zh-Hans-en': { words: 130000, phrases: 148000 },
    'zh-Hans-ja': { words: 45000, phrases: 42000 },
    'ja-en': { words: 300000, phrases: 400000 },
    'ja-ja': { words: 300000, phrases: 400000 },
    'ja-zh-Hant': { words: 300000, phrases: 400000 },
    'ja-zh-Hans': { words: 300000, phrases: 400000 },
    'en-en': ENGLISH_WIKTIONARY_MIN_ROWS,
    'en-ja': ENGLISH_WIKTIONARY_MIN_ROWS,
    'en-zh-Hant': ENGLISH_WIKTIONARY_MIN_ROWS,
    'en-zh-Hans': ENGLISH_WIKTIONARY_MIN_ROWS,
};

// 成語典 reading blank-rate ceiling (fail-closed). A 本調 whose syllable count ≠
// Han-char count is emitted with an EMPTY reading (so a consumer's per-char
// reading view renders bare glyphs instead of misaligned ruby). Only ~0.02% of
// idioms legitimately blank; a spike means the 注音 column shape drifted — mirror
// the reading-map's MAX_DROP_RATE fail-closed check rather than WARN-and-ship.
const MAX_READING_BLANK_RATE = 0.02;

const log = (msg) => console.error(msg);
const packKey = (source, gloss) => `${source}-${gloss}`;

// Merge multiple GS-gloss strings into one deduped GS-string — for collapsing
// the several CC-CEDICT entries (or 教育部 多音 senses) that share one head into
// a single gloss cell.
const mergeGlosses = (glossStrings) => {
    const seen = new Set();
    for (const s of glossStrings) {
        for (const g of s.split(DICT_GS)) {
            if (g !== '') {
                seen.add(g);
            }
        }
    }
    return [...seen].join(DICT_GS);
};

// ── pack assembly ─────────────────────────────────────────────────────────────

// The 简→简 rows from Wiktionary: one per Simplified surface and reading, every
// definition it has of that surface in the gloss cell. The reading is CC-CEDICT's for
// the lines pairing this surface with one of the sense's Traditional forms (any
// line of the surface when none pairs); a surface CC-CEDICT lacks gets none.
const assembleHansGlossRecords = (hansGlosses, cedict) => {
    const bySurface = new Map();
    for (const { simp, trad, hans } of hansGlosses) {
        for (const surface of simp) {
            const entry = bySurface.get(surface) ?? { glosses: [], trad: new Set() };
            if (!entry.glosses.includes(hans)) {
                entry.glosses.push(hans);
            }
            for (const t of trad) {
                entry.trad.add(t);
            }
            bySurface.set(surface, entry);
        }
    }
    const cedictBySimp = new Map();
    for (const line of cedict) {
        const list = cedictBySimp.get(line.simp) ?? [];
        list.push(line);
        cedictBySimp.set(line.simp, list);
    }

    const records = [];
    for (const [surface, { glosses, trad }] of bySurface) {
        const lines = cedictBySimp.get(surface) ?? [];
        const paired = lines.filter((l) => trad.has(l.trad));
        const readings = [...new Set((paired.length > 0 ? paired : lines).map((l) => l.pinyin))];
        for (const pinyin of readings.length > 0 ? readings : ['']) {
            records.push({ surface, readingZhuyin: '', readingPinyin: pinyin, glosses: glosses.join(DICT_GS) });
        }
    }
    return records;
};

const indexByHeadword = (words) => {
    const byHeadword = new Map();
    for (const word of words) {
        const list = byHeadword.get(word.headword) ?? [];
        list.push(word);
        byHeadword.set(word.headword, list);
    }
    return byHeadword;
};

// The gloss languages whose rows translate every sense of `words`, named
// `what` in the log: Map(glossLang → { rows, allusions }).
const findCompleteLanguages = (words, what, posRows) => {
    const complete = new Map();
    const senses = words.reduce((n, word) => n + word.senses.length, 0);
    for (const glossLang of ['en', 'ja']) {
        const pair = `zh-Hant-${glossLang}`;
        // A row still to be written again counts as missing; the part of
        // speech of every row stands.
        const rows = toWrittenRows(glossLang === 'en' ? posRows : readMoeTranslationFile(pair));
        const allusions = readMoeAllusionFile(pair);
        const missing = findMissingSenses(words, rows, allusions).length;
        log(`    ${pair}: ${senses - missing} of ${senses} ${what} senses translated`);
        if (missing === 0) {
            complete.set(glossLang, { rows, allusions });
        }
    }
    return complete;
};

// The senses of the 繁 packs.
// Our own (own_senses.mjs) go with 簡編本's: the 簡編本 words and the 成語典 idioms by headword, and each
// translated pair's rows when they cover every sense of the group (a pair
// with gaps keeps its old source, or is not built). The two groups are
// counted apart, so the 簡編本 words do not wait for the idioms. A 簡編本
// word that is also an idiom is left out of the count: the idiom replaces it
// in every pack, so its 簡編本 senses have no rows.
const loadMoeSenses = async (idioms) => {
    const words = [
        ...readMoeWords(await readCsldRows(), buildRevisedPosIndex(readRevisedJson())),
        ...readOwnWords(),
    ];
    const idiomWords = toIdiomWords(idioms);
    const posRows = readMoeTranslationFile(MOE_POS_PAIR);
    return {
        words: mergeIdiomWords(words, idiomWords),
        byHeadword: indexByHeadword(words),
        idiomsByHeadword: indexByHeadword(idiomWords),
        posRows,
        complete: findCompleteLanguages(removeIdiomHeadwords(words, idiomWords), '簡編本', posRows),
        idiomComplete: findCompleteLanguages(idiomWords, '成語典', posRows),
    };
};

// The words of the 简 packs built on our own rows: Map(glossLang → words).
// Empty while a sense lacks its row, for example after a new 教育部 release:
// the packs then fall under MIN_ROWS and the build fails.
const loadHansWords = (words, posRows, cedict) => {
    const packs = new Map();
    const hansRows = readHansFile();
    const origins = readMoeAllusionFile(HANS_NAME);
    const missing = findMissingHansSenses(words, hansRows, origins).length;
    log(`    ${hansRows.size} rows, ${missing} senses missing`);
    if (missing > 0) {
        return packs;
    }
    const simplify = buildSimplifier(cedict);
    const groups = groupHansWords({ words, hansRows, posRows, simplify });
    packs.set('zh-Hans', toHansPackWords(groups, origins));
    for (const glossLang of ['en', 'ja']) {
        const pair = `zh-Hant-${glossLang}`;
        const rows = toWrittenRows(glossLang === 'en' ? posRows : readMoeTranslationFile(pair));
        const allusions = readMoeAllusionFile(pair);
        const untranslated = findUntranslatedHansSenses(words, hansRows, rows, allusions).length;
        log(`    zh-Hans-${glossLang}: ${untranslated} senses without a ${pair} row`);
        if (untranslated === 0) {
            packs.set(glossLang, toTranslatedHansPackWords({
                groups, glossLang, words, hansRows, rows, allusions, simplify,
            }));
        }
    }
    return packs;
};

// The words of the 日 packs: Map(glossLang → words). A row whose key no JMdict
// sense has any more is only counted: JMdict changes every day, and the sense
// it was written for is on the worklist of write_ja_senses.mjs again.
const loadJaWords = () => {
    const entries = loadJmdictEntries();
    const words = listRankedWords(entries, loadJaFrequency());
    const keys = new Set(entries.flatMap((entry) => entry.senses.map((sense) => sense.key)));
    log(`    ${entries.length} entries, ${words.length} words, ${keys.size} senses`);
    const readRows = (name) => {
        const rows = readJaFile(name);
        const matched = [...rows.keys()].filter((key) => keys.has(key)).length;
        log(`    ${name}: ${matched} of ${keys.size} senses have our row; ${rows.size - matched} rows match no sense`);
        return rows;
    };
    const examples = readRows('ja');
    const rowsByLang = new Map([
        ['en', new Map()], ['ja', examples], ['zh-Hant', readRows('ja-zh-Hant')], ['zh-Hans', readRows('ja-zh-Hans')],
    ]);
    return new Map([...rowsByLang].map(([glossLang, rows]) => [
        glossLang, toJaPackWords({ words, glossLang, rows, examples }),
    ]));
};

// Build every CJK pack's words from the parsed sources. Returns
// Map<packKey, { sourceLang, glossLang, words }> in the shape of
// pack_schema.mjs. Rows from the older sources ({ surface, readingZhuyin,
// readingPinyin, glosses }) go through cjk_pack_words.mjs; the 教育部 words
// through moe_pack_words.mjs.
const assemblePacks = ({
    moedict, moe, idioms, revisedWords, variants, extraChars, kangxi, cedict, jaWords, hansWords, hansGlosses,
}) => {
    const packs = new Map();
    const revised = separateNewSenses(revisedWords, moe.words);
    const addWords = (sourceLang, glossLang, words) => {
        const key = packKey(sourceLang, glossLang);
        const pack = packs.get(key) ?? { sourceLang, glossLang, words: [] };
        // One by one: a 日 pack has more words than a call may have arguments.
        for (const word of words) {
            pack.words.push(word);
        }
        packs.set(key, pack);
    };
    const add = (sourceLang, glossLang, record) => addWords(
        sourceLang, glossLang, toCjkPackWords(sourceLang, glossLang, [record]),
    );
    const addMoe = (glossLang, words, complete = moe.complete) => addWords('zh-Hant', glossLang, toMoePackWords({
        words,
        glossLang,
        posRows: moe.posRows,
        rows: complete.get(glossLang)?.rows ?? new Map(),
        allusions: complete.get(glossLang)?.allusions ?? new Map(),
        definitions: revised.definitions,
    }));

    // 繁 head → its CC-CEDICT English glosses (the 繁→英 join).
    const cedictByTrad = new Map();
    for (const e of cedict) {
        const list = cedictByTrad.get(e.trad) ?? [];
        list.push(e);
        cedictByTrad.set(e.trad, list);
    }

    // 繁-source packs — universe = 教育部 簡編本 ∪《成語典》(idioms win a surface
    // collision); reading from 教育部.
    const tradSurfaces = new Set([...moedict.bySurface.keys(), ...idioms.keys(), ...moe.byHeadword.keys()]);
    for (const surface of tradSurfaces) {
        const enGloss = mergeGlosses((cedictByTrad.get(surface) ?? []).map((e) => e.glosses));
        const idiom = idioms.get(surface);

        // 成語典 wins: one sense, its 本調 reading. 繁→英
        // keeps CC-CEDICT until every idiom is translated.
        if (idiom !== undefined) {
            const idiomWords = moe.idiomsByHeadword.get(surface);
            addMoe('zh-Hant', idiomWords, moe.idiomComplete);
            for (const glossLang of moe.idiomComplete.keys()) {
                addMoe(glossLang, idiomWords, moe.idiomComplete);
            }
            if (!moe.idiomComplete.has('en') && enGloss !== '') {
                add('zh-Hant', 'en', { surface, readingZhuyin: idiom.zhuyin, readingPinyin: idiom.pinyin, glosses: enGloss });
            }
            continue;
        }

        // 簡編本 words (one per 多音 reading), with the 教育部 senses. A surface
        // whose cells give no sense keeps its whole cell as one.
        const moeWords = moe.byHeadword.get(surface) ?? [];
        if (moeWords.length > 0) {
            addMoe('zh-Hant', moeWords);
        }
        for (const glossLang of moeWords.length > 0 ? moe.complete.keys() : []) {
            addMoe(glossLang, moeWords);
        }
        for (const { zhuyin, pinyin, gloss } of moedict.bySurface.get(surface) ?? []) {
            if (moeWords.length === 0) {
                add('zh-Hant', 'zh-Hant', { surface, readingZhuyin: zhuyin, readingPinyin: pinyin, glosses: gloss });
            }
            // 繁→英 until every 教育部 sense is translated: 教育部 reading +
            // CC-CEDICT English; skip when no English exists.
            if (!(moeWords.length > 0 && moe.complete.has('en')) && enGloss !== '') {
                add('zh-Hant', 'en', { surface, readingZhuyin: zhuyin, readingPinyin: pinyin, glosses: enGloss });
            }
        }
    }

    // What 重編本 adds, in every gloss language that has it, then the variant
    // and rare characters no word above covers.
    const revisedPosRows = readMoeTranslationFile('revised-en');
    for (const glossLang of ['zh-Hant', 'en', 'ja']) {
        const pack = packs.get(packKey('zh-Hant', glossLang));
        const words = listRevisedPackWords({
            words: revised.words,
            baseWords: moe.words,
            glossLang,
            rows: glossLang === 'zh-Hant' ? new Map() : readMoeTranslationFile(`revised-${glossLang}`),
            posRows: revisedPosRows,
        });
        log(`    zh-Hant-${glossLang}: ${words.length} words with new senses from 重編本`);
        pack.words = mergePackWords(pack.words, words);
        const rareCharWords = listRareCharWords({ extraChars, kangxi, packWords: pack.words, glossLang });
        addWords('zh-Hant', glossLang, rareCharWords);
        pack.forms = [
            ...listReferenceForms({ words: revisedWords, moeWords: moe.words, packWords: pack.words }),
            ...listVariantForms({ variants, extraChars, packWords: pack.words }),
        ];
        log(`    zh-Hant-${glossLang}: ${rareCharWords.length} rare characters, ${pack.forms.length} forms`);
    }

    // 简 — our own words, then the ones we have no row for: 简→英 from
    // CC-CEDICT (its 大陸拼音 as the reading), 简→简 from the Chinese Wiktionary.
    const hansHeadwords = new Map();
    for (const [glossLang, words] of hansWords) {
        addWords('zh-Hans', glossLang, words);
        hansHeadwords.set(glossLang, new Set(words.map((word) => word.headword)));
    }
    const addHansFiller = (glossLang, record) => {
        if (!hansHeadwords.get(glossLang)?.has(record.surface)) {
            add('zh-Hans', glossLang, record);
        }
    };
    for (const { simp, pinyin, glosses } of cedict) {
        addHansFiller('en', { surface: simp, readingZhuyin: '', readingPinyin: pinyin, glosses });
    }
    for (const record of assembleHansGlossRecords(hansGlosses, cedict)) {
        addHansFiller('zh-Hans', record);
    }

    // 日 — the same words and senses in every gloss language.
    for (const [glossLang, words] of jaWords) {
        addWords('ja', glossLang, words);
    }

    return packs;
};

// How a tap splits a headword of each source language: Map(sourceLang →
// splitWord), for listJoinedPhrases.
const loadWordSplittersAsync = async () => {
    const tokenizer = await buildJapaneseTokenizerAsync();
    const splitChinese = (sourceLang) => {
        const readingMapWords = loadReadingMapWords(READING_MAP_DIR, sourceLang);
        return (word) => splitChineseWord(readingMapWords, word);
    };
    return new Map([
        ['zh-Hant', splitChinese('zh-Hant')],
        ['zh-Hans', splitChinese('zh-Hans')],
        ['ja', (word) => splitJapaneseWord(tokenizer, word)],
    ]);
};

// The words of the Chinese word lists: Map(notation → words). They are left in
// the work folder too, for update_chinese_word_counts.mjs.
const listChineseWords = (packs) => {
    const headwordsByScript = new Map(Object.values(WORD_LISTS).map(({ script }) => [
        script,
        [...packs.values()].filter((pack) => pack.sourceLang === script)
            .flatMap((pack) => pack.words.map((word) => word.headword)),
    ]));
    const wordsByNotation = listWordsByNotation({ mapDir: READING_MAP_DIR, headwordsByScript });
    wordsByNotation.forEach((words, notation) => {
        const path = toChineseWordsPath(WORD_LISTS[notation].script);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, `${words.join('\n')}\n`);
        log(`    ${notation}: ${words.length} words`);
    });
    return wordsByNotation;
};

// ── write + manifest ──────────────────────────────────────────────────────────

const main = async () => {
    log('=== Building Dictionary v2 packs ===');

    // Load sources (cached downloads).
    log('--- 教育部 簡編本');
    const moedict = await loadMoedict();
    log(`    ${moedict.stats.surfaces} surfaces, ${moedict.stats.kept} entries`);

    log('--- 教育部《成語典》');
    const { idioms, stats: idiomStats } = await loadIdioms();
    const blankRate = idiomStats.candidates === 0 ? 0 : idiomStats.blanked / idiomStats.candidates;
    log(`    ${idioms.size} idioms (reading blanked: ${idiomStats.blanked}/${idiomStats.candidates} = ${(blankRate * 100).toFixed(1)}%)`);
    if (blankRate > MAX_READING_BLANK_RATE) {
        throw new Error(`成語典 reading blank-rate ${(blankRate * 100).toFixed(1)}% > ${MAX_READING_BLANK_RATE * 100}% — 注音 column shape likely drifted`);
    }

    log('--- 教育部 簡編本 and 成語典 senses (綜合字典)');
    const moe = await loadMoeSenses(idioms);

    log('--- 教育部《重編國語辭典修訂本》');
    const { rows: revisedRows } = await readRevisedRows();
    const revisedWords = readRevisedWords(revisedRows);
    const variants = parseVariantRows(revisedRows);
    log(`    ${revisedWords.length} words`);

    log('--- Variant and rare characters (committed file) and 《康熙字典》');
    const extraChars = parseExtraChars(readFileSync(EXTRA_CHARS_PATH, 'utf8'));
    const kangxi = loadKangxi();
    log(`    ${extraChars.length} characters, ${kangxi.size} entries`);

    log('--- CC-CEDICT');
    const cedict = loadCedict();
    log(`    ${cedict.length} entries`);

    log('--- NovelGlide 简 senses');
    const hansWords = loadHansWords(moe.words, moe.posRows, cedict);

    log('--- JMdict and NovelGlide 日 senses');
    const jaWords = loadJaWords();

    log('--- Chinese Wiktionary (简→简 words we have no row for, committed file)');
    const hansGlosses = readHansGlosses();
    log(`    ${hansGlosses.length} senses`);

    log('--- Reading maps of the reader page');
    generateReadingMaps(READING_MAP_DIR);

    log('--- Word splitting of the reader page');
    const wordSplitters = await loadWordSplittersAsync();

    // Assemble + write each pack; collect manifest rows.
    const packs = assemblePacks({
        moedict, moe, idioms, revisedWords, variants, extraChars, kangxi, cedict, jaWords, hansWords, hansGlosses,
    });
    const wordsByNotation = listChineseWords(packs);
    rmSync(OUT_DIR, { recursive: true, force: true });
    mkdirSync(OUT_DIR, { recursive: true });

    const manifest = [];
    // Every pack is written the same way, whatever its languages.
    const writePack = (pack) => {
        manifest.push(...buildPackShards({ ...pack, outDir: OUT_DIR, minRows: MIN_ROWS[pack.pair] }).manifest);
    };
    for (const [key, { sourceLang, glossLang, words, forms }] of [...packs].sort((a, b) => a[0].localeCompare(b[0]))) {
        writePack({
            pair: key,
            sourceLang,
            glossLang,
            words,
            forms,
            phrases: listJoinedPhrases(words.map((word) => word.headword), wordSplitters.get(sourceLang)),
            sources: findPackSources(key, sourceLang === 'zh-Hant' && moe.complete.has(glossLang)
                ? [...new Set([...moe.complete.get(glossLang).rows.values()].map((row) => row.source))]
                : []),
            packOptions: {
                // The spellings of a Japanese word are words of their own.
                sharesSenses: sourceLang === 'ja',
                // 日→英 is mostly English, which UTF-16 would make larger.
                isCjkText: sourceLang === 'ja' && glossLang !== 'en',
            },
        });
    }

    // Versioned catalog envelope ({version, generation, items}) — the
    // shape a consumer parses. `generation` is the monotonic publish
    // counter the signing/publish step bumps + signs; emitted as 1
    // for the first publish.
    // The 教育部 words a 繁 equivalent of the English packs must be one of:
    // 簡編本, 成語典 and the 重編本 (g0v snapshot) headwords.
    const moeWords = new Set([...moedict.bySurface.keys(), ...idioms.keys()]);
    for (const entry of readRevisedJson()) {
        if (typeof entry?.title === 'string' && entry.title !== '') {
            moeWords.add(entry.title);
        }
    }
    log(`    ${moeWords.size} 教育部 words for the English → 繁 check`);
    const checkContext = { charSets: buildScriptCharSets(cedict), taiwanTerms: readTaiwanTerms(), moeWords };
    for await (const pack of readEnglishPacksAsync({ workDir: WORK_DIR, checkContext })) {
        writePack(pack);
    }

    const catalog = { version: 1, generation: 1, items: manifest };
    writeFileSync(resolve(OUT_DIR, 'manifest.json'), `${JSON.stringify(catalog, null, 2)}\n`);
    for (const { notation, sizeBytes } of writeReadingFiles({ mapDir: READING_MAP_DIR, outDir: OUT_DIR, wordsByNotation })) {
        log(`    reading file ${notation}: ${sizeBytes} bytes`);
    }
    log(`=== Done: ${manifest.length} shards → ${OUT_DIR}`);
};

main().catch((e) => { console.error(e); process.exit(1); });
