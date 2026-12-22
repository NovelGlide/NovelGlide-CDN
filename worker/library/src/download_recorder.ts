// Counts downloads: one Analytics Engine data point per EPUB served, with only
// the book's language and id. Nothing about the reader is written.
import type { BookRoute } from './book_route.ts';

export interface DownloadDataset {
    writeDataPoint(dataPoint: { blobs: string[]; indexes: string[] }): void;
}

export class DownloadRecorder {
    constructor(private readonly _dataset: DownloadDataset) {}

    // Returns at once: the runtime sends the point after the response. The index
    // is the sampling key, so a book's count stays right if points are sampled.
    recordDownload(route: BookRoute): void {
        this._dataset.writeDataPoint({ blobs: [route.language, route.bookId], indexes: [`${route.language}/${route.bookId}`] });
    }
}
