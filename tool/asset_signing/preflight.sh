#!/usr/bin/env bash
#
# Asset-signing release preflight.
#
# Proves the anchor -> delegation -> manifest chain that is LIVE on the CDN
# verifies against the *pinned* production keyring (AssetTrustAnchors.keys)
# for each signed namespace. Run it:
#   * after publishing signed assets (wired into publish-{content,fonts}.yml), and
#   * before any consumer relies on the chain -- a chain it would reject (key
#     drift, an unpublished / expired delegation, a stripped .sig) must be
#     caught here first.
#
# Unlike the publish workflows' pre-upload verify (committed bytes, explicit
# anchor), this checks the bytes the CDN actually SERVES, against the keyring
# the verifier is compiled with (no --anchor-key -> AssetTrustAnchors.keys).
#
# Usage:  tool/asset_signing/preflight.sh [namespace ...]    # default: fonts tipJar
# Env:    CDN_ROOT  (default https://novelglide-cdn.kai-wu.net)
#
# Exit:   0 = verified
#         1 = CONCLUSIVE failure (chain not trusted) -> block the release
#         2 = INCONCLUSIVE (CDN unreachable from this host, e.g. a Cloudflare
#             bot-fight) -> re-run from a real client; not a trust break.
#
# The 1-vs-2 split mirrors the verifier's own transient-vs-conclusive model:
# only a genuine verification failure is fail-closed; a network block is not.

set -uo pipefail

CDN_ROOT="${CDN_ROOT:-https://novelglide-cdn.kai-wu.net}"
CLI="tool/asset_signing/sign.dart"

NAMESPACES=("$@")
if [ "${#NAMESPACES[@]}" -eq 0 ]; then
  NAMESPACES=(fonts tipJar)
fi

TMP="$(mktemp -d)"
CB="cb=$(date +%s)$RANDOM"
trap 'rm -rf "$TMP"' EXIT

# Map a namespace -> its CDN manifest path (the delegation is shared at
# trust/delegation.json).
manifest_path_for() {
  case "$1" in
    fonts) printf 'fonts/manifest.json' ;;
    tipJar) printf 'tip-jar/manifest.json' ;;
    dictionary) printf 'dictionaries/manifest.json' ;;
    *) return 1 ;;
  esac
}

# Fetch a CDN object (cache-busted) into $TMP under a flattened name. Non-zero
# on a transport failure -> the caller maps that to the INCONCLUSIVE (2) exit.
# IPv4 + a couple of retries mirror the publish workflows' CDN probe.
fetch() {
  local rel="$1"
  curl -fsS -4 --retry 2 --retry-delay 2 --retry-connrefused \
    -o "$TMP/${rel//\//_}" "$CDN_ROOT/$rel?$CB"
}

echo "Preflight -- CDN root: $CDN_ROOT -- namespaces: ${NAMESPACES[*]}"

# Pull the shared delegation once; a fetch failure here is environmental.
if ! fetch trust/delegation.json || ! fetch trust/delegation.json.sig; then
  echo "::warning::INCONCLUSIVE -- cannot reach $CDN_ROOT (Cloudflare bot-fight?); verify from a real client." >&2
  exit 2
fi

for ns in "${NAMESPACES[@]}"; do
  # Resolve namespace -> CDN manifest path. An unknown namespace is an operator
  # error (exit 1), distinct from a transient miss -- and `exit 1` inside the
  # case's command substitution would only kill the subshell, so signal via the
  # function's return code and handle it here.
  if ! rel="$(manifest_path_for "$ns")"; then
    echo "preflight: unknown namespace '$ns'" >&2
    exit 1
  fi

  # Fetch this namespace's live manifest + signature; unreachable -> inconclusive.
  if ! fetch "$rel" || ! fetch "$rel.sig"; then
    echo "::warning::INCONCLUSIVE -- cannot reach $CDN_ROOT/$rel; verify from a real client." >&2
    exit 2
  fi

  # Verify against the pinned keyring (no --anchor-key) -- exactly what the
  # shipping app trusts. A non-trusted verdict (or a delegation inside its
  # validity margin) exits non-zero = CONCLUSIVE failure.
  echo "-- verify-chain: $ns (pinned keyring, live CDN bytes) --"
  if ! dart run "$CLI" verify-chain \
    --manifest "$TMP/${rel//\//_}" \
    --manifest-sig "$TMP/${rel//\//_}.sig" \
    --delegation "$TMP/trust_delegation.json" \
    --delegation-sig "$TMP/trust_delegation.json.sig" \
    --namespace "$ns"; then
    echo "preflight CONCLUSIVE FAILURE: $ns chain does not verify against the pinned keyring." >&2
    exit 1
  fi
done

echo "Preflight PASSED -- live chain trusted by the pinned keyring."
