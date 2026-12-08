// Offline signing CLI for the shared-resource signing framework.
//
// Produces detached-signature envelopes for asset manifests and delegations,
// and self-verifies a whole anchor → delegation → manifest chain against the
// pinned anchors using the *real* client verifier — so a signature a consumer
// would reject never leaves this tool.
//
// Run from the repo root:
//   dart run tool/asset_signing/sign.dart gen-keypair [--seed <base64>]
//   dart run tool/asset_signing/sign.dart sign-manifest   (--key <seedB64> | --key-stdin) --key-id <id> --in <file> --out <file>
//   dart run tool/asset_signing/sign.dart sign-delegation (--key <seedB64> | --key-stdin) --key-id <id> --in <file> --out <file>
//   dart run tool/asset_signing/sign.dart verify-chain --manifest <f> --manifest-sig <f> --delegation <f> --delegation-sig <f> [--namespace fonts|dictionary] [--anchor-key <b64> --anchor-keyid <id>]
//   dart run tool/asset_signing/sign.dart gen-fixtures [--out-dir tool/asset_signing/fixtures]
//
// This tool lives under tool/ and is never imported by lib/. It imports the
// pure-Dart asset_signing module to verify against the exact pinned anchors +
// verification logic a consumer uses.

import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:cryptography/cryptography.dart';
import 'package:novel_glide/core/asset_signing/data/data_sources/asset_crypto_data_source_impl.dart';
import 'package:novel_glide/core/asset_signing/data/data_transfer_objects/asset_delegation_dto.dart';
import 'package:novel_glide/core/asset_signing/data/repositories/asset_manifest_verifier_impl.dart';
import 'package:novel_glide/core/asset_signing/domain/entities/asset_anchor_key.dart';
import 'package:novel_glide/core/asset_signing/domain/entities/asset_delegation.dart';
import 'package:novel_glide/core/asset_signing/domain/entities/asset_namespace.dart';
import 'package:novel_glide/core/asset_signing/domain/entities/asset_signing_key.dart';
import 'package:novel_glide/core/asset_signing/domain/entities/asset_trust_verdict.dart';
import 'package:novel_glide/core/asset_signing/domain/repositories/asset_manifest_verifier.dart';

/// Deterministic test-anchor seed (bytes 0..31). Its public key is injected
/// into the verifier as the `test-anchor-1` anchor when self-verifying
/// fixtures (`gen-fixtures`), so they self-verify without the public test key
/// ever entering the production `AssetTrustAnchors.keys`. NEVER a production
/// key.
final Uint8List _testAnchorSeed = Uint8List.fromList(
  List<int>.generate(32, (int i) => i),
);

/// Deterministic test fonts signing seed (bytes 100..131).
final Uint8List _testFontsSeed = Uint8List.fromList(
  List<int>.generate(32, (int i) => 100 + i),
);

const String _testAnchorKeyId = 'test-anchor-1';
const String _testFontsKeyId = 'test-fonts-1';

/// Default minimum remaining validity a signed delegation must have at emit
/// time (operator-overridable via `--min-validity-days` on `verify-chain`).
/// Closes the time-of-sign vs time-of-verify gap: the client correctly
/// rejects an expired delegation at fetch, so the tool must not emit one that
/// is already near the expiry cliff.
const int _defaultMinValidityDays = 7;

Future<void> main(List<String> args) async {
  if (args.isEmpty) {
    _printUsage();
    exit(64);
  }

  final String command = args.first;
  final List<String> rest = args.sublist(1);
  switch (command) {
    case 'gen-keypair':
      await _genKeypair(rest);
    case 'sign-manifest':
      await _signFile(rest);
    case 'sign-delegation':
      _assertNoSmallOrderKey(
        File(_requiredArg(rest, '--in')).readAsBytesSync(),
      );
      await _signFile(rest);
    case 'verify-chain':
      await _verifyChainCommand(rest);
    case 'gen-fixtures':
      await _genFixtures(rest);
    default:
      stderr.writeln('Unknown command: $command\n');
      _printUsage();
      exit(64);
  }
}

