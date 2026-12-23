# The library build

Builds NovelGlide's own library of public-domain books from
[`library/catalog.json`](../../library/catalog.json): one OPDS 1.2 catalog with
a sub-catalog per language (日本語, 正體中文, 简体中文, English), the EPUBs, a
cover for each book, and a search index per language. The output goes to a
private R2 bucket that only the library Worker ([`worker/library/`](../../worker/library/))
reads.

```sh
cd tool/library
npm ci
npx playwright install chromium   # the covers are drawn in headless Chromium
node build_library.mjs            # all books → dist/
node build_library.mjs --only rashomon --only kokoro
npm run lint && npm test
```

The code follows the shared `@kai-tw/eslint-config` (`configs.api`, pinned by
tag in `package.json`): functions live in classes, each module exports one
shared instance beside its class, and errors are `LibraryBuildError`. The
Worker in `worker/library/` uses the same config.

Chinese books also need `opencc` (`apt-get install opencc` or
`brew install opencc`). Downloads are cached in `.build/library/` at the
repository root.

## Adding a book

Add an entry to `books` in `library/catalog.json`, with its author in
`authors`. The build refuses a book that fails the copyright rule
(`lib/catalog.mjs`), because the files are served worldwide:

1. every author died in 1955 or earlier;
2. the work was published in 1930 or earlier, or it is a Japanese or Chinese
   work whose author died in 1945 or earlier (its home copyright had ended by
   1996, so the URAA did not restore a US copyright);
3. a translation only when every translator passes 1 and 2 too. List their ids
   in `translators`, and let `published` be the year of the translation.

When the author is unknown, use the author `anonymous-zh` (佚名); its `died` is
the year its latest book here was published.

When nobody knows the year a person died, set `died` to `null`. Their work then
passes only if it was published in 1905 or earlier (120 years on, the author is
presumed dead; 17 U.S.C. 302(e)).

| `source.type` | Fields | What the build does |
|---|---|---|
| `aozora` | `files`: the XHTML file URLs from the book's 図書カード | Keeps ruby, emphasis marks and indents; cuts chapters at 大見出し / 中見出し; keeps each file's 底本・入力・校正 record in the colophon. Vertical, right to left. |
| `wikisource` | `pages` ([{ `title`, `revision`?, `section`?, `name`?, `split`?, `cut`?, `cutSections`?, `cutFootnotes`?, `cutSmallNotes`? }]) or `subpagesOf` + `pattern` + `options`? | Removes the site's header and navigation; replaces old printed glyphs; builds a zh-Hant (opencc t2tw) and a zh-Hans (t2s) edition; names every page and revision in the colophon under CC BY-SA 4.0. `split` starts a chapter at each h2 of a page that holds a whole volume. `cut` (exact text), `cutSections` (h2 headings), `cutFootnotes` and `cutSmallNotes` (notes in small type inside the text) take out what later editors added; they need a `revision` and fail the build when they no longer match. `options` gives these fields to single subpages, by subpage name. Pin a `revision` for every page you list, and read the end of each one: anyone can edit them. |
| `standard-ebooks` | `repository`, `commit` (40 hex) | Packages the repository's EPUB source at that commit unchanged, except that large SVG illustrations become JPEGs. |
| `gutenberg` | `ebook` (number) | Only for an English book Standard Ebooks lacks. Removes Gutenberg's header, footer and licence, and fails if the name is still in the text. |

A book with `"starter": true` is listed first and in `opds/<lang>/starter.xml`.
`categories` are OPDS facets; their labels are in `categories`.

## Category photos

The app shows a category's photo behind its name. To add or replace one, save
it as `library/categories/<id>.jpg` (720 × 288, its subject on the right: the
name covers the left) and give the category a `photo` in `library/catalog.json`
with its `author`, its `licence` and the page it came from (`source`). The
build takes only `CC0-1.0`, because the photos are served worldwide without a
credit. A category without a photo shows its plain colour. The feeds give the
address in the facet link's `ng:image` (namespace `urn:novelglide:library`).

## Output

```
dist/opds/index.xml                  navigation: the four languages
dist/opds/<lang>/index.xml           all books, starters first (index-2.xml… by rel="next")
dist/opds/<lang>/starter.xml         the starter books
dist/opds/<lang>/category/<id>.xml   one list per category (facet)
dist/opds/<lang>/author/<id>.xml     one list per author (facet)
dist/books/<lang>/<id>.epub
dist/covers/<lang>/<id>.jpg
dist/categories/<id>.jpg             the categories' photos
dist/search/<lang>.json              what the Worker searches
dist/library.json                    build report (not uploaded)
```

Links in the feeds are written against `{{LIBRARY_BASE}}`, which the Worker
replaces with the origin of each request, so no file names a host.

The Worker answers on its workers.dev address only, with no domain of its
own. The app reads that address from Remote Config (`explore_catalogs`,
`explore_banners`), so this repository never names it. The Cache API does
nothing on workers.dev, so the Worker keeps nothing in Cloudflare's cache and
a publish needs no purge.

## Download counts

The Worker counts each EPUB it serves in a Workers Analytics Engine dataset:
the language and the book id, nothing about the reader. Cloudflare deletes the
points after three months. Once a day (the cron trigger in `wrangler.jsonc`) the
Worker writes each language's last 30 days to `stats/popular-<lang>.json` in the
bucket. No feed uses these counts yet. The sync below leaves `stats/` alone.

To set this up once, with an account login:

1. Turn on Workers Analytics Engine for the account in the Cloudflare
   dashboard, before the first deploy with the dataset binding (it fails
   otherwise).
2. After the deploy, run `wrangler triggers deploy` for the schedule: CI only
   deploys versions, never triggers.

## Publishing

`publish-library.yml` builds (through `library-build.yml`, which also checks
every EPUB with EPUBCheck) and syncs `dist/` to the library bucket on a push
to `main` that changes the catalog or the build. `deploy-library-worker.yml`
deploys the Worker. Both read their secrets from the `cdn-publish`
environment:

| Secret | What it is |
|---|---|
| `LIBRARY_BUCKET` | The library's R2 bucket. Private: no public domain, no `r2.dev` address. |
| `LIBRARY_R2_ACCESS_KEY_ID`, `LIBRARY_R2_SECRET_ACCESS_KEY` | An R2 token with Object Read & Write on that bucket only. |
| `FIREBASE_PROJECT_NUMBER` | The audience App Check tokens are issued for. |
| `LIBRARY_CF_WORKER_TOKEN` | An account-owned Cloudflare API token scoped to the `novelglide-library` Worker only (Specified Workers, Editor). Editor can't create a Worker, so deploy it once by hand (`wrangler deploy` with an account login) before CI can update it. CI only uploads and deploys new versions; turning the workers.dev address on or off also needs a manual `wrangler deploy`. |
| `R2_ACCOUNT_ID` | Shared with the other publish workflows. |
