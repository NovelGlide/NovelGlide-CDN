// OPDS search over one language's books. A query matches a book when every
// word of it appears in the book's text (titles and author names in every
// script, readings), both folded the same way (TextFolder).
import { feedWriter } from './feed_writer.ts';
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

    writeResultsFeed(index: SearchIndex, query: string, books: SearchBook[]): string {
        const self = `search?q=${encodeURIComponent(query.slice(0, MAX_QUERY_LENGTH))}`;
        return feedWriter.writeFeed(index, { name: 'search', title: index.title, self, books });
    }
}

export const librarySearch = new LibrarySearch();
