/**
 * Unit tests for the exported pure functions in
 * `tool/dictionary/reading-map/build_taiwan_reading_map.mjs`.
 *
 * **Behavior contract under test (v2):**
 * - `normalizeReading(raw)` — converts full-width 　 and other whitespace to
 *   a single ASCII space; produces a stable inter-syllable separator.
 * - `parseCsld(rows)` — parses the 簡編本 Excel rows (header + data); throws
 *   on a renamed/missing required column (header-drift guard).
 * - `parseIdioms(rows)` — parses 成語典 XLSX rows; splits on 「（變）」 marker
 *   into { benDiao, readAloud }; throws on header drift; skips non-Han surfaces;
 *   drops 本調 with wrong syllable count; malformed 變調 falls back to 本調.
 * - `buildCharDefaults(csldCharEntries, revisedChars)` — builds the per-char
 *   default table; applies `CHAR_OVERRIDES` ONLY when the override value is
 *   among that char's own 簡編本 readings (verbatim guard).
 * - `buildWordMap(csldWords, idioms)` — v2 signature: takes idioms (Map from
 *   parseIdioms) NOT charDefaults. Merge priority low→high: 簡編本 → 成語典 →
 *   IDIOM_OVERRIDES → WORD_OVERRIDES. 簡編本 words are NOT pruned (kept as
 *   segmentation anchors). 成語典 entries carry { benDiao, readAloud }; others
 *   carry readAloud:null. IDIOM_OVERRIDES always emitted with readAloud.
 * - `IDIOM_OVERRIDES` — exported object with { 獨一無二, 說一不二, 殺一儆百 }.
 *
 * **Test design techniques:**
 * - **Equivalence partitioning** — normalizeReading: full-width space, ASCII
 *   space, null/undefined, multi-syllable with full-width separator.
 * - **Error guessing** — parseCsld/parseIdioms: renamed required column throws;
 *   parseIdioms 「（變）」 well-formed vs malformed 變調 vs no 「（變）」.
 * - **Decision-table** — buildCharDefaults: override in entries → applied;
 *   override NOT in entries → default is first reading.
 *   buildWordMap: 簡編本 → idiom override (higher priority) → IDIOM_OVERRIDES
 *   → WORD_OVERRIDES (highest). No pruning of 簡編本 words.
 * - **Mutation sensitivity** — WORD_OVERRIDES always emitted (著裝);
 *   IDIOM_OVERRIDES always emitted (獨一無二); no-pruning contract (故事 kept).
 *
 * Risk hypotheses:
 * - Contract drift — normalizeReading is the inter-syllable separator
 *   contract.
 * - Boundary / encoding — full-width 　 vs ASCII space, null input,
 *   「（變）」 split on 成語典 reading.
 */

// The generator is an ES module loaded by a static import; a load failure fails
// the suite.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import * as gen from '../build_taiwan_reading_map.mjs';

// ── normalizeReading ──────────────────────────────────────────────────────

describe('normalizeReading — inter-syllable separator contract '
    + '(equivalence partitioning + boundary)', () => {

    it('full-width 　 (U+3000) is normalised to a single '
        + 'ASCII space (equivalence: full-width separator from 簡編本)', () => {
        const result = gen.normalizeReading('ㄍㄨˋ　ㄕˋ');
        assert.strictEqual(result, 'ㄍㄨˋ ㄕˋ');
    });

    it('ASCII space is preserved — no double-normalisation '
        + '(equivalence: 重編 uses ASCII space)', () => {
        const result = gen.normalizeReading('ㄧㄣˊ ㄏㄤˊ');
        assert.strictEqual(result, 'ㄧㄣˊ ㄏㄤˊ');
    });

    it('null input → empty string (boundary: null reading)', () => {
        const result = gen.normalizeReading(null);
        assert.strictEqual(result, '');
    });

    it('undefined input → empty string (boundary: absent reading)', () => {
        const result = gen.normalizeReading(undefined);
        assert.strictEqual(result, '');
    });

    it('single-syllable reading with no separator → unchanged '
        + '(boundary: minimal reading)', () => {
        const result = gen.normalizeReading('ㄍㄨˋ');
        assert.strictEqual(result, 'ㄍㄨˋ');
    });

    it('multiple full-width spaces → each replaced by ASCII space '
        + '(mutation pin: only replacing the first would leave later ones)', () => {
        const result = gen.normalizeReading('ㄧˊ　ㄦˊ　ㄙㄢ');
        assert.strictEqual(result, 'ㄧˊ ㄦˊ ㄙㄢ');
    });
});

