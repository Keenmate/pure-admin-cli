// ---------------------------------------------------------------------------
// App files provider — the files of the app being generated: copy the
// template in, rename and substitute placeholders, add Lucide imports, strip
// icon leftovers.
// ---------------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { dim, green } = require('../../shared/helpers/formatting-helpers');
const { copyDirSync, copyFile, removeFile, writeFile } = require('../../shared/providers/files-provider');

// Never copied from a template / never touched in the generated app.
const BUILD_OUTPUT_NAMES = ['node_modules', '.svelte-kit', 'dist', '.git', 'build', '_build', 'deps'];

// Files whose contents get placeholder substitution: these extensions and the
// exact names listed.
const SUBSTITUTED_EXTENSIONS = ['.svelte', '.html', '.heex', '.css', '.ts', '.js', '.json', '.md', '.ex', '.exs', '.eex'];
const SUBSTITUTED_NAMES = ['Makefile'];

function copyTemplateFiles(sourceDir, appDir) {
  copyDirSync(sourceDir, appDir, BUILD_OUTPUT_NAMES);
}

// Move sourcePath to destinationPath. When the destination already exists
// (e.g. a runFirst scaffold created it), directories are merged and files are
// overwritten — the template wins.
function mergeMove(sourcePath, destinationPath) {
  if (!fs.existsSync(destinationPath)) {
    fs.renameSync(sourcePath, destinationPath);
    return;
  }
  const sourceStat = fs.statSync(sourcePath);
  const destinationStat = fs.statSync(destinationPath);
  if (sourceStat.isDirectory() && destinationStat.isDirectory()) {
    for (const entry of fs.readdirSync(sourcePath)) {
      mergeMove(path.join(sourcePath, entry), path.join(destinationPath, entry));
    }
    fs.rmdirSync(sourcePath);
  } else if (sourceStat.isFile() && destinationStat.isFile()) {
    copyFile(sourcePath, destinationPath);
    removeFile(sourcePath);
  } else {
    throw new Error(`Cannot merge ${sourcePath} (${sourceStat.isDirectory() ? 'dir' : 'file'}) into ${destinationPath} (${destinationStat.isDirectory() ? 'dir' : 'file'})`);
  }
}

// Rename files and folders whose names contain placeholders
// (lib/__APP_ID_SNAKE___web/ → lib/my_app_web/). Walks bottom-up so child
// paths are valid before their parent is renamed.
function renamePlaceholderPaths(directory, substitute, reporter, appDir = directory) {
  if (!fs.existsSync(directory)) return;
  for (const entry of fs.readdirSync(directory)) {
    const entryPath = path.join(directory, entry);
    if (fs.statSync(entryPath).isDirectory()) {
      renamePlaceholderPaths(entryPath, substitute, reporter, appDir);
    }
    if (entry.includes('__') || entry.includes('{{')) {
      const newName = substitute(entry);
      if (newName !== entry) {
        const newPath = path.join(directory, newName);
        mergeMove(entryPath, newPath);
        reporter.detail(`    ${dim('mv')} ${path.relative(appDir, entryPath)} → ${path.relative(appDir, newPath)}`);
      }
    }
  }
}

// Substitute placeholders in the contents of every text file of the app.
function substituteInFiles(directory, substitute, reporter, appDir = directory) {
  for (const entry of fs.readdirSync(directory)) {
    if (BUILD_OUTPUT_NAMES.includes(entry)) continue;
    const entryPath = path.join(directory, entry);
    if (fs.statSync(entryPath).isDirectory()) {
      substituteInFiles(entryPath, substitute, reporter, appDir);
    } else if (SUBSTITUTED_EXTENSIONS.some(extension => entry.endsWith(extension)) || SUBSTITUTED_NAMES.includes(entry)) {
      const content = fs.readFileSync(entryPath, 'utf-8');
      const replaced = substitute(content);
      if (replaced !== content) {
        writeFile(entryPath, replaced);
        reporter.detail(`    ${green('~')} ${path.relative(appDir, entryPath)}`);
      }
    }
  }
}

// Replace each `\t__EXTRA_IMPORTS__` marker in .svelte / .ts files with the
// Lucide imports that file uses (usedLucideIcons: component → kebab name),
// or with nothing for other icon providers.
function resolveExtraImports(directory, { iconProvider, usedLucideIcons }) {
  for (const entry of fs.readdirSync(directory)) {
    if (['node_modules', '.svelte-kit', '.git'].includes(entry)) continue;
    const entryPath = path.join(directory, entry);
    if (fs.statSync(entryPath).isDirectory()) {
      resolveExtraImports(entryPath, { iconProvider, usedLucideIcons });
      continue;
    }
    if (!entry.endsWith('.svelte') && !entry.endsWith('.ts')) continue;
    let content = fs.readFileSync(entryPath, 'utf-8');
    if (!content.includes('__EXTRA_IMPORTS__')) continue;

    let importLines = '';
    if (iconProvider === 'lucide') {
      const fileIcons = [...usedLucideIcons.entries()]
        .filter(([component]) => content.includes(`<${component} `))
        .sort(([a], [b]) => a.localeCompare(b));
      if (fileIcons.length > 0) {
        importLines = fileIcons
          .map(([component, kebab]) => `\timport ${component} from '@lucide/svelte/icons/${kebab}';`)
          .join('\n');
      }
    }

    content = content.replace(/\t__EXTRA_IMPORTS__\n?/g, importLines ? importLines + '\n' : '');
    writeFile(entryPath, content);
  }
}

// With --no-icons, per-provider placeholders resolve to "" — leaving empty
// icon="" attributes and blank-line runs. Remove them so the generated source
// has no mention of icons. Returns the number of files changed.
function stripEmptyIconAttributes(directory, reporter, appDir = directory) {
  const scannedExtensions = ['.heex', '.ex', '.exs', '.svelte', '.html', '.ts', '.js'];
  let changedCount = 0;
  for (const entry of fs.readdirSync(directory)) {
    if (BUILD_OUTPUT_NAMES.includes(entry)) continue;
    const entryPath = path.join(directory, entry);
    if (fs.statSync(entryPath).isDirectory()) {
      changedCount += stripEmptyIconAttributes(entryPath, reporter, appDir);
      continue;
    }
    if (!scannedExtensions.some(extension => entry.endsWith(extension))) continue;
    const original = fs.readFileSync(entryPath, 'utf-8');
    const content = original
      // Empty icon="" / icon='' attrs (with the preceding whitespace).
      .replace(/\s+icon=(""|'')/g, '')
      // Lines that became blank after ICON_CDN substitution (only consecutive
      // blank-line runs are collapsed — single blank lines stay).
      .replace(/\n[ \t]+\n[ \t]+\n/g, '\n\n');
    if (content !== original) {
      writeFile(entryPath, content);
      changedCount++;
      reporter.detail(`    ${dim('~')} ${path.relative(appDir, entryPath)} ${dim('[stripped empty icon attrs]')}`);
    }
  }
  return changedCount;
}

// template.json and template.helper.js are only needed while building the
// app; remove them from the result.
function removeTemplateArtifacts(appDir) {
  for (const name of ['template.json', 'template.helper.js']) {
    const filePath = path.join(appDir, name);
    if (fs.existsSync(filePath)) removeFile(filePath);
  }
}

module.exports = {
  copyTemplateFiles,
  renamePlaceholderPaths,
  substituteInFiles,
  resolveExtraImports,
  stripEmptyIconAttributes,
  removeTemplateArtifacts,
};
