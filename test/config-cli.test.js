// Config resolution and ~/.pureadmin.json edits through the real binary.
// Every precedence case gives the competing sources DIFFERENT values, so a
// wrong order shows up as a request to the wrong stub server.
// See docs/feature-matrix.md (CLI-CONFIG-*).
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { runCli, startStubServer } = require('./support/cli-sandbox');

const theme = { theme: { slug: 'audi', name: 'Audi', latest: '1.0.0', versions: [] } };

describe('which server a command talks to', () => {
  const stubs = {};
  before(async () => {
    for (const name of ['flag', 'env', 'local', 'project', 'home']) {
      stubs[name] = await startStubServer({ '/api/themes/audi': { body: theme } });
    }
  });
  after(() => Promise.all(Object.values(stubs).map(s => s.close())));

  // Runs `themes show audi` and returns which stub got the request.
  async function hit(args, { env = {}, files = {} } = {}) {
    for (const s of Object.values(stubs)) s.requests.length = 0;
    const { status, stderr } = await runCli(['themes', 'show', 'audi', ...args], { server: '', env, files });
    const hits = Object.entries(stubs).filter(([, s]) => s.requests.length > 0).map(([name]) => name);
    return { status, stderr, hits };
  }
  const urlConfig = name => ({ url: stubs[name].url });

  it('--server beats PUREADMIN_URL', async () => {
    const r = await hit(['--server', stubs.flag.url], { env: { PUREADMIN_URL: stubs.env.url } });
    assert.deepStrictEqual(r.hits, ['flag'], r.stderr);
  });

  it('PUREADMIN_URL beats every config file', async () => {
    const r = await hit([], {
      env: { PUREADMIN_URL: stubs.env.url },
      files: { 'work/pureadmin.json': urlConfig('project'), 'home/.pureadmin.json': urlConfig('home') },
    });
    assert.deepStrictEqual(r.hits, ['env'], r.stderr);
  });

  it('.pureadmin.json beats pureadmin.json beats ~/.pureadmin.json', async () => {
    const all = {
      'work/.pureadmin.json': urlConfig('local'),
      'work/pureadmin.json': urlConfig('project'),
      'home/.pureadmin.json': urlConfig('home'),
    };
    assert.deepStrictEqual((await hit([], { files: all })).hits, ['local']);
    const { 'work/.pureadmin.json': _, ...withoutLocal } = all;
    assert.deepStrictEqual((await hit([], { files: withoutLocal })).hits, ['project']);
    assert.deepStrictEqual((await hit([], { files: { 'home/.pureadmin.json': urlConfig('home') } })).hits, ['home']);
  });

  it('--server takes a target name; defaultTarget picks one', async () => {
    const targets = { targets: { dev: { url: stubs.local.url }, prod: { url: stubs.project.url } }, defaultTarget: 'prod' };
    const files = { 'home/.pureadmin.json': targets };
    assert.deepStrictEqual((await hit(['--server', 'dev'], { files })).hits, ['local']);
    assert.deepStrictEqual((await hit([], { files })).hits, ['project']);
  });

  it('an unknown target name exits 1 and lists the targets', async () => {
    const r = await hit(['--server', 'staging'], { files: { 'home/.pureadmin.json': { targets: { dev: { url: stubs.local.url } } } } });
    assert.strictEqual(r.status, 1);
    assert.match(r.stderr, /Unknown server target "staging"\. Available targets: dev/);
    assert.deepStrictEqual(r.hits, []);
  });

  it('a misspelled defaultTarget exits 1 instead of falling back to pureadmin.io', async () => {
    const r = await hit([], { files: { 'home/.pureadmin.json': { defaultTarget: 'prdo', targets: { prod: { url: stubs.project.url } } } } });
    assert.strictEqual(r.status, 1);
    assert.match(r.stderr, /defaultTarget = "prdo" but no such target/);
  });

  it('a malformed .pureadmin.json exits 1 and names the file', async () => {
    const r = await hit([], { env: { PUREADMIN_URL: stubs.env.url }, files: { 'work/.pureadmin.json': '{ oops' } });
    assert.strictEqual(r.status, 1);
    assert.match(r.stderr, /Cannot parse .*\.pureadmin\.json/);
  });
});

describe('~/.pureadmin.json edits keep everything else', () => {
  const userConfig = {
    companies: { acme: { name: 'Acme' }, globex: { name: 'Globex' } },
    workspaces: {
      'C:/work/acme': 'acme',
      'C:/work/shared': { companies: ['acme', 'globex'], defaultCompany: 'acme' },
    },
    createPresets: { fast: { templateId: 'svelte' }, full: { templateId: 'phoenix' } },
    targets: { prod: { url: 'https://example.test', apiKey: 'keep-me' } },
    lastCreate: { template: 'svelte' },
  };
  const readHome = home => JSON.parse(fs.readFileSync(path.join(home, '.pureadmin.json'), 'utf-8'));

  it('profiles delete removes the company and its workspace links, nothing else', async () => {
    const { status, stderr, home } = await runCli(['profiles', 'delete', 'acme'], { files: { 'home/.pureadmin.json': userConfig } });
    assert.strictEqual(status, 0, stderr);
    const after = readHome(home);
    assert.deepStrictEqual(after.companies, { globex: { name: 'Globex' } });
    assert.deepStrictEqual(after.workspaces, { 'C:/work/shared': { companies: ['globex'], defaultCompany: 'globex' } });
    assert.deepStrictEqual(after.createPresets, userConfig.createPresets);
    assert.deepStrictEqual(after.targets, userConfig.targets);
    assert.deepStrictEqual(after.lastCreate, userConfig.lastCreate);
  });

  it('presets delete removes one preset, nothing else', async () => {
    const { status, stderr, home } = await runCli(['presets', 'delete', 'fast'], { files: { 'home/.pureadmin.json': userConfig } });
    assert.strictEqual(status, 0, stderr);
    const { createPresets, ...rest } = readHome(home);
    const { createPresets: _, ...expectedRest } = userConfig;
    assert.deepStrictEqual(createPresets, { full: { templateId: 'phoenix' } });
    assert.deepStrictEqual(rest, expectedRest);
  });

  it('profiles list and presets list show what is saved', async () => {
    const plain = s => s.replace(/\x1b\[[0-9;]*m/g, '');
    const profiles = await runCli(['profiles', 'list'], { files: { 'home/.pureadmin.json': userConfig } });
    assert.match(plain(profiles.stdout), /2 profile\(s\)/);
    assert.match(plain(profiles.stdout), /acme\s+Acme/);
    assert.match(plain(profiles.stdout), /workspace: C:\/work\/shared \(default\)/);
    const presets = await runCli(['presets', 'list'], { files: { 'home/.pureadmin.json': userConfig } });
    assert.match(plain(presets.stdout), /fast/);
    assert.match(plain(presets.stdout), /full/);
  });

  it('with no ~/.pureadmin.json, list says so', async () => {
    assert.match((await runCli(['profiles', 'list'])).stdout, /No company profiles configured/);
    assert.match((await runCli(['presets', 'list'])).stdout, /No presets|No saved presets/i);
  });
});
