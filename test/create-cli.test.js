// `pureadmin create` through the real binary against a stub pureadmin.io:
// the template ZIP path, substitution, feature stripping, the fallback rules
// and the exit code when the app ends up incomplete.
// See docs/feature-matrix.md (CLI-CREATE-*).
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { runCli, startStubServer } = require('./support/cli-sandbox');
const { createZip } = require('../lib/shared/providers/archives-provider');

// The template's prepare/prepareLate record what they saw, so the tests can
// check the template contract (ctx.themes / ctx.themesData, helper aliases).
const helperSource = `
module.exports = {
  prepare(ctx, helpers) {
    helpers.setAppName(ctx);
    helpers.setAppIdSnake(ctx);
    ctx.placeholders.GREETING = 'hello';
  },
  prepareLate(ctx, helpers) {
    ctx.placeholders.THEMES = ctx.themes.map(t => t.slug).join(',');
    ctx.placeholders.THEMES_ALIAS = String(ctx.themesData === ctx.themes);
    ctx.placeholders.HELPER_ALIAS = String(helpers.collectSidebarItems === helpers.getSidebarItems);
  },
};
`;

const templateFiles = {
  'template.json': JSON.stringify({
    id: 'mini', version: '1.0.0',
    features: { profilePanel: { cli: '--profile-panel', points: ['profile-panel'] } },
  }),
  'template.helper.js': helperSource,
  'template/README.md': [
    '# __APP_NAME__',
    'greeting: __GREETING__',
    'themes: __THEMES__',
    'themesData alias: __THEMES_ALIAS__',
    'collect alias: __HELPER_ALIAS__',
    'icon: __ICON:rocket__',
    '',
  ].join('\n'),
  // A placeholder in a folder name, and per-file icon imports
  'template/src/__APP_ID_SNAKE__/Nav.svelte': '<script>\n\t__EXTRA_IMPORTS__\n</script>\n__ICON:rocket__\n',
  // data-pa blocks are stripped in source files (.html, .svelte, …), not .md
  'template/index.html': [
    '<main>',
    '<!-- data-pa="profile-panel" -->',
    'PROFILE PANEL',
    '<!-- /data-pa="profile-panel" -->',
    'BETWEEN',
    '<!-- data-pa="profile-panel" -->',
    'SECOND PROFILE BLOCK',
    '<!-- /data-pa="profile-panel" -->',
    '</main>',
    '',
  ].join('\n'),
};

async function makeZip(files) {
  const zipPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pa-tpl-zip-')), 't.zip');
  await createZip(zipPath, archive => {
    for (const [name, content] of Object.entries(files)) archive.append(content, { name });
  });
  return fs.readFileSync(zipPath);
}

async function makeThemeZip() {
  return makeZip({ 'theme.json': JSON.stringify({ id: 'audi', version: '1.0.0' }), 'dist/audi.css': '/* audi */' });
}

// Temp folders `create` leaves behind for template `id`.
const leftovers = id => fs.readdirSync(os.tmpdir()).filter(n => n.startsWith(`pureadmin-template-${id}-`));
// Runs fn and returns the temp entries it left behind.
async function newLeftovers(id, fn) {
  const before = new Set(leftovers(id));
  const result = await fn();
  return { ...result, left: leftovers(id).filter(n => !before.has(n)) };
}

