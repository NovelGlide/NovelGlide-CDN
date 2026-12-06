// The generated products are built on demand and never committed, so the
// ignore file has to catch every one of them, or a stray `git add` takes them
// into the first commit of a public repository.

import 'dart:io';

import 'package:test/test.dart';

bool _isIgnored(String path) {
  final ProcessResult result = Process.runSync('git', <String>[
    'check-ignore',
    '--quiet',
    '--',
    path,
  ]);
  if (result.exitCode > 1) {
    fail('git check-ignore failed on $path: ${result.stderr}');
  }
  return result.exitCode == 0;
}

void main() {
  test('the two reading-map files are ignored wherever they land', () {
    expect(_isIgnored('taiwan_reading_map.txt'), isTrue);
    expect(_isIgnored('zhuyin_reading_map.txt'), isTrue);
    expect(_isIgnored('out/taiwan_reading_map.txt'), isTrue);
    expect(
      _isIgnored('tool/dictionary/reading-map/zhuyin_reading_map.txt'),
      isTrue,
    );
  });

  test('the font build output is ignored', () {
    expect(_isIgnored('tool/fonts/dist/zen-maru-400.abc.ttf'), isTrue);
    expect(_isIgnored('tool/fonts/dist/manifest.json'), isTrue);
  });

  test('the dictionary pack outputs are ignored', () {
    expect(_isIgnored('.build/dictionary/dist/en-zh.json'), isTrue);
    expect(_isIgnored('tool/dictionary/dist/en-zh.json'), isTrue);
  });

  test('generated Dart and installed Node modules are ignored', () {
    expect(
      _isIgnored(
        'lib/core/asset_signing/data/data_transfer_objects/'
        'asset_delegation_dto.g.dart',
      ),
      isTrue,
    );
    expect(
      _isIgnored(
        'lib/core/asset_signing/data/data_transfer_objects/'
        'asset_delegation_dto.freezed.dart',
      ),
      isTrue,
    );
    expect(
      _isIgnored('tool/dictionary/node_modules/pinyin-pro/index.js'),
      isTrue,
    );
    expect(_isIgnored('node_modules/x/index.js'), isTrue);
  });

  test('committed sources are not ignored', () {
    expect(_isIgnored('tool/fonts/build_fonts.sh'), isFalse);
    expect(_isIgnored('tool/fonts/ui-charset/en.txt'), isFalse);
    expect(_isIgnored('tool/asset_signing/fixtures/delegation.json'), isFalse);
  });
}
