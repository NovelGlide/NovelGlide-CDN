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
    'a', 'abbr', 'b', 'blockquote', 'br', 'caption', 'cite', 'code', 'dd', 'div', 'dl', 'dt', 'em',
    'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img', 'li', 'ol', 'p',
    'pre', 'q', 'rb', 'rp', 'rt', 'ruby', 's', 'section', 'small', 'span', 'strong', 'sub', 'sup',
    'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul',
]);
const DROPPED = new Set(['script', 'style', 'noscript', 'link', 'meta', 'template', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'select', 'textarea', 'video', 'audio', 'canvas', 'svg', 'math']);
const VOID = new Set(['br', 'hr', 'img']);
const BLOCKS = 'blockquote, div, dl, figure, h1, h2, h3, h4, h5, h6, hr, ol, p, pre, section, table, ul';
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

export const parseDocument = (html) => parseHTML(html).document;

export const escapeText = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const escapeAttribute = (text) => escapeText(text).replace(/"/g, '&quot;');

// Serializes the children of `root` as XHTML. `onImage(src)` receives each
// image's source (as written) and returns the path the image will have in the
// book, or null to drop it (its alt text is kept).
export const toXhtml = (root, { onImage = () => null } = {}) => {
    const out = [];
    const ids = new Set();
    for (const child of root.childNodes) {
        writeNode(child, out, { onImage, ids });
    }
    return out.join('');
};

const writeNode = (node, out, context) => {
    if (node.nodeType === 3) {
        out.push(escapeText(node.textContent.replace(INVISIBLE, '')));
        return;
    }
    if (node.nodeType !== 1) {
        return;
    }
    const tag = node.localName.toLowerCase();
    if (DROPPED.has(tag)) {
        return;
    }
    if (tag === 'img') {
        writeImage(node, out, context);
        return;
    }
    const href = node.getAttribute?.('href');
    const unwrap = !KEPT.has(tag) || (tag === 'a' && href !== null && !href.startsWith('#'));
    if (unwrap) {
        writeChildren(node, out, context);
        return;
    }
    if (isIndentList(node) || (tag === 'dd' && isIndentList(node.parentNode))) {
        // Wikisource indents verse with <dl><dd> and no <dt>, which XHTML
        // does not allow: write it as indented blocks instead.
        out.push(`<div class="${tag === 'dl' ? 'indent-group' : 'indent'}">`);
        writeChildren(node, out, context);
        out.push('</div>');
        return;
    }
    // A span holding block content (Wikisource puts lists inside a footnote's
    // span) is not valid XHTML; it is written as a div.
    const written = tag === 'span' && node.querySelector(BLOCKS) ? 'div' : tag;
    out.push(`<${written}${writeAttributes(node, tag, context)}`);
    if (VOID.has(tag)) {
        out.push('/>');
        return;
    }
    out.push('>');
    writeChildren(node, out, context);
    out.push(`</${written}>`);
};

const isIndentList = (node) =>
    node?.localName?.toLowerCase() === 'dl' && ![...node.children].some((child) => child.localName.toLowerCase() === 'dt');

const writeChildren = (node, out, context) => {
    for (const child of node.childNodes) {
        writeNode(child, out, context);
    }
};

const writeImage = (node, out, context) => {
    const alt = node.getAttribute('alt') ?? '';
    const path = context.onImage(node.getAttribute('src') ?? '', node);
    if (!path) {
        out.push(escapeText(alt));
        return;
    }
    const className = node.getAttribute('class');
    const classPart = className ? ` class="${escapeAttribute(className)}"` : '';
    out.push(`<img src="${escapeAttribute(path)}" alt="${escapeAttribute(alt)}"${classPart}/>`);
};

const writeAttributes = (node, tag, context) => {
    const parts = [];
    for (const { name, value } of node.attributes) {
        const lower = name.toLowerCase();
        if (lower === 'id') {
            if (NAME.test(value) && !context.ids.has(value)) {
                context.ids.add(value);
                parts.push(`id="${escapeAttribute(value)}"`);
            }
        } else if (ATTRIBUTES.has(lower)) {
            parts.push(`${lower}="${escapeAttribute(value)}"`);
        } else if (lower === 'style') {
            const style = cleanStyle(value);
            if (style) {
                parts.push(`style="${escapeAttribute(style)}"`);
            }
        } else if (lower === 'href' && tag === 'a') {
            parts.push(`href="${escapeAttribute(value)}"`);
        }
    }
    return parts.length === 0 ? '' : ` ${parts.join(' ')}`;
};

export const cleanStyle = (style) =>
    style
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

// Wraps a chapter body in a complete XHTML content document.
export const toContentDocument = ({ title, body, language, stylesheet = '../style.css' }) =>
    [
        '<?xml version="1.0" encoding="utf-8"?>',
        '<!DOCTYPE html>',
        `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${language}" lang="${language}">`,
        '<head>',
        `<title>${escapeText(title)}</title>`,
        `<link rel="stylesheet" type="text/css" href="${stylesheet}"/>`,
        '</head>',
        `<body>${body}</body>`,
        '</html>',
        '',
    ].join('\n');
