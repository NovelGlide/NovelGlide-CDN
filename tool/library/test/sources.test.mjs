import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { LibraryBuildError } from '../lib/library_build_error.mjs';
import { aozoraSource } from '../lib/sources/aozora.mjs';
import { gutenbergSource } from '../lib/sources/gutenberg.mjs';
import { standardEbooksSource } from '../lib/sources/standard_ebooks.mjs';
import { wikisourceSource } from '../lib/sources/wikisource.mjs';

// The shape of an Aozora XHTML file, with made-up text.
function aozora(main, record = '底本：「全集」<br />入力：甲<br />校正：乙<br />') {
    return `<?xml version="1.0" encoding="Shift_JIS"?>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="ja"><head><title>作者 題</title></head><body>
<div class="metadata"><h1 class="title">題</h1><h2 class="author">作者</h2></div>
<div class="main_text">${main}</div>
<div class="bibliographical_information"><hr />${record}<a href="https://www.aozora.gr.jp/">青空文庫</a></div>
<div id="card"><a href="JavaScript:goLibCard();">●図書カード</a></div></body></html>`;
}

describe('aozora', () => {
    it('keeps ruby, emphasis and indents, and cuts at the headings', () => {
        const images = new Map();
        const file = aozoraSource.parseAozoraFile(
            aozora(
                '<h3 class="o-midashi"><a class="midashi_anchor" id="midashi1">上</a></h3><h4 class="naka-midashi"><a class="midashi_anchor" id="midashi2">一</a></h4>' +
                    '　<ruby><rb>下人</rb><rp>（</rp><rt>げにん</rt><rp>）</rp></ruby>が<em class="sesame_dot">雨</em>を<br />' +
                    '<div class="jisage_2" style="margin-left: 2em">字下げ<img src="../../../gaiji/1-84/1-84-77.png" alt="※(外字)" class="gaiji" /></div>' +
                    '<h4 class="naka-midashi"><a class="midashi_anchor" id="midashi3">二</a></h4>次<br />',
            ),
            'https://www.aozora.gr.jp/cards/000001/files/1_1.html',
            images,
        );
        assert.equal(file.title, '題');
        assert.deepEqual(
            file.chapters.map((c) => c.title),
            ['上 一', '二'],
        );
        assert.match(file.chapters[0].body, /<ruby><rb>下人<\/rb><rp>（<\/rp><rt>げにん<\/rt><rp>）<\/rp><\/ruby>/);
        assert.match(file.chapters[0].body, /<em class="sesame_dot">雨<\/em>/);
        assert.match(file.chapters[0].body, /style="margin-inline-start: 2em"/);
        assert.match(file.chapters[0].body, /<img src="..\/images\/aozora-0001.png" alt="※\(外字\)" class="gaiji"\/>/);
        assert.deepEqual([...images.entries()], [['https://www.aozora.gr.jp/gaiji/1-84/1-84-77.png', 'images/aozora-0001.png']]);
        assert.match(file.record, /入力：甲/);
        assert.doesNotMatch(file.record, /<a /);
    });

    it('drops page-layout notes and keeps the others', () => {
        const file = aozoraSource.parseAozoraFile(
            aozora(
                '<span class="notes">［＃ページの左右中央］</span><br />歌<br /><span class="notes">［＃改ページ］</span><br />本文<span class="notes">［＃「※」は底本では「＊」］</span><br />',
            ),
            'https://www.aozora.gr.jp/cards/000001/files/1_1.html',
        );
        const body = file.chapters.map((chapter) => chapter.body).join('');
        assert.doesNotMatch(body, /改ページ|左右中央/);
        assert.match(body, /底本では/);
    });

    it('fails when the record of the volunteers is missing', () => {
        assert.throws(() => aozoraSource.parseAozoraFile(aozora('本文', '底本：「全集」'), 'https://www.aozora.gr.jp/x.html'), /入力/);
    });

    it('reads every file of a book and keeps each record in the colophon', async () => {
        const files = {
            'https://www.aozora.gr.jp/a.html': aozora('一話目'),
            'https://www.aozora.gr.jp/b.html': aozora('二話目', '底本：「全集」<br />入力：丙<br />'),
        };
        const downloader = { fetchTextAsync: async (url) => files[url] };
        const edition = { book: { id: 'x', source: { files: Object.keys(files) } }, title: '題' };
        const result = await aozoraSource.readAozoraAsync(edition, downloader);
        assert.equal(result.chapters.length, 2);
        assert.match(result.colophon, /入力：甲/);
        assert.match(result.colophon, /入力：丙/);
        assert.match(result.colophon, /青空文庫のファイルをもとに/);
    });

    it('refuses a file from another site', async () => {
        const edition = { book: { id: 'x', source: { files: ['https://example.com/a.html'] } } };
        await assert.rejects(aozoraSource.readAozoraAsync(edition, {}), /not an Aozora file/);
    });
});

