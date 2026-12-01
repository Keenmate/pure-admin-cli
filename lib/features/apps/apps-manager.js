// ---------------------------------------------------------------------------
// Apps manager — build a new app (`pureadmin create`): get the template,
// scaffold or copy it, run the template's helper and recipe steps, strip
// disabled features, install dependencies and themes.
//
// The order:
//   1. Fetch    — template ZIP / --template-path / recipe API / bundled recipe
//   2. Scaffold — run the template's scaffold command, or copy its files
//   3. Substitute — __VAR__ placeholders + __ICON:name__ → provider markup
//   4. Extra imports — per-file Lucide imports
//   5. Recipe steps — create, create-if, json-merge, patch, append, prepend, delete, call
//   6. Feature strip — remove data-pa blocks for disabled features
//   7. Install — package manager install + extra dependencies
//   8. Themes — pureadmin.json declarations + themes install
//
// Progress goes through the reporter the caller passes in.
// ---------------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { dim, green, yellow } = require('../../shared/helpers/formatting-helpers');
const { isUnavailableError } = require('../../shared/providers/http-provider');
const { writeFile, removeDir, copyFile } = require('../../shared/providers/files-provider');
const { DEFAULT_THEMES_DIR } = require('../../shared/constants');
const { toPascalCase, flagToOpt } = require('./naming-helpers');
const preparators = require('./placeholder-mappers');
const { resolveFeatures, buildScaffoldFlags, processTemplatePoints } = require('./feature-mappers');
const { resolveIconMarkup, resolveIconProvider } = require('./icon-mappers');
const { getFlagSpecs } = require('../../command-definitions');
const { getThemes } = require('../themes/themes-provider');
const { installThemes } = require('../themes/themes-manager');
const { runRecipeSteps } = require('./recipe-steps-provider');
const { getPackageManager, runScaffold, installDependencies } = require('./scaffolding-provider');
const { getTemplateSource, mergeTemplateManifest, loadTemplateHelper, getTemplateFile } = require('./template-sources-provider');
const { copyTemplateFiles, renamePlaceholderPaths, substituteInFiles, resolveExtraImports, stripEmptyIconAttributes, removeTemplateArtifacts } = require('./app-files-provider');

// Create the app in <cwd>/<appName>. settings: from toAppSettings.
// Returns { problems, nextSteps } — problems leave the app created but
// incomplete (failed install, failed theme download). Throws on errors that
// stop the build.
async function createApp({ appName, opts, settings, reporter }) {
  const cleanup = { downloadedTemplatePath: null };
  try {
    return await buildApp({ appName, opts, settings, reporter, cleanup });
  } finally {
    // The downloaded template ZIP's temp folder — also when the build failed.
    if (cleanup.downloadedTemplatePath) {
      try { removeDir(cleanup.downloadedTemplatePath); } catch { /* temp folder; best-effort */ }
    }
  }
}

