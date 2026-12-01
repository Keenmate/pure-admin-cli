// ---------------------------------------------------------------------------
// pack command — build + ZIP themes (work is in theme-packaging-manager)
// ---------------------------------------------------------------------------
const { createConsoleReporter } = require('../../shared/reporter');
const { packThemes } = require('./theme-packaging-manager');

// Returns the packages written: [{ id, version, zipPath }].
async function pack(themeNames, opts) {
  return packThemes({ projectDir: process.cwd(), themeNames, opts, reporter: createConsoleReporter({ isVerbose: opts.verbose }) });
}

module.exports = { pack };
