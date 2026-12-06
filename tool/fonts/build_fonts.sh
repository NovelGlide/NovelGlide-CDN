#!/usr/bin/env bash
# tool/fonts/build_fonts.sh
# Brand UI-font build for NovelGlide UI typography. NO PYTHON.
#
# Engine: HarfBuzz hb-subset (axis instancing + char subsetting in one pass).
# Deps (macOS or Linux): hb-subset + hb-shape (harfbuzz), curl, iconv, sha256sum or shasum, bc.
# Nothing here installs anything; hb-subset ships with the `harfbuzz` brew formula and the
# `libharfbuzz-bin` apt package.
#
# WHAT IT PRODUCES
#   en                 -> Varela Round       static TTF, w400 (single-weight font; full latin)
#   ja                 -> Zen Maru Gothic    static TTF, w300/400/500/700/900 (every GF static)
#   zh_Hant + zh_Hans  -> Chiron GoRound TC  TrueType VF (wght axis 200..900) instanced to
#                                            static per weight: w200/300/400/500/600/700/800/900
#   We build + host EVERY available weight per font; a consumer downloads only the
#   weights it actually uses. R2 egress is free and files are content-addressed +
#   immutable, so hosting all weights costs nothing and lets a consumer start using
#   another weight later without re-hosting. Varela is single-weight by
#   design; Zen Maru is static-only (no 100/200/600/800); Chiron's axis floor is 200 (no w100).
#
# OUTPUT IS CONTENT-ADDRESSED:  <id>.<sha256>.ttf  +  manifest.json
#   manifest.json = {"version":1,"items":[{"id","sha256"},...]}  (VersionedAssetCatalogDto shape).
#   A consumer fetches manifest.json, then for each id it uses, downloads <id>.<sha>.ttf, verifies
#   the bytes' sha256 == the manifest sha, and stores it content-addressed. A changed subset =>
#   new sha => new filename => a consumer sees a "new version" and re-downloads.
#
# SUBSET (default): per-font char set = a legacy encoding (enumerated via iconv) UNION every
#   character in tool/fonts/ui-charset/*.txt (one committed snapshot per UI language), so all UI
#   strings always render; rarer glyphs fall back to the platform system font.
#     Chiron (zh) = GB2312 ∪ Big5 ∪ all-charset     ja = Shift-JIS ∪ all-charset     en = full latin
#   --full-coverage ships every font's full cmap (no char subsetting).
#
# Build-only. Uploading dist/ (+ manifest.json) to Cloudflare R2 fonts/ — with immutable
#   Cache-Control on the font files and a short TTL on manifest.json — is a separate CI
#   step. Nothing here uploads, commits, or pushes.
#
# USAGE
#   tool/fonts/build_fonts.sh                  # build -> tool/fonts/dist/
#   tool/fonts/build_fonts.sh --full-coverage  # no char subsetting
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SCRATCH="$ROOT/tool/fonts/.scratch"
DIST="$ROOT/tool/fonts/dist"
CHARSET_DIR="$ROOT/tool/fonts/ui-charset"
UA="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"
# Pinned upstream (supply-chain integrity): a specific google/fonts
# commit — NOT the moving `main` ref — so any rebuild pulls byte-identical upstream
# sources. Re-pinning: bump GF_COMMIT, re-run; the dl() check prints `got != pinned`
# for each changed file, then update the matching *_SHA256 below to the new value.
GF_COMMIT="877f8918ee661764418e085766dc0b073260a3ef"
GF="https://raw.githubusercontent.com/google/fonts/$GF_COMMIT/ofl"
# Expected sha256 of each pinned upstream source (captured at GF_COMMIT). dl()
# aborts the build on any mismatch. (Licenses are display-only text → not
# pinned, not checked.)
VARELA_REGULAR_SHA256="e1e47eb66dbc2ddc106661338e712d9176c9e83c669a82fde155324823d03aa2"
ZENMARU_LIGHT_SHA256="c4e6fa10ff517df37cb0c13038fe2813f3c47afe6577fa4a5573200e4508b2c1"
ZENMARU_REGULAR_SHA256="a0c0b53543e0993ae2225e629c833f3d51495ad31720694ff112ce4ce11111ef"
ZENMARU_MEDIUM_SHA256="3cfdb98a13571ede17fcc769f5093a97c38b80a7b9b2ab754a26b4d822092b3b"
ZENMARU_BOLD_SHA256="fe24426b9c8b5523a0146a8235c8674eccf0493af354a53ec895c3596d9eb745"
ZENMARU_BLACK_SHA256="6bd74fe76cd39ee0ec18775c3661d845343fb3f6f8fa09a3076638417baf741f"
CHIRON_VF_SHA256="47cd5ff5153799d4c0d05bcc64da849e13b8eb842e46728a66bf2d52c480231f"

