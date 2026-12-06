import 'package:equatable/equatable.dart';
import 'package:novel_glide/core/asset_signing/domain/entities/asset_namespace.dart';
import 'package:novel_glide/core/asset_signing/domain/entities/asset_signing_key.dart';

/// A trust anchor's signed grant of namespace-scoped signing keys, with an
/// optional [notAfter] expiry (one half of the replay/rollback defense —
/// the other is the manifest `generation` counter).
///
/// The verifier validates this object's *bytes* against a pinned anchor
/// before parsing it into this form; the fields here are consumed only
/// after that signature check passes.
class AssetDelegation extends Equatable {
  const AssetDelegation({
    required this.version,
    required this.keys,
    required this.notAfter,
  });

  final int version;
  final List<AssetSigningKey> keys;
  final DateTime? notAfter;

  /// The delegated signing keys scoped to [namespace] — the only keys the
  /// verifier will accept a manifest signature from for that namespace.
  List<AssetSigningKey> keysFor(AssetNamespace namespace) {
    return keys
        .where((AssetSigningKey key) => key.namespace == namespace)
        .toList(growable: false);
  }

  /// Whether the delegation has expired as of [asOf]. A null [notAfter]
  /// never expires. Callers pass a clock-skew-adjusted instant so a small
  /// client/server clock drift does not falsely reject a fresh delegation.
  bool isExpiredAt(DateTime asOf) {
    final DateTime? expiry = notAfter;
    if (expiry == null) {
      return false;
    }
    return asOf.isAfter(expiry);
  }

  @override
  List<Object?> get props => <Object?>[version, keys, notAfter];
}
