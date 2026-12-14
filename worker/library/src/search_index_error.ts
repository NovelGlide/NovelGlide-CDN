// The bucket's search/<lang>.json is not what the build writes.
export class SearchIndexError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'SearchIndexError';
    }
}
