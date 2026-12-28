// =============================================================================
// tool/dictionary/lib/extra_chars.mjs
//
// The characters neither the Taiwan reading map nor its variant map has:
// variant ones (着, 衆, 说) and rare ones (搲). data/extra_chars.tsv holds, for
// each, a reading and the standard characters it stands for, so a reader page
// can annotate it (reading-map/build_extra_maps.mjs) and the 繁 packs can
// explain it (extra_char_words.mjs). update_extra_chars.mjs writes the file.
//
// WHERE A STANDARD CHARACTER COMES FROM, the first that names one the reading
// map reads:
//   1. OWN_STANDARDS, the old print forms no source below has;
//   2. Unicode's canonical equivalents (the compatibility ideographs);
//   3. OpenCC: Taiwan's, Japan's and the simplified forms;
//   4. Unihan: kTraditionalVariant, then kZVariant, kSemanticVariant and
//      kSpecializedSemanticVariant;
//   5. 《康熙字典》, an entry that starts with 「同某」 or 「古文某字」;
//   6. Unihan's English gloss, one that starts 「(same as 某)」.
// From kZVariant on they also link characters that only overlap in meaning, so
// there a pair counts only when the two share a reading, or when no source
// reads the character (㐂, for 喜). An entry of 《康熙字典》 that says nothing but
// 「同某」 needs no shared reading: there is nothing else to explain it by.
// A character named that way can be a variant itself (𣐈 → 枾 → 柿); it leads to
// the standard ones of that one.
//
// THE READING: a variant has its standard character's. Any other has 全字庫's;
// where 全字庫 gives several, the one Unihan names for Taiwan, else the first.
// =============================================================================
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const EXTRA_CHARS_PATH = resolve(dirname(fileURLToPath(import.meta.url)), '../data/extra_chars.tsv');

export const OWN_STANDARDS = new Map(Object.entries({
    嬾: '懶', 尙: '尚', 淸: '清', 飮: '飲', 顚: '顛', 㑹: '會', 磗: '磚', 蘓: '蘇', 貎: '貌', 撡: '操',
    桒: '桑', 潄: '漱', 爕: '燮', 牐: '閘', 獘: '弊斃', 糭: '粽', 痩: '瘦', 曁: '暨', 狥: '徇', 鎭: '鎮',
    頽: '頹', 穨: '頹', 劔: '劍', 廰: '廳', 煕: '熙', 冝: '宜', 冦: '寇', 凖: '準', 敂: '叩', 曵: '曳', 槗: '橋',
    濳: '潛', 灮: '光', 疉: '疊', 痐: '蛔', 祘: '算', 鐡: '鐵', 巓: '巔', 幚: '幫', 葠: '蔘', 椉: '乘', 𤣥: '玄', 呡: '抿吻', 儛: '舞', 饀: '餡',
    緖: '緒', 愼: '慎', 塡: '填', 擧: '舉', 譭: '毀', 藁: '稿', 欎: '鬱',
}));

// Pairs a source lists for characters a book uses in a sense of their own (丼飯,
// 疍家, 臨朐, 莜麥, 一垧地, the element 鿭, and names of places), or that the
// older dictionaries confuse.
const UNRELATED = new Set('丼疍朐莜埇禂㥃偒嶎㧃卟敡俆咁垧挅挆沵煿鿭鉨鞒鳑呣箣鄥洇樘');

const COLUMNS = ['char', 'zhuyin', 'pinyin', 'mainlandPinyin', 'standards', 'english'];
export const EXTRA_CHARS_HEADER = `# ${COLUMNS.join('\t')}`;

const unique = (list) => [...new Set(list)];
const sharesReading = (charReadings, standardReadings) => charReadings.length === 0
    || charReadings.some((reading) => standardReadings.includes(reading));

// `readings` and `variants` are the two Taiwan maps (character → reading,
// character → standard characters). Every source is a function of a character:
// `listReadings` 全字庫's 注音, `findTaiwanReading` Unihan's, and `sources`
// lists `listChars`, the characters it names, and `isLoose`. Returns character →
// { zhuyin, standards } for each of `chars` that gets either.
export const selectExtraChars = ({
    chars, readings, variants, listReadings, findTaiwanReading, sources,
}) => {
    // The standards of the passes before (below).
    let foundStandards = new Map();
    const listKnownStandards = (char) => (readings.has(char)
        ? [char]
        : (variants.get(char) ?? foundStandards.get(char) ?? []).filter((each) => readings.has(each)));
    const listOwnReadings = (char) => {
        const all = listReadings(char);
        return all.length > 0 ? all : [findTaiwanReading(char)].filter((reading) => reading !== null);
    };
    const listNamedStandards = (char) => {
        if (UNRELATED.has(char)) {
            return [];
        }
        for (const { listChars, isLoose } of sources) {
            const standards = unique(listChars(char).filter((each) => each !== char).flatMap(listKnownStandards))
                .filter((each) => !isLoose
                    || sharesReading(listOwnReadings(char), [readings.get(each), ...listReadings(each)]));
            if (standards.length > 0) {
                return standards;
            }
        }
        return [];
    };
    // A compatibility ideograph is the character it is equivalent to, also when
    // that one is no standard character itself.
    const listStandards = (char) => {
        const equivalent = char.normalize('NFC');
        if (equivalent === char) {
            return listNamedStandards(char);
        }
        const known = listKnownStandards(equivalent);
        return [known, listNamedStandards(equivalent), [equivalent]].find((standards) => standards.length > 0);
    };
    const findReading = (char) => {
        const all = listReadings(char);
        const taiwan = findTaiwanReading(char);
        return all.length === 0 || all.includes(taiwan) ? taiwan : all[0];
    };
    const pending = new Set(chars.filter((char) => !readings.has(char) && !variants.has(char)));
    const selected = new Map();
    // Again for as long as a pass finds a standard character for one more.
    let isDone = false;
    while (!isDone) {
        const pendingCount = pending.size;
        for (const char of pending) {
            const standards = listStandards(char);
            const zhuyin = readings.get(standards[0]) ?? findReading(standards[0] ?? char);
            if (zhuyin !== null) {
                selected.set(char, { zhuyin, standards });
            }
            if (standards.length > 0) {
                pending.delete(char);
            }
        }
        foundStandards = new Map([...selected].filter(([, { standards }]) => standards.length > 0)
            .map(([char, { standards }]) => [char, standards]));
        isDone = pending.size === pendingCount;
    }
    return selected;
};

export const emitExtraChars = (rows) => `${[
    EXTRA_CHARS_HEADER,
    ...rows.map((row) => [
        row.char, row.zhuyin, row.pinyin, row.mainlandPinyin, row.standards.join(''), row.english,
    ].join('\t')),
].join('\n')}\n`;

export const parseExtraChars = (text) => {
    const [header, ...lines] = text.split('\n').filter((line) => line !== '');
    if (header !== EXTRA_CHARS_HEADER) {
        throw new Error(`extra_chars.tsv: unexpected header "${header}"`);
    }
    return lines.map((line) => {
        const cells = line.split('\t');
        if (cells.length !== COLUMNS.length) {
            throw new Error(`extra_chars.tsv: ${cells.length} cells, expected ${COLUMNS.length}: "${line}"`);
        }
        const [char, zhuyin, pinyin, mainlandPinyin, standards, english] = cells;
        return { char, zhuyin, pinyin, mainlandPinyin, standards: [...standards], english };
    });
};
