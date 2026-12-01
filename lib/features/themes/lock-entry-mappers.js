// ---------------------------------------------------------------------------
// Lock entry mappers — the shape of a theme entry in pureadmin.lock.json.
// ---------------------------------------------------------------------------

// source: 'remote' for registry themes, or the declared local path.
function toLockEntry({ version, contentSha = null, source }) {
  return {
    version,
    content_sha: contentSha,
    fetched_at: new Date().toISOString(),
    source,
  };
}

module.exports = { toLockEntry };
