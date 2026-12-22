// =============================================================================
// tool/library/lib/sources/wikisource.mjs
//
// 維基文庫 (zh.wikisource.org): reads each listed page through the MediaWiki
// API (action=parse), strips the site's own furniture (header box, navigation,
// edit links, licence boxes), and converts the glyphs to the edition's script
// (chinese_script.mjs).
//
// The original works are public domain; the punctuation and corrections
// Wikisource's editors added are CC BY-SA 4.0. So each book says where every
// page came from (with the revision used) and that the book itself is
// distributed under CC BY-SA 4.0 too.
// =============================================================================
import { chapterSplitter } from '../chapters.mjs';
import { chineseScriptConverter } from '../chinese_script.mjs';
import { LibraryBuildError } from '../library_build_error.mjs';
import { xhtmlWriter } from '../xhtml.mjs';

const API = 'https://zh.wikisource.org/w/api.php';
const FURNITURE = [
    // The contents box MediaWiki adds to a page with several headings; its own
    // heading (目录) would start a chapter.
    '#toc',
    '#headerContainer',
    '.ws-noexport',
    '.noprint',
    '.mw-editsection',
    '.navbox',
    '.licenseContainer',
    '.wst-header',
    '.ws-header',
    '.mw-empty-elt',
    '.metadata',
    // "See … for other versions of this work", above the text.
    '.hatnote',
    // The other reading of a word that differs between editions (一作「跌」),
    // shown on hover on the site.
    '.variant-tooltip',
    'table.ambox',
    'table.messagebox',
    'style',
    'link',
].join(', ');
const MAX_SUBPAGES = 500;

const COLOPHON = {
    'zh-Hant': {
        heading: '關於這本書',
        intro: '本書的文字取自維基文庫，原作品屬於公有領域。維基文庫編者加上的標點與校訂，以創用 CC 姓名標示-相同方式分享 4.0 國際授權條款（CC BY-SA 4.0）釋出。本電子書由 NovelGlide 轉為 EPUB 格式，並把舊字形換成通行字形，同樣以 CC BY-SA 4.0 授權散布。',
        license: 'https://creativecommons.org/licenses/by-sa/4.0/deed.zh-hant',
        sources: '來源（作者為維基文庫的貢獻者，詳見各頁面的編輯歷史）：',
    },
    'zh-Hans': {
        heading: '关于这本书',
        intro: '本书的文字取自维基文库，原作品属于公有领域。维基文库编者加上的标点与校订，以知识共享署名-相同方式共享 4.0 国际许可协议（CC BY-SA 4.0）发布。本电子书由 NovelGlide 转为 EPUB 格式，并转换为简体字，同样以 CC BY-SA 4.0 许可协议发布。',
        license: 'https://creativecommons.org/licenses/by-sa/4.0/deed.zh-hans',
        sources: '来源（作者为维基文库的贡献者，详见各页面的编辑历史）：',
    },
};

// A chapter line: 第一回, 第二十三回, 第三則, 第五章 (in the header box or the text).
const CHAPTER_LINE = /^第[一二三四五六七八九十百零〇两兩]+[回則章]/;
// How Wikisource's small-note template opens: a 〈 that only a copy shows.
const SMALL_NOTE_MARK = '〈';
const CHAPTER_LINKS = /^(?:上一回|下一回|回目[录錄])+$/;

export class WikisourceSource {
    async readWikisourceAsync(edition, downloader) {
        const pages = await this.listPagesAsync(edition.book.source, downloader);
        const single = pages.length === 1;
        const chapters = [];
        const used = [];
        for (const page of pages) {
            const parsed = await this.parsePageAsync(page, downloader);
            used.push({ title: parsed.title, revision: parsed.revision });
            const root = this.cleanPage(parsed.html);
            this.cutEditorNotes(root, page);
            chapters.push(...this.readChapters(parsed, page, root, single ? edition.title : null));
        }
        const language = edition.language;
        return {
            chapters: chapters.map((chapter) => ({
                ...chapter,
                title: chineseScriptConverter.convertScript(chapter.title, language).trim(),
                body: chineseScriptConverter.convertScript(chapter.body, language),
            })),
            images: [],
            colophon: this.writeColophon(language, used),
        };
    }

    // The chapters on one page: one for each h2 of a book kept on a single page
    // (`bookTitle` is then its title) or of a page marked `split`, else the
    // whole page.
    readChapters(parsed, page, root, bookTitle) {
        if (bookTitle === null && !page.split) {
            const title = this.findChapterTitle(parsed, page, root);
            return [{ title, body: this.writeHeading(root, title) + xhtmlWriter.toXhtml(root) }];
        }
        const opening = bookTitle ?? this.findChapterTitle(parsed, page, root);
        const chapters = [];
        for (const { title, nodes } of chapterSplitter.splitAtHeadings(root, 'h2', opening)) {
            for (const [index, part] of chapterSplitter.splitIntoParts(nodes).entries()) {
                chapters.push({ title, body: this.writeNodes(root, part), continued: index > 0 });
            }
        }
        return chapters;
    }

