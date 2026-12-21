// =============================================================================
// tool/dictionary/lib/pinyin_tone_marks.mjs
//
// CC-CEDICT writes pinyin with tone numbers ("zhong1 guo2"); the packs show
// tone marks ("zhōng guó"), as the 教育部 readings already are, so every
// Chinese pack reads alike.
//
//   • Each space-separated syllable ending in 1–5 is converted; anything else
//     (an already marked syllable, "·", a letter name like "A") is kept.
//   • "u:" and "v" are ü. Tone 5 (neutral) has no mark; "r5" is "r".
//   • The mark goes on a or e when present, on the o of "ou", otherwise on
//     the last vowel; a syllable with no vowel (m2, ng4) marks its first
//     letter.
//   • Upper case is kept (proper names: "Zhong1" → "Zhōng").
// =============================================================================

// Combining marks for tones 1–4; NFC folds them into the letter when Unicode
// has a precomposed form.
const TONE_MARKS = ['\u0304', '\u0301', '\u030C', '\u0300'];

const SYLLABLE = /^([A-Za-zÜü:]+)([1-5])$/u;

const VOWELS = 'aeiouü';

const findMarkIndex = (lower) => {
    for (const v of ['a', 'e']) {
        const i = lower.indexOf(v);
        if (i >= 0) {
            return i;
        }
    }
    const ou = lower.indexOf('ou');
    if (ou >= 0) {
        return ou;
    }
    for (let i = lower.length - 1; i >= 0; i -= 1) {
        if (VOWELS.includes(lower[i])) {
            return i;
        }
    }
    return 0;
};

const toUmlaut = (letters) => letters
    .replace(/u:/g, 'ü').replace(/U:/g, 'Ü')
    .replace(/v/g, 'ü').replace(/V/g, 'Ü');

export const toToneMarkedSyllable = (syllable) => {
    const match = SYLLABLE.exec(syllable);
    if (match === null) {
        return syllable;
    }
    const letters = toUmlaut(match[1]);
    const tone = Number(match[2]);
    if (tone === 5) {
        return letters;
    }
    const at = findMarkIndex(letters.toLowerCase());
    return `${letters.slice(0, at + 1)}${TONE_MARKS[tone - 1]}${letters.slice(at + 1)}`.normalize('NFC');
};

export const toToneMarkedPinyin = (text) => String(text ?? '')
    .split(' ')
    .map(toToneMarkedSyllable)
    .join(' ');
