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
// The name of a book or poem, with its author before it and its part after it.
const BOOK_LEAD = /^[^。？！：；，「」()]{0,24}[《〈][^。：，「」]*[》〉](?:「[^」]*」句)?[^。：；「」]{0,24}[：:](?=「)/u;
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
    return { lines: [], quotes: [quote], rest: text.slice(quote.length).replace(/^[。；]/u, '') };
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

// `text` without its example sentences, and those: { definition, lines, quotes }.
// A text that is nothing else stays as it is.
export const splitExamples = (text) => {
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

const isRepeated = (line, otherLine) => {
    const otherText = toHanText(otherLine);
    return listPhrases(line).every((phrase) => otherText.includes(phrase));
};

// The examples a sense shows: `examples`, the ones 簡編本 gives, then `lines`,
// then `quotes`. A line another one holds the whole of is left out.
export const pickExamples = ({ examples, lines, quotes }) => {
    const picked = [];
    for (const line of [...examples, ...lines, ...quotes]) {
        if (!picked.some((other) => isRepeated(line, other))) {
            const at = picked.findIndex((other) => isRepeated(other, line));
            picked.splice(at < 0 ? picked.length : at, at < 0 ? 0 : 1, line);
        }
    }
    return picked.slice(0, MAX_EXAMPLES);
};
