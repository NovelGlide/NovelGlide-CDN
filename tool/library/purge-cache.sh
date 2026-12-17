#!/usr/bin/env bash
#
# Purge the library Worker's cached responses from Cloudflare's cache.
#
# The Worker keeps each feed, book, cover and search answer in the zone's
# cache (the Cache API, keyed by the public URL), so a file republished to the
# bucket stays hidden until its cached copy expires. This script removes the
# cached copies of the files you name, in every data center.
#
# USAGE
#   tool/library/purge-cache.sh [--dry-run] < keys.txt
#       Purge the bucket keys read from stdin, one per line
#       (opds/ja/index.xml, books/ja/kokoro.epub, search/ja.json, ...).
#   tool/library/purge-cache.sh [--dry-run] --all
#       Purge everything the library host has cached.
#
#   How a key maps to what is purged:
#     opds/**.xml, books/**, covers/**  the URL https://$LIBRARY_HOST/<key>
#     search/<lang>.json                every cached search of that language
#                                       (prefix $LIBRARY_HOST/opds/<lang>/search)
#     anything else                     nothing (the Worker never serves it)
#
# ENV
#   LIBRARY_HOST    the library's host name
#   CF_ZONE_ID      the zone the host is in
#   CF_PURGE_TOKEN  a token that can only purge that zone's cache
#   (the last two are not needed with --dry-run)

set -euo pipefail

# The free plan takes at most 100 URLs per purge request.
readonly URLS_PER_REQUEST=100
readonly PREFIXES_PER_REQUEST=30

dry_run=false
purge_all=false
for arg in "$@"; do
  case "$arg" in
    --dry-run) dry_run=true ;;
    --all) purge_all=true ;;
    *) echo "unknown argument: $arg" >&2; exit 2 ;;
  esac
done

: "${LIBRARY_HOST:?LIBRARY_HOST is not set}"
if ! $dry_run; then
  : "${CF_ZONE_ID:?CF_ZONE_ID is not set}"
  : "${CF_PURGE_TOKEN:?CF_PURGE_TOKEN is not set}"
fi

send_purge() {
  local payload="$1"
  echo "Purge: $payload"
  if $dry_run; then
    return
  fi
  local answer
  answer=$(curl -sS -X POST \
    "https://api.cloudflare.com/client/v4/zones/$CF_ZONE_ID/purge_cache" \
    -H "Authorization: Bearer $CF_PURGE_TOKEN" \
    -H "Content-Type: application/json" \
    --data "$payload")
  if [ "$(jq -r '.success' <<<"$answer")" != "true" ]; then
    echo "purge failed: $(jq -c '.errors' <<<"$answer")" >&2
    exit 1
  fi
}

if $purge_all; then
  send_purge "$(jq -nc --arg host "$LIBRARY_HOST" '{hosts: [$host]}')"
  exit 0
fi

urls=()
prefixes=()
while IFS= read -r key; do
  case "$key" in
    opds/*.xml | books/* | covers/*)
      urls+=("https://$LIBRARY_HOST/$key")
      ;;
    search/*.json)
      language="${key#search/}"
      prefixes+=("$LIBRARY_HOST/opds/${language%.json}/search")
      ;;
  esac
done

echo "${#urls[@]} URLs and ${#prefixes[@]} search prefixes to purge"
if [ "${#urls[@]}" -gt 0 ]; then
  printf '%s\n' "${urls[@]}" \
    | jq -R . | jq -sc "_nwise($URLS_PER_REQUEST) | {files: .}" \
    | while IFS= read -r payload; do send_purge "$payload"; done
fi
if [ "${#prefixes[@]}" -gt 0 ]; then
  printf '%s\n' "${prefixes[@]}" \
    | jq -R . | jq -sc "_nwise($PREFIXES_PER_REQUEST) | {prefixes: .}" \
    | while IFS= read -r payload; do send_purge "$payload"; done
fi
