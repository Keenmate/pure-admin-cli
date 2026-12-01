// ---------------------------------------------------------------------------
// publish command — pack + upload to pureadmin.io
// ---------------------------------------------------------------------------
const { getApiKey } = require('../../shared/providers/config-provider');
const { getBaseUrl } = require('../../shared/providers/http-provider');
const { publishPackages } = require('../../shared/publish-packages');
const { createConsoleReporter } = require('../../shared/reporter');
const { packThemes } = require('./theme-packaging-manager');

async function cmdPublish(themeNames, opts) {
  // Checked before packing, so a missing key fails fast.
  const apiKey = getApiKey(opts);

  const packedThemes = await packThemes({
    projectDir: process.cwd(),
    themeNames,
    opts: { ...opts, output: opts.output || 'dist' },
    reporter: createConsoleReporter({ isVerbose: opts.verbose }),
  });

  await publishPackages(packedThemes, {
    uploadUrl: `${getBaseUrl()}/api/themes/upload`,
    fieldName: 'theme',
    apiKey,
    isVerbose: opts.verbose,
  });
}

module.exports = { cmdPublish };
