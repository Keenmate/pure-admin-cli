// ---------------------------------------------------------------------------
// App settings mappers — resolve what `create` builds from CLI flags, the
// chosen preset, the company profile (--company or the workspace the command
// runs in) and config.create defaults, in that order of precedence. Each
// value's source is recorded in provenance for the generated README.
// ---------------------------------------------------------------------------
const { toTitleCase } = require('./naming-helpers');

// The workspace (config.workspaces) the folder is in — the longest matching
// path prefix, case-insensitive: { path, defaultCompany, companies } or null.
// A workspace may be a bare company id string.
function getWorkspaceForPath(workspaces, folderPath) {
  const normalizedFolder = folderPath.replace(/\\/g, '/').toLowerCase();
  const workspacePaths = Object.keys(workspaces || {}).sort((a, b) => b.length - a.length);
  for (const workspacePath of workspacePaths) {
    const normalizedWorkspace = workspacePath.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
    // Whole folders only: C:/Git/KMX is not in the workspace C:/Git/KM.
    if (normalizedFolder === normalizedWorkspace || normalizedFolder.startsWith(normalizedWorkspace + '/')) {
      const workspace = workspaces[workspacePath];
      return typeof workspace === 'string'
        ? { path: workspacePath, defaultCompany: workspace, companies: [workspace] }
        : { path: workspacePath, ...workspace };
    }
  }
  return null;
}

