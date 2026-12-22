import { FileRoute } from './file_route.ts';
import type { Language } from './language.ts';
import { RouteKind } from './route_kind.ts';

// One book's EPUB, with what a download is counted by.
export class BookRoute extends FileRoute {
    constructor(
        readonly language: Language,
        readonly bookId: string,
        maxAgeSeconds: number,
    ) {
        super(RouteKind.Book, `books/${language}/${bookId}.epub`, 'application/epub+zip', maxAgeSeconds);
    }
}
