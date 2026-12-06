/// The category of signed asset a delegation authorizes signing keys for.
///
/// Namespace isolation is a trust boundary: a delegation groups its
/// signing keys per namespace, and the verifier accepts a manifest
/// signature only from a key delegated for *that manifest's* namespace —
/// a `fonts` key can never validate a non-`fonts` manifest. `fonts` is the
/// first consumer; `tipJar` (the remote tip-jar tier catalog) is the
/// second; `dictionary` (the downloadable multilingual dictionary packs)
/// is the third.
enum AssetNamespace { fonts, tipJar, dictionary }
