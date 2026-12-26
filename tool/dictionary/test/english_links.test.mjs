import assert from 'node:assert/strict';
import { test } from 'node:test';

import { classifyLinkTags, describeListedForm, parseReviewedLinks, pickLinkKind, readReviewedLinks } from '../lib/english_links.mjs';

test('tags: an inflection, a regional spelling, or anything else', () => {
    assert.equal(classifyLinkTags(['form-of', 'participle', 'past', 'UK']), 'inflection');
    assert.equal(classifyLinkTags(['alt-of', 'alternative', 'US']), 'regional');
    assert.equal(classifyLinkTags(['alt-of', 'alternative']), 'other');
    assert.equal(classifyLinkTags(['alt-of', 'alternative', 'plural', 'plural-only']), 'other');
    assert.equal(classifyLinkTags(['UK', 'dialectal', 'form-of', 'plural']), 'other');
    assert.equal(classifyLinkTags(['US', 'abbreviation', 'alt-of']), 'other');
    assert.equal(classifyLinkTags(), 'other');
});

test('the most everyday kind of a link counts, unless it was reviewed', () => {
    const reviewed = parseReviewedLinks('# note\nart\tbe\tother\n');
    assert.equal(pickLinkKind('been', 'be', ['other', 'inflection'], reviewed), 'inflection');
    assert.equal(pickLinkKind('art', 'be', ['inflection'], reviewed), 'other');
});

test('a reviewed line that is malformed or repeated throws', () => {
    assert.throws(() => parseReviewedLinks('a\tb\tmaybe'), /bad or repeated/);
    assert.throws(() => parseReviewedLinks('a\tb'), /bad or repeated/);
    assert.throws(() => parseReviewedLinks('a\tb\tother\na\tb\tregional'), /bad or repeated/);
});

test('the reviewed file reads, and keeps the words people mix up apart', () => {
    const reviewed = readReviewedLinks();
    assert.equal(reviewed.get('grey\tgray'), 'regional');
    assert.equal(reviewed.get('give\tgyve'), 'other');
    assert.equal(reviewed.get('check\tchick'), 'other');
    assert.equal(reviewed.get('him\the'), 'inflection');
});

test('a listed form is described by its tags', () => {
    assert.equal(describeListedForm(['alternative'], 'bein'), 'Alternative form of bein.');
    assert.equal(describeListedForm(['archaic', 'participle', 'past'], 'owe'), 'Archaic past participle form of owe.');
    assert.equal(describeListedForm(['abbreviation'], 'average'), 'Abbreviation of average.');
    assert.equal(describeListedForm([], '⠁'), 'Alternative form of ⠁.');
});
