#!/usr/bin/env bash
# Fail-closed guard for the signing private keys.
#
# The anchor / tipjar / fonts private-key seeds live untracked + gitignored
# under tool/asset_signing/keys/. They sign the real CDN manifests at release
# and a leak defeats the whole signed-asset trust root until rotation. This
# check fails the build if ANY file under that directory has become
# git-tracked — catching even a forced add (`git add -f`) that bypasses the
# .gitignore. Usable as a CI step and as a
# pre-commit hook.
set -euo pipefail

keys_dir="tool/asset_signing/keys"
tracked="$(git ls-files -- "$keys_dir")"

if [ -n "$tracked" ]; then
  echo "ERROR: private signing key file(s) are git-tracked under $keys_dir/ —" >&2
  echo "these are private seeds and must never be committed:" >&2
  echo "$tracked" >&2
  echo "Untrack them (the file stays on disk): git rm --cached <file>" >&2
  exit 1
fi

echo "OK: no tracked files under $keys_dir/"
