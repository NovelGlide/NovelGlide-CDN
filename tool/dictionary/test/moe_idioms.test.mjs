import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    cleanIdiomDefinition, mergeIdiomWords, removeIdiomHeadwords, replacePictures, splitIdiomExamples, toIdiomSenseKey,
    toIdiomWords,
} from '../lib/moe_idioms.mjs';
import { toMoeSenseKey } from '../lib/moe_senses.mjs';

test('an idiom definition drops the related-idiom list and the marks, keeping their text', () => {
    assert.equal(
        cleanIdiomDefinition('說話時的聲音和臉色都很嚴厲。※＃語或出晉．裴啟《語林》。 △「正言厲色」'),
        '說話時的聲音和臉色都很嚴厲。語或出晉．裴啟《語林》。',
    );
});

test('a variant\'s definition drops its numbered quotations, whatever they open with', () => {
    assert.equal(
        cleanIdiomDefinition('即「遊刃有餘」。見「遊刃有餘」條。01.晉．孫盛〈老聃非大賢論〉：「茍得其道。」02.《螢窗異草》：「儂。」'),
        '即「遊刃有餘」。見「遊刃有餘」條。',
    );
});

test('a character 成語典 gives only as a picture becomes □', () => {
    assert.equal(replacePictures('元．秦&25cd1.jpg;夫，如下&04406-001_1.jpg;走丸也'), '元．秦□夫，如下□走丸也');
    assert.equal(cleanIdiomDefinition('語或出元．秦&25cd1.jpg;夫《剪髮待賓》。'), '語或出元．秦□夫《剪髮待賓》。');
});

test('the examples are the first two sentences, from one cell or several', () => {
    assert.deepEqual(
        splitIdiomExamples(['他老是朝三暮四地換工作，怎會有成就？ 做生意得講信用，不可朝三暮四。 第三句。']),
        ['他老是朝三暮四地換工作，怎會有成就？', '做生意得講信用，不可朝三暮四。'],
    );
    assert.deepEqual(splitIdiomExamples(['第一句。', '第二句。', '第三句。']), ['第一句。', '第二句。']);
    assert.deepEqual(splitIdiomExamples([]), []);
});

test('an idiom\'s key never meets the key of a 簡編本 sense with the same text', () => {
    assert.match(toIdiomSenseKey('朝三暮四', 'ㄓㄠ ㄙㄢ ㄇㄨˋ ㄙˋ', '比喻反覆無常。'), /^[0-9a-f]{12}$/);
    assert.notEqual(
        toIdiomSenseKey('朝三暮四', 'ㄓㄠ ㄙㄢ ㄇㄨˋ ㄙˋ', '比喻反覆無常。'),
        toMoeSenseKey('朝三暮四', 'ㄓㄠ ㄙㄢ ㄇㄨˋ ㄙˋ', '比喻反覆無常。'),
    );
});

test('each idiom is a word of one sense, with no part of speech yet', () => {
    const idioms = new Map([['朝三暮四', {
        zhuyin: 'ㄓㄠ ㄙㄢ ㄇㄨˋ ㄙˋ',
        pinyin: 'zhāo sān mù sì',
        definition: '比喻反覆無常。 △「反覆無常」',
        allusion: ' 莊子用&9152.jpg;寓言說明。 ',
        examples: ['他老是朝三暮四。'],
    }]]);
    assert.deepEqual(toIdiomWords(idioms), [{
        headword: '朝三暮四',
        zhuyin: 'ㄓㄠ ㄙㄢ ㄇㄨˋ ㄙˋ',
        pinyin: 'zhāo sān mù sì',
        senses: [{
            key: toIdiomSenseKey('朝三暮四', 'ㄓㄠ ㄙㄢ ㄇㄨˋ ㄙˋ', '比喻反覆無常。'),
            pos: '',
            definition: '比喻反覆無常。',
            allusion: '莊子用□寓言說明。',
            examples: ['他老是朝三暮四。'],
        }],
    }]);
});

test('an idiom replaces every 簡編本 word with its headword', () => {
    const moe = [{ headword: '書', senses: [] }, { headword: '朝三暮四', senses: [] }, { headword: '朝三暮四', senses: [] }];
    const idiom = { headword: '朝三暮四', senses: [{ key: 'x' }] };
    assert.deepEqual(mergeIdiomWords(moe, [idiom]), [moe[0], idiom]);
});

test('a 簡編本 word that is also an idiom is left out of the 簡編本 count', () => {
    const moeWords = [{ headword: '朝三暮四', senses: [] }, { headword: '書', senses: [] }];
    const idiomWords = [{ headword: '朝三暮四', senses: [] }];
    assert.deepEqual(removeIdiomHeadwords(moeWords, idiomWords), [{ headword: '書', senses: [] }]);
});
