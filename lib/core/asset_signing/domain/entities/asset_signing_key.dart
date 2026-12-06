import 'dart:typed_data';

import 'package:equatable/equatable.dart';
import 'package:novel_glide/core/asset_signing/domain/entities/asset_namespace.dart';

/// A namespace-scoped signing public key, authorized by a trust anchor
/// through a delegation. The verifier checks a manifest signature only
/// against the keys delegated for the manifest's own [namespace].
class AssetSigningKey extends Equatable {
  const AssetSigningKey({
    required this.keyId,
    required this.publicKey,
    required this.namespace,
  });

  final String keyId;
  final Uint8List publicKey;
  final AssetNamespace namespace;

  @override
  List<Object?> get props => <Object?>[keyId, publicKey, namespace];
}
