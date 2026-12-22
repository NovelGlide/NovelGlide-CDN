import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { unzipSync } from 'fflate';

import { libraryCatalog } from '../lib/catalog.mjs';
import { epubBuilder } from '../lib/epub.mjs';
import { PAGE_SIZE, opdsWriter } from '../lib/opds.mjs';

function book(language) {
    return {
        identifier: `urn:test:${language}`,
        title: '羅生門',
        author: '芥川龍之介',
        language,
        published: 1915,
        modified: new Date('2026-12-14T00:00:00Z'),
        chapters: [
            { title: '一', body: '<p>本文<a href="#n1">注</a></p>' },
            { title: '二', body: '<p id="n1">注の本文</p>' },
        ],
        images: [{ path: 'images/aozora-0001.png', bytes: new Uint8Array([1]) }],
        colophon: '<section class="colophon">c</section>',
        colophonTitle: 'この本について',
        cover: new Uint8Array([0xff, 0xd8]),
    };
}

describe('buildEpub', () => {
    it('puts mimetype first, stored, and lists every file', () => {
        const zip = epubBuilder.buildEpub(book('ja'));
        assert.equal(new TextDecoder().decode(zip.slice(30, 38)), 'mimetype');
        assert.equal(zip[8], 0, 'mimetype is stored, not deflated');
        const files = unzipSync(zip);
        const opf = new TextDecoder().decode(files['OEBPS/content.opf']);
        for (const href of ['nav.xhtml', 'toc.ncx', 'images/cover.jpg', 'text/chapter-001.xhtml', 'text/chapter-002.xhtml', 'text/colophon.xhtml', 'images/aozora-0001.png']) {
            assert.match(opf, new RegExp(`href="${href}"`), href);
            assert.ok(files[`OEBPS/${href}`], href);
        }
        assert.match(opf, /page-progression-direction="rtl"/);
        assert.match(new TextDecoder().decode(files['OEBPS/style.css']), /vertical-rl/);
    });

    it('is horizontal for languages other than Japanese', () => {
        const files = unzipSync(epubBuilder.buildEpub(book('zh-Hant')));
        assert.doesNotMatch(new TextDecoder().decode(files['OEBPS/content.opf']), /page-progression-direction/);
        assert.doesNotMatch(new TextDecoder().decode(files['OEBPS/style.css']), /vertical-rl/);
    });

    it('credits the translators on the title page and in the metadata', () => {
        const files = unzipSync(epubBuilder.buildEpub({ ...book('ja'), translators: ['与謝野晶子'] }));
        assert.match(new TextDecoder().decode(files['OEBPS/text/title.xhtml']), /<p>与謝野晶子　訳<\/p>/);
        const opf = new TextDecoder().decode(files['OEBPS/content.opf']);
        assert.match(opf, /<dc:contributor id="translator-1">与謝野晶子<\/dc:contributor>\n<meta refines="#translator-1" property="role" scheme="marc:relators">trl<\/meta>/);
    });

    it('is the same bytes for the same input', () => {
        assert.deepEqual(epubBuilder.buildEpub(book('ja')), epubBuilder.buildEpub(book('ja')));
    });

    it('leaves the parts cut from a long chapter out of the table of contents', () => {
        const parted = {
            ...book('ja'),
            chapters: [
                { title: '一', body: '<p>前</p>' },
                { title: '一', body: '<p>後</p>', continued: true },
            ],
        };
        const files = unzipSync(epubBuilder.buildEpub(parted));
        const nav = new TextDecoder().decode(files['OEBPS/nav.xhtml']);
        const opf = new TextDecoder().decode(files['OEBPS/content.opf']);
        assert.equal((nav.match(/<li>/g) ?? []).length, 2);
        assert.match(opf, /<itemref idref="c2"\/>/);
    });

    it('points a note link at the chapter that holds the note', () => {
        const [first, second] = epubBuilder.linkAcrossChapters([
            { path: 'text/chapter-001.xhtml', body: '<a href="#n1">1</a><a href="#gone">x</a><a href="#here">h</a><span id="here"/>' },
            { path: 'text/chapter-002.xhtml', body: '<p id="n1">n</p>' },
        ]);
        assert.equal(first.body, '<a href="chapter-002.xhtml#n1">1</a>x<a href="#here">h</a><span id="here"/>');
        assert.equal(second.body, '<p id="n1">n</p>');
    });
});

const catalog = {
    languages: { ja: { title: 'NovelGlide 精選', subtitle: 's', all: 'すべて', starter: 'はじめて', popular: '人気の本', categoryGroup: 'ジャンル', authorGroup: '作家', searchTitle: '検索結果' } },
    categories: [
        { id: 'short-stories', label: { ja: '短編小説' } },
        { id: 'novels', label: { ja: '長編小説' } },
        { id: 'poetry', label: { ja: '詩' } },
    ],
    authors: { a: { name: { ja: '芥川龍之介' }, reading: 'あくたがわ', country: 'JP', died: 1927 }, b: { name: { ja: '夏目漱石' }, country: 'JP', died: 1916 } },
    books: [
        { id: 'kokoro', title: { ja: 'こころ' }, author: 'b', published: 1914, categories: ['novels'] },
        { id: 'rashomon', title: { ja: '羅生門' }, reading: 'らしょうもん', author: 'a', published: 1915, starter: true, categories: ['short-stories'] },
    ],
};

