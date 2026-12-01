// Where create gets its template: the fallbacks that SHOULD happen (404 or
// unreachable) — the ones that must not (5xx) are in create-cli.test.js.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const { startStubServer } = require('./support/cli-sandbox');
const http = require('../lib/shared/providers/http-provider');
const { getTemplateSource, getTemplateFile } = require('../lib/features/apps/template-sources-provider');

const reporter = { line() {}, partial() {}, error() {}, detail() {} };
const bundledVersion = require('../templates/svelte-sveltekit.json').version;

describe('template source fallbacks', () => {
  const previousBaseUrl = http.getBaseUrl();
  let stub;
  before(async () => {
    stub = await startStubServer({
      '/api/tools/templates/from-api': { body: { id: 'from-api', version: '9.9.9' } },
      '/api/tools/templates/svelte-sveltekit/broken.txt': { status: 500, body: 'boom' },
    });
  });
  after(async () => { http.setBaseUrl(previousBaseUrl); await stub.close(); });

  it('ZIP 404 → the recipe from the API', async () => {
    http.setBaseUrl(stub.url);
    const source = await getTemplateSource({ template: 'from-api', reporter });
    assert.deepStrictEqual(source, { recipe: { id: 'from-api', version: '9.9.9' }, templateDir: null, downloadedDir: null });
  });

  it('ZIP 404 and recipe 404 → the recipe bundled with the CLI', async () => {
    http.setBaseUrl(stub.url);
    const source = await getTemplateSource({ template: 'svelte-sveltekit', reporter });
    assert.strictEqual(source.recipe.version, bundledVersion);
    assert.strictEqual(source.templateDir, null);
  });

  it('an unreachable server → the bundled recipe', async () => {
    http.setBaseUrl('http://127.0.0.1:1');
    const source = await getTemplateSource({ template: 'svelte-sveltekit', reporter });
    assert.strictEqual(source.recipe.version, bundledVersion);
  });

  it('a template file: 404 → bundled copy, 5xx → error', async () => {
    http.setBaseUrl(stub.url);
    const bundled = await getTemplateFile({ fileName: 'template.helper.js', template: 'svelte-sveltekit', templateDir: null });
    assert.strictEqual(bundled.source, 'local');
    await assert.rejects(getTemplateFile({ fileName: 'broken.txt', template: 'svelte-sveltekit', templateDir: null }), /HTTP 500/);
  });
});
