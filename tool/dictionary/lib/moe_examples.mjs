// =============================================================================
// tool/dictionary/lib/moe_examples.mjs
//
// Takes the examples out of a 教育部 definition (spec 字典.md 「重編本的舊詞和
// 古義」): 重編本 writes them into the text, 「降低商品的售價。如：「…」」, and a
// pack shows them under it.
//
//   • 「如：「折壽」、「損兵折將」。」 is an example: phrases are one line, as
//     簡編本 writes them, and whole sentences one line each.
//   • A quotation from a book, 「《晉書．卷九四》：「…」」, is an example with
//     the name of the book. One that tells where the word comes from
//     (「語本《孟子》：「…」」) stays, for it is part of the explanation.
//     A note on the quotation (「漢．鄭玄．注：「…」」) goes with it.
//   • Only whole sentences of the text move, as they are written. A list of
//     examples the text goes on from (「如「寫字」、「新發展」等」) stays.
// =============================================================================

// The most examples a sense shows.
const MAX_EXAMPLES = 2;

const EXAMPLE_LEAD = /^(?:例)?如[：:](?=「)/u;
// The name of a book or poem, with its dynasty and author before it (「唐．杜甫」)
// and its part after it. Anything longer is explanation that runs into the name.
const BOOK_LEAD = /^(?:[^。？！：；，、「」()《〈的]{1,6}．){0,3}(?![如至又或後]|形容)(?:[^。？！：；，、「」()《〈的]{1,6}、){0,3}[^。？！：；，、「」()《〈的]{0,6}[《〈][^。：，「」]*[》〉](?:「[^」]*」句)?(?![^：]*(?:篇名|主張))[^。：；，「」]{0,24}[：:](?=「)/u;
// What a scholar says of the quotation before it: 「漢．鄭玄．注：「…」」.
const NOTE_LEAD = /^[^。：；「」《〈]{0,24}(?:注|箋|傳|疏|正義|集解|解詁|索隱|章句|按語|云|曰)[^。：；「」]{0,12}：(?=「)/u;
const ORIGIN_LEAD = /^(?:[^《〈]*(?:語本|語出|語或本|語或出|典出|典源|本出|源出|出自|出於|根據)|(?:[^《〈：「」]*，)?(?:參見|參考|見|即|據|依|按))/u;
const SENTENCE_MARK = /[。！？；]/u;
const SENTENCE_END = /[。！？；…]』*$/u;

const toHanText = (text) => text.replace(/[^\p{Script=Han}]/gu, '');

// The quoted text `text` starts with, its marks included, or '' when the
// quotation has no end.
const readQuotation = (text) => {
    let depth = 0;
    for (const [at, char] of [...text].entries()) {
        depth += Number(char === '「') - Number(char === '」');
        if (depth === 0) {
            return [...text].slice(0, at + 1).join('');
        }
    }
    return '';
};

// The quotations of 「「折壽」、「損兵折將」。」 and what follows them, or null
// when the sentence goes on after the last one.
const readQuotationList = (text) => {
    const quotations = [];
    let rest = text;
    while (rest.startsWith('「')) {
        const quotation = readQuotation(rest);
        if (quotation === '') {
            return null;
        }
        quotations.push(quotation.slice(1, -1));
        rest = rest.slice(quotation.length).replace(/^[、，](?=「)/u, '');
    }
    const isSentenceEnd = rest === '' || rest.startsWith('。') || SENTENCE_END.test(quotations.at(-1));
    return isSentenceEnd ? { quotations, rest: rest.replace(/^。/u, '') } : null;
};

const toPhraseLines = (quotations) => (quotations.some((text) => SENTENCE_MARK.test(text))
    ? quotations
    : [quotations.join('、')]);

// The quotation `text` starts with and what leads to it, '' for none.
const readLedQuotation = (leadPattern, text) => {
    const lead = leadPattern.exec(text)?.[0] ?? '';
    const quotation = lead === '' ? '' : readQuotation(text.slice(lead.length));
    return quotation === '' ? '' : lead + quotation;
};