// ── parseCsld — header-drift guard ───────────────────────────────────────

describe('parseCsld — header-drift throws on renamed required column '
    + '(error guessing)', () => {

    it('valid rows (correct header) parse without error '
        + '(equivalence: happy-path rows)', () => {
        const rows = [
            ['字詞號', '字詞名', '注音一式', '多音排序', '類別'],
            ['10001', '故', 'ㄍㄨˋ', '1', '詞'],
        ];
        assert.doesNotThrow(() => gen.parseCsld(rows));
    });

    it('header has renamed "注音" column → throws '
        + '(error guessing: header-drift guard)', () => {
        const rows = [
            ['字詞號', '字詞名', '拼音', '多音排序', '類別'],
            ['10001', '故', 'ㄍㄨˋ', '1', '詞'],
        ];
        assert.throws(() => gen.parseCsld(rows));
    });

    it('empty rows array → throws (boundary: no header)', () => {
        assert.throws(() => gen.parseCsld([]));
    });
});

// ── parseIdioms — 成語典 parsing (v2 new export) ──────────────────────────

describe('parseIdioms — 成語典 XLSX parsing, 「（變）」 split, header-drift guard '
    + '(error guessing + equivalence partitioning)', () => {

    it('idiom with no 「（變）」 marker → readAloud == benDiao '
        + '(equivalence: no variant; mutation pin: missing this case means '
        + 'readAloud is undefined instead of benDiao for plain idioms)', () => {
        const rows = [
            ['成語', '注音'],
            ['一心一意', 'ㄧ ㄒㄧㄣ ㄧ ㄧˋ'],
        ];
        const { idioms } = gen.parseIdioms(rows);
        const entry = idioms.get('一心一意');
        assert.notStrictEqual(entry, undefined);
        assert.strictEqual(entry.benDiao, 'ㄧ ㄒㄧㄣ ㄧ ㄧˋ');
        assert.strictEqual(entry.readAloud, 'ㄧ ㄒㄧㄣ ㄧ ㄧˋ');
    });

    it('idiom WITH 「（變）」 marker → benDiao/readAloud split '
        + '(equivalence: has variant; mutation pin: failing to split keeps '
        + 'the raw 「（變）」 string in benDiao and breaks the 1:1 invariant)', () => {
        // 一毛不拔: 本調 = ㄧ ㄇㄠˊ ㄅㄨˋ ㄅㄚˊ; 變調 = ㄧˋ ㄇㄠˊ ㄅㄨˋ ㄅㄚˊ
        const rows = [
            ['成語', '注音'],
            ['一毛不拔', 'ㄧ ㄇㄠˊ ㄅㄨˋ ㄅㄚˊ（變）ㄧˋ ㄇㄠˊ ㄅㄨˋ ㄅㄚˊ'],
        ];
        const { idioms } = gen.parseIdioms(rows);
        const entry = idioms.get('一毛不拔');
        assert.notStrictEqual(entry, undefined);
        assert.strictEqual(entry.benDiao, 'ㄧ ㄇㄠˊ ㄅㄨˋ ㄅㄚˊ');
        assert.strictEqual(entry.readAloud, 'ㄧˋ ㄇㄠˊ ㄅㄨˋ ㄅㄚˊ');
    });

    it('malformed 變調 (wrong syllable count) → readAloud falls back to benDiao '
        + '(error guessing: malformed variant discarded, not misaligned; '
        + 'mutation pin: keeping malformed col2 violates the 1:1 invariant)', () => {
        // Simulate a 4-char idiom whose 變調 only has 3 syllables after the marker
        const rows = [
            ['成語', '注音'],
            ['一毛不拔', 'ㄧ ㄇㄠˊ ㄅㄨˋ ㄅㄚˊ（變）ㄧˋ ㄇㄠˊ ㄅㄨˋ'],
        ];
        const { idioms } = gen.parseIdioms(rows);
        const entry = idioms.get('一毛不拔');
        assert.notStrictEqual(entry, undefined);
        // readAloud falls back to benDiao when 變調 syllable count is wrong
        assert.strictEqual(entry.readAloud, entry.benDiao);
    });

    it('本調 with wrong syllable count → idiom skipped '
        + '(error guessing: separator/format drift; mutation pin: keeping '
        + 'a misaligned benDiao breaks the engine\'s 1:1 invariant)', () => {
        // A 4-char idiom whose 本調 only has 3 syllables — format drift
        const rows = [
            ['成語', '注音'],
            ['一毛不拔', 'ㄧ ㄇㄠˊ ㄅㄨˋ'],  // 3 syllables for 4-char surface
        ];
        const { idioms } = gen.parseIdioms(rows);
        assert.strictEqual(idioms.has('一毛不拔'), false);
    });

    it('header with renamed 成語 column → throws '
        + '(error guessing: 成語典 header-drift guard)', () => {
        const rows = [
            ['詞語', '注音'],  // "詞語" instead of "成語"
            ['一毛不拔', 'ㄧ ㄇㄠˊ ㄅㄨˋ ㄅㄚˊ'],
        ];
        assert.throws(() => gen.parseIdioms(rows));
    });

    it('non-Han surface is skipped '
        + '(equivalence: non-Han filter; mutation pin: including non-Han chars '
        + 'would cause HAN_CHAR regex mismatch in the engine)', () => {
        // "test" is ASCII — should be filtered out
        const rows = [
            ['成語', '注音'],
            ['test', 'tㄟˋ sㄊ'],
        ];
        const { idioms } = gen.parseIdioms(rows);
        assert.strictEqual(idioms.has('test'), false);
    });

    it('parseIdioms returns stats with candidates / malformed counts '
        + '(mutation sensitivity: dropping stats loses the drop-rate guard)', () => {
        const rows = [
            ['成語', '注音'],
            ['一心一意', 'ㄧ ㄒㄧㄣ ㄧ ㄧˋ'],  // valid — counted as candidate
            ['一毛不拔', 'ㄧ ㄇㄠˊ ㄅㄨˋ'],       // malformed — wrong syllable count
        ];
        const { stats } = gen.parseIdioms(rows);
        assert.strictEqual(stats.candidates, 2);
        assert.strictEqual(stats.malformed, 1);
    });
});