function toAppSettings({ appName, opts, config, cwd }) {
  // Provenance — tracks where each resolved value came from so the README
  // can show "value (source)" annotations. Keys match ctx fields.
  const provenance = {};

  // Resolve company from --company flag or workspace path
  let companyId = opts.company;
  let companyWorkspacePath = null;
  if (opts.company) {
    provenance.company = `CLI flag --company`;
  } else if (!companyId) {
    const workspace = getWorkspaceForPath(config.workspaces, cwd);
    if (workspace) {
      companyId = workspace.defaultCompany;
      companyWorkspacePath = workspace.path;
      if (companyId) provenance.company = `workspace "${workspace.path}" defaultCompany`;
    }
  }
  const company = companyId ? (config.companies || {})[companyId] : null;
  const preset = opts.preset ? (config.presets || {})[opts.preset] : null;
  // A misspelled name would build the app without that branding, silently.
  if (opts.company && !company) {
    throw new Error(`Company "${opts.company}" not found. Available: ${Object.keys(config.companies || {}).join(', ') || 'none (see pureadmin profiles)'}`);
  }
  if (opts.preset && !preset) {
    throw new Error(`Preset "${opts.preset}" not found. Available: ${Object.keys(config.presets || {}).join(', ') || 'none'}`);
  }
  if (opts.preset) provenance.preset = 'CLI flag --preset';
  const fallback = config.create || {};

  // Merge: CLI flags > preset > company > config.create defaults.
  // Returns both the resolved value and its source for provenance tracking.
  function resolveWithSource(key, cliVal, cliFlag) {
    if (cliVal !== undefined) return { value: cliVal, source: cliFlag ? `CLI flag ${cliFlag}` : 'CLI flag' };
    if (preset && preset[key] !== undefined) return { value: preset[key], source: `preset "${opts.preset}"` };
    if (company && company[key] !== undefined) return { value: company[key], source: `company "${companyId}"` };
    if (fallback[key] !== undefined) return { value: fallback[key], source: 'config.create defaults' };
    return { value: undefined, source: null };
  }
  function resolve(key, cliVal) {
    return resolveWithSource(key, cliVal).value;
  }

  // Track provenance for each resolved value
  const templateResolution = resolveWithSource('template', opts.template, '--template');
  const template = templateResolution.value || 'svelte-sveltekit';
  provenance.template = templateResolution.source || 'default (svelte-sveltekit)';

  let themesResolution;
  if (opts.themes !== undefined) themesResolution = { value: opts.themes, source: 'CLI flag --themes' };
  else if (preset?.themes !== undefined) themesResolution = { value: preset.themes, source: `preset "${opts.preset}"` };
  else if (company?.defaultThemes !== undefined) themesResolution = { value: company.defaultThemes, source: `company "${companyId}"` };
  else if (fallback.defaultThemes !== undefined) themesResolution = { value: fallback.defaultThemes, source: 'config.create defaults' };
  else themesResolution = { value: 'corporate,audi,dark', source: 'built-in default' };
  const themeIds = themesResolution.value.split(',').map(s => s.trim());
  provenance.themes = themesResolution.source;

  let defaultThemeResolution;
  if (opts.theme !== undefined) defaultThemeResolution = { value: opts.theme, source: 'CLI flag --theme' };
  else if (preset?.defaultTheme !== undefined) defaultThemeResolution = { value: preset.defaultTheme, source: `preset "${opts.preset}"` };
  else if (company?.defaultTheme !== undefined) defaultThemeResolution = { value: company.defaultTheme, source: `company "${companyId}"` };
  else defaultThemeResolution = { value: themeIds[0], source: 'first of themes' };
  const defaultTheme = defaultThemeResolution.value;
  provenance.defaultTheme = defaultThemeResolution.source;

  let displayName, displayNameSource;
  if (opts.name) { displayName = opts.name; displayNameSource = 'CLI flag --name'; }
  else if (company?.name) { displayName = company.name; displayNameSource = `company "${companyId}"`; }
  else { displayName = toTitleCase(appName); displayNameSource = 'derived from app name'; }
  provenance.displayName = displayNameSource;

  const copyrightResolution = resolveWithSource('copyright', undefined);
  const copyright = copyrightResolution.value || displayName;
  provenance.copyright = copyrightResolution.source || `derived from display name`;

  const logo = resolve('logo') || '';
  const includeFontAwesome = opts.fontAwesome || resolve('fontAwesome') || false;
  const includeProfilePanel = opts.profilePanel || resolve('profilePanel') || false;
  const includeSettingsPanel = opts.settingsPanel || resolve('settingsPanel') || false;
  const skipInstall = opts.noInstall || false;
  const verbose = opts.verbose || false;

  // Build the full create-invocation string so templates can embed it in README.
  // Captures the actual flags the user (or wizard) chose, so the command is
  // reproducible and auditable after the fact.
  function buildCreateCommand() {
    const parts = ['npx @keenmate/pureadmin create', appName];
    if (opts.name) parts.push(`--name "${opts.name}"`);
    if (template) parts.push(`--template ${template}`);
    if (themeIds && themeIds.length) parts.push(`--themes ${themeIds.join(',')}`);
    if (opts.theme && opts.theme !== themeIds[0]) parts.push(`--theme ${opts.theme}`);
    if (includeFontAwesome) parts.push('--font-awesome');
    if (opts.lucide) parts.push('--lucide');
    if (opts.heroicons) parts.push('--heroicons');
    if (opts.fluentUi) parts.push('--fluent-ui');
    if (opts.noIcons) parts.push('--no-icons');
    if (includeProfilePanel) parts.push('--profile-panel');
    if (includeSettingsPanel) parts.push('--settings-panel');
    // Use resolved companyId (includes workspace-auto-detected) so the command
    // is reproducible outside the current workspace directory.
    if (companyId) parts.push(`--company ${companyId}`);
    if (opts.preset) parts.push(`--preset ${opts.preset}`);
    if (opts.defaultMode) parts.push(`--default-mode ${opts.defaultMode}`);
    if (opts.defaultVariant) parts.push(`--default-variant ${opts.defaultVariant}`);
    // Passthrough flags — any unknown --foo captured in opts that doesn't already
    // map to one of the explicit flags above. Covers feature-defined flags like --no-ecto.
    const handledOpts = new Set([
      'template', 'templatePath', 'themes', 'theme', 'fontAwesome', 'lucide', 'heroicons', 'fluentUi', 'noIcons',
      'profilePanel', 'settingsPanel', 'company', 'preset', 'verbose', 'noInstall',
      'noBuild', 'noMakefile', 'name', 'server', 'local', 'offline', 'dir', 'output',
      'version', 'apiKey', 'defaultMode', 'defaultVariant',
    ]);
    for (const [key, val] of Object.entries(opts)) {
      if (handledOpts.has(key)) continue;
      // Convert camelCase back to --kebab-case
      const flag = '--' + key.replace(/[A-Z]/g, c => '-' + c.toLowerCase());
      if (val === true) parts.push(flag);
      else if (val !== false && val != null) parts.push(`${flag} ${val}`);
    }
    return parts.join(' ');
  }
  const createCommand = buildCreateCommand();

  return {
    provenance,
    companyId,
    company,
    preset,
    template,
    themeIds,
    defaultTheme,
    displayName,
    copyright,
    logo,
    includeFontAwesome,
    includeProfilePanel,
    includeSettingsPanel,
    skipInstall,
    verbose,
    createCommand,
  };
}

module.exports = { getWorkspaceForPath, toAppSettings };
