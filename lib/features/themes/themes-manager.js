// ---------------------------------------------------------------------------
// Themes manager — install themes into a project: resolve versions, download
// registry themes or copy local ones, keep pureadmin.lock.json in step.
//
// Used by `themes install` and by `create` (for the new app). Progress goes
// through the reporter the caller passes in.
// ---------------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { bold, dim, green, yellow, red } = require('../../shared/helpers/formatting-helpers');
const { getProjectConfig, saveLockFile } = require('../../shared/providers/config-provider');
const { getCoreVersion } = require('../../shared/providers/core-version-provider');
const { DEFAULT_THEMES_DIR } = require('../../shared/constants');
const { mkdir, removeFile, removeDir, readJsonFile } = require('../../shared/providers/files-provider');
const { extractZip } = require('../../shared/providers/archives-provider');
const { getThemeRelease, downloadThemeZip } = require('./themes-provider');
const { getThemeFolder, copyLocalTheme } = require('./theme-folders-provider');
const { toLockEntry } = require('./lock-entry-mappers');

// Download a registry theme at `version` (or the latest) and put it in
// <projectRoot>/<themesDir>/<slug>, replacing what was there.
async function installRemoteTheme(slug, version, projectRoot, themesDir) {
  const themeFolder = getThemeFolder(projectRoot, themesDir, slug);
  const zipPath = path.join(projectRoot, themesDir, `${slug}.zip`);
  mkdir(path.join(projectRoot, themesDir));
  await downloadThemeZip(slug, version, zipPath);
  if (fs.existsSync(themeFolder)) removeDir(themeFolder);
  extractZip(zipPath, themeFolder);
  removeFile(zipPath);
}

