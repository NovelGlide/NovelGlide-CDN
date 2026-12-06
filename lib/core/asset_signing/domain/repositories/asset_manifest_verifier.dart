import 'dart:typed_data';

import 'package:novel_glide/core/asset_signing/domain/entities/asset_namespace.dart';
import 'package:novel_glide/core/asset_signing/domain/entities/asset_trust_verdict.dart';

/// Verifies the anchor → delegation → manifest Ed25519 signature chain for
/// a signed asset, over raw bytes.
///
/// A **pure query**: it never throws on hostile input — every failure mode
/// (bad signature, untrusted anchor, expired/malformed delegation,
/// malformed envelope, wrong-length bytes) resolves to an
/// [AssetTrustVerdict], so the caller can map a conclusive failure to its
/// fail-closed policy without a crash path. It does NOT check the manifest
/// `generation` (a consumer owns that, after the chain is trusted).
abstract class AssetManifestVerifier {
  /// Returns the trust verdict for [namespace] given the four raw byte
  /// blobs: the manifest body and its `.sig` envelope, and the delegation
  /// body and its `.sig` envelope. Verification runs over the original
  /// bytes (never a re-encoded form) to avoid byte-drift false failures.
  Future<AssetTrustVerdict> verify({
    required AssetNamespace namespace,
    required Uint8List manifestBytes,
    required Uint8List manifestSignature,
    required Uint8List delegationBytes,
    required Uint8List delegationSignature,
  });
}
