// =============================================================================
// tool/dictionary/lib/kangxi.mjs
//
// 《康熙字典》 (1716, public domain) as a source for the rare characters no other
// source of the 繁 packs explains.
//
// One line of the text is `<character>\t\t《康熙字典》〈…〉【…】頁78第03 <text>`.
// Of that text a sense keeps what the character means:
//   • the page, the list of old forms (〔古文〕) and the later corrections
//     (考證) are left out;
//   • so is a clause that only gives the sound (奚結切，音頁): the entry shows a
//     reading of its own;
//   • so is one that points to another entry (註詳鹿部八畫), or only names
//     another way to write the character (或作某), when the entry says more, or
//     where the editors discuss the character (按…);
//   • an older dictionary's name is dropped before what it says (【說文】侮也。),
//     and a clause that discusses such a dictionary (按【集韻】作某) is left out
//     with the rest of its sentence. A work that is quoted keeps its name
//     (《荀子·正名篇》);
//   • a sentence that says the same as an earlier one is left out;
//   • 「　又」 starts the next sense.
// The file marks each 。 with U+EAB1, and holds a private character, or a
// description in 〈〉, where Unicode has none; a sentence with one of those can't
// be shown. Nor can the notes its modern editors left, which have Latin letters
// or simplified characters.
// =============================================================================
const LINE = /^(?<char>[^\t〈])\t+\s*《康熙字典》.*?頁\s*\d+第\d+(?<text>.*)$/u;
const OLD_FORMS = /^\s*〔古文〕：[^【。\u3000]*。?/u;
const CORRECTIONS = /\s*考證：.*$/u;
const SENSE_BREAK = /\u3000又/u;
const STOP_MARK = /\uEAB1/gu;

// What the title of an older dictionary holds: 【五音集韻】, 【爾雅·釋草】.
const DICTIONARY_WORDS = [
    '韻', '說文', '玉篇', '字彙', '多彙', '篇海', '海篇', '川篇', '類篇', '龍龕', '直音', '五音', '玉鏡', '金鏡',
    '六書', '正字通', '正譌', '字典', '字書', '字林', '字統', '字略', '字鑑', '字苑', '餘文', '奚韻', '爾雅', '廣雅',
    '博雅', '埤雅', '埤蒼', '類編', '五經文字', '九經字樣', '古音獵要', '釋名', '急就篇', '三蒼', '倉頡篇', '佩觿', '佩觽', '轉注古音', '轉註古音', '干祿',
].join('|');
const DICTIONARY_NAME = `【(?:[^】]*(?:${DICTIONARY_WORDS})[^】]*|(?:揚子·?)?方言[^】]*)】`;
const LEADING_DICTIONARIES = new RegExp(`^(又?)(?:${DICTIONARY_NAME})+`, 'u');
const DICTIONARY_MENTION = new RegExp(
    `${DICTIONARY_NAME}|(?:集|廣|正|唐|增)韻|韻會|說文|玉篇|字彙|類篇|正字通|篇海|海篇|龍龕|直音|五音|等韻`, 'u',
);
// What a commentary says of the text quoted before it, not a work.
const COMMENTARIES = /【(註|疏|傳|箋|釋文|.{0,3}[註曰])】/gu;
// Old scripts: 「【籀文】塵字」.
const NESTED_NAME = /【【([^】]*)】([^】]*)】/gu;
const SCRIPTS = /【(籀文|古文|篆文|俗)】/gu;
const BOOK_NAMES = /【([^】]*)】/gu;

// 「奚結切」, 「音頁」, 「去聲」, 「添去聲」, 「讀若某」, 「叶某某切」, 「義同」.
const SOUND_CLAUSE = /^(?:又|或|亦|𠀤)*(?:【[^】]*】)?(?:.{0,3}(?:.{2}切)+|音.{1,4}|.{0,2}[平上去入]聲|讀[若如].{1,3}|叶.{1,8}|(?:音?義)?𠀤?同(?:上)?|義)$/u;
// Where another character is in the book (「註詳鹿部八畫」), and what the editors
// of the file changed (「𠖜字原从宀」).
const POINTER = /^(?:又|別|互|註|並|亦|說|俱|𠀤|餘|字|此字)*(?:詳|見(?:【|上|下|前|後|釋|.{0,10}[註畫部碑𥓓集錄書經論傳典篇]$))|字原[从作]|^.字从.作.$|今[改攺]正$/u;
// 「見乾坤鑿度」, a sentence that only names a work.
const TITLE_POINTER = /^(?:又|字)?見(?!.*[也者貌]$).{2,}$/u;
// Where the editors discuss the character itself (「按音義與詉同。分…爲二，非」).
const DISCUSSION = /^(?:今|又|謹)?按(?!也)|此字|疑卽|疑是/u;
const SPELLING = /^(?:又|或|亦|本|通|俗|省|籀|篆|古|隸|今|一|譌|別|正|書|經[典傳史]|文)*作.{1,3}(?:，.{0,2}[非同誤])?$/u;
const UNSHOWN = /[\p{Co}〈〉A-Za-zÀ-ɏ]|中华|龙龛|读音|避讳|换/u;

