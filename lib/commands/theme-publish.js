// ---------------------------------------------------------------------------
// publish command — pack + upload to pureadmin.io
// ---------------------------------------------------------------------------
const { getApiKey } = require('../config');
const { getBaseUrl } = require('../http');
const { publishPackages } = require('../shared/publish-packages');
const { cmdPack } = require('./theme-pack');

async function cmdPublish(themeNames, opts) {
  // Checked before packing, so a missing key fails fast.
  const apiKey = getApiKey(opts);

  const packedThemes = await cmdPack(themeNames, { ...opts, output: opts.output || 'dist' });

  await publishPackages(packedThemes, {
    uploadUrl: `${getBaseUrl()}/api/themes/upload`,
    fieldName: 'theme',
    apiKey,
    isVerbose: opts.verbose,
  });
}

module.exports = { cmdPublish };
