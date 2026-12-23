import { RouteKind } from './route_kind.ts';

// A file served from the bucket as it is: a feed, a book, a cover or a category's photo.
export class FileRoute {
    constructor(
        readonly kind: RouteKind.Feed | RouteKind.Book | RouteKind.Cover | RouteKind.CategoryPhoto,
        readonly key: string,
        readonly contentType: string,
        readonly maxAgeSeconds: number,
    ) {}
}
