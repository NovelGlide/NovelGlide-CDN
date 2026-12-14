import type { LibraryBucket, LibraryObject } from '../../src/library_handler.ts';
import { FakeObject } from './fake_object.ts';

// An R2 bucket held in memory, recording every key read.
export class FakeBucket implements LibraryBucket {
    readonly reads: string[] = [];

    constructor(private readonly _files: Record<string, string>) {}

    get(key: string): Promise<LibraryObject | null> {
        this.reads.push(key);
        return Promise.resolve(key in this._files ? new FakeObject(this._files[key]) : null);
    }
}
