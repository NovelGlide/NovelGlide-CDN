# NovelGlide-CDN

The publishing pipeline for the static content that NovelGlide serves from its
CDN: legal documents, the source catalog, the signed trust delegation, the brand
fonts and the downloadable dictionary packs. It also builds NovelGlide's own
public-domain library, and the Workers that serve the library, the dictionary
packs and the brand fonts.

## What is here

| Path | What it is |
|---|---|
| `cdn-resources/` | Hand-authored content, uploaded as-is. `cdn-resources/COPYRIGHT.md` states the terms. |
| `lib/core/asset_signing/` | The manifest and delegation verifier the signing tool checks every chain with. |
| `tool/asset_signing/` | The signing CLI, fixtures, the live-CDN preflight and the key-custody guard. |
| `tool/fonts/` | Builds the content-addressed brand fonts and their manifest. `tool/fonts/ui-charset/` holds one committed character list per UI language; the subsets are cut from them. |
| `tool/dictionary/` | Builds the dictionary packs and the reading maps (own `package.json`; run `npm ci` there first). Each reading-map generator takes `--out <dir>`; `build_taiwan_word_readings.mjs` also takes `--data <dir>`, the folder with the consumer's current zhuyin map and context rules, and is run again when either changes. `write_hans_senses.mjs` writes the senses of the Simplified Chinese packs (below), and `write_ja_senses.mjs` those of the Japanese packs (below). `update_hans_glosses.mjs` regenerates `data/zh_wiktionary_hans.tsv`, the 简→简 definitions of the words those senses lack, by hand, and `update_extra_chars.mjs` `data/extra_chars.tsv`, the variant and rare characters (below). `prepare_translation.mjs`, `translate/run_translation.mjs` and `apply_translation.mjs` are the model-written equivalents (below). Its tests: `npm test`. |
| `tool/cdn/` | Removes upload leftovers that no manifest refers to any more. |
| `library/catalog.json` | The books in the self-hosted library: where each comes from, its categories, and the dates the copyright rule is checked against. |
| `library/categories/` | The categories' photos, all CC0; `library/catalog.json` names each one's author and source. |
| `tool/library/` | Builds the library: EPUBs, covers, OPDS feeds and search indexes (own `package.json`; run `npm ci` there first). See [`tool/library/README.md`](tool/library/README.md). |
| `worker/` | The Cloudflare Workers, one npm workspace (run `npm ci` there): `library/` serves the library from a private R2 bucket and answers OPDS searches; `dictionary/` serves the dictionary packs from their own private R2 bucket on its `workers.dev` address; `fonts/` serves the brand fonts from theirs on its `workers.dev` address, logging App Check without refusing; all three check Firebase App Check with the code in `shared/`. |
| `.github/workflows/` | `publish-content.yml`, `publish-fonts.yml`, `publish-dictionary.yml`, `publish-library.yml` (with `library-build.yml`), `deploy-library-worker.yml`, `deploy-dictionary-worker.yml`, `deploy-fonts-worker.yml`, and `translate-english-start.yml` with `translate-english-collect.yml`. |

Publishing the hand-authored content first checks the trust delegation. Everything is uploaded
to Cloudflare R2, and signed chains are checked again against the live CDN after
publishing. Private keys never live in this repository; the signing seeds are
supplied to the workflows as secrets.

The dictionary packs are not signed any more: they are published to a private
bucket that only the dictionary Worker reads, and it serves them only to app
builds that pass App Check. The signed dictionary packs already on the CDN stay
there, unchanged, for the app versions that read them.

Every pack is cut into shards of at most 3 MB, so the app downloads only the
shards a lookup needs. One builder writes every pair
(`tool/dictionary/lib/pack_shards.mjs`); only the key differs: an English word's
shard comes from its first letters, a Chinese or Japanese word's from its hash,
which keeps the shards about the same size. Each shard is one manifest item with
a `shard` field naming its key prefix; the rules are in
`tool/dictionary/lib/shard_key.mjs`, and
`tool/dictionary/data/shard_key_corpus.json` holds the cases the app checks its
own copy of them against.

