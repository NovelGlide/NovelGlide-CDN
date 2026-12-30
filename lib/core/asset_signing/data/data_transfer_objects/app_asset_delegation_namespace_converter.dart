import 'package:freezed_annotation/freezed_annotation.dart';
import 'package:novel_glide/core/asset_signing/data/data_transfer_objects/asset_delegation_key_dto.dart';
import 'package:novel_glide/core/asset_signing/domain/entities/asset_namespace.dart';

/// A signed delegation document's signing keys, grouped on the asset CDN
/// under each [AssetNamespace]'s name.
///
/// The CDN's signing tooling writes these names, so a code here changes only
/// together with every delegation already published.
class AppAssetDelegationNamespaceConverter
    implements
        JsonConverter<
          Map<AssetNamespace, List<AssetDelegationKeyDto>>,
          Map<String, dynamic>
        > {
  const AppAssetDelegationNamespaceConverter();

  /// The name a delegation uses for [value].
  String encode(AssetNamespace value) => switch (value) {
    AssetNamespace.fonts => 'fonts',
    AssetNamespace.dictionary => 'dictionary',
    AssetNamespace.reading => 'reading',
  };

  /// The member a delegation names [code], or `null` when no member owns it —
  /// typically a namespace added on the CDN after this build shipped.
  AssetNamespace? decode(String code) {
    for (final AssetNamespace value in AssetNamespace.values) {
      if (encode(value) == code) {
        return value;
      }
    }
    return null;
  }

  /// Every group is decoded, an unknown namespace's too, so a malformed group
  /// fails the document whichever namespace it sits under. The keys under a
  /// namespace this build does not know are then left out: they authorize
  /// nothing here, and refusing the whole delegation would fail every asset
  /// an older build still verifies the day the CDN adds a namespace.
  @override
  Map<AssetNamespace, List<AssetDelegationKeyDto>> fromJson(
    Map<String, dynamic> json,
  ) {
    final Map<AssetNamespace, List<AssetDelegationKeyDto>> groups =
        <AssetNamespace, List<AssetDelegationKeyDto>>{};
    for (final MapEntry<String, dynamic> entry in json.entries) {
      final List<AssetDelegationKeyDto> keys = <AssetDelegationKeyDto>[
        for (final dynamic key in entry.value as List<dynamic>)
          AssetDelegationKeyDto.fromJson(key as Map<String, dynamic>),
      ];
      final AssetNamespace? namespace = decode(entry.key);
      if (namespace != null) {
        groups[namespace] = keys;
      }
    }
    return groups;
  }

  @override
  Map<String, dynamic> toJson(
    Map<AssetNamespace, List<AssetDelegationKeyDto>> object,
  ) => <String, dynamic>{
    for (final MapEntry<AssetNamespace, List<AssetDelegationKeyDto>> entry
        in object.entries)
      encode(entry.key): <Map<String, dynamic>>[
        for (final AssetDelegationKeyDto key in entry.value) key.toJson(),
      ],
  };
}
