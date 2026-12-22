// Which request paths the library serves, and how. Anything else is a 404,
// so the Worker can never be asked for a key outside the library's layout.
import { BookRoute } from './book_route.ts';
import { FileRoute } from './file_route.ts';
import { Language } from './language.ts';
import { PopularRoute } from './popular_route.ts';
import { RouteKind } from './route_kind.ts';
import { SearchRoute } from './search_route.ts';

// The placeholder the build writes where a link needs the host (see
// tool/library/lib/opds.mjs); replaced with the request's origin.
export const BASE_PLACEHOLDER = '{{LIBRARY_BASE}}';

export type Route = FileRoute | SearchRoute | PopularRoute;

const LANGUAGES = Object.values(Language);
const LANGUAGE_PATTERN = LANGUAGES.join('|');
const FEED = new RegExp(`^opds/(?:index|(?:${LANGUAGE_PATTERN})/(?:[a-z0-9]+(?:-[a-z0-9]+)*/)?[a-z0-9]+(?:-[a-z0-9]+)*)\\.xml$`);
const BOOK = new RegExp(`^books/(${LANGUAGE_PATTERN})/([a-z0-9]+(?:-[a-z0-9]+)*)\\.epub$`);
const COVER = new RegExp(`^covers/(?:${LANGUAGE_PATTERN})/[a-z0-9]+(?:-[a-z0-9]+)*\\.jpg$`);
const SEARCH = new RegExp(`^opds/(${LANGUAGE_PATTERN})/search$`);
const POPULAR = new RegExp(`^opds/(${LANGUAGE_PATTERN})/popular\\.xml$`);

const FEED_TYPE = 'application/atom+xml;profile=opds-catalog;charset=utf-8';
// Feeds change when the library is rebuilt; books and covers rarely do.
const FEED_MAX_AGE = 10 * 60;
const FILE_MAX_AGE = 24 * 60 * 60;

// The feeds the Worker writes itself: a search and the popular books.
export const WRITTEN_FEED_TYPE = FEED_TYPE;
export const WRITTEN_FEED_MAX_AGE = FEED_MAX_AGE;

export class RouteFinder {
    findRoute(pathname: string): Route | null {
        const path = pathname.replace(/^\//, '');
        const popular = POPULAR.exec(path);
        if (popular) {
            return new PopularRoute(this.findLanguage(popular[1]));
        }
        if (FEED.test(path)) {
            return new FileRoute(RouteKind.Feed, path, FEED_TYPE, FEED_MAX_AGE);
        }
        const book = BOOK.exec(path);
        if (book) {
            return new BookRoute(this.findLanguage(book[1]), book[2], FILE_MAX_AGE);
        }
        if (COVER.test(path)) {
            return new FileRoute(RouteKind.Cover, path, 'image/jpeg', FILE_MAX_AGE);
        }
        const search = SEARCH.exec(path);
        if (search) {
            return new SearchRoute(this.findLanguage(search[1]));
        }
        return null;
    }

    private findLanguage(code: string): Language {
        return LANGUAGES.find((language) => language.toString() === code) ?? Language.En;
    }
}

export const routeFinder = new RouteFinder();
