// ---------------------------------------------------------------------------
// Theme packaging manager — build (SCSS → CSS) and pack (ZIP with manifest,
// checksums and assets) the themes in a theme workspace. `themes publish`
// packs through here and uploads what packThemes returns.
//
// Progress goes through the reporter the caller passes in.
// ---------------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { bold, dim, green, yellow, red } = require('../../shared/helpers/formatting-helpers');
const { TOOL_VERSION } = require('../../shared/providers/config-provider');
const { sha256File, sha256String } = require('../../shared/helpers/hashing-helpers');
const { checkAssetManifest } = require('./asset-manifest-checks');
const { mkdir, readJsonFile } = require('../../shared/providers/files-provider');
const { createZip } = require('../../shared/providers/archives-provider');
const { getWorkspace, getWorkspaceTargets } = require('../../shared/providers/workspaces-provider');
const { compileScss } = require('./sass-provider');

// Compile each theme's SCSS to dist/<id>.css. Throws when any theme fails,
// so packing doesn't use stale CSS.
async function buildThemes({ projectDir, themeNames, reporter }) {
  const root = projectDir;

  const workspace = getWorkspace(root, 'theme.json');

  // If run from inside a theme dir (has theme.json in cwd), build self
  if (workspace.isSinglePackage) {
    const theme = readJsonFile(path.join(root, 'theme.json'));
    const id = theme.id || path.basename(root);
    const scss = theme.exports?.scss || `./src/scss/${id}.scss`;
    const outDir = path.join(root, 'dist');
    const css = path.join(outDir, `${id}.css`);

    if (!fs.existsSync(path.resolve(root, scss))) {
      throw new Error(`Build failed for ${id}: SCSS not found: ${scss}`);
    }

    mkdir(outDir);
    reporter.line(`\n  Building ${theme.name || id}...`);

    const loadPaths = [];
    if (fs.existsSync(path.join(root, 'node_modules'))) loadPaths.push('node_modules');

    compileScss({ scssPath: scss, cssPath: css, cwd: root, loadPaths, isOutputShown: true });
    reporter.line(green(`  Built: ${css}\n`));
    return;
  }

  const targets = getWorkspaceTargets(workspace, themeNames, 'Theme');

  if (targets.length === 0) {
    reporter.line(`\n  No themes found. Run from a theme directory or a multi-theme workspace.\n`);
    return;
  }

  reporter.line();
  const builtThemes = [];
  const failedThemes = [];
  for (const t of targets) {
    const scss = path.join(t, 'src', 'scss', `${t}.scss`);
    const outDir = path.join(t, 'dist');
    const css = path.join(outDir, `${t}.css`);

    if (!fs.existsSync(path.join(root, scss))) {
      reporter.error(`  ${t}: ${yellow(`SCSS not found: ${scss}`)}`);
      failedThemes.push(t);
      continue;
    }

    mkdir(path.join(root, outDir));
    reporter.partial(`  ${t}: building... `);
    try {
      compileScss({ scssPath: scss, cssPath: css, cwd: root, loadPaths: ['node_modules'] });
      reporter.line(green('done'));
      builtThemes.push(t);
    } catch (err) {
      reporter.line(red('failed'));
      if (err.stderr) reporter.error(`    ${err.stderr.toString().trim()}`);
      failedThemes.push(t);
    }
  }

  if (builtThemes.length > 0) {
    reporter.line(`\n  Built ${builtThemes.length} theme(s): ${builtThemes.join(', ')}`);
  }
  // Throw so callers (pack, publish) stop instead of packaging stale dist/ CSS.
  if (failedThemes.length > 0) {
    throw new Error(`Build failed for ${failedThemes.length} of ${targets.length} theme(s): ${failedThemes.join(', ')}`);
  }
  reporter.line();
}