Every manifest item also carries `sources`: the name, licence and licence
page of each source the pack's text comes from (`tool/dictionary/lib/pack_sources.mjs`),
plus `names` and `licenses`, the same texts in each language of the app, for a
source whose texts differ between languages. Nothing about a source is built
into the app, so a changed name or licence needs no app release.
The app shows them with the dictionary, so a pack's attribution travels with
the pack.

The brand fonts are not signed any more either: they are published to their own
private bucket that only the fonts Worker reads. The fonts are OFL and a missing
font only means the system font, so that Worker logs App Check and serves
everyone. The signed fonts already on the CDN stay there, unchanged, for the app
versions that read them.

The English packs also say how a word relates to the headword it points at: an
inflection (went → go), the same word spelled for another region (colour →
color), or anything else (give is also a spelling of gyve). Wiktionary's tags
decide (`tool/dictionary/lib/english_links.mjs`), except for the commonest words,
whose links were read one by one: `tool/dictionary/data/english_links.tsv` wins
over the tags. Obsolete and archaic senses are kept and marked.

## Model-written equivalents

The English → 日 / 繁 / 简 packs take a sense's equivalents from our own rows in
`tool/dictionary/data/translations/<pair>.tsv`, else from Wiktionary. Where
neither has one, a Claude model writes it, through the Anthropic Message
Batches API, by hand-started workflows. The pairs `zh-Hant-en` and
`zh-Hant-ja` translate each 教育部 sense the same way (equivalents, a
translated definition, and for `zh-Hant-en` the part of speech the source
lacks; `zh-Hant-ja` reuses that part of speech):

1. **Translate dictionary (start)** picks the senses (`prepare_translation.mjs`,
   no secret) and sends the first batch (`translate/run_translation.mjs`, in
   the `translation` environment, which installs only the Anthropic SDK).
   No API key is stored: the job trades its GitHub OIDC token for a
   short-lived Anthropic token (Workload Identity Federation), with the rule
   organization, service account and workspace ids in that environment's
   secrets `ANTHROPIC_FEDERATION_RULE_ID`, `ANTHROPIC_ORGANIZATION_ID`,
   `ANTHROPIC_SERVICE_ACCOUNT_ID` and `ANTHROPIC_WORKSPACE_ID` (secrets, not
   variables, so the public run logs mask them).
2. **Translate dictionary (collect)**, given the start run's id, takes the
   answers and runs the next stages: the automatic checks
   (`lib/english_translation_checks.mjs`), a review by a second request that
   does not see the writer's reasons, one rewrite of what failed either with
   the reasons, and a second review. It pushes the accepted rows, status
   `draft` and source `model:<model id>`, on a branch, and writes the pull
   request body with a sample for a person to review and what was rejected.
   If the batches take longer than the job may run, run it again with its own
   run id.

Mode `blindtest` scores the candidate models on senses whose equivalents
Wiktionary already gives, before a language is written: a model is used for a
language only at 95% correct. A row becomes `reviewed` only after a person
has checked it.

## Signing tool

See [`tool/asset_signing/README.md`](tool/asset_signing/README.md) for the
commands and for how private keys are kept out of the tree.

## Old words and longer words

The 繁 packs also hold 教育部《重編國語辭典修訂本》 (`lib/moe_revised.mjs`), for the
old words and senses 簡編本 leaves out. 繁→繁 has its text as it is. 繁→英 and
繁→日 have a word once all its senses are written, in
`tool/dictionary/data/translations/revised-en.tsv` and `revised-ja.tsv`, in the
format of `zh-Hant-en.tsv`. The senses of 重編本 go into the word's own entry, by
part of speech, and a meaning the other sources word alike is kept once
(`lib/moe_merge.mjs`). 重編本 writes examples and quotations into a definition:
they are taken out and shown as the sense's examples (`lib/moe_examples.mjs`).

