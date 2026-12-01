const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { uploadFile } = require('../lib/shared/providers/uploads-provider');

describe('uploadFile', () => {
  it('does not put the API key in the error when curl fails', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pureadmin-upload-'));
    const filePath = path.join(tmp, 'package.zip');
    fs.writeFileSync(filePath, 'zip');
    try {
      assert.throws(
        () => uploadFile({ url: 'http://127.0.0.1:1/api/themes/upload', apiKey: 'SECRET-KEY-123', fieldName: 'theme', filePath }),
        (err) => /curl exited with code/.test(err.message) && !err.message.includes('SECRET-KEY-123'),
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

const { parseCurlIncluded } = require('../lib/shared/providers/uploads-provider');

describe('parseCurlIncluded', () => {
  it('reads status, headers and body', () => {
    const r = parseCurlIncluded('HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nX-Pureadmin-Cli-Max-Compat: 1.4.x\r\n\r\n{"status":"updated"}');
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.headers['x-pureadmin-cli-max-compat'], '1.4.x');
    assert.strictEqual(r.body, '{"status":"updated"}');
  });

  it('skips the 100 Continue curl prints before the real response', () => {
    const raw = 'HTTP/1.1 100 Continue\r\n\r\nHTTP/1.1 200 OK\r\nX-Pureadmin-Server-Version: 2.0.0\r\n\r\n{"status":"unchanged"}';
    const r = parseCurlIncluded(raw);
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.headers['x-pureadmin-server-version'], '2.0.0');
    assert.strictEqual(r.body, '{"status":"unchanged"}');
  });
});
