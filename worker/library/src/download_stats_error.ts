// Analytics Engine's answer is not the download counts asked for.
export class DownloadStatsError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'DownloadStatsError';
    }
}
