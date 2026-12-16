import type { LibraryObject } from '../../src/library_handler.ts';

// An R2 object held in memory.
export class FakeObject implements LibraryObject {
    readonly httpEtag = '"etag"';

    constructor(private readonly _text: string) {}

    get body(): ReadableStream {
        return new Blob([this._text]).stream();
    }

    get size(): number {
        return new TextEncoder().encode(this._text).byteLength;
    }

    text(): Promise<string> {
        return Promise.resolve(this._text);
    }
}
