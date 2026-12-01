// ---------------------------------------------------------------------------
// Themes provider — the pureadmin.io theme registry API.
// ---------------------------------------------------------------------------
const { fetchJson, downloadFile } = require('../../shared/providers/http-provider');

// Every theme in the registry: [{ slug, name, latest, ... }].
async function getThemes() {
  const result = await fetchJson('/api/themes');
  return result.themes;
}

function buildCoreVersionQuery(coreVersion) {
  return coreVersion ? `?core_version=${encodeURIComponent(coreVersion)}` : '';
}

// The latest release of a theme: { name, version, contentSha }. Filters by
// core_version when given, so the API returns a theme version compatible
// with the project's pure-admin-core.
async function getThemeRelease(slug, coreVersion) {
  const url = `/api/themes/${encodeURIComponent(slug)}` + buildCoreVersionQuery(coreVersion);
  const result = await fetchJson(url);
  if (!result || !result.theme) throw new Error(`API returned no theme entry for ${slug}`);
  return {
    name: result.theme.name,
    version: result.theme.latest,
    contentSha: result.theme.content_sha || null,
  };
}

// Download a theme package ZIP (a specific version, or the latest) to zipPath.
async function downloadThemeZip(slug, version, zipPath) {
  const versionParam = version ? `?version=${encodeURIComponent(version)}` : '';
  await downloadFile(`/api/themes/${encodeURIComponent(slug)}/download${versionParam}`, zipPath);
}

module.exports = { getThemes, buildCoreVersionQuery, getThemeRelease, downloadThemeZip };
