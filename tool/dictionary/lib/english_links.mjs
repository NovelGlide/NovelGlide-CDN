// =============================================================================
// tool/dictionary/lib/english_links.mjs
//
// How an English word relates to the headword it points at. The app reads a
// word's inflections and regional spellings together with the headword (went →
// go, colour → color), and lists every other relation apart (give is also a
// spelling of gyve; been is a dialectal plural of bee).
//
// Wiktionary's tags say which it is, but often leave the region out (grey,
// programme) or name one where the two words are not one word to a reader
// (check → chick). So the links of the commonest words were read one by one:
// data/english_links.tsv holds them, one `form<TAB>lemma<TAB>kind` a line, and it
// wins over the tags. A link the dump only seems to give, because it split a
// phrase or turned a link round, is `none` there and left out. What neither the
// file nor the tags can tell is `other`.
// =============================================================================
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const LINK_KINDS = Object.freeze({ inflection: 'inflection', regional: 'regional', other: 'other' });
export const NOT_A_LINK = 'none';
const REVIEWED_KINDS = new Set([...Object.values(LINK_KINDS), NOT_A_LINK]);

const REVIEWED_LINKS_FILE = resolve(dirname(fileURLToPath(import.meta.url)), '../data/english_links.tsv');

const INFLECTION_TAGS = new Set([
    'plural', 'past', 'present', 'participle', 'gerund', 'singular', 'first-person', 'second-person', 'third-person',
    'comparative', 'superlative', 'objective', 'oblique', 'possessive', 'reflexive',
]);
const REGION_TAGS = new Set([
    'US', 'UK', 'Canada', 'Australia', 'New-Zealand', 'Ireland', 'Scotland', 'India', 'South-Africa', 'Philippines',
    'Singapore', 'Malaysia', 'Hong-Kong', 'Commonwealth', 'British', 'North-America', 'Oxford', 'Non-Oxford',
]);
// A relation with one of these is not how the word is written or inflected
// today, whatever else the tags say.
const UNUSUAL_TAGS = new Set([
    'obsolete', 'archaic', 'dated', 'historical', 'rare', 'uncommon', 'dialectal', 'nonstandard', 'proscribed',
    'misspelling', 'misconstruction', 'hypercorrect', 'pronunciation-spelling', 'deliberate', 'humorous', 'childish',
    'Internet', 'Leet', 'slang', 'poetic', 'nonce-word',
]);
const SHORTENING_TAGS = new Set(['abbreviation', 'initialism', 'acronym', 'clipping', 'ellipsis', 'contraction', 'symbol']);

// The kind the tags of a link give.
export const classifyLinkTags = (tags = []) => {
    if (tags.some((tag) => UNUSUAL_TAGS.has(tag) || SHORTENING_TAGS.has(tag))) {
        return LINK_KINDS.other;
    }
    if (!tags.includes('alternative') && !tags.includes('alt-of') && tags.some((tag) => INFLECTION_TAGS.has(tag))) {
        return LINK_KINDS.inflection;
    }
    return tags.some((tag) => REGION_TAGS.has(tag)) ? LINK_KINDS.regional : LINK_KINDS.other;
};

// The words of a note, in the order English puts them.
const NOTE_WORDS = [
    'obsolete', 'archaic', 'dated', 'rare', 'nonstandard', 'dialectal', 'poetic', 'humorous', 'lowercase', 'uppercase',
    'feminine', 'masculine', 'gender-neutral', 'attributive', 'emphatic',
    'first-person', 'second-person', 'third-person', 'singular', 'plural', 'comparative', 'superlative',
    'objective', 'oblique', 'accusative', 'possessive', 'reflexive', 'present', 'past', 'participle', 'gerund',
];

// What to say about a form the headword's entry only lists, in the words
// Wiktionary's own notes use.
export const describeListedForm = (tags, lemma) => {
    if (!tags.includes('alternative')) {
        if (tags.includes('abbreviation')) {
            return `Abbreviation of ${lemma}.`;
        }
        const words = NOTE_WORDS.filter((word) => tags.includes(word)).join(' ');
        if (words !== '') {
            return `${words[0].toUpperCase()}${words.slice(1)} form of ${lemma}.`;
        }
    }
    return `Alternative form of ${lemma}.`;
};

const toLinkId = (form, lemma) => `${form}\t${lemma}`;

// The reviewed links, `form<TAB>lemma` → kind. Throws on a line that is not
// one, or a link listed twice.
export const parseReviewedLinks = (text) => {
    const kindByLink = new Map();
    for (const line of text.split('\n')) {
        if (line === '' || line.startsWith('#')) {
            continue;
        }
        const [form, lemma, kind, ...rest] = line.split('\t');
        const id = toLinkId(form, lemma);
        if (!REVIEWED_KINDS.has(kind) || rest.length > 0 || kindByLink.has(id)) {
            throw new Error(`english_links.tsv: bad or repeated line "${line}"`);
        }
        kindByLink.set(id, kind);
    }
    return kindByLink;
};

export const readReviewedLinks = () => parseReviewedLinks(readFileSync(REVIEWED_LINKS_FILE, 'utf8'));

// The kind of the link `form` → `lemma`, or NOT_A_LINK: the reviewed one, else the most
// everyday of `kinds`, what its tags gave each time the dump names it.
export const pickLinkKind = (form, lemma, kinds, reviewedLinks) => reviewedLinks.get(toLinkId(form, lemma))
    ?? Object.values(LINK_KINDS).find((kind) => kinds.includes(kind));
