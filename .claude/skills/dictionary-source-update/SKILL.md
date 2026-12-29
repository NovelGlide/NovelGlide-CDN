---
name: dictionary-source-update
description: Re-pin the Taiwan dictionary sources (簡編本, 成語典, g0v 重編本) when 教育部 releases a new version or a pinned download starts returning 404. Use when asked to "更新字典來源", "教育部出新版", "dictionary source 404", "re-pin dictionary", or when build_packs.mjs / the reading-map generator fails to download or fails its SHA-256 check.
---

# Dictionary source update

## Why this is a manual skill

教育部 has no stable "latest" URL and no API. Every release gets a new dated zip
name (`dict_concised_2014_<yyyymmdd>.zip`) and the previous file returns 404 at
once. The pins in `tool/dictionary/reading-map/build_taiwan_reading_map.mjs`
therefore go stale silently, so the update is a reviewed change a person starts,
never a scheduled job. **Never publish from this skill**: dispatching
`publish-dictionary.yml` happens only after the PR below is reviewed and merged.

## Sources

| Source | Where the current file is found | Pin constants (in `build_taiwan_reading_map.mjs`) |
|---|---|---|
| 簡編本 | `https://language.moe.gov.tw/001/Upload/Files/site_content/M0001/respub/dict_concised_download.html` (the link whose text is 「下載」) | `CSLD_FILE`, `CSLD_ZIP_SHA256` |
| 成語典 | `https://language.moe.gov.tw/001/Upload/Files/site_content/M0001/respub/dict_idiomsdict_download.html` | `IDIOMS_FILE`, `IDIOMS_ZIP_SHA256` |
| 重編本 (g0v) | latest commit on `main` that touches `dict-revised.json.xz` in `g0v/moedict-data`, through the GitHub API | `REVISED_COMMIT`, `REVISED_XZ_SHA256` |

The g0v file is pinned to a **commit**, not to `main`: a branch moves, and the
SHA-256 pin would then fail on a build nobody changed.

`dict_revised_2015_<yyyymmdd>.zip` is also on 教育部's site. It is not used; the
generator reads g0v's xz JSON.

Not pinned (known gap): CC-CEDICT and JMdict have no versioned URLs. They are
fetched live on every `build_packs.mjs` run and are not covered by this skill.

The Chinese Wiktionary dump (kaikki.org) has no versioned URL either. It is not
fetched by the build: `update_hans_glosses.mjs` turns it into the committed
`tool/dictionary/data/zh_wiktionary_hans.tsv`, whose header records the dump's
date and sha256.

## Steps

1. Branch from `origin/main`. Run `npm ci` in `tool/dictionary/` if needed.
2. Check: `node tool/dictionary/reading-map/update_sources.mjs`. It prints the
   pinned and the latest value of each source. It exits non-zero and changes
   nothing when a page is not in the expected format or when zero or several
   candidates match. Then stop and look at the page by hand; never guess the name.
3. Re-pin: `node tool/dictionary/reading-map/update_sources.mjs --write`. It
   downloads each outdated source into memory, checks the archive
   type, computes SHA-256 and rewrites the filename / commit and hash constants.
   Check `git diff`: only those constants and nothing else may change.
   Then regenerate the 简→简 definitions, which are filtered against this MOE
   text: `node tool/dictionary/update_hans_glosses.mjs` (rewrites the committed
   `tool/dictionary/data/zh_wiktionary_hans.tsv`; it reuses the cached
   Wiktionary dump unless given `--refresh`). Commit that file with the pins.
   A release that adds or changes senses also needs rows for them in
   `tool/dictionary/data/translations/zh-Hans.tsv`: write them with
   `node tool/dictionary/write_hans_senses.mjs` (README, "Simplified Chinese
   senses"). `build_packs.mjs` logs how many senses are missing, and fails
   until there are none.
4. Rebuild everything: `node tool/dictionary/build_packs.mjs` (packs in
   `.build/dictionary/dist`), and the reading map with
   `node tool/dictionary/reading-map/build_taiwan_reading_map.mjs --out <dir>`.
   Copy the consumer's `taiwan_context_rules.txt` next to it, then generate the
   word readings from both:
   `node tool/dictionary/reading-map/build_taiwan_word_readings.mjs --data <dir> --out <dir>`.
   All must finish. Run `npm test` in `tool/dictionary/`.
5. Compare readings with what is live. Get the `zh-Hant-zh-Hant` pack the
   live manifest names. The packs are published to the dictionary bucket,
   whose Worker answers only the app (App Check), so read them from the bucket
   itself (`manifest.json` and `zh-Hant-zh-Hant.<sha>.db` at its root, with
   `aws s3 cp` and an R2 token for that bucket). Until the first publish there,
   the live pack is the frozen one on the CDN:
   `https://novelglide-cdn.kai-wu.net/dictionaries/manifest.json` and
   `https://novelglide-cdn.kai-wu.net/dictionaries/zh-Hant-zh-Hant.<sha>.db`. Then:
   `node tool/dictionary/diff_pack_readings.mjs <live.db> .build/dictionary/dist/zh-Hant-zh-Hant.*.db --limit 100000`.
   This is the one pack that covers every reading: `zh-Hant-en` has no 成語典
   surfaces (about 11k fewer), so comparing it would leave the idioms
   unreviewed. The large `--limit` lists every changed surface,
   idioms included. The output lists added, removed and changed surfaces. A person reviews it, in particular
   removed common words, changed readings and any changed idiom.
6. Open a PR holding the new pins and a summary of the step 5 output (counts and
   notable examples). Do not dispatch any publish workflow.
7. Only after the PR is reviewed and merged, dispatch `publish-dictionary.yml`
   (use `dry_run` first).
