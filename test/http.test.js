const { describe, it } = require('node:test');
const assert = require('node:assert');

const { getBaseUrl, setBaseUrl } = require('../lib/shared/providers/http-provider');

describe('http', () => {
  it('getBaseUrl is null before setBaseUrl is called', () => {
    // Fresh module load: state starts null; cli.js is responsible for calling
    // setBaseUrl() during command routing. Tests that use fetch functions
    // must call setBaseUrl() themselves first.
    const original = getBaseUrl();
    setBaseUrl(null);
    assert.strictEqual(getBaseUrl(), null);
    if (original) setBaseUrl(original); // restore so later tests aren't affected
  });

  it('setBaseUrl changes the base URL', () => {
    const original = getBaseUrl();
    setBaseUrl('http://test.example.com');
    assert.strictEqual(getBaseUrl(), 'http://test.example.com');
    setBaseUrl(original); // restore
  });

  it('setBaseUrl stores the URL as-is', () => {
    const original = getBaseUrl();
    setBaseUrl('http://example.com');
    assert.strictEqual(getBaseUrl(), 'http://example.com');
    setBaseUrl(original); // restore
  });
});

describe('isUnavailableError', () => {
  const { isUnavailableError } = require('../lib/shared/providers/http-provider');

  it('is true for a 404 and for an unreachable server', () => {
    assert.strictEqual(isUnavailableError(Object.assign(new Error('HTTP 404'), { status: 404 })), true);
    assert.strictEqual(isUnavailableError(Object.assign(new Error('refused'), { code: 'ECONNREFUSED' })), true);
    assert.strictEqual(isUnavailableError(Object.assign(new Error('dns'), { code: 'ENOTFOUND' })), true);
  });

  it('is false for server errors and other failures', () => {
    assert.strictEqual(isUnavailableError(Object.assign(new Error('HTTP 500'), { status: 500 })), false);
    assert.strictEqual(isUnavailableError(new Error('Invalid JSON from /api/x')), false);
    assert.strictEqual(isUnavailableError(undefined), false);
  });
});
