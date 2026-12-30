#!/usr/bin/env node
// =============================================================================
// tool/dictionary/reading-map/build_reading_map.mjs
//
// Generates the traditional-native Chinese reading map (zhuyin_reading_map.txt)
// — the data behind a consumer's pinyin reading engine. The dictionary pack build
// runs it (lib/reading_maps.mjs); it also runs by itself.
//
// USAGE: node tool/dictionary/reading-map/build_reading_map.mjs [--out <dir>]
// The map is written to <dir>, default: next to this script. Run `npm ci` in
// tool/dictionary first.
//
// WHY: pinyin-pro's polyphonic (破音字) dictionary is SIMPLIFIED-keyed, so on
// TRADITIONAL books multi-character polyphonic words read wrong (銀行→xíng not
// háng, 音樂→lè not yuè, …). CC-CEDICT IS keyed on the traditional surface with
// correct WORD-level readings, so we derive a compact reading map from it and
// segment in JS (forward-maximum-matching) at runtime.
//
// OUTPUT FORMAT (a build INPUT for a consumer):
//   <surface>\t<numbered-pinyin>            one entry per line
// Numbered pinyin is CANONICAL: lowercase, ü (never u:/v), neutral tone = 5,
// space-separated, exactly one syllable per Han character. Single-character
// lines are the per-character DEFAULTS; multi-character lines are the words.
// A word of two characters is kept also where the defaults read it right: the
// consumer cuts the text by the longest word from the left, so without 前面 it
// cuts 前面的 into 前 and 面的 (a taxi). What the text around a word decides is in
// data/pinyin_context_rules.txt.
//
// LICENSE: the emitted map is DERIVED from CC-CEDICT (CC BY-SA 4.0); the
// share-alike obligation carries to the derived file (header stamps it). The
// per-character defaults are resolved with pinyin-pro (MIT) at build time, so a
// consumer needs no pinyin-pro at runtime.
// =============================================================================
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { pinyin } from 'pinyin-pro';

import { resolveOutDir } from '../lib/out_dir.mjs';
import { splitChineseWord } from '../lib/word_splitters.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = execFileSync('git', ['-C', SCRIPT_DIR, 'rev-parse', '--show-toplevel'])
    .toString()
    .trim();

const CEDICT_URL = 'https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz';
const CEDICT_CACHE = resolve(REPO_ROOT, '.build/dictionary/cc_cedict/cedict.txt');
const OUT_FILE = 'zhuyin_reading_map.txt';

// Han = the BMP ranges a consumer treats as Han (/[㐀-鿿豈-﫿]/). Astral Han
// (Ext-B+) is excluded on BOTH sides so the runtime's UTF-16-code-unit
// advance stays index-aligned.
const HAN_CHAR = /^[㐀-鿿豈-﫿]$/;

// Longest map key (in characters). Disambiguating words are almost all ≤4 Han;
// capping keeps the runtime FMM probe window small and bounds maxLen.
const MAX_WORD_LEN = 8;

