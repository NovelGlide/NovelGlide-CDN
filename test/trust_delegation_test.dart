// The committed trust delegation is uploaded as it stands, so what consumers
// need from it is checked here, with no secret.

import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:novel_glide/core/asset_signing/data/data_sources/asset_crypto_data_source_impl.dart';
import 'package:novel_glide/core/asset_signing/data/repositories/asset_manifest_verifier_impl.dart';
import 'package:novel_glide/core/asset_signing/domain/entities/asset_namespace.dart';
import 'package:novel_glide/core/asset_signing/domain/entities/asset_trust_verdict.dart';
import 'package:test/test.dart';

const String _delegation = 'cdn-resources/trust/delegation.json';

void main() {
  // `signatureInvalid` is the last verdict the verifier can reach: getting it
  // for a forged manifest means the pinned anchor's signature holds, the
  // delegation parses and it has not expired.
  test('[B3] the pinned anchor accepts the committed delegation, which parses '
      'and has not expired', () async {
    final AssetTrustVerdict verdict =
        await AssetManifestVerifierImpl(AssetCryptoDataSourceImpl()).verify(
          namespace: AssetNamespace.fonts,
          manifestBytes: utf8.encode('{"version":1,"generation":1,"items":[]}'),
          manifestSignature: utf8.encode(
            jsonEncode(<String, Object?>{
              'signatures': <Object?>[
                <String, String>{
                  'keyId': 'fonts-1',
                  'signature': base64.encode(Uint8List(64)),
                },
              ],
            }),
          ),
          delegationBytes: File(_delegation).readAsBytesSync(),
          delegationSignature: File('$_delegation.sig').readAsBytesSync(),
        );

    expect(verdict, AssetTrustVerdict.signatureInvalid);
  });

  // Read as raw JSON: the verifier drops a namespace it does not know, and
  // consumers still rely on this group.
  test('[B3] the committed delegation keeps the tipJar key and never '
      'expires', () {
    final Map<String, Object?> delegation =
        jsonDecode(File(_delegation).readAsStringSync())
            as Map<String, Object?>;
    final Map<String, Object?> namespaces =
        delegation['namespaces']! as Map<String, Object?>;

    expect(namespaces['tipJar'], <Object?>[
      <String, Object?>{
        'keyId': 'tipjar-1',
        'publicKey': 'GuMSmD0U3Jl/ZqW19qaKQSkI0zyO0LQp1EgZMkW7hT4=',
      },
    ]);
    expect(delegation, containsPair('notAfter', null));
  });
}