A sense no source has is a row of `tool/dictionary/data/own_senses.tsv`, with a
row under the same key in `zh-Hant-en.tsv`, `zh-Hant-ja.tsv` and `zh-Hans.tsv`
(`lib/own_senses.mjs`): 打折 read ㄉㄚˇ ㄕㄜˊ, to break by hitting.

A tap finds the words the reader page splits the text into, which are often
shorter than a headword: 薦 and 頭 for 薦頭, 気, に and なる for 気になる. So the
`phrases` table of the Chinese and Japanese packs lists such a headword under
each of its parts (`lib/joined_phrases.mjs`), as that of the English packs lists
`give up` under `give`. The split must be the page's own. The build therefore
splits by the reading maps it publishes with the packs (below) and by the
kuromoji version the page ships (`package.json`); when that changes there, change
it here and publish again.

## Reading files

The readings the reader page draws over Chinese text (注音, 漢語拼音), and the
words it cuts that text into, are downloaded too, so a correction needs no app
release. `build_packs.mjs` generates the maps from the sources of the packs
(`lib/reading_maps.mjs`), so the page reads a word as the dictionary does, and
writes them as one file per notation with `reading-manifest.json`
(`lib/reading_files.mjs`, which describes the formats and when their number
changes). A third file is the kuromoji dictionary, which the page splits
Japanese text and reads its kanji with, taken as it is from the npm package.
`publish-dictionary.yml` uploads them with the packs. Each row of the manifest
holds the file's name in each language of the app and its sources
(`lib/pack_sources.mjs`). The app's dictionary settings page lists the files and
credits the sources from there, in this order, so neither needs an app release.

Two more files are the word lists a tap on Chinese text is cut into words with,
one for Traditional and one for Simplified (`lib/chinese_word_list.mjs`). Each
holds every headword of the packs and every word of the reading maps of its
script, so a tap finds the words the dictionary has, in the form kuromoji loads:
the page cuts Chinese with the engine it has for Japanese. The engine takes the
cut whose words and parts of speech are the likeliest together, so 今天氣很好 is
今｜天氣 and not 今天｜氣. How likely a word is comes from two committed files,
`tool/dictionary/data/chinese_word_counts.zh-Hant.tsv` and `.zh-Hans.tsv`. A new
headword is in the next word list by itself, as a rare word; after many new ones,
run `build_packs.mjs`, then `update_chinese_word_counts.mjs`, and review the
diff. The readings drawn on the page don't depend on these files.

To fix a reading that depends on the text around the word, add a line to
`tool/dictionary/data/taiwan_context_rules.txt` (注音) or
`tool/dictionary/data/pinyin_context_rules.txt` (漢語拼音); the header of each
explains the columns. A pinyin reading that is wrong whatever the text is fixed in
the lists of `tool/dictionary/reading-map/build_reading_map.mjs`.
The page's code that applies the rules is in NovelGlide-Renderer, whose tests read
a copy of the maps (`test/fixtures/reading_map/`): try the rule there first. A new
release of 教育部's dictionaries can cut a sentence into other words, so a rule may
stop matching; run those tests on the new maps before you publish.

## Variant and rare characters

`tool/dictionary/data/extra_chars.tsv` lists the characters 教育部's reading map and
its variant map lack, about 64,000 of Unicode 15.1: the 注音 and 拼音 of each, and
the standard characters it stands for (着 → 著, 衆 → 眾).
`tool/dictionary/lib/extra_chars.mjs` says where each comes from and in which
order. Two things are built from it:

- the 繁 packs (`lib/extra_char_words.mjs`): a variant is a `forms` row to its
  standard character; a character nothing else explains has an entry with the
  text of 《康熙字典》 (繁→繁) or Unihan's gloss (繁→英);
- three maps for the reader page, each read after the one it adds to, by
  `reading-map/build_extra_maps.mjs --out <dir>`.

