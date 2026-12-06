import 'package:freezed_annotation/freezed_annotation.dart';

part 'asset_delegation_key_dto.freezed.dart';
part 'asset_delegation_key_dto.g.dart';

/// One delegated signing key in a delegation document: a base64 Ed25519
/// [publicKey] and the [keyId] that tags it.
@freezed
abstract class AssetDelegationKeyDto with _$AssetDelegationKeyDto {
  const factory AssetDelegationKeyDto({
    required String keyId,
    required String publicKey,
  }) = _AssetDelegationKeyDto;

  factory AssetDelegationKeyDto.fromJson(Map<String, dynamic> json) =>
      _$AssetDelegationKeyDtoFromJson(json);
}
