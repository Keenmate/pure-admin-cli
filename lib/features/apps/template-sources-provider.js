// ---------------------------------------------------------------------------
// Template sources provider — where a template comes from: the template ZIP
// from the API, --template-path, the recipe API, or the recipes bundled with
// the CLI (templates/). Also loads the template's template.helper.js and
// reads individual template files for recipe steps.
// ---------------------------------------------------------------------------
const fs = require('fs');
const os = require('os');
const path = require('path');
const { dim, green, yellow } = require('../../shared/helpers/formatting-helpers');
const { fetchJson, fetchText, downloadFile, isUnavailableError } = require('../../shared/providers/http-provider');
const { removeFile, removeDir, readJsonFile } = require('../../shared/providers/files-provider');
const { extractZip } = require('../../shared/providers/archives-provider');

// Recipes and template files bundled with the CLI (offline fallback).
const BUNDLED_TEMPLATES_DIR = path.join(__dirname, '..', '..', '..', 'templates');

// The template recipe and where its files are:
//   { recipe, templateDir, downloadedDir }
// templateDir — folder with template.json / template/ / pages/ (the
//   --template-path, or the downloaded ZIP's temp folder); null when only a
//   recipe is available (scaffold-from-scratch).
// downloadedDir — the temp folder to remove when done, or null.
//
// Fallbacks (ZIP → recipe API → bundled recipe) apply only when the server
// doesn't have the template or can't be reached. Anything else (5xx, broken
// ZIP, ZIP without template.json) is a real error.
async function getTemplateSource({ template, templatePath, reporter }) {
  if (templatePath) {
    // Prefer the local template.json (so devs iterating on a template see
    // their edits immediately); fall back to the API, then bundled recipes.
    reporter.partial(`  Loading ${template} recipe... `);
    const manifestPath = path.join(path.resolve(templatePath), 'template.json');
    let recipe;
    if (fs.existsSync(manifestPath)) {
      recipe = readJsonFile(manifestPath);
      reporter.line(green(`v${recipe.version || 'local'}`) + dim(' (template-path)'));
    } else {
      recipe = await getRecipeFromApiOrBundled(template, reporter);
    }
    return { recipe, templateDir: templatePath, downloadedDir: null };
  }

  reporter.partial(`  Fetching ${template} template... `);
  const zipPath = path.join(os.tmpdir(), `pureadmin-template-${template}-${Date.now()}.zip`);
  const extractedDir = path.join(os.tmpdir(), `pureadmin-template-${template}-${Date.now()}`);

  let isZipUnavailable = false;
  try {
    await downloadFile(`/api/templates/${template}/download`, zipPath);
  } catch (err) {
    try { removeFile(zipPath); } catch { /* nothing downloaded */ }
    if (!isUnavailableError(err)) throw err;
    isZipUnavailable = true;
  }

  if (isZipUnavailable) {
    reporter.partial(`\r  Fetching ${template} recipe...  `);
    const recipe = await getRecipeFromApiOrBundled(template, reporter);
    reporter.detail(dim(`    fallback: bundled templates from ${path.join(BUNDLED_TEMPLATES_DIR, template)}`));
    return { recipe, templateDir: null, downloadedDir: null };
  }

  try {
    extractZip(zipPath, extractedDir);
  } catch (err) {
    removeDir(extractedDir);
    throw new Error(`Template ZIP for "${template}" could not be extracted: ${err.message}`, { cause: err });
  } finally {
    removeFile(zipPath);
  }
  const manifestPath = path.join(extractedDir, 'template.json');
  if (!fs.existsSync(manifestPath)) {
    removeDir(extractedDir);
    throw new Error(`Template ZIP for "${template}" has no template.json`);
  }
  const recipe = readJsonFile(manifestPath);
  reporter.line(green(`v${recipe.version || 'latest'}`) + dim(' (template ZIP)'));
  return { recipe, templateDir: extractedDir, downloadedDir: extractedDir };
}

