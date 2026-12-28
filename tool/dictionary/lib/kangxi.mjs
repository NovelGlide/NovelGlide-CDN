// =============================================================================
// tool/dictionary/lib/kangxi.mjs
//
// 《康熙字典》 (1716, public domain) as a source for the rare characters no other
// source of the 繁 packs explains (spec 字典.md 「中文的異體字和生僻字」).
//
// One line of the text is `<character>\t\t《康熙字典》〈…〉【…】頁78第03 <text>`.
// Of that text a sense keeps what the character means:
//   • the page, the list of old forms (〔古文〕) and the later corrections
//     (考證) are left out;
//   • so is a sentence that only gives the sound (【集韻】奚結切，音頁。): the
//     entry shows a reading of its own;
//   • so is a sentence that only points to another entry;
//   • so is the name of the older dictionary a sentence is taken from (【說文】
//     侮也。), and a sentence that then says the same as an earlier one. A work
//     that is quoted keeps its name (《荀子·正名篇》);
//   • 「　又」 starts the next sense.
// The file marks each 。 with U+EAB1, and holds a private character where
// Unicode has none; a sentence with one of those can't be shown.
// =============================================================================
const LINE = /^(?<char>[^\t〈])\t+\s*《康熙字典》.*?頁\s*\d+第\d+(?<text>.*)$/u;
const OLD_FORMS = /^\s*〔古文〕：[^【。\u3000]*。?/u;
const CORRECTIONS = /\s*考證：.*$/u;
const SENSE_BREAK = /\u3000又/u;
const STOP_MARK = /\uEAB1/gu;
const PRIVATE_CHARACTER = /\p{Co}/u;

const DICTIONARIES = [
    '集韻', '廣韻', '韻會', '說文', '正韻', '玉篇', '唐韻', '字彙補', '類篇', '正字通', '篇海', '字彙', '龍龕',
    '篇海類編', '五音集韻', '五音篇海', '搜眞玉鏡', '搜真玉鏡', '增韻', '韻補', '海篇', '川篇', '篇韻', '直音',
    '六書故', '六書正譌', '說文長箋', '龍龕手鑑', '餘文', '奚韻', '韻略',
].join('|');
const LEADING_DICTIONARIES = new RegExp(`^(又?)(?:【(?:${DICTIONARIES})】)+`, 'u');
const DICTIONARY_NAMES = new RegExp(`【(?:${DICTIONARIES})】`, 'gu');
// What a commentary says of the text quoted before it, not a work.
const COMMENTARIES = /【(註|疏|傳|箋|釋文|.{0,3}[註曰])】/gu;
// Old scripts: 「【籀文】塵字」.
const NESTED_NAME = /【【([^】]*)】([^】]*)】/gu;
const SCRIPTS = /【(籀文|古文|篆文|俗)】/gu;
const BOOK_NAMES = /【([^】]*)】/gu;

// 「奚結切」, 「音頁」, 「去聲」, 「添去聲」, 「讀若某」, 「叶某某切」, 「義同」.
const SOUND_CLAUSE = /^(?:又|或|亦)?(?:.{0,2}(?:.{2}切)+|音.{1,3}|.{0,2}[平上去入]聲|讀[若如].{1,3}|叶.{1,8}|義?同(?:上)?|義)$/u;

// Where in 《康熙字典》 another character is (「註詳鹿部八畫」), and what the
// editors of the file changed (「𠖜字原从宀」).
const POINTER = /^(?:又|別|互|註|並|𠀤)*(?:詳|見).{0,8}(?:註|畫|部)。$|字原[从作]|^.字从.作。$/u;

const isSoundOnly = (sentence) => sentence
    .replace(DICTIONARY_NAMES, '')
    .replace(/𠀤|。/gu, '')
    .split(/[，、]/u)
    .every((clause) => SOUND_CLAUSE.test(clause.trim()));

const toShownSentence = (sentence) => sentence
    .replace(LEADING_DICTIONARIES, '$1')
    .replace(COMMENTARIES, '〔$1〕')
    .replace(SCRIPTS, '$1')
    .replace(BOOK_NAMES, '《$1》')
    .replace(/^[𠀤◎〇○]+/u, '');

const listSenses = (text) => {
    const seen = new Set();
    return text
        .replace(STOP_MARK, '')
        .replace(NESTED_NAME, '【$1$2】')
        .replace(OLD_FORMS, '')
        .replace(CORRECTIONS, '')
        .split(SENSE_BREAK)
        .map((part) => part
            .trim()
            .split(/(?<=。)/u)
            .filter((sentence) => !isSoundOnly(sentence) && !POINTER.test(sentence)
                && !PRIVATE_CHARACTER.test(sentence))
            .map(toShownSentence)
            .filter((sentence) => {
                const isNew = sentence.replace(/。/gu, '') !== '' && !seen.has(sentence);
                seen.add(sentence);
                return isNew;
            })
            .join('')
            .replace(/\s+/gu, ' ')
            .trim())
        .filter((sense) => sense !== '');
};

// character → its senses, in the order of the book. An entry that gives only a
// sound has none and is left out.
export const parseKangxi = (text) => {
    const sensesByChar = new Map();
    for (const line of text.replace(/^\uFEFF/u, '').split(/\r?\n/u)) {
        const { char, text: entry } = LINE.exec(line)?.groups ?? {};
        const senses = char === undefined ? [] : listSenses(entry);
        if (senses.length > 0) {
            sensesByChar.set(char, senses);
        }
    }
    return sensesByChar;
};

// 「同懶」, 「俗盲字」, 「籀文敗字」, 「魙字之譌」, 「與苑同」.
const SAME_CHARACTER = /^(?:同(?<a>.)|與(?<b>.)同|(?:古文|籀文|俗|古|卽)(?<c>.)字|(?<d>.)(?:本字|俗字|古字|字之譌))$/u;

// The character `senses` only say this one is another form of; null when they
// say anything else.
export const findSameCharacter = (senses) => {
    const sentences = senses.length === 1 ? senses[0].split('。').filter((sentence) => sentence !== '') : [];
    const [first = '', ...rest] = sentences.map((sentence) => sentence.replace(/《[^》]*》/gu, '').trim());
    const { a, b, c, d } = SAME_CHARACTER.exec(first)?.groups ?? {};
    return rest.length === 0 ? a ?? b ?? c ?? d ?? null : null;
};
