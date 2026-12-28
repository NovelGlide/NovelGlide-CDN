// =============================================================================
// tool/dictionary/lib/zhuyin_pinyin.mjs
//
// One syllable between 漢語拼音 and 注音, as the dictionary files write them: 注音
// with a leading ˙ for the neutral tone and no mark for the first, pinyin with
// a tone number (5 for the neutral tone) and ü.
// =============================================================================
const INITIALS = [
    ['zh', 'ㄓ'], ['ch', 'ㄔ'], ['sh', 'ㄕ'], ['b', 'ㄅ'], ['p', 'ㄆ'], ['m', 'ㄇ'], ['f', 'ㄈ'], ['d', 'ㄉ'], ['t', 'ㄊ'],
    ['n', 'ㄋ'], ['l', 'ㄌ'], ['g', 'ㄍ'], ['k', 'ㄎ'], ['h', 'ㄏ'], ['j', 'ㄐ'], ['q', 'ㄑ'], ['x', 'ㄒ'], ['r', 'ㄖ'],
    ['z', 'ㄗ'], ['c', 'ㄘ'], ['s', 'ㄙ'],
];
const FINALS = new Map(Object.entries({
    a: 'ㄚ', o: 'ㄛ', e: 'ㄜ', ê: 'ㄝ', ai: 'ㄞ', ei: 'ㄟ', ao: 'ㄠ', ou: 'ㄡ', an: 'ㄢ', en: 'ㄣ', ang: 'ㄤ', eng: 'ㄥ', er: 'ㄦ',
    i: 'ㄧ', ia: 'ㄧㄚ', io: 'ㄧㄛ', ie: 'ㄧㄝ', iai: 'ㄧㄞ', iao: 'ㄧㄠ', iu: 'ㄧㄡ', ian: 'ㄧㄢ', in: 'ㄧㄣ', iang: 'ㄧㄤ', ing: 'ㄧㄥ',
    u: 'ㄨ', ua: 'ㄨㄚ', uo: 'ㄨㄛ', uai: 'ㄨㄞ', ui: 'ㄨㄟ', uan: 'ㄨㄢ', un: 'ㄨㄣ', uang: 'ㄨㄤ', ong: 'ㄨㄥ',
    ü: 'ㄩ', üe: 'ㄩㄝ', üan: 'ㄩㄢ', ün: 'ㄩㄣ', iong: 'ㄩㄥ',
}));
// How a final is written with no initial before it.
const WITHOUT_INITIAL = new Map(Object.entries({
    i: 'yi', in: 'yin', ing: 'ying', iu: 'you', u: 'wu', ui: 'wei', un: 'wen', ong: 'weng',
    ü: 'yu', üe: 'yue', üan: 'yuan', ün: 'yun', iong: 'yong',
}));
const PALATALS = new Set(['j', 'q', 'x']);
const WHOLE_SYLLABLES = new Set(['zh', 'ch', 'sh', 'r', 'z', 'c', 's']);
const TONE_MARKS = ['', 'ˊ', 'ˇ', 'ˋ'];
const TONE_ACCENTS = ['\u0304', '\u0301', '\u030C', '\u0300'];

const toStandalone = (final) => WITHOUT_INITIAL.get(final)
    ?? final.replace(/^i/u, 'y').replace(/^u/u, 'w');

const joinPinyin = (initial, final) => (initial === ''
    ? toStandalone(final)
    : `${initial}${PALATALS.has(initial) ? final.replace('ü', 'u') : final}`);

// Every toneless syllable in both spellings.
const PINYIN_BY_ZHUYIN = new Map([['', ''], ...INITIALS].flatMap(([initial, initialMark]) => [
    ...(WHOLE_SYLLABLES.has(initial) ? [[initialMark, `${initial}i`]] : []),
    ...[...FINALS]
        .filter(([final]) => !(WHOLE_SYLLABLES.has(initial) && final.startsWith('i')))
        .filter(([final]) => !(PALATALS.has(initial) && !/^[iü]/u.test(final)))
        .map(([final, finalMark]) => [`${initialMark}${finalMark}`, joinPinyin(initial, final)]),
]));
const ZHUYIN_BY_PINYIN = new Map([...PINYIN_BY_ZHUYIN].map(([zhuyin, pinyin]) => [pinyin, zhuyin]));

// `ㄓㄨㄛˊ` → `zhuo2`; null when it is no syllable.
export const toNumberedPinyin = (zhuyin) => {
    const isNeutral = zhuyin.startsWith('˙');
    const mark = /[ˊˇˋ]$/u.exec(zhuyin)?.[0] ?? '';
    const pinyin = PINYIN_BY_ZHUYIN.get(zhuyin.replace(/^˙|[ˊˇˋ]$/gu, ''));
    return pinyin === undefined ? null : `${pinyin}${isNeutral ? 5 : TONE_MARKS.indexOf(mark) + 1}`;
};

// `zhuó` → `zhuo2`, a tone mark as a number.
export const toNumberedSyllable = (syllable) => {
    const decomposed = syllable.normalize('NFD');
    const accent = [...decomposed].find((char) => TONE_ACCENTS.includes(char));
    const letters = decomposed.replace(accent ?? '', '').normalize('NFC');
    return `${letters}${accent === undefined ? 5 : TONE_ACCENTS.indexOf(accent) + 1}`;
};

// `zhuo2` → `ㄓㄨㄛˊ`; null when it is no syllable.
export const toZhuyin = (numberedPinyin) => {
    const tone = Number(numberedPinyin.at(-1));
    const zhuyin = ZHUYIN_BY_PINYIN.get(numberedPinyin.slice(0, -1));
    if (zhuyin === undefined) {
        return null;
    }
    return tone === 5 ? `˙${zhuyin}` : `${zhuyin}${TONE_MARKS[tone - 1]}`;
};
