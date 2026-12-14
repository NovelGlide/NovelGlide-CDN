import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { findBooks, foldText, SearchIndex, splitQuery, writeResultsFeed } from '../src/search.ts';

const index = SearchIndex.fromJson({
    version: 1,
    language: 'ja',
    title: '検索結果',
    updated: '2026-12-14T00:00:00Z',
    books: [
        { id: 'rashomon', text: '羅生門 らしょうもん 芥川龍之介 あくたがわりゅうのすけ', entry: '<entry><id>a</id></entry>' },
        { id: 'kumo-no-ito', text: '蜘蛛の糸 くものいと 芥川龍之介 あくたがわりゅうのすけ', entry: '<entry><id>b</id></entry>' },
        { id: 'kokoro', text: 'こころ こころ 夏目漱石 なつめそうせき', entry: '<entry><id>c</id></entry>' },
    ],
});

describe('search', () => {
    it('folds width, case, katakana and punctuation', () => {
        assert.equal(foldText('ＡＢＣ　ラショウモン・「羅生門」'), 'abcらしょうもん羅生門');
    });

    it('splits a query into folded words', () => {
        assert.deepEqual(splitQuery('  芥川　羅生門 '), ['芥川', '羅生門']);
        assert.deepEqual(splitQuery(' 　'), []);
    });

    it('needs every word to match', () => {
        assert.deepEqual(findBooks(index, '芥川').map((b) => b.id), ['rashomon', 'kumo-no-ito']);
        assert.deepEqual(findBooks(index, '芥川 羅生門').map((b) => b.id), ['rashomon']);
        assert.deepEqual(findBooks(index, 'ラショウモン').map((b) => b.id), ['rashomon']);
        assert.deepEqual(findBooks(index, '漱石 羅生門'), []);
        assert.deepEqual(findBooks(index, ''), []);
    });

    it('writes a feed with the entries and an escaped self link', () => {
        const feed = writeResultsFeed(index, 'a&b', findBooks(index, 'こころ'));
        assert.match(feed, /<entry><id>c<\/id><\/entry>/);
        assert.match(feed, /search\?q=a%26b/);
        assert.doesNotMatch(feed, /<id>a<\/id>/);
    });

    it('refuses a malformed index', () => {
        assert.throws(() => SearchIndex.fromJson({ language: 'ja' }));
        assert.throws(() => SearchIndex.fromJson({ language: 'ja', title: 't', updated: 'u', books: [{ id: 1 }] }));
    });
});
