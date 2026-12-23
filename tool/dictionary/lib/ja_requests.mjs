// =============================================================================
// tool/dictionary/lib/ja_requests.mjs
//
// The requests and answers of the model that writes the 日 packs' text
// (ja_senses.mjs). Pure: no network and no file. write_ja_senses.mjs saves
// what these build and hands the answers back here.
//
// The rules are one guide per step, read once by whoever answers several
// requests; a request holds only words. The senses of a word stay in one
// request, so one writer keeps them apart. Senses are numbered, and an answer
// names each by its number.
//
// Requests and answers are plain lines with `|` between the fields, not JSON,
// and say nothing twice, because what a model reads and writes is what a run
// costs: a sense that shares the text of a word already written is answered
// with `=` and its own example, a review request shows Simplified text that
// has the same words as the Traditional one as `=`, and a review names only
// what it rejects. A writer always writes both scripts.
// =============================================================================
import { TRANSLATION_SEPARATOR } from './english_translations.mjs';

const MAX_WRITE_SENSES = 30;
const MAX_REVIEW_SENSES = 60;

export const WRITER_GUIDE = `# Writing entries for a Japanese dictionary

You write the entries of a Japanese dictionary inside an ebook reader. A reader taps a word in a Japanese novel and sees its meaning in the language they chose: Japanese, Traditional Chinese (Taiwan) or Simplified Chinese (mainland China). You write all three, each on its own, in natural words of that language.

A request has one word per line, as \`word【reading】\`, with its other written \`forms\` in brackets, and under it its senses: \`number  part-of-speech codes | JMdict's English meaning | note\`. The note (register, usage, a form it is limited to) is often missing. A line in # says what the words of the request have in common. Use the English to tell which sense it is. Then write from what you know of the Japanese word: English glosses are often broader or vaguer than the word, so don't translate them.

For each sense give these fields:

- \`j\`: the definition in Japanese, 1 sentence, usually 10 to 50 characters, ending in 。 Plain modern Japanese that a 中学生 can read, easier than the word itself. End it the way the part of speech asks: a verb in a verb (…する。…なる。), an い-adjective or な-adjective in …さま。/…ようす。/…である。, a noun in a noun or …こと。/…もの。 Give the meaning, not only a synonym. Don't use the headword itself to explain it, except to spell out an abbreviation. A counter ends in …を数える語。, a prefix, suffix or particle in …を表す語。.
- \`e\`: one example sentence in Japanese, your own, 10 to 35 characters, ending in 。 (or 」 ？ ！), such as a novel or everyday speech could hold. It uses the word in exactly this sense and part of speech, written as the word is or as one of its forms; a verb or adjective may be conjugated. If the note says it is usually written in kana, write it in kana. A prefix, suffix or counter stands in a compound (大雨, 二着). In the sentence the word is read as given: for 他 (た) not 他の意見 (ほか), for 上 (うえ) not 上半身. Don't use a different word that holds it (まずまず for まず, 盲目的 for 盲目).
- \`t\`: 0 to 3 Traditional Chinese equivalents as used in Taiwan, best first: words a translator in Taiwan would put in the sentence, same part of speech. One good word is better than three loose ones: check each alone, because one that belongs to another sense, or is only the Japanese kanji, spoils the entry. Empty only when no Chinese word answers (a particle, an auxiliary, a sentence ending); a counter has its measure word.
- \`td\`: the definition in Traditional Chinese, 1 sentence, usually 8 to 30 characters, ending in 。 It tells what the equivalents leave open: the nuance, who says it, what it is used with. Say it for a Taiwanese reader; don't only repeat the equivalents. For a plain thing or a technical term, say briefly what it is.
- \`s\`: 0 to 3 Simplified Chinese equivalents as used in mainland China, by the same rules.
- \`sd\`: the definition in Simplified Chinese, by the same rules as \`td\`.

Write each side on its own. Never write one and turn it into the other.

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

A sense may have a line \`same:\`, the text of another word with the same English meaning, already reviewed. When it fits this word too, in tone as well, answer only \`=\` and your example. When it doesn't, or it uses this word to explain itself, answer in full.

A sense may have a line \`rejected:\`, an earlier answer and what was wrong with it. Fix that problem and keep what was good.

The answer has one line per sense, its number and the six fields with | between them, equivalents joined by 、, and nothing else:
1|j。|e。|t、t|td。|s、s|sd。
2|=|e。
`;

