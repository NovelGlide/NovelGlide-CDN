import { RouteKind } from './route_kind.ts';

// A file served from the bucket as it is: a feed, a book or a cover.
export class FileRoute {
    constructor(
        readonly kind: RouteKind.Feed | RouteKind.Book | RouteKind.Cover,
        readonly key: string,
        readonly contentType: string,
        readonly maxAgeSeconds: number,
    ) {}
}
