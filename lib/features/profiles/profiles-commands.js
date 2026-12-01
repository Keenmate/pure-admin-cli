// ---------------------------------------------------------------------------
// profiles + presets commands — manage ~/.pureadmin.json entries
// ---------------------------------------------------------------------------
const { bold, dim, cyan, green } = require('../../shared/helpers/formatting-helpers');
const { getUserConfigPath, getUserConfig, saveUserConfig } = require('../../shared/providers/config-provider');

// ── pureadmin profiles ──
async function routeProfiles(subArgs) {
  const sub = subArgs[0];
  const userConfig = getUserConfig();

  if (!sub || sub === 'help') {
    const { formatCommandHelp, formatSubcommandHelp } = require('../../help');
    const { commands: commandDefinitions } = require('../../command-definitions');
    const helpTarget = subArgs[1];
    if (helpTarget && commandDefinitions.profiles.subcommands?.[helpTarget]) {
      console.log(formatSubcommandHelp('profiles', helpTarget, commandDefinitions.profiles.subcommands[helpTarget]));
    } else {
      console.log(formatCommandHelp('profiles', commandDefinitions.profiles));
    }
    return;
  }

  if (sub === 'show') {
    const id = subArgs[1];
    if (!id) throw new Error('Usage: pureadmin profiles show <id>');
    const company = userConfig.companies?.[id];
    if (!company) throw new Error(`Profile "${id}" not found.`);
    console.log(`\n  ${bold(id)}\n`);
    if (company.name) console.log(`  ${dim('Name:')}       ${company.name}`);
    if (company.copyright) console.log(`  ${dim('Copyright:')}  ${company.copyright}`);
    if (company.defaultTheme) console.log(`  ${dim('Theme:')}      ${company.defaultTheme}`);
    if (company.defaultThemes) console.log(`  ${dim('Themes:')}     ${company.defaultThemes}`);
    for (const [workspacePath, workspaceEntry] of Object.entries(userConfig.workspaces || {})) {
      const isMatch = (typeof workspaceEntry === 'string' && workspaceEntry === id) || workspaceEntry?.companies?.includes(id);
      if (isMatch) {
        const isDefault = (typeof workspaceEntry === 'string') || workspaceEntry?.defaultCompany === id;
        console.log(`  ${dim('Workspace:')}  ${workspacePath}${isDefault ? dim(' (default)') : ''}`);
      }
    }
    console.log();
    return;
  }

  if (sub === 'delete') {
    const id = subArgs[1];
    if (!id) throw new Error('Usage: pureadmin profiles delete <id>');
    if (!userConfig.companies?.[id]) throw new Error(`Profile "${id}" not found.`);
    delete userConfig.companies[id];
    // Also remove from workspaces
    for (const [workspacePath, workspaceEntry] of Object.entries(userConfig.workspaces || {})) {
      if (typeof workspaceEntry === 'string' && workspaceEntry === id) delete userConfig.workspaces[workspacePath];
      else if (workspaceEntry?.companies) {
        workspaceEntry.companies = workspaceEntry.companies.filter(c => c !== id);
        if (workspaceEntry.defaultCompany === id) workspaceEntry.defaultCompany = workspaceEntry.companies[0] || null;
      }
    }
    saveUserConfig(userConfig);
    console.log(`\n  ${green('Removed')} profile "${id}".\n`);
    return;
  }

  if (sub !== 'list') throw new Error(`Unknown profiles subcommand: ${sub}. Available: list, show, delete`);

  // list
  const companies = userConfig.companies || {};
  const workspaces = userConfig.workspaces || {};
  const entries = Object.entries(companies);

  if (entries.length === 0) {
    console.log(`\n  No company profiles configured.\n`);
    console.log(`  Add one to ${dim(getUserConfigPath())}:\n`);
    console.log(dim(`  {
    "companies": {
      "mycompany": {
        "name": "My Company",
        "copyright": "© 2026 My Company",
        "defaultThemes": "corporate,dark",
        "defaultTheme": "corporate"
      }
    }
  }`));
    console.log();
    return;
  }

  console.log(bold(`\n  ${entries.length} profile(s)\n`));

  for (const [id, company] of entries) {
    // Find workspace associations
    const workspaceMatches = [];
    for (const [workspacePath, workspaceEntry] of Object.entries(workspaces)) {
      if (typeof workspaceEntry === 'string' && workspaceEntry === id) workspaceMatches.push({ path: workspacePath, isDefault: true });
      else if (workspaceEntry?.companies?.includes(id)) workspaceMatches.push({ path: workspacePath, isDefault: workspaceEntry.defaultCompany === id });
    }

    console.log(`  ${cyan(id.padEnd(20))} ${company.name || id}`);
    if (company.copyright) console.log(`  ${' '.repeat(20)} ${dim(company.copyright)}`);
    if (company.defaultThemes) console.log(`  ${' '.repeat(20)} ${dim('themes: ' + company.defaultThemes)}`);
    for (const workspaceEntry of workspaceMatches) {
      console.log(`  ${' '.repeat(20)} ${dim('workspace: ' + workspaceEntry.path)}${workspaceEntry.isDefault ? dim(' (default)') : ''}`);
    }
    console.log();
  }
}

