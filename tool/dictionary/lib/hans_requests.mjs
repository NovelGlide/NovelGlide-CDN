// =============================================================================
// tool/dictionary/lib/hans_requests.mjs
//
// The requests and answers of the model that writes the 简 packs' senses
// (hans_senses.mjs). Pure: no network and no file. write_hans_senses.mjs saves
// what these build as files, whatever answers them (Claude Code subagents),
// and hands the answers back here.
//
// The writer is told a sense by our own English for it (the zh-Hant-en row:
// its equivalents, definition and retold origin), never by 教育部's Chinese:
// both are the same language, so a writer who reads that text reuses it. Only
// the reviewer reads 教育部's text, to tell whether the sense and an origin's
// facts are right.
//
// A write request groups the senses by word, so one writer decides a word's
// headword and keeps its senses apart. Senses are numbered in the request
// (`n`), and an answer names each by its number.
// =============================================================================

// How much one request carries: a sense counts 1, one with an origin to tell
// ORIGIN_WEIGHT, as its answer is that much longer.
const MAX_WRITE_WEIGHT = 40;
const MAX_REVIEW_WEIGHT = 80;
const ORIGIN_WEIGHT = 3;

const WRITER_RULES = `You write entries for a Simplified Chinese dictionary for readers in mainland China, shown inside an ebook reader. The entry explains a word in Simplified Chinese.

Each word you get is a headword of a dictionary published in Taiwan (\`word\`), with its plain conversion to Simplified (\`simplified\`), the readings CC-CEDICT gives that conversion (\`readings\`), the reading used in Taiwan (\`taiwanReading\`), and its senses. Each sense has a number \`n\`, a part of speech \`pos\` (名 noun, 动 verb, 形 adjective, 副 adverb, 代 pronoun, 介 preposition, 连 conjunction, 助 particle, 叹 interjection, 拟 onomatopoeia, 量 measure word, 缀 affix) and an English explanation of what it means there. Answer every sense, by its number.

For each sense give:

- \`h\`, the headword a mainland reader meets for exactly this sense. Keep \`simplified\` when the mainland uses that word in this sense, however bookish, classical or rare it is: most words stay as they are. Change it when the mainland standard form is written differently (e.g. 着 for 著, 账 for 帳, 唯一 for 惟一), or when the mainland uses another word (計程車 → 出租车, 軟體 → 软件, 雷射 → 激光, 品質 → 质量). Give one word, never two joined by a mark. Senses of one word may get different headwords.
- \`p\`, the mainland (普通话) reading of \`h\` in this sense: numbered pinyin, one syllable per character, spaces between, 5 for the neutral tone, u: for ü (lu:3 xing2); lower case, except a proper name (Bei3 jing1). When \`h\` is \`simplified\` and \`readings\` lists any, copy the one that fits the sense, in lower case unless this sense is a name. For a single character whose reading in this sense isn't listed, give the standard mainland one (排 in 排子车: pai3). Never choose another headword because of the readings. The example must use \`h\` with this reading.
- \`d\`, the definition. Write it yourself, from what you know of the word, as you would explain it to a mainland reader who met it in a book. Natural modern Simplified Chinese, mainland words, usually one sentence of 8 to 40 characters, ending in 。 Say what the word means and nothing else; add how it is used (比喻…, 多用于…, 旧时…) only when a reader would go wrong without it. Never copy or closely follow a definition from any published dictionary (教育部辞典, 《现代汉语词典》, 《汉语大词典》 …) that you remember, and don't translate the English word for word. Say it plainly: name the thing itself, and use a character of the headword where that is the natural way to put it (龙袍: a robe embroidered with 龙; 论孟: 《论语》和《孟子》的合称), but never the whole headword. Don't answer only with a pointer such as 同“某某”: give the meaning.
- \`e\`, one example sentence of your own that holds \`h\` exactly as written, unbroken, used in this sense: 8 to 30 characters, everyday mainland Chinese (for a classical word, a sentence a novel could hold), ending in its punctuation. For a character that is used only inside words, use such a word (for 祖 in the sense of ancestor: 每年清明，全家都回乡祭祖。). Not a line you remember from a dictionary or a book.
- \`o\`, only for a sense with an \`origin\`: where the idiom comes from, told in your own words to a mainland reader in 2 to 6 sentences. \`origin\` tells it in English with names in pinyin; write people, places and books with their correct Chinese names (books in 《》). Say who said or did what, and how that came to today's meaning. Leave out a detail you are not sure of. Quote at most one short classical line.

Leave a sense out, with \`x\` instead of the other fields, when only Taiwan has the thing or uses the word in this sense and the mainland has no word for it (a Taiwan government office, a Taiwanese dialect word, a 注音 symbol): \`x\` is the reason in a few English words. A word the mainland simply uses less is not left out.

Everything is in Simplified Chinese with mainland punctuation (“ ” for quotes, never 「」). Stay neutral: no political comment, 公元 years rather than 民国 ones, no 我国 or 本省. Don't use Taiwan wording such as 软体, 网路, 资讯, 透过 (for 通过), 计程车.

A sense may carry \`rejected\`: an earlier answer and what was wrong with it. Fix that problem.

Answer with only one JSON object, no prose and no code fence:
{"items":[{"n":1,"h":"软件","p":"ruan3 jian4","d":"…","e":"…"},{"n":2,"h":"…","p":"…","d":"…","e":"…","o":"…"},{"n":3,"x":"…"}]}
Inside a string write quotes as “ ”, never ".`;

