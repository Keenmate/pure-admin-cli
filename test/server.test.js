// The real binary against a stub pureadmin.io: response handling, the
// max-compat hard fail, timeouts. See docs/feature-matrix.md (CLI-CORE-*).
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const { runCli, startStubServer } = require('./support/cli-sandbox');
const { TOOL_VERSION } = require('../lib/shared/providers/config-provider');

const theme = { theme: { slug: 'audi', name: 'Audi', latest: '2.1.0', versions: [{ version: '2.1.0' }] } };

describe('server responses reach the user', () => {
  let stub;
  before(async () => {
    stub = await startStubServer({
      '/api/themes/audi': { body: theme },
      '/api/themes/broken': { status: 500, body: 'boom' },
      '/api/themes/garbled': { body: '{ not json' },
      '/api/themes/slow': 'hang',
    });
  });
  after(() => stub.close());

  it('sends the CLI version header', async () => {
    const { status, stderr } = await runCli(['themes', 'show', 'audi'], { server: stub.url });
    assert.strictEqual(status, 0, stderr);
    const request = stub.requests.find(r => r.path === '/api/themes/audi');
    assert.strictEqual(request.headers['x-pureadmin-cli-version'], TOOL_VERSION);
  });

  it('a 5xx exits 1 and names the status', async () => {
    const { status, stderr } = await runCli(['themes', 'show', 'broken'], { server: stub.url });
    assert.strictEqual(status, 1);
    assert.match(stderr, /HTTP 500 from \/api\/themes\/broken/);
  });

  it('invalid JSON exits 1 and says so', async () => {
    const { status, stderr } = await runCli(['themes', 'show', 'garbled'], { server: stub.url });
    assert.strictEqual(status, 1);
    assert.match(stderr, /Invalid JSON from \/api\/themes\/garbled/);
  });

  it('a stalled server is abandoned after the configured timeout', async () => {
    const started = Date.now();
    const { status, stderr, timedOut } = await runCli(['themes', 'show', 'slow'], {
      server: stub.url,
      files: { 'work/pureadmin.json': { timeout: 300 } },
      timeout: 8000,
    });
    assert.strictEqual(timedOut, false, 'the CLI hung instead of timing out');
    assert.strictEqual(status, 1);
    assert.match(stderr, /timed out/i);
    assert.ok(Date.now() - started < 6000);
  });
});

describe('max-compat hard fail', () => {
  async function runAgainst(maxCompat) {
    const stub = await startStubServer({ '/api/themes/audi': { body: theme } }, {
      headers: { 'X-Pureadmin-Server-Version': '9.9.9', 'X-Pureadmin-Cli-Max-Compat': maxCompat },
    });
    try {
      return await runCli(['themes', 'show', 'audi'], { server: stub.url });
    } finally {
      await stub.close();
    }
  }

  it('a server that only understands older CLIs stops the command', async () => {
    const { status, stdout, stderr } = await runAgainst('0.0.1');
    assert.strictEqual(status, 1);
    assert.match(stderr, /✗/);
    assert.match(stderr, /newer than the highest CLI it understands \(0\.0\.1\)/);
    assert.match(stderr, /npm i -g @keenmate\/pureadmin@0\.0\.1/);
    assert.doesNotMatch(stdout, /Audi/, 'the response must not be used');
  });

  it('a server that covers this version lets it through', async () => {
    const [major, minor] = TOOL_VERSION.split('.');
    const { status, stderr } = await runAgainst(`${major}.${minor}.x`);
    assert.strictEqual(status, 0, stderr);
  });
});
