// The font subsets take their characters from one committed file per UI
// language, a snapshot of that language's strings. The build must read these
// files and nothing outside the repository.

import 'dart:io';

import 'package:test/test.dart';

const String _charsetDir = 'tool/fonts/ui-charset';
const List<String> _locales = <String>['en', 'ja', 'zh', 'zh_Hans', 'zh_Hant'];

List<int> _codePoints(String locale) =>
    File('$_charsetDir/$locale.txt').readAsStringSync().runes.toList();

void main() {
  test('the charset directory holds exactly the five locale files', () {
    final List<String> names =
        Directory(_charsetDir)
            .listSync()
            .map(
              (FileSystemEntity entity) => entity.uri.pathSegments
                  .where((String segment) => segment.isNotEmpty)
                  .last,
            )
            .toList()
          ..sort();

    expect(names, <String>[for (final String l in _locales) '$l.txt']..sort());
  });

  for (final String locale in _locales) {
    test('$locale.txt is sorted by code point without duplicates', () {
      final List<int> runes = _codePoints(locale);

      expect(runes, isNotEmpty);
      for (int i = 1; i < runes.length; i++) {
        expect(
          runes[i],
          greaterThan(runes[i - 1]),
          reason:
              'U+${runes[i].toRadixString(16).toUpperCase()} at index $i '
              'does not follow U+'
              '${runes[i - 1].toRadixString(16).toUpperCase()}',
        );
      }
    });

    test('$locale.txt keeps the space and the line feed', () {
      final List<int> runes = _codePoints(locale);

      expect(runes, contains(0x20));
      expect(runes, contains(0x0A));
    });
  }

  test('build_fonts.sh no longer reads any string resources outside '
      'the repository', () {
    final String script = File('tool/fonts/build_fonts.sh').readAsStringSync();

    expect(script, isNot(contains('.arb')));
    expect(script, isNot(contains(r'$I18N')));
    expect(script, isNot(contains(r'${I18N')));
    expect(script, contains('ui-charset'));
  });
}
