// ---------------------------------------------------------------------------
// build command — compile SCSS -> CSS
// ---------------------------------------------------------------------------
const fs = require('fs');
const { mkdir } = require('../shared/providers/files-provider');
const { getWorkspace, getWorkspaceTargets } = require('../shared/providers/workspaces-provider');
const path = require('path');
const { bold, green, yellow, red } = require('../helpers/formatting');

async function cmdBuild(themeNames) {
  const { execSync } = require('child_process');
  const root = process.cwd();

  const workspace = getWorkspace(root, 'theme.json');

  // If run from inside a theme dir (has theme.json in cwd), build self
  if (workspace.isSinglePackage) {
    const theme = JSON.parse(fs.readFileSync(path.join(root, 'theme.json'), 'utf-8'));
    const id = theme.id || path.basename(root);
    const scss = theme.exports?.scss || `./src/scss/${id}.scss`;
    const outDir = path.join(root, 'dist');
    const css = path.join(outDir, `${id}.css`);

    mkdir(outDir);
    console.log(`\n  Building ${theme.name || id}...`);

    const loadPaths = [];
    if (fs.existsSync(path.join(root, 'node_modules'))) loadPaths.push('node_modules');
    const lpArgs = loadPaths.map(p => `--load-path="${p}"`).join(' ');

    execSync(`npx sass "${scss}" "${css}" --no-source-map --silence-deprecation=import ${lpArgs}`, {
      cwd: root, stdio: 'inherit'
    });
    console.log(green(`  Built: ${css}\n`));
    return;
  }

  const targets = getWorkspaceTargets(workspace, themeNames, 'Theme');

  if (targets.length === 0) {
    console.log(`\n  No themes found. Run from a theme directory or a multi-theme workspace.\n`);
    return;
  }

  console.log();
  const builtThemes = [];
  const failedThemes = [];
  for (const t of targets) {
    const scss = path.join(t, 'src', 'scss', `${t}.scss`);
    const outDir = path.join(t, 'dist');
    const css = path.join(outDir, `${t}.css`);

    if (!fs.existsSync(path.join(root, scss))) {
      console.error(`  ${t}: ${yellow(`SCSS not found: ${scss}`)}`);
      failedThemes.push(t);
      continue;
    }

    mkdir(path.join(root, outDir));
    process.stdout.write(`  ${t}: building... `);
    try {
      execSync(`npx sass ${scss} ${css} --no-source-map --silence-deprecation=import --load-path=node_modules`, {
        cwd: root, stdio: 'pipe'
      });
      console.log(green('done'));
      builtThemes.push(t);
    } catch (err) {
      console.log(red('failed'));
      if (err.stderr) console.error(`    ${err.stderr.toString().trim()}`);
      failedThemes.push(t);
    }
  }

  if (builtThemes.length > 0) {
    console.log(`\n  Built ${builtThemes.length} theme(s): ${builtThemes.join(', ')}`);
  }
  // Throw so callers (pack, publish) stop instead of packaging stale dist/ CSS.
  if (failedThemes.length > 0) {
    throw new Error(`Build failed for ${failedThemes.length} of ${targets.length} theme(s): ${failedThemes.join(', ')}`);
  }
  console.log();
}

module.exports = { cmdBuild };
