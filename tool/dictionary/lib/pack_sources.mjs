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
    name: '教育部《國語辭典簡編本》、《成語典》',
    license: '© 教育部 · CC BY-ND 3.0 TW',
    url: 'https://creativecommons.org/licenses/by-nd/3.0/tw/',
};
const CC_CEDICT = { name: 'CC-CEDICT', ...CC_BY_SA_4 };
const ZH_WIKTIONARY = { name: 'Wiktionary（中文版）', ...CC_BY_SA_4 };
const EN_WIKTIONARY = { name: 'Wiktionary（英文版）', ...CC_BY_SA_4 };
const JMDICT = { name: 'JMdict', license: '© EDRDG · CC BY-SA 4.0', url: CC_BY_SA_4.url };

const SOURCES = new Map([
    ['zh-Hant-zh-Hant', [MOE]],
    ['zh-Hant-en', [MOE, CC_CEDICT]],
    ['zh-Hans-en', [CC_CEDICT]],
    ['zh-Hans-zh-Hans', [ZH_WIKTIONARY, CC_CEDICT]],
    ['ja-en', [JMDICT]],
    ['en-en', [EN_WIKTIONARY]],
]);

// The sources of the pack `key` (`<sourceLang>-<glossLang>`). Throws for a
// pack with none listed, so a new pack cannot ship without its attribution.
export const findPackSources = (key) => {
    const sources = SOURCES.get(key);
    if (sources === undefined) {
        throw new Error(`pack ${key}: no sources listed in pack_sources.mjs`);
    }
    return sources.map((source) => ({ ...source }));
};
