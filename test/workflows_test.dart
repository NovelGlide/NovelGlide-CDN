// Static checks on the workflow files: what triggers a publish, in what order
// a publish verifies and uploads, and where the secrets may be read. They
// parse the YAML only; nothing here runs a workflow.

import 'dart:convert';
import 'dart:io';

import 'package:test/test.dart';
import 'package:yaml/yaml.dart';

const String _workflowDir = '.github/workflows';
const List<String> _publishFiles = <String>[
  'publish-content.yml',
  'publish-fonts.yml',
  'publish-dictionary.yml',
  'publish-library.yml',
  'deploy-library-worker.yml',
  'deploy-dictionary-worker.yml',
  'deploy-fonts-worker.yml',
];
const String _environmentName = 'cdn-publish';
const List<String> _secretNames = <String>[
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
  'R2_ACCOUNT_ID',
  'R2_BUCKET',
  'CF_ZONE_ID',
  'CF_PURGE_TOKEN',
  'DICTIONARY_BUCKET',
  'DICTIONARY_HOST',
  'DICTIONARY_R2_ACCESS_KEY_ID',
  'DICTIONARY_R2_SECRET_ACCESS_KEY',
  'DICTIONARY_CF_WORKER_TOKEN',
  'FONTS_BUCKET',
  'FONTS_HOST',
  'FONTS_R2_ACCESS_KEY_ID',
  'FONTS_R2_SECRET_ACCESS_KEY',
  'FONTS_CF_WORKER_TOKEN',
];

final RegExp _uploadCommand = RegExp(r'aws\s+s3\s+(cp|sync|mv)\b');
final RegExp _r2SecretReference = RegExp(r'secrets\.R2_\w+');

Object? _plain(Object? node) {
  if (node is YamlMap) {
    return <String, Object?>{
      for (final MapEntry<dynamic, dynamic> e in node.entries)
        '${e.key}': _plain(e.value),
    };
  }
  if (node is YamlList) {
    return <Object?>[for (final Object? item in node) _plain(item)];
  }
  return node;
}

Map<String, Object?> _load(String name) {
  final Object? doc = _plain(
    loadYaml(File('$_workflowDir/$name').readAsStringSync()),
  );
  return doc! as Map<String, Object?>;
}

Map<String, Object?> _jobs(Map<String, Object?> workflow) =>
    (workflow['jobs']! as Map<String, Object?>).map(
      (String key, Object? value) =>
          MapEntry<String, Object?>(key, value as Map<String, Object?>),
    );

List<Map<String, Object?>> _steps(Map<String, Object?> job) =>
    ((job['steps'] as List<Object?>?) ?? const <Object?>[])
        .cast<Map<String, Object?>>();

String _text(Object? node) => jsonEncode(node);

String? _environmentOf(Map<String, Object?> job) {
  final Object? environment = job['environment'];
  if (environment is String) return environment;
  if (environment is Map<String, Object?>) return '${environment['name']}';
  return null;
}

bool _isUpload(Map<String, Object?> step) =>
    _uploadCommand.hasMatch('${step['run'] ?? ''}');

bool _isDelegationCheck(Map<String, Object?> step) => RegExp(
  r'dart\s+test\s+test/trust_delegation_test\.dart',
).hasMatch('${step['run'] ?? ''}');

bool _usesR2Secret(Map<String, Object?> step) =>
    _isUpload(step) || _r2SecretReference.hasMatch(_text(step));

