#!/usr/bin/env bash
#
# Prune orphaned content-addressed blobs from an R2 asset folder.
#
# The asset folders (the fonts and dictionary buckets' roots) are ADD-ONLY: a rebuilt asset
# gets a new sha => a new filename, and the publish workflows never overwrite or
# delete a blob (only the fixed-key manifest.json, and fonts' .sig, are overwritten). That
# invariant keeps hot-update safe, but it also means every republish leaves the
# previous generation's blobs behind as dead weight — unbounded R2 growth. This
# script removes those ORPHANS: content-addressed blobs no longer referenced by
# the manifest(s) we are told to keep.
#
# SAFETY MODEL
#   * Only content-addressed blobs are ever candidates — the per-namespace BLOBS
#     (.ttf / .db / .gz, .tar) filters the list, so manifest.json, manifest.json.sig, and the
#     *-OFL.txt license files are structurally excluded (never deleted).
#   * A blob is kept iff its basename is referenced by ANY --keep manifest. Pass
#     the NEW (about-to-be-live) manifest AND the previous one to retain one
#     generation of grace, so a client still holding the previous manifest (its
#     TTL is short, but it may sit in memory across a session) never 404s
#     mid-download. Older generations — at least one full manual publish-cycle
#     stale, far beyond any manifest TTL — are pruned.
#   * FAIL-SAFE: if the keep set comes out EMPTY (e.g. a manifest failed to
#     parse), the script ABORTS without deleting anything. A parse bug must never
#     wipe the folder.
#   * DRY-RUN by default: it only prints what it WOULD delete. Pass --commit to
#     actually delete. Run it dry first against the real bucket and eyeball the
#     list before ever committing.
#
# USAGE
#   tool/cdn/prune-orphans.sh <fonts|dictionary|reading> [--keep <manifest.json>]... [--commit]
#
#   Standalone cleanup (dry-run, keep = whatever is live on the CDN now):
#       tool/cdn/prune-orphans.sh fonts
#   In a publish workflow (keep new + previous generation, actually delete):
#       tool/cdn/prune-orphans.sh fonts --keep "$DIST/manifest.json" \
#         --keep fonts-old-manifest.json --commit
#
# ENV (same as the publish workflows): R2_BUCKET, R2_ENDPOINT, AWS_* creds.

set -uo pipefail

die() { echo "prune: $*" >&2; exit 1; }

NAMESPACE="${1:-}"; shift || true
[ -n "$NAMESPACE" ] || die "usage: prune-orphans.sh <fonts|dictionary|reading> [--keep <manifest>]... [--commit]"

# Per-namespace: the R2 prefix, a pattern of the content-addressed blobs' suffixes
# (the prune filter), and a jq expression turning a manifest into its referenced basenames.
MANIFEST="manifest.json"
case "$NAMESPACE" in
  fonts)
    # The fonts bucket (FONTS_BUCKET, publish-fonts.yml) holds the fonts at
    # its root. The frozen fonts under fonts/ on the CDN bucket are never
    # pruned.
    PREFIX=""; BLOBS='\.ttf$'
    KEYEXPR='.items[] | "\(.id).\(.sha256).ttf"' ;;      # file = <id>.<sha>.ttf
  dictionary)
    # The dictionary bucket (DICTIONARY_BUCKET, publish-dictionary.yml) holds
    # the packs at its root. The frozen packs under dictionaries/ on the CDN
    # bucket are never pruned.
    PREFIX=""; BLOBS='\.db$'
    KEYEXPR='.items[] | (.id | sub("^dictionary/"; ""))' ;;  # id = dictionary/<pair>.<sha>.db -> basename
  reading)
    # The reading files, in the dictionary bucket too: the packs end in .db, so
    # neither namespace ever lists the other's files.
    PREFIX=""; BLOBS='\.(gz|tar)$'; MANIFEST="reading-manifest.json"
    KEYEXPR='.items[] | (.id | sub("^reading/"; ""))' ;;  # id = reading/<notation>.<sha>.<gz|tar> -> basename
  *)
    die "unknown namespace '$NAMESPACE' (expected: fonts | dictionary | reading)" ;;
esac

