// ---------------------------------------------------------------------------
// build command — compile SCSS -> CSS (work is in theme-packaging-manager)
// ---------------------------------------------------------------------------
const { createConsoleReporter } = require('../shared/reporter');
const { buildThemes } = require('../features/themes/theme-packaging-manager');

async function cmdBuild(themeNames) {
  await buildThemes({ projectDir: process.cwd(), themeNames, reporter: createConsoleReporter() });
}

module.exports = { cmdBuild };
