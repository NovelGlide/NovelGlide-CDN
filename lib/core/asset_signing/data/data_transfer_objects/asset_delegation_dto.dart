import 'dart:convert';

import 'package:freezed_annotation/freezed_annotation.dart';
import 'package:novel_glide/core/asset_signing/data/data_transfer_objects/app_asset_delegation_namespace_converter.dart';
import 'package:novel_glide/core/asset_signing/data/data_transfer_objects/asset_delegation_key_dto.dart';
import 'package:novel_glide/core/asset_signing/domain/entities/asset_delegation.dart';
import 'package:novel_glide/core/asset_signing/domain/entities/asset_namespace.dart';
import 'package:novel_glide/core/asset_signing/domain/entities/asset_signing_key.dart';

part 'asset_delegation_dto.freezed.dart';
part 'asset_delegation_dto.g.dart';

/// The on-disk shape of a delegation document — the anchor-signed grant of
/// signing keys, grouped by namespace ([AppAssetDelegationNamespaceConverter]
/// says how a namespace this build does not know is handled), with an
/// optional ISO-8601 [notAfter] expiry.
@freezed
// `checked` makes the generated `fromJson` rethrow whatever decoding throws —
// a failed cast, a converter's or a key entry's error, `Error`s included — as
// `CheckedFromJsonException`, the type the verifier maps to a verdict. A bug
// in a converter therefore reads as a malformed document too.
//
// The class declares its own constructor and fields because the flag has no
// other home: from a factory-form class freezed reads `@JsonSerializable`
// only off the factory constructor, and json_annotation allows it on a class
// alone (`invalid_annotation_target`).
@JsonSerializable(checked: true)
class AssetDelegationDto with _$AssetDelegationDto {
  const AssetDelegationDto({
    this.version = 1,
    this.namespaces = const <AssetNamespace, List<AssetDelegationKeyDto>>{},
    this.notAfter,
  });

  factory AssetDelegationDto.fromJson(Map<String, dynamic> json) =>
      _$AssetDelegationDtoFromJson(json);

  @override
  final int version;

  @override
  @AppAssetDelegationNamespaceConverter()
  final Map<AssetNamespace, List<AssetDelegationKeyDto>> namespaces;

  @override
  final DateTime? notAfter;

  Map<String, dynamic> toJson() => _$AssetDelegationDtoToJson(this);

  /// Maps to the domain [AssetDelegation]. May throw [FormatException] on a
  /// malformed base64 key — the verifier calls this only after the delegation
  /// bytes' anchor signature has validated, and maps such a (validly-signed
  /// but malformed) producer error to a conclusive verdict. (`notAfter` is
  /// parsed by json_serializable into the `DateTime?` field at `fromJson`
  /// time.)
  AssetDelegation toDomain() => AssetDelegation(
    version: version,
    keys: <AssetSigningKey>[
      for (final MapEntry<AssetNamespace, List<AssetDelegationKeyDto>> group
          in namespaces.entries)
        for (final AssetDelegationKeyDto key in group.value)
          AssetSigningKey(
            keyId: key.keyId,
            publicKey: base64.decode(key.publicKey),
            namespace: group.key,
          ),
    ],
    notAfter: notAfter,
  );
}
