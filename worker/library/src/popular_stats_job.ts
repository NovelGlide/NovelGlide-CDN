// The daily job: ranks each language's books by their downloads in the last 30
// days and writes the counts to stats/popular-<lang>.json in the bucket.
//
// Nothing serves these files yet: the popular feed shows the list in
// library/catalog.json until there are enough downloads to rank by.
import type { BookDownloads } from './book_downloads.ts';
import type { DownloadStatsSource } from './download_stats_source.ts';
import { Language } from './language.ts';
import type { LibraryLogger } from './library_handler.ts';

export interface StatsBucket {
    put(key: string, value: string): Promise<unknown>;
}

const STATS_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

export class PopularStatsJob {
    constructor(
        private readonly _source: DownloadStatsSource,
        private readonly _bucket: StatsBucket,
        private readonly _logger: LibraryLogger,
        private readonly _now: () => number = Date.now,
    ) {}

    async runAsync(): Promise<void> {
        const now = this._now();
        const counts = await this._source.readDownloadsAsync(new Date(now - STATS_DAYS * DAY_MS));
        const updated = new Date(now).toISOString();
        for (const language of Object.values(Language)) {
            const books = this.rankBooks(counts, language);
            const downloads = books.reduce((sum, book) => sum + book.downloads, 0);
            await this._bucket.put(
                `stats/popular-${language}.json`,
                JSON.stringify({
                    version: 1,
                    language,
                    updated,
                    days: STATS_DAYS,
                    downloads,
                    books: books.map((book) => ({ id: book.id, downloads: book.downloads })),
                }),
            );
            this._logger.log({ event: 'library_popular_stats', language, books: books.length, downloads });
        }
    }

    // Most downloads first; a tie is ordered by id, so the order is stable.
    private rankBooks(counts: BookDownloads[], language: Language): BookDownloads[] {
        return counts
            .filter((book) => book.language === language.toString())
            .sort((a, b) => b.downloads - a.downloads || (a.id < b.id ? -1 : 1));
    }
}
