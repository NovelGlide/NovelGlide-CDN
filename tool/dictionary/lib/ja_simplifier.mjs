// =============================================================================
// tool/dictionary/lib/ja_simplifier.mjs
//
// Tells a review request (ja_requests.mjs) whether the Simplified text of an
// entry has the same words as the Traditional one, by turning the latter into
// Simplified characters. The result is only compared, never shown or saved:
// each script's text is written on its own.
// =============================================================================
const MAX_WORD_CHARS = 8;

// CC-CEDICT's headwords use 著 for the particle too rarely to count on, and
// the mainland quotes with “”.
const FIXED = Object.freeze({ 著: '着', '「': '“', '」': '”', '『': '‘', '』': '’' });
const KANA_QUOTE = /([「『][^」』]*[\p{Script=Hiragana}\p{Script=Katakana}][^」』]*[」』])/u;

// The pairs a simplifier needs, from CC-CEDICT: [[trad, simp], …], the
// characters with their most frequent Simplified form.
export const listSimplifierPairs = (cedict) => {
    const words = new Map();
    const counts = new Map();
    for (const { trad, simp } of cedict) {
        const [from, to] = [[...trad], [...simp]];
        if (from.length !== to.length) {
            continue;
        }
        if (from.length > 1 && from.length <= MAX_WORD_CHARS && !words.has(trad)) {
            words.set(trad, simp);
        }
        from.forEach((char, i) => {
            const forms = counts.get(char) ?? new Map();
            counts.set(char, forms.set(to[i], (forms.get(to[i]) ?? 0) + 1));
        });
    }
    for (const [char, forms] of counts) {
        words.set(char, [...forms].sort((a, b) => b[1] - a[1])[0][0]);
    }
    return [...words];
};

// A function from Traditional text to the same words in Simplified: the
// longest listed word at each point, else the character. A Japanese word in
// quotes keeps its characters.
export const buildTextSimplifier = (pairs) => {
    const byWord = new Map([...pairs, ...Object.entries(FIXED)]);
    const convert = (text) => {
        const chars = [...text];
        let result = '';
        for (let at = 0; at < chars.length;) {
            let size = Math.min(MAX_WORD_CHARS, chars.length - at);
            while (size > 1 && !byWord.has(chars.slice(at, at + size).join(''))) {
                size -= 1;
            }
            const word = chars.slice(at, at + size).join('');
            result += byWord.get(word) ?? word;
            at += size;
        }
        return result;
    };
    const convertQuote = (quote) => `${FIXED[quote.at(0)]}${quote.slice(1, -1)}${FIXED[quote.at(-1)]}`;
    return (text) => text.split(KANA_QUOTE).map((part, i) => (i % 2 === 1 ? convertQuote(part) : convert(part))).join('');
};