// The example sentence `text` starts with: { lines, quotes, rest }, or null.
const readExampleSentence = (text) => {
    const lead = EXAMPLE_LEAD.exec(text)?.[0];
    if (lead) {
        const list = readQuotationList(text.slice(lead.length));
        return list && { lines: toPhraseLines(list.quotations), quotes: [], rest: list.rest };
    }
    const quoted = ORIGIN_LEAD.test(text) ? '' : readLedQuotation(BOOK_LEAD, text);
    if (quoted === '') {
        return null;
    }
    let quote = quoted;
    for (let note = quoted; note !== '';) {
        note = readLedQuotation(NOTE_LEAD, text.slice(quote.length));
        quote += note;
    }
    const next = text.slice(quote.length);
    // The sentence goes on after the quotation, so the quotation is part of it.
    return /^[，、]/u.test(next) ? null : { lines: [], quotes: [quote], rest: next.replace(/^[。；]/u, '') };
};

// The first sentence of `text`, its end mark and the quotation marks after it
// included. A mark inside a quotation ends no sentence.
const readSentence = (text) => {
    let depth = 0;
    for (const [at, char] of [...text].entries()) {
        depth += Number(char === '「') - Number(char === '」');
        if (depth <= 0 && ('。？！'.includes(char) || (char === '」' && SENTENCE_END.test([...text].slice(0, at).join(''))))) {
            return [...text].slice(0, at + 1).join('');
        }
    }
    return text;
};

const countChar = (text, char) => text.split(char).length - 1;

const hasPairedMarks = (text) => ['「」', '『』'].every(([open, close]) => countChar(text, open) === countChar(text, close));

// `text` without its example sentences, and those: { definition, lines, quotes }.
// A text that is nothing else, or lacks a quotation mark, stays as it is.
export const splitExamples = (text) => {
    if (!hasPairedMarks(text)) {
        return { definition: text, lines: [], quotes: [] };
    }
    const kept = [];
    const lines = [];
    const quotes = [];
    let rest = text;
    while (rest !== '') {
        const example = readExampleSentence(rest.trimStart());
        if (example) {
            lines.push(...example.lines);
            quotes.push(...example.quotes);
            rest = example.rest;
        } else {
            const sentence = readSentence(rest);
            kept.push(sentence);
            rest = rest.slice(sentence.length);
        }
    }
    const definition = kept.join('').trim();
    return definition === '' ? { definition: text, lines: [], quotes: [] } : { definition, lines, quotes };
};

const listPhrases = (line) => line.split(/[、。]/u).map(toHanText).filter((phrase) => phrase !== '');

// How much alike two sentences must be to count as one: the share of their
// neighbouring character pairs they have in common.
const ALIKE_SHARE = 0.85;

const listCharacterPairs = (text) => [...text].slice(1).map((char, at) => [...text][at] + char);

// 「他真是棒槌！」 and 「他真棒槌！」 are one sentence.
const isAlike = (text, otherText) => {
    const pairs = listCharacterPairs(text);
    const otherPairs = listCharacterPairs(otherText);
    const sharedCount = pairs.filter((pair) => otherPairs.includes(pair)).length;
    return pairs.length > 0 && (2 * sharedCount) / (pairs.length + otherPairs.length) >= ALIKE_SHARE;
};

const isRepeated = (line, otherLine) => {
    const otherText = toHanText(otherLine);
    return listPhrases(line).every((phrase) => otherText.includes(phrase));
};

// The examples a sense shows: `examples`, the ones 簡編本 gives, then `lines`,
// then `quotes`. A line another one holds the whole of is left out, and so is
// one that is nearly the same as an earlier one.
export const pickExamples = ({ examples, lines, quotes }) => {
    const picked = [];
    for (const line of [...examples, ...lines, ...quotes]) {
        const at = picked.findIndex((other) => isRepeated(other, line));
        if (at >= 0 && !picked.some((other) => isRepeated(line, other))) {
            picked.splice(at, picked.length, line, ...picked.slice(at + 1).filter((other) => !isRepeated(other, line)));
        } else if (!picked.some((other) => isRepeated(line, other) || isAlike(toHanText(line), toHanText(other)))) {
            picked.push(line);
        }
    }
    return picked.slice(0, MAX_EXAMPLES);
};
