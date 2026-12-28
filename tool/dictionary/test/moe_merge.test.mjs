import assert from 'node:assert/strict';
import { test } from 'node:test';

import { mergePackWords, separateNewSenses } from '../lib/moe_merge.mjs';

const buildWord = (headword, zhuyin, ...definitions) => ({
    headword, zhuyin, senses: definitions.map((definition) => ({ key: `${headword}:${definition}`, definition })),
});
const separate = (word, ...baseWords) => {
    const { words, definitions } = separateNewSenses([word], baseWords);
    return {
        newSenses: words.flatMap(({ senses }) => senses.map(({ definition }) => definition)),
        definitions: [...definitions],
    };
};

test('a meaning both word alike is one sense, with the longer text as it is written', () => {
    const base = buildWord('寒', 'ㄏㄢˊ', '戰慄、害怕。', '卑賤，有時用作謙辭。');
    const longer = '戰慄、害怕。如：「心寒」、「膽寒」。《史記》：「足以寒心。」';
    assert.deepEqual(separate(buildWord('寒', 'ㄏㄢˊ', longer, '卑賤。如：「寒門」。', '姓。'), base), {
        newSenses: ['卑賤。如：「寒門」。', '姓。'],
        definitions: [['寒:戰慄、害怕。', longer]],
    });
});

test('the longer text stays when it is the one the entry has', () => {
    const base = buildWord('考試', 'ㄎㄠˇ ㄕˋ', '測驗學習成果。通常有筆試和口試。');
    assert.deepEqual(separate(buildWord('考試', 'ㄎㄠˇ ㄕˋ', '測驗學習成果。'), base), { newSenses: [], definitions: [] });
});

test('a quotation does not count as a difference, and a book named in the meaning does', () => {
    const quoted = '休養生息。南朝宋．鮑照〈河清頌．序〉：「民獲休息。」';
    assert.deepEqual(separate(buildWord('休息', '', quoted), buildWord('休息', '', '休養生息')).definitions, [
        ['休息:休養生息', quoted],
    ]);
    assert.deepEqual(separate(
        buildWord('關雎', '', '《詩經》的篇名。'), buildWord('關雎', '', '《詩序》的篇名。'),
    ).newSenses, ['《詩經》的篇名。']);
});

test('a reference to the same word is one sense, and never replaces the text', () => {
    assert.deepEqual(separate(buildWord('玻', 'ㄅㄛ', '參見「玻璃」條。'), buildWord('玻', 'ㄅㄛ', '→玻璃')), {
        newSenses: [], definitions: [],
    });
});

test('a meaning under another reading is not the same one', () => {
    const base = buildWord('遠', 'ㄩㄢˇ', '離開。');
    assert.deepEqual(separate(buildWord('遠', 'ㄩㄢˋ', '離開。'), base).newSenses, ['離開。']);
});

test('a reading written without the space between syllables is the same reading', () => {
    const base = buildWord('姪兒', 'ㄓˊ ㄦˊ', '姪子。');
    assert.deepEqual(separate(buildWord('姪兒', 'ㄓˊㄦˊ', '姪子。'), base).newSenses, []);
    const words = mergePackWords(
        [buildPackWord('姪兒', 'ㄓˊ ㄦˊ', ['名詞', '姪子。'])], [buildPackWord('姪兒', 'ㄓˊㄦˊ', ['', '自稱。'])],
    );
    assert.equal(words.length, 1);
    assert.equal(words[0].readings[0].text, 'ㄓˊ ㄦˊ');
});

test('a text that gives another name after its example is not dropped', () => {
    const base = buildWord('向量', '', '有大小和方向的量。如：「速度」。也稱為「矢量」。');
    const longer = '有大小和方向的量。如：「速度」、「加速度」、「力」、「動量」、「位移」。';
    assert.deepEqual(separate(buildWord('向量', '', longer), base), { newSenses: [longer], definitions: [] });
});

test('a text that only starts with the words of the other is another meaning', () => {
    const base = buildWord('先妣', '', '稱謂：');
    assert.equal(separate(buildWord('先妣', '', '稱謂：(1)稱已故的母親。'), base).newSenses.length, 1);
});

const buildPackWord = (headword, zhuyin, ...senses) => ({
    headword,
    readings: zhuyin ? [{ kind: 'zhuyin', text: zhuyin }] : [],
    senses: senses.map(([pos, definition]) => ({ pos, definition })),
});
const listSenses = (word) => word.senses.map(({ pos, definition }) => [pos, definition]);

test('new senses go after those of their part of speech, a new part of speech at the end', () => {
    const [word, ...others] = mergePackWords(
        [buildPackWord('寒', 'ㄏㄢˊ', ['名詞', '嚴冷的季節。'], ['動詞', '害怕。'])],
        [buildPackWord('寒', 'ㄏㄢˊ', ['形容詞', '冷。'], ['名詞', '姓。'])],
    );
    assert.equal(others.length, 0);
    assert.deepEqual(listSenses(word), [
        ['名詞', '嚴冷的季節。'], ['名詞', '姓。'], ['動詞', '害怕。'], ['形容詞', '冷。'],
    ]);
});

test('the senses an entry has keep their order', () => {
    const [word] = mergePackWords(
        [buildPackWord('行', 'ㄒㄧㄥˊ', ['動詞', '走。'], ['名詞', '行為。'], ['動詞', '做。'])],
        [buildPackWord('行', 'ㄒㄧㄥˊ', ['名詞', '姓。'], ['動詞', '流通。'])],
    );
    assert.deepEqual(listSenses(word).map(([, definition]) => definition), ['走。', '行為。', '姓。', '做。', '流通。']);
});

test('a sense with no part of speech takes the only one its entry has, or comes last', () => {
    const merge = (...senses) => listSenses(mergePackWords(
        [buildPackWord('休息', 'ㄒㄧㄡ ㄒㄧˊ', ...senses)], [buildPackWord('休息', 'ㄒㄧㄡ ㄒㄧˊ', ['', '安息。'])],
    )[0]);
    assert.deepEqual(merge(['動詞', '停止工作。']), [['動詞', '停止工作。'], ['動詞', '安息。']]);
    assert.deepEqual(merge(['動詞', '停止工作。'], ['名詞', '假期。']), [
        ['動詞', '停止工作。'], ['名詞', '假期。'], ['', '安息。'],
    ]);
});

test('a reading or a word the pack lacks is an entry of its own, and nothing given is changed', () => {
    const base = buildPackWord('入場', 'ㄖㄨˋ ㄔㄤˇ', ['動詞', '進入會場。']);
    const words = mergePackWords([base], [
        buildPackWord('入場', 'ㄖㄨˋ ㄔㄤˊ', ['', '進入會場的通稱。']),
        buildPackWord('入場', 'ㄖㄨˋ ㄔㄤˇ', ['', '進入戲院。']),
        buildPackWord('窵遠', 'ㄉㄧㄠˋ ㄩㄢˇ', ['', '遠隔。']),
    ]);
    assert.deepEqual(words.map((word) => [word.headword, word.senses.length]), [['入場', 2], ['入場', 1], ['窵遠', 1]]);
    assert.equal(base.senses.length, 1);
});
