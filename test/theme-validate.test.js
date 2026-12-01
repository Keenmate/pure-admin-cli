// Tests for the token-contract checks in `themes validate`
// (lib/theme-css-audit.js + checkThemePackage). Each case builds a minimal
// theme in a temp dir and asserts the check fires on the broken input and
// stays quiet on the fixed one.

const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { checkThemeCss } = require('../lib/features/themes/theme-css-checks');
const { checkThemePackage } = require('../lib/features/themes/validate-commands');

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

describe('checkThemeCss', () => {
  it('flags a token read with no fallback that nothing defines', () => {
    const { dir, theme } = makeTheme();
    const css = ':root { --pc-text-color-1: #000; } .a { color: var(--pc-text-color); } .b { color: var(--pc-other, red); }';
    assert.deepStrictEqual(checkThemeCss({ css, themeDir: dir, theme }).unresolvedTokens, ['--pc-text-color']);
  });

  it('treats a token defined only inside @media print as undefined on screen', () => {
    const { dir, theme } = makeTheme();
    const css = '.hint { color: var(--pc-text-color-3); } @media print { .sheet { --pc-text-color-3: #555; } .x { color: var(--pc-print-only); } }';
    assert.deepStrictEqual(checkThemeCss({ css, themeDir: dir, theme }).unresolvedTokens, ['--pc-text-color-3']);
    const fixed = ':root { --pc-text-color-3: #999; } ' + css;
    assert.deepStrictEqual(checkThemeCss({ css: fixed, themeDir: dir, theme }).unresolvedTokens, []);
  });

  it('flags a --pc-/--pa- override the theme sets but nothing reads', () => {
    const { dir, theme } = makeTheme({
      scss: ':root {\n  --pc-multiselect-pill-bg: red;\n  --pa-card-bg: blue;\n  --base-main-bg: #fff;\n  // --pa-commented-out: 1;\n}\n',
    });
    const css = '.card { background: var(--pa-card-bg); }';
    assert.deepStrictEqual(checkThemeCss({ css, themeDir: dir, theme }).deadOverrides, ['--pc-multiselect-pill-bg']);
  });

  it('flags raw Sass left in a custom property value', () => {
    const { dir, theme } = makeTheme();
    const css = ':root { --pa-ok: #fff; --pa-bad: $ci-gold; --pa-bad2: rgba(#{$x}, .5); content: "$fine"; }';
    const { sassLeftovers } = checkThemeCss({ css, themeDir: dir, theme });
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
    assert.deepStrictEqual(checkThemeCss({ css, themeDir: dir, theme }).missingClasses,
      ['.pc-mode-dark (mode "dark")', '.pa-color-blue (variant "blue")']);
  });

  it('flags a declared font family with no @font-face', () => {
    const { dir, theme } = makeTheme({
      theme: { fonts: { files: [{ family: 'Barlow', src: 'assets/fonts/b.woff2' }, { family: 'Play', src: 'assets/fonts/p.woff2' }] } },
    });
    const css = "@font-face { font-family: 'Barlow'; src: url('../assets/fonts/b.woff2'); }";
    assert.deepStrictEqual(checkThemeCss({ css, themeDir: dir, theme }).fontFamiliesWithoutFace, ['Play']);
  });
});

describe('checkThemePackage', () => {
  const schema = {
    type: 'object',
    required: ['id', 'name', 'manifestVersion'],
    properties: { id: { type: 'string' }, name: { type: 'string' }, manifestVersion: { type: 'string' } },
  };

  it('fails theme.json that does not match its $schema, ignoring pack-added fields', () => {
    const bad = makeTheme({ schema, theme: { id: 't' } });
    const r1 = checkThemePackage('', bad.dir, bad.theme);
    assert.strictEqual(r1.results.manifest[0].status, 'fail');
    assert.match(r1.results.manifest[0].detail, /name/);
    assert.doesNotMatch(r1.results.manifest[0].detail, /manifestVersion/);

    const good = makeTheme({ schema, theme: { name: 'T' } });
    assert.strictEqual(checkThemePackage('', good.dir, good.theme).results.manifest[0].status, 'pass');
  });

  it('reports Sass leftovers as errors and unresolved tokens as warnings', () => {
    const { dir, theme } = makeTheme();
    const { errors, warnings } = checkThemePackage(':root { --pa-bad: $x; } .a { color: var(--pc-nope); }', dir, theme);
    assert.ok(errors.some(e => /raw Sass/.test(e)));
    assert.ok(warnings.some(w => /unresolved token/.test(w)));
    assert.ok(!errors.some(e => /unresolved/.test(e)));
  });
});

describe('checkThemePackage — required pure-css 2.0 tokens', () => {
  const required = [
    '--pc-border-radius', '--pc-border-radius-sm', '--pc-border-radius-lg',
    '--pc-primary-color', '--pc-primary-color-hover',
    '--pc-text-color-1', '--pc-text-color-2', '--pc-main-bg', '--pc-page-bg',
    '--pa-btn-secondary-outline-color', '--pc-border-color',
  ];
  const palette = n => Array.from({ length: n }, (_, i) => `--pc-palette-${i + 1}: #000;`).join(' ');
  const cssWith = (names, slots = 9) => `:root { ${names.map(n => `${n}: #000;`).join(' ')} ${palette(slots)} }`;
  const missing = errors => errors.filter(e => / missing$|none defined/.test(e));

  it('a theme with every required token has no missing-token errors', () => {
    const { dir, theme } = makeTheme();
    assert.deepStrictEqual(missing(checkThemePackage(cssWith(required), dir, theme).errors), []);
  });

  it('the pre-2.0 accent names do not satisfy --pc-primary-color', () => {
    const { dir, theme } = makeTheme();
    const old = required.filter(n => !n.startsWith('--pc-primary')).concat('--pc-accent', '--pc-accent-hover');
    assert.deepStrictEqual(missing(checkThemePackage(cssWith(old), dir, theme).errors),
      ['--pc-primary-color missing', '--pc-primary-color-hover missing']);
  });

  it('no palette slot is an error; some missing slots is a warning', () => {
    const { dir, theme } = makeTheme();
    const none = checkThemePackage(cssWith(required, 0).replace(/--pc-palette/g, '--pc-color'), dir, theme);
    assert.deepStrictEqual(missing(none.errors), ['--pc-palette-{1-9} none defined']);
    const some = checkThemePackage(cssWith(required, 7), dir, theme);
    assert.deepStrictEqual(missing(some.errors), []);
    assert.ok(some.warnings.includes('palette slots missing: 8, 9'), some.warnings.join('; '));
  });
});
