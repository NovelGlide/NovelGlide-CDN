#!/usr/bin/env node
// =============================================================================
// tool/dictionary/reading-map/build_taiwan_word_readings.mjs
//
// Generates the TAIWAN word readings (taiwan_word_readings.txt): the words of
// 教育部《重編國語辭典修訂本》 that taiwan_reading_map.txt doesn't list and that it
// or the context rules can read another way than the dictionary, so that a page reads 嘮嘮叨叨 as the
// dictionary does (ㄌㄠˊ ˙ㄌㄠ ㄉㄠ ㄉㄠ), not character by character. Run ON DEMAND,
// again whenever the map, the context rules or 重編本 changes.
//
// USAGE: node tool/dictionary/reading-map/build_taiwan_word_readings.mjs --data <dir> [--out <dir>]
// `--data` is the consumer's folder with its current taiwan_reading_map.txt and
// taiwan_context_rules.txt. The file is written to `--out`, default: next to
// this script. Run `npm ci` in tool/dictionary first.
//
// WHY A SECOND FILE: a consumer cuts the text into the words of the map, and the
// dictionary packs split headwords by the same words. 重編本's ~107,000 other
// words are left out of the map so that archaic ones don't change how modern
// text is cut. This file never cuts text: a consumer looks up neighbouring
// words, already cut, that together make one of these.
//
// OUTPUT FORMAT (a build INPUT for a consumer), as the map's word lines:
//   <word>\t<本調>
// A word 重編本 gives several readings gets the one closest to the map's.
//
// LICENSE: as taiwan_reading_map.txt (see build_taiwan_reading_map.mjs): 創用CC
// 姓名標示-禁止改作 3.0 臺灣 (CC BY-ND 3.0 TW), format conversion only.
// =============================================================================
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolveOutDir } from '../lib/out_dir.mjs';
import { splitChineseWord } from '../lib/word_splitters.mjs';
import {
    IDIOM_BIAN_MARKER, isAllHan, normalizeReading, readRevisedRows, syllableCount,
} from './build_taiwan_reading_map.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const OUT_FILE = 'taiwan_word_readings.txt';
const DATA_FLAG = '--data';
const MAP_FILE = 'taiwan_reading_map.txt';
const RULES_FILE = 'taiwan_context_rules.txt';

// The longest word a consumer looks up, as in the reading map.
const MAX_WORD_LEN = 8;

// Outside these bounds the columns, the map or this script broke (the
// 2026-09-29 release gives about 9,000).
const MIN_WORDS = 5000;
const MAX_WORDS = 30000;