// ── buildCharDefaults — CHAR_OVERRIDES verbatim guard ────────────────────

describe('buildCharDefaults — CHAR_OVERRIDES applied only when override is '
    + 'among the char\'s own readings (decision-table)', () => {

    it('override IN entries → applied as default '
        + '(decision-table: verbatim guard passes)', () => {
        const csldCharEntries = new Map([
            ['了', [{ order: 1, zhuyin: 'ㄌㄧㄠˇ' }, { order: 2, zhuyin: '˙ㄌㄜ' }]],
        ]);
        const { defaults } = gen.buildCharDefaults(csldCharEntries, new Map());
        if (gen.CHAR_OVERRIDES['了']) {
            assert.strictEqual(defaults.get('了'), gen.CHAR_OVERRIDES['了']);
        } else {
            assert.notStrictEqual(defaults.get('了'), undefined);
        }
    });

    it('char not in CHAR_OVERRIDES → default is first reading '
        + '(decision-table: no override applies)', () => {
        const csldCharEntries = new Map([
            ['測', [{ order: 1, zhuyin: 'ㄘㄜˋ' }]],
        ]);
        const { defaults } = gen.buildCharDefaults(csldCharEntries, new Map());
        assert.strictEqual(defaults.get('測'), 'ㄘㄜˋ');
    });

    // Each row: the character, 簡編本's readings in 多音排序 order, the default.
    for (const [char, readings, expected] of [
        ['還', ['ㄏㄨㄢˊ', 'ㄏㄞˊ'], 'ㄏㄞˊ'],
        ['都', ['ㄉㄨ', 'ㄉㄡ'], 'ㄉㄡ'],
        ['給', ['ㄐㄧˇ', 'ㄍㄟˇ'], 'ㄍㄟˇ'],
        ['沒', ['ㄇㄛˋ', 'ㄇㄟˊ'], 'ㄇㄟˊ'],
        ['更', ['ㄍㄥ', 'ㄍㄥˋ'], 'ㄍㄥˋ'],
        ['倒', ['ㄉㄠˇ', 'ㄉㄠˋ'], 'ㄉㄠˋ'],
        ['曾', ['ㄗㄥ', 'ㄘㄥˊ'], 'ㄘㄥˊ'],
        ['樂', ['ㄩㄝˋ', 'ㄌㄜˋ', 'ㄧㄠˋ'], 'ㄌㄜˋ'],
        ['嚇', ['ㄏㄜˋ', 'ㄒㄧㄚˋ'], 'ㄒㄧㄚˋ'],
        ['乾', ['ㄑㄧㄢˊ', 'ㄍㄢ'], 'ㄍㄢ'],
        ['彈', ['ㄉㄢˋ', 'ㄊㄢˊ'], 'ㄊㄢˊ'],
        ['阿', ['ㄜ', 'ㄚ'], 'ㄚ'],
        ['兒', ['ㄦˊ', 'ㄋㄧˊ', 'ㄦ'], 'ㄦ'],
        ['哩', ['ㄌㄧ', '˙ㄌㄧ', 'ㄌㄧˇ'], '˙ㄌㄧ'],
        ['罷', ['ㄅㄚˋ', '˙ㄅㄚ', 'ㄆㄧˊ'], '˙ㄅㄚ'],
        // Kept at the dictionary's first reading on purpose.
        ['得', ['ㄉㄜˊ', 'ㄉㄟˇ', '˙ㄉㄜ'], 'ㄉㄜˊ'],
        ['子', ['ㄗˇ', '˙ㄗ'], 'ㄗˇ'],
        ['地', ['ㄉㄧˋ', '˙ㄉㄜ'], 'ㄉㄧˋ'],
        ['頭', ['ㄊㄡˊ', '˙ㄊㄡ'], 'ㄊㄡˊ'],
        ['什', ['ㄕˊ', 'ㄕㄣˊ'], 'ㄕˊ'],
        ['呀', ['ㄧㄚ', '˙ㄧㄚ'], 'ㄧㄚ'],
    ]) {
        it(`${char} on its own reads ${expected}`, () => {
            const entries = readings.map((zhuyin, i) => ({ order: i + 1, zhuyin }));
            const { defaults, warnings } = gen.buildCharDefaults(new Map([[char, entries]]), new Map());
            assert.strictEqual(defaults.get(char), expected);
            assert.deepStrictEqual(warnings.filter((w) => w.startsWith(`override ${char}→`)), []);
        });
    }

    it('an override that is not one of the char\'s 簡編本 readings is dropped with a warning', () => {
        const { defaults, warnings } = gen.buildCharDefaults(
            new Map([['還', [{ order: 1, zhuyin: 'ㄏㄨㄢˊ' }]]]), new Map());
        assert.strictEqual(defaults.get('還'), 'ㄏㄨㄢˊ');
        assert.ok(warnings.some((w) => w.startsWith('override 還→')));
    });
});