// pinyin-pro's reading of a character by itself is that of the character's name
// (了 liǎo) or a rare one. These are the readings it has in running text when no
// word and no rule of data/pinyin_context_rules.txt says otherwise. Each is a
// reading CC-CEDICT lists for that character. A Traditional character stands for its
// Simplified one only where both are listed.
export const CHAR_OVERRIDES = {
    了: 'le5', 只: 'zhi3', 著: 'zhe5', 為: 'wei2', 为: 'wei2', 還: 'hai2', 倒: 'dao4', 朝: 'zhao1', 供: 'gong1',
    率: 'shuai4', 處: 'chu4', 彈: 'tan2', 应: 'ying1', 幾: 'ji3', 差: 'cha4', 切: 'qie1', 調: 'tiao2', 乾: 'gan1',
    干: 'gan4', 缝: 'feng2', 哄: 'hong3', 载: 'zai4', 丧: 'sang1', 豁: 'huo4', 挣: 'zheng4', 掙: 'zheng4', 咽: 'yan1', 铺: 'pu1',
    曲: 'qu1', 闷: 'men4', 钻: 'zuan1', 咳: 'ke2', 撇: 'pie1', 劃: 'hua4', 划: 'hua2', 暈: 'yun1', 嘩: 'hua1',
    哗: 'hua1', 翹: 'qiao4', 瞭: 'liao3', 禪: 'chan2', 罷: 'ba5', 祇: 'zhi3', 镐: 'gao3', 於: 'yu2',
    嗎: 'ma5', 車: 'che1', 嚇: 'xia4', 搶: 'qiang3', 間: 'jian1', 麼: 'me5', 麽: 'me5', 倆: 'lia3', 麗: 'li4',
    徵: 'zheng1', 繫: 'ji4', 啦: 'la5', 哩: 'li5', 夹: 'jia1', 粘: 'zhan1', 輾: 'zhan3', 靚: 'liang4', 嘍: 'lou5', 剋: 'ke4',
};

// CC-CEDICT gives these words several readings, or one that only fits another
// use; this is the one running text has most. By the Traditional spelling, for
// both scripts; each is a reading CC-CEDICT lists for that word.
export const WORD_OVERRIDES = {
    當年: 'dang1 nian2', 為人: 'wei2 ren2', 教授: 'jiao4 shou4', 教學: 'jiao4 xue2', 結果: 'jie2 guo3', 結實: 'jie1 shi5',
    不了: 'bu4 liao3', 不是: 'bu4 shi4', 當時: 'dang1 shi2', 當晚: 'dang1 wan3', 當天: 'dang1 tian1', 當日: 'dang1 ri4',
    當夜: 'dang1 ye4', 當月: 'dang1 yue4', 當事: 'dang1 shi4', 當頭: 'dang1 tou2', 當當: 'dang1 dang1',
    定當: 'ding4 dang1', 精神: 'jing1 shen2', 土地: 'tu3 di4', 地下: 'di4 xia4', 下水: 'xia4 shui3', 把手: 'ba3 shou3',
    好吃: 'hao3 chi1', 好玩: 'hao3 wan2', 好事: 'hao3 shi4', 好處: 'hao3 chu5', 字號: 'zi4 hao4', 分子: 'fen1 zi3',
    高中: 'gao1 zhong1', 下場: 'xia4 chang3', 口音: 'kou3 yin1', 裁縫: 'cai2 feng5', 言語: 'yan2 yu3', 開通: 'kai1 tong1',
    個頭: 'ge4 tou2', 大王: 'da4 wang2', 小兒: 'xiao3 er2', 散落: 'san4 luo4', 下調: 'xia4 tiao2', 說道: 'shuo1 dao4',
    溫和: 'wen1 he2', 分量: 'fen4 liang5', 利害: 'li4 hai4', 空心: 'kong1 xin1', 重點: 'zhong4 dian3', 飲水: 'yin3 shui3',
    喪氣: 'sang4 qi4', 播種: 'bo1 zhong3', 轉向: 'zhuan3 xiang4', 轉頭: 'zhuan3 tou2', 轉車: 'zhuan3 che1',
    鋪面: 'pu4 mian4', 仁義: 'ren2 yi4', 盛裝: 'sheng4 zhuang1', 女人: 'nü3 ren2', 款式: 'kuan3 shi4', 劈柴: 'pi1 chai2',
    卷子: 'juan4 zi5', 冷戰: 'leng3 zhan4', 跟前: 'gen1 qian2', 失調: 'shi1 tiao2', 活路: 'huo2 lu4', 用錢: 'yong4 qian2',
    省事: 'sheng3 shi4', 疏散: 'shu1 san4', 私房: 'si1 fang2', 上色: 'shang4 se4', 乖乖: 'guai1 guai1',
    家傳: 'jia1 chuan2', 德行: 'de2 xing2', 悉數: 'xi1 shu4', 本色: 'ben3 se4', 澄清: 'cheng2 qing1', 看好: 'kan4 hao3',
    落空: 'luo4 kong1', 厚薄: 'hou4 bo2', 受累: 'shou4 lei4', 寫意: 'xie3 yi4', 舍下: 'she4 xia4', 得了: 'de2 le5',
    罷了: 'ba4 le5', 大汗: 'da4 han4', 拉手: 'la1 shou3', 摩挲: 'mo2 suo1', 老公: 'lao3 gong1', 不差: 'bu4 cha4',
    兩相: 'liang3 xiang1', 居處: 'ju1 chu4', 挑嘴: 'tiao1 zui3', 教會: 'jiao4 hui4', 發包: 'fa1 bao1', 粒子: 'li4 zi3',
    纖手: 'xian1 shou3', 迫降: 'po4 jiang4', 顫聲: 'chan4 sheng1', 年下: 'nian2 xia4',
    大都: 'da4 dou1', 禁用: 'jin4 yong4', 外傳: 'wai4 chuan2', 朝陽: 'zhao1 yang2', 標識: 'biao1 shi2',
    長毛: 'chang2 mao2', 咱家: 'zan2 jia1', 呱呱: 'gua1 gua1', 嘩啦: 'hua1 la1',
};