// ---------------------------------------------------------------------------
// themes install — default DEV/setup use case ("get the project running")
// ---------------------------------------------------------------------------
//
// Like `npm install`. Two responsibilities, kept strictly separate:
//
//   (a) What to put on disk — uses the merged view (base ⊕ local). A path
//       declared in .pureadmin.json overrides the base declaration so the
//       developer sees their in-progress theme files.
//
//   (b) What to write to pureadmin.lock.json — uses pureadmin.json (baseData)
//       exclusively. .pureadmin.json never causes a lock write. The lock is
//       a function of base alone, so CI / Docker / other devs can reproduce
//       the build from pureadmin.json + lock without ever needing
//       .pureadmin.json.
//
// On a fresh clone (no lock) of a project where pureadmin.json declares a
// remote theme, install resolves it from the registry and writes the lock
// entry. If the developer also has a .pureadmin.json path override for the
// same theme, files come from the path but the lock still reflects what
// the registry would have produced.
//
// Self-healing: a lock entry whose `source` is a filesystem path but whose
// base declaration is registry (= leaked from a pre-1.3.1 .pureadmin.json
// override) is treated as missing and re-resolved from the registry.
async function installThemes({ projectDir, reporter }) {
  const projectConfig = getProjectConfig(projectDir);
  const baseThemes = (projectConfig.baseData && projectConfig.baseData.themes) || {};
  const localThemes = (projectConfig.localData && projectConfig.localData.themes) || {};
  // Anything declared by base OR local-only is installed on disk; the
  // distinction below decides whether the lock is touched.
  const declaredSlugs = Array.from(new Set([
    ...Object.keys(baseThemes),
    ...Object.keys(localThemes),
  ]));
  const themesDir = projectConfig.data.themesDir || DEFAULT_THEMES_DIR;

  if (declaredSlugs.length === 0) {
    reporter.line(`\n  No themes declared. Add one with: ${bold('pureadmin themes add <slug>')}\n`);
    return { installed: 0, resolved: 0, lockHealed: 0, failed: 0 };
  }

  reporter.line(bold(`\n  Installing ${declaredSlugs.length} theme(s)...\n`));
  // Detect core version up front but only announce when at least one theme
  // actually needs fresh resolution (otherwise the message is noise on a
  // pure lockfile-replay run).
  let coreInfo = null;
  let coreAnnounced = false;
  function ensureCoreInfo() {
    if (coreInfo) return coreInfo;
    coreInfo = getCoreVersion(projectConfig.projectRoot);
    if (!coreAnnounced) {
      if (coreInfo.version) {
        reporter.line(dim(`  pure-admin-core: v${coreInfo.version} (${coreInfo.source})\n`));
      } else {
        reporter.line(yellow('  pure-admin-core: ') + dim(`not detected — fresh themes will resolve to absolute latest (${coreInfo.reason})\n`));
      }
      coreAnnounced = true;
    }
    return coreInfo;
  }

  projectConfig.lockData.themes = projectConfig.lockData.themes || {};
  let installed = 0, resolved = 0, failed = 0, lockHealed = 0;

  for (const slug of declaredSlugs.sort()) {
    const baseEntry = baseThemes[slug];
    const localEntry = localThemes[slug];
    const lockEntry = projectConfig.lockData.themes[slug];

    // Effective on-disk source: local override wins for files; otherwise
    // base declaration; otherwise the lock entry's recorded source.
    const overridePath = localEntry && localEntry.path;
    const basePath = baseEntry && baseEntry.path;

    // Pure local-only entry (theme isn't in pureadmin.json at all). The
    // developer is testing one that nobody else on the team consumes yet.
    // Snapshot from the path; no lock entry. Other devs / CI never see it.
    if (!baseEntry && overridePath) {
      reporter.partial(`  ${slug}: copying from ${overridePath} ${dim('(local-only)')}... `);
      try {
        const newVersion = copyLocalTheme(slug, overridePath, projectConfig.projectRoot, themesDir, lockEntry?.version);
        reporter.line(green('done') + ` ${dim('v' + (newVersion || '?'))}`);
        installed++;
      } catch (err) {
        reporter.line(red(`failed: ${err.message}`));
        reporter.error(`    ${dim('Hint: this theme is in .pureadmin.json only; ensure the path exists or remove the override.')}`);
        failed++;
      }
      continue;
    }

    // From here down: baseEntry exists. Lock writes are gated on baseEntry.

    // Team-shared local theme (baseEntry has a `path`, no override). Snapshot
    // from base path; lock records the base path + manifest version.
    if (basePath && !overridePath) {
      reporter.partial(`  ${slug}: copying from ${basePath}... `);
      try {
        const newVersion = copyLocalTheme(slug, basePath, projectConfig.projectRoot, themesDir, lockEntry?.version);
        reporter.line(green('done') + ` ${dim('v' + (newVersion || '?'))}`);
        const needsLockWrite = !lockEntry || lockEntry.source !== basePath || lockEntry.version !== newVersion;
        if (needsLockWrite) {
          projectConfig.lockData.themes[slug] = toLockEntry({ version: newVersion, source: basePath });
          resolved++;
        }
        installed++;
      } catch (err) {
        reporter.line(red(`failed: ${err.message}`));
        failed++;
      }
      continue;
    }

    // Team-shared local with a personal override on top: snapshot from the
    // override on disk, but the lock keeps describing the team's basePath
    // (not the override). This is the "I'm testing my own version of the
    // shared local theme" edge case.
    if (basePath && overridePath) {
      reporter.partial(`  ${slug}: copying from ${overridePath} ${dim('(override of shared local)')}... `);
      try {
        const newVersion = copyLocalTheme(slug, overridePath, projectConfig.projectRoot, themesDir, lockEntry?.version);
        reporter.line(green('done') + ` ${dim('v' + (newVersion || '?'))}`);
        // Lock invariant: if base path is unchanged we leave the lock alone;
        // if base path changed (or the lock entry doesn't reflect base), we
        // re-read the base path's manifest to refresh the lock.
        if (!lockEntry || lockEntry.source !== basePath) {
          let baseVersion = lockEntry?.version || null;
          const baseManifestPath = path.join(path.isAbsolute(basePath) ? basePath : path.resolve(projectConfig.projectRoot, basePath), 'theme.json');
          if (fs.existsSync(baseManifestPath)) {
            const m = readJsonFile(baseManifestPath);
            if (m.version) baseVersion = m.version;
          }
          projectConfig.lockData.themes[slug] = toLockEntry({ version: baseVersion, source: basePath });
          resolved++;
        }
        installed++;
      } catch (err) {
        reporter.line(red(`failed: ${err.message}`));
        failed++;
      }
      continue;
    }

    // Registry-declared (baseEntry has no `path`). Two sub-cases on the lock
    // side: (1) lock entry is registry-shaped and present → fast path,
    // download exact version; (2) lock entry is missing or has a path source
    // (= leaked from a pre-1.3.1 .pureadmin.json override) → resolve fresh.
    const lockIsValidRegistry = !!lockEntry && lockEntry.source === 'remote' && !!lockEntry.version;
    const lockNeedsHealing = !!lockEntry && !lockIsValidRegistry;

    if (lockIsValidRegistry) {
      // Disk: if there's a personal override, snapshot from path. Otherwise
      // download from the locked registry version.
      if (overridePath) {
        reporter.partial(`  ${slug}: copying from ${overridePath} ${dim('(override; lock=registry v' + lockEntry.version + ')')}... `);
        try {
          copyLocalTheme(slug, overridePath, projectConfig.projectRoot, themesDir, lockEntry.version);
          reporter.line(green('done'));
          installed++;
        } catch (err) {
          reporter.line(red(`failed: ${err.message}`));
          reporter.error(`    ${dim('Hint: remove the .pureadmin.json override or ensure the path exists.')}`);
          failed++;
        }
      } else {
        reporter.partial(`  ${slug}: downloading v${lockEntry.version}... `);
        try {
          await installRemoteTheme(slug, lockEntry.version, projectConfig.projectRoot, themesDir);
          reporter.line(green('done'));
          installed++;
        } catch (err) {
          reporter.line(red(`failed: ${err.message}`));
          failed++;
        }
      }
      continue;
    }

    // No valid registry lock entry — resolve fresh.
    const core = ensureCoreInfo();
    reporter.partial(`  ${slug}: resolving${lockNeedsHealing ? dim(' (healing leaked lock entry)') : ''}... `);
    let resolution;
    try {
      resolution = await getThemeRelease(slug, core.version);
    } catch (err) {
      reporter.line(red(`failed: ${err.message}`));
      failed++;
      continue;
    }
    reporter.line(green(`v${resolution.version}`));

    projectConfig.lockData.themes[slug] = toLockEntry({ version: resolution.version, contentSha: resolution.contentSha, source: 'remote' });
    if (lockNeedsHealing) lockHealed++;
    else resolved++;

    // Disk: override wins if present.
    if (overridePath) {
      reporter.partial(`  ${slug}: copying from ${overridePath} ${dim('(lock=registry v' + resolution.version + ')')}... `);
      try {
        copyLocalTheme(slug, overridePath, projectConfig.projectRoot, themesDir, resolution.version);
        reporter.line(green('done'));
        installed++;
      } catch (err) {
        reporter.line(red(`failed: ${err.message}`));
        failed++;
      }
    } else {
      reporter.partial(`  ${slug}: downloading... `);
      try {
        await installRemoteTheme(slug, resolution.version, projectConfig.projectRoot, themesDir);
        reporter.line(green('done'));
        installed++;
      } catch (err) {
        reporter.line(red(`failed: ${err.message}`));
        failed++;
      }
    }
  }

  // Prune stale lockfile entries — lock should mirror baseData exclusively.
  // Anything in lock that isn't declared in pureadmin.json is dropped.
  let prunedCount = 0;
  for (const lockedSlug of Object.keys(projectConfig.lockData.themes)) {
    if (!Object.prototype.hasOwnProperty.call(baseThemes, lockedSlug)) {
      delete projectConfig.lockData.themes[lockedSlug];
      prunedCount++;
    }
  }

  if (resolved > 0 || lockHealed > 0 || prunedCount > 0) {
    saveLockFile(projectConfig.lockFile, projectConfig.lockData);
  }

  reporter.line();
  const summary = [`${green(`${installed} installed`)}`];
  if (resolved > 0) summary.push(`${dim(`${resolved} resolved fresh`)}`);
  if (lockHealed > 0) summary.push(`${yellow(`${lockHealed} lock entries healed`)}`);
  if (prunedCount > 0) summary.push(`${dim(`${prunedCount} pruned from lock`)}`);
  if (failed > 0) summary.push(`${red(`${failed} failed`)}`);
  reporter.line(bold('  Summary:') + ' ' + summary.join(', '));
  if (resolved > 0 || lockHealed > 0 || prunedCount > 0) {
    reporter.line(dim(`  Lockfile updated: ${projectConfig.lockFile}`));
  }
  reporter.line();

  return { installed, resolved, lockHealed, failed };
}

module.exports = { installRemoteTheme, installThemes };
