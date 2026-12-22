// One language's search index, as the build writes it to search/<lang>.json
// (tool/library/lib/opds.mjs writeSearchIndex).
import { PopularList } from './popular_list.ts';
import { SearchBook } from './search_book.ts';
import { SearchIndexError } from './search_index_error.ts';
import { textFolder } from './text_folder.ts';

export class SearchIndex {
    constructor(
        readonly language: string,
        readonly title: string,
        readonly updated: string,
        readonly books: SearchBook[],
        // Null in an index built before the library had a popular list.
        readonly popular: PopularList | null = null,
    ) {}

    // The popular books in the list's order.
    listPopularBooks(): SearchBook[] {
        return (this.popular?.ids ?? []).flatMap((id) => this.books.find((book) => book.id === id) ?? []);
    }

    static fromJson(json: unknown): SearchIndex {
        const value = json as { language?: unknown; title?: unknown; updated?: unknown; books?: unknown; popular?: unknown };
        if (typeof value?.language !== 'string' || typeof value.title !== 'string' || typeof value.updated !== 'string' || !Array.isArray(value.books)) {
            throw new SearchIndexError('malformed search index');
        }
        const books = value.books.map((book: { id?: unknown; text?: unknown; entry?: unknown }) => {
            if (typeof book?.id !== 'string' || typeof book.text !== 'string' || typeof book.entry !== 'string') {
                throw new SearchIndexError('malformed search index entry');
            }
            return new SearchBook(book.id, textFolder.foldText(book.text), book.entry);
        });
        return new SearchIndex(value.language, value.title, value.updated, books, SearchIndex.parsePopular(value.popular));
    }

    private static parsePopular(json: unknown): PopularList | null {
        if (json === undefined) {
            return null;
        }
        const value = json as { title?: unknown; ids?: unknown } | null;
        if (typeof value?.title !== 'string' || !Array.isArray(value.ids) || !value.ids.every((id) => typeof id === 'string')) {
            throw new SearchIndexError('malformed popular list');
        }
        return new PopularList(value.title, value.ids);
    }
}