    // The pages of a book, in reading order: either the list in the catalog, or
    // the subpages of one page whose remainder matches `pattern` (第001回…),
    // ordered by the number in it. `options` holds what one of those subpages
    // needs besides its title (a `revision` and the notes to cut), by its name.
    async listPagesAsync(source, downloader) {
        if (Array.isArray(source.pages)) {
            return source.pages;
        }
        const pattern = new RegExp(source.pattern);
        const url = `${API}?action=query&format=json&formatversion=2&list=allpages&apnamespace=0&aplimit=${MAX_SUBPAGES}&apprefix=${encodeURIComponent(`${source.subpagesOf}/`)}`;
        const json = await downloader.fetchJsonAsync(url);
        const pages = json.query.allpages
            .map(({ title }) => ({ title, rest: title.slice(source.subpagesOf.length + 1) }))
            .filter(({ rest }) => pattern.test(rest))
            .sort((a, b) => Number(a.rest.match(/\d+/)?.[0] ?? 0) - Number(b.rest.match(/\d+/)?.[0] ?? 0))
            .map(({ title, rest }) => ({ title, isSubpage: true, ...source.options?.[rest] }));
        for (const name of Object.keys(source.options ?? {})) {
            if (!pages.some(({ title }) => title === `${source.subpagesOf}/${name}`)) {
                throw new LibraryBuildError(`${source.subpagesOf}: "options" names "${name}", which is not one of its pages`);
            }
        }
        if (pages.length === 0) {
            throw new LibraryBuildError(`${source.subpagesOf}: no subpage matches ${source.pattern}`);
        }
        return pages;
    }

    async parsePageAsync(page, downloader) {
        const target = page.revision ? `oldid=${page.revision}` : `page=${encodeURIComponent(page.title)}&redirects=1`;
        const base = `${API}?action=parse&format=json&formatversion=2&disablelimitreport=1&disableeditsection=1&${target}`;
        let section = '';
        if (page.section) {
            const sections = await downloader.fetchJsonAsync(`${base}&prop=sections`);
            const found = sections.parse.sections.find((s) => s.line.replace(/<[^>]+>/g, '').trim() === page.section);
            if (!found) {
                throw new LibraryBuildError(`${page.title}: no section "${page.section}"`);
            }
            section = `&section=${found.index}`;
        }
        const json = await downloader.fetchJsonAsync(`${base}&prop=text|revid${section}`);
        if (json.error) {
            throw new LibraryBuildError(`${page.title}: ${json.error.info}`);
        }
        return { title: json.parse.title, revision: json.parse.revid, html: json.parse.text, header: this.extractHeader(json.parse.text) };
    }

    cleanPage(html) {
        const document = xhtmlWriter.parseDocument(`<div id="ws-root">${html}</div>`);
        const root = document.getElementById('ws-root');
        for (const node of root.querySelectorAll(FURNITURE)) {
            node.remove();
        }
        // Parsoid wraps each heading in a div with the edit link; unwrap it so the
        // heading is a direct child and the chapter split sees it.
        const output = root.querySelector('.mw-parser-output') ?? root;
        // A transcluded scan (ProofreadPage) puts the whole text in one more
        // div; unwrap it too.
        for (const wrapper of output.querySelectorAll('.mw-heading, .prp-pages-output')) {
            wrapper.replaceWith(...wrapper.childNodes);
        }
        this.dropChapterLinks(output);
        return output;
    }

    // A modern edition's notes that Wikisource copied into the text are not
    // part of the public-domain work, so a page can list what to take out:
    // `cut` (exact text, such as "(林瑞明註：不行)"), `cutSections` (an h2 and
    // everything up to the next one), `cutFootnotes` (every footnote) and
    // `cutSmallNotes` (every note set in small type inside the text).
    // Each is pinned to the page's revision and fails the build when it no
    // longer matches, so a later edit on Wikisource can't slip a note back in.
    cutEditorNotes(root, page) {
        const { cut = [], cutSections = [], cutFootnotes = false, cutSmallNotes = false } = page;
        if (cut.length === 0 && cutSections.length === 0 && !cutFootnotes && !cutSmallNotes) {
            return;
        }
        if (!page.revision) {
            throw new LibraryBuildError(`${page.title}: cutting notes needs a "revision"`);
        }
        if (cutFootnotes) {
            this.cutFootnotes(root, page.title);
        }
        if (cutSmallNotes) {
            this.cutSmallNotes(root, page.title);
        }
        for (const text of cut) {
            this.cutText(root, page.title, text);
        }
        for (const heading of cutSections) {
            this.cutSection(root, page.title, heading);
        }
    }

