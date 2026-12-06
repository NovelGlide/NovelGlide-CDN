// The publish pipeline launches the offline signing CLI on the plain Dart VM.
//
// The tool ends by calling `exit`, and the pipeline's scripts act on that exit
// code alone, so the same subprocess is how each of its commands is tested.
//
// Every seed passed to the tool here is one of its two public test seeds, or
// one that `gen-keypair` printed a moment earlier and nothing else uses.

import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:test/test.dart';

const String _signTool = 'tool/asset_signing/sign.dart';
const String _committedFixtures = 'tool/asset_signing/fixtures';
const String _seedRejection = 'The signing seed is not 32 bytes of base64';

// Every launch compiles the tool from source: half a second on an idle
// Apple-silicon laptop, and the longest case launches it eight times, which a
// loaded machine can stretch past the test runner's 30 s default.
const Timeout _launchTimeout = Timeout(Duration(minutes: 5));

/// The Dart VM running this suite.
String _dartExecutable() => Platform.resolvedExecutable;

// Not `dart run`, though the pipeline uses it: `dart run` also rewrites the
// dependencies' native libraries under `.dart_tool/lib/`, and two of those
// runs at once in one checkout make each other fail. The tool loads none of
// those libraries, and its import closure compiles the same with or without
// `dart run`.
Future<ProcessResult> _runSignTool(List<String> arguments) =>
    Process.run(_dartExecutable(), <String>[_signTool, ...arguments]);

/// Names the cause ahead of the compiler's own output, which otherwise runs
/// to a page of import chains before it says anything.
String _describeFailure(ProcessResult result) {
  final String stderrText = '${result.stderr}';
  final String cause = '$_signTool exited ${result.exitCode}.';
  final String firstLines = const LineSplitter()
      .convert(stderrText)
      .take(12)
      .join('\n');
  return '$cause\n$firstLines';
}

Map<String, Uint8List> _filesIn(String directory) => <String, Uint8List>{
  for (final File file in Directory(directory).listSync().whereType<File>())
    file.uri.pathSegments.last: file.readAsBytesSync(),
};

