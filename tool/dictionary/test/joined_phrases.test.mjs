import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import { listJoinedPhrases } from '../lib/joined_phrases.mjs';
import {
    buildJapaneseTokenizerAsync, parseReadingMapWords, splitChineseWord, splitJapaneseWord,
} from '../lib/word_splitters.mjs';

const MAP = parseReadingMapWords('# header\n道路\tㄉㄠˋ ㄌㄨˋ\n遠\tㄩㄢˇ\n頭\tㄊㄡˊ\n頭頭\tㄊㄡˊ ㄊㄡˊ\n');
const splitChinese = (word) => splitChineseWord(MAP, word);

test('a Chinese word splits into the longest words of the map; a character it lacks is one of its own', () => {
    assert.deepEqual(splitChinese('道路窵遠'), ['道路', '窵', '遠']);
    assert.deepEqual(splitChinese('道路'), ['道路']);
});

test('a headword is listed once under each word a tap finds in it, and not at all when a tap finds it whole', () => {
    assert.deepEqual(listJoinedPhrases(['窵遠', '窵遠', '道路', '遠頭遠'], splitChinese), [
        { word: '窵', phrase: '窵遠' }, { word: '遠', phrase: '窵遠' },
        { word: '遠', phrase: '遠頭遠' }, { word: '頭', phrase: '遠頭遠' },
    ]);
});

test('a headword with a character of two UTF-16 units is left out', () => {
    assert.deepEqual(listJoinedPhrases(['𫗦', '𫗦遠'], splitChinese), []);
});

describe('Japanese', () => {
    let tokenizer;
    before(async () => {
        tokenizer = await buildJapaneseTokenizerAsync();
    });
    const list = (headwords) => listJoinedPhrases(headwords, (word) => splitJapaneseWord(tokenizer, word));

    test('each part is in its dictionary form', () => {
        assert.deepEqual(splitJapaneseWord(tokenizer, '気になる'), ['気', 'に', 'なる']);
        assert.deepEqual(list(['行ってくる']).map((row) => row.word), ['行く', 'て', 'くる']);
    });

    test('kana of 2 or 3 characters and headwords with punctuation are left out', () => {
        assert.deepEqual(list(['には', 'である', 'ああ、そう']), []);
        assert.ok(list(['ありがとうございます']).length > 0);
    });
});
