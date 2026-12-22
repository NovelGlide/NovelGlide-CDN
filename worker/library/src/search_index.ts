// One language's search index, as the build writes it to search/<lang>.json
// (tool/library/lib/opds.mjs writeSearchIndex).
import { SearchBook } from './search_book.ts';
import { SearchIndexError } from './search_index_error.ts';
import { textFolder } from './text_folder.ts';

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
            throw new SearchIndexError('malformed search index');
        }
        const books = value.books.map((book: { id?: unknown; text?: unknown; entry?: unknown }) => {
            if (typeof book?.id !== 'string' || typeof book.text !== 'string' || typeof book.entry !== 'string') {
                throw new SearchIndexError('malformed search index entry');
            }
            return new SearchBook(book.id, textFolder.foldText(book.text), book.entry);
        });
        return new SearchIndex(value.language, value.title, value.updated, books);
    }
}