const REVIEWER_RULES = `You review entries written for a Simplified Chinese dictionary for readers in mainland China. Each entry was written for one sense of a dictionary published by Taiwan's Ministry of Education: \`word\` and \`source\` are that dictionary's headword and definition, \`sourceOrigin\` its account of an idiom's origin. The entry is \`h\` headword, \`p\` mainland pinyin with tone numbers, \`d\` definition, \`e\` example, \`o\` an idiom's origin; or \`x\`, the reason the sense was left out.

The source is licensed with no derivatives allowed, so the entry must be the writer's own words. The writer never saw the source.

An entry is good when all of these hold:
- \`h\` is a word mainland readers meet in this sense, in its mainland standard form. A bookish, classical or rare word is fine as it is. Reject a Taiwan-only word when the mainland has its own word, and reject a replacement when the mainland does use the original word in this sense.
- \`p\` is the mainland reading of \`h\` in this sense. For a word of two or more characters it comes from CC-CEDICT, which is final: don't reject it for a neutral tone or a tone CC-CEDICT gives differently. Do reject a headword that isn't the word of this sense but another one of similar meaning or sound.
- \`d\` gives the same sense as \`source\`, correctly and clearly, in natural mainland Chinese. It may be shorter or worded quite differently, and it may leave out lists, examples and background. Reject it when it means something else, when it is so vague that a reader could not tell the sense, or when it explains the headword only by itself.
- \`d\` and \`o\` do not read as the source reworded clause by clause, or as a definition copied from another published dictionary. A short plain definition that could hardly be put otherwise is fine.
- \`e\` is a natural sentence a mainland speaker would write, and uses \`h\` in this sense and part of speech, not another.
- \`o\` gets the people, the book and what happened right.
- With \`x\`: the mainland really has no word for the sense. Reject it, naming the word, when there is one.
- Mainland wording throughout, neutral, no Traditional characters.

Judge each entry on its own; don't reject for taste. Answer with only one JSON object, no prose and no code fence, naming every number once, in \`ok\` or in \`bad\`:
{"ok":[1,2,4],"bad":[{"n":3,"problem":"one short sentence saying what is wrong and, if you know it, what is right"}]}
Inside a string write quotes as “ ”, never ".`;

const HANS_POS = Object.freeze({ 動: '动', 連: '连', 歎: '叹', 擬: '拟', 綴: '缀' });

const weigh = (item) => (item.englishOrigin ? ORIGIN_WEIGHT : 1);

