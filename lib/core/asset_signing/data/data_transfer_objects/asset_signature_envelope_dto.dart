import 'package:freezed_annotation/freezed_annotation.dart';
import 'package:novel_glide/core/asset_signing/data/data_transfer_objects/asset_signature_entry_dto.dart';

part 'asset_signature_envelope_dto.freezed.dart';
part 'asset_signature_envelope_dto.g.dart';

/// The on-disk shape of a `.sig` file: a list of [AssetSignatureEntryDto]
/// (one normally, two during a key-rotation overlap so an old and a new key
/// both sign — the verifier accepts the manifest if *any* entry validates).
@freezed
// `checked` makes the generated `fromJson` rethrow whatever decoding throws —
// a failed cast, a signature entry's included — as
// `CheckedFromJsonException`, the type the verifier maps to a verdict.
//
// The class declares its own constructor and fields because the flag has no
// other home: from a factory-form class freezed reads `@JsonSerializable`
// only off the factory constructor, and json_annotation allows it on a class
// alone (`invalid_annotation_target`).
@JsonSerializable(checked: true)
class AssetSignatureEnvelopeDto with _$AssetSignatureEnvelopeDto {
  const AssetSignatureEnvelopeDto({
    this.signatures = const <AssetSignatureEntryDto>[],
  });

  factory AssetSignatureEnvelopeDto.fromJson(Map<String, dynamic> json) =>
      _$AssetSignatureEnvelopeDtoFromJson(json);

  @override
  final List<AssetSignatureEntryDto> signatures;

  Map<String, dynamic> toJson() => _$AssetSignatureEnvelopeDtoToJson(this);
}
