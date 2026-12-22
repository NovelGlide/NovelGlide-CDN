// Writes the OPDS acquisition feeds the Worker makes itself (a search, the
// popular books) from a search index's ready entries. Links are written against
// the placeholder; the caller puts the origin in.
import { BASE_PLACEHOLDER } from './routes.ts';
import type { SearchBook } from './search_book.ts';
import type { SearchIndex } from './search_index.ts';

const ACQUISITION = 'application/atom+xml;profile=opds-catalog;kind=acquisition';

export class FeedWriter {
    escapeXml(text: string): string {
        return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    // `name` ends the feed's id; `self` is its address under opds/<lang>/.
    writeFeed(index: SearchIndex, feed: { name: string; title: string; self: string; books: SearchBook[] }): string {
        const language = index.language;
        return [
            '<?xml version="1.0" encoding="utf-8"?>',
            `<feed xmlns="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/terms/" xmlns:opds="http://opds-spec.org/2010/catalog" xml:lang="${this.escapeXml(language)}">`,
            `<id>urn:novelglide:library:${this.escapeXml(language)}:${feed.name}</id>`,
            `<title>${this.escapeXml(feed.title)}</title>`,
            `<updated>${this.escapeXml(index.updated)}</updated>`,
            '<author><name>NovelGlide</name></author>',
            `<link rel="self" href="${this.escapeXml(`${BASE_PLACEHOLDER}/opds/${language}/${feed.self}`)}" type="${ACQUISITION}"/>`,
            `<link rel="start" href="${BASE_PLACEHOLDER}/opds/${language}/index.xml" type="${ACQUISITION}"/>`,
            ...feed.books.map((book) => book.entry),
            '</feed>',
            '',
        ].join('\n');
    }
}

export const feedWriter = new FeedWriter();