Future<void> _genKeypair(List<String> args) async {
  final Ed25519 algorithm = Ed25519();

  // Derive from an explicit seed when given (reproducible test keys), else a
  // fresh random keypair (the real ceremony).
  final String? seedArg = _optionalArg(args, '--seed');
  final SimpleKeyPair keyPair = seedArg == null
      ? await algorithm.newKeyPair()
      : await algorithm.newKeyPairFromSeed(_decodeSeed(seedArg));

  final SimplePublicKey publicKey = await keyPair.extractPublicKey();
  final SimpleKeyPairData privateKey = await keyPair.extract();

  // The 32-byte seed IS the signing secret to keep offline; the 32-byte
  // public key is what gets pinned (anchor) or delegated (signing key).
  stdout.writeln('seed_b64=${base64.encode(privateKey.bytes)}');
  stdout.writeln('public_key_b64=${base64.encode(publicKey.bytes)}');
}

Future<void> _signFile(List<String> args) async {
  final String seedB64 = _seedArg(args);
  final String keyId = _requiredArg(args, '--key-id');
  final String inPath = _requiredArg(args, '--in');
  final String outPath = _requiredArg(args, '--out');

  final Uint8List message = File(inPath).readAsBytesSync();
  final String envelope = await _signEnvelope(seedB64, keyId, message);
  File(outPath).writeAsStringSync(envelope);
  stdout.writeln('wrote $outPath');
}

/// Resolves the Ed25519 signing seed from EITHER `--key-stdin` (read from
/// stdin — keeps the secret out of argv / process listings, preferred in CI)
/// OR `--key <seedB64>`. Exactly one must be supplied.
String _seedArg(List<String> args) {
  final bool fromStdin = args.contains('--key-stdin');
  final String? keyArg = _optionalArg(args, '--key');

  // Mutually exclusive — both supplied is an operator mistake.
  if (fromStdin && keyArg != null) {
    stderr.writeln('Pass the seed via either --key-stdin or --key, not both.');
    exit(64);
  }

  // Stdin path (CI): read the single seed line piped in (trim a pipe's newline).
  if (fromStdin) {
    String? line;
    try {
      line = stdin.readLineSync();
    } on FormatException {
      // Stdin was not UTF-8, so it was not a base64 seed either.
      _exitSeedRejected();
    }
    if (line == null || line.trim().isEmpty) {
      stderr.writeln('--key-stdin: no seed provided on stdin.');
      exit(64);
    }
    return line.trim();
  }

  // Arg path (local / offline signing).
  if (keyArg != null) {
    return keyArg;
  }

  stderr.writeln('Missing signing seed: pass --key-stdin or --key <seedB64>.');
  exit(64);
}

/// Decodes a base64 signing seed to its 32 bytes. Anything else — bad base64,
/// the wrong length, empty — exits 64 with a message that quotes no part of the
/// input: the seed is the private key, and this output lands in CI logs.
Uint8List _decodeSeed(String seedB64) {
  Uint8List? seed;
  try {
    seed = base64.decode(seedB64);
  } on FormatException {
    // Not bound: the exception's message quotes its input, which is the key.
    seed = null;
  }

  if (seed == null || seed.length != 32) {
    _exitSeedRejected();
  }
  return seed;
}

Never _exitSeedRejected() {
  stderr.writeln(
    'The signing seed is not 32 bytes of base64 '
    '(expected the seed_b64 printed by gen-keypair).',
  );
  exit(64);
}

Future<void> _verifyChainCommand(List<String> args) async {
  // Read the delegation up front — it's checked twice (the chain verify and
  // the emit-time validity-margin check below).
  final Uint8List delegationBytes = File(
    _requiredArg(args, '--delegation'),
  ).readAsBytesSync();

  // Optional explicit anchor: validate a chain against a given anchor public
  // key BEFORE it is pinned into AssetTrustAnchors.keys. Omit both flags to
  // verify against the pinned production keyring (the publish-preflight path).
  final List<AssetAnchorKey>? anchors = _optionalAnchors(args);

  final AssetTrustVerdict verdict = await _verifyChain(
    manifestBytes: File(_requiredArg(args, '--manifest')).readAsBytesSync(),
    manifestSignature: File(
      _requiredArg(args, '--manifest-sig'),
    ).readAsBytesSync(),
    delegationBytes: delegationBytes,
    delegationSignature: File(
      _requiredArg(args, '--delegation-sig'),
    ).readAsBytesSync(),
    namespace: _namespaceArg(_optionalArg(args, '--namespace')),
    anchors: anchors,
  );

  stdout.writeln('verdict=${verdict.name}');
  if (verdict != AssetTrustVerdict.trusted) {
    exit(1);
  }

  // Emit-time validity-margin check: a chain that verifies *now* but
  // whose delegation expires soon would hard-fail every client between
  // signing and fetch. Do not vouch for a delegation that won't outlive
  // the publish window.
  final int minDays =
      int.tryParse(_optionalArg(args, '--min-validity-days') ?? '') ??
      _defaultMinValidityDays;
  _assertValidityMargin(delegationBytes, Duration(days: minDays));
}

