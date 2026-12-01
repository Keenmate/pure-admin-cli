// `themes` commands run through the real binary: exit codes and error
// messages that scripts and CI rely on. See docs/feature-matrix.md.
const { describe, it } = require('node:test');
const assert = require('node:assert');
const { runCli } = require('./support/cli-sandbox');

const REQUIRED = [
  '--pc-border-radius', '--pc-border-radius-sm', '--pc-border-radius-lg',
  '--pc-primary-color', '--pc-primary-color-hover',
  '--pc-text-color-1', '--pc-text-color-2', '--pc-main-bg', '--pc-page-bg',
  '--pa-btn-secondary-outline-color', '--pc-border-color',
];
const validCss = `:root { ${REQUIRED.map(n => `${n}: #000;`).join(' ')} ${Array.from({ length: 9 }, (_, i) => `--pc-palette-${i + 1}: #000;`).join(' ')} }`;

function themeFiles({ css = validCss, themeJson = { id: 't', name: 'T' } } = {}) {
  return {
    'work/theme.json': typeof themeJson === 'string' ? themeJson : JSON.stringify(themeJson),
    'work/dist/t.css': css,
  };
}

describe('themes validate (the CI gate)', () => {
  it('a valid theme exits 0', async () => {
    const { status, stdout, stderr } = await runCli(['themes', 'validate'], { files: themeFiles() });
    assert.strictEqual(status, 0, stdout + stderr);
    assert.match(stdout, /all passed|warning/);
  });

  it('a theme with errors exits 1 with "Validation failed"', async () => {
    const css = validCss.replace('--pc-primary-color:', '--pc-accent:');
    const { status, stdout, stderr } = await runCli(['themes', 'validate'], { files: themeFiles({ css }) });
    assert.strictEqual(status, 1);
    assert.match(stdout, /--pc-primary-color/);
    assert.match(stderr, /Validation failed: 1 error\(s\)/);
  });

  it('a malformed theme.json names the file', async () => {
    const { status, stderr } = await runCli(['themes', 'validate'], { files: themeFiles({ themeJson: '{ "id": "t", oops' }) });
    assert.strictEqual(status, 1);
    assert.match(stderr, /Cannot parse .*theme\.json/);
  });
});

describe('themes lint', () => {
  it('a malformed theme.json names the file', async () => {
    const { status, stderr } = await runCli(['themes', 'lint'], { files: themeFiles({ themeJson: '{ "id": "t", oops' }) });
    assert.strictEqual(status, 1);
    assert.match(stderr, /Cannot parse .*theme\.json/);
  });
});
