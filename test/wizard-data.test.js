// The create wizard's data load: an unreachable server gives empty lists,
// any other failure stops the wizard (it used to be swallowed).
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const { startStubServer } = require('./support/cli-sandbox');
const http = require('../lib/shared/providers/http-provider');
const { loadWizardData } = require('../lib/features/apps/apps-wizard');

describe('loadWizardData', () => {
  const previousBaseUrl = http.getBaseUrl();
  after(() => http.setBaseUrl(previousBaseUrl));

  let ok, broken, tooOld;
  before(async () => {
    ok = await startStubServer({
      '/api/templates': { body: { templates: [{ id: 'svelte' }] } },
      '/api/themes': { body: { themes: [{ slug: 'audi' }, { id: 'dark' }] } },
    });
    broken = await startStubServer({
      '/api/templates': { status: 500, body: 'boom' },
      '/api/themes': { body: { themes: [] } },
    });
    tooOld = await startStubServer({ '/api/templates': { body: { templates: [] } }, '/api/themes': { body: { themes: [] } } }, {
      headers: { 'X-Pureadmin-Cli-Max-Compat': '0.0.1' },
    });
  });
  after(() => Promise.all([ok.close(), broken.close(), tooOld.close()]));

  it('returns the templates and theme slugs', async () => {
    http.setBaseUrl(ok.url);
    assert.deepStrictEqual(await loadWizardData(), { templates: [{ id: 'svelte' }], availableThemes: ['audi', 'dark'] });
  });

  it('an unreachable server gives empty lists', async () => {
    http.setBaseUrl('http://127.0.0.1:1');
    assert.deepStrictEqual(await loadWizardData(), { templates: [], availableThemes: [] });
  });

  it('a 5xx is an error', async () => {
    http.setBaseUrl(broken.url);
    await assert.rejects(loadWizardData(), /HTTP 500 from \/api\/templates/);
  });

  it('a server too old for this CLI is an error', async () => {
    const { recordResponse } = require('../lib/shared/providers/version-check-provider');
    http.setBaseUrl(tooOld.url);
    http.setResponseHeadersHandler(recordResponse);
    try {
      await assert.rejects(loadWizardData(), err => err.serverTooOld === true);
    } finally {
      http.setResponseHeadersHandler(null);
    }
  });
});