Future<void> _genFixtures(List<String> args) async {
  final String outDir =
      _optionalArg(args, '--out-dir') ?? 'tool/asset_signing/fixtures';
  Directory(outDir).createSync(recursive: true);

  final Ed25519 algorithm = Ed25519();
  final SimplePublicKey fontsPublicKey =
      await (await algorithm.newKeyPairFromSeed(
        _testFontsSeed,
      )).extractPublicKey();
  final String fontsPublicKeyB64 = base64.encode(fontsPublicKey.bytes);

  // Happy-path delegation: the test anchor delegates the test fonts key for
  // the `fonts` namespace, no expiry.
  final String delegation = _prettyJson(<String, dynamic>{
    'version': 1,
    'namespaces': <String, dynamic>{
      'fonts': <Map<String, String>>[
        <String, String>{
          'keyId': _testFontsKeyId,
          'publicKey': fontsPublicKeyB64,
        },
      ],
    },
    'notAfter': null,
  });

  // Happy-path manifest: a versioned catalog at generation 1 with one item.
  final String manifest = _prettyJson(<String, dynamic>{
    'version': 1,
    'generation': 1,
    'items': <Map<String, String>>[
      <String, String>{'id': 'ChironGoRoundTC-Regular', 'sha256': 'a' * 64},
    ],
  });

  final Uint8List delegationBytes = utf8.encode(delegation);
  final Uint8List manifestBytes = utf8.encode(manifest);

  final String delegationSig = await _signEnvelope(
    base64.encode(_testAnchorSeed),
    _testAnchorKeyId,
    delegationBytes,
  );
  final String manifestSig = await _signEnvelope(
    base64.encode(_testFontsSeed),
    _testFontsKeyId,
    manifestBytes,
  );

  // Inject the deterministic test anchor for self-verify — it is no longer
  // pinned in the production AssetTrustAnchors.keys (kept clean of public
  // test keys), so the tool supplies it explicitly here.
  final SimplePublicKey anchorPublicKey =
      await (await algorithm.newKeyPairFromSeed(
        _testAnchorSeed,
      )).extractPublicKey();
  final List<AssetAnchorKey> testAnchors = <AssetAnchorKey>[
    AssetAnchorKey(
      keyId: _testAnchorKeyId,
      publicKey: Uint8List.fromList(anchorPublicKey.bytes),
    ),
  ];

  // Self-verify the whole chain with the real client verifier before writing:
  // a chain the client would reject must never become a fixture.
  final AssetTrustVerdict verdict = await _verifyChain(
    manifestBytes: manifestBytes,
    manifestSignature: utf8.encode(manifestSig),
    delegationBytes: delegationBytes,
    delegationSignature: utf8.encode(delegationSig),
    namespace: AssetNamespace.fonts,
    anchors: testAnchors,
  );
  if (verdict != AssetTrustVerdict.trusted) {
    stderr.writeln('SELF-VERIFY FAILED for happy fixtures: ${verdict.name}');
    exit(1);
  }
  _assertValidityMargin(
    delegationBytes,
    const Duration(days: _defaultMinValidityDays),
  );

  _write('$outDir/manifest.json', manifest);
  _write('$outDir/manifest.json.sig', manifestSig);
  _write('$outDir/delegation.json', delegation);
  _write('$outDir/delegation.json.sig', delegationSig);

  // An expired delegation (notAfter in the past) for the delegationExpired
  // verdict — re-signed so only the expiry, not the signature, is at fault.
  final String expiredDelegation = _prettyJson(<String, dynamic>{
    'version': 1,
    'namespaces': <String, dynamic>{
      'fonts': <Map<String, String>>[
        <String, String>{
          'keyId': _testFontsKeyId,
          'publicKey': fontsPublicKeyB64,
        },
      ],
    },
    'notAfter': '2000-01-01T00:00:00.000Z',
  });
  final Uint8List expiredDelegationBytes = utf8.encode(expiredDelegation);
  _write('$outDir/delegation_expired.json', expiredDelegation);
  _write(
    '$outDir/delegation_expired.json.sig',
    await _signEnvelope(
      base64.encode(_testAnchorSeed),
      _testAnchorKeyId,
      expiredDelegationBytes,
    ),
  );

  stdout.writeln('wrote fixtures to $outDir (happy chain self-verified)');
  stdout.writeln(
    'test_anchor_public_key_b64='
    '${base64.encode((await (await algorithm.newKeyPairFromSeed(_testAnchorSeed)).extractPublicKey()).bytes)}',
  );
  stdout.writeln('test_fonts_public_key_b64=$fontsPublicKeyB64');
}

