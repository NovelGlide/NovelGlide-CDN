// =============================================================================
// tool/dictionary/lib/moe_overlap.mjs
//
// Drops the Wiktionary senses that were copied from the Ministry of Education
// (教育部) dictionaries. Those are CC BY-ND: their text may not be turned into
// Simplified Chinese, so a Simplified pack must not carry a definition that came
// from them, however the wiki reworded its script.
//
// The MOE text compared against (the "corpus") is what the Ministry wrote:
//   • 簡編本: 釋義;
//   • 成語典: the ten columns the Ministry wrote (釋義, 典源注解, 典故說明, the
//     用法說明 and 辨識 columns);
//   • 重編本 (g0v snapshot): def, example and link.
// Quotations from classical books (重編本 quote, 成語典 典源) are not the
// Ministry's text and are left out.
//
// Both sides go through opencc t2s, then `normalizeForCompare` (NFKC, lower case,
// common variant characters folded, everything but letters and digits removed).
// A sense is dropped when any of these holds:
//   1. 30% or more of its 4-character runs appear in the MOE text of the same
//      headword (either script);
//   2. it shares a run of 8 or more characters with any MOE text;
//   3. it is 6 or 7 characters long and appears whole in any MOE text.
// A sense under 4 characters has no 4-character run and is kept.
//
// A headword whose senses left are all marked archaic, obsolete, dated or
// historical, after a current sense was dropped, is dropped whole: showing only
// "制造银器的行业" for 银行 misleads more than showing nothing.
//
// The thresholds come from a trial over the whole dump: rule 1 alone at 30%
// also drops short everyday definitions that merely share a phrase, and at 50%
// lets close paraphrases through, so rules 2 and 3 catch long copies anywhere
// and short ones copied whole.
// =============================================================================

export const HEAD_OVERLAP_LIMIT = 0.3;
export const COPIED_RUN = 8;
export const WHOLE_COPY_LENGTHS = [6, 7];
const GRAM = 4;

// Variant characters folded for comparison only, so that a variant spelling
// does not hide a copied sentence.
const FOLD = {
    著: '着', 衹: '只', 祇: '只', 妳: '你', 牠: '它', 祂: '他', 甚: '什', 徬: '彷', 姪: '侄', 藷: '薯', 汚: '污',
    瞭: '了', 藉: '借', 麽: '么', 佈: '布', 佔: '占', 週: '周', 裏: '里', 爲: '为', 衆: '众', 羣: '群', 峯: '峰',
};
const FOLD_RE = new RegExp(`[${Object.keys(FOLD).join('')}]`, 'gu');

// `t2sText` must already be through opencc t2s.
export const normalizeForCompare = (t2sText) => t2sText.normalize('NFKC')
    .toLowerCase()
    .replace(FOLD_RE, (c) => FOLD[c])
    .replace(/[^\p{L}\p{N}]/gu, '');

// The runs of `n` characters in `chars` (an array of characters).
const listRuns = (chars, n) => {
    const out = [];
    for (let i = 0; i + n <= chars.length; i += 1) {
        out.push(chars.slice(i, i + n).join(''));
    }
    return out;
};

const ESCAPED_BREAK = /_x00(?:0d|0a)_|\r|\n/gi;
const IDIOM_COLUMNS = [
    '釋義', '典源注解', '典故說明', '用法說明-語義說明', '用法說明-使用類別', '用法說明-例句',
    '辨識-形音辨誤', '辨識-同', '辨識-異', '辨識-例句',
];

const findColumn = (header, name) => {
    const index = header.indexOf(name);
    if (index < 0) {
        throw new Error(`MOE corpus: column not found: ${name}`);
    }
    return index;
};

// The MOE text as [{ head, text }] (Traditional, as the Ministry wrote it), one
// entry per line of each field. `csldRows` / `idiomRows` are the workbooks'
// rows with the header in row 0; `revised` is g0v's dict-revised.json.
export const listMoeSegments = (csldRows, idiomRows, revised) => {
    const segments = [];
    const add = (head, raw) => {
        for (const part of String(raw ?? '').split(ESCAPED_BREAK)) {
            const text = part.replace(/\s+/g, ' ').trim();
            if (text !== '') {
                segments.push({ head: String(head ?? '').replace(/[\r\n]/g, ''), text });
            }
        }
    };

    const csldWord = findColumn(csldRows[0], '字詞名');
    const csldGloss = findColumn(csldRows[0], '釋義');
    for (const row of csldRows.slice(1)) {
        add(row[csldWord], row[csldGloss]);
    }

    const idiom = findColumn(idiomRows[0], '成語');
    const idiomColumns = IDIOM_COLUMNS.map((name) => findColumn(idiomRows[0], name));
    for (const row of idiomRows.slice(1)) {
        for (const column of idiomColumns) {
            add(row[idiom], row[column]);
        }
    }

    for (const entry of revised) {
        for (const heteronym of entry.heteronyms ?? []) {
            for (const definition of heteronym.definitions ?? []) {
                add(entry.title, definition.def);
                for (const extra of [definition.example, definition.link].flat()) {
                    if (extra) {
                        add(entry.title, extra);
                    }
                }
            }
        }
    }
    return segments;
};

