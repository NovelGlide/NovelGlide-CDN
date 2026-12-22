// The download counts could not be read from Analytics Engine.
export class DownloadStatsError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'DownloadStatsError';
    }
}
