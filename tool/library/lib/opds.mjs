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
// Two feeds are the Worker's, written from search/<lang>.json: a search
// (opds/<lang>/search?q=…) and the popular books (opds/<lang>/popular.xml,
// linked from the language's index by rel sort/popular).
// =============================================================================
import { xhtmlWriter } from './xhtml.mjs';

export const BASE = '{{LIBRARY_BASE}}';
export const PAGE_SIZE = 50;

const ACQUISITION = 'application/atom+xml;profile=opds-catalog;kind=acquisition';
const NAVIGATION = 'application/atom+xml;profile=opds-catalog;kind=navigation';
const FACET = 'http://opds-spec.org/facet';
const CATEGORY_SCHEME = 'urn:novelglide:library:category';
const LANGUAGE_NAMES = Object.freeze({ ja: '日本語', 'zh-Hant': '正體中文', 'zh-Hans': '简体中文', en: 'English' });

export class OpdsWriter {
    toBookPath(language, id) {
        return `books/${language}/${id}.epub`;
    }

    toCoverPath(language, id) {
        return `covers/${language}/${id}.jpg`;
    }

    toFeedPath(language, name) {
        return `opds/${language}/${name}.xml`;
    }

    toSearchIndexPath(language) {
        return `search/${language}.json`;
    }

    toUrl(path) {
        return `${BASE}/${path}`;
    }

    writeLink(rel, href, type, extra = '') {
        return `<link rel="${xhtmlWriter.escapeAttribute(rel)}" href="${xhtmlWriter.escapeAttribute(href)}" type="${xhtmlWriter.escapeAttribute(type)}"${extra}/>`;
    }

    // The <entry> of one book in one language.
    writeEntry({ edition, catalog, updated }) {
        const { book, language } = edition;
        const categories = book.categories
            .map((id) => catalog.categories.find((category) => category.id === id))
            .map((category) => `<category scheme="${CATEGORY_SCHEME}" term="${category.id}" label="${xhtmlWriter.escapeAttribute(category.label[language])}"/>`);
        return [
            '<entry>',
            `<title>${xhtmlWriter.escapeText(edition.title)}</title>`,
            `<id>urn:novelglide:library:${language}:${book.id}</id>`,
            // The same in every language, so an app can group one work's editions.
            `<dc:identifier>urn:novelglide:work:${book.id}</dc:identifier>`,
            `<updated>${updated}</updated>`,
            `<author><name>${xhtmlWriter.escapeText(edition.author.displayName)}</name><uri>urn:novelglide:author:${edition.author.id}</uri></author>`,
            ...edition.translators.map((name) => `<contributor><name>${xhtmlWriter.escapeText(name)}</name></contributor>`),
            `<dc:language>${language}</dc:language>`,
            `<dc:issued>${book.published}</dc:issued>`,
            ...categories,
            edition.summary ? `<summary>${xhtmlWriter.escapeText(edition.summary)}</summary>` : '',
            this.writeLink('http://opds-spec.org/image', this.toUrl(this.toCoverPath(language, book.id)), 'image/jpeg'),
            this.writeLink('http://opds-spec.org/image/thumbnail', this.toUrl(this.toCoverPath(language, book.id)), 'image/jpeg'),
            this.writeLink('http://opds-spec.org/acquisition/open-access', this.toUrl(this.toBookPath(language, book.id)), 'application/epub+zip'),
            '</entry>',
        ].join('');
    }

    writeFeed({ id, title, updated, links, entries, language }) {
        return [
            '<?xml version="1.0" encoding="utf-8"?>',
            `<feed xmlns="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/terms/" xmlns:opds="http://opds-spec.org/2010/catalog" xmlns:thr="http://purl.org/syndication/thread/1.0" xml:lang="${language}">`,
            `<id>${id}</id>`,
            `<title>${xhtmlWriter.escapeText(title)}</title>`,
            `<updated>${updated}</updated>`,
            '<author><name>NovelGlide</name></author>',
            ...links,
            ...entries,
            '</feed>',
            '',
        ].join('\n');
    }

    // Every file of one language's catalog, as Map(path → xml). `editions` is
    // listEditions(catalog, language); `entries` maps a book id to its <entry>.
    writeLanguageFeeds({ catalog, language, editions, entries, updated }) {
        const strings = catalog.languages[language];
        const files = new Map();
        const starters = editions.filter(({ book }) => book.starter);
        const ordered = [...starters, ...editions.filter(({ book }) => !book.starter)];
        const categories = catalog.categories.filter((category) => editions.some(({ book }) => book.categories.includes(category.id)));
        const authors = [...new Map(editions.map(({ author }) => [author.id, author])).values()];
        const searchLink = this.writeLink('search', `${this.toUrl(`opds/${language}/search`)}?q={searchTerms}`, 'application/atom+xml');
        const popular = this.listPopularIds({ catalog, language, editions });
        const scope = { language, strings, editions, entries, updated, files, categories, authors, searchLink };

        this.writeList(scope, { name: 'index', title: strings.title, list: ordered, active: 'all', featured: starters.length > 0, popular: popular.length > 0 });
        if (starters.length > 0) {
            this.writeList(scope, { name: 'starter', title: strings.starter, list: starters, active: null });
        }
        for (const category of categories) {
            this.writeList(scope, {
                name: `category/${category.id}`,
                title: category.label[language],
                list: ordered.filter(({ book }) => book.categories.includes(category.id)),
                active: `category/${category.id}`,
            });
        }
        for (const author of authors) {
            this.writeList(scope, {
                name: `author/${author.id}`,
                title: author.displayName,
                list: ordered.filter((edition) => edition.author.id === author.id),
                active: `author/${author.id}`,
            });
        }
        return files;
    }

