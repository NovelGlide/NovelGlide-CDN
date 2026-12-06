import 'dart:typed_data';

/// Thin Ed25519 verification seam wrapping the `cryptography` package.
///
/// Exists as its own interface so the verifier can be unit-tested against a
/// real keypair (asserting true/false + total-function behavior) or a fake,
/// without dragging the crypto library into every test.
abstract class AssetCryptoDataSource {
  /// Whether [signature] is a valid Ed25519 signature of [message] under
  /// [publicKey].
  ///
  /// A **total function over hostile input**: a wrong-length signature or
  /// public key returns `false` (never throws), so the verifier maps it to
  /// a verdict instead of crashing the asset-load path. A correct-length
  /// but wrong-content signature also returns `false`.
  Future<bool> verifyEd25519(
    Uint8List message,
    Uint8List signature,
    Uint8List publicKey,
  );
}
