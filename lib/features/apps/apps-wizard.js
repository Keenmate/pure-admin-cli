// ---------------------------------------------------------------------------
// Interactive create wizard using @clack/prompts
// ---------------------------------------------------------------------------
const { bold, dim, green } = require('../../shared/helpers/formatting-helpers');
const { fetchJson, isUnavailableError } = require('../../shared/providers/http-provider');
const { config, getUserConfig, saveUserConfig } = require('../../shared/providers/config-provider');
const { getWorkspaceForPath } = require('./app-settings-mappers');

function getLastCreate() {
  return getUserConfig().lastCreate || {};
}

function getSavedPresets() {
  const userConfig = getUserConfig();
  return userConfig.createPresets || {};
}

function saveLastCreate(selections) {
  const userConfig = getUserConfig();
  userConfig.lastCreate = selections;
  saveUserConfig(userConfig);
}

function savePreset(name, selections) {
  const userConfig = getUserConfig();
  userConfig.createPresets = userConfig.createPresets || {};
  userConfig.createPresets[name] = selections;
  saveUserConfig(userConfig);
}

function ifAvailable(saved, available) {
  return saved && available.includes(saved) ? saved : undefined;
}

function describePreset(preset, templates) {
  const parts = [];
  const tpl = templates.find(t => t.id === preset.templateId);
  if (tpl) parts.push(tpl.name);
  else if (preset.templateId) parts.push(preset.templateId);

  // Enabled features
  const features = preset.features || {};
  const enabled = Object.entries(features)
    .filter(([, v]) => v.enabled && v.flag)
    .map(([, v]) => {
      if (v.flag === '--font-awesome') return 'FA';
      if (v.flag === '--lucide') return 'Lucide';
      if (v.flag === '--profile-panel') return 'profile';
      if (v.flag === '--settings-panel') return 'settings';
      return v.flag.replace('--', '');
    });
  if (enabled.length > 0) parts.push(enabled.join(', '));

  // Themes
  const themes = preset.themes || [];
  if (themes.length > 0) parts.push(themes.join('+'));

  return parts.join(' · ') || '';
}

// Templates and theme slugs for the wizard. An unreachable server (or a 404)
// gives empty lists; anything else (5xx, a server too old for this CLI) is an
// error — swallowing it would hide the max-compat hard fail.
async function loadWizardData() {
  const emptyWhenUnavailable = empty => (err) => {
    if (isUnavailableError(err)) return empty;
    throw err;
  };
  const [templatesResult, themesResult] = await Promise.all([
    fetchJson('/api/templates').catch(emptyWhenUnavailable({ templates: [] })),
    fetchJson('/api/themes').catch(emptyWhenUnavailable({ themes: [] })),
  ]);
  return {
    templates: templatesResult?.templates || [],
    availableThemes: (themesResult?.themes || []).map(t => t.slug || t.id),
  };
}

