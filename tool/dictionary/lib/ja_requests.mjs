// =============================================================================
// tool/dictionary/lib/ja_requests.mjs
//
// The requests and answers of the model that writes the 日 packs' text
// (ja_senses.mjs). Pure: no network and no file. write_ja_senses.mjs saves
// what these build and hands the answers back here.
//
// The rules are one guide per step, read once by whoever answers several
// requests; a request holds only words. The senses of a word stay in one
// request, so one writer keeps them apart. Senses are numbered (`n`), and an
// answer names each by its number.
// =============================================================================
const MAX_WRITE_SENSES = 30;
const MAX_REVIEW_SENSES = 60;

export const WRITER_GUIDE = `# Writing entries for a Japanese dictionary

You write the entries of a Japanese dictionary inside an ebook reader. A reader taps a word in a Japanese novel and sees its meaning in the language they chose: Japanese, Traditional Chinese (Taiwan) or Simplified Chinese (mainland China). You write all three, each on its own, in natural words of that language.

A request has one word per line, as JSON: the \`word\`, its \`reading\`, its other written \`forms\`, and its senses. A sense has a number \`n\`, JMdict's part-of-speech codes \`pos\`, JMdict's English \`meaning\`, and sometimes a \`note\` (register, usage, a form it is limited to). Use the English to tell which sense it is. Then write from what you know of the Japanese word: English glosses are often broader or vaguer than the word, so don't translate them.

For each sense give:

- \`j\`: the definition in Japanese, 1 sentence, usually 10 to 50 characters, ending in 。 Plain modern Japanese that a 中学生 can read, easier than the word itself. End it the way the part of speech asks: a verb in a verb (…する。…なる。), an い-adjective or な-adjective in …さま。/…ようす。/…である。, a noun in a noun or …こと。/…もの。 Give the meaning, not only a synonym. Don't use the headword itself to explain it, except to spell out an abbreviation. A counter ends in …を数える語。, a prefix, suffix or particle in …を表す語。.
- \`e\`: one example sentence in Japanese, your own, 10 to 35 characters, ending in 。 (or 」 ？ ！), such as a novel or everyday speech could hold. It uses \`word\` in exactly this sense and part of speech, written as \`word\` is or as one of its \`forms\`; a verb or adjective may be conjugated. If the note says it is usually written in kana, write it in kana. A prefix, suffix or counter stands in a compound (大雨, 二着). In the sentence the word is read as \`reading\`: for 他 (た) not 他の意見 (ほか), for 上 (うえ) not 上半身. Don't use a different word that holds it (まずまず for まず, 盲目的 for 盲目).
- \`t\`: 0 to 3 Traditional Chinese equivalents as used in Taiwan, best first: words a translator in Taiwan would put in the sentence, same part of speech. One good word is better than three loose ones: check each alone, because one that belongs to another sense, or is only the Japanese kanji, spoils the entry. \`[]\` only when no Chinese word answers (a particle, an auxiliary, a sentence ending); a counter has its measure word.
- \`td\`: the definition in Traditional Chinese, 1 sentence, usually 8 to 30 characters, ending in 。 It tells what the equivalents leave open: the nuance, who says it, what it is used with. Say it for a Taiwanese reader; don't only repeat the equivalents. For a plain thing or a technical term, say briefly what it is.
- \`s\`: 0 to 3 Simplified Chinese equivalents as used in mainland China, by the same rules.
- \`sd\`: the definition in Simplified Chinese, by the same rules as \`td\`.

Rules for the Chinese:
- Watch false friends: 勉強 is 用功、讀書, not 勉強; 大丈夫 is 沒關係; 手紙 is 信; 迷惑 is 困擾; 丈夫 is 結實. A Japanese word is not an equivalent only because its kanji can be read in Chinese.
- Taiwan words in \`t\` and \`td\` (軟體, 資訊, 影片, 品質, 計程車, 馬鈴薯, 透過); mainland words in \`s\` and \`sd\` (软件, 信息, 视频, 质量, 出租车, 土豆, 通过). When the two sides say it differently, write what each side says. Foreign names too: 雪梨 and 悉尼.
- Characters of the right script only. No kana in an equivalent. In a definition put a Japanese word you must quote in 「」 (Traditional) or “” (Simplified).
- Chinese full-width punctuation. An equivalent is one word or short phrase, with no 、 or brackets in it.

For all three:
- Senses of one word must read as different senses: say what sets each apart.
- Say it when the word is archaic, rude, slang, a women's or children's word, honorific or humble, in the words of that language (古語。／古語，… ／…的敬語).
- Write in your own words. Don't copy a definition you remember from a published dictionary (大辞林, 大辞泉, 広辞苑, 新明解, 教育部辭典, 现代汉语词典 …), and don't translate one text into the others clause by clause.
- Neutral: no political comment. For vulgar or sexual words write a sober definition and a mild example.

A sense may carry \`rejected\`: an earlier answer and what was wrong with it. Fix that problem and keep what was good.

The answer is one JSON object, with every sense by its number, no code fence:
{"items":[{"n":1,"j":"…。","e":"…。","t":["…"],"td":"…。","s":["…"],"sd":"…。"}]}
Inside a string never write a bare "; use 「」 or “”.
`;