async function buildApp({ appName, opts, settings, reporter, cleanup }) {
  const {
    provenance, companyId, company, preset, template, themeIds, defaultTheme, displayName,
    copyright, logo, includeFontAwesome, includeProfilePanel, includeSettingsPanel,
    skipInstall, verbose, createCommand,
  } = settings;

  const pm = getPackageManager();
  if (pm !== 'npm') reporter.line(`  ${dim('Package manager:')} ${pm}`);

  // Icon provider resolution — phase 1 (pre-recipe).
  //
  // Picks a provider from CLI flags / preset / company. If none of those set one,
  // leaves provider=null so phase 2 (post-recipe, before helper.prepare) can
  // honor the template manifest's declared default (features.icons.cli[].isDefault).
  //
  // Phase 1 also surfaces conflicts early — e.g. --no-icons combined with
  // --font-awesome — so the user sees the error before scaffolding starts.
  let iconProvider, iconProviderSource;
  const initial = resolveIconProvider({ opts, preset, company, companyId, recipe: null });
  // Treat the "no manifest available yet" fallback as pending — phase 2
  // will revisit and honor recipe defaults.
  if (initial.source === 'default (no icon flag)') {
    iconProvider = null;
    iconProviderSource = null;
  } else {
    iconProvider = initial.provider;
    iconProviderSource = initial.source;
  }
  provenance.iconProvider = iconProviderSource;
  provenance.pm = 'auto-detected';
  provenance.defaultMode = opts.defaultMode ? 'CLI flag --default-mode' : 'default "auto"';

  // ──────────────────────────────────────────────────────────────────────
  // Build ctx — the single mutable bag passed through the pipeline.
  // ctx.placeholders is the SOURCE OF TRUTH for __VAR__ substitutions.
  // The template helpers (placeholder-mappers.js) write into it.
  // ──────────────────────────────────────────────────────────────────────
  const ctx = {
    // Raw inputs
    appName,
    opts,
    preset,
    company,
    companyId,

    // Resolved inputs
    displayName,
    copyright,
    logo,
    template,
    themeIds,
    defaultTheme,
    defaultMode: opts.defaultMode || 'auto',   // 'auto' resolves via prefers-color-scheme at runtime
    pm,
    iconProvider,

    // Feature toggles derived from opts/preset/company
    includeFontAwesome,
    includeProfilePanel,
    includeSettingsPanel,
    skipInstall,
    verbose,

    // Populated by later phases
    recipe: null,
    features: {},
    themes: null,          // [{ slug, name, latest, ... }] of the chosen themes
    pages: null,
    pageTypes: null,
    scaffoldFlags: '',
    createCommand: '',

    // Placeholder dictionary — preparators write here, substituteVars reads here
    placeholders: {},

    // Provenance — maps resolved-value keys to human-readable source strings
    // (e.g. `workspace "C:/Git/KM" defaultCompany`, `preset "full"`, `CLI flag --theme`).
    // Used by setProfiles to annotate README values with where they came from.
    provenance,
  };

  // Deprecated: ctx.themesData is the pre-1.4 name of ctx.themes, kept so
  // templates written for CLI ≤ 1.3 keep working. Remove in a later release.
  Object.defineProperty(ctx, 'themesData', {
    get() { return ctx.themes; },
    set(value) { ctx.themes = value; },
    enumerable: false,
  });

  // createCommand is available now (derived from opts, no theme/feature dependencyVersions)
  ctx.createCommand = createCommand;

  // Icon resolution — used by substituteVars for __ICON:name__ patterns.
  // Lucide import tracking needs a mutable map for the resolveExtraImports pass.
  const usedLucideIcons = new Map();
  function resolveIcon(name) {
    return resolveIconMarkup(name, iconProvider, usedLucideIcons, ctx.recipe?.technology);
  }

  /**
   * Substitute placeholders in a text string.
   *
   * Pipeline:
   *   1. Every entry in ctx.placeholders is substituted (__KEY__ form only)
   *   2. `__ICON:name__` is resolved per icon provider
   *
   * All state lives in ctx.placeholders. There are no closure-captured
   * locals — callers update ctx.placeholders directly (via preparators
   * or `preparators.set(ctx, ...)`) before calling substituteVars.
   *
   * For conditional content based on enabled features, use data-pa markers
   * in source files — processTemplatePoints strips blocks for disabled
   * features automatically.
   */
  function substituteVars(text) {
    if (text == null) return text;
    let result = text;

    // 1. Dictionary-driven substitution from ctx.placeholders
    for (const [key, value] of Object.entries(ctx.placeholders)) {
      const str = value == null ? '' : String(value);
      result = result.split(`__${key}__`).join(str);
    }

    // 2. Icon placeholders: __ICON:name__ → provider-specific markup
    result = result.replace(/__ICON:([a-z0-9-]+)__/g, (_, iconName) => {
      return resolveIcon(iconName);
    });

    return result;
  }

  // 1. Fetch template or recipe
  const templateSource = await getTemplateSource({ template, templatePath: opts.templatePath, reporter });
  let recipe = templateSource.recipe;
  cleanup.downloadedTemplatePath = templateSource.downloadedDir;
  // Folder with the template files (--template-path or the downloaded ZIP)
  const effectiveTemplatePath = templateSource.templateDir;

  // Expose the finalized recipe to preparators (setProfiles / getCreateSummary)
  // so they can introspect features and steps (e.g. for demo-pages shadow detection).
  ctx.recipe = recipe;

  const appDir = path.join(process.cwd(), appName);

  // ──────────────────────────────────────────────────────────────────────
  // PREPARE phase — run template.helper.js prepare(ctx, helpers).
  //
  // Every template MUST load a template.helper.js that exports a prepare()
  // function. The template picks which identifier preparators from the
  // CLI's library it needs (e.g. Phoenix calls setAppIdSnake, Svelte
  // doesn't). Custom derivations can be inlined in the same function.
  //
  // Helper lookup order:
  //   1. effectiveTemplatePath/template.helper.js (--template-path or ZIP tmp)
  //   2. bundled templates/<template>/template.helper.js (offline fallback)
  // ──────────────────────────────────────────────────────────────────────
  const templateHelper = loadTemplateHelper({ template, templateDir: effectiveTemplatePath, reporter });

  // Icon provider — phase 2 (post-recipe finalization).
  //
  // If phase 1 left the provider pending (no flag/preset/company), honor the
  // template's declared default via recipe.features.icons.cli[].isDefault.
  // Falls back to 'none' if the manifest doesn't declare one.
  if (iconProvider === null) {
    const finalIcon = resolveIconProvider({ opts, preset, company, companyId, recipe });
    iconProvider = finalIcon.provider;
    iconProviderSource = finalIcon.source;
    ctx.iconProvider = iconProvider;
    provenance.iconProvider = iconProviderSource;
    reporter.detail(dim(`    iconProvider resolved: ${iconProvider} (${iconProviderSource})`));
  }

  templateHelper.prepare(ctx, preparators);
  if (verbose) {
    const keys = Object.keys(ctx.placeholders).sort();
    reporter.line(dim(`    helper.prepare() set ${keys.length} placeholder(s): ${keys.join(', ')}`));
  }

  // CREATE_COMMAND placeholder is populated after prepare so templates can
  // override it in their prepare() function if desired.
  if (!('CREATE_COMMAND' in ctx.placeholders)) {
    preparators.setCreateCommand(ctx);
  }

  // Helper: resolve features and build __SCAFFOLD_FLAGS__ from current recipe
  // Must be called after the final recipe.features is known (which may differ
  // between the template-path and scaffold-only branches).
  function setupFeatureState() {
    const enabled = resolveFeatures(recipe?.features, opts, preset);
    const scaffoldFlagsStr = buildScaffoldFlags(recipe?.features, enabled);
    // Update ctx + placeholder dict
    ctx.features = enabled;
    ctx.scaffoldFlags = scaffoldFlagsStr;
    preparators.setScaffoldFlags(ctx);
    if (opts.verbose && Object.keys(enabled).length > 0) {
      const enabledList = Object.entries(enabled).filter(([_, v]) => v).map(([k]) => k).join(', ');
      const disabledList = Object.entries(enabled).filter(([_, v]) => !v).map(([k]) => k).join(', ');
      if (enabledList) reporter.line(dim(`    features (on):  ${enabledList}`));
      if (disabledList) reporter.line(dim(`    features (off): ${disabledList}`));
      if (scaffoldFlagsStr) reporter.line(dim(`    __SCAFFOLD_FLAGS__ = ${scaffoldFlagsStr}`));
    }
    return enabled;
  }

  // Helper: run a recipe.scaffold.command (with substituteVars and fallback support)
  function runScaffoldCommand() {
    const svInstallFlag = skipInstall ? '--no-install' : `--install ${pm}`;
    const scaffoldCmd = (recipe?.scaffold?.command || `npx sv create {{APP_ID}} --template minimal --types ts --no-add-ons --no-install`)
      .replace('--no-install', svInstallFlag);
    const scaffoldFallback = recipe?.scaffold?.fallback || `npm create svelte@latest {{APP_ID}} -- --template skeleton --types ts`;

    reporter.line(`  Running ${template} scaffold...`);
    reporter.detail(dim(`    command: ${substituteVars(scaffoldCmd)}`));
    runScaffold({ command: substituteVars(scaffoldCmd), fallbackCommand: substituteVars(scaffoldFallback), cwd: process.cwd() });
  }

  // Validate passthrough flags — once recipe.features is final (right after
  // setupFeatureState), check that every unknown --flag the user passed matches
  // a declared feature. Runs before scaffolding/copying, so a typo like
  // --no-ectp or --profil-panel doesn't leave a half-created app behind.
  function validateUnknownFlags() {
    // Every flag the CLI defines (lib/command-definitions.js) is known.
    const knownOpts = new Set([...getFlagSpecs().values()].map(spec => spec.optKey));

    // Collect valid feature flags from recipe.features (both `cli` enable and
    // `cliDisable` opt-out flags count as valid).
    const featureOpts = new Set();
    for (const [, feat] of Object.entries(recipe?.features || {})) {
      if (typeof feat.cli === 'string') {
        featureOpts.add(flagToOpt(feat.cli));
      } else if (Array.isArray(feat.cli)) {
        for (const entry of feat.cli) {
          const flag = typeof entry === 'string' ? entry : entry.flag;
          if (flag) featureOpts.add(flagToOpt(flag));
        }
      }
      if (typeof feat.cliDisable === 'string') {
        featureOpts.add(flagToOpt(feat.cliDisable));
      }
    }

    const unknownFlags = [];
    for (const key of Object.keys(opts)) {
      if (!knownOpts.has(key) && !featureOpts.has(key)) {
        // Convert camelCase back to --kebab for display
        const flag = '--' + key.replace(/[A-Z]/g, c => '-' + c.toLowerCase());
        unknownFlags.push(flag);
      }
    }

    if (unknownFlags.length > 0) {
      const lines = [`unknown flag(s): ${unknownFlags.join(', ')}`];
      if (featureOpts.size > 0) {
        const featureFlagList = [...featureOpts].map(k => '--' + k.replace(/[A-Z]/g, c => '-' + c.toLowerCase())).sort();
        lines.push(`Template "${template}" supports: ${featureFlagList.join(', ')}`);
      }
      lines.push(`Run ${dim('pureadmin help create')} to see all options.`);
      throw new Error(lines.join('\n  '));
    }
  }

  // 2. Scaffold or copy template
  let resolvedFeatures;
  if (effectiveTemplatePath) {
    // Template path (local or downloaded) — supports both flat layout and template/ subfolder
    const srcDir = path.resolve(effectiveTemplatePath);
    if (!fs.existsSync(srcDir)) throw new Error(`Template path not found: ${srcDir}`);

    // Read template manifest from root (before copying)
    // Read template manifest — merge into recipe (template manifest takes priority for features/pageTypes)
    recipe = mergeTemplateManifest(recipe, srcDir);

    // Resolve features now that the merged recipe is final
    resolvedFeatures = setupFeatureState();
    validateUnknownFlags();

    // If recipe.scaffold.runFirst is set, run the scaffold command BEFORE copying
    // template files. This lets templates like phoenix-liveview run `mix phx.new`
    // and then layer customizations on top.
    if (recipe?.scaffold?.runFirst && recipe?.scaffold?.command) {
      runScaffoldCommand();
    }

    // If template/ subfolder exists, copy only that; otherwise copy the whole dir (legacy)
    const templateSubdir = path.join(srcDir, 'template');
    const copyFrom = fs.existsSync(templateSubdir) ? templateSubdir : srcDir;
    reporter.line(`  Copying template from ${dim(copyFrom)}...`);
    copyTemplateFiles(copyFrom, appDir);

    // Rename files/folders whose names contain placeholders
    // (e.g. lib/__APP_ID_SNAKE___web/ → lib/test_app_web/), merging into
    // folders a runFirst scaffold already created.
    renamePlaceholderPaths(appDir, substituteVars, reporter);

    // Copy template.helper.js to appDir so processTemplatePoints can find it
    const helperSrc = path.join(srcDir, 'template.helper.js');
    if (fs.existsSync(helperSrc)) {
      copyFile(helperSrc, path.join(appDir, 'template.helper.js'));
    }

    reporter.line(green(`  Template copied (${recipe?.displayName || template})`));
  } else {
    // Scaffold from scratch — resolve features first so __SCAFFOLD_FLAGS__ is available
    resolvedFeatures = setupFeatureState();
    validateUnknownFlags();
    runScaffoldCommand();
  }

  // 3. Fetch theme data for template variables
  reporter.partial(`  Fetching theme data... `);
  let themes;
  try {
    themes = (await getThemes()).filter(t => themeIds.includes(t.slug));
    reporter.line(green(`${themes.length} theme(s)`));
  } catch (err) {
    // Defaults only when the server can't be reached; anything else is an error.
    if (!isUnavailableError(err)) throw err;
    reporter.line(yellow('failed, using defaults'));
    themes = themeIds.map(id => ({
      slug: id,
      name: id.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' '),
      latest: 'latest'
    }));
  }


  // 4. Populate late-bound ctx fields (theme data + pages).
  // Templates render these into placeholders in their prepare() or via
  // late-bound rendering after this point. The CLI populates the RAW DATA
  // on ctx; rendering is the template's job.
  ctx.themes = themes;
  ctx.pageTypes = recipe?.pageTypes || {};
  ctx.pages = (preset?.pages) || recipe?.defaultPages || [{ type: 'dashboard', label: 'Dashboard' }];
  const pageTypes = ctx.pageTypes;
  const pages = ctx.pages;

  // Call the template's late-bound rendering if it has one.
  // This lets templates call getSidebarItems / getThemeOptions etc.
  // AFTER ctx.themes and ctx.pages are populated.
  if (templateHelper && typeof templateHelper.prepareLate === 'function') {
    templateHelper.prepareLate(ctx, preparators);
  }

  // Generate page route steps.
  // Each page type must declare `file` (template source path) and `route`
  // (destination path pattern). Both support placeholder substitution via
  // substituteVars (so `lib/__APP_ID_SNAKE___web/live/__PAGE_ENTITY___live.ex`
  // resolves correctly after prepare runs).
  const pageSteps = pages.map(p => {
    const pageTypeDefinition = pageTypes[p.type];
    if (!pageTypeDefinition || !pageTypeDefinition.file || !pageTypeDefinition.route) {
      reporter.detail(dim(`    skipping page "${p.type}": missing pageType, file, or route`));
      return null;
    }
    const entity = p.entity || p.type;
    // Module name from entity: kebab/snake_case → PascalCase. e.g. "users" → "Users", "user_profile" → "UserProfile"
    const pageModule = toPascalCase(entity);
    // Route supports {{entity}} (raw) and {{module}} (PascalCase) substitutions
    const route = pageTypeDefinition.route
      .replace(/\{\{entity\}\}/g, entity)
      .replace(/\{\{module\}\}/g, pageModule);
    return {
      action: 'create',
      path: route,
      template: pageTypeDefinition.file,
      _pageLabel: p.label || pageTypeDefinition.defaultLabel || entity,
      _pageEntity: entity,
      _pageModule: pageModule,
    };
  }).filter(Boolean);

  // 6. If using template path, substitute placeholders in all copied files
  if (effectiveTemplatePath) {
    reporter.line(`  Substituting placeholders...`);
    substituteInFiles(appDir, substituteVars, reporter);

    // Second pass: resolve __EXTRA_IMPORTS__ per file based on which Lucide icons it uses.
    // Only Svelte/Vite layouts (src/) use it; other technologies (e.g. Phoenix) don't.
    if (fs.existsSync(path.join(appDir, 'src'))) {
      resolveExtraImports(path.join(appDir, 'src'), { iconProvider, usedLucideIcons });
    }
  }

  // 7. Execute recipe steps + page steps
  // Feature flags — used by create-if steps and processTemplatePoints.
  // Sourced from template.json features resolved via resolveFeatures().
  // Icons are a special case: derive from the finalized iconProvider so
  // template-default selection (e.g. FA default for elixir-phoenix-liveview)
  // is honored even when no CLI flag was passed.
  //
  // Synthetic per-provider flags (`font-awesome`, `heroicons`, `lucide`)
  // exist so recipe steps can gate provider-specific scaffold — e.g.
  // `{ if: "lucide" }` to ship an icon_callback module + SVG assets.
  const featureFlags = { ...(resolvedFeatures || {}) };
  featureFlags['icons'] = iconProvider !== 'none';
  featureFlags['font-awesome'] = iconProvider === 'font-awesome';
  featureFlags['heroicons'] = iconProvider === 'heroicons';
  featureFlags['lucide'] = iconProvider === 'lucide';

  // Steps pipeline: templates declare their steps in recipe.steps.
  // Page steps are appended automatically from resolved pageTypes.
  const allSteps = [...(recipe?.steps || []), ...pageSteps];
  // When using template path, skip 'create' steps for non-page files (those
  // are already copied from template/). Page creates and non-create steps
  // (patch/json-merge/call/delete) still run.
  const steps = effectiveTemplatePath
    ? allSteps.filter(s => s.action !== 'create' || s._pageLabel)
    : allSteps;

  const getStepTemplateFile = (fileName) => getTemplateFile({ fileName, template, templateDir: effectiveTemplatePath });

  await runRecipeSteps({
    steps,
    appDir,
    featureFlags,
    placeholders: ctx.placeholders,
    substitute: substituteVars,
    getTemplateFile: getStepTemplateFile,
    templateOperations: templateHelper?.operations,
    reporter,
  });

  // 6. Process template points — remove disabled feature blocks
  reporter.line();
  reporter.line(`  Processing template features...`);
  processTemplatePoints({ appDir, features: recipe?.features, enabledFeatures: featureFlags, reporter });
  removeTemplateArtifacts(appDir);

  // 6b. Strip leftover icon mentions when iconProvider is 'none'.
  // After substitution, per-provider placeholders resolve to "" — leaving
  // visible `icon=""` attrs and (for Phoenix) inline space where __ICON:name__
  // used to be. Sweep those out so the generated source has no mention of
  // icons at all, matching --no-icons intent.
  if (iconProvider === 'none') {
    const strippedCount = stripEmptyIconAttributes(appDir, reporter);
    if (strippedCount > 0) reporter.line(`  Stripped icon references from ${strippedCount} file(s) ${dim('(--no-icons)')}`);
  }

  // 7. Install dependencies (npm-based templates only).
  // Skipped when:
  //   - --no-install flag is set
  //   - the project has no root package.json (e.g. Phoenix, Rails — they manage dependencyVersions differently)
  //   - recipe.dependencies is explicitly set to false
  const hasRootPackageJson = fs.existsSync(path.join(appDir, 'package.json'));
  // Problems that leave the app created but incomplete. Reported after the
  // next steps, then thrown so the exit code is non-zero.
  const problems = [];
  let isInstallFailed = false;
  const skipDeps = skipInstall || recipe?.dependencies === false || !hasRootPackageJson;

  if (skipDeps) {
    if (skipInstall) {
      reporter.line();
      reporter.line(dim(`  Skipping install (--no-install). Run "${pm} install" manually.`));
    } else if (!hasRootPackageJson && verbose) {
      reporter.line(dim(`  No root package.json — skipping npm dependency install (template manages dependencyVersions elsewhere).`));
    }
  } else {
    const dependencyVersions = { ...(recipe?.dependencies || {
      '@keenmate/svelte-pure-admin': 'latest',
      '@keenmate/pure-admin-core': 'latest'
    }) };
    if (iconProvider === 'lucide') dependencyVersions['@lucide/svelte'] = 'next';
    reporter.line();
    reporter.line(`  Installing dependencies...` + (pm !== 'npm' ? dim(` (${pm})`) : ''));
    try {
      installDependencies({ appDir, packageManager: pm, dependencies: dependencyVersions });
    } catch {
      reporter.line(yellow(`  ${pm} install failed — run it manually`));
      isInstallFailed = true;
      problems.push(`${pm} install failed`);
    }
  }

  // 7. Write pureadmin.json declarations + run `themes install` to download
  //    themes and create the lockfile. Same flow a fresh-cloned project would
  //    use: declarations (themesDir + slugs) are the source of truth; install
  //    resolves them against the API filtered by the project's pure-admin-core
  //    version, downloads, and writes pureadmin.lock.json.
  const themesDir = recipe?.themeSetup?.themesDir || DEFAULT_THEMES_DIR;
  const declarations = {
    themesDir,
    themes: Object.fromEntries(themeIds.map(id => [id, {}])),
  };
  writeFile(path.join(appDir, 'pureadmin.json'), JSON.stringify(declarations, null, 2) + '\n');

  reporter.line();
  const installResult = await installThemes({ projectDir: appDir, reporter });
  // Partial theme failure leaves the project usable — keep going so the user
  // gets the next steps, and report it as a problem at the end.
  if (installResult && installResult.failed > 0) {
    reporter.line(yellow(`  ${installResult.failed} theme(s) failed to install — re-run "${pm === 'bun' ? 'bunx' : 'npx'} @keenmate/pureadmin themes install" inside the project to retry.`));
    problems.push(`${installResult.failed} theme(s) failed to install`);
  }

  // 8. Done
  const runCmd = pm === 'bun' ? 'bun run' : `${pm} run`;
  const defaultInstructions = [`cd ${appName}`];
  const needsManualInstall = skipInstall || isInstallFailed;
  if (needsManualInstall) defaultInstructions.push(`${pm} install`);
  defaultInstructions.push(`${runCmd} dev`, 'Open http://localhost:5173');
  let instructions;
  if (recipe?.instructions) {
    instructions = recipe.instructions.map(i =>
      substituteVars(i).replace(/\bnpm run\b/g, runCmd)
    );
    if (needsManualInstall) instructions.splice(1, 0, `${pm} install`);
  } else {
    instructions = defaultInstructions;
  }

  return {
    problems,
    nextSteps: instructions.map(instruction => substituteVars(instruction)),
  };
}

module.exports = { createApp };
