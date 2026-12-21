#!/usr/bin/env bash
# Writes a fresh GitHub Actions OIDC token, audience https://api.anthropic.com,
# to $ANTHROPIC_IDENTITY_TOKEN_FILE. The Anthropic SDK exchanges it for a
# short-lived access token (Workload Identity Federation), so the job holds no
# API key. A GitHub token expires after about 5 minutes and the SDK rereads the
# file at each refresh, so a long step calls this again in the background.
# The file is replaced in one move, so the SDK never reads half of one.
set -euo pipefail

: "${ACTIONS_ID_TOKEN_REQUEST_URL:?the job needs the id-token: write permission}"
: "${ANTHROPIC_IDENTITY_TOKEN_FILE:?}"

curl -fsS --retry 3 \
  -H "Authorization: Bearer $ACTIONS_ID_TOKEN_REQUEST_TOKEN" \
  "$ACTIONS_ID_TOKEN_REQUEST_URL&audience=https://api.anthropic.com" \
  | jq -r .value > "$ANTHROPIC_IDENTITY_TOKEN_FILE.tmp"
mv "$ANTHROPIC_IDENTITY_TOKEN_FILE.tmp" "$ANTHROPIC_IDENTITY_TOKEN_FILE"
