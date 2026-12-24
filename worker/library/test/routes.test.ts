import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { BookRoute } from '../src/book_route.ts';
import { FileRoute } from '../src/file_route.ts';
import { RouteKind } from '../src/route_kind.ts';
import { routeFinder } from '../src/routes.ts';
import { SearchRoute } from '../src/search_route.ts';

describe('findRoute', () => {
    it('serves the root and every language feed', () => {
        for (const path of ['/opds/index.xml', '/opds/ja/index.xml', '/opds/zh-Hant/index-2.xml', '/opds/en/category/short-stories.xml', '/opds/zh-Hans/author/lu-xun.xml']) {
            const route = routeFinder.findRoute(path);
            assert.ok(route instanceof FileRoute, path);
            assert.equal(route.kind, RouteKind.Feed);
            assert.equal(route.key, path.slice(1));
        }
    });

    it('serves books and covers with their types', () => {
        const book = routeFinder.findRoute('/books/ja/rashomon.epub');
        assert.ok(book instanceof BookRoute);
        assert.equal(book.language, 'ja');
        assert.equal(book.bookId, 'rashomon');
        assert.equal(book.key, 'books/ja/rashomon.epub');
        assert.equal(book.contentType, 'application/epub+zip');
        const cover = routeFinder.findRoute('/covers/en/dracula.jpg');
        assert.ok(cover instanceof FileRoute);
        assert.equal(cover.contentType, 'image/jpeg');
    });

    it("serves a category's photo", () => {
        const photo = routeFinder.findRoute('/categories/short-stories.jpg');
        assert.ok(photo instanceof FileRoute);
        assert.equal(photo.kind, RouteKind.CategoryPhoto);
        assert.equal(photo.key, 'categories/short-stories.jpg');
        assert.equal(photo.contentType, 'image/jpeg');
    });

    it('routes a search by language', () => {
        const route = routeFinder.findRoute('/opds/zh-Hant/search');
        assert.ok(route instanceof SearchRoute);
        assert.equal(route.language, 'zh-Hant');
    });

    it('refuses everything else', () => {
        for (const path of [
            '/',
            '/search/ja.json',
            '/library.json',
            '/stats/popular-ja.json',
            '/opds/fr/index.xml',
            '/opds/ja/../index.xml',
            '/books/ja/../../secret.epub',
            '/books/ja/Rashomon.epub',
            '/opds/ja/a/b/c.xml',
            '/covers/ja/x.png',
            '/categories/x.png',
            '/categories/ja/x.jpg',
            '/opds/ja/search/extra',
        ]) {
            assert.equal(routeFinder.findRoute(path), null, path);
        }
    });
});
