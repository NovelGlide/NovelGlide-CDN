import type { LibraryCache } from '../../src/library_handler.ts';

// Cloudflare's cache held in memory, keyed by URL.
export class FakeCache implements LibraryCache {
    readonly entries = new Map<string, Response>();

    match(request: Request): Promise<Response | undefined> {
        return Promise.resolve(this.entries.get(request.url)?.clone());
    }

    put(request: Request, response: Response): Promise<void> {
        this.entries.set(request.url, response);
        return Promise.resolve();
    }
}
