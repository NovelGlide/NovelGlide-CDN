import 'dart:convert';
import 'dart:typed_data';

import 'package:clock/clock.dart';
import 'package:collection/collection.dart';
import 'package:json_annotation/json_annotation.dart';
import 'package:novel_glide/core/asset_signing/data/data_sources/asset_crypto_data_source.dart';
import 'package:novel_glide/core/asset_signing/data/data_transfer_objects/asset_delegation_dto.dart';
import 'package:novel_glide/core/asset_signing/data/data_transfer_objects/asset_signature_entry_dto.dart';
import 'package:novel_glide/core/asset_signing/data/data_transfer_objects/asset_signature_envelope_dto.dart';
import 'package:novel_glide/core/asset_signing/domain/entities/asset_anchor_key.dart';
import 'package:novel_glide/core/asset_signing/domain/entities/asset_delegation.dart';
import 'package:novel_glide/core/asset_signing/domain/entities/asset_namespace.dart';
import 'package:novel_glide/core/asset_signing/domain/entities/asset_signing_key.dart';
import 'package:novel_glide/core/asset_signing/domain/entities/asset_trust_anchors.dart';
import 'package:novel_glide/core/asset_signing/domain/entities/asset_trust_verdict.dart';
import 'package:novel_glide/core/asset_signing/domain/repositories/asset_manifest_verifier.dart';

class AssetManifestVerifierImpl implements AssetManifestVerifier {
  AssetManifestVerifierImpl(this._crypto, {List<AssetAnchorKey>? anchors})
    : _anchors = anchors ?? AssetTrustAnchors.keys;

  /// Grace window for delegation `notAfter` so a small client/server clock
  /// drift does not falsely reject a fresh delegation.
  static const Duration _clockSkewBudget = Duration(minutes: 5);

  /// Highest delegation schema version this build understands. A delegation
  /// at a newer version is rejected (fail-closed) rather than trusted with
  /// the fields / constraints this build can't see silently dropped.
  static const int _maxDelegationVersion = 1;

  final AssetCryptoDataSource _crypto;

  /// The pinned anchor keyring this verifier trusts. Defaults to the
  /// production [AssetTrustAnchors.keys]; tests and the offline signing CLI
  /// inject a keyring carrying the deterministic test anchor (which is never
  /// in the production list — a public test key must not authorize a
  /// production asset).
  final List<AssetAnchorKey> _anchors;

  @override
  Future<AssetTrustVerdict> verify({
    required AssetNamespace namespace,
    required Uint8List manifestBytes,
    required Uint8List manifestSignature,
    required Uint8List delegationBytes,
    required Uint8List delegationSignature,
  }) async {
    // Parse the delegation's `.sig` envelope (JSON + base64 → bytes). A
    // malformed envelope is a conclusive, non-recoverable failure.
    final List<_DecodedSignature>? delegationSigs = _parseEnvelope(
      delegationSignature,
    );
    if (delegationSigs == null) {
      return AssetTrustVerdict.envelopeMalformed;
    }

    // Anchor the chain: the delegation bytes must carry a signature from a
    // pinned anchor. Any non-`trusted` verdict here is terminal.
    final AssetTrustVerdict anchorVerdict = await _verifyAgainstAnchors(
      delegationBytes,
      delegationSigs,
    );
    if (anchorVerdict != AssetTrustVerdict.trusted) {
      return anchorVerdict;
    }

    // Parse the (now anchor-trusted) delegation payload. A malformed
    // payload behind a valid anchor signature is a producer error, mapped
    // to a conclusive verdict rather than a crash.
    final AssetDelegation? delegation = _parseDelegation(delegationBytes);
    if (delegation == null) {
      return AssetTrustVerdict.delegationInvalid;
    }

    // Forward-compat check: a delegation whose schema version exceeds what
    // this build understands is rejected — never trusted with unseen
    // fields / constraints silently stripped (a signed document can't be
    // migrated, so reject-the-unknown is the only safe handling).
    if (delegation.version > _maxDelegationVersion) {
      return AssetTrustVerdict.delegationInvalid;
    }

    // Freshness check: reject an expired delegation (clock-skew-adjusted).
    if (delegation.isExpiredAt(clock.now().subtract(_clockSkewBudget))) {
      return AssetTrustVerdict.delegationExpired;
    }

    // Parse the manifest's `.sig` envelope.
    final List<_DecodedSignature>? manifestSigs = _parseEnvelope(
      manifestSignature,
    );
    if (manifestSigs == null) {
      return AssetTrustVerdict.envelopeMalformed;
    }

    // Verify the manifest bytes against only the keys delegated for this
    // namespace (namespace isolation) — any one validating signature is
    // enough (dual-sign rotation overlap).
    final List<AssetSigningKey> namespaceKeys = delegation.keysFor(namespace);
    final bool manifestTrusted = await _verifyManifest(
      manifestBytes,
      manifestSigs,
      namespaceKeys,
    );
    return manifestTrusted
        ? AssetTrustVerdict.trusted
        : AssetTrustVerdict.signatureInvalid;
  }

