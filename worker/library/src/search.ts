// OPDS search over one language's books. The build writes search/<lang>.json
// (tool/library/lib/opds.mjs writeSearchIndex): each book's text to match
// (titles and author names in every script, readings) and its ready <entry>.
// A query matches a book when every word of it appears in that text, after
// both are folded the same way: NFKC, lower case, katakana as hiragana, and
// spaces and punctuation removed.
import { BASE_PLACEHOLDER } from './routes.ts';

export class SearchBook {
    constructor(
        readonly id: string,
        readonly text: string,
        readonly entry: string,
    ) {}
}

export class SearchIndex {
    constructor(
        readonly language: string,
        readonly title: string,
        readonly updated: string,
        readonly books: SearchBook[],
    ) {}

    static fromJson(json: unknown): SearchIndex {
        const value = json as { language?: unknown; title?: unknown; updated?: unknown; books?: unknown };
        if (typeof value?.language !== 'string' || typeof value.title !== 'string' || typeof value.updated !== 'string' || !Array.isArray(value.books)) {
            throw new Error('malformed search index');
        }
        const books = value.books.map((book: { id?: unknown; text?: unknown; entry?: unknown }) => {
            if (typeof book?.id !== 'string' || typeof book.text !== 'string' || typeof book.entry !== 'string') {
                throw new Error('malformed search index entry');
            }
            return new SearchBook(book.id, foldText(book.text), book.entry);
        });
        return new SearchIndex(value.language, value.title, value.updated, books);
    }
}

export const MAX_QUERY_LENGTH = 100;
const KATAKANA = /[ァ-ヶ]/g;
const SEPARATORS = /[\s\p{P}\p{S}]+/gu;

export const foldText = (text: string): string =>
    text
        .normalize('NFKC')
        .toLowerCase()
        .replace(KATAKANA, (letter) => String.fromCharCode(letter.charCodeAt(0) - 0x60))
        .replace(SEPARATORS, '');

export const splitQuery = (query: string): string[] =>
    query
        .slice(0, MAX_QUERY_LENGTH)
        .normalize('NFKC')
        .split(/\s+/)
        .map(foldText)
        .filter((word) => word !== '');

export const findBooks = (index: SearchIndex, query: string): SearchBook[] => {
    const words = splitQuery(query);
    if (words.length === 0) {
        return [];
    }
    return index.books.filter((book) => words.every((word) => book.text.includes(word)));
};

const escapeXml = (text: string): string =>
    text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// The results as an OPDS acquisition feed, links still written against the
// placeholder (the caller puts the origin in).
export const writeResultsFeed = (index: SearchIndex, query: string, books: SearchBook[]): string => {
    const language = index.language;
    const self = `${BASE_PLACEHOLDER}/opds/${language}/search?q=${encodeURIComponent(query.slice(0, MAX_QUERY_LENGTH))}`;
    const acquisition = 'application/atom+xml;profile=opds-catalog;kind=acquisition';
    return [
        '<?xml version="1.0" encoding="utf-8"?>',
        `<feed xmlns="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/terms/" xmlns:opds="http://opds-spec.org/2010/catalog" xml:lang="${escapeXml(language)}">`,
        `<id>urn:novelglide:library:${escapeXml(language)}:search</id>`,
        `<title>${escapeXml(index.title)}</title>`,
        `<updated>${escapeXml(index.updated)}</updated>`,
        '<author><name>NovelGlide</name></author>',
        `<link rel="self" href="${escapeXml(self)}" type="${acquisition}"/>`,
        `<link rel="start" href="${BASE_PLACEHOLDER}/opds/${language}/index.xml" type="${acquisition}"/>`,
        ...books.map((book) => book.entry),
        '</feed>',
        '',
    ].join('\n');
};
