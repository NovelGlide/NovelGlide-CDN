// =============================================================================
// tool/dictionary/lib/pack_sources.mjs
//
// Which sources each pack and each reading file is built from, for their
// manifests. The app lists them on its dictionary settings page, so the
// attribution travels with the data rather than living in the app. Every source the pack's text comes from is
// listed, readings included; a source only consulted (the 教育部 overlap check
// of the 简→简 pack) is not.
//
// `name` and `license` are shown as written, whatever language the reader uses,
// so a name is one that reads the same in every language. A source that can't
// have such a name also has an `id`: the app shows its own translated name for
// an id it knows, and falls back to `name`. `url` is the licence's own page,
// which the app opens when the reader taps the source.
// =============================================================================

const CC_BY_SA_4 = { license: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/' };

const MOE = {
    id: 'moe',
    name: '教育部《國語辭典簡編本》、《成語典》',
    license: '© 教育部 · CC BY-ND 3.0 TW',
    url: 'https://creativecommons.org/licenses/by-nd/3.0/tw/',
};
// Its url is the ministry's terms of use (使用說明), which add to the licence.
const MOE_REVISED = {
    id: 'moe-revised',
    name: '教育部《重編國語辭典修訂本》',
    license: MOE.license,
    url: 'https://language.moe.gov.tw/001/Upload/Files/site_content/M0001/respub/reviseddict_10312.pdf',
};
// The variant and rare characters of the 繁 packs (extra_char_words.mjs): their
// readings, their standard characters, and what they mean.
const CNS11643 = { id: 'cns11643', name: '全字庫 CNS11643', license: 'OGDL-Taiwan-1.0', url: 'https://data.gov.tw/license' };
const UNIHAN = { name: 'Unihan', license: '© Unicode, Inc. · Unicode License V3', url: 'https://www.unicode.org/license.txt' };
const OPENCC = { name: 'OpenCC', license: 'Apache-2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0' };
const KANGXI = {
    id: 'kangxi',
    name: '《康熙字典》',
    license: 'Public Domain',
    url: 'https://creativecommons.org/publicdomain/mark/1.0/',
};
const CC_CEDICT = { name: 'CC-CEDICT', ...CC_BY_SA_4 };
// The Chinese edition for 简→简, the English one for the English packs.
const WIKTIONARY = { name: 'Wiktionary', ...CC_BY_SA_4 };
const CMUDICT = {
    name: 'CMUdict',
    license: '© Carnegie Mellon University · BSD-2-Clause',
    url: 'https://github.com/cmusphinx/cmudict/blob/master/LICENSE',
};
const JMDICT = { name: 'JMdict', license: '© EDRDG · CC BY-SA 4.0', url: CC_BY_SA_4.url };

const JIEBA = { name: 'jieba', license: 'MIT', url: 'https://github.com/fxsjy/jieba/blob/master/LICENSE' };
const UD_CHINESE_GSD = { name: 'Universal Dependencies Chinese GSD', ...CC_BY_SA_4 };
const NAIST_JDIC = {
    name: 'NAIST Japanese Dictionary (IPADIC / naist-jdic)',
    license: 'BSD',
    url: 'https://github.com/sglkc/kuromoji.js/blob/master/NOTICE.md',
};
const KUROMOJI = {
    name: '@sglkc/kuromoji',
    license: 'Apache-2.0',
    url: 'https://github.com/sglkc/kuromoji.js/blob/master/LICENSE-2.0.txt',
};

// The equivalents of the English → 日 / 繁 / 简 packs, by the source id their
// rows name (english_translations.mjs). Our own and a model's drafts are
// released as part of the pack, under its licence.
const NOVELGLIDE = { name: 'NovelGlide', ...CC_BY_SA_4 };
const EQUIVALENT_SOURCES = new Map([
    ['wiktionary', WIKTIONARY],
    ['jmdict', JMDICT],
    ['cc-cedict', CC_CEDICT],
    ['ejdict', { name: 'EJDict-hand', license: 'CC0 1.0', url: 'https://creativecommons.org/publicdomain/zero/1.0/' }],
    ['novelglide', NOVELGLIDE],
]);

const SOURCES = new Map([
    // 重編本 gives 繁→繁 its words and senses, and every 繁 pack parts of speech.
    ['zh-Hant-zh-Hant', [MOE, MOE_REVISED, KANGXI, CNS11643, UNIHAN, OPENCC]],
    ['zh-Hant-en', [MOE, MOE_REVISED, CC_CEDICT, CNS11643, UNIHAN, OPENCC, KANGXI]],
    ['zh-Hant-ja', [MOE, MOE_REVISED, UNIHAN, OPENCC, KANGXI]],
    // Our own text (hans_senses.mjs), then what fills the words it lacks, and
    // the readings. 教育部 gives only the split into senses, no text.
    ['zh-Hans-en', [NOVELGLIDE, CC_CEDICT]],
    ['zh-Hans-zh-Hans', [NOVELGLIDE, WIKTIONARY, CC_CEDICT]],
    ['zh-Hans-ja', [NOVELGLIDE, CC_CEDICT]],
    // JMdict gives every 日 pack its words, readings and senses, and its
    // English glosses where a sense has no text of ours yet. The examples are
    // ours in 日→英 too.
    ['ja-en', [JMDICT, NOVELGLIDE]],
    ['ja-ja', [JMDICT, NOVELGLIDE]],
    ['ja-zh-Hant', [JMDICT, NOVELGLIDE]],
    ['ja-zh-Hans', [JMDICT, NOVELGLIDE]],
    ['en-en', [WIKTIONARY, CMUDICT]],
]);

// By the `notation` of a reading file (reading_files.mjs), word lists included.
const READING_SOURCES = new Map([
    ['taiwan-zhuyin', [MOE, MOE_REVISED, CNS11643, UNIHAN, OPENCC]],
    ['hanyu-pinyin', [CC_CEDICT, CNS11643, UNIHAN, OPENCC]],
    ['traditional-chinese-words', [JIEBA, UD_CHINESE_GSD]],
    ['simplified-chinese-words', [JIEBA, UD_CHINESE_GSD]],
    ['japanese-furigana', [NAIST_JDIC, KUROMOJI]],
]);

// The sources of the pack `key` (`<sourceLang>-<glossLang>`). An English →
// 日 / 繁 / 简 pack lists the English Wiktionary and CMUdict (words and
// IPA, as English → English) and then the source of each
// id in `equivalentSources`, the ids its equivalents came from; a model's
// draft (`model:…`) is listed as ours. Another pack lists its own sources,
// with those of `equivalentSources` after the first. Throws for a pack or an id with none
// listed, so a new pack or source cannot ship without its attribution.
export const findPackSources = (key, equivalentSources = []) => {
    if (key.startsWith('en-') && key !== 'en-en') {
        const listed = [WIKTIONARY, CMUDICT];
        for (const id of equivalentSources) {
            const source = EQUIVALENT_SOURCES.get(id.startsWith('model:') ? 'novelglide' : id);
            if (source === undefined) {
                throw new Error(`pack ${key}: no source listed for equivalents from "${id}"`);
            }
            if (!listed.includes(source)) {
                listed.push(source);
            }
        }
        return listed.map((source) => ({ ...source }));
    }
    const sources = SOURCES.get(key);
    if (sources === undefined) {
        throw new Error(`pack ${key}: no sources listed in pack_sources.mjs`);
    }
    // A 繁 pack whose senses are translated (moe_translations.mjs) adds the
    // translations' source after 教育部.
    const listed = [...sources];
    for (const id of equivalentSources) {
        const source = EQUIVALENT_SOURCES.get(id.startsWith('model:') ? 'novelglide' : id);
        if (source === undefined) {
            throw new Error(`pack ${key}: no source listed for equivalents from "${id}"`);
        }
        if (!listed.includes(source)) {
            listed.splice(listed.findLastIndex((entry) => entry === MOE || entry === MOE_REVISED) + 1, 0, source);
        }
    }
    return listed.map((source) => ({ ...source }));
};

// The sources of the reading file `notation`. Throws for one with none listed,
// so a new file cannot ship without its attribution.
export const findReadingSources = (notation) => {
    const sources = READING_SOURCES.get(notation);
    if (sources === undefined) {
        throw new Error(`${notation}: no sources listed in pack_sources.mjs`);
    }
    return sources.map((source) => ({ ...source }));
};
