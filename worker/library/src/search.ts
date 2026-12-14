// OPDS search over one language's books. A query matches a book when every
// word of it appears in the book's text (titles and author names in every
// script, readings), both folded the same way (TextFolder).
import { BASE_PLACEHOLDER } from './routes.ts';
import type { SearchBook } from './search_book.ts';
import type { SearchIndex } from './search_index.ts';
import { textFolder } from './text_folder.ts';

export const MAX_QUERY_LENGTH = 100;

export class LibrarySearch {
    splitQuery(query: string): string[] {
        return query
            .slice(0, MAX_QUERY_LENGTH)
            .normalize('NFKC')
            .split(/\s+/)
            .map((word) => textFolder.foldText(word))
            .filter((word) => word !== '');
    }

    findBooks(index: SearchIndex, query: string): SearchBook[] {
        const words = this.splitQuery(query);
        if (words.length === 0) {
            return [];
        }
        return index.books.filter((book) => words.every((word) => book.text.includes(word)));
    }

    escapeXml(text: string): string {
        return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    // The results as an OPDS acquisition feed, links still written against
    // the placeholder (the caller puts the origin in).
    writeResultsFeed(index: SearchIndex, query: string, books: SearchBook[]): string {
        const language = index.language;
        const self = `${BASE_PLACEHOLDER}/opds/${language}/search?q=${encodeURIComponent(query.slice(0, MAX_QUERY_LENGTH))}`;
        const acquisition = 'application/atom+xml;profile=opds-catalog;kind=acquisition';
        return [
            '<?xml version="1.0" encoding="utf-8"?>',
            `<feed xmlns="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/terms/" xmlns:opds="http://opds-spec.org/2010/catalog" xml:lang="${this.escapeXml(language)}">`,
            `<id>urn:novelglide:library:${this.escapeXml(language)}:search</id>`,
            `<title>${this.escapeXml(index.title)}</title>`,
            `<updated>${this.escapeXml(index.updated)}</updated>`,
            '<author><name>NovelGlide</name></author>',
            `<link rel="self" href="${this.escapeXml(self)}" type="${acquisition}"/>`,
            `<link rel="start" href="${BASE_PLACEHOLDER}/opds/${language}/index.xml" type="${acquisition}"/>`,
            ...books.map((book) => book.entry),
            '</feed>',
            '',
        ].join('\n');
    }
}

export const librarySearch = new LibrarySearch();