  /// Verifies [bytes] against the pinned anchors using [signatures].
  /// Distinguishes "signed by a key we don't pin at all"
  /// ([AssetTrustVerdict.anchorUntrusted]) from "signed by a pinned anchor
  /// but the signature didn't validate" ([AssetTrustVerdict.delegationInvalid]).
  Future<AssetTrustVerdict> _verifyAgainstAnchors(
    Uint8List bytes,
    List<_DecodedSignature> signatures,
  ) async {
    bool anyAnchorMatched = false;
    for (final _DecodedSignature signature in signatures) {
      final AssetAnchorKey? anchor = _anchors.firstWhereOrNull(
        (AssetAnchorKey key) => key.keyId == signature.keyId,
      );
      if (anchor == null) {
        // Unknown key id — not one of our pinned anchors; try the next.
        continue;
      }
      anyAnchorMatched = true;
      if (await _crypto.verifyEd25519(
        bytes,
        signature.bytes,
        anchor.publicKey,
      )) {
        return AssetTrustVerdict.trusted;
      }
    }

    return anyAnchorMatched
        ? AssetTrustVerdict.delegationInvalid
        : AssetTrustVerdict.anchorUntrusted;
  }

  /// Verifies [bytes] against [keys] (already scoped to the namespace).
  /// Returns true on the first envelope signature whose key id matches a
  /// delegated key and whose signature validates.
  Future<bool> _verifyManifest(
    Uint8List bytes,
    List<_DecodedSignature> signatures,
    List<AssetSigningKey> keys,
  ) async {
    // Index the delegated keys by key id (ids are unique) so each signature
    // resolves its key by lookup — O(signatures + keys), not O(signatures ×
    // keys); also reads the intent (match by key id) directly.
    final Map<String, AssetSigningKey> keysById = <String, AssetSigningKey>{
      for (final AssetSigningKey key in keys) key.keyId: key,
    };

    for (final _DecodedSignature signature in signatures) {
      final AssetSigningKey? key = keysById[signature.keyId];
      if (key == null) {
        // No delegated key with this signature's key id — skip it.
        continue;
      }
      if (await _crypto.verifyEd25519(bytes, signature.bytes, key.publicKey)) {
        return true;
      }
    }

    return false;
  }

  /// Parses a `.sig` envelope's bytes into decoded signatures, or null when
  /// the JSON, its shape or the base64 is malformed (mapped by the caller to
  /// [AssetTrustVerdict.envelopeMalformed]).
  List<_DecodedSignature>? _parseEnvelope(Uint8List envelopeBytes) {
    try {
      final Object? decoded = jsonDecode(utf8.decode(envelopeBytes));
      if (decoded is! Map<String, dynamic>) {
        // Structurally valid JSON but not an object — not a usable envelope.
        return null;
      }
      final AssetSignatureEnvelopeDto envelope =
          AssetSignatureEnvelopeDto.fromJson(decoded);
      return <_DecodedSignature>[
        for (final AssetSignatureEntryDto entry in envelope.signatures)
          _DecodedSignature(
            keyId: entry.keyId,
            bytes: base64.decode(entry.signature),
          ),
      ];
    } on FormatException {
      // Malformed UTF-8, JSON or base64. `.sig` bytes are attacker-controlled
      // and verify() must not throw on them, so the failure leaves as the
      // null the caller answers with envelopeMalformed — a conclusive
      // verdict, not a swallowed error.
      return null;
    } on CheckedFromJsonException {
      // Valid JSON of the wrong shape: the same verdict as the arm above.
      return null;
    }
  }

  /// Parses anchor-trusted delegation bytes into the domain delegation, or
  /// null when the payload is malformed (mapped to
  /// [AssetTrustVerdict.delegationInvalid]).
  AssetDelegation? _parseDelegation(Uint8List delegationBytes) {
    try {
      final Object? decoded = jsonDecode(utf8.decode(delegationBytes));
      if (decoded is! Map<String, dynamic>) {
        // Validly-signed but non-object payload — a producer error.
        return null;
      }
      return AssetDelegationDto.fromJson(decoded).toDomain();
    } on FormatException {
      // Malformed UTF-8, JSON or base64 key behind a valid anchor signature:
      // a producer error. It leaves as the null the caller answers with
      // delegationInvalid — a conclusive verdict, not a swallowed error.
      return null;
    } on CheckedFromJsonException {
      // Valid JSON of the wrong shape, an unparseable timestamp included: the
      // same verdict as the arm above.
      return null;
    }
  }
}

/// A single `.sig` envelope entry with its base64 already decoded — the
/// verifier's internal working shape (key id + raw 64-byte signature).
class _DecodedSignature {
  const _DecodedSignature({required this.keyId, required this.bytes});

  final String keyId;
  final Uint8List bytes;
}