FULL_COVERAGE=0
for a in "$@"; do
  case "$a" in
    --full-coverage) FULL_COVERAGE=1 ;;
    *) echo "unknown arg: $a" >&2; exit 2 ;;
  esac
done

for t in hb-subset hb-shape iconv bc; do
  command -v "$t" >/dev/null || { echo "$t not found"; exit 1; }
done
# sha256sum and shasum -a 256 print the same hex digest.
if command -v sha256sum >/dev/null; then sha256_of() { sha256sum "$1" | awk '{print $1}'; }
elif command -v shasum >/dev/null; then sha256_of() { shasum -a 256 "$1" | awk '{print $1}'; }
else echo "sha256sum or shasum not found"; exit 1; fi
mkdir -p "$SCRATCH" "$DIST" "$SCRATCH/_emit"

dl() { # url dest expected_sha256  -- download (retry + browser UA; GitHub CDN 504s
       # without UA) then verify sha256 against the pinned value
  local url="$1" dest="$2" expected="$3"
  mkdir -p "$(dirname "$dest")"
  # Supply-chain check: (re)fetch unless a cached copy already matches
  # the pinned sha — a stale or tampered cache must not slip past verification.
  if [ ! -s "$dest" ] || [ "$(sha256_of "$dest")" != "$expected" ]; then
    curl -L --globoff --fail --retry 5 --retry-delay 3 --retry-all-errors \
         --connect-timeout 20 --max-time 600 -A "$UA" "$url" -o "$dest"
  fi
  # Verify the bytes against the pinned upstream sha256; abort the build on mismatch.
  local got; got=$(sha256_of "$dest")
  if [ "$got" != "$expected" ]; then
    echo "  !! SUPPLY-CHAIN FAIL ($(basename "$dest")): sha256 $got != pinned $expected" >&2
    exit 1
  fi
}

gen_charset() { # encoding outfile  -- enumerate a legacy encoding's charset
  local enc="$1" out="$2"
  [ -s "$out" ] && return 0
  # Emit every double-byte sequence (0x81..0xFE)(0x40..0xFE) as raw bytes for iconv to
  # keep the valid ones (-c drops the rest). LC_ALL=C so awk %c is a byte. The trailing
  # \n per pair is load-bearing: with no delimiter, when iconv -c drops an invalid pair it
  # advances a single byte and MISALIGNS the whole downstream stream — cascading into ~9000
  # bogus PUA chars while dropping thousands of real ones (國/詞 and most common Big5 hanzi
  # vanished from the subset this way). \n can never be a legacy trail byte, so it forces a
  # resync per pair; tr strips the delimiters back out afterwards.
  LC_ALL=C awk 'BEGIN{for(h=129;h<=254;h++)for(l=64;l<=254;l++)printf"%c%c\n",h,l}' \
    | iconv -f "$enc" -t UTF-8 -c 2>/dev/null | tr -d '\n' > "$out" || true
}

hbs() { # src out mode [extra hb-subset args...]   mode: "*" => full cmap, else a text file
  local src="$1" out="$2" mode="$3"; shift 3
  local sel
  if [ "$mode" = "*" ]; then sel=(--unicodes='*'); else sel=(--text-file="$mode"); fi
  hb-subset "$src" "${sel[@]}" \
    --layout-features='*' --name-IDs='*' --notdef-outline \
    "$@" --output-file="$out"
}

# Unlike the font sources (sha256-checked in dl()), the OFL license files are NOT
# integrity-checked and a fetch failure is non-fatal (warn, no exit). License text
# is display-only, never parsed as code or fed to the font parser, so there is
# no integrity / RCE path; the worst case is an OFL attribution defect.
fetch_license() { # outfile url...
  local out="$1"; shift
  local u
  for u in "$@"; do
    if curl -fsL --retry 2 -A "$UA" "$u" -o "$out" 2>/dev/null && [ -s "$out" ]; then return 0; fi
  done
  echo "  !! license fetch failed: $(basename "$out")" >&2
}

