// ---------------------------------------------------------------------------
// Files provider — the files and folders the CLI creates, copies, reads and
// removes (generated apps, theme packages, templates, config files).
//
// Working with files is this tool's business, so this is a provider, not a
// helper (see Bliss "Provider or helper?").
//
// Mutating ops print a one-line dim trace when verbose mode is on, so the user
// can see exactly which files the CLI changes. Read-only ops are not traced —
// logging them would drown out the useful output.
// ---------------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { dim } = require('../helpers/formatting-helpers');

const state = { isVerbose: false };

function setVerbose(isVerbose) {
  state.isVerbose = !!isVerbose;
}

function traceChange(action, target) {
  if (!state.isVerbose) return;
  console.log(dim(`  [fs] ${action.padEnd(7)} ${target}`));
}

// ── Reads ──

// Every file under `directory`, recursively, in readdir order:
// [{ path: absolute path, relativePath: posix path relative to `directory` }].
// An absent directory gives [].
function getFiles(directory) {
  const files = [];
  if (!fs.existsSync(directory)) return files;
  (function walk(currentDirectory, relativeBase) {
    for (const entry of fs.readdirSync(currentDirectory, { withFileTypes: true })) {
      const entryPath = path.join(currentDirectory, entry.name);
      const relativePath = relativeBase ? `${relativeBase}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(entryPath, relativePath);
      else files.push({ path: entryPath, relativePath });
    }
  })(directory, '');
  return files;
}

// Parse a JSON file. A malformed file throws with its path in the message,
// so the user knows which file to fix.
function readJsonFile(filePath) {
  const content = fs.readFileSync(filePath, 'utf-8');
  try {
    return JSON.parse(content);
  } catch (err) {
    throw new Error(`Cannot parse ${filePath}: ${err.message}`);
  }
}

// ── Changes (traced in verbose mode) ──

// mkdir is always recursive — the only pattern we use.
function mkdir(directory) {
  traceChange('mkdir', directory);
  fs.mkdirSync(directory, { recursive: true });
}

function writeFile(filePath, content) {
  traceChange('write', filePath);
  fs.writeFileSync(filePath, content);
}

// Pretty-printed JSON with a trailing newline, the format of every JSON file
// the CLI writes.
function writeJsonFile(filePath, data) {
  writeFile(filePath, JSON.stringify(data, null, 2) + '\n');
}

function removeFile(filePath) {
  traceChange('rm', filePath);
  fs.unlinkSync(filePath);
}

// removeDir is always recursive + force — the only pattern we use.
function removeDir(directory) {
  traceChange('rm -rf', directory);
  fs.rmSync(directory, { recursive: true, force: true });
}

function copyFile(sourcePath, destinationPath) {
  traceChange('cp', `${sourcePath} → ${destinationPath}`);
  fs.copyFileSync(sourcePath, destinationPath);
}

// Copy a directory tree, skipping entries whose name is in `excludedNames`
// at any depth.
function copyDirSync(sourceDirectory, destinationDirectory, excludedNames = []) {
  mkdir(destinationDirectory);
  for (const entry of fs.readdirSync(sourceDirectory)) {
    if (excludedNames.includes(entry)) continue;
    const sourcePath = path.join(sourceDirectory, entry);
    const destinationPath = path.join(destinationDirectory, entry);
    if (fs.statSync(sourcePath).isDirectory()) {
      copyDirSync(sourcePath, destinationPath, excludedNames);
    } else {
      copyFile(sourcePath, destinationPath);
    }
  }
}

module.exports = {
  setVerbose,
  // reads
  getFiles, readJsonFile,
  // changes
  mkdir, writeFile, writeJsonFile, removeFile, removeDir, copyFile, copyDirSync,
};