export const REVIEWER_GUIDE = `# Reviewing entries of a Japanese dictionary

You review the entries of a Japanese dictionary inside an ebook reader, written by someone else for readers of Japanese, of Traditional Chinese (Taiwan) and of Simplified Chinese (mainland China).

A request has a block per sense. Its first line is \`number word【reading】 part-of-speech codes | JMdict's English meaning | note\`, the note often missing. Then what was written: \`j\` the definition in Japanese, \`e\` the example, \`t\` the equivalents | the definition in Traditional Chinese, \`s\` the same in Simplified Chinese. A \`=\` in \`s\` is the same words as in \`t\`, in Simplified characters: judge whether the mainland says it so.

Read each entry in full. It is good when all of these hold:
- \`j\` explains this sense of the word, correctly, in natural Japanese that is easier than the word, and not by the word itself.
- \`e\` is a sentence a native speaker would write, and uses the word in this sense and part of speech, not in another.
- The equivalents are words that could stand for the Japanese word in this sense in a translation. None is a false friend (勉強 → 勉強), a word of another sense, or a Japanese word that Chinese does not have.
- The Chinese definitions give this sense correctly, in natural Chinese.
- \`t\` reads as Taiwan writes and \`s\` as the mainland writes: words, not only characters.
- The text does not contradict the note (archaic, rude, honorific …), and a reader could tell the senses of the word apart.

An entry without equivalents is fine for a particle, an auxiliary or a sentence ending. Don't reject for taste, or because another word would also do. Do reject one wrong equivalent among good ones.

The answer has a line for each entry you reject, its number and one short sentence: which field is wrong, and what is right. Entries you don't name are accepted. The last line says how many entries you read, all of them:
3 t: 勉強 is a false friend, use 用功
read 60
`;

// What the words of a request have in common, which is also the name of its
// folder, with what a writer should know about them.
export const KIND_HINTS = Object.freeze({
    words: '',
    species: 'Animals, plants and other species. j and td: the family or group, and what a reader would see (size, colour, where it lives). t and s: the name each side uses; the two often differ. No common name: the scientific name\'s usual Chinese form.',
    names: 'Organizations, companies, works, products and people. j and td: what it is and of which country, at the time that matters. t and s: the name each side uses for it.',
    shortened: 'Abbreviations. j: 「<full form>」の略。 and, when that does not say it, what it is. td: what it is short for or what it is. t and s: the words for the thing itself.',
    terms: 'Terms of a field. j and td: say in plain words what it is or does, and name the field. t and s: the term each side uses in that field; the two often differ.',
});