export const REVIEWER_GUIDE = `# Reviewing entries of a Japanese dictionary

You review the entries of a Japanese dictionary inside an ebook reader, written by someone else for readers of Japanese, of Traditional Chinese (Taiwan) and of Simplified Chinese (mainland China).

A request has one sense per line, as JSON: number \`n\`, the \`word\`, its \`reading\`, part-of-speech codes \`pos\`, JMdict's English \`meaning\`, sometimes a \`note\`, and what was written: \`j\` definition in Japanese, \`e\` example, \`t\` / \`td\` equivalents and definition in Traditional Chinese, \`s\` / \`sd\` in Simplified Chinese.

Read each entry in full. It is good when all of these hold:
- \`j\` explains this sense of the word, correctly, in natural Japanese that is easier than the word, and not by the word itself.
- \`e\` is a sentence a native speaker would write, and uses the word in this sense and part of speech, not in another.
- \`t\` and \`s\` are words that could stand for the Japanese word in this sense in a translation. None is a false friend (勉強 → 勉強), a word of another sense, or a Japanese word that Chinese does not have.
- \`td\` and \`sd\` give this sense correctly, in natural Chinese.
- \`t\`, \`td\` read as Taiwan writes and \`s\`, \`sd\` as the mainland writes: words, not only characters.
- The text does not contradict the note (archaic, rude, honorific …), and a reader could tell the senses of the word apart.

An empty \`t\` or \`s\` is fine for a particle, an auxiliary or a sentence ending. Don't reject for taste, or because another word would also do. Do reject one wrong equivalent among good ones.

The answer is one JSON object, no code fence, that names every number once, in \`ok\` or in \`bad\`:
{"ok":[1,2,4],"bad":[{"n":3,"problem":"one short sentence: which field is wrong, and what is right"}]}
Inside a string never write a bare "; use 「」 or “”.
`;

// The items in chunks of at most `max`, in order; the senses of an entry stay
// together unless they alone are more.
export const chunkBySeq = (items, max) => {
    const entries = [];
    for (const item of items) {
        const last = entries.at(-1);
        if (last && last[0].seq === item.seq) {
            last.push(item);
        } else {
            entries.push([item]);
        }
    }
    const chunks = [[]];
    for (const entry of entries) {
        if (chunks.at(-1).length > 0 && chunks.at(-1).length + entry.length > max) {
            chunks.push([]);
        }
        chunks.at(-1).push(...entry);
    }
    return chunks.filter((chunk) => chunk.length > 0);
};

export const chunkForWrite = (items) => chunkBySeq(items, MAX_WRITE_SENSES);
export const chunkForReview = (items) => chunkBySeq(items, MAX_REVIEW_SENSES);

// The short names an answer uses for its fields.
const toEntry = ({ ja, example, hant, hantDefinition, hans, hansDefinition }) => ({
    j: ja, e: example, t: hant, td: hantDefinition, s: hans, sd: hansDefinition,
});

const describeMeaning = ({ pos, meaning, note }) => ({ pos: pos.join(','), meaning, ...(note ? { note } : {}) });

const toLines = (values) => `${values.map((value) => JSON.stringify(value)).join('\n')}\n`;

// The write request of `chunk`; an item written before carries `rejected`,
// { answer, problem }.
export const buildJaWriteRequest = (chunk) => {
    const words = [];
    chunk.forEach((item, i) => {
        const last = chunk[i - 1];
        if (last?.seq !== item.seq || last.word !== item.word || last.reading !== item.reading) {
            words.push({
                word: item.word, reading: item.reading, forms: item.forms.filter((f) => f !== item.word), senses: [],
            });
        }
        words.at(-1).senses.push({
            n: i + 1,
            ...describeMeaning(item),
            ...(item.rejected ? { rejected: { ...toEntry(item.rejected.answer), problem: item.rejected.problem } } : {}),
        });
    });
    return toLines(words);
};

// The review request of `chunk`, whose items carry their `answer`.
export const buildJaReviewRequest = (chunk) => toLines(chunk.map((item, i) => ({
    n: i + 1, word: item.word, reading: item.reading, ...describeMeaning(item), ...toEntry(item.answer),
})));

const toLine = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
const toWords = (value) => (Array.isArray(value) ? value : [value]).map(toLine).filter((word) => word !== '');

// The answers of a write request: one per item of `chunk`, null where the
// answer leaves it out. Throws on text that is not the JSON asked for.
export const readJaWriteAnswer = (text, chunk) => {
    const byNumber = new Map(JSON.parse(text).items.map((entry) => [entry.n, entry]));
    return chunk.map((_, i) => {
        const entry = byNumber.get(i + 1);
        return entry ? {
            ja: toLine(entry.j),
            example: toLine(entry.e),
            hant: toWords(entry.t),
            hantDefinition: toLine(entry.td),
            hans: toWords(entry.s),
            hansDefinition: toLine(entry.sd),
        } : null;
    });
};

// The verdicts of a review request: the problem of each item, '' for one that
// is ok, null for one named in neither list or in both.
export const readJaReviewAnswer = (text, chunk) => {
    const { ok, bad } = JSON.parse(text);
    const passed = new Set(ok);
    const problems = new Map(bad.map((entry) => [entry.n, toLine(entry.problem) || 'rejected by the review']));
    return chunk.map((_, i) => (passed.has(i + 1) === problems.has(i + 1) ? null : problems.get(i + 1) ?? ''));
};