function feeds(books = catalog.books, popular = undefined) {
    const local = { ...catalog, books, popular };
    const editions = libraryCatalog.listEditions(local, 'ja');
    const updated = '2026-12-14T00:00:00Z';
    const entries = new Map(editions.map((edition) => [edition.book.id, opdsWriter.writeEntry({ edition, catalog: local, updated })]));
    return { files: opdsWriter.writeLanguageFeeds({ catalog: local, language: 'ja', editions, entries, updated }), editions, entries, local, updated };
}

describe('OPDS feeds', () => {
    it('lists the starter books first, with a featured link', () => {
        const index = feeds().files.get('opds/ja/index.xml');
        assert.ok(index.indexOf('羅生門') < index.indexOf('こころ'));
        assert.match(index, /rel="http:\/\/opds-spec.org\/featured" href="{{LIBRARY_BASE}}\/opds\/ja\/starter.xml"/);
        assert.match(index, /rel="search" href="{{LIBRARY_BASE}}\/opds\/ja\/search\?q={searchTerms}"/);
    });

    it("links the Worker's popular feed from the index only, when the language has a list", () => {
        const link = /rel="http:\/\/opds-spec.org\/sort\/popular" href="{{LIBRARY_BASE}}\/opds\/ja\/popular.xml" type="[^"]+" title="人気の本"/;
        assert.doesNotMatch(feeds().files.get('opds/ja/index.xml'), link);
        const { files } = feeds(catalog.books, { ja: ['rashomon'] });
        assert.match(files.get('opds/ja/index.xml'), link);
        assert.doesNotMatch(files.get('opds/ja/starter.xml'), link);
        assert.ok(!files.has('opds/ja/popular.xml'));
    });

    it('writes the popular list into the search index, without a book the build left out', () => {
        const { editions, entries, local, updated } = feeds([catalog.books[1]], { ja: ['kokoro', 'rashomon'] });
        const index = opdsWriter.writeSearchIndex({ catalog: local, language: 'ja', editions, entries, updated });
        assert.deepEqual(index.popular, { title: '人気の本', ids: ['rashomon'] });
    });

    it('writes each book as open-access EPUB with its cover, language and year', () => {
        const index = feeds().files.get('opds/ja/index.xml');
        assert.match(index, /rel="http:\/\/opds-spec.org\/acquisition\/open-access" href="{{LIBRARY_BASE}}\/books\/ja\/rashomon.epub" type="application\/epub\+zip"/);
        assert.match(index, /rel="http:\/\/opds-spec.org\/image" href="{{LIBRARY_BASE}}\/covers\/ja\/rashomon.jpg"/);
        assert.match(index, /<dc:language>ja<\/dc:language><dc:issued>1915<\/dc:issued>/);
    });

    it('names each work and author by an id that is the same in every language', () => {
        const index = feeds().files.get('opds/ja/index.xml');
        assert.match(index, /<dc:identifier>urn:novelglide:work:rashomon<\/dc:identifier>/);
        assert.match(index, /<author><name>芥川龍之介<\/name><uri>urn:novelglide:author:a<\/uri><\/author>/);
    });

    it('has a facet per used category and author, the shown one active', () => {
        const { files } = feeds();
        const category = files.get('opds/ja/category/short-stories.xml');
        assert.match(category, /title="短編小説" opds:facetGroup="ジャンル" opds:activeFacet="true" thr:count="1"/);
        assert.match(category, /title="すべて" opds:facetGroup="ジャンル" thr:count="2"/);
        assert.match(category, /title="夏目漱石" opds:facetGroup="作家" thr:count="1"/);
        assert.doesNotMatch(category, /title="詩"/);
        assert.ok(files.has('opds/ja/author/a.xml'));
        assert.doesNotMatch(category, /こころ/);
    });

    it('pages long lists with rel="next" only', () => {
        const many = Array.from({ length: PAGE_SIZE + 1 }, (_, i) => ({ ...catalog.books[0], id: `book-${i}` }));
        const { files } = feeds(many);
        assert.match(files.get('opds/ja/index.xml'), /rel="next" href="{{LIBRARY_BASE}}\/opds\/ja\/index-2.xml"/);
        assert.doesNotMatch(files.get('opds/ja/index-2.xml'), /rel="next"/);
        assert.equal((files.get('opds/ja/index-2.xml').match(/<entry>/g) ?? []).length, 1);
    });

    it('writes a root with one subsection per language', () => {
        const root = opdsWriter.writeRootFeed({ catalog: { languages: { ...catalog.languages, en: { title: 'NovelGlide Picks' } } }, languages: ['ja'], updated: 'u' });
        assert.match(root, /<title>日本語<\/title>/);
        assert.match(root, /rel="subsection" href="{{LIBRARY_BASE}}\/opds\/ja\/index.xml"/);
    });

    it('writes a search index with the readings and the entries', () => {
        const { editions, entries, local, updated } = feeds();
        const index = opdsWriter.writeSearchIndex({ catalog: local, language: 'ja', editions, entries, updated });
        const rashomon = index.books.find((b) => b.id === 'rashomon');
        assert.equal(rashomon.text, '羅生門 らしょうもん 芥川龍之介 あくたがわ');
        assert.equal(rashomon.entry, entries.get('rashomon'));
        assert.equal(index.title, '検索結果');
    });
});
