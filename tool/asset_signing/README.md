# asset_signing — offline signing CLI + key custody

`sign.dart` is the offline CLI for the shared-resource signing framework
(`lib/core/asset_signing/`). It mints keypairs, signs asset manifests +
delegations, and self-verifies a whole anchor → delegation → manifest chain
against the **real client verifier** so a signature a consumer would reject never
leaves the tool. It lives under `tool/` and is never imported by `lib/`.

Commands (run from the repo root):

```bash
dart run tool/asset_signing/sign.dart gen-keypair [--seed <base64>]
dart run tool/asset_signing/sign.dart sign-manifest   (--key <seedB64> | --key-stdin) --key-id <id> --in <file> --out <file>
dart run tool/asset_signing/sign.dart sign-delegation (--key <seedB64> | --key-stdin) --key-id <id> --in <file> --out <file>
dart run tool/asset_signing/sign.dart verify-chain    --manifest <f> --manifest-sig <f> --delegation <f> --delegation-sig <f> [--namespace fonts|tipJar] [--anchor-key <b64> --anchor-keyid <id>]
dart run tool/asset_signing/sign.dart gen-fixtures    [--out-dir tool/asset_signing/fixtures]
```

`sign-delegation` refuses a delegation that names a small-order Ed25519 public
key — the all-zero placeholder is one — and prints `EMIT REJECTED` instead of
writing a signature: anyone can forge signatures under such a key.

## Tests

`test/sign_test.dart` runs every command as a subprocess. A whole-suite run only
scans the repo's own `test/`, so this folder has to be named:

```bash
dart test tool/asset_signing/test/
```

Run it after changing `sign.dart` **or** anything under
`lib/core/asset_signing/`: the tool imports that verifier.

## Private key custody

Private Ed25519 key **seeds** live in `tool/asset_signing/keys/` —
**gitignored and never committed**. Keeping them inside the repo (rather than
an absolute external path) lets the publish tooling reference them by a
repo-relative path with no cross-OS path issues.

| Seed file | Signs |
|-----------|-------|
| `anchor.seed` | `trust/delegation.json` (the anchor — root of trust for every namespace) |
| `tipjar.seed` | `tip-jar/manifest.json` (the tip-jar tier catalog) |
| `fonts.seed`  | the signed font manifest (added by the fonts namespace) |

Each file holds the base64 seed printed by `gen-keypair` (`seed_b64=…`). For
local / offline signing the CLI takes the seed as a `--key <seedB64>` argument;
**in CI, pipe it via `--key-stdin`** (`printf %s "$SEED" | … sign-manifest
--key-stdin …`) so the seed never lands on argv / a process listing. A seed
that is not 32 bytes of base64 exits 64 with a one-line message that quotes no
part of the input.

### Hard guard — keys can never be committed

- `.gitignore` ignores the whole `tool/asset_signing/keys/` directory.
- `check-keys-untracked.sh` **fails the build** if any file under that
  directory is git-tracked — catching even a forced `git add -f` that bypasses
  the ignore. It is usable as a CI step and as a
  pre-commit hook.

### Generating the production anchor

```bash
mkdir -p tool/asset_signing/keys
dart run tool/asset_signing/sign.dart gen-keypair          # → anchor seed + public key
#  • save seed_b64        → tool/asset_signing/keys/anchor.seed
#  • install public_key_b64 → AssetTrustAnchors.keys
```

Once the anchor public key is installed, delete the in-repo seeds and keep a
copy in offline custody.

> The deterministic **test** anchor (seed bytes 0..31, keyId `test-anchor-1`)
> is **never** added to `AssetTrustAnchors.keys`. `gen-fixtures` injects it
> into the verifier explicitly for fixture self-verify; the verifier + its
> tests inject it the same way.
