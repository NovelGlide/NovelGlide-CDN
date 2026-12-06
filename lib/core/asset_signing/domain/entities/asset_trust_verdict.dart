/// The outcome of verifying a signed asset's anchor → delegation →
/// manifest trust chain. Every value except [trusted] is a *conclusive*
/// failure — the asset was reachable but did not validate, so the caller
/// must hard fail-closed (it must NOT fall back to a locally-cached copy).
///
/// Transient conditions (offline, mid-fetch network drop) are deliberately
/// NOT in this enum — they never reach the verifier.
enum AssetTrustVerdict {
  /// The whole chain validated — the bytes are authentic and fresh.
  trusted,

  /// The manifest signature did not validate against any delegated key for
  /// its namespace (wrong/forged signature, or wrong-length signature).
  signatureInvalid,

  /// The delegation was signed by a pinned anchor, but the delegation
  /// signature itself did not validate, the delegation payload was
  /// structurally malformed behind a valid anchor signature, or its schema
  /// version exceeds what this build understands (a too-new delegation is
  /// rejected, never trusted with unseen fields stripped).
  delegationInvalid,

  /// The delegation's `notAfter` has passed (clock-skew-adjusted).
  delegationExpired,

  /// The delegation signature claimed a key id that is not one of the
  /// pinned anchors — the chain does not root in trust at all.
  anchorUntrusted,

  /// A `.sig` envelope could not be parsed (malformed JSON, valid JSON of the
  /// wrong shape, bad base64).
  envelopeMalformed,

  /// The manifest's `generation` counter is below the persisted
  /// per-namespace high-water mark — a replay of an older, once-valid
  /// manifest. Set by a consumer's fetch path after the chain verifies, not
  /// by the verifier itself.
  staleGeneration,
}