describe('wikisource', () => {
    const page = `<div class="mw-parser-output"><div id="headerContainer"><table><tr><td style="width:50%;"><b>西遊記</b><br />第一回<br />靈根育孕源流出 心性修持大道生<br /><span>作者：</span><a href="/wiki/x">吳承恩</a></td></tr></table></div>
<div class="mw-heading mw-heading2"><h2 id="一">一</h2><span class="mw-editsection">[编辑]</span></div><p>正文<sup class="reference"><a href="#cite_note-1">[1]</a></sup></p>
<table class="ws-noexport noprint ws-footer"><tr><td>↑返回頂部</td></tr></table></div>`;

    it('reads the chapter title from the header box', () => {
        assert.deepEqual(wikisourceSource.extractHeader(page), ['西遊記', '第一回', '靈根育孕源流出 心性修持大道生']);
    });

    it('reads the chapter title from header rows', () => {
        const rows = `<div class="mw-parser-output"><table class="ws-header"><tr><td style="width:15%;">目錄</td><td style="width:70%; text-align:center"><b>三國演義</b></td></tr><tr><td style="width:15%;">◀上一回</td><td style="width:70%; text-align:center">第一回　<b>宴桃園豪傑三結義　斬黃巾英雄首立功</b></td></tr></table><p>正文</p></div>`;
        const header = wikisourceSource.extractHeader(rows);
        assert.deepEqual(header, ['三國演義', '第一回　宴桃園豪傑三結義　斬黃巾英雄首立功']);
        const root = wikisourceSource.cleanPage(rows);
        const title = wikisourceSource.findChapterTitle({ title: '三國演義/第001回', header }, { isSubpage: true }, root);
        assert.equal(title, '第一回　宴桃園豪傑三結義　斬黃巾英雄首立功');
    });

    it('names a listed page by the catalog name when it has one', () => {
        const root = wikisourceSource.cleanPage('<p>正文</p>');
        assert.equal(wikisourceSource.findChapterTitle({ title: '狗·猫·鼠', header: [] }, { title: '狗·猫·鼠', name: '狗·貓·鼠' }, root), '狗·貓·鼠');
    });

    it('drops the proofreading notice', () => {
        const root = wikisourceSource.cleanPage('<div class="mw-parser-output"><table class="messagebox"><tr><td>本作品由于校订不足而错误百出。</td></tr></table><p>正文</p></div>');
        assert.equal(root.textContent.includes('校订'), false);
    });

    it('removes the site furniture and unwraps headings', () => {
        const root = wikisourceSource.cleanPage(page);
        assert.equal(root.querySelector('#headerContainer'), null);
        assert.equal(root.querySelector('.ws-footer'), null);
        assert.equal(root.querySelector('.mw-editsection'), null);
        assert.equal(root.querySelector('h2').parentNode, root);
        assert.ok(root.querySelector('sup.reference'));
    });

    it("cuts a modern editor's notes from a pinned page", () => {
        const root = wikisourceSource.cleanPage(
            '<div class="mw-parser-output"><h2>自序</h2><p>序</p><h2>詩文</h2><p>那能(按：哪能)徘徊<sup class="reference"><a href="#cite_note-1">[1]</a></sup></p><h2>編輯者註記</h2><p>註記</p><ol class="references"><li>窮苦人</li></ol></div>',
        );
        wikisourceSource.cutEditorNotes(root, { title: '詩', revision: 1, cut: ['(按：哪能)'], cutSections: ['編輯者註記'], cutFootnotes: true });
        assert.equal(root.textContent, '自序序詩文那能徘徊');
    });

    it('fails when a note to cut is not on the page or the page is not pinned', () => {
        const root = wikisourceSource.cleanPage('<p>正文</p>');
        assert.throws(() => wikisourceSource.cutEditorNotes(root, { title: '甲', revision: 1, cut: ['(註)'] }), LibraryBuildError);
        assert.throws(() => wikisourceSource.cutEditorNotes(root, { title: '甲', revision: 1, cutSections: ['註記'] }), LibraryBuildError);
        assert.throws(() => wikisourceSource.cutEditorNotes(root, { title: '甲', revision: 1, cutFootnotes: true }), LibraryBuildError);
        assert.throws(() => wikisourceSource.cutEditorNotes(root, { title: '甲', cut: ['正'] }), LibraryBuildError);
        wikisourceSource.cutEditorNotes(root, { title: '甲' });
        assert.equal(root.textContent, '正文');
    });

    it('cuts the notes set in small type, and keeps other small text', () => {
        const root = wikisourceSource.cleanPage('<p>甲<small><span>〈</span>〔評〕乙<span>〉</span></small>丙<small>丁</small></p>');
        wikisourceSource.cutEditorNotes(root, { title: '甲', revision: 1, cutSmallNotes: true });
        assert.equal(root.textContent, '甲丙丁');
        assert.throws(() => wikisourceSource.cutEditorNotes(root, { title: '甲', revision: 1, cutSmallNotes: true }), LibraryBuildError);
    });

    it('drops the pointer to other versions of the work', () => {
        const root = wikisourceSource.cleanPage('<div class="mw-parser-output"><div class="hatnote">可參見伊索寓言。</div><h2>序</h2><p>文</p></div>');
        const chapters = wikisourceSource.readChapters({ title: '書', header: [] }, {}, root, '書');
        assert.deepEqual(chapters.map((chapter) => chapter.title), ['序']);
    });

    it('drops the contents box, whose heading would start a chapter', () => {
        const root = wikisourceSource.cleanPage('<div class="mw-parser-output"><div id="toc" class="toc"><h2>目录</h2><ul><li>甲</li></ul></div><h2>甲</h2><p>文</p></div>');
        assert.equal(root.textContent, '甲文');
    });

    it('drops the other reading shown on hover', () => {
        const root = wikisourceSource.cleanPage('<p><span class="variant-text">趺<span class="variant-tooltip">一作「跌」</span></span>坐</p>');
        assert.equal(root.textContent, '趺坐');
    });

    it('titles a case or a chapter from its header line', () => {
        const root = wikisourceSource.cleanPage('<p>文</p>');
        function title(line) {
            return wikisourceSource.findChapterTitle({ title: '書/001', header: ['書', line] }, { title: '書/001', isSubpage: true }, root);
        }
        assert.equal(title('第一則　阿彌陀佛講和'), '第一則　阿彌陀佛講和');
        assert.equal(title('第一章'), '第一章');
    });

    it('starts a chapter at each heading of a page marked "split"', () => {
        function readTitles(page) {
            const root = wikisourceSource.cleanPage('<div class="mw-parser-output"><h2>鍾山</h2><p>甲</p><h2>報恩塔</h2><p>乙</p></div>');
            return wikisourceSource.readChapters({ title: '書/卷一', header: [] }, page, root, null).map((chapter) => chapter.title);
        }
        assert.deepEqual(readTitles({ title: '書/卷一', split: true }), ['鍾山', '報恩塔']);
        assert.deepEqual(readTitles({ title: '書/卷一' }), ['卷一']);
    });

    it('unwraps the text of a transcluded scan', () => {
        const root = wikisourceSource.cleanPage('<div class="mw-parser-output"><div class="prp-pages-output"><h2>第一章</h2><p>甲</p><h2>第二章</h2><p>乙</p></div></div>');
        assert.equal(root.querySelectorAll('h2').length, 2);
        assert.ok([...root.querySelectorAll('h2')].every((heading) => heading.parentNode === root));
    });

    it('titles a listed page with its name and a novel chapter with its 回目', () => {
        const listed = wikisourceSource.findChapterTitle(
            { title: '朝花夕拾/小引', header: ['朝花夕拾', '1927年5月1日'] },
            { title: '朝花夕拾/小引' },
            wikisourceSource.cleanPage('<p>文</p>'),
        );
        assert.equal(listed, '小引');
        const fromHeader = wikisourceSource.findChapterTitle(
            { title: '西遊記/第001回', header: ['西遊記', '第一回', '靈根育孕源流出'] },
            { title: '西遊記/第001回', isSubpage: true },
            wikisourceSource.cleanPage('<p>文</p>'),
        );
        assert.equal(fromHeader, '第一回　靈根育孕源流出');
        const root = wikisourceSource.cleanPage('<p>回目录　下一回</p><hr/><div class="center"><b>第一回　甄士隱夢幻識通靈</b></div><p>作者自云</p>');
        const fromText = wikisourceSource.findChapterTitle({ title: '紅樓夢/第001回', header: [] }, { title: '紅樓夢/第001回', isSubpage: true }, root);
        assert.equal(fromText, '第一回 甄士隱夢幻識通靈');
        assert.equal(root.textContent.trim(), '作者自云');
        assert.equal(root.querySelector('hr'), null);
    });

    it('opens a chapter with its heading unless the page has one', () => {
        assert.equal(wikisourceSource.writeHeading(wikisourceSource.cleanPage('<p>文</p>'), '第一回'), '<h2>第一回</h2>');
        assert.equal(wikisourceSource.writeHeading(wikisourceSource.cleanPage('<h2>自序</h2><p>文</p>'), '自序'), '');
    });

    it('lists subpages in numeric order, filtered by the pattern', async () => {
        const downloader = {
            fetchJsonAsync: async () => ({ query: { allpages: [{ title: '書/第010回' }, { title: '書/序' }, { title: '書/第002回' }, { title: '書/第001回' }] } }),
        };
        const pages = await wikisourceSource.listPagesAsync({ subpagesOf: '書', pattern: '^第\\d+回$' }, downloader);
        assert.deepEqual(
            pages.map((p) => p.title),
            ['書/第001回', '書/第002回', '書/第010回'],
        );
        const options = { 第002回: { revision: 7, cut: ['註'] } };
        const pinned = await wikisourceSource.listPagesAsync({ subpagesOf: '書', pattern: '^第\\d+回$', options }, downloader);
        assert.deepEqual(pinned[1], { title: '書/第002回', isSubpage: true, revision: 7, cut: ['註'] });
        await assert.rejects(wikisourceSource.listPagesAsync({ subpagesOf: '書', pattern: '^第\\d+回$', options: { 第003回: {} } }, downloader), /第003回/);
    });
});