Future<String> _signEnvelope(
  String seedB64,
  String keyId,
  Uint8List message,
) async {
  final Ed25519 algorithm = Ed25519();
  final SimpleKeyPair keyPair = await algorithm.newKeyPairFromSeed(
    _decodeSeed(seedB64),
  );
  final Signature signature = await algorithm.sign(message, keyPair: keyPair);

  return _prettyJson(<String, dynamic>{
    'signatures': <Map<String, String>>[
      <String, String>{
        'keyId': keyId,
        'signature': base64.encode(signature.bytes),
      },
    ],
  });
}

/// Verifies a chain with the real client verifier. [anchors] is `null` for
/// the `verify-chain` command (verify a real chain against the production
/// `AssetTrustAnchors.keys`), and the injected test anchor for `gen-fixtures`
/// self-verify (the production keyring holds no public test key).
Future<AssetTrustVerdict> _verifyChain({
  required Uint8List manifestBytes,
  required Uint8List manifestSignature,
  required Uint8List delegationBytes,
  required Uint8List delegationSignature,
  required AssetNamespace namespace,
  List<AssetAnchorKey>? anchors,
}) {
  final AssetManifestVerifier verifier = AssetManifestVerifierImpl(
    AssetCryptoDataSourceImpl(),
    anchors: anchors,
  );
  return verifier.verify(
    namespace: namespace,
    manifestBytes: manifestBytes,
    manifestSignature: manifestSignature,
    delegationBytes: delegationBytes,
    delegationSignature: delegationSignature,
  );
}

/// Rejects emit when the (already-trusted) delegation won't stay valid for at
/// least [margin]. Closes the time-of-sign vs time-of-verify gap: a
/// short-lived delegation could self-verify now yet hard-fail every client
/// once it expires before they fetch it. A null `notAfter` (never expires)
/// passes. Called only after the chain has verified trusted, so the
/// delegation is known-parseable here.
void _assertValidityMargin(Uint8List delegationBytes, Duration margin) {
  final Object? decoded = jsonDecode(utf8.decode(delegationBytes));
  if (decoded is! Map<String, dynamic>) {
    return;
  }
  final Object? notAfter = decoded['notAfter'];
  if (notAfter == null) {
    return;
  }

  final DateTime expiry = DateTime.parse(notAfter as String);
  if (!expiry.isAfter(DateTime.now().add(margin))) {
    stderr.writeln(
      'EMIT REJECTED: delegation notAfter ($notAfter) is within the '
      '${margin.inDays}-day minimum validity margin. A short-lived delegation '
      'would self-verify now but hard-fail clients once it expires before '
      'fetch — re-sign with a later notAfter.',
    );
    exit(1);
  }
}

/// The curve's eight small-order points, as the hex of the one encoding of
/// each that the client's Ed25519 implementation decodes. It verifies
/// signatures under them, and anyone can produce one with no private key, so
/// a delegation naming one leaves its namespace effectively unsigned. The
/// all-zero key — what a placeholder looks like — is among them.
const Set<String> _smallOrderPublicKeys = <String>{
  '0100000000000000000000000000000000000000000000000000000000000000',
  'ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f',
  '0000000000000000000000000000000000000000000000000000000000000000',
  '0000000000000000000000000000000000000000000000000000000000000080',
  '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05',
  '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc85',
  'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a',
  'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac03fa',
};

