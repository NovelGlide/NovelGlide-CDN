// =============================================================================
// tool/library/lib/opds.mjs
//
// The library's OPDS 1.2 catalog (Atom XML), written once per build:
//
//   opds/index.xml                    navigation: one entry per language
//   opds/<lang>/index.xml             every book, the starter books first
//   opds/<lang>/index-<n>.xml         later pages (rel="next" only)
//   opds/<lang>/starter.xml           the starter books (rel featured)
//   opds/<lang>/category/<id>.xml     one list per category (facet)
//   opds/<lang>/author/<id>.xml       one list per author (facet)
//
// Categories and authors are OPDS facets (opds:facetGroup, opds:activeFacet);
// every list carries the same facets, with the one it shows marked active.
// Each book has one open-access application/epub+zip link and its cover, plus
// dc:language and dc:issued.
//
// Links are absolute but written against BASE, a placeholder the Worker
// replaces with the origin a request came to, so the files name no host.
// Search is the Worker's (opds/<lang>/search?q=…), from search/<lang>.json.
// =============================================================================
import { escapeAttribute, escapeText } from './xhtml.mjs';

export const BASE = '{{LIBRARY_BASE}}';
export const PAGE_SIZE = 50;

const ACQUISITION = 'application/atom+xml;profile=opds-catalog;kind=acquisition';
const NAVIGATION = 'application/atom+xml;profile=opds-catalog;kind=navigation';
const FACET = 'http://opds-spec.org/facet';
const CATEGORY_SCHEME = 'urn:novelglide:library:category';
const LANGUAGE_NAMES = Object.freeze({ ja: '日本語', 'zh-Hant': '正體中文', 'zh-Hans': '简体中文', en: 'English' });

export const bookPath = (language, id) => `books/${language}/${id}.epub`;
export const coverPath = (language, id) => `covers/${language}/${id}.jpg`;
export const feedPath = (language, name) => `opds/${language}/${name}.xml`;
export const searchIndexPath = (language) => `search/${language}.json`;

const url = (path) => `${BASE}/${path}`;

const link = (rel, href, type, extra = '') =>
    `<link rel="${escapeAttribute(rel)}" href="${escapeAttribute(href)}" type="${escapeAttribute(type)}"${extra}/>`;

// The <entry> of one book in one language.
export const writeEntry = ({ edition, catalog, updated }) => {
    const { book, language } = edition;
    const categories = book.categories
        .map((id) => catalog.categories.find((category) => category.id === id))
        .map((category) => `<category scheme="${CATEGORY_SCHEME}" term="${category.id}" label="${escapeAttribute(category.label[language])}"/>`);
    return [
        '<entry>',
        `<title>${escapeText(edition.title)}</title>`,
        `<id>urn:novelglide:library:${language}:${book.id}</id>`,
        `<updated>${updated}</updated>`,
        `<author><name>${escapeText(edition.author.displayName)}</name></author>`,
        `<dc:language>${language}</dc:language>`,
        `<dc:issued>${book.published}</dc:issued>`,
        ...categories,
        edition.summary ? `<summary>${escapeText(edition.summary)}</summary>` : '',
        link('http://opds-spec.org/image', url(coverPath(language, book.id)), 'image/jpeg'),
        link('http://opds-spec.org/image/thumbnail', url(coverPath(language, book.id)), 'image/jpeg'),
        link('http://opds-spec.org/acquisition/open-access', url(bookPath(language, book.id)), 'application/epub+zip'),
        '</entry>',
    ].join('');
};

const feed = ({ id, title, updated, links, entries, language }) =>
    [
        '<?xml version="1.0" encoding="utf-8"?>',
        `<feed xmlns="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/terms/" xmlns:opds="http://opds-spec.org/2010/catalog" xmlns:thr="http://purl.org/syndication/thread/1.0" xml:lang="${language}">`,
        `<id>${id}</id>`,
        `<title>${escapeText(title)}</title>`,
        `<updated>${updated}</updated>`,
        '<author><name>NovelGlide</name></author>',
        ...links,
        ...entries,
        '</feed>',
        '',
    ].join('\n');