MANIFEST_ITEMS=()
emit() { # id src mode [extra hbs args...]  -- subset, content-address by sha256, record for manifest
  local id="$1" src="$2" mode="$3"; shift 3
  rm -f "$DIST/$id".*.ttf                       # drop this id's prior content-addressed output (re-run safety)
  local tmp="$SCRATCH/_emit/$id.ttf"
  hbs "$src" "$tmp" "$mode" "$@"
  local sha; sha=$(sha256_of "$tmp")
  mv -f "$tmp" "$DIST/$id.$sha.ttf"
  MANIFEST_ITEMS+=("{\"id\":\"$id\",\"sha256\":\"$sha\"}")
  local b; b=$(wc -c < "$DIST/$id.$sha.ttf" | tr -d ' ')
  printf "  %-18s %6.2f MB  sha %s…\n" "$id" "$(echo "scale=2;$b/1048576"|bc)" "${sha:0:12}"
}

assert_covers() { # fontfile charsetfile label  -- every (non-whitespace) charset char must have a real glyph
  local font="$1" charset="$2" label="$3"
  local clean="$SCRATCH/_assert-$label.txt"
  LC_ALL=C tr -d '[:space:]' < "$charset" > "$clean"      # strip control/whitespace (no glyph => false .notdef)
  local n0
  n0=$(hb-shape "$font" --text-file="$clean" --no-glyph-names --no-positions --no-advances --no-clusters 2>/dev/null \
        | tr '|,' '\n' | tr -d '[] ' | grep -cx 0 || true)
  if [ "${n0:-0}" -ne 0 ]; then
    echo "  !! COVERAGE FAIL ($label): $n0 char(s) -> .notdef" >&2
    exit 1
  fi
  echo "  coverage OK ($label)"
}

# --- subset modes -----------------------------------------------------------
if [ "$FULL_COVERAGE" -eq 1 ]; then
  M_JA="*"; M_ZH="*"
