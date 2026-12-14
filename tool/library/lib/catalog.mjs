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
//   3. no translations (a translator would have to pass rule 1 too).
//
// A book that fails any of them fails the build.
// =============================================================================
import { readFileSync } from 'node:fs';

export const LANGUAGES = Object.freeze(['ja', 'zh-Hant', 'zh-Hans', 'en']);

const SOURCE_TYPES = Object.freeze(['aozora', 'wikisource', 'standard-ebooks', 'gutenberg']);
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const LAST_DEATH_YEAR = 1955;
const LAST_US_PUBLICATION_YEAR = 1930;
const LAST_URAA_SAFE_DEATH_YEAR = 1945;
const URAA_SAFE_COUNTRIES = Object.freeze(['JP', 'CN', 'TW']);

export const readCatalog = (path) => {
    const catalog = JSON.parse(readFileSync(path, 'utf8'));
    checkCatalog(catalog);
    return catalog;
};

// Throws one error listing every problem, so a catalog edit is fixed in one go.
export const checkCatalog = (catalog) => {
    const problems = [];
    const report = (message) => problems.push(message);

    checkLanguages(catalog, report);
    const categoryIds = checkCategories(catalog, report);
    checkAuthors(catalog, report);
    const seen = new Set();
    for (const [index, book] of (catalog.books ?? []).entries()) {
        const where = `books[${index}] (${book?.id ?? 'no id'})`;
        if (!ID.test(book?.id ?? '')) {
            report(`${where}: id must be lowercase words joined by "-"`);
        } else if (seen.has(book.id)) {
            report(`${where}: duplicate id`);
        }
        seen.add(book?.id);
        checkBook(catalog, book, categoryIds, (message) => report(`${where}: ${message}`));
    }
    if (problems.length > 0) {
        throw new Error(`library/catalog.json:\n  - ${problems.join('\n  - ')}`);
    }
};

const checkLanguages = (catalog, report) => {
    for (const language of LANGUAGES) {
        const strings = catalog.languages?.[language];
        for (const key of ['title', 'subtitle', 'all', 'starter', 'categoryGroup', 'authorGroup', 'searchTitle']) {
            if (typeof strings?.[key] !== 'string' || strings[key] === '') {
                report(`languages.${language}.${key} is missing`);
            }
        }
    }
};

const checkCategories = (catalog, report) => {
    const ids = new Set();
    for (const category of catalog.categories ?? []) {
        if (!ID.test(category.id ?? '') || ids.has(category.id)) {
            report(`category "${category.id}": id is malformed or repeated`);
        }
        ids.add(category.id);
        for (const language of LANGUAGES) {
            if (!category.label?.[language]) {
                report(`category "${category.id}": no ${language} label`);
            }
        }
    }
    return ids;
};

const checkAuthors = (catalog, report) => {
    for (const [id, author] of Object.entries(catalog.authors ?? {})) {
        if (!ID.test(id)) {
            report(`author "${id}": id is malformed`);
        }
        if (!Number.isInteger(author.died)) {
            report(`author "${id}": "died" must be a year`);
        }
        if (typeof author.country !== 'string' || !/^[A-Z]{2}$/.test(author.country)) {
            report(`author "${id}": "country" must be an ISO 3166 code`);
        }
        if (Object.keys(author.name ?? {}).length === 0) {
            report(`author "${id}": no name`);
        }
    }
};

const checkBook = (catalog, book, categoryIds, report) => {
    const languages = bookLanguages(book);
    if (languages.length === 0) {
        report('title has no known language');
    }
    for (const language of Object.keys(book.title ?? {})) {
        if (!LANGUAGES.includes(language)) {
            report(`title language "${language}" is not one of ${LANGUAGES.join(', ')}`);
        }
    }
    const author = catalog.authors?.[book.author];
    if (!author) {
        report(`author "${book.author}" is not in "authors"`);
    } else {
        for (const language of languages) {
            if (!author.name?.[language]) {
                report(`author "${book.author}" has no ${language} name`);
            }
        }
    }
    if ('translator' in book) {
        report('translations are not accepted (rule 3)');
    }
    if (!Number.isInteger(book.published)) {
        report('"published" must be a year');
    }
    for (const category of book.categories ?? []) {
        if (!categoryIds.has(category)) {
            report(`category "${category}" is not in "categories"`);
        }
    }
    if ((book.categories ?? []).length === 0) {
        report('needs at least one category');
    }
    if (!SOURCE_TYPES.includes(book.source?.type)) {
        report(`source type must be one of ${SOURCE_TYPES.join(', ')}`);
    }
    if (author) {
        const reason = findCopyrightProblem(book, author);
        if (reason) {
            report(reason);
        }
    }
};

// Returns why the book may still be under copyright somewhere we serve it, or
// null when it passes the rule in the header.
export const findCopyrightProblem = (book, author) => {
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
};

export const bookLanguages = (book) => LANGUAGES.filter((language) => typeof book.title?.[language] === 'string');

// Every (book, language) pair the library serves, in catalog order.
export const listEditions = (catalog, language) =>
    catalog.books
        .filter((book) => bookLanguages(book).includes(language))
        .map((book) => ({
            book,
            language,
            title: book.title[language],
            author: { id: book.author, ...catalog.authors[book.author], displayName: catalog.authors[book.author].name[language] },
        }));
