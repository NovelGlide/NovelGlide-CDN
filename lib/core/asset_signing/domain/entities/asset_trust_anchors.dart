import 'dart:convert';

import 'package:novel_glide/core/asset_signing/domain/entities/asset_anchor_key.dart';

/// The compile-time pinned trust anchors plus the enforcement switch.
///
/// Static-only: the anchor public keys are baked into the consuming binary (no
/// first-contact TOFU window — the root of trust ships with the code), and
/// [signingRequired] is the hard-fail-closed enforcement switch.
abstract final class AssetTrustAnchors {
  /// Whether a conclusive trust failure is *enforced* (hard fail-closed).
  /// When `true`: a conclusive trust failure (bad / absent signature or
  /// delegation, untrusted anchor, expired delegation, stale generation)
  /// hard-fails closed — the asset is refused, never served from a cached
  /// copy. A transient outcome (offline / unreachable / chain transport drop)
  /// still lets a consumer fall back to a locally-stored copy.
  static const bool signingRequired = true;

  /// The pinned production anchor keyring (a list so multiple anchors — an
  /// active key plus a pre-pinned offline standby for emergency rotation —
  /// can coexist without a consumer update).
  ///
  /// Holds the production anchor `anchor-1`. The deterministic test anchor is
  /// **never** listed here — its seed (bytes 0..31) is publicly known, so
  /// pinning it would make any signed asset forgeable. The verifier + the
  /// offline signing CLI inject the test
  /// anchor through their own keyring param instead.
  ///
  /// Each anchor signs the delegation published to the CDN, which in turn
  /// authorises the per-namespace signing keys (`fonts-1`, `tipjar-1`). The
  /// chain can be verified against the *live* CDN copy before an enforcing
  /// build ships.
  static final List<AssetAnchorKey> keys = <AssetAnchorKey>[
    AssetAnchorKey(
      keyId: 'anchor-1',
      publicKey: base64.decode('TBps7Y0K17I8Ioa7uoX6ANrZjkM7EMGzJ+Q9q0s0koM='),
    ),
  ];
}
