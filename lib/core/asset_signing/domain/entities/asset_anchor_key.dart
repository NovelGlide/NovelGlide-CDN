import 'dart:typed_data';

import 'package:equatable/equatable.dart';

/// A pinned trust-anchor public key — the root of the signed-asset trust
/// chain, baked into the consuming binary and never fetched at runtime.
///
/// [keyId] tags which anchor a delegation signature claims to come from
/// (so the verifier picks the right key, and emergency anchor rotation can
/// pre-pin a standby). [publicKey] is the raw 32-byte Ed25519 public key.
class AssetAnchorKey extends Equatable {
  const AssetAnchorKey({required this.keyId, required this.publicKey});

  final String keyId;
  final Uint8List publicKey;

  @override
  List<Object?> get props => <Object?>[keyId, publicKey];
}
