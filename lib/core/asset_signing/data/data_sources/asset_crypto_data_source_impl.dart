import 'dart:typed_data';

import 'package:cryptography/cryptography.dart';
import 'package:novel_glide/core/asset_signing/data/data_sources/asset_crypto_data_source.dart';

class AssetCryptoDataSourceImpl implements AssetCryptoDataSource {
  AssetCryptoDataSourceImpl();

  /// Ed25519 fixed sizes (RFC 8032). A signature is 64 bytes; a public key
  /// is 32 bytes.
  static const int _signatureLength = 64;
  static const int _publicKeyLength = 32;

  /// The platform-dispatched algorithm — `BrowserEd25519` (Web Crypto) on
  /// web, `DartEd25519` (pure Dart) elsewhere; stateless, so one instance.
  final Ed25519 _algorithm = Ed25519();

  @override
  Future<bool> verifyEd25519(
    Uint8List message,
    Uint8List signature,
    Uint8List publicKey,
  ) {
    // Length pre-check (predictable → control flow). `verify` throws a
    // StateError for a != 64-byte signature and an ArgumentError for a
    // != 32-byte public key; both are `Error` subclasses that signal
    // program bugs and must not be caught. Pre-validating the two
    // lengths makes those throwing paths unreachable, so `verify` is a
    // total function here — a hostile wrong-length input returns false
    // rather than crashing the asset-load path.
    if (signature.length != _signatureLength ||
        publicKey.length != _publicKeyLength) {
      return Future<bool>.value(false);
    }

    // Cryptographic check. With both lengths pre-validated, `verify` is
    // total for the pinned cryptography 2.9.0: a correct-length but
    // wrong-content signature returns false without throwing (verified
    // against the package source — the only throw paths are the two length
    // checks the guard above eliminates).
    final SimplePublicKey key = SimplePublicKey(
      publicKey,
      type: KeyPairType.ed25519,
    );
    return _algorithm.verify(
      message,
      signature: Signature(signature, publicKey: key),
    );
  }
}
