// ---------------------------------------------------------------------------
// build command — compile SCSS -> CSS (work is in theme-packaging-manager)
// ---------------------------------------------------------------------------
const { createConsoleReporter } = require('../../shared/reporter');
const { buildThemes } = require('./theme-packaging-manager');

async function build(themeNames) {
  await buildThemes({ projectDir: process.cwd(), themeNames, reporter: createConsoleReporter() });
}

module.exports = { build };