void main() {
  group('publish workflows', () {
    for (final String file in _publishFiles) {
      test('$file runs only on a push to main or a manual dispatch', () {
        final Map<String, Object?> workflow = _load(file);
        final Map<String, Object?> triggers =
            workflow['on']! as Map<String, Object?>;

        expect(
          <String>{'push', 'workflow_dispatch'}.containsAll(triggers.keys),
          isTrue,
          reason:
              'only push and workflow_dispatch, in particular no '
              'pull_request_target; found ${triggers.keys}',
        );
        expect(triggers.keys, contains('workflow_dispatch'));
        if (triggers.containsKey('push')) {
          final Map<String, Object?> push =
              triggers['push']! as Map<String, Object?>;
          expect(push['branches'], <Object?>['main']);
          expect(push.containsKey('tags'), isFalse);
        }
      });

      test('publish-content.yml still publishes on a push to main', () {
        final Map<String, Object?> triggers =
            _load('publish-content.yml')['on']! as Map<String, Object?>;

        expect(triggers.keys, contains('push'));
      });

      test('$file does not name pull_request_target anywhere', () {
        expect(
          File('$_workflowDir/$file').readAsStringSync(),
          isNot(contains('pull_request_target')),
        );
      });
    }

    test('publish-content checks the delegation before any upload', () {
      final Map<String, Object?> job =
          _jobs(_load('publish-content.yml')).values.first!
              as Map<String, Object?>;
      final List<Map<String, Object?>> steps = _steps(job);

      final int check = steps.indexWhere(_isDelegationCheck);
      final int firstUpload = steps.indexWhere(_isUpload);

      expect(check, isNonNegative, reason: 'a delegation check step exists');
      expect(firstUpload, isNonNegative, reason: 'an upload step exists');
      expect(
        check,
        lessThan(firstUpload),
        reason:
            'step "${steps[firstUpload]['name']}" uploads before the '
            'delegation check step "${steps[check]['name']}"',
      );
    });

    test('no step that uploads or uses an R2 secret precedes the '
        'delegation check in publish-content', () {
      final Map<String, Object?> job =
          _jobs(_load('publish-content.yml')).values.first!
              as Map<String, Object?>;
      final List<Map<String, Object?>> steps = _steps(job);
      final int check = steps.indexWhere(_isDelegationCheck);

      expect(check, isNonNegative);
      final List<Object?> early = <Object?>[
        for (final Map<String, Object?> step in steps.take(check))
          if (_usesR2Secret(step)) step['name'],
      ];
      expect(early, isEmpty);
    });

    test('the delegation check itself neither uploads nor reads an R2 '
        'secret', () {
      final Map<String, Object?> job =
          _jobs(_load('publish-content.yml')).values.first!
              as Map<String, Object?>;
      final Map<String, Object?> check = _steps(
        job,
      ).firstWhere(_isDelegationCheck);

      expect(_usesR2Secret(check), isFalse);
    });

    test('nothing uploads ahead of the delegation check, which reads no '
        'secret', () {
      final Map<String, Object?> job =
          _jobs(_load('publish-content.yml')).values.first!
              as Map<String, Object?>;
      final List<Map<String, Object?>> steps = _steps(job);
      final int check = steps.indexWhere(_isDelegationCheck);

      expect(check, isNonNegative);
      for (final Map<String, Object?> step in steps.take(check)) {
        expect(
          _isUpload(step),
          isFalse,
          reason: '"${step['name']}" uploads ahead of the delegation check',
        );
      }
      expect(_text(steps[check]), isNot(contains('secrets.')));
    });

    for (final String file in _publishFiles) {
      test('$file reads secrets only in jobs bound to the '
          '$_environmentName environment, never at the top level', () {
        final Map<String, Object?> workflow = _load(file);

        for (final String key in workflow.keys) {
          if (key == 'jobs') continue;
          expect(
            _text(workflow[key]),
            isNot(contains('secrets')),
            reason: 'top-level "$key" mentions a secret',
          );
        }
        for (final MapEntry<String, Object?> job in _jobs(workflow).entries) {
          final Map<String, Object?> body = job.value! as Map<String, Object?>;
          if (_text(body).contains('secrets.')) {
            expect(
              _environmentOf(body),
              _environmentName,
              reason: 'job "${job.key}" reads a secret without the environment',
            );
          }
        }
      });
    }

    test('every listed secret is read, by name, in the publish '
        'workflows together', () {
      final String all = _publishFiles
          .map((String f) => File('$_workflowDir/$f').readAsStringSync())
          .join('\n');

      for (final String name in _secretNames) {
        expect(all, contains('secrets.$name'));
      }
    });

    test('no publish workflow installs Flutter or runs a Flutter '
        'command', () {
      for (final String file in _publishFiles) {
        expect(_flutterSteps(_load(file)), isEmpty, reason: file);
      }
    });
  });

  group('ci.yml', () {
    Map<String, Object?> loadCi() => _load('ci.yml');

    String allRuns() => <String>[
      for (final Object? job in _jobs(loadCi()).values)
        for (final Map<String, Object?> step in _steps(
          job! as Map<String, Object?>,
        ))
          '${step['run'] ?? ''}',
    ].join('\n');

    test('runs on pull requests and on pushes, never on '
        'pull_request_target', () {
      final Map<String, Object?> triggers =
          loadCi()['on']! as Map<String, Object?>;

      expect(triggers.keys, containsAll(<String>['pull_request', 'push']));
      expect(triggers.keys, isNot(contains('pull_request_target')));
    });

    test('reads no secret and binds no environment', () {
      expect(
        File('$_workflowDir/ci.yml').readAsStringSync(),
        isNot(contains('secrets')),
      );
      for (final Object? job in _jobs(loadCi()).values) {
        expect(_environmentOf(job! as Map<String, Object?>), isNull);
      }
    });

    test('runs the key guard, the signing tool tests and the '
        'reading-map generator tests', () {
      final String runs = allRuns();

      expect(runs, contains('check-keys-untracked.sh'));
      // A bare `dart test` runs only test/, so both directories must be named.
      final List<List<String>> dartTests = <List<String>>[
        for (final String line in runs.split('\n'))
          if (RegExp(r'\bdart\s+test\b').hasMatch(line))
            line.trim().split(RegExp(r'\s+')),
      ];
      expect(dartTests, isNotEmpty, reason: 'a dart test step exists');
      for (final String path in <String>['test', 'tool/asset_signing/test']) {
        expect(
          dartTests.any(
            (List<String> args) => args
                .map((String a) => a.replaceAll(RegExp(r'/$'), ''))
                .contains(path),
          ),
          isTrue,
          reason:
              'no dart test invocation names $path; a bare dart test runs '
              'only test/ and skips the signing tool tests',
        );
      }
      // `node --test` alone finds no files here; the glob must name them.
      expect(
        RegExp(r'node\s+--test\s+\S*reading-map/test/').hasMatch(runs),
        isTrue,
        reason: 'node --test names no reading-map test files',
      );
    });

    test('installs no Flutter and runs no Flutter command', () {
      expect(_flutterSteps(loadCi()), isEmpty);
    });
  });
}

List<Object?> _flutterSteps(Map<String, Object?> workflow) => <Object?>[
  for (final Object? job in _jobs(workflow).values)
    for (final Map<String, Object?> step in _steps(
      job! as Map<String, Object?>,
    ))
      if ('${step['uses'] ?? ''}'.contains('flutter') ||
          RegExp(r'(^|\s)flutter(\s|$)').hasMatch('${step['run'] ?? ''}'))
        step['name'] ?? step['uses'] ?? step['run'],
];