It is regenerated by hand with `node tool/dictionary/update_extra_chars.mjs --maps
<dir>` and reviewed as a diff, after 教育部's maps or a source changes.

## Generated files

Build products are not committed: the reading maps, font, dictionary and
library output, and generated Dart files are ignored (see `.gitignore`).

Three generated inputs are committed. One is `tool/dictionary/data/extra_chars.tsv`
(above), one is the pair of `chinese_word_counts` files (Reading files, above).
The last is `tool/dictionary/data/zh_wiktionary_hans.tsv`,
the Simplified Chinese definitions taken from the Chinese Wiktionary. Its
source is replaced every week under the same address, so the build cannot pin
it; the file is regenerated by hand with `tool/dictionary/update_hans_glosses.mjs`
and reviewed as a diff. Its header names the dump it came from.

## Simplified Chinese senses

The 简→简, 简→英 and 简→日 packs are built on our own rows in
`tool/dictionary/data/translations/zh-Hans.tsv`, with idiom origins in
`zh-Hans.allusions.tsv`. Each row answers one sense of the 繁 packs: the word
the mainland uses for it, its reading (CC-CEDICT's when it lists the word), a
definition and an example. A sense only Taiwan uses, or one that repeats another
sense of the same mainland word, has a row marked `dropped`. 简→英 and 简→日 take
the `zh-Hant-en` and `zh-Hant-ja` rows of the same sense. A word we have no row
for comes from CC-CEDICT (简→英) or the Chinese Wiktionary (简→简).

Only facts come from 教育部: which senses a word has, their order, and what an
idiom's origin tells. The writer sees our own English definition, never the
教育部 text, and every definition, example and origin is compared with that text
before it is kept (`lib/hans_checks.mjs`).

`write_hans_senses.mjs` writes the rows that are missing, for example after a
教育部 release adds senses. It calls no API: it saves requests as files, and
Claude Code subagents, or any model that reads files, leave the answers beside
them. Its header lists the steps. The build fails until every sense has a row,
so a pack never ships with gaps.

## Japanese senses

The 日→日, 日→英, 日→繁 and 日→简 packs share one set of words and senses, JMdict's
(`lib/jmdict_senses.mjs`), with the common words first. 日→英 shows JMdict's
glosses. The other three show our own text, one row per sense, in
`tool/dictionary/data/translations/`: `ja.tsv` has a definition and an example
in Japanese (every pack shows the example), and `ja-zh-Hant.tsv` and
`ja-zh-Hans.tsv` have the equivalents and a definition, each written in its own
language and never converted from the other. A sense with no row yet shows
JMdict's English glosses as its definition, so the packs can ship before every
sense is written.

A sense's key is a hash of its JMdict entry number and glosses. JMdict changes
every day and is not pinned: when a sense's glosses are reworded, its row no
longer matches and the sense goes back to the English glosses until it is
written again. The build logs how many senses have a row and how many rows match
no sense.

`write_ja_senses.mjs` writes the missing rows, common words first. It calls no
API: it saves requests as files, in a folder per kind of word (species, names,
abbreviations, terms, other words), and Claude Code subagents, or any model that
can run a command, take one request at a time and submit the answer. A second
agent reviews what the first one wrote, after the automatic checks
(`lib/ja_checks.mjs`), and what fails either is written again with the reason.
Requests and answers are short lines of text, a review names only what it
rejects, and a word whose one meaning another word already has shares that
word's reviewed text and gets an example of its own. Its header lists the steps.

## Licence

The code is licensed under the AGPL-3.0 (see `LICENSE`). The content in
`cdn-resources/` is not: all rights are reserved there (see
`cdn-resources/COPYRIGHT.md`). Our own dictionary text, in
`zh-Han*.tsv` and `ja*.tsv` under `tool/dictionary/data/translations/`, is
licensed CC BY-SA 4.0.
Third-party data the build downloads keeps its own licence (see `NOTICE`).