// Words left out, because in running text these characters are nearly always
// something else side by side: 這一面的 is 「面」 and 「的」, not a taxi, 走到了 is
// 「到」 and 「了」, not "at last". In both scripts.
export const CHANCE_WORDS = new Set(`
上載 上载 照得 都會 都会 正著 正着 地推 地接 地核 地積 地积 地調 地调 端的 把頭 把头 上相 性地 小女 到了 得直 大碼 大码 過得 过得 中的 人相 何為 何为 明了 的哥 的士 的姐 的款 的當 的当 引著
引着 找著 找着 倒把 倒替 倒弄 把兒 把儿 著數 着数 更深 上都 中都 合著 合着 著衣 着衣 著法 着法
著勁 着劲 著邊 着边 著床 着床 著筆 着笔 著棋 着棋 要著 要着 著花 着花 內傳 内传 後傳 后传 了局
了無 了无 了知 日沒 日没 都安 把子 水相 氣相 气相 海相 夫妻相 才分 花都 鹽都 盐都 信都 三都 新都
計都 计都 望都 魔都 准的 美的 破的 打的 尋的 寻的 面的 無寧 无宁 天和 地和 里弄 色長 色长 次長
次长 直發 直发 便難 便难 應從 应从 中行 人行 行商 丁丁 公了 分相 國行 国行 說中 说中 重五 破處
破处 空少 重連 重连 斷行 断行 後燕 后燕 風調 风调 濟水 济水 給藥 给药
`.split(/\s+/).filter((word) => word !== ''));

// Canonicalise one numbered-pinyin syllable: lowercase, u:/v → ü, neutral
// tone 0 → 5 (CC-CEDICT already uses 5; pinyin-pro emits 0). A trailing digit is
// the tone; an absent digit is treated as neutral (5).
const canonSyllable = (syllable) => {
    const lowered = syllable.toLowerCase().replace(/u:/g, 'ü').replace(/v/g, 'ü');
    const m = lowered.match(/^([a-zü]+)([0-5]?)$/);
    if (!m) {
        return lowered;
    }
    const base = m[1];
    const tone = m[2] === '' || m[2] === '0' ? '5' : m[2];
    return base + tone;
};

const canonReading = (reading) => reading.trim().split(/\s+/).map(canonSyllable).join(' ');

// Fetch + decompress CC-CEDICT into the shared cache if it isn't already there
// (the bash pipeline's dict_fetch_gz caches it at the same path).
const ensureCedict = () => {
    if (existsSync(CEDICT_CACHE) && statSync(CEDICT_CACHE).size > 0) {
        return;
    }
    console.error(`fetching CC-CEDICT → ${CEDICT_CACHE}`);
    mkdirSync(dirname(CEDICT_CACHE), { recursive: true });
    execFileSync('bash', ['-c',
        `curl -fsSL --retry 3 -o "${CEDICT_CACHE}.gz" "${CEDICT_URL}" && gunzip -f "${CEDICT_CACHE}.gz"`]);
};

