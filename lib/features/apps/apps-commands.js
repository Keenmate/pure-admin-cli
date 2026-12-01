// ---------------------------------------------------------------------------
// create command — create an app with Pure Admin (work is in apps-manager)
// ---------------------------------------------------------------------------
const { bold, dim, yellow } = require('../../shared/helpers/formatting-helpers');
const { config } = require('../../shared/providers/config-provider');
const { createConsoleReporter } = require('../../shared/reporter');
const { toAppSettings } = require('./app-settings-mappers');
const { createApp } = require('./apps-manager');

async function cmdCreate(appName, opts) {
  if (!appName) throw new Error('create requires an app name (e.g. my-app)');

  // Validate --default-mode at the CLI boundary. Unknown values silently
  // corrupt the FOUC-prevention script (falls through to localStorage value
  // not matching any pa-mode-* class).
  if (opts.defaultMode && !['light', 'dark', 'auto'].includes(opts.defaultMode)) {
    throw new Error(`--default-mode must be one of: light, dark, auto (got "${opts.defaultMode}")`);
  }

  const settings = toAppSettings({ appName, opts, config, cwd: process.cwd() });
  const { displayName, template, company, themeIds, defaultTheme, includeFontAwesome } = settings;
  const reporter = createConsoleReporter({ isVerbose: settings.verbose });

  console.log();
  console.log(bold(`  Creating ${displayName}`) + dim(` (${template} + Pure Admin)`));
  if (opts.company) console.log(`  ${dim('Company:')} ${company?.name || opts.company}`);
  if (opts.preset) console.log(`  ${dim('Preset:')} ${opts.preset}`);
  console.log(`  ${dim('Themes:')} ${themeIds.join(', ')} ${dim(`(default: ${defaultTheme})`)}`);
  if (includeFontAwesome) console.log(`  ${dim('Icons:')} FontAwesome (CDN)`);
  console.log();

  const { problems, nextSteps } = await createApp({ appName, opts, settings, reporter });

  console.log();
  console.log(problems.length > 0 ? bold(yellow('  App created, but incomplete:')) : bold('  App created!'));
  for (const problem of problems) console.log(yellow(`    - ${problem}`));
  console.log();
  console.log(`  ${dim('Next steps:')}`);
  nextSteps.forEach(step => console.log(`    ${step}`));
  console.log();

  if (problems.length > 0) {
    throw new Error(`App created with ${problems.length} problem(s): ${problems.join('; ')}`);
  }
}

module.exports = { cmdCreate };
