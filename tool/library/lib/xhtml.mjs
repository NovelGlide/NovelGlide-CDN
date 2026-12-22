// =============================================================================
// tool/library/lib/xhtml.mjs
//
// Turns a fragment of a source's HTML into well-formed XHTML for an EPUB
// content document. Only a fixed set of elements and attributes survives:
// anything else is unwrapped (its text kept) or, for script-like elements,
// dropped. Links leave only in-book anchors; a link to a web page becomes its
// text, so no book points readers at a site. Images are collected for the
// caller to download and are renamed to files inside the book.
// =============================================================================
import { parseHTML } from 'linkedom';

const KEPT = new Set([
    'a',
    'abbr',
    'b',
    'blockquote',
    'br',
    'caption',
    'cite',
    'code',
    'dd',
    'div',
    'dl',
    'dt',
    'em',
    'figcaption',
    'figure',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'hr',
    'i',
    'img',
    'li',
    'ol',
    'p',
    'pre',
    'q',
    'rb',
    'rp',
    'rt',
    'ruby',
    's',
    'section',
    'small',
    'span',
    'strong',
    'sub',
    'sup',
    'table',
    'tbody',
    'td',
    'tfoot',
    'th',
    'thead',
    'tr',
    'u',
    'ul',
]);
const DROPPED = new Set([
    'script',
    'style',
    'noscript',
    'link',
    'meta',
    'template',
    'iframe',
    'object',
    'embed',
    'form',
    'input',
    'button',
    'select',
    'textarea',
    'video',
    'audio',
    'canvas',
    'svg',
    'math',
]);
const INDENT_BLOCKS = Object.freeze({ dl: '<div class="indent-group">', dd: '<div class="indent">', dt: '<div>' });
const VOID = new Set(['br', 'hr', 'img']);
const BLOCKS = 'blockquote, div, dl, figure, h1, h2, h3, h4, h5, h6, hr, ol, p, pre, section, table, ul';
const INLINES = new Set(['abbr', 'b', 'cite', 'code', 'em', 'i', 'q', 's', 'small', 'span', 'strong', 'sub', 'sup', 'u']);
const ATTRIBUTES = new Set(['class', 'id', 'lang', 'dir', 'colspan', 'rowspan', 'alt', 'title']);

// Inline style is kept only for these properties; the physical margins and
// paddings are turned into logical ones, so an indent written for horizontal
// text (Aozora's `margin-left` for 字下げ) indents the right side in vertical
// text too.
const STYLE_PROPERTIES = new Map([
    ['text-align', 'text-align'],
    ['text-indent', 'text-indent'],
    ['margin-left', 'margin-inline-start'],
    ['margin-right', 'margin-inline-end'],
    ['padding-left', 'padding-inline-start'],
    ['padding-right', 'padding-inline-end'],
    ['margin-inline-start', 'margin-inline-start'],
    ['margin-inline-end', 'margin-inline-end'],
    ['font-weight', 'font-weight'],
    ['font-style', 'font-style'],
]);
const STYLE_VALUE = /^[-a-z0-9.%\s]+$/i;
// Zero-width spaces and joiners some sources sprinkle between paragraphs.
const INVISIBLE = /[​⁠﻿]/g;
const NAME = /^[A-Za-z_][-A-Za-z0-9_.:]*$/;

export class XhtmlWriter {
    parseDocument(html) {
        return parseHTML(html).document;
    }