/// Keys under a namespace this tree does not know are not checked: a client
/// built from it drops them unread. A file that is not a JSON object is
/// rejected as well, since nothing about its keys can be checked.
void _assertNoSmallOrderKey(Uint8List delegationBytes) {
  AssetDelegation? delegation;
  try {
    final Object? decoded = jsonDecode(utf8.decode(delegationBytes));
    if (decoded is Map<String, dynamic>) {
      delegation = AssetDelegationDto.fromJson(decoded).toDomain();
    }
  } on FormatException {
    // Not bound: the exception's message quotes the file's text, and a file
    // passed as `--in` by mistake may be a seed.
    delegation = null;
  }

  if (delegation == null) {
    stderr.writeln(
      'EMIT REJECTED: the --in file is not a delegation document: not JSON, '
      'not a JSON object, or a publicKey that is not base64.',
    );
    exit(1);
  }

  for (final AssetSigningKey key in delegation.keys) {
    final String hex = <String>[
      for (final int byte in key.publicKey)
        byte.toRadixString(16).padLeft(2, '0'),
    ].join();
    if (_smallOrderPublicKeys.contains(hex)) {
      stderr.writeln(
        'EMIT REJECTED: delegation key "${key.keyId}" '
        '(${key.namespace.name}) is a small-order Ed25519 point, not a usable '
        'public key — anyone could forge signatures under it. Replace it '
        'with the public_key_b64 printed by gen-keypair.',
      );
      exit(1);
    }
  }
}

/// Builds an explicit anchor keyring from `--anchor-key <b64>` +
/// `--anchor-keyid <id>` when both are supplied, else `null` (→ verify against
/// the pinned production keyring). Lets the operator validate a chain offline
/// against an anchor not yet pinned into `AssetTrustAnchors.keys`.
List<AssetAnchorKey>? _optionalAnchors(List<String> args) {
  final String? keyB64 = _optionalArg(args, '--anchor-key');
  final String? keyId = _optionalArg(args, '--anchor-keyid');

  // Both absent → fall back to the pinned production keyring.
  if (keyB64 == null && keyId == null) {
    return null;
  }

  // Exactly one supplied → operator mistake; fail loud rather than silently
  // verifying against the pinned keyring (a half-typed flag must never quietly
  // negate the explicit-anchor check for a security control).
  if (keyB64 == null || keyId == null) {
    stderr.writeln(
      '--anchor-key and --anchor-keyid must be given together '
      '(or both omitted to verify against the pinned keyring).',
    );
    exit(64);
  }

  return <AssetAnchorKey>[
    AssetAnchorKey(
      keyId: keyId,
      publicKey: Uint8List.fromList(base64.decode(keyB64)),
    ),
  ];
}

AssetNamespace _namespaceArg(String? name) {
  if (name == null) {
    return AssetNamespace.fonts;
  }
  for (final AssetNamespace namespace in AssetNamespace.values) {
    if (namespace.name == name) {
      return namespace;
    }
  }
  stderr.writeln('Unknown namespace: $name');
  exit(64);
}

String _prettyJson(Map<String, dynamic> value) =>
    const JsonEncoder.withIndent('  ').convert(value);

void _write(String path, String contents) {
  File(path).writeAsStringSync(contents);
  stdout.writeln('wrote $path');
}

String? _optionalArg(List<String> args, String name) {
  final int index = args.indexOf(name);
  if (index < 0 || index + 1 >= args.length) {
    return null;
  }
  return args[index + 1];
}

String _requiredArg(List<String> args, String name) {
  final String? value = _optionalArg(args, name);
  if (value == null) {
    stderr.writeln('Missing required argument: $name');
    exit(64);
  }
  return value;
}

void _printUsage() {
  stderr.writeln('''
asset signing CLI — usage:
  gen-keypair      [--seed <base64>]
  sign-manifest    (--key <seedB64> | --key-stdin) --key-id <id> --in <file> --out <file>
  sign-delegation  (--key <seedB64> | --key-stdin) --key-id <id> --in <file> --out <file>
  verify-chain     --manifest <f> --manifest-sig <f> --delegation <f> --delegation-sig <f> [--namespace fonts|dictionary] [--anchor-key <b64> --anchor-keyid <id>]
  gen-fixtures     [--out-dir tool/asset_signing/fixtures]''');
}
