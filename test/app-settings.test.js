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

describe('getWorkspaceForPath — folder boundaries', () => {
  it('a sibling folder that shares the prefix is not in the workspace', () => {
    const workspaces = { 'C:/Git/KM': 'keenmate' };
    assert.strictEqual(getWorkspaceForPath(workspaces, 'C:/Git/KMX/app'), null);
    assert.strictEqual(getWorkspaceForPath(workspaces, 'C:/Git/KM')?.defaultCompany, 'keenmate');
    assert.strictEqual(getWorkspaceForPath({ 'C:/Git/KM/': 'keenmate' }, 'C:/Git/KM/app')?.defaultCompany, 'keenmate');
  });
});

describe('toAppSettings — precedence: flags > preset > company > config.create', () => {
  const { toAppSettings } = require('../lib/features/apps/app-settings-mappers');
  const config = {
    companies: { acme: { name: 'Acme', copyright: '© Acme', defaultThemes: 'company-a,company-b', defaultTheme: 'company-b', template: 'company-tpl' } },
    presets: { quick: { template: 'preset-tpl', themes: 'preset-a,preset-b', defaultTheme: 'preset-b', copyright: '© Preset' } },
    create: { template: 'config-tpl', defaultThemes: 'config-a', copyright: '© Config' },
    workspaces: { 'C:/work': 'acme' },
  };
  const settings = (opts, cwd = 'D:/elsewhere') => toAppSettings({ appName: 'my-app', opts, config, cwd });

  it('a CLI flag wins over everything', () => {
    const s = settings({ company: 'acme', preset: 'quick', template: 'flag-tpl', themes: 'flag-a,flag-b', theme: 'flag-b', name: 'Flag Name' });
    assert.strictEqual(s.template, 'flag-tpl');
    assert.deepStrictEqual(s.themeIds, ['flag-a', 'flag-b']);
    assert.strictEqual(s.defaultTheme, 'flag-b');
    assert.strictEqual(s.displayName, 'Flag Name');
    assert.strictEqual(s.provenance.template, 'CLI flag --template');
    assert.strictEqual(s.provenance.themes, 'CLI flag --themes');
  });

  it('the preset wins over the company', () => {
    const s = settings({ company: 'acme', preset: 'quick' });
    assert.strictEqual(s.template, 'preset-tpl');
    assert.deepStrictEqual(s.themeIds, ['preset-a', 'preset-b']);
    assert.strictEqual(s.defaultTheme, 'preset-b');
    assert.strictEqual(s.copyright, '© Preset');
    assert.strictEqual(s.provenance.template, 'preset "quick"');
  });

  it('the company wins over config.create', () => {
    const s = settings({ company: 'acme' });
    assert.strictEqual(s.template, 'company-tpl');
    assert.deepStrictEqual(s.themeIds, ['company-a', 'company-b']);
    assert.strictEqual(s.defaultTheme, 'company-b');
    assert.strictEqual(s.displayName, 'Acme');
    assert.strictEqual(s.copyright, '© Acme');
    assert.strictEqual(s.provenance.themes, 'company "acme"');
  });

  it('config.create, then built-in defaults', () => {
    const s = settings({});
    assert.strictEqual(s.template, 'config-tpl');
    assert.deepStrictEqual(s.themeIds, ['config-a']);
    assert.strictEqual(s.copyright, '© Config');
    assert.strictEqual(s.displayName, 'My App');
    const bare = toAppSettings({ appName: 'my-app', opts: {}, config: {}, cwd: 'D:/x' });
    assert.strictEqual(bare.template, 'svelte-sveltekit');
    assert.deepStrictEqual(bare.themeIds, ['corporate', 'audi', 'dark']);
    assert.strictEqual(bare.defaultTheme, 'corporate');
  });

  it('the workspace the command runs in picks the company', () => {
    const s = settings({}, 'C:/work/app');
    assert.strictEqual(s.companyId, 'acme');
    assert.strictEqual(s.provenance.company, 'workspace "C:/work" defaultCompany');
  });

  it('an unknown --company or --preset is an error, not silently ignored', () => {
    assert.throws(() => settings({ company: 'acmee' }), /Company "acmee" not found.*acme/);
    assert.throws(() => settings({ preset: 'quik' }), /Preset "quik" not found.*quick/);
  });
});