// The corpus ready to compare against: `segments` ([{ head, text }] from
// listMoeSegments) through `t2s` (batch opencc t2s, array in, array out) and
// normalizeForCompare.
export const normalizeMoeSegments = (segments, t2s) => {
    const texts = t2s(segments.map((s) => s.text)).map(normalizeForCompare);
    const heads = t2s(segments.map((s) => s.head)).map(normalizeForCompare);
    return texts.map((text, i) => ({ head: heads[i], text }));
};

// Compares texts with the corpus. `entries`: [{ text, heads }], both
// normalized, `heads` the headwords whose 教育部 text the entry is held
// against. Returns, per entry, { chars, grams, sharedGrams, copiedRun,
// isWholeCopy }: its characters, its number of 4-character runs, how many of
// them the text of its headwords holds, the first run of COPIED_RUN
// characters any 教育部 text holds ('' for none), and whether a text of
// WHOLE_COPY_LENGTHS characters appears whole.
export const compareWithMoe = (entries, corpus) => {
    const scored = entries.map(({ text, heads }) => {
        const chars = Array.from(text);
        return { chars, grams: listRuns(chars, GRAM), runs: listRuns(chars, COPIED_RUN), heads };
    });

    // The 4-character runs per headword, built only for the headwords asked.
    const wantedHeads = new Set(scored.flatMap((s) => s.heads));
    const gramsByHead = new Map();
    for (const { head, text } of corpus) {
        if (!wantedHeads.has(head)) {
            continue;
        }
        const set = gramsByHead.get(head) ?? new Set();
        for (const gram of listRuns(Array.from(text), GRAM)) {
            set.add(gram);
        }
        gramsByHead.set(head, set);
    }

    // The longer runs: collect the ones the entries could match, then look for
    // them in the whole corpus (a run of 8 shared anywhere means the entry
    // shares a run of 8 or more).
    const wanted = new Map(WHOLE_COPY_LENGTHS.concat(COPIED_RUN).map((n) => [n, new Set()]));
    for (const s of scored) {
        for (const run of s.runs) {
            wanted.get(COPIED_RUN).add(run);
        }
        if (WHOLE_COPY_LENGTHS.includes(s.chars.length)) {
            wanted.get(s.chars.length).add(s.chars.join(''));
        }
    }
    const found = new Map([...wanted.keys()].map((n) => [n, new Set()]));
    for (const { text } of corpus) {
        const chars = Array.from(text);
        for (const [n, set] of wanted) {
            for (const run of listRuns(chars, n)) {
                if (set.has(run)) {
                    found.get(n).add(run);
                }
            }
        }
    }

    return scored.map((s) => {
        const headGrams = s.heads.map((h) => gramsByHead.get(h)).filter(Boolean);
        return {
            chars: s.chars,
            grams: s.grams.length,
            sharedGrams: s.grams.filter((g) => headGrams.some((set) => set.has(g))).length,
            copiedRun: s.runs.find((run) => found.get(COPIED_RUN).has(run)) ?? '',
            isWholeCopy: WHOLE_COPY_LENGTHS.includes(s.chars.length)
                && found.get(s.chars.length).has(s.chars.join('')),
        };
    });
};

// Scores each sense against the corpus and returns the ones to keep.
//
// `senses`: [{ trad, simp, hans, old }] — `hans` is the t2s definition.
// `segments`: [{ head, text }] from listMoeSegments.
// `t2s`: batch opencc t2s (array in, array out).
// Returns { kept, stats }.
export const filterMoeCopies = (senses, segments, t2s) => {
    const words = [...new Set(senses.flatMap((s) => [...s.trad, ...s.simp]))];
    const wordKeys = new Map(t2s(words).map((w, i) => [words[i], normalizeForCompare(w)]));
    const compared = compareWithMoe(senses.map((sense) => ({
        text: normalizeForCompare(sense.hans),
        heads: [...new Set([...sense.trad, ...sense.simp].map((w) => wordKeys.get(w)))],
    })), normalizeMoeSegments(segments, t2s));

    const stats = { senses: senses.length, headOverlap: 0, copiedRun: 0, wholeCopy: 0, onlyOldLeft: 0 };
    const survivors = [];
    const dropped = [];
    senses.forEach((sense, i) => {
        const { grams, sharedGrams, copiedRun, isWholeCopy } = compared[i];
        if (grams > 0 && sharedGrams / grams >= HEAD_OVERLAP_LIMIT) {
            stats.headOverlap += 1;
            dropped.push(sense);
        } else if (copiedRun !== '') {
            stats.copiedRun += 1;
            dropped.push(sense);
        } else if (isWholeCopy) {
            stats.wholeCopy += 1;
            dropped.push(sense);
        } else {
            survivors.push(sense);
        }
    });

    // A headword left with old senses only, after a current one was dropped.
    const lostCurrent = new Set(dropped.filter((s) => !s.old).map((s) => s.trad[0]));
    const keptByHead = new Map();
    for (const sense of survivors) {
        const list = keptByHead.get(sense.trad[0]) ?? [];
        list.push(sense);
        keptByHead.set(sense.trad[0], list);
    }
    const kept = [];
    for (const [head, list] of keptByHead) {
        if (lostCurrent.has(head) && list.every((s) => s.old)) {
            stats.onlyOldLeft += 1;
            continue;
        }
        kept.push(...list);
    }
    stats.kept = kept.length;
    return { kept, stats };
};
