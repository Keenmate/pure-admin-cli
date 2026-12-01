// publishPackages — how each upload response is counted and reported.
// uploadFile is stubbed (it shells out to curl synchronously).
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const uploads = require('../lib/shared/providers/uploads-provider');

let responses = [];
const realUploadFile = uploads.uploadFile;
let publishPackages;

before(() => {
  uploads.uploadFile = () => {
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return next;
  };
  delete require.cache[require.resolve('../lib/shared/publish-packages')];
  ({ publishPackages } = require('../lib/shared/publish-packages'));
});
after(() => { uploads.uploadFile = realUploadFile; });

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-publish-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const pkg = id => {
  const zipPath = path.join(tmp, `${id}.zip`);
  fs.writeFileSync(zipPath, 'zip');
  return { id, version: '1.0.0', zipPath };
};

// Runs publishPackages with the given upload responses; returns the printed
// output and the error it threw (if any).
async function publish(packages, uploadResponses) {
  responses = [...uploadResponses];
  let output = '';
  const write = process.stdout.write, log = console.log, error = console.error;
  process.stdout.write = s => { output += s; return true; };
  console.log = (...a) => { output += a.join(' ') + '\n'; };
  console.error = (...a) => { output += a.join(' ') + '\n'; };
  try {
    await publishPackages(packages, { uploadUrl: 'http://x/api/themes/upload', fieldName: 'theme', apiKey: 'k', isVerbose: false });
    return { output, error: null };
  } catch (err) {
    return { output, error: err };
  } finally {
    process.stdout.write = write; console.log = log; console.error = error;
  }
}

const ok = body => ({ status: 200, headers: {}, body: JSON.stringify(body) });

describe('publishPackages', () => {
  it('counts updated and unchanged, and does not throw', async () => {
    const { output, error } = await publish([pkg('a'), pkg('b')], [ok({ status: 'updated' }), ok({ status: 'unchanged' })]);
    assert.strictEqual(error, null);
    assert.match(output, /a v1\.0\.0: uploading\.\.\. .*updated/);
    assert.match(output, /b v1\.0\.0: uploading\.\.\. .*unchanged/);
    assert.match(output, /1 updated.*1 unchanged.*0 failed/);
  });

  it('a 200 with an unreadable body is a failure, not "updated"', async () => {
    const { output, error } = await publish([pkg('a')], [{ status: 200, headers: {}, body: '<html>proxy</html>' }]);
    assert.match(output, /failed \(unreadable response\)/);
    assert.doesNotMatch(output, /0 failed/);
    assert.match(error?.message ?? '', /^1 upload\(s\) failed$/);
  });

  it('an HTTP error names the status and fails the publish', async () => {
    const { output, error } = await publish([pkg('a'), pkg('b')], [{ status: 500, headers: {}, body: 'boom' }, ok({ status: 'updated' })]);
    assert.match(output, /a v1\.0\.0: uploading\.\.\. .*failed \(HTTP 500\)/);
    assert.match(output, /b v1\.0\.0: uploading\.\.\. .*updated/, 'later packages are still uploaded');
    assert.match(error?.message ?? '', /^1 upload\(s\) failed$/);
  });

  it('426 shows the server message and upgrade command', async () => {
    const body = JSON.stringify({ message: 'CLI too old', upgrade: 'npm i -g @keenmate/pureadmin@latest' });
    const { output, error } = await publish([pkg('a')], [{ status: 426, headers: {}, body }]);
    assert.match(output, /upgrade required/);
    assert.match(output, /CLI too old/);
    assert.match(output, /Run:.*npm i -g @keenmate\/pureadmin@latest/);
    assert.ok(error);
  });

  it('a missing ZIP is a failure', async () => {
    const { output, error } = await publish([{ id: 'gone', version: '1.0.0', zipPath: path.join(tmp, 'nope.zip') }], []);
    assert.match(output, /ZIP not found/);
    assert.ok(error);
  });

  it('a curl error fails that upload; serverTooOld stops the publish', async () => {
    const curlFailure = await publish([pkg('a')], [new Error('curl exited with code 7')]);
    assert.match(curlFailure.output, /curl exited with code 7/);
    assert.match(curlFailure.error?.message ?? '', /^1 upload\(s\) failed$/);

    const tooOld = Object.assign(new Error('server too old'), { serverTooOld: true });
    const { error } = await publish([pkg('a'), pkg('b')], [tooOld, ok({ status: 'updated' })]);
    assert.strictEqual(error, tooOld);
  });
});
