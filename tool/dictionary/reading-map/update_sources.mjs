#!/usr/bin/env node
// =============================================================================
// tool/dictionary/reading-map/update_sources.mjs
//
// Checks the three pinned Taiwan reading sources against upstream and, with
// --write, re-pins them in build_taiwan_reading_map.mjs.
//
// WHY: 教育部 has no stable "latest" URL. Every release gets a new dated zip name
// and the old file returns 404 at once, so the pins go stale without any signal.
// The download pages list the current filename; g0v/moedict-data is pinned by
// commit (a branch moves, and the SHA-256 pin below would then fail).
//
// USAGE:
//   node tool/dictionary/reading-map/update_sources.mjs           # print pin vs latest
//   node tool/dictionary/reading-map/update_sources.mjs --write   # download, hash, re-pin
//
// Fails closed (non-zero exit, nothing written): a page whose format is not
// recognised, zero or several candidate filenames, a download that is not the
// expected archive type, or a pin line that does not match exactly once. It
// never guesses. It never publishes anything; re-pinning is only the first step
// of a reviewed change.
// =============================================================================
import { createHash } from 'node:crypto';
import {
    mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const PINS_FILE = resolve(SCRIPT_DIR, 'build_taiwan_reading_map.mjs');

const MOE_BASE = 'https://language.moe.gov.tw/001/Upload/Files/site_content/M0001/respub';
const G0V_COMMITS_API = 'https://api.github.com/repos/g0v/moedict-data/commits'
    + '?sha=main&path=dict-revised.json.xz&per_page=1';
const REQUEST_TIMEOUT_MS = 60_000;
const DOWNLOAD_TIMEOUT_MS = 300_000;
const MAX_DOWNLOAD_BYTES = 100 * 1024 * 1024;

const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const XZ_MAGIC = Buffer.from([0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00]);

// Each source names the pin constants it owns in build_taiwan_reading_map.mjs.
export const SOURCES = [
    {
        label: '簡編本',
        kind: 'moe',
        pageUrl: `${MOE_BASE}/dict_concised_download.html`,
        filePrefix: 'dict_concised_2014',
        fileConstant: 'CSLD_FILE',
        shaConstant: 'CSLD_ZIP_SHA256',
    },
    {
        label: '成語典',
        kind: 'moe',
        pageUrl: `${MOE_BASE}/dict_idiomsdict_download.html`,
        filePrefix: 'dict_idioms_2020',
        fileConstant: 'IDIOMS_FILE',
        shaConstant: 'IDIOMS_ZIP_SHA256',
    },
    {
        label: '重編本 (g0v)',
        kind: 'g0v',
        fileConstant: 'REVISED_COMMIT',
        shaConstant: 'REVISED_XZ_SHA256',
    },
];

// ── Pure parts ────────────────────────────────────────────────────────────────

// The page marks the current release with an anchor whose text is 「下載」; older
// releases follow as anchors with blank text. Exactly one distinct filename must
// match, otherwise the page format is not the one this was written against.
export const extractLatestFilename = (html, filePrefix, label) => {
    const anchor = new RegExp(
        `<a\\s[^>]*href="download/(${filePrefix}_\\d{8})\\.zip"[^>]*>\\s*下載\\s*</a>`,
        'g',
    );
    const names = new Set([...html.matchAll(anchor)].map((m) => m[1]));
    if (names.size !== 1) {
        throw new Error(
            `${label}: expected exactly one 「下載」 link named ${filePrefix}_<yyyymmdd>.zip on the `
            + `download page, found ${names.size} (${[...names].join(', ') || 'none'}). `
            + 'The page format changed; check the page by hand.',
        );
    }
    return [...names][0];
};

export const extractLatestCommit = (json, label) => {
    if (!Array.isArray(json) || json.length !== 1 || !/^[0-9a-f]{40}$/.test(json[0]?.sha ?? '')) {
        throw new Error(`${label}: the GitHub commits answer is not one commit with a 40-hex sha.`);
    }
    return json[0].sha;
};

export const readPin = (source, constant, label) => {
    const matches = [...source.matchAll(new RegExp(`^const ${constant} = '([^']*)';$`, 'gm'))];
    if (matches.length !== 1) {
        throw new Error(`${label}: pin line for ${constant} matched ${matches.length} times, expected 1.`);
    }
    return matches[0][1];
};

export const rewritePin = (source, constant, value, label) => {
    readPin(source, constant, label);
    return source.replace(
        new RegExp(`^const ${constant} = '[^']*';$`, 'm'),
        () => `const ${constant} = '${value}';`,
    );
};

// ── I/O ───────────────────────────────────────────────────────────────────────

const fetchText = async (url, label) => {
    const response = await fetch(url, {
        headers: { 'user-agent': 'dictionary-source-check' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
        throw new Error(`${label}: ${url} answered HTTP ${response.status}.`);
    }
    return response.text();
};

const downloadBytes = async (url, label) => {
    const response = await fetch(url, {
        headers: { 'user-agent': 'dictionary-source-check' },
        signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });
    if (!response.ok) {
        throw new Error(`${label}: ${url} answered HTTP ${response.status}.`);
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > MAX_DOWNLOAD_BYTES) {
        throw new Error(`${label}: download is ${bytes.length} bytes, over the ${MAX_DOWNLOAD_BYTES} cap.`);
    }
    return bytes;
};

const findLatest = async (source) => {
    if (source.kind === 'g0v') {
        const body = await fetchText(G0V_COMMITS_API, source.label);
        return extractLatestCommit(JSON.parse(body), source.label);
    }
    const html = await fetchText(source.pageUrl, source.label);
    return extractLatestFilename(html, source.filePrefix, source.label);
};

const downloadUrlFor = (source, latest) => (source.kind === 'g0v'
    ? `https://github.com/g0v/moedict-data/raw/${latest}/dict-revised.json.xz`
    : `${MOE_BASE}/download/${latest}.zip`);

const measureSha256 = async (source, latest, workDir) => {
    const bytes = await downloadBytes(downloadUrlFor(source, latest), source.label);
    const magic = source.kind === 'g0v' ? XZ_MAGIC : ZIP_MAGIC;
    if (!bytes.subarray(0, magic.length).equals(magic)) {
        throw new Error(`${source.label}: the download is not a ${source.kind === 'g0v' ? 'xz' : 'zip'} archive.`);
    }
    // Keep the bytes on disk in the fresh temp dir so a human can inspect them.
    writeFileSync(join(workDir, `${source.label.replace(/\W+/g, '_')}.download`), bytes);
    return createHash('sha256').update(bytes).digest('hex');
};

const main = async () => {
    const write = process.argv.includes('--write');
    const unknown = process.argv.slice(2).filter((arg) => arg !== '--write');
    if (unknown.length > 0) {
        throw new Error(`unknown argument: ${unknown.join(' ')} (only --write is accepted).`);
    }

    let pinsText = readFileSync(PINS_FILE, 'utf8');
    const findings = [];
    for (const source of SOURCES) {
        const current = readPin(pinsText, source.fileConstant, source.label);
        const latest = await findLatest(source);
        findings.push({ source, current, latest });
        const state = current === latest ? 'up to date' : 'UPDATE AVAILABLE';
        console.log(`${source.label}\n  pinned: ${current}\n  latest: ${latest}\n  ${state}`);
    }

    if (!write) {
        return;
    }
    const outdated = findings.filter(({ current, latest }) => current !== latest);
    if (outdated.length === 0) {
        console.log('nothing to re-pin');
        return;
    }

    // Every download and hash is finished before the file is touched, so a
    // failure leaves the pins exactly as they were.
    const workDir = mkdtempSync(join(tmpdir(), 'dictionary-sources-'));
    try {
        for (const { source, latest } of outdated) {
            const sha256 = await measureSha256(source, latest, workDir);
            console.log(`${source.label}: sha256 ${sha256}`);
            pinsText = rewritePin(pinsText, source.fileConstant, latest, source.label);
            pinsText = rewritePin(pinsText, source.shaConstant, sha256, source.label);
        }
        writeFileSync(PINS_FILE, pinsText);
        console.log(`re-pinned ${outdated.length} source(s) in ${PINS_FILE}`);
    } finally {
        rmSync(workDir, { recursive: true, force: true });
    }
};

// Run only as a CLI, not when imported by tests.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((error) => { console.error(error.message); process.exit(1); });
}
