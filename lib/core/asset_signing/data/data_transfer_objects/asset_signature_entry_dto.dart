import 'package:freezed_annotation/freezed_annotation.dart';

part 'asset_signature_entry_dto.freezed.dart';
part 'asset_signature_entry_dto.g.dart';

/// One signature inside a `.sig` envelope: a base64 Ed25519 [signature]
/// tagged with the [keyId] of the key that produced it, so the verifier
/// knows which key to check it against.
@freezed
abstract class AssetSignatureEntryDto with _$AssetSignatureEntryDto {
  const factory AssetSignatureEntryDto({
    required String keyId,
    required String signature,
  }) = _AssetSignatureEntryDto;

  factory AssetSignatureEntryDto.fromJson(Map<String, dynamic> json) =>
      _$AssetSignatureEntryDtoFromJson(json);
}