describe('gutenberg', () => {
    it('removes the header and footer', () => {
        const body = gutenbergSource.stripGutenberg(
            '<html><body><header id="pg-header">The Project Gutenberg eBook</header><h1>Title</h1><p>Text</p><footer id="pg-footer">Project Gutenberg License</footer></body></html>',
        );
        assert.equal(body.textContent, 'TitleText');
    });

    it('fails when the name is still in the text', () => {
        assert.throws(() => gutenbergSource.stripGutenberg('<html><body><p>Produced for Project Gutenberg</p></body></html>'), /still in the text/);
    });
});

describe('standard ebooks', () => {
    it('lists the manifest with decoded paths', () => {
        const items = standardEbooksSource.listManifest(
            '<manifest><item href="text/chapter-1.xhtml" id="c1" media-type="application/xhtml+xml"/>\n<item href="images/cover.svg" id="cover.svg" media-type="image/svg+xml" properties="cover-image"/></manifest>',
        );
        assert.deepEqual(
            items.map((i) => [i.href, i.properties]),
            [
                ['text/chapter-1.xhtml', ''],
                ['images/cover.svg', 'cover-image'],
            ],
        );
    });

    it('swaps large SVG illustrations for JPEGs and rewrites references', async () => {
        function encode(text) {
            return new TextEncoder().encode(text);
        }
        const packaged = new Map([
            [
                'epub/content.opf',
                encode(
                    '<item href="images/illustration-1.svg" id="illustration-1.svg" media-type="image/svg+xml"/><item href="images/illustration-11.svg" id="i11" media-type="image/svg+xml"/>',
                ),
            ],
            ['epub/text/chapter-1.xhtml', encode('<img src="../images/illustration-1.svg"/><img src="../images/illustration-11.svg"/>')],
            ['epub/images/illustration-1.svg', new Uint8Array(300 * 1024)],
            ['epub/images/illustration-11.svg', new Uint8Array(10)],
            ['epub/images/titlepage.svg', new Uint8Array(300 * 1024)],
        ]);
        const count = await standardEbooksSource.rasterizeLargeSvgsAsync(packaged, async () => new Uint8Array([1, 2, 3]));
        assert.equal(count, 1);
        assert.ok(packaged.has('epub/images/illustration-1.jpg'));
        assert.ok(!packaged.has('epub/images/illustration-1.svg'));
        assert.ok(packaged.has('epub/images/titlepage.svg'));
        const opf = new TextDecoder().decode(packaged.get('epub/content.opf'));
        assert.match(opf, /href="images\/illustration-1.jpg" id="illustration-1.jpg" media-type="image\/jpeg"/);
        assert.match(opf, /href="images\/illustration-11.svg" id="i11" media-type="image\/svg\+xml"/);
        assert.equal(new TextDecoder().decode(packaged.get('epub/text/chapter-1.xhtml')), '<img src="../images/illustration-1.jpg"/><img src="../images/illustration-11.svg"/>');
    });
});
