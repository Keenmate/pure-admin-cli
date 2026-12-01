// themes publish through the real binary and real curl, against a stub
// pureadmin.io: which API key is sent, the gates before uploading, and the
// max-compat hard fail on upload responses. See docs/feature-matrix.md.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { runCli, startStubServer } = require('./support/cli-sandbox');

const theme = {
  'work/theme.json': { id: 't', name: 'T', version: '1.0.0' },
  'work/dist/t.css': ':root { --pc-main-bg: #fff; }',
};

describe('themes publish', () => {
  let stub, tooOld, failing;
  const uploads = s => s.requests.filter(r => r.method === 'POST' && r.path === '/api/themes/upload');
  before(async () => {
    stub = await startStubServer({ 'POST /api/themes/upload': { body: { status: 'updated' } } });
    tooOld = await startStubServer({ 'POST /api/themes/upload': { body: { status: 'updated' }, headers: { 'X-Pureadmin-Cli-Max-Compat': '0.0.1' } } });
    failing = await startStubServer({ 'POST /api/themes/upload': { status: 500, body: 'boom' } });
  });
  after(() => Promise.all([stub.close(), tooOld.close(), failing.close()]));
  const homeWithTarget = server => ({ 'home/.pureadmin.json': { targets: { dev: { url: server.url, apiKey: 'target-key' } } } });

  it('uploads the packed ZIP with the target API key', async () => {
    stub.requests.length = 0;
    const { status, stdout, stderr } = await runCli(['themes', 'publish', '--no-build', '--server', 'dev'], {
      server: '', files: { ...theme, ...homeWithTarget(stub) },
    });
    assert.strictEqual(status, 0, stdout + stderr);
    const [upload] = uploads(stub);
    assert.ok(upload, 'one upload');
    assert.strictEqual(upload.headers.authorization, 'Bearer target-key');
    assert.ok(upload.headers['x-pureadmin-cli-version']);
    assert.match(upload.body, /name="theme"; filename="pure-admin-theme-t-1\.0\.0\.zip"/);
    assert.match(stdout, /updated/);
  });

  it('--api-key wins over the target key', async () => {
    stub.requests.length = 0;
    const { status } = await runCli(['themes', 'publish', '--no-build', '--server', 'dev', '--api-key', 'flag-key'], {
      server: '', files: { ...theme, ...homeWithTarget(stub) },
    });
    assert.strictEqual(status, 0);
    assert.strictEqual(uploads(stub)[0].headers.authorization, 'Bearer flag-key');
  });

  it('no API key: exits 1 before packing or uploading', async () => {
    stub.requests.length = 0;
    const { status, stderr, workDir } = await runCli(['themes', 'publish', '--no-build'], { server: stub.url, files: theme });
    assert.strictEqual(status, 1);
    assert.match(stderr, /API key is required/);
    assert.ok(!fs.existsSync(path.join(workDir, 'dist', 'pure-admin-theme-t-1.0.0.zip')), 'nothing packed');
    assert.strictEqual(stub.requests.length, 0);
  });

  it('a pack failure stops the publish', async () => {
    stub.requests.length = 0;
    const { status, stderr } = await runCli(['themes', 'publish', '--no-build', '--api-key', 'k'], {
      server: stub.url, files: { 'work/theme.json': theme['work/theme.json'] },
    });
    assert.strictEqual(status, 1);
    assert.match(stderr, /Pack failed for 1 of 1 theme/);
    assert.strictEqual(uploads(stub).length, 0);
  });

  it('a failed upload exits 1 with the HTTP status', async () => {
    const { status, stdout, stderr } = await runCli(['themes', 'publish', '--no-build', '--api-key', 'k'], { server: failing.url, files: theme });
    assert.strictEqual(status, 1);
    assert.match(stdout, /failed \(HTTP 500\)/);
    assert.match(stderr, /1 upload\(s\) failed/);
  });

  it('an upload response from a server too old for this CLI is a hard fail', async () => {
    const { status, stderr } = await runCli(['themes', 'publish', '--no-build', '--api-key', 'k'], { server: tooOld.url, files: theme });
    assert.strictEqual(status, 1);
    assert.match(stderr, /newer than the highest CLI it understands \(0\.0\.1\)/);
  });
});
