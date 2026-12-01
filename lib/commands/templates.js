// ---------------------------------------------------------------------------
// templates subcommand router + pack + publish
// ---------------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { bold, dim, green, yellow, red } = require('../helpers/formatting');
const { renderMarkdown } = require('../helpers/markdown');
const { getApiKey } = require('../config');
const { fetchJson, getBaseUrl } = require('../http');
const { sha256File, sha256String } = require('../helpers/hashing');
const { mkdir, removeFile, getFiles } = require('../shared/providers/files-provider');
const { createZip } = require('../shared/providers/archives-provider');
const { getWorkspace, getWorkspaceTargets } = require('../shared/providers/workspaces-provider');
const { publishPackages } = require('../shared/publish-packages');

// Folders in a templates workspace that are never templates.
const WORKSPACE_OPTIONS = { excludedNames: ['schemas', 'scripts', 'dist', 'node_modules'] };

// ---------------------------------------------------------------------------
// Checksum computation — mirrors pure-admin-io's server-side verifier and
// pure-admin-templates' scripts/update-checksums.js. Without fresh checksums
// the server rejects uploads when any file in template/ or pages/ has been
// edited since the last manual checksum refresh.
// ---------------------------------------------------------------------------
const METADATA_FIELDS = ['id', 'name', 'version', 'description', 'content', 'author', 'license', 'tags'];

// Walk a directory tree, returning a flat list of files with their paths
// relative to the walk root. Returning files only — never directory entries —
// matches the server's integrity model, which declares shas per-file and
// rejects the bare directory entries that archiver's .directory() helper
// would otherwise add to the zip.
function walkFileHashes(dir) {
  const out = {};
  for (const file of getFiles(dir)) out[file.relativePath] = sha256File(file.path);
  return out;
}