    // The language's popular list, without books this build leaves out (--only).
    listPopularIds({ catalog, language, editions }) {
        return (catalog.popular?.[language] ?? []).filter((id) => editions.some(({ book }) => book.id === id));
    }

    // The facet links of one feed of a language's catalog, `active` naming
    // the feed's own (`all`, `category/<id>`, `author/<id>`).
    writeFacets({ language, strings, editions, categories, authors }, active) {
        return [
            this.writeFacet(this.toUrl(this.toFeedPath(language, 'index')), strings.all, strings.categoryGroup, active === 'all', editions.length),
            ...categories.map((category) =>
                this.writeFacet(
                    this.toUrl(this.toFeedPath(language, `category/${category.id}`)),
                    category.label[language],
                    strings.categoryGroup,
                    active === `category/${category.id}`,
                    editions.filter(({ book }) => book.categories.includes(category.id)).length,
                ),
            ),
            ...authors.map((author) =>
                this.writeFacet(
                    this.toUrl(this.toFeedPath(language, `author/${author.id}`)),
                    author.displayName,
                    strings.authorGroup,
                    active === `author/${author.id}`,
                    editions.filter((edition) => edition.author.id === author.id).length,
                ),
            ),
        ];
    }

    // Writes one list as feeds of PAGE_SIZE entries, linked by rel="next".
    writeList(scope, { name, title, list, active, featured, popular }) {
        const { language, strings, entries, updated, files, searchLink } = scope;
        const pages = this.paginate(list);
        pages.forEach((page, index) => {
            const path = this.toFeedPath(language, index === 0 ? name : `${name}-${index + 1}`);
            const links = [
                this.writeLink('self', this.toUrl(path), ACQUISITION),
                this.writeLink('start', this.toUrl(this.toFeedPath(language, 'index')), ACQUISITION),
                this.writeLink('up', this.toUrl('opds/index.xml'), NAVIGATION),
                searchLink,
                ...(featured
                    ? [
                          this.writeLink(
                              'http://opds-spec.org/featured',
                              this.toUrl(this.toFeedPath(language, 'starter')),
                              ACQUISITION,
                              ` title="${xhtmlWriter.escapeAttribute(strings.starter)}"`,
                          ),
                      ]
                    : []),
                ...(popular
                    ? [
                          this.writeLink(
                              'http://opds-spec.org/sort/popular',
                              this.toUrl(this.toFeedPath(language, 'popular')),
                              ACQUISITION,
                              ` title="${xhtmlWriter.escapeAttribute(strings.popular)}"`,
                          ),
                      ]
                    : []),
                ...this.writeFacets(scope, active),
                ...(index + 1 < pages.length ? [this.writeLink('next', this.toUrl(this.toFeedPath(language, `${name}-${index + 2}`)), ACQUISITION)] : []),
            ];
            files.set(
                path,
                this.writeFeed({
                    id: `urn:novelglide:library:${language}:${name}${index === 0 ? '' : `:${index + 1}`}`,
                    title,
                    updated,
                    language,
                    links,
                    entries: page.map(({ book }) => entries.get(book.id)),
                }),
            );
        });
    }

    writeFacet(href, title, group, active, count) {
        return `<link rel="${FACET}" href="${xhtmlWriter.escapeAttribute(href)}" type="${ACQUISITION}" title="${xhtmlWriter.escapeAttribute(title)}" opds:facetGroup="${xhtmlWriter.escapeAttribute(group)}"${active ? ' opds:activeFacet="true"' : ''} thr:count="${count}"/>`;
    }

    paginate(list) {
        const pages = [];
        for (let start = 0; start < list.length; start += PAGE_SIZE) {
            pages.push(list.slice(start, start + PAGE_SIZE));
        }
        return pages.length === 0 ? [[]] : pages;
    }

    // The root: a navigation feed with one entry per language.
    writeRootFeed({ catalog, languages, updated }) {
        return this.writeFeed({
            id: 'urn:novelglide:library',
            title: catalog.languages.en.title,
            updated,
            language: 'en',
            links: [this.writeLink('self', this.toUrl('opds/index.xml'), NAVIGATION), this.writeLink('start', this.toUrl('opds/index.xml'), NAVIGATION)],
            entries: languages.map((language) =>
                [
                    '<entry>',
                    `<title>${xhtmlWriter.escapeText(LANGUAGE_NAMES[language])}</title>`,
                    `<id>urn:novelglide:library:${language}</id>`,
                    `<updated>${updated}</updated>`,
                    `<content type="text">${xhtmlWriter.escapeText(catalog.languages[language].subtitle)}</content>`,
                    `<dc:language>${language}</dc:language>`,
                    this.writeLink('subsection', this.toUrl(this.toFeedPath(language, 'index')), ACQUISITION),
                    '</entry>',
                ].join(''),
            ),
        });
    }

    // What the Worker needs to answer a search in one language and to write its
    // popular feed: the feeds' titles, the popular list, and each book's <entry> with the text a query is matched against
    // (titles and author names in every script the catalog has, readings, and
    // the translators).
    writeSearchIndex({ catalog, language, editions, entries, updated }) {
        return {
            version: 1,
            language,
            title: catalog.languages[language].searchTitle,
            updated,
            popular: { title: catalog.languages[language].popular, ids: this.listPopularIds({ catalog, language, editions }) },
            books: editions.map((edition) => ({
                id: edition.book.id,
                text: [...Object.values(edition.book.title), edition.book.reading ?? '', ...Object.values(edition.author.name), edition.author.reading ?? '', ...edition.translators]
                    .filter(Boolean)
                    .join(' '),
                entry: entries.get(edition.book.id),
            })),
        };
    }
}

export const opdsWriter = new OpdsWriter();
