// ---------------------------------------------------------------------------
// themes subcommand router + project-side commands (list/add/update/install/ci)
// ---------------------------------------------------------------------------
//
// This file owns the reading and writing of the three project config files
// (pureadmin.json, .pureadmin.json, pureadmin.lock.json). See config.js for
// the layered model.
//
// Verb model (mirrors npm):
//   - themes install — like `npm install`. Lock present → install from lock.
//                      Lock missing or some declared theme not in lock → resolve
//                      from declarations against the API (filtered by the
//                      project's pure-admin-core version), download, write
//                      pureadmin.lock.json.
//   - themes update  — like `npm update`. Bumps every declared theme to the
//                      latest version compatible with the project's pure-admin-
//                      core, re-downloads changed ones, rewrites the lockfile.
//   - themes ci      — like `npm ci`. Lockfile must exist and exactly cover
//                      every declared theme. Writes nothing. Fails fast if
//                      declarations and lock are out of sync. CI use.
//
// All three honor the project's pure-admin-core version (detected from
// package.json / assets/package.json) and pass it as ?core_version=X to the
// API so themes resolve to versions the project's CSS framework supports.
//
// Save routing rules:
//   - themes install / update                → writes pureadmin.lock.json only.
//   - themes ci                              → writes nothing.
//   - themes add <id> [<id>…]                → writes baseData (team-shared).
//   - themes add <id> --path <dir>           → writes localData (per-developer
//                                              override) by default. With
//                                              --shared, writes baseData.
//
// pureadmin.json is never auto-modified except by explicit add / remove.
// That's the entire point of the lockfile split.

const fs = require('fs');
const path = require('path');
const { bold, dim, cyan, green, yellow, red } = require('../../shared/helpers/formatting-helpers');
const {
  getProjectConfig,
  saveBaseConfig,
  saveLocalConfig,
  saveLockFile,
} = require('../../shared/providers/config-provider');
const { readJsonFile } = require('../../shared/providers/files-provider');
const { getCoreVersion } = require('../../shared/providers/core-version-provider');
const browseCommands = require('./browse-commands');
const initCommands = require('./init-commands');
const buildCommands = require('./build-commands');
const packCommands = require('./pack-commands');
const publishCommands = require('./publish-commands');
const validateCommands = require('./validate-commands');
const lintCommands = require('./lint-commands');
const { DEFAULT_THEMES_DIR } = require('../../shared/constants');
const { createConsoleReporter } = require('../../shared/reporter');
const { getThemeRelease } = require('./themes-provider');
const { copyLocalTheme } = require('./theme-folders-provider');
const { toLockEntry } = require('./lock-entry-mappers');
const { installRemoteTheme, installThemes } = require('./themes-manager');

async function route(subArgs, opts) {
  const sub = subArgs[0];
  const rest = subArgs.slice(1);

  // No args → hint
  if (!sub || sub === 'help') {
    const { formatCommandHelp, formatSubcommandHelp } = require('../../help');
    const { commands: commandDefinitions } = require('../../command-definitions');
    if (rest[0] && commandDefinitions.themes.subcommands?.[rest[0]]) {
      console.log(formatSubcommandHelp('themes', rest[0], commandDefinitions.themes.subcommands[rest[0]]));
    } else {
      console.log(formatCommandHelp('themes', commandDefinitions.themes));
    }
    return;
  }
  // list: --local shows project themes, otherwise API
  if (sub === 'list') {
    if (opts.local) return await listLocal();
    return await browseCommands.list();
  }
  if (sub === 'add') return await add(rest, opts);
  if (sub === 'show') return await browseCommands.show(rest[0]);
  if (sub === 'versions') return await browseCommands.versions(rest[0]);
  if (sub === 'search') return await browseCommands.search(rest.join(' '));
  if (sub === 'compatible') return await browseCommands.compatible(rest[0]);
  if (sub === 'download') return await browseCommands.download(rest[0], opts);
  if (sub === 'init') return await initCommands.init(rest[0], rest.slice(1).join(' ') || undefined);
  // Install/update/ci return { failed, ... } — the router turns a non-zero
  // failure count into an error so CI scripts (and the Makefile) get
  // the right exit code. Internal callers (like `pureadmin create`) bypass
  // the router and inspect the return value themselves.
  if (sub === 'update') {
    const r = await update();
    if (r && r.failed > 0) throw new Error(`${r.failed} theme(s) failed to update`);
    return r;
  }
  if (sub === 'install') {
    const r = await install();
    if (r && r.failed > 0) throw new Error(`${r.failed} theme(s) failed to install`);
    return r;
  }
  if (sub === 'ci') {
    const r = await ci();
    if (r && r.failed > 0) throw new Error(`${r.failed} theme(s) failed`);
    return r;
  }
  if (sub === 'build') return await buildCommands.build(rest);
  if (sub === 'pack') return await packCommands.pack(rest, opts);
  if (sub === 'publish') return await publishCommands.publish(rest, opts);
  if (sub === 'validate') return await validateCommands.validate(rest);
  if (sub === 'lint') return await lintCommands.lint(rest);

  // Legacy: bare slugs → treat as add
  return await add(subArgs, opts);
}