// Parse CC-CEDICT lines → { trad, simp, reading, isName } records, a name being
// a word whose reading has a capital (Fu2 shi4). The upstream line
// format is `Trad Simp [pin1 yin1] /gloss/`, CRLF-terminated, `#` for comments.
export const parseCedict = (text) => {
    const records = [];
    for (const rawLine of text.split('\n')) {
        const line = rawLine.replace(/\r/g, '');
        if (line === '' || line.startsWith('#')) {
            continue;
        }
        const bi = line.indexOf('[');
        const ei = line.indexOf(']');
        if (bi < 0 || ei < 0 || ei < bi) {
            continue;
        }
        const head = line.slice(0, bi).trim().split(' ');
        const trad = head[0];
        const simp = head.length >= 2 ? head[1] : head[0];
        const reading = line.slice(bi + 1, ei).trim();
        if (!trad || !reading) {
            continue;
        }
        records.push({ trad, simp, reading: canonReading(reading), isName: /[A-Z]/.test(reading) });
    }
    return records;
};

// character → the readings CC-CEDICT lists for it by itself, a name's last.
const listCharReadings = (records) => {
    const readings = records
        .toSorted((a, b) => a.isName - b.isName)
        .flatMap(({ trad, simp, reading }) => [...new Set([trad, simp])].map((char) => ({ char, reading })))
        .filter(({ reading }) => /^(?!xx)[a-zü]+[1-5]$/u.test(reading));
    return new Map([...Map.groupBy(readings, ({ char }) => char)]
        .map(([char, listed]) => [char, listed.map(({ reading }) => reading)]));
};

// The reading running text has, else the one `readChar` gives, else the first
// one CC-CEDICT lists. For a character CC-CEDICT lists by itself, a reading it
// doesn't list is never used.
const chooseCharReading = (char, listed, readChar) => {
    const pinned = CHAR_OVERRIDES[char];
    if (pinned !== undefined && listed !== undefined && !listed.includes(pinned)) {
        throw new Error(`${char}: CC-CEDICT doesn't list ${pinned}`);
    }
    const reading = pinned ?? readChar(char);
    return listed === undefined || listed.includes(reading) ? reading : listed[0];
};

// The reading of each character by itself: every BMP Han character of the
// records. `readChar` gives '' for one it doesn't know.
export const buildCharDefaults = (records, readChar) => {
    const readingsByChar = listCharReadings(records);
    const chars = new Set(records.flatMap(({ trad, simp }) => [...trad, ...simp]).filter((c) => HAN_CHAR.test(c)));
    return new Map([...chars]
        .map((c) => [c, chooseCharReading(c, readingsByChar.get(c), readChar)])
        .filter(([, reading]) => reading !== ''));
};

// The one reading of a word out of the records that spell it so: the one
// WORD_OVERRIDES gives, else a word's before a name's, and one the characters'
// defaults don't give before one they do.
const chooseReading = (records, plainReading) => {
    const pinned = records.find(({ trad, reading }) => WORD_OVERRIDES[trad] === reading);
    const { trad } = records[0];
    if (pinned === undefined && WORD_OVERRIDES[trad] !== undefined) {
        throw new Error(`${trad}: CC-CEDICT doesn't list ${WORD_OVERRIDES[trad]}`);
    }
    const words = records.filter(({ isName }) => !isName);
    const candidates = words.length > 0 ? words : records;
    return (pinned ?? candidates.find(({ reading }) => reading !== plainReading) ?? candidates[0]).reading;
};

// The reading the consumer gives `surface` without an entry for it.
const readByShorterWords = (surface, readings, charDefaults) => splitChineseWord(readings, surface)
    .map((part) => readings.get(part) ?? charDefaults.get(part))
    .join(' ');

