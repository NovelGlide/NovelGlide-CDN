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
| `tool/dictionary/` | Builds the dictionary packs and the reading maps (own `package.json`; run `npm ci` there first). Each reading-map generator takes `--out <dir>`. Its tests: `npm test`. |
| `tool/cdn/` | Removes upload leftovers that no manifest refers to any more. |
| `library/catalog.json` | The books in the self-hosted library: where each comes from, its categories, and the dates the copyright rule is checked against. |
| `tool/library/` | Builds the library: EPUBs, covers, OPDS feeds and search indexes (own `package.json`; run `npm ci` there first). See [`tool/library/README.md`](tool/library/README.md). |
| `worker/` | The Cloudflare Workers, one npm workspace (run `npm ci` there): `library/` serves the library from a private R2 bucket and answers OPDS searches; `dictionary/` serves the dictionary packs from their own private R2 bucket on the `/dictionaries/*` route of an existing host; `fonts/` serves the brand fonts from theirs on the `/fonts/*` route, logging App Check without refusing; all three check Firebase App Check with the code in `shared/`. |
| `.github/workflows/` | `publish-content.yml`, `publish-fonts.yml`, `publish-dictionary.yml`, `publish-library.yml` (with `library-build.yml`), `deploy-library-worker.yml`, `deploy-dictionary-worker.yml` and `deploy-fonts-worker.yml`. |

Publishing the hand-authored content first checks the trust delegation. Everything is uploaded
to Cloudflare R2, and signed chains are checked again against the live CDN after
publishing. Private keys never live in this repository; the signing seeds are
supplied to the workflows as secrets.

The dictionary packs are not signed any more: they are published to a private
bucket that only the dictionary Worker reads, and it serves them only to app
builds that pass App Check. The signed dictionary packs already on the CDN stay
there, unchanged, for the app versions that read them.

The brand fonts are not signed any more either: they are published to their own
private bucket that only the fonts Worker reads. The fonts are OFL and a missing
font only means the system font, so that Worker logs App Check and serves
everyone. The signed fonts already on the CDN stay there, unchanged, for the app
versions that read them.

## Signing tool

See [`tool/asset_signing/README.md`](tool/asset_signing/README.md) for the
commands and for how private keys are kept out of the tree.

## Generated files

Build products are not committed: the reading maps, font, dictionary and
library output, and generated Dart files are ignored (see `.gitignore`).

## Licence

The code is licensed under the AGPL-3.0 (see `LICENSE`). The content in
`cdn-resources/` is not: all rights are reserved there (see
`cdn-resources/COPYRIGHT.md`). Third-party data the build downloads keeps its
own licence (see `NOTICE`).