// ---------------------------------------------------------------------------
// themes list --local
// ---------------------------------------------------------------------------
async function listLocal() {
  const projectConfig = getProjectConfig();
  const slugs = Object.keys(projectConfig.themes);
  const themesDir = projectConfig.data.themesDir || DEFAULT_THEMES_DIR;

  if (slugs.length === 0) {
    console.log(`\n  No themes configured. Add one with: ${bold('pureadmin themes add <id>')}\n`);
    return;
  }

  console.log(bold(`\n  ${slugs.length} theme(s) configured`) + dim(` (${projectConfig.baseFile})\n`));
  console.log(`  ${dim('themes dir:')} ${themesDir}\n`);

  for (const slug of slugs.sort()) {
    const info = projectConfig.themes[slug];
    const ver = info.version ? dim(`v${info.version}`) : dim('unknown');
    // Mode shows source plus which layer declared it. `path` wins over remote;
    // local-layer overrides are flagged with "(local override)" so the dev
    // can see which themes are personal vs team-shared.
    let mode;
    if (info.path) {
      const layerTag = info._layers.local && !info._layers.base
        ? dim(' (local override)')
        : info._layers.local
          ? dim(' (local override)')
          : '';
      mode = cyan(`local: ${info.path}`) + layerTag;
    } else if (info.offline) {
      mode = yellow('offline');
    } else {
      mode = dim('online');
    }
    const themeDir = path.join(projectConfig.projectRoot, themesDir, slug);
    const exists = fs.existsSync(themeDir) ? green('installed') : yellow('not installed');
    const lockTag = info._layers.lock ? '' : ' ' + yellow('(no lock)');
    console.log(`  ${cyan(slug.padEnd(20))} ${ver}  ${mode}  ${exists}${lockTag}`);
  }
  console.log();
}

