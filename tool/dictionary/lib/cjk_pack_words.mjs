// =============================================================================
// tool/dictionary/lib/cjk_pack_words.mjs
//
// Turns the Chinese and Japanese pack rows that build_packs.mjs assembles
// ({ surface, readingZhuyin, readingPinyin, glosses }) into the words of the
// shared pack schema (pack_schema.mjs), so every language pair has one
// format (spec 字典.md 「字典包格式」).
//
//   • One row is one word. A character with several readings (單字多音)
//     comes as several rows, so it stays several words.
//   • Readings: 注音 first, then 拼音 for Chinese, its tone numbers turned
//     into tone marks (pinyin_tone_marks.mjs), or each kana reading
//     (DICT_GS-joined in the row) for Japanese.
//   • Each gloss is a sense. When the gloss language is the book's own
//     (中→中) the gloss is the sense's definition; otherwise (中→英, 日→英)
//     it is split on ";" into the sense's equivalents.
// =============================================================================
import { toToneMarkedPinyin } from './pinyin_tone_marks.mjs';
import { DICT_GS } from './schema.mjs';

const splitCell = (cell) => String(cell ?? '').split(DICT_GS).map((v) => v.trim()).filter((v) => v !== '');

const toReadings = (sourceLang, { readingZhuyin, readingPinyin }) => {
    const readings = [];
    if (String(readingZhuyin ?? '').trim() !== '') {
        readings.push({ kind: 'zhuyin', text: readingZhuyin.trim() });
    }
    const isJapanese = sourceLang === 'ja';
    for (const text of splitCell(readingPinyin)) {
        readings.push(isJapanese
            ? { kind: 'kana', text }
            : { kind: 'pinyin', text: toToneMarkedPinyin(text) });
    }
    return readings;
};

const toSense = (gloss, isOwnLanguage) => (isOwnLanguage
    ? { definition: gloss }
    : { translation: gloss.split(';').map((w) => w.trim()).filter((w) => w !== '') });

export const toCjkPackWords = (sourceLang, glossLang, records) => {
    const isOwnLanguage = sourceLang === glossLang;
    return records.map((record) => ({
        headword: record.surface,
        readings: toReadings(sourceLang, record),
        senses: splitCell(record.glosses)
            .map((gloss) => toSense(gloss, isOwnLanguage))
            .filter((sense) => sense.definition !== undefined || sense.translation.length > 0),
    }));
};
