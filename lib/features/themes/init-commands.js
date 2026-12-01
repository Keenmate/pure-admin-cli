// ---------------------------------------------------------------------------
// init command — scaffold a new theme project
// ---------------------------------------------------------------------------
const { mkdir, removeFile } = require('../../shared/providers/files-provider');
const { extractZip } = require('../../shared/providers/archives-provider');
const path = require('path');
const { bold, green, red } = require('../../shared/helpers/formatting-helpers');
const { downloadFile } = require('../../shared/providers/http-provider');

async function cmdInit(id, name) {
  if (!id) throw new Error('init requires a theme id (e.g. my-theme)');

  const displayName = name || id.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
  const urlPath = `/api/tools/template?id=${encodeURIComponent(id)}&name=${encodeURIComponent(displayName)}`;
  const zipFile = `${id}-template.zip`;

  process.stdout.write(`  Downloading template for "${displayName}"... `);

  try {
    await downloadFile(urlPath, zipFile);
    console.log(green('done'));
  } catch (err) {
    console.log(red('failed'));
    throw err;
  }

  // Extract with the configured extractor (unzip / tar / 7zip). On failure the
  // error says how to fix it, and the downloaded ZIP stays for a manual unzip.
  mkdir(id);
  extractZip(zipFile, id);
  removeFile(zipFile);

  // Download tools
  const toolsDir = path.join(id, 'scripts');
  mkdir(toolsDir);

  const tools = ['pack-theme.js', 'build-themes.js', 'publish-themes.js'];
  for (const tool of tools) {
    process.stdout.write(`  Downloading ${tool}... `);
    await downloadFile(`/api/tools/${tool}`, path.join(toolsDir, tool));
    console.log(green('done'));
  }

  console.log();
  console.log(bold('  Theme project created!'));
  console.log();
  console.log(`  Next steps:`);
  console.log(`    cd ${id}`);
  console.log(`    npm install`);
  console.log(`    npm run build`);
  console.log(`    npm run pack`);
  console.log();
}

module.exports = { cmdInit };
