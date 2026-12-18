// =============================================================================
// tool/dictionary/lib/opencc.mjs
//
// Build-time 繁→简 (Traditional → Simplified) glyph conversion via the opencc
// CLI (a single binary: `brew install opencc`). update_hans_glosses.mjs uses it
// to write the Chinese Wiktionary's definitions in Simplified (the wiki mixes
// both scripts) and to compare them with the 教育部 text. 教育部 text itself is
// never converted into a pack: it is CC BY-ND. It is NEVER shipped, never run
// at runtime, and the DANGEROUS s2t direction is never used (a Simplified
// headword gets its Traditional form from the wiki page or CC-CEDICT instead).
// =============================================================================
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const resolveOpencc = () => {
    for (const candidate of ['/opt/homebrew/bin/opencc', '/usr/local/bin/opencc']) {
        if (existsSync(candidate)) {
            return candidate;
        }
    }
    return 'opencc';
};

const OPENCC = resolveOpencc();

// opencc t2s is character-level substitution that preserves internal newlines
// (and drops only the trailing one), so a batch of single-line strings joined
// by \n round-trips 1:1 by line. The caller MUST pass strings with no embedded
// newline (callers strip them); we assert the line count is preserved and fail
// closed otherwise (a mismatch would mis-align every downstream gloss).
export const t2sBatch = (strings) => {
    if (strings.length === 0) {
        return [];
    }

    for (const s of strings) {
        if (s.includes('\n')) {
            throw new Error('opencc t2sBatch: input contains a newline (would break 1:1 line alignment)');
        }
    }

    // No trailing newline: opencc drops it, so `join('\n')` (one \n between each
    // of N lines) yields exactly N-1 separators → N lines back out.
    const out = execFileSync(OPENCC, ['-c', 't2s.json'], {
        input: strings.join('\n'),
        maxBuffer: 256 * 1024 * 1024,
    }).toString();
    const lines = out.split('\n');

    if (lines.length !== strings.length) {
        throw new Error(`opencc t2sBatch: line count drift (in ${strings.length}, out ${lines.length})`);
    }
    return lines;
};

// Verify opencc is present + functional before a build relies on it (fail loud
// with the install hint instead of mid-build).
export const assertOpenccAvailable = () => {
    const probe = t2sBatch(['圖書館'])[0];
    if (probe !== '图书馆') {
        throw new Error(`opencc t2s check failed (got "${probe}"). Install with: brew install opencc`);
    }
};