// Words left out, because in running text these characters are nearly always
// something else side by side: 的是 is 「的」 and 「是」, not ㄉㄧˊ ㄕˋ; 一聽 is
// "on hearing", not ㄧ ㄊㄧㄥˋ. Curated by the maintainer from where the words
// turn up in 4.8 million characters of public-domain books. The words with
// 東西 are here because the map pins 東西 to ˙ㄒㄧ (its WORD_OVERRIDES).
export const CHANCE_WORDS = new Set(`
一了 一分 一泡 一得 一著 一會 一落 一應 一聽 丁丁 丁當 了不成 了亮 了得了 了鳥 二乘 人樣 八相
丈人行 三更 三場 三傳 上分 上供 上知 上都 下作 下得 下都 下種 久要 兀的不 土行 土作 大分 大古
大都來 大喝 大著 大廟 女角 子口 子代 子婦 子都 小价 小行 小將 已還 干與 才分 才調 不什 不勾 不付得
不可為 不供 不的 不阿 不省 不重 不倒 不能為 不殺 不處 不給 不著人 不著要 不著家 不著意 不當人 不數
不還 中用錢 中吃 中行 中的 中將 中都 中調 中藏 五百 五車 內傳 內難 公了 分相 分得 反反 天中 天將
天都 少子 少像 巴著 心傳 手作 月給 木作 比比 比至 水宿 水都 牛子 王天下 王長 以還 出事情 半會 占人
占身 占驗 去得 只教 可不好 四行 四相 失地 失重 打仔 打哩 未省 正傳 玉倒 生地 白教 白著 共相 再不
吃子 合刻 名都 地分 多分 多得 好口 好利 好東西 好是 好問 好麼 好謀 安帖 安著 曲道 有奇 有量 有間
次著 死當 米湯 老老 老相 自了 自好 自見 行子 伯圖 別將 把把 把場 更深 求子 沒了 沒下 沒水 沒地
沒後 沒得 沒亂 沒藥 狂且 見在 見幾 見意 見錢 角角 角里 車人 那步 那借 那動 些個 使長 來來 來得
供客 兒化 兒母 兒拜 兒家 兒息 兩都 刮著 到得 刻著 卷卷 命分 和墨 和麵 官罷 府會 忽的 怕不 怕是
明了 東觀 林子 油香 泥子 玩好 的士 的決 的見 的些 的的 的知 的信 的是 的然 的實 的歷 的盧 空空兒
花相 花都 長毛 長車 阿好 雨人 便安 便教 便應 保保 卻少 咬咬 哈拉 後重 後燕 後藏 挑花 施為 為公
為我 為間 甚麼東西 相人 省見 看風 約從 紅女 若還 苦地 苦相 要切 要市 要服 要時 要勒 要買 要離 面分
風調 飛地 飛將 倒把 倒替 倒熟 倒熟話 倒斷 家行 家相 家將 家給 家種 家數 差肩 差錢 書子 書傳 海地
海行 海都 校點 珠還 破的 能為 配稱 除地 骨相 做朝 唼唼 國子 密地 將門 將為 將相 將校 將帶 得人心 得令
從女 從母 從刑 從法 啟處 淺淺 細兒 莫得 莫當 部將 部從 都大 都中 都來 都保 都管 都講 勞來 喝參
報稱 就中 就和 就得 幾頓 惡子 惡相 惡惡 散地 曾點 棣華 無那 程子 結了 著人 著用 著肉 著甚 著風
著道 著數 著論 買東西 閒地 閒行 閒閒 閒道 間出 間有 間行 嗎呢 塞耳 塞聲 幹了 會得 業相 準的 溜溜
滅相 煤都 當行 當來 當當 萬幾 落了 補還 話把 過甚 道分 實相 摸著 種玉 種生 種花 膀子 語兒 說不是
說和 說處 輕車 鳳占 麼子 數四 樂人 熱和 罷散 請受 請給 賢從 質的 鋪的 鋪馬 駕長 魆地 縣分 親房
頭一 頭正 頭先 頭當 嚇嚇 應力 縮縮 縱縱 總得 聲子 還都 黏著 黏糊 轉子 轉來 闖將 雜著 懷子 難住了
願行 屬文 屬令 轟的 廳子
`.split(/\s+/).filter((word) => word !== ''));

// Two characters that start with one of these are nearly always the end of one
// word and the start of the next (說了|話, 拿著|水), and the context rules are
// written for them. Such a pair is listed only when it reads wrong by itself.
const PARTICLE_PAIR = /^[了得著地子底].$/u;

// The pairs that are usually the word after all, from the same books.
const PARTICLE_PAIR_WORDS = new Set(`
了債 了願 子代 子姪 子建 子規 子婦 子路 子嬰 子職 得令 得所 得空 得計 得缺 得竅 著己 著惱
著棋 著意 著慌 著緊 著錄
`.split(/\s+/).filter((word) => word !== ''));

export const parseReadingMap = (text) => new Map(text
    .split('\n')
    .filter((line) => line !== '' && !line.startsWith('#'))
    .map((line) => line.split('\t').slice(0, 2)));

// The consumer's rules for a word whose reading depends on the text around it,
// in its own format: <word>\t<before>\t<after>\t<reading of the last characters>,
// two regular expressions, the first rule that holds, "-" for the map's reading.
export const parseContextRules = (text) => Map.groupBy(text
    .split('\n')
    .filter((line) => line !== '' && !line.startsWith('#'))
    .map((line) => {
        const [word, before, after, reading] = line.split('\t');
        return {
            word,
            before: new RegExp(`(?:${before})$`, 'u'),
            after: new RegExp(`^(?:${after})`, 'u'),
            syllables: reading === '-' ? [] : reading.split(' '),
            // Characters worth trying next to a word: those the patterns name,
            // and two for the patterns that name what must not stand there.
            neighbours: ['。', '龘', ...`${before}${after}`.match(/\p{Script=Han}/gu) ?? []],
        };
    }), (rule) => rule.word);

// `syllables` with the last ones replaced by those of `rule`.
const applyRule = (syllables, rule) => [
    ...syllables.slice(0, syllables.length - rule.syllables.length), ...rule.syllables,
];

