/// The category of signed asset a delegation authorizes signing keys for.
///
/// Namespace isolation is a trust boundary: a delegation groups its
/// signing keys per namespace, and the verifier accepts a manifest
/// signature only from a key delegated for *that manifest's* namespace —
/// a `fonts` key can never validate a non-`fonts` manifest. `fonts` is the
/// first consumer; `dictionary` (the downloadable multilingual dictionary
/// packs) is the second, and `reading` (the readings drawn over a Chinese book)
/// the third. No manifest of `reading` is signed.
enum AssetNamespace { fonts, dictionary, reading }