// ---------------------------------------------------------------------------
// themes add
// ---------------------------------------------------------------------------
async function add(slugs, opts) {
  // --path mode: register a local theme directory instead of fetching from API.
  // Slug is read from <path>/theme.json's `id`. If a slug arg is also passed,
  // it's validated against the manifest. More than one slug arg is rejected
  // because --path only describes a single theme directory.
  if (opts.path) {
    if (slugs.length > 1) {
      throw new Error(`--path takes at most one slug arg (got ${slugs.length}). The slug is derived from theme.json.`);
    }
    return await addLocalTheme(opts.path, slugs[0], opts);
  }

  if (slugs.length === 0) {
    throw new Error(`Usage: ${bold('pureadmin themes add <id> [id...]')}\n  Or, for a local directory: ${bold('pureadmin themes add --path <dir>')}`);
  }

  const projectConfig = getProjectConfig();
  const offline = opts.offline || false;
  const themesDir = opts.dir || projectConfig.data.themesDir || DEFAULT_THEMES_DIR;
  const coreInfo = getCoreVersionAndReport(projectConfig.projectRoot);

  // Ensure base file has the themesDir + themes object initialized.
  projectConfig.baseData.themesDir = themesDir;
  projectConfig.baseData.themes = projectConfig.baseData.themes || {};
  projectConfig.lockData.themes = projectConfig.lockData.themes || {};

  const failedSlugs = [];
  for (const slug of slugs) {
    console.log();

    // Newest version compatible with the project's core (when known).
    process.stdout.write(`  ${slug}: fetching info... `);
    let release;
    try {
      release = await getThemeRelease(slug, coreInfo.version);
      console.log(green(`${release.name} v${release.version}`));
    } catch (err) {
      console.log(red(`failed: ${err.message}`));
      failedSlugs.push(slug);
      continue;
    }

    // Install exactly the version the lockfile will record.
    process.stdout.write(`  ${slug}: downloading to ${themesDir}/${slug}/... `);
    try {
      await installRemoteTheme(slug, release.version, projectConfig.projectRoot, themesDir);
      console.log(green('done'));
    } catch (err) {
      console.log(red(`failed: ${err.message}`));
      failedSlugs.push(slug);
      continue;
    }

    // Declarations → base file (offline is a team-wide statement of how the
    // theme should be installed). Resolution → lockfile.
    projectConfig.baseData.themes[slug] = offline ? { offline: true } : {};
    projectConfig.lockData.themes[slug] = toLockEntry({ version: release.version, contentSha: release.contentSha, source: 'remote' });

    console.log(`  ${slug}: ${offline ? yellow('offline') : dim('online')} — ${dim(`saved to ${projectConfig.baseFile}`)}`);
  }

  // Save what was added, then report what wasn't.
  saveBaseConfig(projectConfig.baseFile, projectConfig.baseData);
  saveLockFile(projectConfig.lockFile, projectConfig.lockData);
  console.log();
  if (failedSlugs.length > 0) {
    throw new Error(`${failedSlugs.length} of ${slugs.length} theme(s) could not be added: ${failedSlugs.join(', ')}`);
  }
}

// Register a theme from a local directory.
//
// By default the path goes into .pureadmin.json (per-developer override) —
// this matches the common case where one developer is reworking a theme that
// the rest of the team consumes from the API. With --shared, the path is
// written into pureadmin.json instead (rare; for teams that genuinely co-
// locate a theme alongside the project source).
//
// IMPORTANT: writes to .pureadmin.json never touch pureadmin.lock.json. A
// per-developer override is a runtime overlay only — the lockfile mirrors
// pureadmin.json exclusively, and CI/Docker (which never see .pureadmin.json)
// must be able to reproduce a build from pureadmin.json + lock alone. Lock
// entries are written here only when --shared puts the declaration into
// pureadmin.json itself.
async function addLocalTheme(srcPath, expectedSlug, opts) {
  const projectConfig = getProjectConfig();
  const themesDir = opts.dir || projectConfig.data.themesDir || DEFAULT_THEMES_DIR;

  const targetIsShared = !!opts.shared;
  const targetData = targetIsShared ? projectConfig.baseData : projectConfig.localData;
  const targetFile = targetIsShared ? projectConfig.baseFile : projectConfig.localFile;
  const targetSaveFn = targetIsShared ? saveBaseConfig : saveLocalConfig;

  // themesDir is a team-wide setting; always set on baseData if missing.
  projectConfig.baseData.themesDir = projectConfig.baseData.themesDir || themesDir;
  targetData.themes = targetData.themes || {};
  projectConfig.lockData.themes = projectConfig.lockData.themes || {};

  const absPath = path.isAbsolute(srcPath) ? srcPath : path.resolve(projectConfig.projectRoot, srcPath);

  if (!fs.existsSync(absPath)) throw new Error(`Path does not exist: ${absPath}`);
  const manifestPath = path.join(absPath, 'theme.json');
  if (!fs.existsSync(manifestPath)) throw new Error(`No theme.json found at ${absPath}`);
  const manifest = readJsonFile(manifestPath);

  const slug = manifest.id || manifest.slug;
  if (!slug) throw new Error(`theme.json at ${absPath} has no "id" field`);
  if (expectedSlug && expectedSlug !== slug) {
    throw new Error(`Slug mismatch — arg was "${expectedSlug}" but theme.json id is "${slug}". Drop the slug arg or fix the manifest.`);
  }

  console.log();
  console.log(`  ${slug}: ${green(manifest.name || slug)} v${manifest.version || '?'} ${dim(`(local: ${srcPath})`)}`);

  process.stdout.write(`  ${slug}: copying to ${themesDir}/${slug}/... `);
  try {
    copyLocalTheme(slug, srcPath, projectConfig.projectRoot, themesDir);
    console.log(green('done'));
  } catch (err) {
    console.log(red('failed'));
    throw err;
  }

  // Declaration: only the path goes into the targeted layer. `offline` (if
  // the user passed it) is a team-shared decision so it lives in baseData.
  targetData.themes[slug] = { path: srcPath };
  if (opts.offline) {
    projectConfig.baseData.themes = projectConfig.baseData.themes || {};
    projectConfig.baseData.themes[slug] = { ...(projectConfig.baseData.themes[slug] || {}), offline: true };
  }

  // Lock write: only when --shared (declaration goes into pureadmin.json).
  // Personal overrides never touch the lock — that's the whole invariant.
  if (targetIsShared) {
    projectConfig.lockData.themes[slug] = toLockEntry({ version: manifest.version || null, source: srcPath });
  }

  console.log(`  ${slug}: ${cyan('local')} — ${dim(`saved to ${targetFile}`)}`);
  if (!targetIsShared) {
    console.log(`  ${dim('Personal override — pureadmin.lock.json unchanged. Other devs / CI will install this theme from the registry per pureadmin.json.')}`);
  }
  if (opts.offline) saveBaseConfig(projectConfig.baseFile, projectConfig.baseData);
  targetSaveFn(targetFile, targetData);
  if (targetIsShared) saveLockFile(projectConfig.lockFile, projectConfig.lockData);
  console.log();
}