    escapeText(text) {
        return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    escapeAttribute(text) {
        return this.escapeText(text).replace(/"/g, '&quot;');
    }

    // Serializes the children of `root` as XHTML. `onImage(src)` receives each
    // image's source (as written) and returns the path the image will have in
    // the book, or null to drop it (its alt text is kept).
    toXhtml(root, { onImage = () => null } = {}) {
        const out = [];
        const context = { onImage, ids: new Set() };
        for (const child of root.childNodes) {
            this.writeNode(child, out, context);
        }
        return out.join('');
    }

    writeNode(node, out, context) {
        if (node.nodeType === 3) {
            out.push(this.escapeText(node.textContent.replace(INVISIBLE, '')));
            return;
        }
        if (node.nodeType !== 1) {
            return;
        }
        const tag = node.localName.toLowerCase();
        if (tag === 'img') {
            this.writeImage(node, out, context);
        } else if (this.isUnwrapped(node, tag)) {
            this.writeChildren(node, out, context);
        } else if (this.isIndentNode(node, tag)) {
            // Wikisource sets verse with a <dl> that holds only <dd> or only
            // <dt>, which XHTML does not allow: write it as blocks instead.
            out.push(INDENT_BLOCKS[tag]);
            this.writeChildren(node, out, context);
            out.push('</div>');
        } else if (!DROPPED.has(tag)) {
            this.writeElement(node, tag, out, context);
        }
    }

    // An element outside the kept set loses its tags and keeps its text, and a
    // link to anywhere but this book becomes its text.
    isUnwrapped(node, tag) {
        if (DROPPED.has(tag)) {
            return false;
        }
        const href = node.getAttribute('href');
        return !KEPT.has(tag) || (tag === 'a' && href !== null && !href.startsWith('#'));
    }

    writeElement(node, tag, out, context) {
        // An inline element holding block content is not valid XHTML
        // (Wikisource puts lists inside a footnote's span, and a right-aligned
        // date inside <small>); it is written as a div.
        const written = INLINES.has(tag) && node.querySelector(BLOCKS) ? 'div' : tag;
        out.push(`<${written}${this.writeAttributes(node, tag, context)}`);
        if (VOID.has(tag)) {
            out.push('/>');
            return;
        }
        out.push('>');
        this.writeChildren(node, out, context);
        out.push(`</${written}>`);
    }

    isIndentNode(node, tag) {
        return this.isIndentList(node) || ((tag === 'dd' || tag === 'dt') && this.isIndentList(node.parentNode));
    }

    // A list of terms and descriptions starts with a <dt> and ends with a <dd>.
    isIndentList(node) {
        if (node?.localName?.toLowerCase() !== 'dl') {
            return false;
        }
        return node.firstElementChild?.localName.toLowerCase() !== 'dt' || node.lastElementChild.localName.toLowerCase() !== 'dd';
    }

    writeChildren(node, out, context) {
        for (const child of node.childNodes) {
            this.writeNode(child, out, context);
        }
    }

    writeImage(node, out, context) {
        const alt = node.getAttribute('alt') ?? '';
        const path = context.onImage(node.getAttribute('src') ?? '', node);
        if (!path) {
            out.push(this.escapeText(alt));
            return;
        }
        const className = node.getAttribute('class');
        const classPart = className ? ` class="${this.escapeAttribute(className)}"` : '';
        out.push(`<img src="${this.escapeAttribute(path)}" alt="${this.escapeAttribute(alt)}"${classPart}/>`);
    }

    writeAttributes(node, tag, context) {
        const parts = [];
        for (const { name, value } of node.attributes) {
            const part = this.writeAttribute(name.toLowerCase(), value, tag, context);
            if (part) {
                parts.push(part);
            }
        }
        return parts.length === 0 ? '' : ` ${parts.join(' ')}`;
    }

    writeAttribute(name, value, tag, context) {
        if (name === 'id') {
            return this.writeId(value, context);
        }
        if (ATTRIBUTES.has(name) || (name === 'href' && tag === 'a')) {
            return `${name}="${this.escapeAttribute(value)}"`;
        }
        if (name === 'style') {
            const style = this.cleanStyle(value);
            return style ? `style="${this.escapeAttribute(style)}"` : null;
        }
        return null;
    }

    // Ids must be XML names and unique within the document.
    writeId(value, context) {
        if (!NAME.test(value) || context.ids.has(value)) {
            return null;
        }
        context.ids.add(value);
        return `id="${this.escapeAttribute(value)}"`;
    }

    cleanStyle(style) {
        return style
            .split(';')
            .map((declaration) => {
                const colon = declaration.indexOf(':');
                if (colon < 0) {
                    return null;
                }
                const property = STYLE_PROPERTIES.get(declaration.slice(0, colon).trim().toLowerCase());
                const value = declaration.slice(colon + 1).trim();
                return property && STYLE_VALUE.test(value) ? `${property}: ${value}` : null;
            })
            .filter(Boolean)
            .join('; ');
    }

    // Wraps a chapter body in a complete XHTML content document.
    toContentDocument({ title, body, language, stylesheet = '../style.css' }) {
        return [
            '<?xml version="1.0" encoding="utf-8"?>',
            '<!DOCTYPE html>',
            `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${language}" lang="${language}">`,
            '<head>',
            `<title>${this.escapeText(title)}</title>`,
            `<link rel="stylesheet" type="text/css" href="${stylesheet}"/>`,
            '</head>',
            `<body>${body}</body>`,
            '</html>',
            '',
        ].join('\n');
    }
}

export const xhtmlWriter = new XhtmlWriter();