// The readings the map and the rules can give `part` in a text that has
// `before` and `after` around it and anything beyond them. The first is the one
// it gets when nothing else stands there.
const listPartReadings = (part, before, after, { readingMap, rulesByWord }) => {
    const mapSyllables = (readingMap.get(part) ?? '').split(' ');
    const rules = rulesByWord.get(part) ?? [];
    const ruleAlone = rules.find((rule) => rule.before.test(`。${before}`) && rule.after.test(`${after}。`));
    const readings = ruleAlone ? [applyRule(mapSyllables, ruleAlone)] : [mapSyllables];
    for (const rule of rules) {
        const fitsBefore = (neighbour) => rule.before.test(`${neighbour}${before}`);
        const fitsAfter = (neighbour) => rule.after.test(`${after}${neighbour}`);
        // Beyond an edge of the word any text can stand, longer than one character too.
        const canFit = (before === '' || rule.neighbours.some(fitsBefore))
            && (after === '' || rule.neighbours.some(fitsAfter));
        if (canFit) {
            readings.push(applyRule(mapSyllables, rule));
        }
        if (rule.neighbours.every(fitsBefore) && rule.neighbours.every(fitsAfter)) {
            return readings;
        }
    }
    return [...readings, mapSyllables];
};

// The matched words of `word`, each with the readings it can get.
const readParts = (word, sources) => {
    let start = 0;
    return splitChineseWord(sources.mapWords, word).map((part) => {
        const before = word.slice(0, start);
        start += part.length;
        return { part, readings: listPartReadings(part, before, word.slice(start), sources) };
    });
};

// The syllables the consumer can give each character of `parts` (readParts),
// first the one it gets with nothing around them, with `chosen`: neighbouring words that together make one of
// its words take its reading, the longest first.
const listSyllableOptions = (parts, chosen) => {
    const options = [];
    let start = 0;
    while (start < parts.length) {
        let end = parts.length;
        const join = () => parts.slice(start, end).map(({ part }) => part).join('');
        while (end > start + 1 && !chosen.has(join())) {
            end -= 1;
        }
        const readings = end > start + 1 ? [chosen.get(join()).split(' ')] : parts[start].readings;
        options.push(...readings[0].map((_, index) => readings.map((syllables) => syllables[index])));
        start = end;
    }
    return options;
};

// The citation reading of a 重編本 注音 cell; the read-aloud form behind
// 「（變）」 and other notes in parentheses are dropped.
const toCitationReading = (cell) => normalizeReading(String(cell ?? '')
    .split(IDIOM_BIAN_MARKER)[0]
    .replace(/_x000[dD]_/g, '')
    .replace(/[（(].*?[）)]/g, ''));

// Parses 重編 rows (raw array-of-arrays incl. header) into word → its readings,
// in the order of the source. A reading that isn't one syllable a character
// (兒化: ㄏㄨㄛˇㄦ) can't be laid over the characters and is left out.
export const parseRevisedWordReadings = (rows) => {
    const header = rows[0];
    const findColumn = (name) => {
        const index = header.indexOf(name);
        if (index < 0) {
            throw new Error(`重編 column not found: "${name}" (header drift — headers: ${JSON.stringify(header)})`);
        }
        return index;
    };
    const wordColumn = findColumn('字詞名');
    const readingColumn = findColumn('注音一式');

    const readingsByWord = new Map();
    for (const row of rows.slice(1)) {
        const word = String(row[wordColumn] ?? '');
        const reading = toCitationReading(row[readingColumn]);
        if (isAllHan(word) && word.length > 1 && word.length <= MAX_WORD_LEN && syllableCount(reading) === word.length) {
            readingsByWord.set(word, [...readingsByWord.get(word) ?? [], reading]);
        }
    }
    return readingsByWord;
};

const countDifferences = (reading, options) => reading
    .split(' ')
    .filter((syllable, index) => syllable !== options[index][0])
    .length;

// Whether the rules decide the reading of `word` in a text: it has several
// (差人, ㄔㄞ or ㄔㄚˋ), or it is a pair that is usually no word.
const isLeftToRules = (word, readings) => readings.length > 1
    || (PARTICLE_PAIR.test(word) && !PARTICLE_PAIR_WORDS.has(word));

// Whether the consumer reads `word` right: with nothing around it when the
// rules decide, and in any text otherwise.
const isReadRight = (word, readings, options) => (isLeftToRules(word, readings)
    ? readings.some((reading) => countDifferences(reading, options) === 0)
    : options.every((syllables, index) => syllables.every((syllable) => syllable === readings[0].split(' ')[index])));

