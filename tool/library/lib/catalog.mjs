// =============================================================================
// tool/library/lib/catalog.mjs
//
// Loads library/catalog.json and checks it before anything is downloaded: the
// shape, the ids, and the copyright rule every book must pass, because the
// files are served worldwide (a book that is public domain in Japan can still
// be protected in the US or the EU). The rule, from the product spec:
//
//   1. every author died in 1955 or earlier (public domain where the term is
//      life + 70), and
//   2. the work was published in 1930 or earlier (public domain in the US),
//      or it is a Japanese or Chinese work whose author died in 1945 or
//      earlier (already public domain at home in 1996, so the URAA did not
//      restore its US copyright), and
//   3. a translation passes only when every translator passes rules 1 and 2
//      too, with the year the translation was published.
//
// When nobody knows the year a person died, "died" is null. Their work then
// passes only if it was published in 1905 or earlier: 120 years on, the author
// is presumed to have died long enough ago (17 U.S.C. 302(e)).
//
// A book that fails any of them fails the build.
import { readFileSync } from 'node:fs';
import { LibraryBuildError } from './library_build_error.mjs';

export const LANGUAGES = Object.freeze(['ja', 'zh-Hant', 'zh-Hans', 'en']);

const SOURCE_TYPES = Object.freeze(['aozora', 'wikisource', 'standard-ebooks', 'gutenberg']);
// The most books a language's popular list holds.
const MAX_POPULAR = 20;
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const LAST_DEATH_YEAR = 1955;
const LAST_US_PUBLICATION_YEAR = 1930;
const LAST_URAA_SAFE_DEATH_YEAR = 1945;
const LAST_PUBLICATION_YEAR_FOR_UNKNOWN_DEATH = 1905;
const URAA_SAFE_COUNTRIES = Object.freeze(['JP', 'CN', 'TW']);
const LANGUAGE_STRINGS = Object.freeze(['title', 'subtitle', 'all', 'starter', 'popular', 'categoryGroup', 'authorGroup', 'searchTitle']);

export class LibraryCatalog {
    readCatalog(path) {
        const catalog = JSON.parse(readFileSync(path, 'utf8'));
        this.checkCatalog(catalog);
        return catalog;
    }

    // Throws one error listing every problem, so a catalog edit is fixed in one go.
    checkCatalog(catalog) {
        const problems = [];
        function report(message) {
            problems.push(message);
        }

        this.checkLanguages(catalog, report);
        const categoryIds = this.checkCategories(catalog, report);
        this.checkAuthors(catalog, report);
        const seen = new Set();
        for (const [index, book] of (catalog.books ?? []).entries()) {
            const where = `books[${index}] (${book?.id ?? 'no id'})`;
            function reportBook(message) {
                return report(`${where}: ${message}`);
            }
            this.checkBookId(book, seen, reportBook);
            this.checkBook(catalog, book, categoryIds, reportBook);
        }
        this.checkPopular(catalog, report);
        if (problems.length > 0) {
            throw new LibraryBuildError(`library/catalog.json:\n  - ${problems.join('\n  - ')}`);
        }
    }

    // `popular` lists book ids per language, the most popular first.
    checkPopular(catalog, report) {
        for (const [language, ids] of Object.entries(catalog.popular ?? {})) {
            if (!LANGUAGES.includes(language) || !Array.isArray(ids)) {
                report(`popular.${language}: must be a list of ids under one of ${LANGUAGES.join(', ')}`);
                continue;
            }
            this.checkPopularList(catalog, language, ids, (message) => report(`popular.${language}: ${message}`));
        }
    }

    checkPopularList(catalog, language, ids, report) {
        if (ids.length > MAX_POPULAR) {
            report(`has ${ids.length} books, more than ${MAX_POPULAR}`);
        }
        if (new Set(ids).size !== ids.length) {
            report('repeats a book');
        }
        for (const id of ids) {
            const book = (catalog.books ?? []).find((candidate) => candidate?.id === id);
            if (!book || !this.listBookLanguages(book).includes(language)) {
                report(`no ${language} book "${id}"`);
            }
        }
    }

    checkBookId(book, seen, report) {
        const id = book?.id ?? '';
        if (!ID.test(id)) {
            report('id must be lowercase words joined by "-"');
        } else if (seen.has(id)) {
            report('duplicate id');
        }
        seen.add(id);
    }

    checkLanguages(catalog, report) {
        for (const language of LANGUAGES) {
            const strings = catalog.languages?.[language];
            for (const key of LANGUAGE_STRINGS) {
                if (typeof strings?.[key] !== 'string' || strings[key] === '') {
                    report(`languages.${language}.${key} is missing`);
                }
            }
        }
    }

    checkCategories(catalog, report) {
        const ids = new Set();
        for (const category of catalog.categories ?? []) {
            this.checkCategory(category, ids, (message) => report(`category "${category.id}": ${message}`));
            ids.add(category.id);
        }
        return ids;
    }

    checkCategory(category, ids, report) {
        if (!ID.test(category.id ?? '') || ids.has(category.id)) {
            report('id is malformed or repeated');
        }
        for (const language of LANGUAGES) {
            if (!category.label?.[language]) {
                report(`no ${language} label`);
            }
        }
    }

