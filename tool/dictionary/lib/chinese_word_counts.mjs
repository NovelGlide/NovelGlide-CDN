// =============================================================================
// tool/dictionary/lib/chinese_word_counts.mjs
//
// How often each Chinese word is used, as which part of speech, and which part
// of speech follows which: what chinese_word_model.mjs makes its costs of.
//
// The counts start from two published ones: jieba's word list and the Universal
// Dependencies treebank, whose sentences people cut by hand. Then the model cuts
// a few public-domain novels, and the words it finds are added, with as much
// weight as the two others have together; that is done twice. The novels are what
// tells a book's words from a newspaper's.
// =============================================================================
import { buildWordTokenizer, isListableWord, SENTENCE_EDGE, TAGS, toDefaultTagCounts, UNCOUNTED } from './chinese_word_model.mjs';

const NUMBER_AND_MEASURE = /^[一二三四五六七八九十百千兩两幾几半數数這这那]+[個个張张條条隻只位件本枝把座間间輛辆頭头匹棵朵片塊块顆颗粒根支扇面口所家封幅臺台部杯碗盤盘瓶場场陣阵次回番遍名群排對对雙双副套層层頓顿滴篇卷章句種种天年日月]$/u;

// The weights: a word in the treebank counts more than one in jieba's list,
// whose counts are of an old newspaper.
const JIEBA_DIVISOR = 60;
const TREEBANK_FACTOR = 3;
const JIEBA_TAG_WEIGHT = 2;
const MAX_TREEBANK_TAG_WEIGHT = 20;
const UNSEEN_FOLLOW_COUNT = 0.5;
const NOVEL_FOLLOW_WEIGHT = 0.05;
const NOVEL_ROUNDS = 2;
const COUNT_DIGITS = 3;

const JIEBA_TAGS = Object.freeze([
    [/^n[rstz]/u, 'NR'], [/^[ntsj]/u, 'N'], [/^v/u, 'V'], [/^(?:[ab]|z(?!g))/u, 'A'], [/^d/u, 'D'], [/^m/u, 'M'],
    [/^q/u, 'Q'], [/^r/u, 'R'], [/^p/u, 'P'], [/^c/u, 'C'], [/^u/u, 'U'], [/^f/u, 'F'], [/^[yeo]/u, 'Y'], [/^[il]/u, 'I'],
]);
const TREEBANK_TAGS = Object.freeze({
    PROPN: 'NR', VERB: 'V', AUX: 'V', ADJ: 'A', ADV: 'D', NUM: 'M', PRON: 'R', DET: 'R', CCONJ: 'C', SCONJ: 'C', PART: 'U',
});

// 一本, 幾個: a number and its measure word are looked up as one, so the model
// has to know them although no dictionary lists them.
export const isNumberAndMeasure = (word) => NUMBER_AND_MEASURE.test(word);

const toTreebankTag = (upos, xpos) => {
    if (upos === 'NOUN') {
        return xpos === 'NNB' ? 'Q' : 'N';
    }
    if (upos === 'ADP') {
        return xpos === 'IN' ? 'P' : 'F';
    }
    return TREEBANK_TAGS[upos] ?? 'X';
};

const addCount = (counts, tag, count) => {
    counts[tag] = (counts[tag] ?? 0) + count;
};
const sumValues = (counts) => Object.values(counts).reduce((sum, count) => sum + count, 0);
const getOrAdd = (map, key, create) => {
    if (!map.has(key)) {
        map.set(key, create());
    }
    return map.get(key);
};

// dict.txt.big: <word> <count> <part of speech>, a word on several lines at
// times. Map(word → { count, tags }).
export const parseJiebaWords = (text) => {
    const words = new Map();
    for (const line of text.split('\n')) {
        const [word, count, pos = ''] = line.trim().split(' ');
        if (word === '' || !isListableWord(word)) {
            continue;
        }
        const entry = getOrAdd(words, word, () => ({ count: 0, tags: {} }));
        entry.count += Number(count);
        const tag = JIEBA_TAGS.find(([pattern]) => pattern.test(pos))?.[1];
        if (tag !== undefined) {
            addCount(entry.tags, tag, Number(count));
        }
    }
    return words;
};

const createFollowCounts = () => Object.fromEntries([SENTENCE_EDGE, ...TAGS].map((tag) => [
    tag, Object.fromEntries([SENTENCE_EDGE, ...TAGS].map((next) => [next, UNSEEN_FOLLOW_COUNT])),
]));

// A CoNLL-U file: { wordTags: Map(word → { tag: count }), followCounts }. A word
// that is no Han text and no number ends the run, as it does on the page.
export const parseTreebank = (text) => {
    const wordTags = new Map();
    const followCounts = createFollowCounts();
    let previous = SENTENCE_EDGE;
    const endRun = () => {
        followCounts[previous][SENTENCE_EDGE] += 1;
        previous = SENTENCE_EDGE;
    };
    for (const line of text.split('\n')) {
        if (line === '') {
            endRun();
        }
        const [id, word, , upos, xpos] = line.split('\t');
        if (!/^\d+$/u.test(id) || word === undefined) {
            continue;
        }
        if (!/[\u3400-\u9fff]/u.test(word) && upos !== 'NUM') {
            endRun();
            continue;
        }
        const tag = toTreebankTag(upos, xpos);
        followCounts[previous][tag] += 1;
        previous = tag;
        addCount(getOrAdd(wordTags, word, () => ({})), tag, 1);
    }
    return { wordTags, followCounts };
};