else
  # ja = Shift-JIS ∪ all charset files
  cat "$CHARSET_DIR"/*.txt > "$SCRATCH/text-ja.txt"
  gen_charset SHIFT-JIS "$SCRATCH/charset-SHIFT-JIS.txt"; cat "$SCRATCH/charset-SHIFT-JIS.txt" >> "$SCRATCH/text-ja.txt"
  M_JA="$SCRATCH/text-ja.txt"
  # zh (Chiron serves both simp + trad) = GB2312 ∪ Big5 ∪ all charset files
  cat "$CHARSET_DIR"/*.txt > "$SCRATCH/text-zh.txt"
  gen_charset GB2312 "$SCRATCH/charset-GB2312.txt"; cat "$SCRATCH/charset-GB2312.txt" >> "$SCRATCH/text-zh.txt"
  gen_charset BIG5   "$SCRATCH/charset-BIG5.txt";   cat "$SCRATCH/charset-BIG5.txt"   >> "$SCRATCH/text-zh.txt"
  M_ZH="$SCRATCH/text-zh.txt"
fi

# --- en: Varela Round (single static, full latin) ---------------------------
echo "== build: Varela Round (en) — w400 =="
dl "$GF/varelaround/VarelaRound-Regular.ttf" "$SCRATCH/varela-round/VarelaRound-Regular.ttf" "$VARELA_REGULAR_SHA256"
emit "varela-round-400" "$SCRATCH/varela-round/VarelaRound-Regular.ttf" "*"

# --- ja: Zen Maru Gothic (every GF static weight) ---------------------------
echo "== build: Zen Maru Gothic (ja) — w300/400/500/700/900 =="
for wf in \
  "300:Light:$ZENMARU_LIGHT_SHA256" \
  "400:Regular:$ZENMARU_REGULAR_SHA256" \
  "500:Medium:$ZENMARU_MEDIUM_SHA256" \
  "700:Bold:$ZENMARU_BOLD_SHA256" \
  "900:Black:$ZENMARU_BLACK_SHA256"; do
  w="${wf%%:*}"; rest="${wf#*:}"; nm="${rest%%:*}"; sha="${rest##*:}"
  dl "$GF/zenmarugothic/ZenMaruGothic-$nm.ttf" "$SCRATCH/zen-maru/ZenMaruGothic-$nm.ttf" "$sha"
  emit "zen-maru-$w" "$SCRATCH/zen-maru/ZenMaruGothic-$nm.ttf" "$M_JA"
done

# --- zh_Hant + zh_Hans: Chiron GoRound TC VF -> static per weight (axis 200..900) ---
echo "== build: Chiron GoRound TC (zh_Hant + zh_Hans) — VF instance w200..900 =="
CHIRON="$SCRATCH/chiron-goround/ChironGoRoundTC-VF.ttf"
dl "$GF/chirongoroundtc/ChironGoRoundTC%5Bwght%5D.ttf" "$CHIRON" "$CHIRON_VF_SHA256"
for w in 200 300 400 500 600 700 800 900; do
  emit "chiron-$w" "$CHIRON" "$M_ZH" --variations="wght=$w"
done

# --- coverage asserts (one weight per family; cmap identical across weights) -
if [ "$FULL_COVERAGE" -eq 0 ]; then
  echo "== coverage asserts (each CJK brand font must cover its locale's charset file + a common-char canary; 0-missing) =="
  cat "$CHARSET_DIR/zh_Hans.txt" "$CHARSET_DIR/zh_Hant.txt" "$CHARSET_DIR/zh.txt" > "$SCRATCH/_charset-zh.txt"
  assert_covers "$(ls "$DIST"/chiron-400.*.ttf)"   "$SCRATCH/_charset-zh.txt" "chiron-zh-charset"
  assert_covers "$(ls "$DIST"/zen-maru-400.*.ttf)" "$CHARSET_DIR/ja.txt"       "zen-maru-ja-charset"
  # Common-char canary — the regression guard for gen_charset. The charset assert only covers
  # characters that happen to appear in a current UI string, so a silent charset-enumeration
  # corruption that drops common hanzi OUTSIDE the charset files (exactly how 國/詞 vanished — they
  # are common but in no UI string) sails through the charset check and only surfaces as
  # system-font fallback on-device, invisibly. These canaries pin a few hundred of the most
  # common zh / ja characters the subset MUST contain; a bulk enumeration drop trips them and
  # aborts the build instead of shipping. (A PUA-count check is NOT a valid substitute — a
  # correct macOS Big5 round-trip legitimately emits ~5.8k PUA chars; presence-of-common-chars
  # is the reliable discriminator, not absence-of-PUA.)
  assert_covers "$(ls "$DIST"/chiron-400.*.ttf)"   "$ROOT/tool/fonts/canary-zh.txt" "chiron-zh-canary"
  assert_covers "$(ls "$DIST"/zen-maru-400.*.ttf)" "$ROOT/tool/fonts/canary-ja.txt" "zen-maru-ja-canary"
  # Varela (en) is a Latin font and is deliberately NOT checked: any non-Latin in a UI string
  # (e.g. the '→' in the Translation-pack explainer) or CJK in dev @metadata renders via the
  # CJK/system-font fallback by design (rare glyphs fall back to the system font).
fi

# --- licenses (OFL; stable-named, alongside, NOT in the manifest) -----------
echo "== licenses (OFL) =="
fetch_license "$DIST/varela-round-OFL.txt" "$GF/varelaround/OFL.txt"
fetch_license "$DIST/zen-maru-OFL.txt"     "$GF/zenmarugothic/OFL.txt"
fetch_license "$DIST/chiron-OFL.txt"       "$GF/chirongoroundtc/OFL.txt"

# --- manifest.json (VersionedAssetCatalogDto shape) -------------------------
{
  printf '{"version":1,"items":['
  first=1
  for it in "${MANIFEST_ITEMS[@]}"; do
    [ "$first" -eq 1 ] && first=0 || printf ','
    printf '%s' "$it"
  done
  printf ']}\n'
} > "$DIST/manifest.json"

echo
echo "== manifest.json =="
cat "$DIST/manifest.json"
echo
echo "== dist totals =="
total=0
for f in "$DIST"/*.ttf; do [ -e "$f" ] || continue; total=$((total + $(wc -c < "$f" | tr -d ' '))); done
printf "  %d font files, %.2f MB hosted total\n" "${#MANIFEST_ITEMS[@]}" "$(echo "scale=2;$total/1048576"|bc)"
echo "  mode: $([ "$FULL_COVERAGE" -eq 1 ] && echo FULL-COVERAGE || echo common-char-subset)"
echo "  (build-only — upload dist/ + manifest.json to R2 fonts/ is a separate CI step)"
