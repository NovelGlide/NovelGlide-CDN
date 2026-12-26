// =============================================================================
// tool/dictionary/lib/kaikki_en.mjs
//
// Reads the English Wiktionary dump that kaikki.org extracts with wiktextract
// (English entries only, CC BY-SA 4.0, Wiktionary contributors) and turns it
// into what the English packs hold: headwords with IPA and senses, the
// inflected and alternative forms that point at a headword, and the phrases
// each word belongs to.
//
// What it drops, and counts:
//   • proper names (`pos: name`) and entries of other languages;
//   • senses tagged rare or dialectal, and senses with no definition. An
//     obsolete or archaic sense is kept, whatever else it is, with `isArchaic`;
//   • quotations as examples (only usage examples are kept, two at most, each
//     no longer than MAX_EXAMPLE_CHARS).
//
// A sense that only says "simple past of go" or "alternative form of colour"
// is not kept as a sense: it becomes a form row (went → go), which is how the
// lookup gets from a form to its headword. Each row says how the two relate
// (english_links.mjs), and an `other` one what Wiktionary says of it.
//
// Each kept sense carries its key (toSenseKey), which the data files of the
// English → 日 / 繁 / 简 packs match on, and the equivalents its Wiktionary
// translation table gives (english_translations.mjs), when it has any.
//
// The parse is pure (records in, rows out); download and pack writing stay
// with the caller.
// =============================================================================
import {
    classifyLinkTags, describeListedForm, LINK_KINDS, NOT_A_LINK, pickLinkKind,
} from './english_links.mjs';
import { readWiktionaryEquivalents, toSenseKey } from './english_translations.mjs';

const ARCHAIC_SENSE_TAGS = new Set(['obsolete', 'archaic']);
const DROP_SENSE_TAGS = new Set(['rare', 'dialectal']);
const FORM_SKIP_TAGS = new Set([
    'table-tags', 'inflection-template', 'class', 'romanization', 'canonical',
    // The entry is the form there, and what it lists is the headword (yourself lists you).
    'reflexive-of', 'plural-of', 'positive',
]);
const MAX_EXAMPLES = 2;
export const MAX_EXAMPLE_CHARS = 200;

// Words a phrase is never indexed under: tapping "the" should not list every
// phrase with "the" in it, and the placeholders stand for any word.
export const PHRASE_SKIP_WORDS = new Set([
    'a', 'an', 'the', 'and', 'or',
    'one', "one's", 'oneself', 'someone', "someone's", 'somebody', "somebody's",
    'something', "something's", 'sb', 'sth',
]);

const US_TAGS = new Set(['US', 'General-American']);
const UK_TAGS = new Set(['UK', 'Received-Pronunciation']);

// A region or dialect in the label a definition opens with, "(Southern US or
// African-American Vernacular)". The dump's tags leave many of them out.
const REGION_LABEL = new RegExp(`^\\([^)]*\\b(?:${[
    'US', 'UK', 'British', 'Britain', 'America', 'American', 'African-American', 'MLE', 'Scotland', 'Scottish', 'Scots',
    'Ireland', 'Irish', 'England', 'Ulster', 'Wales', 'Welsh', 'Geordie', 'Northumbria', 'Yorkshire', 'Lancashire',
    'Cumbria', 'Cornwall', 'Devon', 'Midlands', 'West Country', 'Canada', 'Canadian', 'Australia', 'Australian',
    'New Zealand', 'South Africa', 'India', 'Pakistan', 'Singapore', 'Singlish', 'Malaysia', 'Manglish', 'Philippines',
    'Hong Kong', 'Jamaica', 'Caribbean', 'Nigeria', 'Commonwealth', 'Appalachia', 'New England', 'Texas', 'Cockney',
    'regional', 'dialect', 'dialectal',
].join('|')})\\b[^)]*\\)`);