void main() {
  late Directory tempDir;

  setUp(() {
    tempDir = Directory.systemTemp.createTempSync('signing_tool_test_');
  });

  tearDown(() {
    tempDir.deleteSync(recursive: true);
  });

  // Regenerating the fixtures makes the tool sign a whole chain and verify it
  // with the client's verifier, which a compile check alone would not run.
  test(
    '[Invariant]: the signing tool regenerates the committed fixtures '
    'byte for byte',
    timeout: _launchTimeout,
    () async {
      final ProcessResult result = await _runSignTool(<String>[
        'gen-fixtures',
        '--out-dir',
        tempDir.path,
      ]);

      expect(result.exitCode, 0, reason: _describeFailure(result));
      expect(_filesIn(tempDir.path), _filesIn(_committedFixtures));
    },
  );

  // Bytes 0..31 in base64: the tool's public test-anchor seed, which signed
  // the committed `delegation.json.sig`.
  const String testAnchorSeed = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=';

  // The public key of the tool's public test fonts seed, which the committed
  // `delegation.json` names. OpenSSL derives the same key from bytes 100..131,
  // so the literal is not just the tool's own answer.
  const String testFontsPublicKey =
      'C7w0aldmfDgBIL2cf9flHSxf3+o3zS9b9AWyxr9vLXg=';

  Future<ProcessResult> signDelegation(String inPath, String outPath) =>
      _runSignTool(<String>[
        'sign-delegation',
        '--key',
        testAnchorSeed,
        '--key-id',
        'test-anchor-1',
        '--in',
        inPath,
        '--out',
        outPath,
      ]);

  // A release signs with the real seed on this path and CI keeps everything
  // the tool prints, so anything beyond the one line counts as a leak: the
  // seed could be in it in any encoding.
  void expectSignedWithoutEcho(
    ProcessResult result, {
    required String outPath,
    String? reason,
  }) {
    expect('${result.stdout}', 'wrote $outPath\n', reason: reason);
    expect('${result.stderr}', isEmpty, reason: reason);
  }

  test(
    '[Happy]: sign-delegation signs the committed fixture '
    'delegation and prints only where it wrote the signature',
    timeout: _launchTimeout,
    () async {
      final File signature = File('${tempDir.path}/delegation.json.sig');

      final ProcessResult result = await signDelegation(
        '$_committedFixtures/delegation.json',
        signature.path,
      );

      expect(result.exitCode, 0, reason: _describeFailure(result));
      expect(
        signature.readAsBytesSync(),
        File('$_committedFixtures/delegation.json.sig').readAsBytesSync(),
      );
      expectSignedWithoutEcho(result, outPath: signature.path);
    },
  );

  // The eight small-order points of Ed25519, each keyed by its hex and held
  // as the base64 a delegation file carries. They are written out here, not
  // read from the tool, so that a mistyped constant in the tool fails a case.
  const Map<String, String> smallOrderKeyBase64ByHex = <String, String>{
    '0100000000000000000000000000000000000000000000000000000000000000':
        'AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
    'ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f':
        '7P///////////////////////////////////////38=',
    '0000000000000000000000000000000000000000000000000000000000000000':
        'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
    '0000000000000000000000000000000000000000000000000000000000000080':
        'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIA=',
    '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05':
        'JuiVj8KyJ7BFw/SJ8u+Y8NXfrAXTxjM5sTgCiG1T/AU=',
    '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc85':
        'JuiVj8KyJ7BFw/SJ8u+Y8NXfrAXTxjM5sTgCiG1T/IU=',
    'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a':
        'xxdqcD1N2E+6PAt2DRBnDyogU/osOczGTsf9d5KsA3o=',
    'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac03fa':
        'xxdqcD1N2E+6PAt2DRBnDyogU/osOczGTsf9d5KsA/o=',
  };

  test(
    '[Negative]: sign-delegation refuses a delegation that '
    'names any of the eight small-order public keys, and writes no signature',
    timeout: _launchTimeout,
    () async {
      final File delegation = File('${tempDir.path}/delegation.json');
      final File signature = File('${tempDir.path}/delegation.json.sig');

      for (final MapEntry<String, String> key
          in smallOrderKeyBase64ByHex.entries) {
        delegation.writeAsStringSync(
          '{"version":1,"namespaces":{"fonts":[{"keyId":"probe",'
          '"publicKey":"${key.value}"}]},"notAfter":null}',
        );

        final ProcessResult result = await signDelegation(
          delegation.path,
          signature.path,
        );

        final String keyName = 'public key ${key.key}';
        expect(
          result.exitCode,
          1,
          reason: '$keyName\n${_describeFailure(result)}',
        );
        expect('${result.stderr}', contains('EMIT REJECTED'), reason: keyName);
        expect(signature.existsSync(), isFalse, reason: keyName);
      }
    },
  );

  test(
    '[Negative]: sign-delegation refuses a small-order public '
    'key wherever the delegation names it, and writes no signature',
    timeout: _launchTimeout,
    () async {
      final String smallOrderKey = smallOrderKeyBase64ByHex.values.first;
      final Map<String, String> delegationByKeyPlacement = <String, String>{
        'under tipJar':
            '{"version":1,"namespaces":{"tipJar":[{"keyId":"probe",'
            '"publicKey":"$smallOrderKey"}]},"notAfter":null}',
        'second under fonts, after a usable key':
            '{"version":1,"namespaces":{"fonts":[{"keyId":"test-fonts-1",'
            '"publicKey":"$testFontsPublicKey"},{"keyId":"probe",'
            '"publicKey":"$smallOrderKey"}]},"notAfter":null}',
        'first under fonts, before a usable key':
            '{"version":1,"namespaces":{"fonts":[{"keyId":"probe",'
            '"publicKey":"$smallOrderKey"},{"keyId":"test-fonts-1",'
            '"publicKey":"$testFontsPublicKey"}]},"notAfter":null}',
        'under dictionary':
            '{"version":1,"namespaces":{"dictionary":[{"keyId":"probe",'
            '"publicKey":"$smallOrderKey"}]},"notAfter":null}',
      };
      final File delegation = File('${tempDir.path}/delegation.json');
      final File signature = File('${tempDir.path}/delegation.json.sig');

      for (final MapEntry<String, String> placement
          in delegationByKeyPlacement.entries) {
        delegation.writeAsStringSync(placement.value);

        final ProcessResult result = await signDelegation(
          delegation.path,
          signature.path,
        );

        final String reason = '${placement.key}\n${_describeFailure(result)}';
        expect(result.exitCode, 1, reason: reason);
        expect('${result.stderr}', contains('EMIT REJECTED'), reason: reason);
        expect(signature.existsSync(), isFalse, reason: reason);
      }
    },
  );

  // Revoking a key means re-signing a delegation with that key removed, so a
  // delegation that names no key must stay signable.
  test(
    '[Happy]: sign-delegation signs a delegation whose key list '
    'is empty',
    timeout: _launchTimeout,
    () async {
      final File delegation = File('${tempDir.path}/delegation.json')
        ..writeAsStringSync(
          '{"version":1,"namespaces":{"fonts":[]},"notAfter":null}',
        );
      final File signature = File('${tempDir.path}/delegation.json.sig');

      final ProcessResult result = await signDelegation(
        delegation.path,
        signature.path,
      );

      expect(result.exitCode, 0, reason: _describeFailure(result));
      expect(signature.existsSync(), isTrue);
    },
  );

  // Not a seed from anywhere: the '!' is what makes it invalid base64. An
  // unhandled FormatException, from the base64 or the JSON decoder, quotes its
  // input verbatim.
  const String fakeSeed = 'NOT_A_REAL_SEED_!!!';
  const String fakeSeedFragment = 'NOT_A_REAL';

  // The first file stands in for a seed file passed as `--in` by mistake. Each
  // of the three fails at a different step of reading a delegation.
  const Map<String, String> unreadableDelegations = <String, String>{
    'not JSON': fakeSeed,
    'JSON but not an object': '"$fakeSeed"',
    'a publicKey that is not base64':
        '{"version":1,"namespaces":{"fonts":[{"keyId":"probe",'
        '"publicKey":"$fakeSeed"}]},"notAfter":null}',
  };

  test(
    '[Negative]: sign-delegation on a file it cannot read as a '
    'delegation exits 1, prints no part of it and writes no signature',
    timeout: _launchTimeout,
    () async {
      for (final MapEntry<String, String> unreadable
          in unreadableDelegations.entries) {
        final File delegation = File('${tempDir.path}/delegation.json')
          ..writeAsStringSync(unreadable.value);
        final File signature = File('${tempDir.path}/delegation.json.sig');

        final ProcessResult result = await signDelegation(
          delegation.path,
          signature.path,
        );

        final String reason = '${unreadable.key}\n${_describeFailure(result)}';
        expect(result.exitCode, 1, reason: reason);
        for (final String text in <String>[
          '${result.stderr}',
          '${result.stdout}',
        ]) {
          expect(text, isNot(contains(fakeSeedFragment)), reason: reason);
        }
        expect('${result.stderr}', contains('EMIT REJECTED'), reason: reason);
        expect(signature.existsSync(), isFalse, reason: reason);
      }
    },
  );

  void expectRejectedWithoutEcho(ProcessResult result) {
    final String stderrText = '${result.stderr}';
    final String stdoutText = '${result.stdout}';

    expect(result.exitCode, 64, reason: _describeFailure(result));
    for (final String text in <String>[stderrText, stdoutText]) {
      expect(text, isNot(contains(fakeSeed)));
      expect(text, isNot(contains(fakeSeedFragment)));
    }
    expect(stderrText, contains(_seedRejection));
  }

  Future<ProcessResult> signManifestWithKey(String key, String outPath) =>
      _runSignTool(<String>[
        'sign-manifest',
        '--key',
        key,
        '--key-id',
        'test-fonts-1',
        '--in',
        '$_committedFixtures/manifest.json',
        '--out',
        outPath,
      ]);

  test(
    '[Negative]: sign-manifest --key with a seed that is not '
    'base64 exits 64, prints no part of it and writes no signature',
    timeout: _launchTimeout,
    () async {
      final File signature = File('${tempDir.path}/manifest.json.sig');

      final ProcessResult result = await signManifestWithKey(
        fakeSeed,
        signature.path,
      );

      expectRejectedWithoutEcho(result);
      expect(signature.existsSync(), isFalse);
    },
  );

  Future<ProcessResult> signManifestFromStdin(
    List<int> stdinBytes,
    String outPath,
  ) async {
    final Process process = await Process.start(_dartExecutable(), <String>[
      _signTool,
      'sign-manifest',
      '--key-stdin',
      '--key-id',
      'test-fonts-1',
      '--in',
      '$_committedFixtures/manifest.json',
      '--out',
      outPath,
    ]);
    process.stdin.add(stdinBytes);
    await process.stdin.close();
    final Future<String> stdoutText = utf8.decodeStream(process.stdout);
    final Future<String> stderrText = utf8.decodeStream(process.stderr);

    return ProcessResult(
      process.pid,
      await process.exitCode,
      await stdoutText,
      await stderrText,
    );
  }

  test(
    '[Negative]: sign-manifest --key-stdin with a seed that is '
    'not base64 exits 64, prints no part of it and writes no signature',
    timeout: _launchTimeout,
    () async {
      final File signature = File('${tempDir.path}/manifest.json.sig');

      final ProcessResult result = await signManifestFromStdin(
        utf8.encode('$fakeSeed\n'),
        signature.path,
      );

      expectRejectedWithoutEcho(result);
      expect(signature.existsSync(), isFalse);
    },
  );

  // A seed file saved in another encoding: 0xFF never appears in UTF-8.
  test(
    '[Negative]: sign-manifest --key-stdin with bytes that are '
    'not UTF-8 exits 64 and writes no signature',
    timeout: _launchTimeout,
    () async {
      final File signature = File('${tempDir.path}/manifest.json.sig');

      final ProcessResult result = await signManifestFromStdin(<int>[
        0xFF,
        0xFE,
        0x4E,
        0x00,
        0x0A,
      ], signature.path);

      expect(result.exitCode, 64, reason: _describeFailure(result));
      expect('${result.stderr}', contains(_seedRejection));
      expect(signature.existsSync(), isFalse);
    },
  );

  // The publish pipeline pipes the seed in with `printf %s`, so an unset
  // secret reaches the tool as no bytes at all.
  const Map<String, String> noSeedOnStdin = <String, String>{
    'nothing': '',
    'only whitespace': '  \r\n',
  };

  test(
    '[Negative]: sign-manifest --key-stdin with no seed on '
    'stdin exits 64, says that none arrived and writes no signature',
    timeout: _launchTimeout,
    () async {
      final File signature = File('${tempDir.path}/manifest.json.sig');

      for (final MapEntry<String, String> input in noSeedOnStdin.entries) {
        final ProcessResult result = await signManifestFromStdin(
          utf8.encode(input.value),
          signature.path,
        );

        final String reason = '${input.key}\n${_describeFailure(result)}';
        expect(result.exitCode, 64, reason: reason);
        expect(
          '${result.stderr}',
          contains('no seed provided on stdin'),
          reason: reason,
        );
        expect(signature.existsSync(), isFalse, reason: reason);
      }
    },
  );

  test(
    '[Negative]: gen-keypair --seed with a seed that is not '
    'base64 exits 64 and prints no part of it',
    timeout: _launchTimeout,
    () async {
      final ProcessResult result = await _runSignTool(<String>[
        'gen-keypair',
        '--seed',
        fakeSeed,
      ]);

      expectRejectedWithoutEcho(result);
      expect('${result.stdout}', isEmpty);
    },
  );

  test(
    '[Negative]: sign-manifest --key with valid base64 that is '
    'not 32 bytes exits 64 and writes no signature',
    timeout: _launchTimeout,
    () async {
      final File signature = File('${tempDir.path}/manifest.json.sig');

      final ProcessResult result = await signManifestWithKey(
        'AAEC',
        signature.path,
      );

      expect(result.exitCode, 64, reason: _describeFailure(result));
      expect('${result.stderr}', contains(_seedRejection));
      expect(signature.existsSync(), isFalse);
    },
  );

  // The pinned keyring never holds this key, so verify-chain trusts the
  // fixtures only when handed it. OpenSSL derives the same key from
  // `testAnchorSeed`, so the literal is not just the tool's own answer.
  const String testAnchorPublicKey =
      'A6EHv/POEL4dcN0Y50vAmWfk1jCbpQ1fHdyGZBJVMbg=';
  const List<String> testAnchorFlags = <String>[
    '--anchor-key',
    testAnchorPublicKey,
    '--anchor-keyid',
    'test-anchor-1',
  ];

  Future<ProcessResult> verifyChain(
    List<String> options, {
    String manifest = '$_committedFixtures/manifest.json',
    String manifestSignature = '$_committedFixtures/manifest.json.sig',
    String delegation = '$_committedFixtures/delegation.json',
  }) => _runSignTool(<String>[
    'verify-chain',
    '--manifest',
    manifest,
    '--manifest-sig',
    manifestSignature,
    '--delegation',
    delegation,
    '--delegation-sig',
    '$delegation.sig',
    ...options,
  ]);

  void expectVerdict(
    ProcessResult result,
    String verdict, {
    required int exitCode,
    String? row,
  }) {
    final String failure = _describeFailure(result);
    expect(
      result.exitCode,
      exitCode,
      reason: row == null ? failure : '$row\n$failure',
    );
    expect('${result.stdout}', 'verdict=$verdict\n', reason: row);
  }

  // The committed `manifest.json.sig` is the test fonts key's, so a delegation
  // that names that key under any namespace completes a chain with the
  // committed manifest.
  Future<File> signedDelegationOfFontsKey({
    required String namespace,
    Duration? expiresIn,
  }) async {
    final String? notAfter = expiresIn == null
        ? null
        : DateTime.now().toUtc().add(expiresIn).toIso8601String();
    final File delegation = File('${tempDir.path}/delegation.json')
      ..writeAsStringSync(
        '{"version":1,"namespaces":{"$namespace":[{"keyId":"test-fonts-1",'
        '"publicKey":"$testFontsPublicKey"}]},'
        '"notAfter":${jsonEncode(notAfter)}}',
      );

    final ProcessResult signed = await signDelegation(
      delegation.path,
      '${delegation.path}.sig',
    );

    expect(signed.exitCode, 0, reason: _describeFailure(signed));
    return delegation;
  }

  test(
    '[Happy]: verify-chain trusts the committed chain under '
    'the test anchor',
    timeout: _launchTimeout,
    () async {
      // sign-and-verify.sh and preflight.sh always pass the namespace.
      final ProcessResult result = await verifyChain(<String>[
        ...testAnchorFlags,
        '--namespace',
        'fonts',
      ]);

      expectVerdict(result, 'trusted', exitCode: 0);
    },
  );

  // The test anchor's seed is public, so a tool that trusted the fixtures
  // unprompted would vouch for a delegation anyone could have signed.
  test(
    '[Negative]: verify-chain without anchor flags checks '
    'against the pinned keyring, which does not trust the test anchor',
    timeout: _launchTimeout,
    () async {
      final ProcessResult result = await verifyChain(<String>[]);

      expectVerdict(result, 'anchorUntrusted', exitCode: 1);
    },
  );

  // sign-and-verify.sh names the offline root with these two flags, and takes
  // a trusted verdict to mean that the chain hangs off that anchor.
  test(
    '[Negative]: verify-chain trusts an explicit anchor only '
    'when its key id and its public key are both the delegation signer\'s',
    timeout: _launchTimeout,
    () async {
      final ProcessResult underAnotherKeyId = await verifyChain(<String>[
        '--anchor-key',
        testAnchorPublicKey,
        '--anchor-keyid',
        'other-anchor',
      ]);
      final ProcessResult underAnotherKey = await verifyChain(<String>[
        '--anchor-key',
        testFontsPublicKey,
        '--anchor-keyid',
        'test-anchor-1',
      ]);

      expectVerdict(underAnotherKeyId, 'anchorUntrusted', exitCode: 1);
      expectVerdict(underAnotherKey, 'delegationInvalid', exitCode: 1);
    },
  );

  test(
    '[Negative]: verify-chain rejects a manifest that differs '
    'from the signed one by a single byte',
    timeout: _launchTimeout,
    () async {
      final Uint8List bytes = File(
        '$_committedFixtures/manifest.json',
      ).readAsBytesSync();
      // The last 'a' is a digit of the item's sha256.
      bytes[bytes.lastIndexOf(0x61)] = 0x62;
      final File manifest = File('${tempDir.path}/manifest.json')
        ..writeAsBytesSync(bytes);

      final ProcessResult result = await verifyChain(
        testAnchorFlags,
        manifest: manifest.path,
      );

      expectVerdict(result, 'signatureInvalid', exitCode: 1);
    },
  );

  test(
    '[Negative]: verify-chain rejects a delegation that '
    'differs from the signed one by a single byte',
    timeout: _launchTimeout,
    () async {
      final Uint8List bytes = File(
        '$_committedFixtures/delegation.json',
      ).readAsBytesSync();
      // The last '1' ends the delegated key's id.
      bytes[bytes.lastIndexOf(0x31)] = 0x32;
      final File delegation = File('${tempDir.path}/delegation.json')
        ..writeAsBytesSync(bytes);
      File(
        '$_committedFixtures/delegation.json.sig',
      ).copySync('${delegation.path}.sig');

      final ProcessResult result = await verifyChain(
        testAnchorFlags,
        delegation: delegation.path,
      );

      expectVerdict(result, 'delegationInvalid', exitCode: 1);
    },
  );

  test(
    '[Negative]: verify-chain rejects a manifest signature '
    'file that is not JSON',
    timeout: _launchTimeout,
    () async {
      final File manifestSignature = File('${tempDir.path}/manifest.json.sig')
        ..writeAsStringSync('not JSON');

      final ProcessResult result = await verifyChain(
        testAnchorFlags,
        manifestSignature: manifestSignature.path,
      );

      expectVerdict(result, 'envelopeMalformed', exitCode: 1);
    },
  );

  test(
    '[Negative]: verify-chain rejects the committed expired '
    'delegation',
    timeout: _launchTimeout,
    () async {
      final ProcessResult result = await verifyChain(
        testAnchorFlags,
        delegation: '$_committedFixtures/delegation_expired.json',
      );

      expectVerdict(result, 'delegationExpired', exitCode: 1);
    },
  );

  // The fixture delegation names a key for fonts only, so the manifest's
  // signature counts for nothing under any other namespace.
  test(
    '[Negative]: verify-chain rejects a manifest under a '
    'namespace its signing key is not delegated for',
    timeout: _launchTimeout,
    () async {
      final ProcessResult result = await verifyChain(<String>[
        ...testAnchorFlags,
        '--namespace',
        'tipJar',
      ]);

      expectVerdict(result, 'signatureInvalid', exitCode: 1);
    },
  );

  test(
    '[Negative]: verify-chain with a namespace name it does '
    'not know exits 64 and prints no verdict',
    timeout: _launchTimeout,
    () async {
      final ProcessResult result = await verifyChain(<String>[
        ...testAnchorFlags,
        '--namespace',
        'font',
      ]);

      expect(result.exitCode, 64, reason: _describeFailure(result));
      expect('${result.stderr}', contains('Unknown namespace: font'));
      expect('${result.stdout}', isEmpty);
    },
  );

  test(
    '[Happy]: verify-chain trusts a chain delegated for tipJar '
    'or dictionary under that namespace, and not under fonts',
    timeout: _launchTimeout,
    () async {
      for (final String namespace in <String>['tipJar', 'dictionary']) {
        final File delegation = await signedDelegationOfFontsKey(
          namespace: namespace,
        );

        final ProcessResult underItsOwn = await verifyChain(<String>[
          ...testAnchorFlags,
          '--namespace',
          namespace,
        ], delegation: delegation.path);
        final ProcessResult underFonts = await verifyChain(<String>[
          ...testAnchorFlags,
          '--namespace',
          'fonts',
        ], delegation: delegation.path);

        expectVerdict(underItsOwn, 'trusted', exitCode: 0, row: namespace);
        expectVerdict(
          underFonts,
          'signatureInvalid',
          exitCode: 1,
          row: '$namespace, verified as fonts',
        );
      }
    },
  );

  test(
    '[Negative]: verify-chain rejects a trusted chain whose '
    'delegation expires inside the validity margin, which is 7 days unless '
    '--min-validity-days sets it',
    timeout: _launchTimeout,
    () async {
      // Three days is two days clear of both margins tried below, so neither
      // the seconds the subprocesses take nor the verifier's five-minute
      // clock-skew allowance can carry it across one.
      final File delegation = await signedDelegationOfFontsKey(
        namespace: 'fonts',
        expiresIn: const Duration(days: 3),
      );

      final ProcessResult underDefaultMargin = await verifyChain(
        testAnchorFlags,
        delegation: delegation.path,
      );
      final ProcessResult underOneDayMargin = await verifyChain(<String>[
        ...testAnchorFlags,
        '--min-validity-days',
        '1',
      ], delegation: delegation.path);

      expectVerdict(underDefaultMargin, 'trusted', exitCode: 1);
      expect(
        '${underDefaultMargin.stderr}',
        allOf(
          contains('EMIT REJECTED'),
          contains('the 7-day minimum validity margin'),
        ),
      );
      expectVerdict(underOneDayMargin, 'trusted', exitCode: 0);
      expect('${underOneDayMargin.stderr}', isNot(contains('EMIT REJECTED')));
    },
  );

  test(
    '[Boundary]: verify-chain accepts a delegation that '
    'expires an hour past the 7-day validity margin and rejects one that '
    'expires an hour inside it',
    timeout: _launchTimeout,
    () async {
      // An hour is far longer than the seconds between stamping notAfter and
      // the tool reading the clock, and far shorter than the day a miscounted
      // margin is off by. The verifier's five-minute clock-skew allowance
      // bears only on whether a delegation has expired, which is a week off.
      final File outlastingTheMargin = await signedDelegationOfFontsKey(
        namespace: 'fonts',
        expiresIn: const Duration(days: 7, hours: 1),
      );
      final ProcessResult accepted = await verifyChain(
        testAnchorFlags,
        delegation: outlastingTheMargin.path,
      );
      final File expiringInsideTheMargin = await signedDelegationOfFontsKey(
        namespace: 'fonts',
        expiresIn: const Duration(days: 6, hours: 23),
      );
      final ProcessResult rejected = await verifyChain(
        testAnchorFlags,
        delegation: expiringInsideTheMargin.path,
      );

      expectVerdict(accepted, 'trusted', exitCode: 0);
      expect('${accepted.stderr}', isNot(contains('EMIT REJECTED')));
      expectVerdict(rejected, 'trusted', exitCode: 1);
      expect('${rejected.stderr}', contains('EMIT REJECTED'));
    },
  );

  // Falling back to the pinned keyring here would answer a different question
  // from the one the operator asked, so no verdict may be printed at all.
  const Map<String, List<String>> loneAnchorFlags = <String, List<String>>{
    '--anchor-key without --anchor-keyid': <String>[
      '--anchor-key',
      testAnchorPublicKey,
    ],
    '--anchor-keyid without --anchor-key': <String>[
      '--anchor-keyid',
      'test-anchor-1',
    ],
  };

  test(
    '[Negative]: verify-chain given only one of the two '
    'anchor flags exits 64 and prints no verdict',
    timeout: _launchTimeout,
    () async {
      for (final MapEntry<String, List<String>> flags
          in loneAnchorFlags.entries) {
        final ProcessResult result = await verifyChain(flags.value);

        final String reason = '${flags.key}\n${_describeFailure(result)}';
        expect(result.exitCode, 64, reason: reason);
        expect(
          '${result.stderr}',
          contains('--anchor-key and --anchor-keyid must be given together'),
          reason: reason,
        );
        expect('${result.stdout}', isEmpty, reason: reason);
      }
    },
  );

  // Bytes 100..131 in base64: the tool's public test fonts seed, which signed
  // the committed `manifest.json.sig`.
  const String testFontsSeed = 'ZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXp7fH1+f4CBgoM=';

  test(
    '[Happy]: sign-manifest --key signs the committed fixture '
    'manifest and prints only where it wrote the signature',
    timeout: _launchTimeout,
    () async {
      final File signature = File('${tempDir.path}/manifest.json.sig');

      final ProcessResult result = await signManifestWithKey(
        testFontsSeed,
        signature.path,
      );

      expect(result.exitCode, 0, reason: _describeFailure(result));
      expect(
        signature.readAsBytesSync(),
        File('$_committedFixtures/manifest.json.sig').readAsBytesSync(),
      );
      expectSignedWithoutEcho(result, outPath: signature.path);
    },
  );

  // sign-and-verify.sh is fed by `printf %s`, which ends without a newline; a
  // seed file or `echo` ends with one. Reading a line from stdin already drops
  // that newline, so only the last row leaves the tool anything to trim.
  const Map<String, String> seedOnStdin = <String, String>{
    'no trailing newline': testFontsSeed,
    'a trailing newline': '$testFontsSeed\n',
    'spaces around it and a CRLF ending': '  $testFontsSeed  \r\n',
  };

  test(
    '[Happy]: sign-manifest --key-stdin signs the committed '
    'fixture manifest whatever whitespace surrounds the seed, and prints only '
    'where it wrote the signature',
    timeout: _launchTimeout,
    () async {
      final File signature = File('${tempDir.path}/manifest.json.sig');

      for (final MapEntry<String, String> seed in seedOnStdin.entries) {
        final ProcessResult result = await signManifestFromStdin(
          utf8.encode(seed.value),
          signature.path,
        );

        final String reason = '${seed.key}\n${_describeFailure(result)}';
        expect(result.exitCode, 0, reason: reason);
        expect(
          signature.readAsBytesSync(),
          File('$_committedFixtures/manifest.json.sig').readAsBytesSync(),
          reason: reason,
        );
        expectSignedWithoutEcho(
          result,
          outPath: signature.path,
          reason: reason,
        );

        // Otherwise the next row could pass on this row's file.
        signature.deleteSync();
      }
    },
  );

  test(
    '[Happy]: gen-keypair --seed prints that seed and its '
    'public key',
    timeout: _launchTimeout,
    () async {
      final ProcessResult result = await _runSignTool(<String>[
        'gen-keypair',
        '--seed',
        testAnchorSeed,
      ]);

      expect(result.exitCode, 0, reason: _describeFailure(result));
      expect(
        '${result.stdout}',
        'seed_b64=$testAnchorSeed\npublic_key_b64=$testAnchorPublicKey\n',
      );
    },
  );

  test(
    '[Happy]: gen-keypair without --seed prints a different '
    'keypair on each run, and the public key printed is its seed\'s own',
    timeout: _launchTimeout,
    () async {
      // 32 bytes in base64 are 43 characters and one '='.
      final RegExp keypairLines = RegExp(
        r'^seed_b64=[A-Za-z0-9+/]{43}=\n'
        r'public_key_b64=[A-Za-z0-9+/]{43}=\n$',
      );

      final List<ProcessResult> runs = <ProcessResult>[
        await _runSignTool(<String>['gen-keypair']),
        await _runSignTool(<String>['gen-keypair']),
      ];

      for (final ProcessResult run in runs) {
        expect(run.exitCode, 0, reason: _describeFailure(run));
        expect('${run.stdout}', matches(keypairLines));
      }
      // Both comparisons below are made outside the matcher, so that a failure
      // prints neither seed.
      final Set<String> seedLines = <String>{
        for (final ProcessResult run in runs) '${run.stdout}'.split('\n').first,
      };
      expect(seedLines.length, 2, reason: 'both runs printed the same seed');

      final ProcessResult fromPrintedSeed = await _runSignTool(<String>[
        'gen-keypair',
        '--seed',
        seedLines.first.substring('seed_b64='.length),
      ]);
      expect(
        '${fromPrintedSeed.stdout}' == '${runs.first.stdout}',
        isTrue,
        reason: 'gen-keypair --seed printed a different pair for that seed',
      );
    },
  );

  test(
    '[Negative]: sign-manifest given both --key and '
    '--key-stdin exits 64 and writes no signature',
    timeout: _launchTimeout,
    () async {
      final File signature = File('${tempDir.path}/manifest.json.sig');

      final ProcessResult result = await _runSignTool(<String>[
        'sign-manifest',
        '--key',
        testFontsSeed,
        '--key-stdin',
        '--key-id',
        'test-fonts-1',
        '--in',
        '$_committedFixtures/manifest.json',
        '--out',
        signature.path,
      ]);

      expect(result.exitCode, 64, reason: _describeFailure(result));
      expect(
        '${result.stderr}',
        contains('either --key-stdin or --key, not both'),
      );
      expect(signature.existsSync(), isFalse);
    },
  );

  const Map<String, String> messageByMissingFlag = <String, String>{
    '--key': 'Missing signing seed: pass --key-stdin or --key <seedB64>.',
    '--key-id': 'Missing required argument: --key-id',
    '--in': 'Missing required argument: --in',
    '--out': 'Missing required argument: --out',
  };

  test(
    '[Negative]: sign-manifest without one of its arguments '
    'exits 64, names the missing flag and writes no signature',
    timeout: _launchTimeout,
    () async {
      final List<String> complete = <String>[
        'sign-manifest',
        '--key',
        testFontsSeed,
        '--key-id',
        'test-fonts-1',
        '--in',
        '$_committedFixtures/manifest.json',
        '--out',
        '${tempDir.path}/manifest.json.sig',
      ];

      for (final MapEntry<String, String> missing
          in messageByMissingFlag.entries) {
        final int flagIndex = complete.indexOf(missing.key);
        final ProcessResult result = await _runSignTool(<String>[
          ...complete.sublist(0, flagIndex),
          ...complete.sublist(flagIndex + 2),
        ]);

        final String reason = '${missing.key}\n${_describeFailure(result)}';
        expect(result.exitCode, 64, reason: reason);
        expect('${result.stderr}', contains(missing.value), reason: reason);
        expect(tempDir.listSync(), isEmpty, reason: reason);
      }
    },
  );

  const Map<String, List<String>> unusableCommandLines = <String, List<String>>{
    'an unknown command': <String>['publish'],
    'no arguments': <String>[],
  };

  test(
    '[Negative]: a command line that names no known command '
    'exits 64 and prints the usage on stderr',
    timeout: _launchTimeout,
    () async {
      for (final MapEntry<String, List<String>> commandLine
          in unusableCommandLines.entries) {
        final ProcessResult result = await _runSignTool(commandLine.value);

        final String reason = '${commandLine.key}\n${_describeFailure(result)}';
        expect(result.exitCode, 64, reason: reason);
        expect(
          '${result.stderr}',
          contains('asset signing CLI'),
          reason: reason,
        );
        expect('${result.stdout}', isEmpty, reason: reason);
      }
    },
  );
}
