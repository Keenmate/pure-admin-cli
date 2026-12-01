// themes pack: the build gate, the asset audit, and a ZIP the server accepts.
// The integrity check below mirrors pure-admin-io's ThemeIntegrity
// (lib/pure_admin_io/theme_integrity.ex) — if pack and the server drift
// apart, every upload is rejected, so this test fails first.
const { describe, it } = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { packThemes } = require('../lib/features/themes/theme-packaging-manager');
const { extractZip } = require('../lib/shared/providers/archives-provider');

const silentReporter = () => {
  const output = [];
  const record = (...a) => { output.push(a.join(' ')); };
  return { output, line: record, partial: record, error: record, detail: record };
};

function makeThemeDir(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-pack-'));
  for (const [name, content] of Object.entries(files)) {
    const p = path.join(dir, name);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, typeof content === 'string' || Buffer.isBuffer(content) ? content : JSON.stringify(content));
  }
  return dir;
}

async function pack(dir, opts = { noBuild: true }) {
  const reporter = silentReporter();
  try {
    const packages = await packThemes({ projectDir: dir, themeNames: [], opts, reporter });
    return { packages, error: null, output: reporter.output.join('\n') };
  } catch (error) {
    return { packages: null, error, output: reporter.output.join('\n') };
  }
}

// ── A JS mirror of the server's ThemeIntegrity ──
const sha256 = data => `sha256:${crypto.createHash('sha256').update(data).digest('hex')}`;
// Jason.encode! of a map: keys sorted at every level, no whitespace.
const canonicalJson = v => Array.isArray(v) ? `[${v.map(canonicalJson).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonicalJson(v[k])}`).join(',')}}`
  : JSON.stringify(v);
const METADATA_FIELDS = ['name', 'id', 'version', 'description', 'author', 'license', 'content', 'tags'];

function listFiles(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory()
    ? listFiles(path.join(dir, e.name), base)
    : [path.relative(base, path.join(dir, e.name)).replace(/\\/g, '/')]);
}

function verifyLikeServer(zipPath) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-pack-out-'));
  extractZip(zipPath, out);
  const themeJson = JSON.parse(fs.readFileSync(path.join(out, 'theme.json'), 'utf-8'));
  const actual = Object.fromEntries(listFiles(out).filter(f => f !== 'theme.json').map(f => [f, sha256(fs.readFileSync(path.join(out, f)))]));
  const metadata = Object.fromEntries(METADATA_FIELDS.filter(k => k in themeJson).map(k => [k, themeJson[k]]));
  const files = themeJson.checksums.files;
  const contentSha = sha256(Object.keys(files).sort().map(p => `${p}:${files[p]}`).join('\n') + `\n${themeJson.checksums.metadata}`);
  return { out, themeJson, actual, metadataHash: sha256(canonicalJson(metadata)), contentSha };
}

const fontBytes = Buffer.from([0x77, 0x4f, 0x46, 0x32, 1, 2, 3]);
const goodTheme = () => makeThemeDir({
  'theme.json': {
    id: 't', name: 'T', version: '1.2.0', author: 'A', license: 'MIT', tags: ['x', 'y'],
    content: '## T\n\nA theme.',
    fonts: { files: [{ family: 'Barlow', src: 'assets/fonts/b.woff2' }] },
  },
  'dist/t.css': "@font-face { font-family: 'Barlow'; src: url('../assets/fonts/b.woff2'); } :root { --pc-main-bg: #fff; }",
  'src/scss/t.scss': ':root { --pc-main-bg: #fff; }',
  'assets/fonts/b.woff2': fontBytes,
});

describe('themes pack', () => {
  it('writes a ZIP whose checksums the server verifies', async () => {
    const dir = goodTheme();
    const { packages, error, output } = await pack(dir);
    assert.strictEqual(error, null, output);
    assert.deepStrictEqual(packages.map(p => [p.id, p.version, path.basename(p.zipPath)]), [['t', '1.2.0', 'pure-admin-theme-t-1.2.0.zip']]);

    const { themeJson, actual, metadataHash, contentSha } = verifyLikeServer(packages[0].zipPath);
    assert.deepStrictEqual(Object.keys(actual).sort(), ['README.md', 'assets/fonts/b.woff2', 'css/t.css', 'scss/t.scss']);
    assert.deepStrictEqual(themeJson.checksums.files, actual, 'checksums.files matches the ZIP, both ways');
    assert.strictEqual(themeJson.checksums.metadata, metadataHash, 'metadata hash as the server computes it');
    assert.strictEqual(themeJson.checksums.content_sha, contentSha);
    assert.strictEqual(themeJson.exports.css, 'css/t.css', 'source paths rewritten to the ZIP layout');
    assert.strictEqual(themeJson.manifestVersion, '1.0');
  });

  // Stale CSS on disk, SCSS missing: the build fails, so pack must not ZIP the stale CSS.
  it('without --no-build, a theme that fails to build is not packed (single theme)', async () => {
    const dir = makeThemeDir({ 'theme.json': { id: 't', name: 'T', version: '1.0.0' }, 'dist/t.css': ':root{}' });
    const { error } = await pack(dir, {});
    assert.match(error?.message ?? '', /Build failed for t: SCSS not found/);
    assert.ok(!fs.existsSync(path.join(dir, 'dist', 'pure-admin-theme-t-1.0.0.zip')));
  });

  it('without --no-build, a theme that fails to build is not packed (workspace)', async () => {
    const dir = makeThemeDir({ 't/theme.json': { id: 't', name: 'T', version: '1.0.0' }, 't/dist/t.css': ':root{}' });
    const { error } = await pack(dir, {});
    assert.match(error?.message ?? '', /Build failed for 1 of 1 theme\(s\): t/);
    assert.ok(!fs.existsSync(path.join(dir, 'dist', 'pure-admin-theme-t-1.0.0.zip')));
  });

  it('a CSS url() to a file theme.json does not declare fails the pack', async () => {
    const dir = goodTheme();
    fs.appendFileSync(path.join(dir, 'dist/t.css'), " .x { background: url('../assets/img/bg.png'); }");
    fs.mkdirSync(path.join(dir, 'assets/img'));
    fs.writeFileSync(path.join(dir, 'assets/img/bg.png'), 'png');
    const { error, output } = await pack(dir);
    assert.match(error?.message ?? '', /Pack failed for 1 of 1 theme/);
    assert.match(output, /CSS references files not declared in theme\.json/);
    assert.match(output, /assets\/img\/bg\.png/);
  });

  it('a declared file that is missing on disk fails the pack', async () => {
    const dir = goodTheme();
    fs.rmSync(path.join(dir, 'assets/fonts/b.woff2'));
    const { error, output } = await pack(dir);
    assert.ok(error);
    assert.match(output, /declares files that are missing on disk/);
  });
});
