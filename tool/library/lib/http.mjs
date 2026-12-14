// =============================================================================
// tool/library/lib/http.mjs
//
// Downloads for the library build: one request at a time, a pause between
// requests to the same host so the build never looks like a crawler, a few
// retries, and an on-disk cache keyed by URL so a rebuild does not download a
// source twice.
// =============================================================================
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { LibraryBuildError } from './library_build_error.mjs';

const USER_AGENT = 'NovelGlideLibraryBuild/1.0 (+https://github.com/NovelGlide/NovelGlide-CDN)';
const PAUSE_MS = 1000;
const ATTEMPTS = 4;
const TIMEOUT_MS = 60_000;

export class Downloader {
    constructor({ cacheDir, pauseMs = PAUSE_MS, fetchFn = fetch } = {}) {
        this.cacheDir = cacheDir;
        this.pauseMs = pauseMs;
        this.fetchFn = fetchFn;
        this.lastRequestAt = new Map();
        if (cacheDir) {
            mkdirSync(cacheDir, { recursive: true });
        }
    }

    async fetchBytesAsync(url) {
        const cached = this.cacheDir ? join(this.cacheDir, createHash('sha256').update(url).digest('hex')) : null;
        if (cached && existsSync(cached)) {
            return new Uint8Array(readFileSync(cached));
        }
        const bytes = await this.downloadAsync(url);
        if (cached) {
            writeFileSync(cached, bytes);
        }
        return bytes;
    }

    async fetchTextAsync(url, encoding = 'utf-8') {
        return new TextDecoder(encoding).decode(await this.fetchBytesAsync(url));
    }

    async fetchJsonAsync(url) {
        return JSON.parse(await this.fetchTextAsync(url));
    }

    async downloadAsync(url) {
        let lastError;
        for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
            await this.waitForHostAsync(url);
            try {
                const response = await this.fetchFn(url, {
                    headers: { 'user-agent': USER_AGENT },
                    signal: AbortSignal.timeout(TIMEOUT_MS),
                });
                if (response.ok) {
                    return new Uint8Array(await response.arrayBuffer());
                }
                lastError = new LibraryBuildError(`${url}: HTTP ${response.status}`);
                if (response.status < 500 && response.status !== 429) {
                    break;
                }
            } catch (error) {
                lastError = new LibraryBuildError(`${url}: ${error.message}`);
            }
            await sleep(this.pauseMs * 2 ** attempt);
        }
        throw lastError;
    }

    async waitForHostAsync(url) {
        const host = new URL(url).host;
        const wait = (this.lastRequestAt.get(host) ?? 0) + this.pauseMs - Date.now();
        if (wait > 0) {
            await sleep(wait);
        }
        this.lastRequestAt.set(host, Date.now());
    }
}
