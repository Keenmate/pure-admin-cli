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