describe('create from the template ZIP', () => {
  let stub;
  before(async () => {
    const zip = await makeZip(templateFiles);
    stub = await startStubServer({
      '/api/templates/mini/download': { headers: { 'Content-Type': 'application/zip' }, body: zip },
      '/api/templates/nozip/download': { headers: { 'Content-Type': 'application/zip' }, body: await makeZip({ 'README.md': 'no manifest' }) },
      '/api/templates/garbled/download': { headers: { 'Content-Type': 'application/zip' }, body: 'this is not a zip' },
      '/api/templates/down/download': { status: 503, body: 'maintenance' },
      '/api/templates/recipe500/download': { status: 404, body: 'no zip' },
      '/api/tools/templates/recipe500': { status: 500, body: 'boom' },
      '/api/themes': { body: { themes: [{ slug: 'audi', name: 'Audi', latest: '1.0.0' }, { slug: 'broken', name: 'Broken', latest: '1.0.0' }] } },
      '/api/themes/audi': { body: { theme: { slug: 'audi', name: 'Audi', latest: '1.0.0', content_sha: 's' } } },
      '/api/themes/audi/download': { headers: { 'Content-Type': 'application/zip' }, body: await makeThemeZip() },
      '/api/themes/broken': { body: { theme: { slug: 'broken', name: 'Broken', latest: '1.0.0' } } },
      '/api/themes/broken/download': { status: 500, body: 'boom' },
    });
  });
  after(() => stub.close());
  const create = (template, extra = []) =>
    runCli(['create', 'my-app', '--template', template, '--themes', 'audi', '--no-install', '--font-awesome', ...extra], { server: stub.url });

  it('builds the app: placeholders, icons, disabled features stripped, themes installed', async () => {
    const { status, stdout, stderr, workDir, left } = await newLeftovers('mini', () => create('mini'));
    assert.strictEqual(status, 0, stdout + stderr);
    const appDir = path.join(workDir, 'my-app');
    const readme = fs.readFileSync(path.join(appDir, 'README.md'), 'utf-8');
    assert.match(readme, /^# My App$/m);
    assert.match(readme, /greeting: hello/);
    assert.match(readme, /themes: audi/);
    assert.match(readme, /icon: <i class="[^"]*fa-rocket[^"]*"><\/i>/);
    const html = fs.readFileSync(path.join(appDir, 'index.html'), 'utf-8');
    assert.doesNotMatch(html, /PROFILE PANEL/, 'a disabled feature block is removed');
    assert.doesNotMatch(html, /SECOND PROFILE BLOCK/, 'every block of that feature is removed');
    assert.match(html, /BETWEEN/);
    assert.doesNotMatch(readme, /__[A-Z_]+__/, 'no placeholder is left');
    assert.ok(!fs.existsSync(path.join(appDir, 'template.json')), 'template artifacts are not copied');
    assert.ok(!fs.existsSync(path.join(appDir, 'template.helper.js')));
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(appDir, 'pureadmin.json'), 'utf-8')).themes, { audi: {} });
    assert.ok(fs.existsSync(path.join(appDir, 'static/themes/audi/dist/audi.css')));
    assert.deepStrictEqual(left, [], 'the downloaded template is removed');
  });

  it('renames placeholder folders; Lucide adds per-file imports, FontAwesome none', async () => {
    const fa = await create('mini');
    assert.strictEqual(fa.status, 0, fa.stderr);
    const faNav = fs.readFileSync(path.join(fa.workDir, 'my-app', 'src', 'my_app', 'Nav.svelte'), 'utf-8');
    assert.strictEqual(faNav, '<script>\n</script>\n<i class="fa-solid fa-rocket"></i>\n');

    const lucide = await runCli(['create', 'my-app', '--template', 'mini', '--themes', 'audi', '--no-install', '--lucide'], { server: stub.url });
    assert.strictEqual(lucide.status, 0, lucide.stderr);
    const lucideNav = fs.readFileSync(path.join(lucide.workDir, 'my-app', 'src', 'my_app', 'Nav.svelte'), 'utf-8');
    assert.strictEqual(lucideNav, "<script>\n\timport Rocket from '@lucide/svelte/icons/rocket';\n</script>\n<Rocket size={18} />\n");
  });

  it('keeps the template contract: ctx.themesData and helpers.collect* still work', async () => {
    const { status, workDir } = await create('mini');
    assert.strictEqual(status, 0);
    const readme = fs.readFileSync(path.join(workDir, 'my-app', 'README.md'), 'utf-8');
    assert.match(readme, /themesData alias: true/);
    assert.match(readme, /collect alias: true/);
  });

  it('an enabled feature keeps its block', async () => {
    const { status, workDir } = await create('mini', ['--profile-panel']);
    assert.strictEqual(status, 0);
    assert.match(fs.readFileSync(path.join(workDir, 'my-app', 'index.html'), 'utf-8'), /PROFILE PANEL/);
  });

  it('a 5xx for the template is an error, not a fallback to the bundled recipe', async () => {
    const { status, stderr, workDir } = await create('down');
    assert.strictEqual(status, 1);
    assert.match(stderr, /HTTP 503/);
    assert.ok(!fs.existsSync(path.join(workDir, 'my-app')));
    assert.ok(!stub.requests.some(r => r.path === '/api/tools/templates/down'), 'no recipe fallback after a 5xx');
  });

  it('a 5xx for the recipe (after a 404 ZIP) is an error, not the bundled recipe', async () => {
    const { status, stderr } = await create('recipe500');
    assert.strictEqual(status, 1);
    assert.match(stderr, /HTTP 500 from \/api\/tools\/templates\/recipe500/);
  });

  it('a ZIP without template.json is an error and leaves nothing behind', async () => {
    const { status, stderr, left } = await newLeftovers('nozip', () => create('nozip'));
    assert.strictEqual(status, 1);
    assert.match(stderr, /Template ZIP for "nozip" has no template\.json/);
    assert.deepStrictEqual(left, []);
  });

  it('a broken ZIP is an error and leaves nothing behind', async () => {
    const { status, stderr, left } = await newLeftovers('garbled', () => create('garbled'));
    assert.strictEqual(status, 1);
    assert.match(stderr, /Template ZIP for "garbled" could not be extracted/);
    assert.deepStrictEqual(left, []);
  });

  it('a theme that fails to download leaves the app "incomplete" and exits 1', async () => {
    const { status, stdout, stderr, workDir } = await runCli(
      ['create', 'my-app', '--template', 'mini', '--themes', 'audi,broken', '--no-install', '--font-awesome'],
      { server: stub.url },
    );
    assert.strictEqual(status, 1);
    assert.match(stdout, /App created, but incomplete/);
    assert.match(stdout, /1 theme\(s\) failed to install/);
    assert.match(stderr, /App created with 1 problem\(s\)/);
    assert.ok(fs.existsSync(path.join(workDir, 'my-app', 'README.md')), 'the app itself is kept');
  });

  it('a failed dependency install leaves the app "incomplete" and exits 1', async () => {
    // A fake pnpm first on PATH: answers --version, fails everything else.
    const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-fake-pm-'));
    fs.writeFileSync(path.join(bin, 'pnpm.cmd'), '@echo off\r\nif "%1"=="--version" (echo 9.0.0& exit /b 0)\r\nexit /b 1\r\n');
    fs.writeFileSync(path.join(bin, 'pnpm'), '#!/bin/sh\n[ "$1" = "--version" ] && { echo 9.0.0; exit 0; }\nexit 1\n', { mode: 0o755 });
    const withPackageJson = await makeZip({ ...templateFiles, 'template/package.json': '{ "name": "__APP_NAME__" }' });
    const pkgStub = await startStubServer({
      '/api/templates/mini/download': { headers: { 'Content-Type': 'application/zip' }, body: withPackageJson },
      '/api/themes': { body: { themes: [{ slug: 'audi', name: 'Audi', latest: '1.0.0' }] } },
      '/api/themes/audi': { body: { theme: { slug: 'audi', name: 'Audi', latest: '1.0.0' } } },
      '/api/themes/audi/download': { headers: { 'Content-Type': 'application/zip' }, body: await makeThemeZip() },
    });
    try {
      const { status, stdout, stderr } = await runCli(['create', 'my-app', '--template', 'mini', '--themes', 'audi', '--font-awesome'], {
        server: pkgStub.url,
        env: { PATH: `${bin}${path.delimiter}${process.env.PATH}` },
      });
      assert.strictEqual(status, 1, stdout + stderr);
      assert.match(stdout, /pnpm install failed/);
      assert.match(stdout, /App created, but incomplete/);
      assert.match(stdout, /- pnpm install failed/);
      assert.doesNotMatch(stdout, /theme\(s\) failed/, 'the install is the only problem');
      assert.match(stdout, /Next steps:[\s\S]*pnpm install/, 'the next steps tell the user to install');
    } finally {
      await pkgStub.close();
      fs.rmSync(bin, { recursive: true, force: true });
    }
  });
});
