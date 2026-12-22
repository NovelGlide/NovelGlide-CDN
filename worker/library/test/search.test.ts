import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { librarySearch } from '../src/search.ts';
import { SearchIndex } from '../src/search_index.ts';
import { textFolder } from '../src/text_folder.ts';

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

describe('SearchIndex', () => {
    it('refuses a malformed popular list', () => {
        const json = { language: 'ja', title: 't', updated: 'u', books: [] };
        assert.throws(() => SearchIndex.fromJson({ ...json, popular: null }), /popular/);
        assert.throws(() => SearchIndex.fromJson({ ...json, popular: { title: 't', ids: [1] } }), /popular/);
    });
});

describe('search', () => {
    it('folds width, case, katakana and punctuation', () => {
        assert.equal(textFolder.foldText('ＡＢＣ　ラショウモン・「羅生門」'), 'abcらしょうもん羅生門');
    });

    it('splits a query into folded words', () => {
        assert.deepEqual(librarySearch.splitQuery('  芥川　羅生門 '), ['芥川', '羅生門']);
        assert.deepEqual(librarySearch.splitQuery(' 　'), []);
    });

    it('needs every word to match', () => {
        assert.deepEqual(librarySearch.findBooks(index, '芥川').map((b) => b.id), ['rashomon', 'kumo-no-ito']);
        assert.deepEqual(librarySearch.findBooks(index, '芥川 羅生門').map((b) => b.id), ['rashomon']);
        assert.deepEqual(librarySearch.findBooks(index, 'ラショウモン').map((b) => b.id), ['rashomon']);
        assert.deepEqual(librarySearch.findBooks(index, '漱石 羅生門'), []);
        assert.deepEqual(librarySearch.findBooks(index, ''), []);
    });

    it('writes a feed with the entries and an escaped self link', () => {
        const feed = librarySearch.writeResultsFeed(index, 'a&b', librarySearch.findBooks(index, 'こころ'));
        assert.match(feed, /<entry><id>c<\/id><\/entry>/);
        assert.match(feed, /search\?q=a%26b/);
        assert.doesNotMatch(feed, /<id>a<\/id>/);
    });

    it('refuses a malformed index', () => {
        assert.throws(() => SearchIndex.fromJson({ language: 'ja' }));
        assert.throws(() => SearchIndex.fromJson({ language: 'ja', title: 't', updated: 'u', books: [{ id: 1 }] }));
    });
});
