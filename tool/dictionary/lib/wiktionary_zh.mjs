// =============================================================================
// tool/dictionary/lib/wiktionary_zh.mjs
//
// Reads the Chinese Wiktionary (zh.wiktionary.org) dump that kaikki.org
// extracts with wiktextract, and turns it into the Simplified Chinese senses
// the 简→简 pack is built from. CC BY-SA 4.0 (Wiktionary contributors).
//
// What it keeps: Mandarin senses of Chinese (`lang_code` zh) entries whose
// headword is Han. What it drops, and counts:
//   • non-Han headwords (pinyin, English), entries of other languages,
//     romanization pages;
//   • pages that only point at the other script's page, placeholders
//     ("needs a definition") and leftover wikitext;
//   • senses tagged with a non-Mandarin variety (Cantonese, Min, Wu …), and
//     every sense of an entry whose readings include none in Mandarin;
//   • the same headword with the same definition twice.
//
// Headwords keep both scripts. A Simplified page gets its Traditional form only
// from the page's own `forms` or CC-CEDICT's per-line pairing, never from an
// s2t conversion (s2t is one-to-many). Definitions are converted with opencc
// t2s, the safe direction, because the wiki mixes both scripts.
//
// The parse is pure (lines in, senses out); download and opencc stay with the
// caller.
// =============================================================================

const HAN = /\p{Script=Han}/u;

const TOPOLECT_TAGS = new Set([
    'Cantonese', 'Min-Nan', 'Hakka', 'Hokkien', 'Taiwanese', 'Teochew', 'Min-Dong',
    'Puxian-Min', 'Wu', 'Xiang', 'Min-Bei', 'Jin', 'Gan', 'Huizhou', 'Taishanese', 'Pinghua',
    'Southern-Pinghua', 'Northern-Pinghua', 'Shanghai', 'Min', 'Hainanese', 'Leizhou', 'Waxiang',
    'Shanghainese', 'Min-Zhong',
]);
const TOPOLECT_RAW = /粵|粤|閩|客家|吳語|贛|湘語|晉語|平話|瓦鄉|鄉話|福建話|潮州話|廈門話|漳州話|泉州話|泉漳|漳泉|海南話|雷州話|臺灣話|台灣話|溫州話|蘇州話|寧波話|杭州話|上海話|莆田話|仙遊話|金門話|晉江話|龍巖話|萍鄉話|梅縣|台山話|潮汕/;
const MANDARIN_RAW = /官話|普通話|國語|華語|北京話|標準漢語/;

// Tags that mark a sense as no longer current. A headword left with only such
// senses after the MOE filter is dropped whole (see moe_overlap.mjs).
const OLD_TAGS = new Set(['archaic', 'obsolete', 'dated', 'historical']);

const isTopolectSense = (sense) => {
    const tags = sense.tags ?? [];
    const raw = sense.raw_tags ?? [];
    const topolect = tags.some((t) => TOPOLECT_TAGS.has(t)) || raw.some((t) => TOPOLECT_RAW.test(t));
    const mandarin = tags.some((t) => /Mandarin/.test(t)) || raw.some((t) => MANDARIN_RAW.test(t));
    return topolect && !mandarin;
};

const decodeEntities = (text) => text
    .replace(/&amp;/g, '&')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ');