// `words` without those of three or more characters that the shorter ones read
// right: they are two thirds of the size, and hardly ever change how the text
// around them is cut.
const dropReadWords = (words, charDefaults) => {
    const kept = new Map();
    for (const [surface, reading] of [...words].sort(([a], [b]) => a.length - b.length)) {
        if (surface.length === 2 || readByShorterWords(surface, kept, charDefaults) !== reading) {
            kept.set(surface, reading);
        }
    }
    return kept;
};

// word → its reading, for each word of the records in both scripts. Drops
// non-Han and over-long entries, and those whose syllables don't match the
// characters one for one, chance words, names and long words that change nothing.
export const buildWordReadings = (records, charDefaults) => {
    const recordsBySurface = new Map();
    for (const record of records) {
        for (const surface of new Set([record.trad, record.simp])) {
            const chars = [...surface];
            if (chars.length > 1 && chars.length <= MAX_WORD_LEN && !CHANCE_WORDS.has(surface)
                && chars.every((c) => charDefaults.has(c)) && record.reading.split(' ').length === chars.length) {
                recordsBySurface.set(surface, [...recordsBySurface.get(surface) ?? [], record]);
            }
        }
    }
    const readPlainly = (surface) => [...surface].map((c) => charDefaults.get(c)).join(' ');
    const words = [...recordsBySurface]
        .map(([surface, sameSpelled]) => ({
            surface,
            reading: chooseReading(sameSpelled, readPlainly(surface)),
            isName: sameSpelled.every(({ isName }) => isName),
        }))
        // A name cuts other words apart (新市|长 for 新|市长), so it needs a reading of its own to stay.
        .filter(({ surface, reading, isName }) => !isName || reading !== readPlainly(surface));
    return dropReadWords(new Map(words.map(({ surface, reading }) => [surface, reading])), charDefaults);
};

const readCharByPinyinPro = (char) => {
    const got = pinyin(char, { toneType: 'num', type: 'array' })[0] ?? '';
    // pinyin-pro echoes the char itself when it has no reading.
    return got === char || got === '' ? '' : canonSyllable(got);
};

const main = () => {
    const outPath = resolve(resolveOutDir(process.argv, SCRIPT_DIR), OUT_FILE);
    ensureCedict();
    const records = parseCedict(readFileSync(CEDICT_CACHE, 'utf8'));
    console.error(`parsed ${records.length} CC-CEDICT records`);

    const charDefault = buildCharDefaults(records, readCharByPinyinPro);
    const words = buildWordReadings(records, charDefault);
    console.error(`${charDefault.size} characters, ${words.size} words`);

    // Emit: header (BY-SA attribution + provenance) then sorted lines.
    const stamp = new Date().toISOString().slice(0, 10);
    const lines = [
        '# NovelGlide Chinese reading map (zhuyin-pro engine data).',
        '# DERIVED FROM CC-CEDICT (https://cc-cedict.org), licensed CC BY-SA 4.0;',
        '# this derived file inherits the BY-SA share-alike obligation.',
        '# Per-character defaults resolved with pinyin-pro (MIT) at build time.',
        `# Generated by NovelGlide's reading-map generator on ${stamp}`,
        '# Format: <surface>\\t<numbered-pinyin>  (lowercase, ü, neutral tone = 5).',
        `# ${charDefault.size} char defaults + ${words.size} words.`,
    ];
    const charLines = [...charDefault.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    const wordLines = [...words.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    for (const [surface, reading] of [...charLines, ...wordLines]) {
        lines.push(`${surface}\t${reading}`);
    }
    const out = lines.join('\n') + '\n';
    writeFileSync(outPath, out);

    const sizeKb = (statSync(outPath).size / 1024).toFixed(0);
    console.error(`wrote ${outPath} (${sizeKb} KB, ${charLines.length + wordLines.length} entries)`);
};

// Run only as a CLI, not when imported by tests.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main();
}
