#!/usr/bin/env bash
#
# Sign a signed-asset manifest with its delegated key, then prove the full
# anchor -> delegation -> manifest chain verifies BEFORE the manifest is uploaded.
# A misconfigured key never reaches the CDN. Shared by the publish workflows
# that sign a manifest (fonts / dictionary) so signing and chain-verification are
# ONE atomic operation — a new namespace physically cannot sign-but-forget-to-verify.
#
# The signing seed is read from STDIN (never argv / a process listing) and piped
# straight to sign.dart --key-stdin. --anchor-key passes the offline root's
# PUBLIC half explicitly (from the ANCHOR_PUBLIC_KEY env), so this pre-upload
# check stays decoupled from the compiled keyring; the post-publish
# preflight.sh verifies the LIVE chain against the pinned AssetTrustAnchors
# keyring. Signing is a pure local validation, so this is safe to run in a
# publish's dry-run too.
#
# USAGE (seed on stdin):
#   printf %s "$SEED" | tool/asset_signing/sign-and-verify.sh <namespace> <key-id> <manifest.json>
#
# Writes <manifest.json>.sig next to the manifest. Exits non-zero (fail-closed)
# if signing fails or the chain does not verify — which fails the publish step.
#
# Env: ANCHOR_PUBLIC_KEY, ANCHOR_KEY_ID (the pinned offline root, public half).

set -euo pipefail

NAMESPACE="${1:?usage: sign-and-verify.sh <namespace> <key-id> <manifest.json> (seed on stdin)}"
KEY_ID="${2:?missing <key-id>}"
MANIFEST="${3:?missing <manifest.json>}"

: "${ANCHOR_PUBLIC_KEY:?ANCHOR_PUBLIC_KEY not set}"
: "${ANCHOR_KEY_ID:?ANCHOR_KEY_ID not set}"

CLI="tool/asset_signing/sign.dart"
# The single canonical trust delegation (the anchor authorizes each namespace's
# signing keys). All namespaces share it.
DELEGATION="cdn-resources/trust/delegation.json"

# Sign — seed flows from this script's stdin into sign-manifest --key-stdin.
dart run "$CLI" sign-manifest \
  --key-stdin --key-id "$KEY_ID" \
  --in "$MANIFEST" --out "$MANIFEST.sig"

# Prove the whole chain verifies before anything is uploaded.
dart run "$CLI" verify-chain \
  --manifest "$MANIFEST" --manifest-sig "$MANIFEST.sig" \
  --delegation "$DELEGATION" --delegation-sig "$DELEGATION.sig" \
  --namespace "$NAMESPACE" \
  --anchor-key "$ANCHOR_PUBLIC_KEY" --anchor-keyid "$ANCHOR_KEY_ID"
