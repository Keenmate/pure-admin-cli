// ---------------------------------------------------------------------------
// Version helpers — compare and normalize version strings. Pure functions.
// ---------------------------------------------------------------------------

// Compare two semver-ish strings. Returns -1 if a<b, 0 if equal, 1 if a>b.
//
// Wildcard segments: an explicit `x` or `*` at position N matches any value
// at position N. So `compareVersions("1.2.5", "1.2.x") === 0` (within range),
// but `compareVersions("1.3.0", "1.2.x") === 1` (major.minor still compares).
// Lets the server advertise `max_compat: "1.2.x"` once and accept any 1.2.*
// CLI without per-patch config bumps.
//
// Also tolerates "1.2.0-rc1" by stripping the prerelease — the version-check
// is a coarse upgrade nudge, not a strict semver gate.
function compareVersions(a, b) {
  const norm = v => String(v || '0').split('-')[0]
    .split('.').map(p => (p === 'x' || p === '*') ? 'x' : (parseInt(p, 10) || 0));
  const pa = norm(a);
  const pb = norm(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i];
    const y = pb[i];
    // Wildcard on either side → segments from here are unconstrained, treat
    // as equal. Callers use `>=` / `>` / `<` so returning 0 here gives the
    // right semantics (e.g. CLI 1.2.5 vs max_compat "1.2.x" → not "newer
    // than max-compat").
    if (x === 'x' || y === 'x') return 0;
    const xn = x ?? 0;
    const yn = y ?? 0;
    if (xn < yn) return -1;
    if (xn > yn) return 1;
  }
  return 0;
}

// Strip semver range prefixes to a concrete version. We don't try to resolve
// the range (that's the API's job once we send a concrete number); we just
// hand back a sensible lower-bound that the API can match themes against.
//
// Handles: "^2.5.0", "~2.5.0", ">=2.5.0", ">2.5.0", "=2.5.0", "2.5.0",
//          "2.5.x", "2.x", "*". Bails (returns null) on tags ("latest",
//          "next") and non-registry specifiers ("file:", "github:", "git+").
function stripRangePrefix(range) {
  if (typeof range !== 'string') return null;
  const trimmed = range.trim();
  if (!trimmed) return null;

  // Non-registry specifiers are not version ranges at all.
  if (/^(file:|link:|github:|git\+|https?:|workspace:)/i.test(trimmed)) return null;

  // Strip the well-known range operators. We don't care about the upper end
  // of a range like ">=1.0.0 <2.0.0" — for our use case (filter compatible
  // themes) the lower bound is the right signal.
  const m = trimmed.match(/^[\^~><=\s]*([0-9][^\s<>=]*)/);
  if (!m) return null;

  const version = m[1];
  // "x"/"*" wildcards: replace with 0 so the API gets a concrete number.
  // (e.g. "2.x" → "2.0", "2.5.x" → "2.5.0".) Some callers may want to skip
  // the filter entirely instead — they can check `version` for ".0" tails
  // if needed; we don't.
  return version.replace(/\.[xX*]/g, '.0').replace(/^[xX*]$/, '0');
}

module.exports = { compareVersions, stripRangePrefix };
