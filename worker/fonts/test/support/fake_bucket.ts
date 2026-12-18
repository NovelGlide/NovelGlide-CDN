import type { FontBucket, FontObject } from '../../src/fonts_handler.ts';

// An R2 bucket held in memory, recording every key read.
export class FakeBucket implements FontBucket {
    readonly reads: string[] = [];

    constructor(private readonly _files: Record<string, string>) {}

    get(key: string): Promise<FontObject | null> {
        this.reads.push(key);
        if (!(key in this._files)) {
            return Promise.resolve(null);
        }
        const bytes = new TextEncoder().encode(this._files[key]);
        return Promise.resolve({ body: new Blob([bytes]).stream(), size: bytes.byteLength, httpEtag: '"etag"' });
    }
}
