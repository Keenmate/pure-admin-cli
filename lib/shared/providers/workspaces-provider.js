// ---------------------------------------------------------------------------
// Workspaces provider — find the packages (themes, templates) a command works
// on. A workspace is either a folder whose subfolders each hold a package
// manifest (theme.json / template.json), or a single package whose manifest
// sits in the folder itself.
// ---------------------------------------------------------------------------
const fs = require('fs');
const path = require('path');

// { root, packageNames: subfolders with a manifest, isSinglePackage }
function getWorkspace(root, manifestFileName, { excludedNames = [] } = {}) {
  const packageNames = fs.readdirSync(root).filter(name =>
    !excludedNames.includes(name)
    && fs.existsSync(path.join(root, name, manifestFileName))
    && fs.statSync(path.join(root, name)).isDirectory()
  );
  const isSinglePackage = packageNames.length === 0 && fs.existsSync(path.join(root, manifestFileName));
  return { root, packageNames, isSinglePackage };
}

// The package folders (relative to root) a command should work on: the
// requested names, else every package, else '.' for a single-package folder.
// A requested name that isn't in the workspace throws, using `label`
// ("Theme", "Template") in the message.
function getWorkspaceTargets(workspace, requestedNames, label) {
  if (workspace.isSinglePackage) return requestedNames.length > 0 ? requestedNames : ['.'];
  for (const name of requestedNames) {
    if (!workspace.packageNames.includes(name)) {
      throw new Error(`${label} "${name}" not found. Available: ${workspace.packageNames.join(', ')}`);
    }
  }
  return requestedNames.length > 0 ? requestedNames : workspace.packageNames;
}

module.exports = { getWorkspace, getWorkspaceTargets };
