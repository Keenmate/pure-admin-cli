// templates pack: a ZIP the server accepts. The check mirrors pure-admin-io's
// TemplateIntegrity (lib/pure_admin_io/template_integrity.ex): template/ and
// pages/ files against checksums.files / .pages both ways, the helper hash,
// and the metadata hash.
const { describe, it } = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { packTemplates } = require('../lib/features/templates/templates-packaging-manager');
const { extractZip } = require('../lib/shared/providers/archives-provider');

const reporter = { line() {}, partial() {}, error() {}, detail() {} };
const sha256 = data => `sha256:${crypto.createHash('sha256').update(data).digest('hex')}`;
const canonicalJson = v => Array.isArray(v) ? `[${v.map(canonicalJson).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonicalJson(v[k])}`).join(',')}}`
  : JSON.stringify(v);
const METADATA_FIELDS = ['id', 'name', 'version', 'description', 'content', 'author', 'license', 'tags'];

function makeDir(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-tpack-'));
  for (const [name, content] of Object.entries(files)) {
    const p = path.join(dir, name);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, typeof content === 'string' ? content : JSON.stringify(content));
  }
  return dir;
}

function listFiles(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory()
    ? listFiles(path.join(dir, e.name), base)
    : [path.relative(base, path.join(dir, e.name)).replace(/\\/g, '/')]);
}

// What the server computes from the ZIP under a prefix: { relativePath: sha }.
function actualUnder(out, prefix) {
  return Object.fromEntries(listFiles(out).filter(f => f.startsWith(prefix))
    .map(f => [f.slice(prefix.length), sha256(fs.readFileSync(path.join(out, f)))]));
}

describe('templates pack', () => {
  it('writes a ZIP whose checksums the server verifies', async () => {
    const dir = makeDir({
      'template.json': { $schema: './schema.json', id: 'mini', name: 'Mini', version: '1.0.0', author: 'A', tags: ['svelte'], content: '## Mini' },
      'template.helper.js': 'module.exports = { prepare() {} };\n',
      'template/README.md': '# __APP_NAME__\n',
      'template/src/routes/+page.svelte': '<h1>hi</h1>\n',
      'pages/dashboard/page.svelte': '<p>dash</p>\n',
    });
    const packages = await packTemplates({ projectDir: dir, templateNames: [], opts: {}, reporter });
    assert.deepStrictEqual(packages.map(p => [p.id, p.version, path.basename(p.zipPath)]), [['mini', '1.0.0', 'mini-1.0.0.zip']]);

    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-tpack-out-'));
    extractZip(packages[0].zipPath, out);
    const manifest = JSON.parse(fs.readFileSync(path.join(out, 'template.json'), 'utf-8'));
    const { checksums } = manifest;

    assert.deepStrictEqual(checksums.files, actualUnder(out, 'template/'), 'template/ files, forward slashes, both ways');
    assert.deepStrictEqual(Object.keys(checksums.files).sort(), ['README.md', 'src/routes/+page.svelte']);
    assert.deepStrictEqual(checksums.pages, actualUnder(out, 'pages/'));
    assert.strictEqual(checksums.helper, sha256(fs.readFileSync(path.join(out, 'template.helper.js'))));
    const metadata = Object.fromEntries(METADATA_FIELDS.filter(k => k in manifest).map(k => [k, manifest[k]]));
    assert.strictEqual(checksums.metadata, sha256(canonicalJson(metadata)));
    assert.ok(!('$schema' in manifest), '$schema is stripped');
  });

  it('a malformed template.json stops the pack (and so the publish)', async () => {
    const dir = makeDir({ 'template.json': '{ "id": "bad", oops' });
    await assert.rejects(packTemplates({ projectDir: dir, templateNames: [], opts: {}, reporter }), /Cannot parse .*template\.json/);
  });
});