// ── pureadmin presets ──
async function routePresets(subArgs) {
  const sub = subArgs[0];
  const userConfig = getUserConfig();

  if (!sub || sub === 'help') {
    const { formatCommandHelp } = require('../../help');
    const { commands: commandDefinitions } = require('../../command-definitions');
    console.log(formatCommandHelp('presets', commandDefinitions.presets));
    return;
  }

  if (sub === 'delete') {
    const name = subArgs[1];
    if (!name) throw new Error('Usage: pureadmin presets delete <name>');
    if (!userConfig.createPresets?.[name]) throw new Error(`Preset "${name}" not found.`);
    delete userConfig.createPresets[name];
    saveUserConfig(userConfig);
    console.log(`\n  ${green('Removed')} preset "${name}".\n`);
    return;
  }

  if (sub === 'show') {
    const name = subArgs[1];
    if (!name) throw new Error('Usage: pureadmin presets show <name>');
    const preset = userConfig.createPresets?.[name];
    if (!preset) throw new Error(`Preset "${name}" not found.`);
    console.log(`\n  ${bold(name)}\n`);
    console.log(`  ${dim('Template:')}  ${preset.templateId || '?'}`);
    if (preset.company) console.log(`  ${dim('Company:')}   ${preset.company}`);
    if (preset.themes?.length) console.log(`  ${dim('Themes:')}    ${preset.themes.join(', ')}`);
    if (preset.defaultTheme) console.log(`  ${dim('Default:')}   ${preset.defaultTheme}${preset.defaultVariant ? ' / ' + preset.defaultVariant : ''} (${preset.defaultMode || 'dark'})`);
    const features = preset.features || {};
    const enabled = Object.entries(features).filter(([, v]) => v.enabled && v.flag).map(([, v]) => v.flag);
    if (enabled.length) console.log(`  ${dim('Features:')}  ${enabled.join(' ')}`);
    console.log();
    return;
  }

  if (sub !== 'list') throw new Error(`Unknown presets subcommand: ${sub}. Available: list, show, delete`);

  // list
  const presets = userConfig.createPresets || {};
  const entries = Object.entries(presets);

  // Also show legacy presets
  const legacyPresets = userConfig.presets || {};
  const legacyEntries = Object.entries(legacyPresets);

  if (entries.length === 0 && legacyEntries.length === 0) {
    console.log(`\n  No presets saved. Run ${cyan('pureadmin create')} and save one at the end.\n`);
    return;
  }

  if (entries.length > 0) {
    console.log(bold(`\n  ${entries.length} create preset(s)\n`));
    for (const [name, preset] of entries) {
      const parts = [];
      if (preset.templateId) parts.push(preset.templateId);
      const flags = Object.entries(preset.features || {})
        .filter(([, v]) => v.enabled && v.flag)
        .map(([, v]) => v.flag.replace('--', ''));
      if (flags.length) parts.push(flags.join(', '));
      if (preset.themes?.length) parts.push(preset.themes.join('+'));
      console.log(`  ${cyan(name.padEnd(20))} ${dim(parts.join(' · '))}`);
    }
    console.log();
  }

  if (legacyEntries.length > 0) {
    console.log(bold(`  ${legacyEntries.length} company preset(s)`) + dim(' (legacy --preset flag)\n'));
    for (const [name, preset] of legacyEntries) {
      const parts = [];
      if (preset.fontAwesome) parts.push('FA');
      if (preset.profilePanel) parts.push('profile');
      if (preset.pages?.length) parts.push(`${preset.pages.length} pages`);
      console.log(`  ${cyan(name.padEnd(20))} ${dim(parts.join(', '))}`);
    }
    console.log();
  }
}

module.exports = { routeProfiles, routePresets };