function computeTemplateChecksums(templateDir, manifest) {
  const checksums = {};
  const templateSubdir = path.join(templateDir, 'template');
  if (fs.existsSync(templateSubdir)) checksums.files = walkFileHashes(templateSubdir);
  const pagesDir = path.join(templateDir, 'pages');
  if (fs.existsSync(pagesDir)) checksums.pages = walkFileHashes(pagesDir);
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

async function cmdTemplates(subArgs, opts) {
  const sub = subArgs[0];
  const rest = subArgs.slice(1);

  if (!sub || sub === 'help') {
    const { formatCommandHelp, formatSubcommandHelp, commands: cmdDefs } = require('../commands');
    if (rest[0] && cmdDefs.templates.subcommands?.[rest[0]]) {
      console.log(formatSubcommandHelp('templates', rest[0], cmdDefs.templates.subcommands[rest[0]]));
    } else {
      console.log(formatCommandHelp('templates', cmdDefs.templates));
    }
    return;
  }

  if (sub === 'list') {
    // list templates (same as themes list — show from API)
    console.log(`\n  ${bold('Templates:')}\n`);
    try {
      const result = await fetchJson('/api/templates');
      const templates = result.templates || [];
      if (templates.length === 0) {
        console.log(dim('  No templates found.\n'));
        return;
      }
      for (const t of templates) {
        console.log(`  ${bold(t.id || t.name)}  ${dim(`v${t.version}`)}  ${t.technology}/${t.variant}  ${dim(t.description || '')}`);
      }
      console.log();
    } catch {
      console.log(yellow('  Could not reach server. No templates to list.\n'));
    }
  } else if (sub === 'show') {
    await cmdTemplateShow(rest[0]);
  } else if (sub === 'pack') {
    await cmdTemplatePack(rest, opts);
  } else if (sub === 'publish') {
    await cmdTemplatePublish(rest, opts);
  } else if (sub === 'validate') {
    await cmdTemplateValidate(rest, opts);
  } else {
    throw new Error(`Unknown templates subcommand: ${sub}. Available: list, show, pack, publish, validate`);
  }
}

// ---------------------------------------------------------------------------
// show — fetch a template's detail view from the API and render its markdown
// description. Pairs with `themes show` and uses the same layout: compact
// metadata table on top, long-form markdown `content` below.
// ---------------------------------------------------------------------------
async function cmdTemplateShow(id) {
  if (!id) throw new Error('templates show requires a template id');
  const result = await fetchJson(`/api/templates/${encodeURIComponent(id)}`);
  const t = result.template || result;
  console.log();
  console.log(bold(`  ${t.name || t.id}`) + dim(` (${t.id})`));
  console.log();
  if (t.description) console.log(`  ${dim('Description:')}  ${t.description}`);
  if (t.version) console.log(`  ${dim('Version:')}      ${green(t.version)}`);
  if (t.technology) console.log(`  ${dim('Technology:')}   ${t.technology}${t.variant ? `/${t.variant}` : ''}`);
  if (t.author) console.log(`  ${dim('Author:')}       ${t.author}`);
  if (t.license) console.log(`  ${dim('License:')}      ${t.license}`);
  if (t.tags?.length) console.log(`  ${dim('Tags:')}         ${t.tags.join(', ')}`);

  if (t.content) {
    console.log();
    const rendered = renderMarkdown(t.content);
    for (const line of rendered.split('\n')) console.log(`  ${line}`);
  }
  console.log();
}

// ---------------------------------------------------------------------------
// validate — verify template manifest integrity before packing/publishing
// ---------------------------------------------------------------------------
async function cmdTemplateValidate(templateNames, opts) {
  const root = process.cwd();
  const PASS = green('\u2713');
  const FAIL = red('\u2717');
  const WARN = yellow('\u26A0');

  const workspace = getWorkspace(root, 'template.json', WORKSPACE_OPTIONS);
  const singleMode = workspace.isSinglePackage;
  const targets = getWorkspaceTargets(workspace, templateNames, 'Template');

  if (targets.length === 0) {
    console.log(`\n  No templates found. Run from a templates workspace or template directory.\n`);
    return;
  }

  let totalErrors = 0;
  let totalWarnings = 0;
  let passedTemplates = 0;

  console.log();
  for (const t of targets) {
    const templateDir = singleMode ? root : path.join(root, t);
    const manifestPath = path.join(templateDir, 'template.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
    const id = manifest.id || (singleMode ? path.basename(root) : t);

    console.log(`  ${bold(`Validating ${id} v${manifest.version || '?'}...`)}`);

    const errors = [];
    const warnings = [];
    const results = { manifest: [], structure: [], checksums: [] };

    // --- Required manifest fields ---
    const requiredFields = ['id', 'name', 'version'];
    const missingFields = requiredFields.filter(f => !manifest[f]);
    if (missingFields.length === 0) {
      results.manifest.push({ name: 'Required fields present (id, name, version)', status: 'pass' });
    } else {
      results.manifest.push({ name: 'Required manifest fields', status: 'fail', detail: `missing: ${missingFields.join(', ')}` });
      errors.push(`missing manifest fields: ${missingFields.join(', ')}`);
    }

    // --- Required structure ---
    const hasTemplateDir = fs.existsSync(path.join(templateDir, 'template'));
    const hasHelper = fs.existsSync(path.join(templateDir, 'template.helper.js'));
    const hasPages = fs.existsSync(path.join(templateDir, 'pages'));
    if (!hasTemplateDir) {
      results.structure.push({ name: 'template/ directory exists', status: 'fail', detail: 'no template/ directory — nothing to scaffold' });
      errors.push('template/ directory missing');
    } else {
      const fileCount = Object.keys(walkFileHashes(path.join(templateDir, 'template'))).length;
      results.structure.push({ name: `template/ directory (${fileCount} files)`, status: 'pass' });
    }
    results.structure.push({ name: 'template.helper.js', status: hasHelper ? 'pass' : 'warn', detail: hasHelper ? '' : 'no helper — template can still scaffold but has no feature operations' });
    if (!hasHelper) warnings.push('no template.helper.js');
    if (hasPages) {
      const pageCount = Object.keys(walkFileHashes(path.join(templateDir, 'pages'))).length;
      results.structure.push({ name: `pages/ directory (${pageCount} files)`, status: 'pass' });
    }

    // --- Checksum integrity: declared vs actual on disk ---
    // This is the killer check — if declared shas in template.json don't
    // match file contents, the server rejects uploads (exactly the bug that
    // happens when files are edited without re-running checksum computation).
    if (!manifest.checksums) {
      results.checksums.push({ name: 'Manifest has checksums block', status: 'warn', detail: 'no checksums — pack will compute fresh ones anyway' });
      warnings.push('no checksums block in manifest (pack regenerates)');
    } else {
      const fresh = computeTemplateChecksums(templateDir, manifest);
      const declaredFiles = manifest.checksums.files || {};
      const freshFiles = fresh.files || {};
      const declaredPages = manifest.checksums.pages || {};
      const freshPages = fresh.pages || {};

      const staleFiles = [];
      const missingFromManifest = [];
      const missingOnDisk = [];
      for (const [key, declared] of Object.entries(declaredFiles)) {
        if (!(key in freshFiles)) missingOnDisk.push(`template/${key}`);
        else if (freshFiles[key] !== declared) staleFiles.push(`template/${key}`);
      }
      for (const key of Object.keys(freshFiles)) {
        if (!(key in declaredFiles)) missingFromManifest.push(`template/${key}`);
      }
      for (const [key, declared] of Object.entries(declaredPages)) {
        if (!(key in freshPages)) missingOnDisk.push(`pages/${key}`);
        else if (freshPages[key] !== declared) staleFiles.push(`pages/${key}`);
      }
      for (const key of Object.keys(freshPages)) {
        if (!(key in declaredPages)) missingFromManifest.push(`pages/${key}`);
      }

      if (manifest.checksums.helper && fresh.helper && manifest.checksums.helper !== fresh.helper) {
        staleFiles.push('template.helper.js');
      }

      if (staleFiles.length === 0 && missingFromManifest.length === 0 && missingOnDisk.length === 0) {
        results.checksums.push({ name: 'Manifest checksums match actual files', status: 'pass' });
      }
      if (staleFiles.length > 0) {
        results.checksums.push({ name: 'Stale checksums (manifest out of date)', status: 'warn', detail: staleFiles.slice(0, 5).join(', ') + (staleFiles.length > 5 ? `, +${staleFiles.length - 5} more` : '') });
        warnings.push(`${staleFiles.length} stale checksum(s) — pack regenerates them`);
      }
      if (missingFromManifest.length > 0) {
        results.checksums.push({ name: 'Files on disk not in manifest', status: 'warn', detail: missingFromManifest.slice(0, 5).join(', ') + (missingFromManifest.length > 5 ? `, +${missingFromManifest.length - 5} more` : '') });
        warnings.push(`${missingFromManifest.length} file(s) missing from manifest — pack regenerates`);
      }
      if (missingOnDisk.length > 0) {
        results.checksums.push({ name: 'Manifest declares files missing on disk', status: 'fail', detail: missingOnDisk.join(', ') });
        errors.push(`${missingOnDisk.length} declared file(s) missing on disk`);
      }

      // Metadata / summary checks
      if (manifest.checksums.metadata && fresh.metadata !== manifest.checksums.metadata) {
        results.checksums.push({ name: 'Metadata checksum', status: 'warn', detail: 'stale — descriptive fields changed since last checksum' });
        warnings.push('metadata checksum stale');
      }
    }

    // --- Render ---
    for (const [section, label] of [['manifest', 'Manifest'], ['structure', 'Structure'], ['checksums', 'Checksums']]) {
      if (results[section].length === 0) continue;
      console.log(`\n  ${bold(label)}`);
      for (const r of results[section]) {
        const icon = r.status === 'pass' ? PASS : r.status === 'warn' ? WARN : FAIL;
        const detail = r.detail ? dim(`  ${r.detail}`) : '';
        console.log(`    ${icon} ${r.name}${detail}`);
      }
    }

    const parts = [];
    if (errors.length > 0) parts.push(red(`${errors.length} error(s)`));
    if (warnings.length > 0) parts.push(yellow(`${warnings.length} warning(s)`));
    if (parts.length === 0) parts.push(green('all passed'));
    console.log(`\n  ${dim(id + ':')} ${parts.join(', ')}\n`);

    totalErrors += errors.length;
    totalWarnings += warnings.length;
    if (errors.length === 0) passedTemplates++;
  }

  if (targets.length > 1) {
    const failed = targets.length - passedTemplates;
    console.log(`  ${bold('Summary:')} Validated ${targets.length} template(s): ${green(`${passedTemplates} passed`)}${failed > 0 ? `, ${require('../helpers/formatting').red(`${failed} with errors`)}` : ''}\n`);
  }

  if (totalErrors > 0) throw new Error(`Validation failed: ${totalErrors} error(s)`);
}

async function cmdTemplatePack(templateNames, opts) {
  const root = process.cwd();
  const outputDir = opts.output || 'dist';
  const distDir = path.resolve(root, outputDir);
  mkdir(distDir);

  // Workspace (multiple template.json in subdirs) or a single template
  const workspace = getWorkspace(root, 'template.json', WORKSPACE_OPTIONS);
  const targets = getWorkspaceTargets(workspace, templateNames, 'Template').map(name => ({
    dir: path.join(root, name),
    name: workspace.isSinglePackage && name === '.' ? path.basename(root) : name,
  }));

  if (targets.length === 0) {
    throw new Error('No templates found. Run from a templates workspace or template directory.');
  }

  console.log(bold(`\n  === Packing ${targets.length} template(s) ===\n`));

  const failedTemplates = [];
  const packedTemplates = []; // [{ id, version, zipPath }] — what publish uploads
  for (const { dir: templateDir, name } of targets) {
    const manifestPath = path.join(templateDir, 'template.json');
    if (!fs.existsSync(manifestPath)) {
      console.log(`  ${name}: ${yellow('skipped (no template.json)')}`);
      continue;
    }

    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
    const id = manifest.id || name;
    const version = manifest.version || '0.0.0';

    process.stdout.write(`  ${id} v${version}: packing... `);

    const zipName = `${id}-${version}.zip`;
    const zipPath = path.join(distDir, zipName);
    if (fs.existsSync(zipPath)) removeFile(zipPath);

    try {
      // Recompute checksums from actual file contents — the on-disk
      // template.json may have stale shas if files were edited since the
      // last run of scripts/update-checksums.js. Server rejects uploads
      // with mismatched shas.
      const checksums = computeTemplateChecksums(templateDir, manifest);
      const enriched = { ...manifest, checksums };
      delete enriched.$schema;
      const enrichedJson = JSON.stringify(enriched, null, 2) + '\n';

      await createZip(zipPath, (archive) => {
        archive.append(enrichedJson, { name: 'template.json' });

        const helperPath = path.join(templateDir, 'template.helper.js');
        if (fs.existsSync(helperPath)) archive.file(helperPath, { name: 'template.helper.js' });

        // Walk and add files individually instead of archive.directory(), which
        // emits explicit dir entries (template/lib/, template/src/, etc.) that
        // the server's integrity check rejects as "file in ZIP but not declared".
        for (const file of getFiles(path.join(templateDir, 'template'))) {
          archive.file(file.path, { name: `template/${file.relativePath}` });
        }
        for (const file of getFiles(path.join(templateDir, 'pages'))) {
          archive.file(file.path, { name: `pages/${file.relativePath}` });
        }
      }, { projectRoot: root });

      const size = (fs.statSync(zipPath).size / 1024).toFixed(1);
      console.log(green(`done`) + dim(` (${size} KB)`));
      packedTemplates.push({ id, version, zipPath });
    } catch (err) {
      console.log(red('failed'));
      console.error(`    ${err.message}`);
      failedTemplates.push(id);
    }
  }

  console.log();
  // Throw so publish stops instead of uploading a stale or missing ZIP.
  if (failedTemplates.length > 0) {
    throw new Error(`Pack failed for ${failedTemplates.length} of ${targets.length} template(s): ${failedTemplates.join(', ')}`);
  }
  return packedTemplates;
}

async function cmdTemplatePublish(templateNames, opts) {
  // Checked before packing, so a missing key fails fast.
  const apiKey = getApiKey(opts);

  const packedTemplates = await cmdTemplatePack(templateNames, { ...opts, output: opts.output || 'dist' });

  await publishPackages(packedTemplates, {
    uploadUrl: `${getBaseUrl()}/api/templates/upload`,
    fieldName: 'template',
    apiKey,
    isVerbose: opts.verbose,
  });
}

module.exports = { cmdTemplates, cmdTemplatePack, cmdTemplatePublish };