async function runWizard(opts) {
  const { intro, outro, text, select, multiselect, confirm, note, isCancel, cancel, spinner, log } = await import('@clack/prompts');
  const last = getLastCreate();
  const s = spinner();

  intro(bold('pureadmin create'));

  // ── 1. Load data in parallel ──
  s.start('Loading...');
  let templates, availableThemes;
  try {
    ({ templates, availableThemes } = await loadWizardData());
  } catch (err) {
    s.stop('Could not load templates');
    throw err;
  }
  s.stop(`${templates.length} template(s), ${availableThemes.length} theme(s)`);

  if (templates.length === 0) {
    throw new Error('No templates available. Check your --server URL.');
  }

  // ── 1b. Offer saved presets ──
  const savedPresets = getSavedPresets();
  const presetNames = Object.keys(savedPresets);
  let loadedPreset = null;

  if (presetNames.length > 0 || last.templateId) {
    const presetOptions = [
      { value: '', label: 'New', hint: 'configure from scratch' },
    ];
    if (last.templateId) {
      presetOptions.push({
        value: '__last__',
        label: 'Last used',
        hint: describePreset(last, templates),
      });
    }
    for (const name of presetNames) {
      presetOptions.push({
        value: name,
        label: name,
        hint: describePreset(savedPresets[name], templates),
      });
    }

    const picked = await select({
      message: 'Preset',
      options: presetOptions,
    });
    if (isCancel(picked)) { cancel('Cancelled.'); process.exit(0); }

    if (picked === '__last__') {
      loadedPreset = last;
    } else if (picked && savedPresets[picked]) {
      loadedPreset = savedPresets[picked];
    }
  }

  // If preset loaded, use its values as defaults (user can still override via prompts)
  const defaults = loadedPreset || last;

  // ── 2. Company profile (if configured) ──
  const allCompanies = Object.keys(config.companies || {});
  let company = null;

  // Auto-detect workspace from cwd → filter companies + preselect default
  const workspace = getWorkspaceForPath(config.workspaces, process.cwd());

  // Filter to workspace companies if matched, otherwise show all
  const companies = workspace?.companies
    ? workspace.companies.filter(c => allCompanies.includes(c))
    : allCompanies;
  const defaultCompany = workspace?.defaultCompany || null;

  if (companies.length > 0) {
    const autoDefault = (defaultCompany && companies.includes(defaultCompany))
      ? defaultCompany
      : ifAvailable(defaults.company, companies) || '';

    company = await select({
      message: 'Profile',
      initialValue: autoDefault,
      options: [
        { value: '', label: 'None', hint: 'no company defaults' },
        ...companies.map(c => ({
          value: c,
          label: config.companies[c].name || c,
          hint: c === defaultCompany ? 'workspace default' : undefined,
        }))
      ]
    });
    if (isCancel(company)) { cancel('Cancelled.'); process.exit(0); }
    if (company === '') company = null;
  }

  // ── 3. Template (technology + variant combined) ──
  const templateId = templates.length === 1
    ? templates[0].id
    : await select({
        message: 'Template',
        initialValue: ifAvailable(defaults.templateId, templates.map(t => t.id)),
        options: templates.map(t => ({
          value: t.id,
          label: t.name,
          hint: `${t.technology}/${t.variant}`
        }))
      });
  if (isCancel(templateId)) { cancel('Cancelled.'); process.exit(0); }
  const template = templates.find(t => t.id === templateId);

  // ── 4. App name + display name ──
  const appName = await text({
    message: 'App name',
    placeholder: 'my-app',
    validate: (val) => {
      if (!val?.trim()) return 'Required';
      if (!/^[a-z][a-z0-9-]*$/.test(val.trim())) return 'Kebab-case only (lowercase, hyphens)';
    }
  });
  if (isCancel(appName)) { cancel('Cancelled.'); process.exit(0); }

  const autoDisplayName = appName.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  const companyName = company ? config.companies[company]?.name : null;
  const displayName = companyName || autoDisplayName;

  // ── 5. Features (single multiselect) ──
  const features = template.features || {};
  const featureSelections = {};
  const lastFeatures = defaults.features || {};

  // Separate required, toggleable, and dropdown features
  const toggleableFeatures = [];
  const dropdownFeatures = [];

  for (const [key, feature] of Object.entries(features)) {
    if (feature.isRequired) {
      featureSelections[key] = { enabled: true, flag: null };
      continue;
    }
    if (Array.isArray(feature.cli)) {
      dropdownFeatures.push({ key, feature });
    } else {
      toggleableFeatures.push({ key, feature });
    }
  }

  // Toggleable features as one multiselect
  if (toggleableFeatures.length > 0) {
    const lastSelected = toggleableFeatures
      .filter(({ key, feature }) => {
        if (lastFeatures[key] !== undefined) return lastFeatures[key].enabled;
        return feature.isDefault === true;
      })
      .map(({ key }) => key);

    const selected = await multiselect({
      message: 'Features',
      options: toggleableFeatures.map(({ key, feature }) => ({
        value: key,
        label: key,
        hint: feature.description,
      })),
      initialValues: lastSelected,
      required: false,
    });
    if (isCancel(selected)) { cancel('Cancelled.'); process.exit(0); }

    for (const { key, feature } of toggleableFeatures) {
      const enabled = selected.includes(key);
      featureSelections[key] = { enabled, flag: enabled ? feature.cli : null };
    }
  }

  // Dropdown features (e.g. icon provider)
  for (const { key, feature } of dropdownFeatures) {
    const defaultOpt = feature.cli.find(o => o.isDefault);
    const lastFlag = lastFeatures[key]?.flag;
    const options = [
      { value: '', label: 'None' },
      ...feature.cli.map(o => ({
        value: o.flag,
        label: o.name,
        hint: o.isDefault ? 'default' : undefined,
      }))
    ];

    const picked = await select({
      message: key.charAt(0).toUpperCase() + key.slice(1),
      initialValue: ifAvailable(lastFlag, feature.cli.map(o => o.flag)) || defaultOpt?.flag || '',
      options,
    });
    if (isCancel(picked)) { cancel('Cancelled.'); process.exit(0); }
    featureSelections[key] = { enabled: !!picked, flag: picked || null };
  }

  // ── 6. Themes (multiselect + default) ──
  if (availableThemes.length === 0) availableThemes = ['corporate', 'audi', 'dark'];
  const lastThemes = (defaults.themes || ['corporate', 'audi', 'dark']).filter(t => availableThemes.includes(t));

  const selectedThemes = await multiselect({
    message: 'Themes',
    options: availableThemes.map(t => ({ value: t, label: t })),
    initialValues: lastThemes,
    required: true,
  });
  if (isCancel(selectedThemes)) { cancel('Cancelled.'); process.exit(0); }

  // Default theme + variant + mode in one step
  let defaultTheme = selectedThemes[0];
  let defaultVariant = '';
  let defaultMode = 'auto';

  // Build combined options: theme / variant / mode.
  // Per theme we also append an "Auto" option (mode=auto, follows OS
  // prefers-color-scheme at runtime) so users aren't forced into one of
  // the theme's declared modes.
  const themeOptions = [];
  for (const themeId of selectedThemes) {
    let variants = [];
    try {
      const detail = await fetchJson(`/api/themes/${encodeURIComponent(themeId)}`);
      variants = detail?.theme?.variants || [];
    } catch {}

    if (variants.length === 0) {
      themeOptions.push({ value: `${themeId}||auto`, label: `${themeId} ${dim('(Auto — follow OS)')}` });
      themeOptions.push({ value: `${themeId}||dark`, label: themeId });
    } else {
      for (const v of variants) {
        const vName = v.name || 'Default';
        const vClass = v.cssClass || '';
        const modes = v.modes || [];
        if (modes.length <= 1) {
          const mode = modes[0]?.mode || 'dark';
          const label = variants.length === 1
            ? `${themeId} ${dim(`(${modes[0]?.name || mode})`)}`
            : `${themeId} / ${vName} ${dim(`(${modes[0]?.name || mode})`)}`;
          themeOptions.push({ value: `${themeId}|${vClass}|${mode}`, label });
        } else {
          for (const m of modes) {
            const label = variants.length === 1
              ? `${themeId} ${dim(`(${m.name})`)}`
              : `${themeId} / ${vName} ${dim(`(${m.name})`)}`;
            themeOptions.push({
              value: `${themeId}|${vClass}|${m.mode}`,
              label,
              hint: m.default ? 'default' : undefined,
            });
          }
          // Synthetic Auto option — always offered when the theme has >1 mode
          const autoLabel = variants.length === 1
            ? `${themeId} ${dim('(Auto — follow OS)')}`
            : `${themeId} / ${vName} ${dim('(Auto — follow OS)')}`;
          themeOptions.push({ value: `${themeId}|${vClass}|auto`, label: autoLabel });
        }
      }
    }
  }

  if (themeOptions.length > 1) {
    const lastCombo = `${defaults.defaultTheme || ''}|${defaults.defaultVariant || ''}|${defaults.defaultMode || 'auto'}`;
    const picked = await select({
      message: 'Default appearance',
      initialValue: ifAvailable(lastCombo, themeOptions.map(o => o.value)),
      options: themeOptions,
    });
    if (isCancel(picked)) { cancel('Cancelled.'); process.exit(0); }
    [defaultTheme, defaultVariant, defaultMode] = picked.split('|');
  } else if (themeOptions.length === 1) {
    [defaultTheme, defaultVariant, defaultMode] = themeOptions[0].value.split('|');
  }

  // ── 7. Build opts and show summary ──
  const createOpts = {
    ...opts,
    template: template.id,
    name: displayName,
    themes: selectedThemes.join(','),
    theme: defaultTheme,
    defaultVariant,
    defaultMode,
    company: company || undefined,
  };

  for (const [key, sel] of Object.entries(featureSelections)) {
    if (!sel.enabled) continue;
    const feature = features[key];
    if (Array.isArray(feature?.cli)) {
      if (sel.flag === '--font-awesome') createOpts.fontAwesome = true;
      else if (sel.flag === '--lucide') createOpts.lucide = true;
      else if (sel.flag === '--fluent-ui') createOpts.fluentUi = true;
    } else if (feature?.cli === '--profile-panel') createOpts.profilePanel = true;
    else if (feature?.cli === '--settings-panel') createOpts.settingsPanel = true;
  }

  // Summary
  const flags = [`--template ${template.id}`];
  if (createOpts.name) flags.push(`--name "${createOpts.name}"`);
  flags.push(`--themes ${createOpts.themes}`);
  if (defaultTheme !== selectedThemes[0]) flags.push(`--theme ${defaultTheme}`);
  if (createOpts.fontAwesome) flags.push('--font-awesome');
  if (createOpts.lucide) flags.push('--lucide');
  if (createOpts.profilePanel) flags.push('--profile-panel');
  if (createOpts.settingsPanel) flags.push('--settings-panel');
  if (company) flags.push(`--company ${company}`);

  note(`pureadmin create ${appName} \\\n  ${flags.join(' \\\n  ')}`, 'Command');

  const proceed = await confirm({ message: 'Create?', initialValue: true });
  if (isCancel(proceed) || !proceed) { cancel('Cancelled.'); process.exit(0); }

  // ── 8. Save + run ──
  const selections = {
    technology: template.technology,
    templateId: template.id,
    features: featureSelections,
    themes: selectedThemes,
    defaultTheme,
    defaultVariant,
    defaultMode,
    company: company || undefined,
  };
  saveLastCreate(selections);

  const appsCommands = require('./apps-commands');
  await appsCommands.create(appName.trim(), createOpts);

  // ── 9. Offer to save as preset ──
  const saveAs = await confirm({ message: 'Save as preset?', initialValue: false });
  if (!isCancel(saveAs) && saveAs) {
    const presetName = await text({
      message: 'Preset name',
      placeholder: 'my-setup',
      validate: (val) => {
        if (!val?.trim()) return 'Required';
        if (!/^[a-z][a-z0-9-]*$/.test(val.trim())) return 'Kebab-case only';
      }
    });
    if (!isCancel(presetName)) {
      savePreset(presetName.trim(), selections);
      log.success(`Preset "${presetName}" saved to ~/.pureadmin.json`);
    }
  }

  outro(green('Done!'));
}

module.exports = { runWizard, loadWizardData };