KEEP_MANIFESTS=()
COMMIT=0
while [ $# -gt 0 ]; do
  case "$1" in
    --keep)   shift; [ $# -gt 0 ] || die "--keep needs a manifest path"; KEEP_MANIFESTS+=("$1") ;;
    --commit) COMMIT=1 ;;
    *)        die "unknown argument '$1'" ;;
  esac
  shift
done

command -v jq  >/dev/null 2>&1 || die "jq not found"
command -v aws >/dev/null 2>&1 || die "aws not found"
# The folder's key prefix: "" for a bucket's root.
FOLDER="${PREFIX:+$PREFIX/}"
: "${R2_BUCKET:?R2_BUCKET not set}"
: "${R2_ENDPOINT:?R2_ENDPOINT not set}"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# No --keep given -> keep whatever is live on the CDN now (standalone cleanup).
if [ "${#KEEP_MANIFESTS[@]}" -eq 0 ]; then
  echo "prune: no --keep given; keeping the currently-published ${FOLDER}${MANIFEST}"
  if aws s3 cp "s3://$R2_BUCKET/${FOLDER}${MANIFEST}" "$TMP/live.json" \
       --endpoint-url "$R2_ENDPOINT" --no-progress 2>/dev/null; then
    KEEP_MANIFESTS+=("$TMP/live.json")
  else
    die "no live manifest at s3://$R2_BUCKET/${FOLDER}${MANIFEST} — not pruning (empty keep set)"
  fi
fi

# Union the referenced basenames across every keep manifest. A missing/empty
# keep file (e.g. the previous manifest on a first publish) contributes nothing.
KEEP_LIST="$TMP/keep.txt"; : > "$KEEP_LIST"
for m in "${KEEP_MANIFESTS[@]}"; do
  if [ ! -s "$m" ]; then
    echo "prune: keep manifest '$m' missing/empty — skipped (contributes no keeps)"
    continue
  fi
  jq -r "$KEYEXPR" "$m" >> "$KEEP_LIST" || die "failed to parse keep manifest '$m'"
done
sort -u "$KEEP_LIST" -o "$KEEP_LIST"

KEEP_COUNT="$(grep -c . "$KEEP_LIST" || true)"
# FAIL-SAFE: an empty keep set would delete the entire folder. Abort instead.
[ "$KEEP_COUNT" -gt 0 ] || die "keep set is EMPTY — not pruning (would delete everything)"
echo "prune: $KEEP_COUNT blob(s) referenced across ${#KEEP_MANIFESTS[@]} keep manifest(s)"

# List the content-addressed blobs currently in the folder (limited by suffix, so the
# manifest / .sig / licenses are never candidates).
KEYS="$(aws s3api list-objects-v2 --bucket "$R2_BUCKET" --prefix "$FOLDER" \
          --endpoint-url "$R2_ENDPOINT" --query 'Contents[].Key' --output text 2>/dev/null)"
[ "$KEYS" != "None" ] || KEYS=""

orphans=0; kept=0; failed=0
for key in $KEYS; do
  [[ "$key" =~ $BLOBS ]] || continue   # only content-addressed blobs
  # At a bucket's root, only the root is the folder: never a key in a subfolder.
  if [ -z "$FOLDER" ]; then case "$key" in */*) continue ;; esac; fi
  base="${key##*/}"
  if grep -Fxq "$base" "$KEEP_LIST"; then
    kept=$((kept + 1)); continue
  fi
  orphans=$((orphans + 1))
  if [ "$COMMIT" -eq 1 ]; then
    if aws s3 rm "s3://$R2_BUCKET/$key" --endpoint-url "$R2_ENDPOINT" --only-show-errors; then
      echo "  deleted: $key"
    else
      failed=$((failed + 1))
      echo "::warning::failed to delete $key"
    fi
  else
    echo "  [dry-run] would delete: $key"
  fi
done

if [ "$COMMIT" -eq 0 ]; then
  echo "prune: $NAMESPACE — kept $kept, would prune $orphans orphan(s) (dry-run; pass --commit to delete)"
  exit 0
fi
echo "prune: $NAMESPACE — kept $kept, pruned $((orphans - failed)) of $orphans orphan(s)"
[ "$failed" -eq 0 ] || die "$failed orphan(s) could not be deleted"