const SPECIES = /\bspecies of\b|\([A-Z][a-z]+ [a-z]+/;
const NAME_TAGS = new Set(['organization', 'company', 'work', 'product', 'person', 'place', 'group', 'serv', 'char']);
const FIELD_TAGS = new Set([
    'comp', 'med', 'math', 'chem', 'physics', 'anat', 'law', 'astron', 'ling', 'biol', 'bot', 'geol', 'finc',
    'gramm', 'internet', 'min', 'mil', 'psy', 'phil', 'bus', 'econ', 'engr', 'elec', 'biochem', 'pharm', 'stat',
    'telec', 'electr', 'genet', 'pathol', 'physiol', 'surg', 'zool', 'ent', 'ornith', 'paleo', 'met', 'logic', 'music',
]);

export const findKind = ({ meaning, note }) => {
    const tags = note.split('; ');
    if (SPECIES.test(meaning)) {
        return 'species';
    }
    if (tags.some((tag) => NAME_TAGS.has(tag))) {
        return 'names';
    }
    if (tags.includes('abbreviation')) {
        return 'shortened';
    }
    return tags.some((tag) => FIELD_TAGS.has(tag)) ? 'terms' : 'words';
};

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

// Chunks of one kind each: [{ kind, items }]. An entry goes with its first
// sense.
const chunkByKind = (items, max) => {
    const kindBySeq = new Map();
    for (const item of items) {
        if (!kindBySeq.has(item.seq)) {
            kindBySeq.set(item.seq, findKind(item));
        }
    }
    return Object.keys(KIND_HINTS)
        .flatMap((kind) => chunkBySeq(items.filter((item) => kindBySeq.get(item.seq) === kind), max)
            .map((chunk) => ({ kind, items: chunk })));
};

export const chunkForWrite = (items) => chunkByKind(items, MAX_WRITE_SENSES);
export const chunkForReview = (items) => chunkByKind(items, MAX_REVIEW_SENSES);

const SAME = '=';
const FIELD_SEPARATOR = '|';

const joinFields = (fields) => fields.join(FIELD_SEPARATOR);
const joinWords = (words) => words.join(TRANSLATION_SEPARATOR);

const describeMeaning = ({ pos, meaning, note }) => [pos.join(','), meaning, ...(note ? [note] : [])].join(' | ');
const describeWord = ({ word, reading }) => (word === reading ? word : `${word}【${reading}】`);

const writeAnswer = ({ ja, example, hant, hantDefinition, hans, hansDefinition }) => joinFields(
    [ja, example, joinWords(hant), hantDefinition, joinWords(hans), hansDefinition],
);

const describeSense = (item, number) => [
    `${number}  ${describeMeaning(item)}`,
    ...(item.twin ? [`   same: ${joinFields([item.twin.ja, joinWords(item.twin.hant), item.twin.hantDefinition])}`] : []),
    ...(item.rejected ? [`   rejected: ${writeAnswer(item.rejected.answer)} → ${item.rejected.problem}`] : []),
];

const toText = (lines) => `${lines.join('\n')}\n`;

// The write request of `chunk`. An item whose meaning another word shares
// carries that word's answer as `twin`; one written before carries
// `rejected`, { answer, problem }.
export const buildJaWriteRequest = (chunk) => {
    const hint = KIND_HINTS[findKind(chunk[0])];
    const lines = chunk.flatMap((item, i) => {
        const last = chunk[i - 1];
        const isSameWord = last?.seq === item.seq && last.word === item.word && last.reading === item.reading;
        const forms = item.forms.filter((form) => form !== item.word && form !== item.reading);
        const word = `${describeWord(item)}${forms.length > 0 ? ` (${forms.join('、')})` : ''}`;
        return [...(isSameWord ? [] : [word]), ...describeSense(item, i + 1)];
    });
    return toText([...(hint ? [`# ${hint}`] : []), ...lines]);
};

// The review request of `chunk`, whose items carry their `answer`. `simplify`
// tells which Simplified text only repeats the Traditional one.
export const buildJaReviewRequest = (chunk, simplify) => toText(chunk.flatMap((item, i) => {
    const { ja, example, hant, hantDefinition, hans, hansDefinition } = item.answer;
    const words = joinWords(hans);
    const own = [
        words === simplify(joinWords(hant)) ? SAME : words,
        hansDefinition === simplify(hantDefinition) ? SAME : hansDefinition,
    ];
    return [
        `${i + 1} ${describeWord(item)} ${describeMeaning(item)}`,
        `j ${ja}`,
        `e ${example}`,
        `t ${joinWords(hant)} | ${hantDefinition}`,
        `s ${own.every((text) => text === SAME) ? SAME : own.join(' | ')}`,
    ];
}));

const toLine = (value) => value.replace(/\s+/g, ' ').trim();
const toWords = (value) => value.split(TRANSLATION_SEPARATOR).map(toLine).filter((word) => word !== '');

const FULL_ANSWER = 6;
const SHARED_ANSWER = 2;

const readFields = (cells, item) => {
    if (cells.length === SHARED_ANSWER && cells[0] === SAME && item.twin) {
        return { ...item.twin, example: cells[1] };
    }
    if (cells.length !== FULL_ANSWER) {
        return null;
    }
    const [ja, example, hant, hantDefinition, hans, hansDefinition] = cells;
    return {
        ja,
        example,
        hant: toWords(hant),
        hantDefinition,
        hans: toWords(hans),
        hansDefinition,
    };
};

// The answers of a write request: one per item of `chunk`, null where the
// text has no whole line for it. A later line for a sense replaces an earlier
// one, so a writer corrects a line by adding it again.
export const readJaWriteAnswer = (text, chunk) => {
    const answers = chunk.map(() => null);
    for (const line of text.split('\n')) {
        const [number, ...cells] = line.split(FIELD_SEPARATOR).map(toLine);
        const index = Number(number) - 1;
        if (chunk[index]) {
            answers[index] = readFields(cells, chunk[index]);
        }
    }
    return answers;
};

// The verdicts of a review request: the problem of each item, '' for one that
// is ok. All are null unless the text says that every entry was read.
export const readJaReviewAnswer = (text, chunk) => {
    const lines = text.split('\n').map(toLine).filter((line) => line !== '');
    if (lines.at(-1) !== `read ${chunk.length}`) {
        return chunk.map(() => null);
    }
    const problems = new Map(lines.slice(0, -1).map((line) => {
        const [, number, problem] = /^(\d+)\s*(.*)$/.exec(line) ?? [];
        if (!chunk[Number(number) - 1]) {
            throw new Error(`"${line}" names no entry`);
        }
        return [Number(number), problem || 'rejected by the review'];
    }));
    return chunk.map((_, i) => problems.get(i + 1) ?? '');
};
