// =============================================================================
// tool/dictionary/lib/pack_sources.mjs
//
// Which sources each pack is built from, for the manifest. The app lists them
// under the dictionary it shows, so a pack's attribution travels with the pack
// rather than living in the app. Every source the pack's text comes from is
// listed, readings included; a source only consulted (the 教育部 overlap check
// of the 简→简 pack) is not.
//
// `name` and `license` are shown as written. `url` is the licence's own page,
// which the app opens when the reader taps the source.
// =============================================================================

const CC_BY_SA_4 = { license: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/' };

const MOE = {
    name: '教育部《國語辭典簡編本》、《成語典》、《重編國語辭典修訂本》',
    license: '© 教育部 · CC BY-ND 3.0 TW',
    url: 'https://creativecommons.org/licenses/by-nd/3.0/tw/',
};
const CC_CEDICT = { name: 'CC-CEDICT', ...CC_BY_SA_4 };
const ZH_WIKTIONARY = { name: 'Wiktionary（中文版）', ...CC_BY_SA_4 };
const EN_WIKTIONARY = { name: 'Wiktionary（英文版）', ...CC_BY_SA_4 };
const CMUDICT = {
    name: 'CMUdict',
    license: '© Carnegie Mellon University · BSD-2-Clause',
    url: 'https://github.com/cmusphinx/cmudict/blob/master/LICENSE',
};
const JMDICT = { name: 'JMdict', license: '© EDRDG · CC BY-SA 4.0', url: CC_BY_SA_4.url };

// The equivalents of the English → 日 / 繁 / 简 packs, by the source id their
// rows name (english_translations.mjs). Our own and a model's drafts are
// released as part of the pack, under its licence.
const NOVELGLIDE = { name: 'NovelGlide', ...CC_BY_SA_4 };
const EQUIVALENT_SOURCES = new Map([
    ['wiktionary', EN_WIKTIONARY],
    ['jmdict', JMDICT],
    ['cc-cedict', CC_CEDICT],
    ['ejdict', { name: 'EJDict-hand', license: 'CC0 1.0', url: 'https://creativecommons.org/publicdomain/zero/1.0/' }],
    ['novelglide', NOVELGLIDE],
]);

const SOURCES = new Map([
    ['zh-Hant-zh-Hant', [MOE]],
    ['zh-Hant-en', [MOE, CC_CEDICT]],
    ['zh-Hant-ja', [MOE]],
    ['zh-Hans-en', [CC_CEDICT]],
    ['zh-Hans-zh-Hans', [ZH_WIKTIONARY, CC_CEDICT]],
    ['ja-en', [JMDICT]],
    ['en-en', [EN_WIKTIONARY, CMUDICT]],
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
        const listed = [EN_WIKTIONARY, CMUDICT];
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
            listed.splice(1, 0, source);
        }
    }
    return listed.map((source) => ({ ...source }));
};