// Every file of one language's catalog, as Map(path → xml). `editions` is
// listEditions(catalog, language); `entries` maps a book id to its <entry>.
export const writeLanguageFeeds = ({ catalog, language, editions, entries, updated }) => {
    const strings = catalog.languages[language];
    const files = new Map();
    const starters = editions.filter(({ book }) => book.starter);
    const ordered = [...starters, ...editions.filter(({ book }) => !book.starter)];
    const categories = catalog.categories.filter((category) => editions.some(({ book }) => book.categories.includes(category.id)));
    const authors = [...new Map(editions.map(({ author }) => [author.id, author])).values()];
    const searchLink = link('search', `${url(`opds/${language}/search`)}?q={searchTerms}`, 'application/atom+xml');

    const facets = (active) => [
        facet(url(feedPath(language, 'index')), strings.all, strings.categoryGroup, active === 'all', editions.length),
        ...categories.map((category) =>
            facet(
                url(feedPath(language, `category/${category.id}`)),
                category.label[language],
                strings.categoryGroup,
                active === `category/${category.id}`,
                editions.filter(({ book }) => book.categories.includes(category.id)).length,
            ),
        ),
        ...authors.map((author) =>
            facet(
                url(feedPath(language, `author/${author.id}`)),
                author.displayName,
                strings.authorGroup,
                active === `author/${author.id}`,
                editions.filter((edition) => edition.author.id === author.id).length,
            ),
        ),
    ];

    const writeList = ({ name, title, list, active, featured }) => {
        const pages = paginate(list);
        pages.forEach((page, index) => {
            const path = feedPath(language, index === 0 ? name : `${name}-${index + 1}`);
            const links = [
                link('self', url(path), ACQUISITION),
                link('start', url(feedPath(language, 'index')), ACQUISITION),
                link('up', url('opds/index.xml'), NAVIGATION),
                searchLink,
                ...(featured ? [link('http://opds-spec.org/featured', url(feedPath(language, 'starter')), ACQUISITION, ` title="${escapeAttribute(strings.starter)}"`)] : []),
                ...facets(active),
                ...(index + 1 < pages.length ? [link('next', url(feedPath(language, `${name}-${index + 2}`)), ACQUISITION)] : []),
            ];
            files.set(
                path,
                feed({
                    id: `urn:novelglide:library:${language}:${name}${index === 0 ? '' : `:${index + 1}`}`,
                    title,
                    updated,
                    language,
                    links,
                    entries: page.map(({ book }) => entries.get(book.id)),
                }),
            );
        });
    };

    writeList({ name: 'index', title: strings.title, list: ordered, active: 'all', featured: starters.length > 0 });
    if (starters.length > 0) {
        writeList({ name: 'starter', title: strings.starter, list: starters, active: null });
    }
    for (const category of categories) {
        writeList({
            name: `category/${category.id}`,
            title: category.label[language],
            list: ordered.filter(({ book }) => book.categories.includes(category.id)),
            active: `category/${category.id}`,
        });
    }
    for (const author of authors) {
        writeList({
            name: `author/${author.id}`,
            title: author.displayName,
            list: ordered.filter((edition) => edition.author.id === author.id),
            active: `author/${author.id}`,
        });
    }
    return files;
};

const facet = (href, title, group, active, count) =>
    `<link rel="${FACET}" href="${escapeAttribute(href)}" type="${ACQUISITION}" title="${escapeAttribute(title)}" opds:facetGroup="${escapeAttribute(group)}"${active ? ' opds:activeFacet="true"' : ''} thr:count="${count}"/>`;

const paginate = (list) => {
    const pages = [];
    for (let start = 0; start < list.length; start += PAGE_SIZE) {
        pages.push(list.slice(start, start + PAGE_SIZE));
    }
    return pages.length === 0 ? [[]] : pages;
};

// The root: a navigation feed with one entry per language.
export const writeRootFeed = ({ catalog, languages, updated }) =>
    feed({
        id: 'urn:novelglide:library',
        title: catalog.languages.en.title,
        updated,
        language: 'en',
        links: [link('self', url('opds/index.xml'), NAVIGATION), link('start', url('opds/index.xml'), NAVIGATION)],
        entries: languages.map((language) =>
            [
                '<entry>',
                `<title>${escapeText(LANGUAGE_NAMES[language])}</title>`,
                `<id>urn:novelglide:library:${language}</id>`,
                `<updated>${updated}</updated>`,
                `<content type="text">${escapeText(catalog.languages[language].subtitle)}</content>`,
                `<dc:language>${language}</dc:language>`,
                link('subsection', url(feedPath(language, 'index')), ACQUISITION),
                '</entry>',
            ].join(''),
        ),
    });

// What the Worker needs to answer a search in one language: the feed's
// title, and each book's <entry> with the text a query is matched against
// (titles and author names in every script the catalog has, and readings).
export const writeSearchIndex = ({ catalog, language, editions, entries, updated }) => ({
    version: 1,
    language,
    title: catalog.languages[language].searchTitle,
    updated,
    books: editions.map((edition) => ({
        id: edition.book.id,
        text: [
            ...Object.values(edition.book.title),
            edition.book.reading ?? '',
            ...Object.values(edition.author.name),
            edition.author.reading ?? '',
        ]
            .filter(Boolean)
            .join(' '),
        entry: entries.get(edition.book.id),
    })),
});