const toFirstTagCounts = (word, jieba, treebankTags) => {
    const treebankCount = sumValues(treebankTags ?? {});
    const total = (jieba?.count ?? 0) / JIEBA_DIVISOR + treebankCount * TREEBANK_FACTOR + UNCOUNTED;
    const shares = {};
    const addShares = (tags, weight) => {
        const sum = sumValues(tags);
        if (sum > 0) {
            Object.entries(tags).forEach(([tag, count]) => addCount(shares, tag, (count / sum) * weight));
        }
    };
    addShares(treebankTags ?? {}, Math.min(treebankCount, MAX_TREEBANK_TAG_WEIGHT));
    addShares(jieba?.tags ?? {}, JIEBA_TAG_WEIGHT);
    if (isNumberAndMeasure(word)) {
        addShares({ M: 1 }, JIEBA_TAG_WEIGHT);
    }
    const sum = sumValues(shares);
    if (sum === 0) {
        return toDefaultTagCounts(word, total);
    }
    return Object.fromEntries(Object.entries(shares).map(([tag, share]) => [tag, (share / sum) * total]));
};

// Adds the words the model of { wordCounts, followCounts } cuts `novels` into.
const addNovelCounts = ({ words, first, current, novels }) => {
    const tokenizer = buildWordTokenizer({ words, ...current, wordPenalty: 0, keepsTags: true });
    const found = new Map();
    const followCounts = structuredClone(first.followCounts);
    let foundCount = 0;
    for (const novel of novels) {
        for (const [run] of novel.matchAll(/[\u3400-\u9fff]+/gu)) {
            let previous = SENTENCE_EDGE;
            for (const { surface_form: word, pos } of tokenizer.tokenize(run)) {
                addCount(getOrAdd(found, word, () => ({})), pos, 1);
                followCounts[previous][pos] += NOVEL_FOLLOW_WEIGHT;
                previous = pos;
                foundCount += 1;
            }
            followCounts[previous][SENTENCE_EDGE] += NOVEL_FOLLOW_WEIGHT;
        }
    }
    const firstTotal = [...first.wordCounts.values()].reduce((sum, counts) => sum + sumValues(counts), 0);
    const weight = foundCount === 0 ? 0 : firstTotal / foundCount;
    const wordCounts = new Map([...first.wordCounts].map(([word, counts]) => {
        const sum = { ...counts };
        Object.entries(found.get(word) ?? {}).forEach(([tag, count]) => addCount(sum, tag, count * weight));
        return [word, sum];
    }));
    return { wordCounts, followCounts };
};

// The counts of `words` ∪ jieba's numbers with a measure word:
// { wordCounts, followCounts }. `novels` are texts in the script of `words`.
export const countWords = ({ words, jiebaWords, treebank, novels }) => {
    const listed = new Set([...words].filter(isListableWord));
    [...jiebaWords.keys()].filter(isNumberAndMeasure).forEach((word) => listed.add(word));
    const first = {
        wordCounts: new Map([...listed].map((word) => [
            word, toFirstTagCounts(word, jiebaWords.get(word), treebank.wordTags.get(word)),
        ])),
        followCounts: treebank.followCounts,
    };
    let current = first;
    for (let round = 0; round < NOVEL_ROUNDS; round += 1) {
        current = addNovelCounts({ words: listed, first, current, novels });
    }
    return current;
};

// ── the committed file ────────────────────────────────────────────────────────
//   <word>\t<tag>:<count>[\t<tag>:<count>…]
//   ><tag>\t<next tag>:<count>…                 the part of speech that follows
// A word whose count is no more than an uncounted word's has no line.

const formatCounts = (counts) => Object.entries(counts)
    .map(([tag, count]) => [tag, Number(count.toPrecision(COUNT_DIGITS))])
    .filter(([, count]) => count > 0)
    .map(([tag, count]) => `${tag}:${count}`)
    .join('\t');

const parseCounts = (cells) => Object.fromEntries(cells.map((cell) => {
    const [tag, count] = cell.split(':');
    return [tag, Number(count)];
}));

export const formatWordCounts = ({ wordCounts, followCounts }, header) => {
    const lines = header.map((line) => `# ${line}`);
    Object.entries(followCounts).forEach(([tag, counts]) => lines.push(`>${tag}\t${formatCounts(counts)}`));
    [...wordCounts].sort(([a], [b]) => (a < b ? -1 : 1)).forEach(([word, counts]) => {
        if (sumValues(counts) > UNCOUNTED * 1.001) {
            lines.push(`${word}\t${formatCounts(counts)}`);
        }
    });
    return `${lines.join('\n')}\n`;
};

export const parseWordCounts = (text) => {
    const wordCounts = new Map();
    const followCounts = {};
    for (const line of text.split('\n')) {
        if (line === '' || line.startsWith('#')) {
            continue;
        }
        const [key, ...cells] = line.split('\t');
        if (key.startsWith('>')) {
            followCounts[key.slice(1)] = parseCounts(cells);
        } else {
            wordCounts.set(key, parseCounts(cells));
        }
    }
    return { wordCounts, followCounts };
};
