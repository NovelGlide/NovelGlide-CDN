// =============================================================================
// tool/dictionary/lib/shard_key.mjs
//
// How a pack is cut into shards, and how a word finds its shard.
// The app runs the same rule, so the two must agree; the shared cases are in
// tool/dictionary/data/shard_key_corpus.json, which the app's tests read too.
//
// The rule goes by the source language (findKeyRule). An English word is keyed
// by its spelling (toSpellingKey): Unicode NFKD, combining marks dropped,
// lower-cased, every character that is not a–z replaced by `_`, then padded
// with `_` to KEY_LENGTH characters (cut there if longer).
//
//   Éclair  → eclai          s       → s____
//   don't   → don_t          12th    → __th_
//
// A word of any other language, Chinese and Japanese today, is keyed by its
// hash (toHashKey): SHA-256
// of the word in lower case (UTF-8), its first four bytes as a big-endian
// number, modulo 26^KEY_LENGTH, written in base 26 with the digits a–z, the
// highest first. Words by first character would make very uneven shards. Lower
// case is taken character by character, because the app has no rule that looks
// at a letter's neighbours (JavaScript's gives a word-final Σ a form of its own).
//
// A shard is named by a key prefix. A word belongs to the shard whose name is
// the longest prefix of its key; the shards of one pack cover every key, so
// there is always one. `_` as a name's last character stands for "end of word
// or not a letter", so `s_` holds `s` itself and `s-curve`.
// =============================================================================

import { createHash } from 'node:crypto';

export const KEY_LENGTH = 5;
export const SPELLING_KEY_ALPHABET = '_abcdefghijklmnopqrstuvwxyz';
export const HASH_KEY_ALPHABET = 'abcdefghijklmnopqrstuvwxyz';

export const toSpellingKey = (word) => {
    const folded = word
        .normalize('NFKD')
        .replace(/\p{M}+/gu, '')
        .toLowerCase();
    let key = '';
    for (const ch of folded) {
        key += ch >= 'a' && ch <= 'z' ? ch : '_';
        if (key.length === KEY_LENGTH) {
            break;
        }
    }
    return key.padEnd(KEY_LENGTH, '_');
};

export const toHashKey = (word) => {
    const lower = [...word].map((ch) => ch.toLowerCase()).join('');
    const base = HASH_KEY_ALPHABET.length;
    let rest = createHash('sha256').update(lower, 'utf8').digest().readUInt32BE(0) % base ** KEY_LENGTH;
    let key = '';
    while (key.length < KEY_LENGTH) {
        key = HASH_KEY_ALPHABET[rest % base] + key;
        rest = Math.floor(rest / base);
    }
    return key;
};

// How the words of a source language get their shard key, and the characters a
// key can start with.
export const findKeyRule = (sourceLang) => (sourceLang === 'en'
    ? { toKey: toSpellingKey, firstCharacters: SPELLING_KEY_ALPHABET }
    : { toKey: toHashKey, firstCharacters: HASH_KEY_ALPHABET });

// The name of the shard `key` belongs to: the longest name that prefixes it.
export const findShard = (key, names) => {
    let best = null;
    for (const name of names) {
        if (key.startsWith(name) && (best === null || name.length > best.length)) {
            best = name;
        }
    }
    if (best === null) {
        throw new Error(`no shard covers the key ${key}`);
    }
    return best;
};

// Cuts items into shards no larger than `budget`, measured by `sizeOf`. Each
// item has a `key`. There is one shard for each of `firstCharacters`, the ones
// a key can start with. A shard that is
// too large hands its largest next-character groups to shards of their own
// (cut the same way) until what is left fits; what is left stays under the
// shorter name, which catches every key no longer name matches (a longer
// name left empty is dropped). A name
// KEY_LENGTH long is never cut, and the caller's size check decides. Returns a
// Map of name → items, sorted by name.
export const planShards = (items, sizeOf, budget, firstCharacters) => {
    const shards = new Map();
    const total = (group) => group.reduce((sum, item) => sum + sizeOf(item), 0);
    const cut = (name, group) => {
        let rest = total(group);
        if (rest <= budget || name.length === KEY_LENGTH) {
            shards.set(name, group);
            return;
        }
        const children = new Map();
        for (const item of group) {
            const childName = item.key.slice(0, name.length + 1);
            const childGroup = children.get(childName) ?? [];
            childGroup.push(item);
            children.set(childName, childGroup);
        }
        const bySize = [...children].map(([childName, childGroup]) => ({ childName, childGroup, size: total(childGroup) }))
            .sort((a, b) => b.size - a.size || a.childName.localeCompare(b.childName));
        const kept = new Set();
        for (const { childName, childGroup, size } of bySize) {
            if (rest <= budget) {
                break;
            }
            cut(childName, childGroup);
            kept.add(childName);
            rest -= size;
        }
        const left = group.filter((item) => !kept.has(item.key.slice(0, name.length + 1)));
        // A first character always keeps its shard, so every key has one; a
        // longer name with nothing left is not needed.
        if (left.length > 0 || name.length === 1) {
            shards.set(name, left);
        }
    };
    const first = new Map([...firstCharacters].map((ch) => [ch, []]));
    for (const item of items) {
        first.get(item.key[0]).push(item);
    }
    for (const [name, group] of first) {
        cut(name, group);
    }
    return new Map([...shards].sort((a, b) => a[0].localeCompare(b[0])));
};