// Build (unless opts.noBuild), then ZIP each theme. Returns the packages
// written: [{ id, version, zipPath }]. Throws when any theme can't be packed.
async function packThemes({ projectDir, themeNames, opts, reporter }) {
  const root = projectDir;
  const outputDir = opts.output || 'dist';

  const workspace = getWorkspace(root, 'theme.json');
  const isSingleTheme = workspace.isSinglePackage;
  const targets = getWorkspaceTargets(workspace, themeNames, 'Theme');

  if (targets.length === 0) {
    reporter.line(`\n  No themes found. Run from a theme directory or a multi-theme workspace.\n`);
    return [];
  }

  // Build first (unless --no-build)
  if (!opts.noBuild) {
    reporter.line(`\n  === Building ===`);
    await buildThemes({ projectDir: root, themeNames: isSingleTheme ? [] : themeNames, reporter });
  }

  reporter.line(`  === Packing ===\n`);

  mkdir(path.resolve(root, outputDir));

  const failedThemes = [];
  const packedThemes = []; // [{ id, version, zipPath }] — what publish uploads
  for (const t of targets) {
    const themeDir = isSingleTheme ? root : path.join(root, t);
    const themeJsonPath = path.join(themeDir, 'theme.json');

    if (!fs.existsSync(themeJsonPath)) {
      reporter.error(`  ${t}: ${red('theme.json not found')}`);
      failedThemes.push(t);
      continue;
    }

    const theme = readJsonFile(themeJsonPath);
    const id = theme.id || t;

    // Set manifest version
    theme.manifestVersion = '1.0';

    reporter.line(`  Packing: ${theme.name || id} v${theme.version}`);

    // Find CSS
    let cssPath = null;
    const cssCandidates = [
      theme.exports?.css ? path.resolve(themeDir, theme.exports.css) : null,
      path.join(themeDir, 'dist', `${id}.css`),
    ].filter(Boolean);

    for (const c of cssCandidates) {
      if (fs.existsSync(c)) { cssPath = c; break; }
    }

    if (!cssPath) {
      reporter.error(`    ${red('No CSS found')} ${dim('(run the build first, or set exports.css in theme.json)')}`);
      failedThemes.push(t);
      continue;
    }

    // Find SCSS
    let scssPath = null;
    const scssCandidates = [
      theme.exports?.scss ? path.resolve(themeDir, theme.exports.scss) : null,
      path.join(themeDir, 'src', 'scss', `${id}.scss`),
    ].filter(Boolean);

    for (const c of scssCandidates) {
      if (fs.existsSync(c)) { scssPath = c; break; }
    }

    // Collect assets
    const ALLOWED_EXTS = new Set([
      '.woff2', '.woff', '.ttf', '.eot', '.otf',
      '.svg', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico',
      '.json', '.txt', '.md',
    ]);

    const assetFiles = [];
    const seenPaths = new Set();

    function addAsset(src, zipPath) {
      const resolved = path.resolve(themeDir, src);
      if (!fs.existsSync(resolved)) return;
      const ext = path.extname(resolved).toLowerCase();
      if (!ALLOWED_EXTS.has(ext)) return;
      const normalized = zipPath.replace(/\\/g, '/');
      if (seenPaths.has(normalized)) return;
      seenPaths.add(normalized);
      assetFiles.push({ src: resolved, zip: normalized });
    }

    // Font files
    if (theme.fonts?.files) {
      for (const f of theme.fonts.files) {
        if (f.src) addAsset(f.src, `assets/fonts/${path.basename(f.src)}`);
      }
    }

    // Named assets
    if (theme.assets) {
      if (theme.assets.favicon) addAsset(theme.assets.favicon, `assets/${path.basename(theme.assets.favicon)}`);
      if (theme.assets.logo) addAsset(theme.assets.logo, `assets/${path.basename(theme.assets.logo)}`);
      if (theme.assets.logoSmall) addAsset(theme.assets.logoSmall, `assets/${path.basename(theme.assets.logoSmall)}`);
      if (Array.isArray(theme.assets.files)) {
        for (const f of theme.assets.files) addAsset(f, `assets/${path.normalize(f).replace(/\\/g, '/')}`);
      }
    }

    // URL rewriting for bundled assets
    const assetLookup = new Map();
    for (const assetFile of assetFiles) assetLookup.set(path.basename(assetFile.zip), assetFile.zip);

    function rewriteUrls(content) {
      if (assetLookup.size === 0) return content;
      return content.replace(/url\(([^)]+)\)/g, (match, rawUrl) => {
        const url = rawUrl.trim().replace(/^['"]|['"]$/g, '');
        if (url.startsWith('data:') || url.startsWith('http://') || url.startsWith('https://')) return match;
        const filename = path.posix.basename(url.split('?')[0].split('#')[0]);
        if (assetLookup.has(filename)) return `url(../${assetLookup.get(filename)})`;
        return match;
      });
    }

    const rawCss = fs.readFileSync(cssPath, 'utf-8');
    let cssContent = rewriteUrls(rawCss);
    let scssContent = scssPath ? rewriteUrls(fs.readFileSync(scssPath, 'utf-8')) : null;

    // Audit assets folder vs theme.json manifest vs CSS url() refs
    const audit = checkAssetManifest({ themeDir, theme, cssContent: rawCss });
    if (audit.undeclaredRefs.length > 0) {
      reporter.error(`    ${red('Error:')} CSS references files not declared in theme.json (will 404 after publish):`);
      for (const r of audit.undeclaredRefs) reporter.error(`      - ${r}`);
      reporter.error(`    ${dim('Add these to theme.json under fonts.files or assets.files and re-pack.')}`);
      failedThemes.push(t);
      continue;
    }
    if (audit.missingDeclared.length > 0) {
      reporter.error(`    ${red('Error:')} theme.json declares files that are missing on disk:`);
      for (const r of audit.missingDeclared) reporter.error(`      - ${r}`);
      failedThemes.push(t);
      continue;
    }
    if (audit.orphans.length > 0) {
      reporter.line(yellow(`    Warning: files in assets/ not declared in theme.json (won't be packed):`));
      for (const r of audit.orphans) reporter.line(yellow(`      - ${r}`));
    }

    // Find thumbnail
    let thumbnailPath = null;
    for (const c of [
      theme.preview?.thumbnail ? path.resolve(themeDir, theme.preview.thumbnail) : null,
      path.join(themeDir, 'preview', 'thumbnail.png'),
      path.join(themeDir, 'preview', 'thumbnail.jpg'),
    ].filter(Boolean)) {
      if (fs.existsSync(c)) { thumbnailPath = c; break; }
    }

    // Generate README
    const allModeIds = new Set();
    for (const v of (theme.colorVariants || [])) {
      for (const m of (v.modes || [])) allModeIds.add(m.id);
    }
    const modesText = allModeIds.size > 0 ? [...allModeIds].join(', ') : 'light';
    const coreVersionText = theme.coreVersion || theme.dependencies?.core || '>=1.5.0';

    const readme = `# ${theme.name}\n\n${theme.description || ''}\n\n- **Version:** ${theme.version}\n- **Author:** ${theme.author || 'Unknown'}\n- **License:** ${theme.license || 'MIT'}\n- **Modes:** ${modesText}\n- **Core Version:** ${coreVersionText}\n${theme.tags?.length ? `- **Tags:** ${theme.tags.join(', ')}` : ''}\n\n## Quick Start\n\n\`\`\`html\n<link rel="stylesheet" href="css/${id}.css">\n\`\`\`\n\n---\n*Generated by pureadmin v${TOOL_VERSION}*\n`;

    // Compute checksums
    const checksums = {
      css: sha256String(cssContent),
    };
    if (scssContent) checksums.scss = sha256String(scssContent);

    if (assetFiles.length > 0) {
      checksums.assets = {};
      for (const assetFile of assetFiles) checksums.assets[assetFile.zip] = sha256File(assetFile.src);
    }

    // checksums.files — all files
    const fileChecksums = {};
    fileChecksums[`css/${id}.css`] = sha256String(cssContent);
    if (scssContent) fileChecksums[`scss/${id}.scss`] = sha256String(scssContent);
    if (thumbnailPath) fileChecksums[`preview/${path.basename(thumbnailPath)}`] = sha256File(thumbnailPath);
    for (const assetFile of assetFiles) fileChecksums[assetFile.zip] = sha256File(assetFile.src);
    fileChecksums['README.md'] = sha256String(readme);
    checksums.files = fileChecksums;

    // checksums.metadata
    const METADATA_FIELDS = ['author', 'content', 'description', 'id', 'license', 'name', 'tags', 'version'];
    const metadataObj = {};
    for (const key of METADATA_FIELDS) {
      if (theme[key] !== undefined) metadataObj[key] = theme[key];
    }
    checksums.metadata = sha256String(JSON.stringify(metadataObj, METADATA_FIELDS.filter(k => k in metadataObj)));

    // checksums.content_sha
    const contentShaPayload = Object.entries(fileChecksums)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([p, h]) => `${p}:${h}`)
      .join('\n') + '\n' + checksums.metadata;
    checksums.content_sha = sha256String(contentShaPayload);

    // Detect external domains
    const URL_RE = /url\(\s*['"]?(https?:\/\/[^'"\)\s]+)['"]?\s*\)/gi;
    const IMPORT_RE = /@import\s+['"]?(https?:\/\/[^'"\s;]+)['"]?/gi;
    const detected = new Set();
    let m;
    URL_RE.lastIndex = 0;
    while ((m = URL_RE.exec(cssContent))) { try { detected.add(new URL(m[1]).hostname.toLowerCase()); } catch {} }
    IMPORT_RE.lastIndex = 0;
    while ((m = IMPORT_RE.exec(cssContent))) { try { detected.add(new URL(m[1]).hostname.toLowerCase()); } catch {} }

    const declared = new Set(theme.external_domains || []);
    const undeclared = [...detected].filter(d => !declared.has(d));
    if (undeclared.length > 0) {
      reporter.line(yellow(`    Warning: undeclared external domains: ${undeclared.join(', ')}`));
    }

    const externalDomains = [...new Set([...(theme.external_domains || []), ...detected])].sort();

    // Check undeclared JS
    const declaredScripts = new Set((theme.scripts || []).map(s => s.file));
    const undeclaredJs = assetFiles.filter(assetFile => assetFile.zip.endsWith('.js') && !declaredScripts.has(assetFile.zip));
    if (undeclaredJs.length > 0) {
      reporter.error(`    ${bold('Error:')} undeclared JS files: ${undeclaredJs.map(a => a.zip).join(', ')}`);
      failedThemes.push(t);
      continue;
    }

    // Build enriched theme.json
    // Source-tree paths (dist/<id>.css, src/scss/<id>.scss) are rewritten to the
    // published-ZIP layout (css/<id>.css, scss/<id>.scss) so consumers don't have
    // to know about the build-output convention of the theme repo.
    const packedCss = `css/${id}.css`;
    const packedScss = scssContent ? `scss/${id}.scss` : undefined;
    const rewrittenVariants = Array.isArray(theme.colorVariants)
      ? theme.colorVariants.map(v => ({ ...v, file: packedCss }))
      : theme.colorVariants;
    const rewrittenExports = {
      ...(theme.exports || {}),
      css: packedCss,
      ...(packedScss ? { scss: packedScss } : {}),
    };
    if (!packedScss) delete rewrittenExports.scss;

    const enriched = {
      ...theme,
      colorVariants: rewrittenVariants,
      exports: rewrittenExports,
      checksums,
      external_domains: externalDomains.length > 0 ? externalDomains : undefined,
      scripts: theme.scripts?.length > 0 ? theme.scripts : undefined,
    };
    delete enriched.$schema;
    const enrichedJson = JSON.stringify(enriched, null, 2) + '\n';

    // Create ZIP
    const zipName = `pure-admin-theme-${id}-${theme.version}.zip`;
    const zipPath = path.resolve(root, outputDir, zipName);

    await createZip(zipPath, (archive) => {
      archive.append(enrichedJson, { name: 'theme.json' });
      archive.append(cssContent, { name: `css/${id}.css` });
      if (scssContent) archive.append(scssContent, { name: `scss/${id}.scss` });
      if (thumbnailPath) archive.file(thumbnailPath, { name: `preview/${path.basename(thumbnailPath)}` });
      for (const assetFile of assetFiles) archive.file(assetFile.src, { name: assetFile.zip });
      archive.append(readme, { name: 'README.md' });
    }, { projectRoot: root });

    const sizeKB = (fs.statSync(zipPath).size / 1024).toFixed(1);
    reporter.line(`    ${green(zipName)} ${dim(`(${sizeKB} KB)`)}  ${dim(`content_sha: ${checksums.content_sha.slice(0, 20)}...`)}`);
    packedThemes.push({ id, version: theme.version, zipPath });
  }
  reporter.line();
  // Throw so publish stops instead of uploading an old or missing ZIP.
  if (failedThemes.length > 0) {
    throw new Error(`Pack failed for ${failedThemes.length} of ${targets.length} theme(s): ${failedThemes.join(', ')}`);
  }
  return packedThemes;
}

module.exports = { buildThemes, packThemes };
