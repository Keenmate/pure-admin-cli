// themes add / install / update / ci through the real binary against a stub
// pureadmin.io. See docs/feature-matrix.md (CLI-THEMES-*).
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { runCli, startStubServer } = require('./support/cli-sandbox');
const { createZip } = require('../lib/shared/providers/archives-provider');

async function makeThemeZip(version) {
  const zipPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pa-zip-')), 'audi.zip');
  await createZip(zipPath, archive => {
    archive.append(JSON.stringify({ id: 'audi', version }), { name: 'theme.json' });
    archive.append(`/* audi ${version} */`, { name: 'dist/audi.css' });
  });
  return fs.readFileSync(zipPath);
}

const read = (dir, file) => fs.readFileSync(path.join(dir, file), 'utf-8');
const readJson = (dir, file) => JSON.parse(read(dir, file));
const lockOf = (version, sha) => JSON.stringify({ themes: { audi: { version, source: 'remote', ...(sha ? { content_sha: sha } : {}) } } }, null, 2);
const brokenLock = JSON.stringify({ themes: { broken: { version: '1.0.0', source: 'remote' } } });

describe('themes registry commands', () => {
  let stub;
  const downloads = () => stub.requests.filter(r => r.path.endsWith('/download')).map(r => r.url);
  before(async () => {
    const zip = await makeThemeZip('2.1.0');
    stub = await startStubServer({
      '/api/themes/audi': { body: { theme: { slug: 'audi', name: 'Audi', latest: '2.1.0', content_sha: 'sha-210' } } },
      '/api/themes/audi/download': { headers: { 'Content-Type': 'application/zip' }, body: zip },
      '/api/themes/broken/download': { status: 500, body: 'boom' },
    });
  });
  after(() => stub.close());
  const run = (args, files) => {
    stub.requests.length = 0;
    return runCli(args, { server: stub.url, files });
  };

  describe('themes ci', () => {
    it('a declared theme with no lock entry exits 1, names it, and does nothing', async () => {
      const { status, stderr, workDir } = await run(['themes', 'ci'], { 'work/pureadmin.json': { themes: { audi: {} } } });
      assert.strictEqual(status, 1);
      assert.match(stderr, /declared in pureadmin\.json but have no valid entry in the lockfile/);
      assert.match(stderr, /- audi/);
      assert.match(stderr, /themes install/);
      assert.deepStrictEqual(fs.readdirSync(workDir), ['pureadmin.json'], 'ci must write nothing');
      assert.strictEqual(stub.requests.length, 0);
    });

    it('downloads exactly the locked version and leaves the lock alone', async () => {
      const lock = lockOf('2.0.0', 'sha-200');
      const { status, stderr, workDir } = await run(['themes', 'ci'], {
        'work/pureadmin.json': { themes: { audi: {} } },
        'work/pureadmin.lock.json': lock,
      });
      assert.strictEqual(status, 0, stderr);
      assert.deepStrictEqual(downloads(), ['/api/themes/audi/download?version=2.0.0']);
      assert.ok(fs.existsSync(path.join(workDir, 'static/themes/audi/dist/audi.css')));
      assert.strictEqual(read(workDir, 'pureadmin.lock.json'), lock);
    });

    it('a failed download exits 1', async () => {
      const { status } = await run(['themes', 'ci'], {
        'work/pureadmin.json': { themes: { broken: {} } },
        'work/pureadmin.lock.json': brokenLock,
      });
      assert.strictEqual(status, 1);
    });

    it('a malformed lockfile exits 1 and names the file', async () => {
      const { status, stderr } = await run(['themes', 'ci'], {
        'work/pureadmin.json': { themes: { audi: {} } },
        'work/pureadmin.lock.json': '{ "themes": oops',
      });
      assert.strictEqual(status, 1);
      assert.match(stderr, /Cannot parse .*pureadmin\.lock\.json/);
    });
  });

  describe('themes add', () => {
    it('locks the version it downloaded, with its content_sha', async () => {
      const { status, stderr, workDir } = await run(['themes', 'add', 'audi'], { 'work/pureadmin.json': {} });
      assert.strictEqual(status, 0, stderr);
      assert.deepStrictEqual(downloads(), ['/api/themes/audi/download?version=2.1.0']);
      assert.deepStrictEqual(readJson(workDir, 'pureadmin.json').themes, { audi: {} });
      const locked = readJson(workDir, 'pureadmin.lock.json').themes.audi;
      assert.strictEqual(locked.version, '2.1.0');
      assert.strictEqual(locked.content_sha, 'sha-210');
      assert.ok(fs.existsSync(path.join(workDir, 'static/themes/audi/theme.json')));
    });

    it('asks for a version compatible with the project core', async () => {
      const { status, stderr } = await run(['themes', 'add', 'audi'], {
        'work/pureadmin.json': {},
        'work/package.json': { dependencies: { '@keenmate/pure-admin-core': '^2.5.0' } },
      });
      assert.strictEqual(status, 0, stderr);
      assert.ok(stub.requests.some(r => r.url === '/api/themes/audi?core_version=2.5.0'), stub.requests.map(r => r.url).join(', '));
    });

    it('a theme it cannot add exits 1, and the ones it could are still saved', async () => {
      const { status, stderr, workDir } = await run(['themes', 'add', 'audi', 'nope'], { 'work/pureadmin.json': {} });
      assert.strictEqual(status, 1);
      assert.match(stderr, /1 of 2 theme\(s\) could not be added: nope/);
      assert.deepStrictEqual(Object.keys(readJson(workDir, 'pureadmin.json').themes), ['audi']);
      assert.deepStrictEqual(Object.keys(readJson(workDir, 'pureadmin.lock.json').themes), ['audi']);
    });
  });

  describe('themes install', () => {
    it('a valid lock downloads the locked version and is not rewritten', async () => {
      const lock = lockOf('2.0.0', 'sha-200');
      const { status, stderr, workDir } = await run(['themes', 'install'], {
        'work/pureadmin.json': { themes: { audi: {} } },
        'work/pureadmin.lock.json': lock,
      });
      assert.strictEqual(status, 0, stderr);
      assert.deepStrictEqual(downloads(), ['/api/themes/audi/download?version=2.0.0']);
      assert.strictEqual(read(workDir, 'pureadmin.lock.json'), lock);
    });

    it('a declared theme with no lock entry is resolved and locked', async () => {
      const { status, stderr, workDir } = await run(['themes', 'install'], { 'work/pureadmin.json': { themes: { audi: {} } } });
      assert.strictEqual(status, 0, stderr);
      const locked = readJson(workDir, 'pureadmin.lock.json').themes.audi;
      assert.strictEqual(locked.version, '2.1.0');
      assert.strictEqual(locked.content_sha, 'sha-210');
    });

    it('lock entries not declared in pureadmin.json are pruned', async () => {
      const { status, stderr, workDir } = await run(['themes', 'install'], {
        'work/pureadmin.json': { themes: { audi: {} } },
        'work/pureadmin.lock.json': JSON.stringify({ themes: {
          audi: { version: '2.0.0', source: 'remote' },
          gone: { version: '1.0.0', source: 'remote' },
        } }),
      });
      assert.strictEqual(status, 0, stderr);
      assert.deepStrictEqual(Object.keys(readJson(workDir, 'pureadmin.lock.json').themes), ['audi']);
    });

    it('a theme only in .pureadmin.json is copied but never locked', async () => {
      const { status, stderr, workDir } = await run(['themes', 'install'], {
        'work/pureadmin.json': {},
        'work/.pureadmin.json': { themes: { mine: { path: '../mine' } } },
        'mine/theme.json': { id: 'mine', version: '0.1.0' },
      });
      assert.strictEqual(status, 0, stderr);
      assert.ok(fs.existsSync(path.join(workDir, 'static/themes/mine/theme.json')));
      assert.ok(!fs.existsSync(path.join(workDir, 'pureadmin.lock.json')), 'no lockfile for a local-only theme');
    });

    it('a failed download exits 1', async () => {
      const { status } = await run(['themes', 'install'], {
        'work/pureadmin.json': { themes: { broken: {} } },
        'work/pureadmin.lock.json': brokenLock,
      });
      assert.strictEqual(status, 1);
    });
  });

  describe('themes update', () => {
    it('bumps the lock and never touches pureadmin.json or .pureadmin.json', async () => {
      const base = JSON.stringify({ themes: { audi: {} } });
      const local = JSON.stringify({ extractor: 'auto' });
      const { status, stderr, workDir } = await run(['themes', 'update'], {
        'work/pureadmin.json': base,
        'work/.pureadmin.json': local,
        'work/pureadmin.lock.json': lockOf('2.0.0', 'sha-200'),
      });
      assert.strictEqual(status, 0, stderr);
      assert.strictEqual(read(workDir, 'pureadmin.json'), base);
      assert.strictEqual(read(workDir, '.pureadmin.json'), local);
      assert.strictEqual(readJson(workDir, 'pureadmin.lock.json').themes.audi.version, '2.1.0');
      assert.deepStrictEqual(downloads(), ['/api/themes/audi/download?version=2.1.0']);
    });

    it('an unchanged content_sha downloads nothing', async () => {
      const { status } = await run(['themes', 'update'], {
        'work/pureadmin.json': { themes: { audi: {} } },
        'work/pureadmin.lock.json': lockOf('2.1.0', 'sha-210'),
      });
      assert.strictEqual(status, 0);
      assert.deepStrictEqual(downloads(), []);
    });

    it('a theme it cannot update exits 1', async () => {
      const { status } = await run(['themes', 'update'], { 'work/pureadmin.json': { themes: { nope: {} } } });
      assert.strictEqual(status, 1);
    });
  });
});