// ── buildWordMap v2 — no pruning; idioms priority; IDIOM_OVERRIDES ─────────
//
// The v2 signature is buildWordMap(csldWords: Map<string,string>, idioms: Map)
// where idioms comes from parseIdioms(). charDefaults is NO LONGER a parameter.
// Return shape: { map, stats } where map values are { benDiao, readAloud: string|null }.
// 簡編本 words are NOT pruned — even if reading == char-default concat.
// Merge priority: 簡編本 (col1 only) → 成語典 idioms (col1+col2) → IDIOM_OVERRIDES → WORD_OVERRIDES.

describe('buildWordMap v2 — no pruning; idioms parameter; IDIOM_OVERRIDES + WORD_OVERRIDES '
    + '(mutation sensitivity + decision-table)', () => {

    it('著裝 in word map even with empty csldWords and empty idioms '
        + '(WORD_OVERRIDES always emitted; mutation pin: removing '
        + 'WORD_OVERRIDES emit loses 著裝 disambiguation)', () => {
        const { map: wordMap } = gen.buildWordMap(new Map(), new Map());
        if (gen.WORD_OVERRIDES['著裝']) {
            assert.strictEqual(wordMap.has('著裝'), true);
        }
    });

    for (const [word, first, expected] of [
        ['東西', 'ㄉㄨㄥ ㄒㄧ', 'ㄉㄨㄥ ˙ㄒㄧ'],
        ['那裡', 'ㄋㄚˇ ㄌㄧˇ', 'ㄋㄚˋ ㄌㄧˇ'],
        ['那些', 'ㄋㄚˇ ㄒㄧㄝ', 'ㄋㄚˋ ㄒㄧㄝ'],
        ['那樣', 'ㄋㄚˇ ㄧㄤˋ', 'ㄋㄚˋ ㄧㄤˋ'],
        ['那般', 'ㄋㄚˇ ㄅㄢ', 'ㄋㄚˋ ㄅㄢ'],
        ['所長', 'ㄙㄨㄛˇ ㄔㄤˊ', 'ㄙㄨㄛˇ ㄓㄤˇ'],
    ]) {
        it(`${word} reads ${expected}, not 簡編本's first reading`, () => {
            const { map: wordMap } = gen.buildWordMap(new Map([[word, first]]), new Map());
            assert.deepStrictEqual(wordMap.get(word), { benDiao: expected, readAloud: null });
        });
    }

    it('簡編本 word NOT pruned even when reading == char-default concat '
        + '(v2 no-prune contract; mutation pin: re-enabling pruning would drop '
        + '系統 as a segmentation anchor and break 系統｜一致 FMM split)', () => {
        // 故事 with reading == per-char concat → in v1 this was pruned; in v2 it is kept
        const csldWords = new Map([['故事', 'ㄍㄨˋ ㄕˋ']]);
        const { map: wordMap } = gen.buildWordMap(csldWords, new Map());
        assert.strictEqual(wordMap.has('故事'), true);
        const entry = wordMap.get('故事');
        assert.strictEqual(entry.benDiao, 'ㄍㄨˋ ㄕˋ');
        assert.strictEqual(entry.readAloud, null);  // 簡編本 word → no col2
    });

    it('polyphonic word from csldWords is present with col1 reading '
        + '(equivalence: polyphonic disambiguation kept)', () => {
        const csldWords = new Map([['銀行', 'ㄧㄣˊ ㄏㄤˊ']]);
        const { map: wordMap } = gen.buildWordMap(csldWords, new Map());
        assert.strictEqual(wordMap.has('銀行'), true);
        assert.strictEqual(wordMap.get('銀行').benDiao, 'ㄧㄣˊ ㄏㄤˊ');
    });

    it('成語典 idiom overrides 簡編本 entry and carries readAloud col2 '
        + '(decision-table: higher merge priority; mutation pin: if idioms did '
        + 'not override 簡編本, the generic sandhi rule would still fire on '
        + 'enumeration idioms whose 一 should stay 本調)', () => {
        // 一心一意 in both csldWords (lower priority) and idioms (higher priority)
        const csldWords = new Map([['一心一意', 'ㄧ ㄒㄧㄣ ㄧ ㄧˋ']]);
        const idioms = new Map([
            ['一心一意', { benDiao: 'ㄧ ㄒㄧㄣ ㄧ ㄧˋ', readAloud: 'ㄧˋ ㄒㄧㄣ ㄧˋ ㄧˋ' }],
        ]);
        const { map: wordMap } = gen.buildWordMap(csldWords, idioms);
        const entry = wordMap.get('一心一意');
        assert.notStrictEqual(entry, undefined);
        // idiom overrides → readAloud is set (not null)
        assert.strictEqual(entry.readAloud, 'ㄧˋ ㄒㄧㄣ ㄧˋ ㄧˋ');
        assert.strictEqual(entry.benDiao, 'ㄧ ㄒㄧㄣ ㄧ ㄧˋ');
    });

    it('IDIOM_OVERRIDES exported and contains the three maintainer-curated idioms '
        + '(mutation pin: removing IDIOM_OVERRIDES silently breaks 獨一無二/說一不二/殺一儆百 '
        + 'which would then sandhi by the generic rule instead of staying 本調)', () => {
        assert.notStrictEqual(gen.IDIOM_OVERRIDES, undefined);
        assert.notStrictEqual(gen.IDIOM_OVERRIDES['獨一無二'], undefined);
        assert.notStrictEqual(gen.IDIOM_OVERRIDES['說一不二'], undefined);
        assert.notStrictEqual(gen.IDIOM_OVERRIDES['殺一儆百'], undefined);
    });

    it('buildWordMap emits IDIOM_OVERRIDES with readAloud ≠ null '
        + '(decision-table: IDIOM_OVERRIDES carry col2 so branch A fires; '
        + 'mutation pin: readAloud:null would let the generic rule fire)', () => {
        const { map: wordMap } = gen.buildWordMap(new Map(), new Map());
        const entry = wordMap.get('獨一無二');
        assert.notStrictEqual(entry, undefined);
        assert.notStrictEqual(entry.readAloud, null);
        assert.strictEqual(typeof entry.readAloud, 'string');
    });

    it('說一不二 IDIOM_OVERRIDE benDiao / readAloud correct '
        + '(equivalence: verify actual syllables — 一 stays 本調 in benDiao, '
        + '不→ㄅㄨˊ already applied in readAloud; mutation pin: swapping benDiao '
        + 'and readAloud would invert 口語變調 ON/OFF display)', () => {
        const { map: wordMap } = gen.buildWordMap(new Map(), new Map());
        const entry = wordMap.get('說一不二');
        assert.notStrictEqual(entry, undefined);
        // benDiao (citation, ON=OFF): 不=ㄅㄨˋ (base)
        assert.strictEqual(entry.benDiao, 'ㄕㄨㄛ ㄧ ㄅㄨˋ ㄦˋ');
        // readAloud (ON): 不→ㄅㄨˊ (already sandhi'd)
        assert.strictEqual(entry.readAloud, 'ㄕㄨㄛ ㄧ ㄅㄨˊ ㄦˋ');
    });
});