// The one of `readings` with the fewest syllables that differ from those of the
// word with nothing around it.
const pickClosest = (readings, options) => readings
    .toSorted((a, b) => countDifferences(a, options) - countDifferences(b, options))[0];

// The words `readingMap` (parseReadingMap) lacks and that its own words and
// `rulesByWord` (parseContextRules) read wrong in some text, each with its
// reading: 罷官 is right by itself, but a rule reads 罷 another way after 他. A
// word that is only wrong because it holds one of them (獨守空房, read with
// 空房) is one of them too, so the words are read again until no word is added.
export const listWordReadings = ({ readingsByWord, readingMap, rulesByWord = new Map() }) => {
    const sources = { readingMap, mapWords: new Set(readingMap.keys()), rulesByWord };
    const candidates = [...readingsByWord]
        .filter(([word]) => !readingMap.has(word) && !CHANCE_WORDS.has(word))
        .map(([word, readings]) => ({ word, readings, parts: readParts(word, sources) }));
    const chosen = new Map();
    let added;
    do {
        added = candidates
            .filter(({ word }) => !chosen.has(word))
            .map(({ word, readings, parts }) => ({ word, readings, options: listSyllableOptions(parts, chosen) }))
            .filter(({ word, readings, options }) => !isReadRight(word, readings, options));
        added.forEach(({ word, readings, options }) => chosen.set(word, pickClosest(readings, options)));
    } while (added.length > 0);
    return chosen;
};

export const emitWordReadingsText = (readingByWord, meta) => {
    const lines = [
        '# NovelGlide Taiwan word readings: words taiwan_reading_map.txt does not list and can read another way.',
        '# DERIVED FROM 教育部《重編國語辭典修訂本》;',
        '# 中華民國教育部 (Ministry of Education, R.O.C.), 創用CC 姓名標示-禁止改作 3.0 臺灣 (CC BY-ND 3.0 TW).',
        '# Readings reproduced VERBATIM (format conversion only, per 教育部 使用說明 §一(四)); not modified.',
        `#   重編 https://dict.revised.moe.edu.tw/ (檔 ${meta.file})`,
        `# Generated by NovelGlide's reading-map generator (kept outside this repo) on ${meta.stamp}`,
        '# Format: <word>\\t<本調>  (per-char, single ASCII space; 輕聲 = leading ˙).',
        '# These words never cut the text: neighbouring words of the map that together make one take its reading.',
        `# ${readingByWord.size} words.`,
    ];
    for (const word of [...readingByWord.keys()].sort()) {
        lines.push(`${word}\t${readingByWord.get(word)}`);
    }
    return `${lines.join('\n')}\n`;
};

// Splits `--data <dir>` from the arguments resolveOutDir reads.
const takeDataDir = (argv) => {
    const at = argv.indexOf(DATA_FLAG);
    if (at < 0 || argv[at + 1] === undefined || argv[at + 1].startsWith('--')) {
        throw new Error(`usage: ${DATA_FLAG} <dir with ${MAP_FILE} and ${RULES_FILE}> [--out <dir>]`);
    }
    return { dataDir: resolve(argv[at + 1]), rest: argv.toSpliced(at, 2) };
};

const main = async () => {
    const { dataDir, rest } = takeDataDir(process.argv);
    const outPath = resolve(resolveOutDir(rest, SCRIPT_DIR), OUT_FILE);
    const { file, rows } = await readRevisedRows();
    const readingByWord = listWordReadings({
        readingsByWord: parseRevisedWordReadings(rows),
        readingMap: parseReadingMap(readFileSync(resolve(dataDir, MAP_FILE), 'utf8')),
        rulesByWord: parseContextRules(readFileSync(resolve(dataDir, RULES_FILE), 'utf8')),
    });
    if (readingByWord.size < MIN_WORDS || readingByWord.size > MAX_WORDS) {
        throw new Error(`${readingByWord.size} words, expected ${MIN_WORDS} to ${MAX_WORDS} — the map or the 重編 columns likely changed`);
    }

    // Atomic emit: a sibling .tmp, then rename.
    const tmp = `${outPath}.tmp`;
    writeFileSync(tmp, emitWordReadingsText(readingByWord, {
        file, stamp: new Date().toISOString().slice(0, 10),
    }));
    renameSync(tmp, outPath);
    console.error(`wrote ${outPath} (${readingByWord.size} words)`);
};

// Run only as a CLI, not when imported by tests.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((e) => { console.error(e); process.exit(1); });
}
