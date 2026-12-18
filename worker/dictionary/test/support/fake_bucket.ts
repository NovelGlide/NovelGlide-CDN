import type { DictionaryBucket, DictionaryObject } from '../../src/dictionary_handler.ts';

// An R2 bucket held in memory, recording every key read.
export class FakeBucket implements DictionaryBucket {
    readonly reads: string[] = [];

    constructor(private readonly _files: Record<string, string>) {}

    get(key: string): Promise<DictionaryObject | null> {
        this.reads.push(key);
        if (!(key in this._files)) {
            return Promise.resolve(null);
        }
        const bytes = new TextEncoder().encode(this._files[key]);
        return Promise.resolve({ body: new Blob([bytes]).stream(), size: bytes.byteLength, httpEtag: '"etag"' });
    }
}
