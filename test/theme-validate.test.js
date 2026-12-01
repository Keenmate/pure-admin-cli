// Tests for the token-contract checks in `themes validate`
// (lib/theme-css-audit.js + validateThemeCss). Each case builds a minimal
// theme in a temp dir and asserts the check fires on the broken input and
// stays quiet on the fixed one.

const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { auditThemeCss } = require('../lib/features/themes/theme-css-checks');
const { validateThemeCss } = require('../lib/features/themes/validate-commands');

function makeTheme({ scss = '', theme = {}, schema } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-validate-'));
  fs.mkdirSync(path.join(dir, 'src', 'scss'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'scss', 't.scss'), scss);
  if (schema) {
    fs.writeFileSync(path.join(dir, 'schema.json'), JSON.stringify(schema));
    theme = { $schema: './schema.json', ...theme };
  }
  return { dir, theme: { id: 't', exports: { scss: './src/scss/t.scss' }, ...theme } };
}

describe('auditThemeCss', () => {
  it('flags a token read with no fallback that nothing defines', () => {
    const { dir, theme } = makeTheme();
    const css = ':root { --pc-text-color-1: #000; } .a { color: var(--pc-text-color); } .b { color: var(--pc-other, red); }';
    assert.deepStrictEqual(auditThemeCss({ css, themeDir: dir, theme }).unresolvedTokens, ['--pc-text-color']);
  });

  it('treats a token defined only inside @media print as undefined on screen', () => {
    const { dir, theme } = makeTheme();
    const css = '.hint { color: var(--pc-text-color-3); } @media print { .sheet { --pc-text-color-3: #555; } .x { color: var(--pc-print-only); } }';
    assert.deepStrictEqual(auditThemeCss({ css, themeDir: dir, theme }).unresolvedTokens, ['--pc-text-color-3']);
    const fixed = ':root { --pc-text-color-3: #999; } ' + css;
    assert.deepStrictEqual(auditThemeCss({ css: fixed, themeDir: dir, theme }).unresolvedTokens, []);
  });

  it('flags a --pc-/--pa- override the theme sets but nothing reads', () => {
    const { dir, theme } = makeTheme({
      scss: ':root {\n  --pc-multiselect-pill-bg: red;\n  --pa-card-bg: blue;\n  --base-main-bg: #fff;\n  // --pa-commented-out: 1;\n}\n',
    });
    const css = '.card { background: var(--pa-card-bg); }';
    assert.deepStrictEqual(auditThemeCss({ css, themeDir: dir, theme }).deadOverrides, ['--pc-multiselect-pill-bg']);
  });

  it('flags raw Sass left in a custom property value', () => {
    const { dir, theme } = makeTheme();
    const css = ':root { --pa-ok: #fff; --pa-bad: $ci-gold; --pa-bad2: rgba(#{$x}, .5); content: "$fine"; }';
    const { sassLeftovers } = auditThemeCss({ css, themeDir: dir, theme });
    assert.strictEqual(sassLeftovers.length, 2);
    assert.match(sassLeftovers[0], /^--pa-bad: \$ci-gold/);
  });

  it('flags declared modes / variants whose class is missing', () => {
    const { dir, theme } = makeTheme({
      theme: {
        modeCssClass: 'pc-mode-{mode}',
        variantCssClass: 'pa-color-{variant}',
        colorVariants: [
          { id: '', modes: [{ id: 'light' }, { id: 'dark' }] },
          { id: 'blue', modes: [{ id: 'light' }] },
        ],
      },
    });
    const css = ':root, .pc-mode-light { --x: 1; } .pc-mode-darker { --x: 2; }';
    assert.deepStrictEqual(auditThemeCss({ css, themeDir: dir, theme }).missingClasses,
      ['.pc-mode-dark (mode "dark")', '.pa-color-blue (variant "blue")']);
  });

  it('flags a declared font family with no @font-face', () => {
    const { dir, theme } = makeTheme({
      theme: { fonts: { files: [{ family: 'Barlow', src: 'assets/fonts/b.woff2' }, { family: 'Play', src: 'assets/fonts/p.woff2' }] } },
    });
    const css = "@font-face { font-family: 'Barlow'; src: url('../assets/fonts/b.woff2'); }";
    assert.deepStrictEqual(auditThemeCss({ css, themeDir: dir, theme }).fontFamiliesWithoutFace, ['Play']);
  });
});

describe('validateThemeCss', () => {
  const schema = {
    type: 'object',
    required: ['id', 'name', 'manifestVersion'],
    properties: { id: { type: 'string' }, name: { type: 'string' }, manifestVersion: { type: 'string' } },
  };

  it('fails theme.json that does not match its $schema, ignoring pack-added fields', () => {
    const bad = makeTheme({ schema, theme: { id: 't' } });
    const r1 = validateThemeCss('', bad.dir, bad.theme);
    assert.strictEqual(r1.results.manifest[0].status, 'fail');
    assert.match(r1.results.manifest[0].detail, /name/);
    assert.doesNotMatch(r1.results.manifest[0].detail, /manifestVersion/);

    const good = makeTheme({ schema, theme: { name: 'T' } });
    assert.strictEqual(validateThemeCss('', good.dir, good.theme).results.manifest[0].status, 'pass');
  });

  it('reports Sass leftovers as errors and unresolved tokens as warnings', () => {
    const { dir, theme } = makeTheme();
    const { errors, warnings } = validateThemeCss(':root { --pa-bad: $x; } .a { color: var(--pc-nope); }', dir, theme);
    assert.ok(errors.some(e => /raw Sass/.test(e)));
    assert.ok(warnings.some(w => /unresolved token/.test(w)));
    assert.ok(!errors.some(e => /unresolved/.test(e)));
  });
});
