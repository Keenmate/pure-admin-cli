// ---------------------------------------------------------------------------
// Detect the project's @keenmate/pure-admin-core version.
// ---------------------------------------------------------------------------
//
// Used by `themes install` / `themes update` to filter API resolution to theme
// versions compatible with the project's pure-admin-core (the CSS framework).
//
// Detection probes two manifest locations (in order):
//   1. <projectRoot>/package.json          — Svelte (sveltekit, spa, anything npm-rooted)
//   2. <projectRoot>/assets/package.json    — Phoenix LiveView (npm lives under assets/)
//
// In each manifest, looks for `@keenmate/pure-admin-core` in dependencies,
// devDependencies, then peerDependencies. For the manifest's containing
// directory, the resolved version (from `node_modules/@keenmate/pure-admin-
// core/package.json`) wins over the declared range, since the resolved value
// is what's actually being built against.
//
// Returns:
//   { version: "2.5.0", source: "<short description>" }   on success
//   { version: null, reason: "<short description>" }      on failure
//
// "Not found" is not an error — callers fall back to "no core_version
// filter" and warn the user. A malformed package.json throws (Cannot parse).

const fs = require('fs');
const path = require('path');
const { readJsonFile } = require('./files-provider');
const { stripRangePrefix } = require('../helpers/version-helpers');

const CORE_PACKAGE = '@keenmate/pure-admin-core';

function getCoreVersion(projectRoot) {
  const root = projectRoot || process.cwd();
  const candidates = [
    { manifestDir: root, label: 'package.json' },
    { manifestDir: path.join(root, 'assets'), label: 'assets/package.json' },
  ];

  for (const { manifestDir, label } of candidates) {
    const manifestPath = path.join(manifestDir, 'package.json');
    if (!fs.existsSync(manifestPath)) continue;

    const manifest = readJsonFile(manifestPath);

    // Resolved version wins (most accurate — what the build actually uses).
    const resolvedPath = path.join(manifestDir, 'node_modules', CORE_PACKAGE, 'package.json');
    if (fs.existsSync(resolvedPath)) {
      const resolved = readJsonFile(resolvedPath);
      if (resolved.version) {
        return { version: resolved.version, source: `${label} → node_modules` };
      }
    }

    // Declared range, stripped to a concrete version. Order: deps then dev
    // then peer (the wrapper svelte-pure-admin lists core as peerDependencies,
    // so peer is the most likely place for transitive Svelte projects).
    const declared =
      (manifest.dependencies && manifest.dependencies[CORE_PACKAGE]) ||
      (manifest.devDependencies && manifest.devDependencies[CORE_PACKAGE]) ||
      (manifest.peerDependencies && manifest.peerDependencies[CORE_PACKAGE]) ||
      null;

    if (declared) {
      const stripped = stripRangePrefix(declared);
      if (stripped) {
        return { version: stripped, source: `${label} (declared)` };
      }
      // Non-version specifier (e.g. "file:../core", "github:...", "latest").
      // Don't try to interpret these — leave version unresolved so we fall
      // back to no filter rather than passing nonsense to the API.
      return { version: null, reason: `${label} declares ${CORE_PACKAGE} as "${declared}" (not a version range)` };
    }
  }

  return { version: null, reason: `${CORE_PACKAGE} not found in package.json or assets/package.json` };
}

module.exports = { getCoreVersion, CORE_PACKAGE };
