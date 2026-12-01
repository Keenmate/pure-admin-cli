const { describe, it } = require('node:test');
const assert = require('node:assert');

const { getWorkspaceForPath } = require('../lib/features/apps/app-settings-mappers');

describe('getWorkspaceForPath', () => {
  const workspaces = {
    [String.raw`C:\Git\KM`]: 'keenmate',
    'C:/Git': { defaultCompany: 'acme', companies: ['acme', 'other'] },
  };

  it('picks the longest matching workspace, case-insensitively, either slash style', () => {
    assert.deepStrictEqual(getWorkspaceForPath(workspaces, 'c:/git/km/my-app'),
      { path: String.raw`C:\Git\KM`, defaultCompany: 'keenmate', companies: ['keenmate'] });
    assert.deepStrictEqual(getWorkspaceForPath(workspaces, String.raw`C:\Git\other`),
      { path: 'C:/Git', defaultCompany: 'acme', companies: ['acme', 'other'] });
  });

  it('returns null outside every workspace', () => {
    assert.strictEqual(getWorkspaceForPath(workspaces, 'D:/projects/app'), null);
    assert.strictEqual(getWorkspaceForPath(undefined, 'D:/projects/app'), null);
  });
});
