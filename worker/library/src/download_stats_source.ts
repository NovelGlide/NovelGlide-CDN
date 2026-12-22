// Reads the download counts back from Analytics Engine through the Worker's
// Analytics SQL binding, which needs no API token.
import { BookDownloads } from './book_downloads.ts';
import { DownloadStatsError } from './download_stats_error.ts';

export interface DownloadDatabase {
    query(request: { query: string; params: Record<string, string> }): Promise<{ data: Record<string, unknown>[] }>;
}

// Far more than the books the library has; without a limit, a default one
// could cut the answer short unnoticed.
const MAX_ROWS = 1000;

export class DownloadStatsSource {
    constructor(private readonly _database: DownloadDatabase) {}

    // COUNT is already weighted for sampled points. The query fails while the
    // dataset doesn't exist, which is until the first download is counted.
    async readDownloadsAsync(since: Date): Promise<BookDownloads[]> {
        const { data } = await this._database.query({
            query: [
                'SELECT blob1 AS language, blob2 AS id, COUNT(*) AS downloads',
                'FROM events.analyticsEngine.novelglide_library_downloads',
                'WHERE timestamp >= $since',
                'GROUP BY blob1, blob2',
                `LIMIT ${MAX_ROWS}`,
            ].join('\n'),
            params: { since: since.toISOString() },
        });
        return data.map((row) => this.parseRow(row));
    }

    private parseRow(row: Record<string, unknown>): BookDownloads {
        // A 64-bit count can come as a string.
        const downloads = Number(row.downloads ?? NaN);
        if (typeof row.language !== 'string' || typeof row.id !== 'string' || !Number.isFinite(downloads)) {
            throw new DownloadStatsError('malformed Analytics Engine row');
        }
        return new BookDownloads(row.language, row.id, downloads);
    }
}