// Recipe from the API; when the server doesn't have it or can't be reached,
// the recipe bundled with the CLI; null when neither exists.
async function getRecipeFromApiOrBundled(template, reporter) {
  try {
    const apiRecipe = await fetchJson(`/api/tools/templates/${template}`);
    reporter.line(green(`v${apiRecipe.version || 'latest'}`) + dim(' (API)'));
    return apiRecipe;
  } catch (err) {
    if (!isUnavailableError(err)) throw err;
  }
  const bundledRecipePath = path.join(BUNDLED_TEMPLATES_DIR, `${template}.json`);
  if (!fs.existsSync(bundledRecipePath)) {
    reporter.line(yellow('no recipe available'));
    return null;
  }
  const bundledRecipe = readJsonFile(bundledRecipePath);
  reporter.line(yellow(`local fallback v${bundledRecipe.version || '?'}`));
  return bundledRecipe;
}

// The recipe with the template folder's template.json applied: its features,
// pageTypes, name, placeholders, instructions and scaffold win. Without a
// recipe, template.json is the recipe.
function mergeTemplateManifest(recipe, templateDir) {
  const manifestPath = path.join(templateDir, 'template.json');
  if (!fs.existsSync(manifestPath)) return recipe;
  const manifest = readJsonFile(manifestPath);
  if (!recipe) return manifest;
  if (manifest.features) recipe.features = manifest.features;
  if (manifest.pageTypes) recipe.pageTypes = manifest.pageTypes;
  if (manifest.name) recipe.displayName = manifest.name;
  else if (manifest.displayName) recipe.displayName = manifest.displayName;
  if (manifest.placeholders) recipe.placeholders = manifest.placeholders;
  if (manifest.instructions) recipe.instructions = manifest.instructions;
  if (manifest.scaffold) recipe.scaffold = manifest.scaffold;
  return recipe;
}

// Load the template's template.helper.js — from the template folder, else
// the bundled copy. Every template must export prepare(ctx, helpers).
function loadTemplateHelper({ template, templateDir, reporter }) {
  const candidates = [];
  if (templateDir) candidates.push(path.join(path.resolve(templateDir), 'template.helper.js'));
  candidates.push(path.join(BUNDLED_TEMPLATES_DIR, template, 'template.helper.js'));

  let templateHelper = null;
  for (const helperPath of candidates) {
    if (!fs.existsSync(helperPath)) continue;
    try {
      templateHelper = require(helperPath);
    } catch (err) {
      throw new Error(`Failed to load ${helperPath}: ${err.message}`, { cause: err });
    }
    reporter.detail(dim(`    loaded helper: ${path.relative(process.cwd(), helperPath)}`));
    break;
  }

  if (!templateHelper || typeof templateHelper.prepare !== 'function') {
    throw new Error([
      `Template "${template}" has no helper.prepare() function.`,
      'Every template must export a prepare(ctx, helpers) function from template.helper.js.',
      'See pure-admin-templates/svelte-sveltekit/template.helper.js for an example.',
    ].join('\n  '));
  }
  return templateHelper;
}

// A template file for a recipe step: { content, source } or null.
// Looks in the template folder, then the API; the bundled copy is used only
// when the server doesn't have the file or can't be reached.
async function getTemplateFile({ fileName, template, templateDir }) {
  if (templateDir) {
    const localPath = path.join(path.resolve(templateDir), fileName);
    if (fs.existsSync(localPath)) {
      return { content: fs.readFileSync(localPath, 'utf-8'), source: 'template-path' };
    }
  }
  try {
    const content = await fetchText(`/api/tools/templates/${template}/${fileName}`);
    return { content, source: 'server' };
  } catch (err) {
    if (!isUnavailableError(err)) throw err;
    const bundledPath = path.join(BUNDLED_TEMPLATES_DIR, template, fileName);
    if (fs.existsSync(bundledPath)) {
      return { content: fs.readFileSync(bundledPath, 'utf-8'), source: 'local' };
    }
    return null;
  }
}

module.exports = { getTemplateSource, mergeTemplateManifest, loadTemplateHelper, getTemplateFile };
