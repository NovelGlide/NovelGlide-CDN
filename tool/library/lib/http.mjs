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
// Wikimedia answers 429 for a while once an address has asked too often, and
// its Retry-After can be as short as a second, so a 429 gets more tries with
// longer waits than a server error does.
const RATE_LIMIT_ATTEMPTS = 10;
const RATE_LIMIT_WAIT_FACTOR = 5;
const MAX_WAIT_FACTOR = 60;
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
        let attempts = ATTEMPTS;
        for (let attempt = 1; attempt <= attempts; attempt += 1) {
            let wait = this.pauseMs * 2 ** attempt;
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
                if (response.status === 429) {
                    attempts = RATE_LIMIT_ATTEMPTS;
                    wait = this.findRateLimitWait(response, attempt);
                }
            } catch (error) {
                lastError = new LibraryBuildError(`${url}: ${error.message}`);
            }
            await sleep(wait);
        }
        throw lastError;
    }

    // How long to wait after a 429: what the server asks for, or longer on
    // each try, whichever is more, up to MAX_WAIT_FACTOR pauses.
    findRateLimitWait(response, attempt) {
        const asked = (Number(response.headers.get('retry-after')) || 0) * 1000;
        return Math.min(Math.max(asked, this.pauseMs * RATE_LIMIT_WAIT_FACTOR * attempt), this.pauseMs * MAX_WAIT_FACTOR);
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
