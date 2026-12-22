// Reads the download counts back from Analytics Engine's SQL API (a Worker can
// write to a dataset through its binding, but not query it). The token can only
// read the account's analytics.
import { BookDownloads } from './book_downloads.ts';
import { DownloadStatsError } from './download_stats_error.ts';

const TIMEOUT_MS = 30 * 1000;
// Enough of an error answer to tell a bad query from a bad token.
const ERROR_TEXT_LENGTH = 200;

export class DownloadStatsSource {
    constructor(
        private readonly _accountId: string | undefined,
        private readonly _apiToken: string | undefined,
        private readonly _fetch: (url: string, init: RequestInit) => Promise<Response> = (url, init) => fetch(url, init),
    ) {}

    // Each point stands for _sample_interval downloads.
    async readDownloadsAsync(days: number): Promise<BookDownloads[]> {
        if (!this._accountId || !this._apiToken) {
            throw new DownloadStatsError('no account id or API token');
        }
        const response = await this._fetch(`https://api.cloudflare.com/client/v4/accounts/${this._accountId}/analytics_engine/sql`, {
            method: 'POST',
            signal: AbortSignal.timeout(TIMEOUT_MS),
            headers: { authorization: `Bearer ${this._apiToken}` },
            body: [
                'SELECT blob1 AS language, blob2 AS id, SUM(_sample_interval) AS downloads',
                'FROM novelglide_library_downloads',
                `WHERE timestamp > NOW() - INTERVAL '${days}' DAY`,
                'GROUP BY language, id',
                'FORMAT JSON',
            ].join('\n'),
        });
        if (!response.ok) {
            throw new DownloadStatsError(`Analytics Engine answered ${response.status}: ${(await response.text()).slice(0, ERROR_TEXT_LENGTH)}`);
        }
        return this.parseRows(await response.json());
    }

    private parseRows(json: unknown): BookDownloads[] {
        const rows = (json as { data?: unknown } | null)?.data;
        if (!Array.isArray(rows)) {
            throw new DownloadStatsError('malformed Analytics Engine answer');
        }
        return rows.map((row: { language?: unknown; id?: unknown; downloads?: unknown } | null) => {
            // A 64-bit sum comes as a string.
            const downloads = Number(row?.downloads ?? NaN);
            if (typeof row?.language !== 'string' || typeof row.id !== 'string' || !Number.isFinite(downloads)) {
                throw new DownloadStatsError('malformed Analytics Engine row');
            }
            return new BookDownloads(row.language, row.id, downloads);
        });
    }
}