    cutText(root, title, text) {
        const document = root.ownerDocument;
        const walker = document.createTreeWalker(root, 4);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (node.nodeValue.includes(text)) {
                node.nodeValue = node.nodeValue.replace(text, '');
                return;
            }
        }
        throw new LibraryBuildError(`${title}: no text "${text}" to cut`);
    }

    cutSection(root, title, text) {
        const heading = [...root.querySelectorAll('h2')].find((node) => node.textContent.trim() === text);
        if (!heading) {
            throw new LibraryBuildError(`${title}: no section "${text}" to cut`);
        }
        let node = heading.nextSibling;
        while (node && node.localName !== 'h2') {
            const next = node.nextSibling;
            node.remove();
            node = next;
        }
        heading.remove();
    }

    cutFootnotes(root, title) {
        const marks = root.querySelectorAll('sup.reference');
        const lists = root.querySelectorAll('ol.references, .mw-references-wrap, .references-small');
        if (marks.length === 0 || lists.length === 0) {
            throw new LibraryBuildError(`${title}: no footnotes to cut`);
        }
        for (const node of [...marks, ...lists]) {
            node.remove();
        }
    }

    cutSmallNotes(root, title) {
        const notes = [...root.querySelectorAll('small')].filter((node) => node.textContent.trim().startsWith(SMALL_NOTE_MARK));
        if (notes.length === 0) {
            throw new LibraryBuildError(`${title}: no small notes to cut`);
        }
        for (const node of notes) {
            node.remove();
        }
    }

    // Some novels open each chapter with links to the previous and next
    // chapter and the contents (上一回　回目录　下一回) and a rule under them.
    dropChapterLinks(root) {
        for (const paragraph of root.querySelectorAll('p')) {
            if (CHAPTER_LINKS.test(paragraph.textContent.replace(/\s+/g, ''))) {
                const next = paragraph.nextElementSibling;
                if (next?.localName === 'hr') {
                    next.remove();
                }
                paragraph.remove();
            }
        }
    }

    // The chapter title Wikisource's header, read before the header is
    // removed, one line each: the work's title, then the chapter lines. Two
    // templates are in use: a box whose middle cell holds the lines and the
    // author (西遊記), and rows whose middle cell holds one line each (三國演義).
    extractHeader(html) {
        const document = xhtmlWriter.parseDocument(`<div>${html}</div>`);
        const cell = document.querySelector('#headerContainer td[style*="50%"]');
        const lines = cell ? cell.innerHTML.split(/<br\s*\/?>/i) : [...document.querySelectorAll('.ws-header td[style*="70%"]')].map((row) => row.innerHTML);
        return lines
            .map((line) =>
                line
                    .replace(/<[^>]+>/g, '')
                    .replace(/[^\S\u3000]+/g, ' ')
                    .trim(),
            )
            .filter((line) => line !== '' && !line.startsWith('作者'));
    }

    // A page the catalog lists is titled with its page name (狂人日記, 小引),
    // or with the catalog's `name` where the page name is not in the book's
    // glyphs (a few of 朝花夕拾's pages are named in Simplified: 狗·猫·鼠);
    // a numbered subpage of a novel with its 回目, from the header box or, when
    // the page has none, from the bold line that opens the text (taken out
    // of the text, as the chapter heading replaces it).
    findChapterTitle(parsed, page, root) {
        if (page.section) {
            return page.section;
        }
        const slash = parsed.title.lastIndexOf('/');
        const pageName = slash < 0 ? parsed.title : parsed.title.slice(slash + 1);
        if (!page.isSubpage) {
            return page.name ?? pageName;
        }
        // The first header line is the work's own title; the rest name the chapter.
        const lines = parsed.header.slice(1);
        if (lines.length > 0 && CHAPTER_LINE.test(lines[0])) {
            return lines.join('　');
        }
        return this.takeOpeningTitle(root) ?? pageName;
    }

    takeOpeningTitle(root) {
        const line = [...root.querySelectorAll('b, strong')].find((node) => CHAPTER_LINE.test(node.textContent.trim()));
        if (!line) {
            return null;
        }
        const title = line.textContent.replace(/\s+/g, ' ').trim();
        const holder = line.parentNode !== root && line.parentNode.textContent.trim() === line.textContent.trim() ? line.parentNode : line;
        holder.remove();
        return title;
    }

    // The chapter's heading, unless the page opens with one of its own.
    writeHeading(root, title) {
        const first = root.firstElementChild;
        if (first && /^h[1-3]$/i.test(first.localName)) {
            return '';
        }
        return `<h2>${xhtmlWriter.escapeText(title)}</h2>`;
    }

    writeNodes(root, nodes) {
        const holder = root.ownerDocument.createElement('div');
        for (const node of nodes) {
            holder.appendChild(node);
        }
        return xhtmlWriter.toXhtml(holder);
    }

    pageUrl({ title, revision }) {
        return `https://zh.wikisource.org/w/index.php?title=${encodeURIComponent(title)}&oldid=${revision}`;
    }

    writeColophon(language, pages) {
        const text = COLOPHON[language];
        const items = pages.map((page) => `<li>${xhtmlWriter.escapeText(page.title)}<br/>${xhtmlWriter.escapeText(this.pageUrl(page))}</li>`).join('');
        return [
            `<section class="colophon" id="colophon" lang="${xhtmlWriter.escapeAttribute(language)}">`,
            `<h2>${text.heading}</h2>`,
            `<p>${text.intro}</p>`,
            `<p>${xhtmlWriter.escapeText(text.license)}</p>`,
            `<p>${text.sources}</p>`,
            `<ul>${items}</ul>`,
            '</section>',
        ].join('');
    }
}

export const wikisourceSource = new WikisourceSource();