    checkAuthors(catalog, report) {
        for (const [id, author] of Object.entries(catalog.authors ?? {})) {
            this.checkAuthor(id, author, (message) => report(`author "${id}": ${message}`));
        }
    }

    checkAuthor(id, author, report) {
        if (!ID.test(id)) {
            report('id is malformed');
        }
        if (author.died !== null && !Number.isInteger(author.died)) {
            report('"died" must be a year, or null when nobody knows it');
        }
        if (typeof author.country !== 'string' || !/^[A-Z]{2}$/.test(author.country)) {
            report('"country" must be an ISO 3166 code');
        }
        if (Object.keys(author.name ?? {}).length === 0) {
            report('no name');
        }
    }

    checkBook(catalog, book, categoryIds, report) {
        this.checkBookTitle(book, report);
        const author = catalog.authors?.[book.author];
        this.checkBookAuthor(book, author, report);
        this.checkBookCategories(book, categoryIds, report);
        this.checkBookTranslators(catalog, book, report);
        if (!Number.isInteger(book.published)) {
            report('"published" must be a year');
        }
        if (!SOURCE_TYPES.includes(book.source?.type)) {
            report(`source type must be one of ${SOURCE_TYPES.join(', ')}`);
        }
    }

    checkBookTitle(book, report) {
        if (this.listBookLanguages(book).length === 0) {
            report('title has no known language');
        }
        for (const language of Object.keys(book.title ?? {})) {
            if (!LANGUAGES.includes(language)) {
                report(`title language "${language}" is not one of ${LANGUAGES.join(', ')}`);
            }
        }
    }

    checkBookAuthor(book, author, report) {
        if (!author) {
            report(`author "${book.author}" is not in "authors"`);
            return;
        }
        for (const language of this.listBookLanguages(book)) {
            if (!author.name?.[language]) {
                report(`author "${book.author}" has no ${language} name`);
            }
        }
        const reason = this.findCopyrightProblem(book, author);
        if (reason) {
            report(reason);
        }
    }

    // `translators` lists ids from "authors"; `published` is then the year of the
    // translation.
    checkBookTranslators(catalog, book, report) {
        if ('translator' in book) {
            report('"translator" is not a field: list the ids in "translators"');
        }
        if (!('translators' in book)) {
            return;
        }
        if (!Array.isArray(book.translators) || book.translators.length === 0) {
            report('"translators" must list at least one id');
            return;
        }
        for (const id of book.translators) {
            this.checkBookTranslator(catalog, book, id, report);
        }
    }

    checkBookTranslator(catalog, book, id, report) {
        const translator = catalog.authors?.[id];
        if (!translator) {
            report(`translator "${id}" is not in "authors"`);
            return;
        }
        for (const language of this.listBookLanguages(book)) {
            if (!translator.name?.[language]) {
                report(`translator "${id}" has no ${language} name`);
            }
        }
        const reason = this.findCopyrightProblem(book, translator);
        if (reason) {
            report(`translator "${id}" (rule 3): ${reason}`);
        }
    }

    checkBookCategories(book, categoryIds, report) {
        for (const category of book.categories ?? []) {
            if (!categoryIds.has(category)) {
                report(`category "${category}" is not in "categories"`);
            }
        }
        if ((book.categories ?? []).length === 0) {
            report('needs at least one category');
        }
    }

    // Returns why the book may still be under copyright somewhere we serve it,
    // or null when it passes the rule in the header.
    findCopyrightProblem(book, author) {
        if (author.died === null) {
            return book.published <= LAST_PUBLICATION_YEAR_FOR_UNKNOWN_DEATH
                ? null
                : `published in ${book.published} by an author whose death year is unknown, after ${LAST_PUBLICATION_YEAR_FOR_UNKNOWN_DEATH} (rule 1)`;
        }
        if (author.died > LAST_DEATH_YEAR) {
            return `author died in ${author.died}, after ${LAST_DEATH_YEAR} (rule 1)`;
        }
        if (book.published <= LAST_US_PUBLICATION_YEAR) {
            return null;
        }
        if (URAA_SAFE_COUNTRIES.includes(author.country) && author.died <= LAST_URAA_SAFE_DEATH_YEAR) {
            return null;
        }
        return `published in ${book.published} by an author who died in ${author.died}: may still be protected in the US (rule 2)`;
    }

    listBookLanguages(book) {
        return LANGUAGES.filter((language) => typeof book.title?.[language] === 'string');
    }

    // Every (book, language) pair the library serves, in catalog order.
    listEditions(catalog, language) {
        return catalog.books
            .filter((book) => this.listBookLanguages(book).includes(language))
            .map((book) => ({
                book,
                language,
                title: book.title[language],
                author: { id: book.author, ...catalog.authors[book.author], displayName: catalog.authors[book.author].name[language] },
                translators: (book.translators ?? []).map((id) => catalog.authors[id].name[language]),
            }));
    }
}

export const libraryCatalog = new LibraryCatalog();
