import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { chapterSplitter } from '../lib/chapters.mjs';
import { chineseScriptConverter } from '../lib/chinese_script.mjs';
import { xhtmlWriter } from '../lib/xhtml.mjs';

function fragment(html) {
    return xhtmlWriter.parseDocument(`<html><body><div id="root">${html}</div></body></html>`).getElementById('root');
}

describe('toXhtml', () => {
    it('keeps ruby and closes void elements', () => {
        assert.equal(
            xhtmlWriter.toXhtml(fragment('<ruby><rb>下人</rb><rp>（</rp><rt>げにん</rt><rp>）</rp></ruby><br>')),
            '<ruby><rb>下人</rb><rp>（</rp><rt>げにん</rt><rp>）</rp></ruby><br/>',
        );
    });

    it('drops scripts, unwraps unknown elements and links to the web', () => {
        assert.equal(
            xhtmlWriter.toXhtml(fragment('<script>x()</script><font>a</font><a href="https://example.com/">b</a><a href="#n1">c</a><a id="m">d</a>')),
            'ab<a href="#n1">c</a><a id="m">d</a>',
        );
    });

    it('escapes text and attributes, removes zero-width spaces and repeated ids', () => {
        assert.equal(xhtmlWriter.toXhtml(fragment('<p class="a&quot;b" id="x">1 &lt; 2 &amp;​</p><p id="x">y</p>')), '<p class="a&quot;b" id="x">1 &lt; 2 &amp;</p><p>y</p>');
    });

    it('keeps only safe styles and makes margins logical', () => {
        assert.equal(xhtmlWriter.cleanStyle('margin-left: 3em; color: red; text-align:right; background:url(x)'), 'margin-inline-start: 3em; text-align: right');
    });

    it('hands images to the caller and keeps alt text when one is dropped', () => {
        const seen = [];
        const out = xhtmlWriter.toXhtml(fragment('<img src="a.png" alt="※" class="gaiji"><img src="b.png" alt="外">'), {
            onImage: (src) => {
                seen.push(src);
                return src === 'a.png' ? '../images/1.png' : null;
            },
        });
        assert.deepEqual(seen, ['a.png', 'b.png']);
        assert.equal(out, '<img src="../images/1.png" alt="※" class="gaiji"/>外');
    });
});

describe('splitAtHeadings', () => {
    function titles(root, selector) {
        return chapterSplitter.splitAtHeadings(root, selector, 'Book').map((chapter) => chapter.title);
    }

    it('starts a chapter at each heading and keeps the text before the first', () => {
        const root = fragment('<p>preface</p><h3 class="h">一</h3><p>a</p><div><h3 class="h">二</h3></div><p>b</p>');
        assert.deepEqual(titles(root, '.h'), ['Book', '一', '二']);
    });

    it('joins a heading that directly follows another', () => {
        const root = fragment('<h3 class="o">上</h3><h4 class="n">一</h4><p>a</p><h4 class="n">二</h4><p>b</p>');
        assert.deepEqual(titles(root, '.o, .n'), ['上 一', '二']);
    });

    it('gives a text with no heading one chapter', () => {
        assert.deepEqual(titles(fragment('<p>a</p>'), 'h2'), ['Book']);
    });
});

describe('indent lists', () => {
    it('writes a <dl> with no <dt> as indented blocks', () => {
        assert.equal(
            xhtmlWriter.toXhtml(fragment('<dl><dd>詩一</dd><dd>詩二</dd></dl>')),
            '<div class="indent-group"><div class="indent">詩一</div><div class="indent">詩二</div></div>',
        );
        assert.equal(xhtmlWriter.toXhtml(fragment('<dl><dt>t</dt><dd>d</dd></dl>')), '<dl><dt>t</dt><dd>d</dd></dl>');
    });
});

describe('verse set in <dt>', () => {
    it('writes a <dl> with no <dd> as blocks', () => {
        assert.equal(
            xhtmlWriter.toXhtml(fragment('<dl><dd><dl><dt>詩一</dt><dt>詩二</dt></dl></dd></dl>')),
            '<div class="indent-group"><div class="indent"><div class="indent-group"><div>詩一</div><div>詩二</div></div></div></div>',
        );
    });

    it('writes a <dl> that ends with a <dt> as blocks', () => {
        assert.equal(
            xhtmlWriter.toXhtml(fragment('<dl><dt>甲</dt><dd>乙</dd><dt>丙</dt></dl>')),
            '<div class="indent-group"><div>甲</div><div class="indent">乙</div><div>丙</div></div>',
        );
    });
});

describe('inline elements holding blocks', () => {
    it('writes <small> that holds a block as a div', () => {
        assert.equal(xhtmlWriter.toXhtml(fragment('<small><div><p>十一月六日</p></div></small>')), '<div><div><p>十一月六日</p></div></div>');
        assert.equal(xhtmlWriter.toXhtml(fragment('<p><small>字</small></p>')), '<p><small>字</small></p>');
    });

    it('writes a span that holds a list as a div', () => {
        assert.equal(
            xhtmlWriter.toXhtml(fragment('<li><span class="reference-text">回目：<ul><li>甲</li></ul></span></li>')),
            '<li><div class="reference-text">回目：<ul><li>甲</li></ul></div></li>',
        );
        assert.equal(xhtmlWriter.toXhtml(fragment('<p><span class="a">字</span></p>')), '<p><span class="a">字</span></p>');
    });
});

describe('splitIntoParts', () => {
    it('cuts a long run after line breaks, never inside a block', () => {
        const root = fragment(`${'一行の文章です。<br/>'.repeat(30)}<div>${'長'.repeat(500)}</div>終わり<br/>`);
        const parts = chapterSplitter.splitIntoParts([...root.childNodes], 200);
        assert.ok(parts.length > 2);
        for (const part of parts.slice(0, -1)) {
            assert.ok(chapterSplitter.isBreak(part.at(-1)));
        }
        assert.equal(parts.flat().length, root.childNodes.length);
    });

    it('leaves a short run whole', () => {
        const root = fragment('短い<br/>文<br/>');
        assert.equal(chapterSplitter.splitIntoParts([...root.childNodes]).length, 1);
    });
});

describe('old printed forms', () => {
    it('replaces the old forms opencc leaves alone', () => {
        assert.equal(chineseScriptConverter.replaceOldForms('魯鎭的册子，衞兵敍舊'), '魯鎮的冊子，衛兵敘舊');
    });
});