// The clauses of a sentence, each with the mark that follows it.
const listClauses = (sentence) => sentence.match(/[^，、；：。]+[，、；：。]?/gu) ?? [];
const trimMark = (clause) => clause.replace(/[，、；：。]$/u, '').trim();

const removeAsides = (sentence) => {
    const kept = [];
    const clauses = listClauses(sentence
        .replace(/^[𠀤◎〇○\s]+/u, '')
        .replace(LEADING_DICTIONARIES, '$1')
        .replace(/^按卽?(?=.字之譌)/u, ''));
    if (clauses.length === 1 && TITLE_POINTER.test(trimMark(clauses[0]))) {
        return '';
    }
    for (const clause of clauses) {
        const text = trimMark(clause.replace(LEADING_DICTIONARIES, '$1'));
        if (DICTIONARY_MENTION.test(text) || DISCUSSION.test(text)) {
            break;
        }
        if (text !== '' && !SOUND_CLAUSE.test(text) && !POINTER.test(text)) {
            kept.push(clause.replace(LEADING_DICTIONARIES, '$1'));
        }
    }
    return kept.length === 0 ? '' : `${kept.join('').replace(/[，、；：。]$/u, '')}。`;
};

const isPaired = (sentence) => ['【】', '《》', '〔〕', '（）', '「」']
    .every(([open, close]) => sentence.split(open).length === sentence.split(close).length);

const toShownSentence = (sentence) => sentence
    .replace(COMMENTARIES, '〔$1〕')
    .replace(SCRIPTS, '$1')
    .replace(BOOK_NAMES, '《$1》')
    .replace(/[◎〇○]/gu, '')
    .replace(/^𠀤+/u, '');

const listSenses = (text) => {
    const seen = new Set();
    const senses = text
        .replace(STOP_MARK, '')
        .replace(/《/gu, '【')
        .replace(/》/gu, '】')
        .replace(NESTED_NAME, '【$1$2】')
        .replace(OLD_FORMS, '')
        .replace(CORRECTIONS, '')
        .split(SENSE_BREAK)
        .map((part) => part
            .trim()
            .split(/(?<=。)/u)
            .filter((sentence) => !UNSHOWN.test(sentence) && isPaired(sentence))
            .map(removeAsides)
            .map(toShownSentence)
            .filter(isPaired)
            .filter((sentence) => {
                const isNew = !/^[又亦或]?。?$/u.test(sentence) && !seen.has(sentence);
                seen.add(sentence);
                return isNew;
            }));
    const isSpelling = (sentence) => SPELLING.test(sentence.replace(/。$/u, ''));
    const hasMeaning = senses.flat().some((sentence) => !isSpelling(sentence));
    return senses
        .map((sentences) => sentences
            .filter((sentence) => !hasMeaning || !isSpelling(sentence))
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

// 「同懶」, 「俗盲字」, 「籀文敗字」, 「魙字之譌」, 「與苑同」, 「牢古作𡘠」; 「或作瞑」 only in an
// entry that says nothing else.
const SAME_CHARACTER = /^(?:同(?<a>.)|與(?<b>.)同|(?:古文|籀文|俗|古|卽|同)(?<c>.)字|(?<d>.)(?:本字|俗字|古字|古文|字之譌|[古籀亦俗]作.))$/u;
const OTHER_SPELLING = /^[或亦本通今俗正]作(.)$/u;

// The character an entry starts by calling this one another form of, null when
// it names none; `isWhole` when the entry says nothing else.
export const findCharacterNamedByEntry = (senses) => {
    const sentences = senses.join('').split('。')
        .map((sentence) => sentence.replace(/《[^》]*》/gu, '').trim())
        .filter((sentence) => sentence !== '');
    const [first = ''] = sentences;
    const isWhole = sentences.length === 1;
    const { a, b, c, d } = SAME_CHARACTER.exec(first)?.groups ?? {};
    const char = a ?? b ?? c ?? d ?? (isWhole ? OTHER_SPELLING.exec(first)?.[1] : undefined);
    return char === undefined ? null : { char, isWhole };
};