// One line of plain text: no wiki link brackets, and no control character the
// pack format uses as a separator.
const tidy = (text) => decodeEntities(text)
    .replace(/\[\[|\]\]/g, '')
    .replace(/[\r\n\t\x1d\x1f]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim();

// Why a sense's raw text is not a definition; null when it is one.
export const findJunkKind = (raw) => {
    if (/關於「.*」的發音和釋義|关于「.*」的发音和释义|請見「/.test(raw) && /__NOTITLECONVERT__|關於/.test(raw)) {
        return 'pointerPage';
    }
    if (/\{\{rfdef|本詞語需要|本詞需要|本字需要|本词语需要|需要釋義|需要释义/.test(raw)) {
        return 'placeholder';
    }
    if (/__[A-Z]{4,}__|====/.test(raw)) {
        return 'wikitextDump';
    }
    if (/^部首[：:].*(笔画|筆畫)/.test(raw)) {
        return 'charTableDump';
    }
    if (/\{\{|\}\}/.test(raw)) {
        return 'templateLeftover';
    }
    return null;
};

// A sense's glosses are a path from the general to the specific ("動物：貓科");
// join them into one definition.
export const joinGlossParts = (parts) => (parts.length === 1
    ? parts[0]
    : `${parts.slice(0, -1).map((p) => p.replace(/[：:。，；]+$/, '')).join('：')}：${parts.at(-1)}`);

// The forms a page lists for one script, without alternative spellings.
const pickForms = (forms, tag) => forms
    .filter((f) => (f.tags ?? []).includes(tag)
        && !(f.tags ?? []).includes('alternative')
        && !f.raw_tags
        && HAN.test(f.form ?? ''))
    .map((f) => f.form);

export const createParseStats = () => ({
    records: 0,
    nonHanHead: 0,
    nonZhLang: 0,
    romanization: 0,
    pointerPage: 0,
    placeholder: 0,
    wikitextDump: 0,
    charTableDump: 0,
    templateLeftover: 0,
    topolectSense: 0,
    noMandarinReading: 0,
    kept: 0,
});

// One wiktextract record → its usable senses
// [{ word, gloss, old, simpForms, tradForms }], counting what it drops in
// `stats`. `gloss` is still in whatever script the wiki wrote it in.
export const parseRecord = (record, stats) => {
    stats.records += 1;
    const word = record.word ?? '';
    const glossed = (record.senses ?? []).filter((s) => s.glosses?.length);
    if (glossed.length === 0) {
        return [];
    }
    if (!HAN.test(word)) {
        stats.nonHanHead += glossed.length;
        return [];
    }
    if (record.lang_code !== 'zh') {
        stats.nonZhLang += glossed.length;
        return [];
    }
    if (record.pos === 'romanization') {
        stats.romanization += glossed.length;
        return [];
    }

    const sounds = record.sounds ?? [];
    const hasReading = sounds.some((s) => s.zh_pron);
    const hasMandarin = sounds.some((s) => (s.tags ?? []).includes('Mandarin'));
    const forms = record.forms ?? [];
    const simpForms = pickForms(forms, 'Simplified-Chinese');
    const tradForms = pickForms(forms, 'Traditional-Chinese');

    const senses = [];
    for (const sense of glossed) {
        const parts = sense.glosses.map(tidy).filter((p) => p !== '');
        if (parts.length === 0) {
            continue;
        }
        const junk = findJunkKind(sense.glosses.join(' '));
        if (junk !== null) {
            stats[junk] += 1;
            continue;
        }
        if (isTopolectSense(sense)) {
            stats.topolectSense += 1;
            continue;
        }
        if (hasReading && !hasMandarin) {
            stats.noMandarinReading += 1;
            continue;
        }
        stats.kept += 1;
        senses.push({
            word,
            gloss: joinGlossParts(parts),
            old: (sense.tags ?? []).some((t) => OLD_TAGS.has(t)),
            simpForms,
            tradForms,
        });
    }
    return senses;
};

// Gives each sense its headword in both scripts: `trad` and `simp` (arrays).
// `wordT2s` maps each page title to its t2s form; `cedict` is CC-CEDICT parsed
// ({ trad, simp } per line).
export const assignScripts = (senses, wordT2s, cedict) => {
    const cedictTrad = new Set(cedict.map((e) => e.trad));
    const simpToTrad = new Map();
    for (const { trad, simp } of cedict) {
        const set = simpToTrad.get(simp) ?? new Set();
        set.add(trad);
        simpToTrad.set(simp, set);
    }

    for (const sense of senses) {
        const converted = wordT2s.get(sense.word);
        let trad = [sense.word];
        let simp = sense.simpForms.length > 0 ? sense.simpForms : [converted];
        if (converted === sense.word) {
            // The title is already Simplified (or the same in both scripts).
            if (sense.tradForms.length > 0) {
                trad = sense.tradForms;
                simp = [sense.word];
            } else if (sense.simpForms.length === 0 && !cedictTrad.has(sense.word) && simpToTrad.has(sense.word)) {
                trad = [...simpToTrad.get(sense.word)];
                simp = [sense.word];
            }
        }
        sense.trad = [...new Set(trad)];
        sense.simp = [...new Set(simp)];
        delete sense.simpForms;
        delete sense.tradForms;
    }
    return senses;
};

// The same headword with the same definition (punctuation and script aside) is
// one sense; the first one wins. `hans` is each sense's t2s definition.
export const dedupeSenses = (senses) => {
    const seen = new Set();
    const unique = [];
    for (const sense of senses) {
        const key = `${sense.trad[0]}\x1f${sense.hans.replace(/[^\p{L}\p{N}]/gu, '')}`;
        if (!seen.has(key)) {
            seen.add(key);
            unique.push(sense);
        }
    }
    return unique;
};

// Wiktionary writes a Traditional/Simplified pair as 「化學／化学」; after t2s
// both halves are the same, so keep one.
export const collapseScriptPairs = (hans) => hans.replace(/([\p{Script=Han}]+)／\1(?![\p{Script=Han}])/gu, '$1');
