// ---------------------------------------------------------------------------
// Archives provider — extract template / theme ZIPs, create theme and
// template packages.
// ---------------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

// Extractor command templates. Note the 7zip `-o` flag has NO space after it
// (7z quirk). Each runner is invoked with no output unless it fails.
const EXTRACTORS = {
  unzip: (zipPath, destinationDirectory) => `unzip -o "${zipPath}" -d "${destinationDirectory}"`,
  tar: (zipPath, destinationDirectory) => `tar -xf "${zipPath}" -C "${destinationDirectory}"`,
  '7zip': (zipPath, destinationDirectory) => `7z x "${zipPath}" -o"${destinationDirectory}" -y`,
};
// Alias so users can write either "7zip" or "7z" in config.
EXTRACTORS['7z'] = EXTRACTORS['7zip'];

const EXTRACTOR_NAMES = ['auto', ...Object.keys(EXTRACTORS)];

const state = { extractor: 'auto' };

// Optional override from config: "unzip" | "tar" | "7zip" | "auto" (default).
function setExtractor(name) {
  if (!name) return;
  if (!EXTRACTOR_NAMES.includes(name)) {
    throw new Error(`Unknown extractor "${name}". Valid: ${EXTRACTOR_NAMES.join(', ')}`);
  }
  state.extractor = name;
}

function extractZip(zipPath, destinationDirectory) {
  fs.mkdirSync(destinationDirectory, { recursive: true });

  if (state.extractor !== 'auto') {
    try {
      execSync(EXTRACTORS[state.extractor](zipPath, destinationDirectory), { stdio: 'pipe' });
      return;
    } catch (err) {
      throw new Error(`Extractor "${state.extractor}" failed — is it installed and on PATH? (${err.message.split('\n')[0]})`);
    }
  }

  // auto — try unzip first (handles zip metadata better), fall back to tar.
  // 7zip is not in the auto chain because it's uncommon on dev machines; users
  // who want it set "extractor": "7zip" in .pureadmin.json.
  for (const name of ['unzip', 'tar']) {
    try {
      execSync(EXTRACTORS[name](zipPath, destinationDirectory), { stdio: 'pipe' });
      return;
    } catch {
      // Not installed or failed — try the next extractor.
    }
  }
  throw new Error('Could not extract ZIP — install unzip or tar, or set "extractor" (unzip|tar|7zip) in .pureadmin.json');
}

// archiver is a CLI dependency; the project's node_modules is a fallback for
// setups that installed the CLI without its dependencies.
function loadArchiver(projectRoot) {
  try {
    return require('archiver');
  } catch {
    try {
      return require(path.join(projectRoot, 'node_modules', 'archiver'));
    } catch {
      throw new Error('"archiver" package is required but not installed. Install it with: npm install archiver --save-dev');
    }
  }
}

// Write a ZIP at `zipPath`. `addEntries(archive)` adds the contents with
// archive.append / archive.file. Resolves when the file is fully written.
function createZip(zipPath, addEntries, { projectRoot = process.cwd() } = {}) {
  const archiver = loadArchiver(projectRoot);
  return new Promise((resolve, reject) => {
    const output = fs.createWriteStream(zipPath);
    const archive = archiver('zip', { zlib: { level: 9 } });
    archive.on('error', reject);
    output.on('error', reject);
    output.on('close', resolve);
    archive.pipe(output);
    addEntries(archive);
    archive.finalize();
  });
}

module.exports = { setExtractor, extractZip, createZip };
