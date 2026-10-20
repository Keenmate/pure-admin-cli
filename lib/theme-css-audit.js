// ---------------------------------------------------------------------------
// Theme CSS auditor — contract checks derived from the compiled theme CSS
//
// The required-variable list in theme-validate.js covers ~20 of the ~300
// tokens the framework reads. These checks derive the rest from the built CSS
// itself, so they keep up as components are added (no list to maintain):
//
//   - unresolvedTokens  a token read with a bare var(--x) (no fallback) that
//                       nothing defines → the declaration is dropped at
//                       runtime (the 2.8.0 FOUC class of bug). Definitions
//                       inside `@media print` don't count — a token defined
//                       only for print is undefined on screen.
//   - deadOverrides     a --pc-*/--pa-* token the theme's own SCSS sets that
//                       nothing reads → usually a renamed/removed token, the
//                       override is silently lost
//   - sassLeftovers     a custom property whose value still holds Sass syntax
//                       ($var / #{…}) → Sass emits custom-property values
//                       verbatim, so a missing #{} interpolation ships as text
//   - missingClasses    a mode / colour variant declared in theme.json whose
//                       class never appears in the CSS → the switcher no-ops
//   - fontFamilies      a fonts.files family with no @font-face in the CSS
// ---------------------------------------------------------------------------
const fs = require('fs');
const path = require('path');

const FRAMEWORK_TOKEN = /^--(pc|pa|base)-/;
// --base-* is also read by web components outside this CSS, so a theme
// setting one is never "dead"; only the framework-internal prefixes are.
const OVERRIDE_TOKEN = /^--(pc|pa)-/;

function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function stripScssComments(scss) {
  // `(^|\s)//` keeps `url(http://…)` intact.
  return stripCssComments(scss).replace(/(^|\s)\/\/.*$/gm, '$1');
}

// Drops every `@media print …{…}` block (brace-balanced), leaving the CSS
// that applies on screen.
function stripPrintMedia(css) {
  let out = '';
  let i = 0;
  const re = /@media\s+print\b[^{]*\{/g;
  let m;
  while ((m = re.exec(css))) {
    out += css.slice(i, m.index);
    let depth = 1;
    let j = re.lastIndex;
    while (j < css.length && depth > 0) {
      if (css[j] === '{') depth++;
      else if (css[j] === '}') depth--;
      j++;
    }
    i = j;
    re.lastIndex = j;
  }
  return out + css.slice(i);
}

function definedTokens(css) {
  return new Set([...css.matchAll(/(?<![\w-])(--[a-zA-Z][\w-]*)\s*:/g)].map(m => m[1]));
}

// name → { bare, withFallback } reference counts
function referencedTokens(css) {
  const refs = new Map();
  for (const m of css.matchAll(/var\(\s*(--[\w-]+)\s*(,)?/g)) {
    const r = refs.get(m[1]) || { bare: 0, withFallback: 0 };
    if (m[2]) r.withFallback++; else r.bare++;
    refs.set(m[1], r);
  }
  return refs;
}

function walkScss(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkScss(full, out);
    else if (entry.name.endsWith('.scss')) out.push(full);
  }
  return out;
}

// The theme's SCSS sources: the directory of exports.scss (all partials in
// it), falling back to src/.
function themeScssSources(themeDir, theme) {
  const entry = theme.exports && theme.exports.scss;
  const dir = entry ? path.dirname(path.resolve(themeDir, entry)) : path.join(themeDir, 'src');
  return walkScss(dir);
}

function auditThemeCss({ css, themeDir, theme }) {
  const clean = stripCssComments(css);
  const screen = stripPrintMedia(clean);
  const defined = definedTokens(screen);
  const refs = referencedTokens(clean);
  const screenRefs = referencedTokens(screen);

  const unresolvedTokens = [...screenRefs.entries()]
    .filter(([name, r]) => FRAMEWORK_TOKEN.test(name) && r.bare > 0 && !defined.has(name))
    .map(([name]) => name)
    .sort();

  let deadOverrides = null; // null = no SCSS sources to check
  const sources = themeScssSources(themeDir, theme);
  if (sources.length > 0) {
    const scss = sources.map(f => stripScssComments(fs.readFileSync(f, 'utf-8'))).join('\n');
    deadOverrides = [...definedTokens(scss)]
      .filter(name => OVERRIDE_TOKEN.test(name) && !refs.has(name))
      .sort();
  }

  const sassLeftovers = [];
  for (const m of clean.matchAll(/(--[\w-]+)\s*:\s*([^;}]*)/g)) {
    if (/#\{|\$[a-zA-Z_]/.test(m[2])) sassLeftovers.push(`${m[1]}: ${m[2].trim().slice(0, 60)}`);
  }

  const missingClasses = [];
  const hasClass = cls => new RegExp(`\\.${cls.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`).test(clean);
  for (const variant of theme.colorVariants || []) {
    if (variant.id && theme.variantCssClass) {
      const cls = theme.variantCssClass.replace('{variant}', variant.id);
      if (!hasClass(cls)) missingClasses.push(`.${cls} (variant "${variant.id}")`);
    }
    for (const mode of variant.modes || []) {
      if (!theme.modeCssClass) continue;
      const cls = theme.modeCssClass.replace('{mode}', mode.id);
      if (!hasClass(cls)) missingClasses.push(`.${cls} (mode "${mode.id}")`);
    }
  }

  const faceFamilies = new Set(
    [...clean.matchAll(/@font-face\s*\{[^}]*?font-family:\s*['"]?([^;'"]+)/g)].map(m => m[1].trim())
  );
  const declaredFamilies = new Set(((theme.fonts && theme.fonts.files) || []).map(f => f.family).filter(Boolean));
  const fontFamiliesWithoutFace = [...declaredFamilies].filter(f => !faceFamilies.has(f));

  return {
    unresolvedTokens,
    deadOverrides,
    sassLeftovers: [...new Set(sassLeftovers)],
    missingClasses: [...new Set(missingClasses)],
    fontFamiliesWithoutFace,
  };
}

module.exports = { auditThemeCss };
