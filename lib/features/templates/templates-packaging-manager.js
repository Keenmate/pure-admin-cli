// ---------------------------------------------------------------------------
// Templates packaging manager — ZIP the templates in a templates workspace
// (template.json with fresh checksums, template.helper.js, template/, pages/).
// `templates publish` uploads what packTemplates returns.
//
// Progress goes through the reporter the caller passes in.
// ---------------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { bold, dim, green, yellow, red } = require('../../shared/helpers/formatting-helpers');
const { mkdir, removeFile, getFiles, readJsonFile } = require('../../shared/providers/files-provider');
const { createZip } = require('../../shared/providers/archives-provider');
const { getWorkspace, getWorkspaceTargets } = require('../../shared/providers/workspaces-provider');
const { computeTemplateChecksums } = require('./template-checksums-provider');

// Folders in a templates workspace that are never templates.
const WORKSPACE_OPTIONS = { excludedNames: ['schemas', 'scripts', 'dist', 'node_modules'] };

// ZIP each template into opts.output (default dist/). Returns the packages
// written: [{ id, version, zipPath }]. Throws when any template can't be packed.
async function packTemplates({ projectDir, templateNames, opts, reporter }) {
  const root = projectDir;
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

  reporter.line(bold(`\n  === Packing ${targets.length} template(s) ===\n`));

  const failedTemplates = [];
  const packedTemplates = []; // [{ id, version, zipPath }] — what publish uploads
  for (const { dir: templateDir, name } of targets) {
    const manifestPath = path.join(templateDir, 'template.json');
    if (!fs.existsSync(manifestPath)) {
      reporter.line(`  ${name}: ${yellow('skipped (no template.json)')}`);
      continue;
    }

    const manifest = readJsonFile(manifestPath);
    const id = manifest.id || name;
    const version = manifest.version || '0.0.0';

    reporter.partial(`  ${id} v${version}: packing... `);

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
      reporter.line(green(`done`) + dim(` (${size} KB)`));
      packedTemplates.push({ id, version, zipPath });
    } catch (err) {
      reporter.line(red('failed'));
      reporter.error(`    ${err.message}`);
      failedTemplates.push(id);
    }
  }

  reporter.line();
  // Throw so publish stops instead of uploading a stale or missing ZIP.
  if (failedTemplates.length > 0) {
    throw new Error(`Pack failed for ${failedTemplates.length} of ${targets.length} template(s): ${failedTemplates.join(', ')}`);
  }
  return packedTemplates;
}

module.exports = { packTemplates, WORKSPACE_OPTIONS };
