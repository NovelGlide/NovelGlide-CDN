// Which request paths the library serves, and how. Anything else is a 404,
// so the Worker can never be asked for a key outside the library's layout.

export const LANGUAGES = ['ja', 'zh-Hant', 'zh-Hans', 'en'] as const;
export type Language = (typeof LANGUAGES)[number];

// The placeholder the build writes where a link needs the host (see
// tool/library/lib/opds.mjs); replaced with the request's origin.
export const BASE_PLACEHOLDER = '{{LIBRARY_BASE}}';

export enum RouteKind {
    Feed = 'feed',
    Book = 'book',
    Cover = 'cover',
    Search = 'search',
}

export class FileRoute {
    constructor(
        readonly kind: RouteKind.Feed | RouteKind.Book | RouteKind.Cover,
        readonly key: string,
        readonly contentType: string,
        readonly maxAgeSeconds: number,
    ) {}
}

export class SearchRoute {
    readonly kind = RouteKind.Search;

    constructor(readonly language: Language) {}
}

export type Route = FileRoute | SearchRoute;

const LANGUAGE_PATTERN = LANGUAGES.join('|');
const FEED = new RegExp(`^opds/(?:index|(?:${LANGUAGE_PATTERN})/(?:[a-z0-9]+(?:-[a-z0-9]+)*/)?[a-z0-9]+(?:-[a-z0-9]+)*)\\.xml$`);
const BOOK = new RegExp(`^books/(?:${LANGUAGE_PATTERN})/[a-z0-9]+(?:-[a-z0-9]+)*\\.epub$`);
const COVER = new RegExp(`^covers/(?:${LANGUAGE_PATTERN})/[a-z0-9]+(?:-[a-z0-9]+)*\\.jpg$`);
const SEARCH = new RegExp(`^opds/(${LANGUAGE_PATTERN})/search$`);

const FEED_TYPE = 'application/atom+xml;profile=opds-catalog;charset=utf-8';
// Feeds change when the library is rebuilt; books and covers rarely do.
const FEED_MAX_AGE = 10 * 60;
const FILE_MAX_AGE = 24 * 60 * 60;

export const findRoute = (pathname: string): Route | null => {
    const path = pathname.replace(/^\//, '');
    if (FEED.test(path)) {
        return new FileRoute(RouteKind.Feed, path, FEED_TYPE, FEED_MAX_AGE);
    }
    if (BOOK.test(path)) {
        return new FileRoute(RouteKind.Book, path, 'application/epub+zip', FILE_MAX_AGE);
    }
    if (COVER.test(path)) {
        return new FileRoute(RouteKind.Cover, path, 'image/jpeg', FILE_MAX_AGE);
    }
    const search = SEARCH.exec(path);
    if (search) {
        return new SearchRoute(search[1] as Language);
    }
    return null;
};

export const SEARCH_TYPE = FEED_TYPE;
export const SEARCH_MAX_AGE = FEED_MAX_AGE;
