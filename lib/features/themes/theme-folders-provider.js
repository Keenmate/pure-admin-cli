// ---------------------------------------------------------------------------
// Theme folders provider — the installed theme folders in a project
// (<projectRoot>/<themesDir>/<slug>).
// ---------------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { mkdir, removeDir, copyDirSync, readJsonFile } = require('../../shared/providers/files-provider');

function getThemeFolder(projectRoot, themesDir, slug) {
  return path.join(projectRoot, themesDir, slug);
}

// Replace the installed copy of a local-path theme with a fresh copy of the
// source folder. Returns the version from the source theme.json (or
// previousVersion when it has none).
function copyLocalTheme(slug, sourcePath, projectRoot, themesDir, previousVersion) {
  const absoluteSourcePath = path.isAbsolute(sourcePath) ? sourcePath : path.resolve(projectRoot, sourcePath);
  if (!fs.existsSync(absoluteSourcePath)) {
    throw new Error(`path does not exist (${absoluteSourcePath})`);
  }
  let manifest = {};
  const manifestPath = path.join(absoluteSourcePath, 'theme.json');
  if (fs.existsSync(manifestPath)) {
    manifest = readJsonFile(manifestPath);
  }
  const themeFolder = getThemeFolder(projectRoot, themesDir, slug);
  mkdir(path.join(projectRoot, themesDir));
  if (fs.existsSync(themeFolder)) removeDir(themeFolder);
  copyDirSync(absoluteSourcePath, themeFolder, ['.git', 'node_modules']);
  return manifest.version || previousVersion || null;
}

module.exports = { getThemeFolder, copyLocalTheme };
