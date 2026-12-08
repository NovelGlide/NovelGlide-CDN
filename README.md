# NovelGlide-CDN

The publishing pipeline for the static content that NovelGlide serves from its
CDN: legal documents, the source catalog, the signed trust delegation, the brand
fonts and the downloadable dictionary packs.

## What is here

| Path | What it is |
|---|---|
| `cdn-resources/` | Hand-authored content, uploaded as-is. `cdn-resources/COPYRIGHT.md` states the terms. |
| `lib/core/asset_signing/` | The manifest and delegation verifier the signing tool checks every chain with. |
| `tool/asset_signing/` | The signing CLI, fixtures, the live-CDN preflight and the key-custody guard. |
| `tool/fonts/` | Builds the content-addressed brand fonts and their manifest. `tool/fonts/ui-charset/` holds one committed character list per UI language; the subsets are cut from them. |
| `tool/dictionary/` | Builds the dictionary packs and the reading maps (own `package.json`; run `npm ci` there first). Each reading-map generator takes `--out <dir>`. Its tests: `npm test`. |
| `tool/cdn/` | Removes upload leftovers that no manifest refers to any more. |
| `.github/workflows/` | `publish-content.yml`, `publish-fonts.yml` and `publish-dictionary.yml`. |

The font and dictionary manifests are signed with keys delegated by an offline
root and verified locally before anything is uploaded; publishing the
hand-authored content first checks the trust delegation. Everything is uploaded
to Cloudflare R2, and signed chains are checked again against the live CDN after
publishing. Private keys never live in this repository; the signing seeds are
supplied to the workflows as secrets.

## Signing tool

See [`tool/asset_signing/README.md`](tool/asset_signing/README.md) for the
commands and for how private keys are kept out of the tree.

## Generated files

Build products are not committed: the reading maps, font and dictionary
output, and generated Dart files are ignored (see `.gitignore`).

## Licence

The code is licensed under the AGPL-3.0 (see `LICENSE`). The content in
`cdn-resources/` is not: all rights are reserved there (see
`cdn-resources/COPYRIGHT.md`). Third-party data the build downloads keeps its
own licence (see `NOTICE`).
