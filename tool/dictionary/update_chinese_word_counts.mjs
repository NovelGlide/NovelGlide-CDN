#!/usr/bin/env node
// =============================================================================
// tool/dictionary/update_chinese_word_counts.mjs
//
// Writes data/chinese_word_counts.zh-Hant.tsv and .zh-Hans.tsv: how often each
// word of our word lists is used, as which part of speech (how they are counted:
// lib/chinese_word_counts.mjs). Run ON DEMAND, by hand, after the dictionaries
// gained many words; a word with no line there is taken for a rare one. The
// word lists the reader page downloads are built from the committed files.
//
// USAGE: node tool/dictionary/update_chinese_word_counts.mjs
// Run build_packs.mjs first: it leaves the words of each script in
// .build/dictionary/chinese_words/.
//
// SOURCES, each pinned and checked by SHA-256; only counts are taken from them:
//   • jieba's word list (https://github.com/fxsjy/jieba): MIT.
//   • UD_Chinese-GSD and UD_Chinese-GSDSimp, the training sentences
//     (https://universaldependencies.org): CC BY-SA 4.0.
//   • Five novels from Project Gutenberg, public domain, converted into
//     Simplified with CC-CEDICT for the zh-Hans counts.
// =============================================================================
import { readFileSync, writeFileSync } from 'node:fs';

import { countWords, formatWordCounts, parseJiebaWords, parseTreebank } from './lib/chinese_word_counts.mjs';
import { toWordCountsPath, WORD_LISTS } from './lib/chinese_word_list.mjs';
import { buildSimplifier } from './lib/hans_pack_words.mjs';
import { loadCedict, loadChineseNovels, loadChineseTreebank, loadJiebaWordList, toChineseWordsPath } from './lib/sources.mjs';

const HEADER = [
    'How often each Chinese word is used, as which part of speech.',
    'Written by update_chinese_word_counts.mjs; do not edit by hand.',
    'Counted from jieba (MIT, Copyright (c) 2013 Sun Junyi), Universal',
    'Dependencies Chinese GSD (CC BY-SA 4.0) and public-domain novels.',
    'This file is licensed CC BY-SA 4.0.',
];

const main = () => {
    const jiebaWords = parseJiebaWords(loadJiebaWordList());
    const novels = loadChineseNovels();
    const simplify = buildSimplifier(loadCedict());
    for (const { script } of Object.values(WORD_LISTS)) {
        const counts = countWords({
            words: readFileSync(toChineseWordsPath(script), 'utf8').split('\n').filter((word) => word !== ''),
            jiebaWords,
            treebank: parseTreebank(loadChineseTreebank(script)),
            novels: script === 'zh-Hans' ? novels.map(simplify) : novels,
        });
        const text = formatWordCounts(counts, HEADER);
        writeFileSync(toWordCountsPath(script), text);
        console.error(`${script}: ${counts.wordCounts.size} words, ${text.split('\n').length} lines`);
    }
};

main();