// ---------------------------------------------------------------------------
// Shared helpers for resolve + download + lock
// ---------------------------------------------------------------------------

// Detect once per command and announce so users see what's filtering the
// resolution. Returns { version, source, reason } from the detector, never
// throws.
function getCoreVersionAndReport(projectRoot) {
  const info = getCoreVersion(projectRoot);
  if (info.version) {
    console.log(dim(`  pure-admin-core: v${info.version} (${info.source})`));
  } else {
    console.log(yellow('  pure-admin-core: ') + dim(`not detected — themes will resolve to absolute latest (${info.reason})`));
  }
  return info;
}

// ---------------------------------------------------------------------------
// themes update — DEV use case ("I want fresh versions")
// ---------------------------------------------------------------------------
//
// Iterates pureadmin.json declarations only — .pureadmin.json overrides are
// runtime overlays and never influence the lockfile. For each base-declared
// theme:
//
//   - If baseEntry.path (team-shared local theme): re-read the source's
//     theme.json, update the lock with that version + base path. If a
//     personal .pureadmin.json override is active, the disk content stays
//     as the developer's override (the lock still describes the team path).
//   - Otherwise (registry): fetch latest version compatible with the project's
//     pure-admin-core. Update the lock. If a personal override is active,
//     skip the disk re-download (keep the override files on disk); otherwise
//     re-download when content_sha changed.
//
// Writes ONLY to pureadmin.lock.json. pureadmin.json and .pureadmin.json are
// never touched.
async function update() {
  const projectConfig = getProjectConfig();
  const baseThemes = (projectConfig.baseData && projectConfig.baseData.themes) || {};
  const localThemes = (projectConfig.localData && projectConfig.localData.themes) || {};
  const baseSlugs = Object.keys(baseThemes);
  const themesDir = projectConfig.data.themesDir || DEFAULT_THEMES_DIR;

  if (baseSlugs.length === 0) {
    // .pureadmin.json-only themes are intentionally not updatable — they're
    // personal overlays. Direct the user at `themes add` for the shared case.
    const localOnly = Object.keys(localThemes).filter(s => !baseThemes[s]);
    if (localOnly.length > 0) {
      console.log(`\n  No themes declared in pureadmin.json. ${localOnly.length} personal override(s) in .pureadmin.json are not updated by this command (re-snapshot via ${bold('pureadmin themes install')} instead).\n`);
    } else {
      console.log(`\n  No themes configured. Add one with: pureadmin themes add <slug>\n`);
    }
    return;
  }

  console.log(bold(`\n  Checking ${baseSlugs.length} theme(s) for updates...\n`));
  const coreInfo = getCoreVersionAndReport(projectConfig.projectRoot);
  console.log();

  projectConfig.lockData.themes = projectConfig.lockData.themes || {};
  let updated = 0, unchanged = 0, failed = 0;

  for (const slug of baseSlugs) {
    const baseEntry = baseThemes[slug];
    const lockEntry = projectConfig.lockData.themes[slug];
    const overridePath = localThemes[slug] && localThemes[slug].path;

    // Team-shared local theme.
    if (baseEntry.path) {
      process.stdout.write(`  ${slug}: re-reading manifest at ${baseEntry.path}... `);
      try {
        const previousVersion = lockEntry?.version || null;
        let manifestVersion = previousVersion;
        const absPath = path.isAbsolute(baseEntry.path) ? baseEntry.path : path.resolve(projectConfig.projectRoot, baseEntry.path);
        if (fs.existsSync(path.join(absPath, 'theme.json'))) {
          const m = readJsonFile(path.join(absPath, 'theme.json'));
          if (m.version) manifestVersion = m.version;
        }
        const versionLabel = previousVersion && manifestVersion && previousVersion !== manifestVersion
          ? `v${previousVersion} → v${manifestVersion}`
          : `v${manifestVersion || '?'}`;
        console.log(green('ok') + ` ${dim(versionLabel)}`);

        // Disk: re-snapshot from base path UNLESS the developer has an active
        // .pureadmin.json override (in which case their override files stay
        // on disk and the lock still describes the team's base path).
        if (!overridePath) {
          process.stdout.write(`  ${slug}: re-copying from ${baseEntry.path}... `);
          try {
            copyLocalTheme(slug, baseEntry.path, projectConfig.projectRoot, themesDir, manifestVersion);
            console.log(green('done'));
          } catch (err) {
            console.log(red(`failed: ${err.message}`));
            failed++;
            continue;
          }
        } else {
          console.log(dim(`  ${slug}: skipping disk re-copy (.pureadmin.json override active for ${overridePath})`));
        }

        projectConfig.lockData.themes[slug] = toLockEntry({ version: manifestVersion, source: baseEntry.path });
        updated++;
      } catch (err) {
        console.log(red(`failed: ${err.message}`));
        failed++;
      }
      continue;
    }

    // Registry theme: hit the API filtered by core version.
    process.stdout.write(`  ${slug}: checking... `);
    let resolved;
    try {
      resolved = await getThemeRelease(slug, coreInfo.version);
    } catch (err) {
      console.log(red(`failed: ${err.message}`));
      failed++;
      continue;
    }

    // Compare content_sha against the lockfile entry. (Only meaningful when
    // the lock entry is registry-shaped; a leaked path-source entry never
    // matches the registry's content_sha so we'll fall through to the
    // download path and heal it.)
    const lockIsRegistry = lockEntry?.source === 'remote' && lockEntry?.version;
    if (lockIsRegistry && lockEntry.content_sha && resolved.contentSha === lockEntry.content_sha) {
      console.log(dim(`v${resolved.version} — unchanged`));
      unchanged++;
      continue;
    }

    const previousVersion = lockIsRegistry ? lockEntry.version : null;
    const versionChange = previousVersion && previousVersion !== resolved.version
      ? `v${previousVersion} → v${resolved.version}`
      : `v${resolved.version}`;
    console.log(yellow(versionChange));

    // Disk: re-download UNLESS the developer has an active .pureadmin.json
    // override.
    if (!overridePath) {
      process.stdout.write(`  ${slug}: downloading... `);
      try {
        await installRemoteTheme(slug, resolved.version, projectConfig.projectRoot, themesDir);
        console.log(green('done'));
      } catch (err) {
        console.log(red(`failed: ${err.message}`));
        failed++;
        continue;
      }
    } else {
      console.log(dim(`  ${slug}: skipping disk download (.pureadmin.json override active for ${overridePath})`));
    }

    projectConfig.lockData.themes[slug] = toLockEntry({ version: resolved.version, contentSha: resolved.contentSha, source: 'remote' });
    updated++;
  }

  // Prune lock entries not in baseData. The lock mirrors pureadmin.json only.
  for (const lockedSlug of Object.keys(projectConfig.lockData.themes)) {
    if (!Object.prototype.hasOwnProperty.call(baseThemes, lockedSlug)) {
      delete projectConfig.lockData.themes[lockedSlug];
    }
  }

  saveLockFile(projectConfig.lockFile, projectConfig.lockData);

  console.log();
  console.log(bold('  Summary:') + ` ${green(`${updated} updated`)}, ${dim(`${unchanged} unchanged`)}, ${failed > 0 ? red(`${failed} failed`) : dim(`${failed} failed`)}`);
  console.log(dim(`  Lockfile: ${projectConfig.lockFile}`));
  console.log();

  return { updated, unchanged, failed };
}

