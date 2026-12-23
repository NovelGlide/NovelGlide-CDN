// =============================================================================
// tool/dictionary/lib/cjk_shards.mjs
//
// Builds a Chinese or Japanese pack as shards (spec 字典.md 「字典包的分片」).
// A word goes to the shard its hash names (toHashKey), so the shards are about
// the same size whatever characters the words start with. A tap already gives
// the app the longest word, and a Japanese one in its base form, so a lookup
// needs one shard: the one with the word, its readings and its senses.
// =============================================================================
import { PACK_FORMAT } from './pack_schema.mjs';
import { buildShardFiles, MAX_SHARD_BYTES } from './shard_files.mjs';
import { HASH_KEY_ALPHABET, toHashKey } from './shard_key.mjs';

const bytes = (text) => Buffer.byteLength(text ?? '', 'utf8');
const sumBytes = (texts) => (texts ?? []).reduce((sum, text) => sum + bytes(text) + 1, 0);

// Roughly what a word's rows take in the file.
const estimateWordSize = (word) => 24 + bytes(word.headword) * 2
    + word.readings.reduce((sum, r) => sum + 12 + bytes(r.text), 0)
    + word.senses.reduce((sum, s) => sum + 30 + bytes(s.pos) + bytes(s.definition)
        + sumBytes(s.examples) + bytes(s.key) + sumBytes(s.translation), 0);

export const buildCjkShards = ({
    pair, sourceLang, glossLang, words, sources, outDir, packOptions = {}, maxShardBytes = MAX_SHARD_BYTES,
}) => buildShardFiles({
    pair,
    sourceLang,
    glossLang,
    items: words.map((word) => ({ key: toHashKey(word.headword), row: word, size: estimateWordSize(word) })),
    toRows: (items) => ({ words: items.map((item) => item.row) }),
    meta: { format: PACK_FORMAT },
    outDir,
    sources,
    firstCharacters: HASH_KEY_ALPHABET,
    packOptions,
    maxShardBytes,
});
