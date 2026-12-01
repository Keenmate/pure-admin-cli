// ---------------------------------------------------------------------------
// Template checksums provider — per-file sha256 of a template's files, in the
// shape template.json stores. Mirrors pure-admin-io's server-side verifier and
// pure-admin-templates' scripts/update-checksums.js. Without fresh checksums
// the server rejects uploads when any file in template/ or pages/ has been
// edited since the last manual checksum refresh.
// ---------------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { sha256File, sha256String } = require('../../shared/helpers/hashing-helpers');
const { getFiles } = require('../../shared/providers/files-provider');

const METADATA_FIELDS = ['id', 'name', 'version', 'description', 'content', 'author', 'license', 'tags'];

// Walk a directory tree, returning a flat list of files with their paths
// relative to the walk root. Returning files only — never directory entries —
// matches the server's integrity model, which declares shas per-file and
// rejects the bare directory entries that archiver's .directory() helper
// would otherwise add to the zip.
function getFileHashes(dir) {
  const out = {};
  for (const file of getFiles(dir)) out[file.relativePath] = sha256File(file.path);
  return out;
}

function computeTemplateChecksums(templateDir, manifest) {
  const checksums = {};
  const templateSubdir = path.join(templateDir, 'template');
  if (fs.existsSync(templateSubdir)) checksums.files = getFileHashes(templateSubdir);
  const pagesDir = path.join(templateDir, 'pages');
  if (fs.existsSync(pagesDir)) checksums.pages = getFileHashes(pagesDir);
  const helperPath = path.join(templateDir, 'template.helper.js');
  if (fs.existsSync(helperPath)) checksums.helper = sha256File(helperPath);

  const metadata = {};
  for (const key of [...METADATA_FIELDS].sort()) {
    if (manifest[key] !== undefined) metadata[key] = manifest[key];
  }
  checksums.metadata = sha256String(JSON.stringify(metadata));

  const allHashes = [
    ...Object.entries(checksums.files || {}).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `files:${k}:${v}`),
    ...Object.entries(checksums.pages || {}).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `pages:${k}:${v}`),
    ...(checksums.helper ? [`helper:${checksums.helper}`] : []),
    ...(checksums.metadata ? [`metadata:${checksums.metadata}`] : []),
  ];
  checksums.summary = sha256String(allHashes.join('\n'));
  return checksums;
}

module.exports = { getFileHashes, computeTemplateChecksums };