// One line of plain text, with none of the control characters the pack
// format uses as separators.
const tidy = (text) => String(text ?? '')
    .replace(/[\x00-\x1f\x7f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const createEnglishParseStats = () => ({
    records: 0,
    otherLanguage: 0,
    names: 0,
    sensesKept: 0,
    sensesDropped: 0,
    formSenses: 0,
});

// The first phonemic (/…/) transcription whose tags match, else the first
// phonetic ([…]) one.
const pickIpa = (sounds, matches) => {
    const candidates = sounds.filter((s) => typeof s.ipa === 'string' && s.ipa !== '' && matches(s.tags ?? []));
    const phonemic = candidates.find((s) => s.ipa.startsWith('/'));
    return tidy((phonemic ?? candidates[0])?.ipa ?? '');
};

export const readIpa = (record) => {
    const sounds = record.sounds ?? [];
    return {
        ipaUs: pickIpa(sounds, (tags) => tags.some((t) => US_TAGS.has(t))),
        ipaUk: pickIpa(sounds, (tags) => tags.some((t) => UK_TAGS.has(t))),
        ipaOther: pickIpa(sounds, (tags) => tags.length === 0),
    };
};

const readExamples = (sense) => (sense.examples ?? [])
    .filter((e) => e.type !== 'quotation')
    .map((e) => tidy(e.text))
    .filter((t) => t !== '' && t.length <= MAX_EXAMPLE_CHARS)
    .slice(0, MAX_EXAMPLES);

// The headword a form-of / alt-of sense points at, or null.
const readFormTarget = (sense) => {
    const target = sense.form_of?.[0]?.word ?? sense.alt_of?.[0]?.word;
    return typeof target === 'string' && target !== '' ? tidy(target) : null;
};

// Inflected forms listed on the headword's own entry (go → goes, going, went,
// gone). Forms of more than one word ("has gone", "more happy") are left out:
// the lookup only maps one word to a headword.
const readListedForms = (record, headword) => (record.forms ?? [])
    .filter((f) => !(f.tags ?? []).some((t) => FORM_SKIP_TAGS.has(t)))
    .map((f) => ({ form: tidy(f.form), tags: f.tags ?? [] }))
    .filter(({ form }) => form !== '' && form !== headword && !form.includes(' ') && form !== '-');

// Parses one dump record into { headword, pos, ipa, senses, forms }, or null
// when the record is dropped whole. `forms` are the links { form,
// lemma, kind, pos, note, isListed }: `isListed` when the headword's entry only
// lists the form, and its note is ours.
export const parseEnglishRecord = (record, stats) => {
    stats.records += 1;
    if (record.lang_code !== 'en') {
        stats.otherLanguage += 1;
        return null;
    }
    if (record.pos === 'name') {
        stats.names += 1;
        return null;
    }
    const headword = tidy(record.word);
    if (headword === '') {
        return null;
    }
    const pos = tidy(record.pos);
    const senses = [];
    const forms = readListedForms(record, headword).map(({ form, tags }) => ({
        form, lemma: headword, kind: classifyLinkTags(tags), pos, note: describeListedForm(tags, headword), isListed: true,
    }));
    for (const sense of record.senses ?? []) {
        const target = readFormTarget(sense);
        const definition = tidy((sense.raw_glosses ?? sense.glosses ?? []).at(-1));
        const tags = sense.tags ?? [];
        if (target !== null) {
            stats.formSenses += 1;
            if (target !== headword) {
                forms.push({
                    form: headword, lemma: target, kind: classifyLinkTags(sense.tags), pos, note: definition, isListed: false,
                });
            }
            continue;
        }
        const isArchaic = tags.some((t) => ARCHAIC_SENSE_TAGS.has(t));
        if (definition === '' || (!isArchaic && tags.some((t) => DROP_SENSE_TAGS.has(t)))) {
            stats.sensesDropped += 1;
            continue;
        }
        stats.sensesKept += 1;
        const kept = {
            pos, definition, examples: readExamples(sense), key: toSenseKey(headword, pos, definition), isArchaic,
        };
        const wiktionary = readWiktionaryEquivalents(sense);
        if (wiktionary.ja.length + wiktionary.zhHant.length + wiktionary.zhHans.length > 0) {
            kept.wiktionary = wiktionary;
        }
        senses.push(kept);
    }
    return { headword, ipa: readIpa(record), senses, forms };
};

// The words a phrase is indexed under: each word of a headword with a space,
// lower-cased, without the words in PHRASE_SKIP_WORDS. A one-word headword
// gives none.
export const listPhraseWords = (headword) => {
    if (!headword.includes(' ')) {
        return [];
    }
    const words = headword
        .toLowerCase()
        .split(' ')
        .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}']+$/gu, ''))
        .filter((w) => w !== '' && !PHRASE_SKIP_WORDS.has(w));
    return [...new Set(words)];
};

// Collects parsed records into the rows a pack holds. Records sharing a
// headword (one per part of speech) become one word with all their senses,
// in dump order; its IPA is the first non-empty one of each kind. `reviewedLinks`
// is what readReviewedLinks gives.
export const createEnglishCollector = (reviewedLinks = new Map()) => {
    const words = new Map();
    const forms = new Map();

    const add = (parsed) => {
        if (parsed === null) {
            return;
        }
        for (const { form, lemma, ...link } of parsed.forms) {
            const linksByLemma = forms.get(form) ?? new Map();
            linksByLemma.set(lemma, [...(linksByLemma.get(lemma) ?? []), link]);
            forms.set(form, linksByLemma);
        }
        if (parsed.senses.length === 0) {
            return;
        }
        const word = words.get(parsed.headword) ?? {
            headword: parsed.headword, ipaUs: '', ipaUk: '', ipaOther: '', senses: [],
        };
        word.ipaUs ||= parsed.ipa.ipaUs;
        word.ipaUk ||= parsed.ipa.ipaUk;
        word.ipaOther ||= parsed.ipa.ipaOther;
        word.senses.push(...parsed.senses);
        words.set(parsed.headword, word);
    };

    const pickKind = (form, lemma, links) => pickLinkKind(form, lemma, links.map((link) => link.kind), reviewedLinks);

    // Whether a form has something to show without its `other` links: senses of
    // its own (give), or a word it inflects or respells (grew → grow).
    const hasOwnContent = (form, linksByLemma) => words.has(form)
        || [...linksByLemma].some(([lemma, links]) => words.has(lemma)
            && [LINK_KINDS.inflection, LINK_KINDS.regional].includes(pickKind(form, lemma, links)));

    // The rows of one form and lemma: one, or for an `other` link one for each
    // thing Wiktionary says of it. A form with nothing else to show is read as
    // the word its `other` link points at (labor → labour).
    const toFormRows = (form, lemma, links, keepsOther) => {
        const kind = pickKind(form, lemma, links);
        if (kind === NOT_A_LINK) {
            return [];
        }
        if (kind !== LINK_KINDS.other || !keepsOther) {
            return [{ form, lemma, kind: kind === LINK_KINDS.other ? LINK_KINDS.regional : kind, pos: '', note: '' }];
        }
        const noted = links.filter((link) => !link.isListed && link.note !== '');
        const rows = (noted.length > 0 ? noted : links).map(({ pos, note }) => ({ form, lemma, kind, pos, note }));
        return [...new Map(rows.map((row) => [`${row.pos}\t${row.note}`, row])).values()];
    };

    // Whether a word's present-day senses are all of one region or dialect.
    const isRegionalWord = (word) => {
        const senses = word.senses.filter((sense) => !sense.isArchaic);
        return senses.length > 0 && senses.every((sense) => REGION_LABEL.test(sense.definition));
    };

    // Forms whose lemma has a word, and phrases indexed by word.
    const finish = () => {
        const formRows = [];
        let formsWithoutLemma = 0;
        for (const [form, linksByLemma] of forms) {
            const keepsOther = hasOwnContent(form, linksByLemma);
            for (const [lemma, links] of linksByLemma) {
                if (words.has(lemma)) {
                    formRows.push(...toFormRows(form, lemma, links, keepsOther));
                } else {
                    formsWithoutLemma += 1;
                }
            }
        }
        const phraseRows = [];
        for (const headword of words.keys()) {
            for (const word of listPhraseWords(headword)) {
                phraseRows.push({ word, phrase: headword });
            }
        }
        const wordRows = [...words.values()].map((word) => ({ ...word, isRegional: isRegionalWord(word) }));
        return { words: wordRows, forms: formRows, phrases: phraseRows, formsWithoutLemma };
    };

    return { add, finish };
};