// The items in chunks of at most `maxWeight`, in order. The senses of a word
// (consecutive items with one `word`) stay together, unless they alone weigh
// more than a chunk.
export const chunkHansItems = (items, maxWeight) => {
    const words = [];
    for (const item of items) {
        const last = words.at(-1);
        if (last && last[0].word === item.word && last[0].taiwanReading === item.taiwanReading) {
            last.push(item);
        } else {
            words.push([item]);
        }
    }
    const chunks = [];
    let chunk = [];
    let weight = 0;
    for (const word of words) {
        const wordWeight = word.reduce((sum, item) => sum + weigh(item), 0);
        if (chunk.length > 0 && weight + wordWeight > maxWeight) {
            chunks.push(chunk);
            chunk = [];
            weight = 0;
        }
        chunk.push(...word);
        weight += wordWeight;
    }
    if (chunk.length > 0) {
        chunks.push(chunk);
    }
    return chunks;
};

export const chunkForWrite = (items) => chunkHansItems(items, MAX_WRITE_WEIGHT);
export const chunkForReview = (items) => chunkHansItems(items, MAX_REVIEW_WEIGHT);

const describeSense = (item, n) => ({
    n,
    pos: HANS_POS[item.pos] ?? item.pos,
    meaning: item.english,
    ...(item.englishOrigin ? { origin: item.englishOrigin } : {}),
    ...(item.rejected ? { rejected: item.rejected } : {}),
});

// The write request of `chunk`, as the text a writer reads.
export const buildHansWriteRequest = (chunk) => {
    const words = [];
    chunk.forEach((item, i) => {
        const last = words.at(-1);
        if (last && last.word === item.word && last.taiwanReading === item.taiwanReading) {
            last.senses.push(describeSense(item, i + 1));
            return;
        }
        words.push({
            word: item.word,
            simplified: item.simplified,
            readings: item.readings,
            taiwanReading: item.taiwanReading,
            senses: [describeSense(item, i + 1)],
        });
    });
    return `${WRITER_RULES}\n\n# Words\n${words.map((word) => JSON.stringify(word)).join('\n')}\n`;
};

// The review request of `chunk`, whose items carry their `answer`.
export const buildHansReviewRequest = (chunk) => `${REVIEWER_RULES}\n\n# Entries\n${chunk.map((item, i) => {
    const { headword, reading, definition, example, origin, dropReason } = item.answer;
    return JSON.stringify({
        n: i + 1,
        word: item.word,
        source: item.definition,
        ...(item.allusion && !dropReason ? { sourceOrigin: item.allusion } : {}),
        ...(dropReason ? { x: dropReason } : {
            h: headword, p: reading, d: definition, e: example, ...(origin ? { o: origin } : {}),
        }),
    });
}).join('\n')}\n`;

const toLine = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

// The answers of a write request: one entry per item of `chunk`, null where
// the answer leaves it out. Throws on text that is not the JSON asked for.
export const readHansWriteAnswer = (text, chunk) => {
    const { items } = JSON.parse(text);
    const byNumber = new Map(items.map((entry) => [entry.n, entry]));
    return chunk.map((item, i) => {
        const entry = byNumber.get(i + 1);
        if (!entry) {
            return null;
        }
        if (entry.x) {
            return { dropReason: toLine(entry.x) };
        }
        return {
            headword: toLine(entry.h),
            reading: toLine(entry.p),
            definition: toLine(entry.d),
            example: toLine(entry.e),
            origin: item.englishOrigin ? toLine(entry.o) : '',
        };
    });
};

// The verdicts of a review request: the problem of each item of `chunk`, ''
// for one that is ok. An item the answer names in neither list, or in both,
// has no verdict: null.
export const readHansReviewAnswer = (text, chunk) => {
    const { ok, bad } = JSON.parse(text);
    const passed = new Set(ok);
    const problems = new Map(bad.map((entry) => [entry.n, toLine(entry.problem) || 'rejected by the review']));
    return chunk.map((_, i) => {
        const n = i + 1;
        if (passed.has(n) === problems.has(n)) {
            return null;
        }
        return problems.get(n) ?? '';
    });
};