// themes install — the work is in themes-manager (shared with `create`).
async function install() {
  return installThemes({ projectDir: process.cwd(), reporter: createConsoleReporter() });
}

// ---------------------------------------------------------------------------
// themes ci — CI use case ("just give me what's recorded")
// ---------------------------------------------------------------------------
//
// Like `npm ci`: lockfile is the source of truth. Operates exclusively on
// pureadmin.json + pureadmin.lock.json — .pureadmin.json overrides are
// IGNORED (CI/Docker won't have one anyway, and a dev running `ci` locally
// is asking for a strict reproduction). Fails fast (before doing any work)
// if any base-declared theme is missing from the lockfile. Writes nothing.
async function ci() {
  const projectConfig = getProjectConfig();
  const baseThemes = (projectConfig.baseData && projectConfig.baseData.themes) || {};
  const lockThemes = (projectConfig.lockData && projectConfig.lockData.themes) || {};
  const baseSlugs = Object.keys(baseThemes);
  const themesDir = projectConfig.data.themesDir || DEFAULT_THEMES_DIR;

  if (baseSlugs.length === 0) {
    console.log(`\n  No themes declared in pureadmin.json. Add one with: ${bold('pureadmin themes add <slug>')}\n`);
    return;
  }

  // Validate: every base-declared theme must be in the lockfile, and the
  // lock entry must be coherent (have a version).
  const missingFromLock = baseSlugs.filter(s => !lockThemes[s] || !lockThemes[s].version);
  if (missingFromLock.length > 0) {
    throw new Error([
      'The following theme(s) are declared in pureadmin.json but have no valid entry in the lockfile:',
      ...missingFromLock.map(s => `  - ${s}`),
      `Run ${bold('pureadmin themes install')} to resolve and lock them, then commit the lockfile.`,
    ].join('\n  '));
  }

  console.log(bold(`\n  Installing ${baseSlugs.length} theme(s) from lockfile (CI mode)...\n`));
  console.log(dim(`  Lockfile: ${projectConfig.lockFile}\n`));

  let installed = 0, failed = 0;

  for (const slug of baseSlugs.sort()) {
    const lockEntry = lockThemes[slug];

    // Path-source lock entry: only legitimate when --shared was used to put
    // the path declaration in pureadmin.json. Re-copy from the recorded path.
    if (lockEntry.source && lockEntry.source !== 'remote') {
      process.stdout.write(`  ${slug}: copying from ${lockEntry.source}... `);
      try {
        const newVersion = copyLocalTheme(slug, lockEntry.source, projectConfig.projectRoot, themesDir, lockEntry.version);
        console.log(green('done') + ` ${dim('v' + (newVersion || lockEntry.version || '?'))}`);
        installed++;
      } catch (err) {
        console.log(red(`failed: ${err.message}`));
        console.error(`    ${dim('Hint: lockfile records a local path. If this is a CI/Docker build, switch the declaration in pureadmin.json to a registry source and run `themes update`.')}`);
        failed++;
      }
      continue;
    }

    // Registry: fetch the locked version exactly.
    process.stdout.write(`  ${slug}: downloading v${lockEntry.version}... `);
    try {
      await installRemoteTheme(slug, lockEntry.version, projectConfig.projectRoot, themesDir);
      console.log(green('done'));
      installed++;
    } catch (err) {
      console.log(red(`failed: ${err.message}`));
      failed++;
    }
  }

  console.log();
  console.log(bold('  Summary:') + ` ${green(`${installed} installed`)}, ${failed > 0 ? red(`${failed} failed`) : dim(`${failed} failed`)}`);
  console.log();

  return { installed, failed };
}

module.exports = { route, listLocal, add, update, install, ci };
