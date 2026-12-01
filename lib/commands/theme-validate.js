// ---------------------------------------------------------------------------
// validate — hard correctness checks for a theme package
//
// Anything failing here means the package is broken and should not ship:
//   - Asset manifest mismatches (would 404 after publish, or silently drop files)
//   - Required CSS variables missing (framework features won't work)
//   - Color slots all missing (theme color buttons invisible)
//   - dist/<id>.css missing (nothing to publish)
//   - theme.json not matching its $schema
//   - Sass syntax left in custom-property values, declared mode / variant
//     classes absent from the CSS
//
// Warnings (see theme-css-audit.js): tokens read with no fallback that nothing
// defines, theme overrides nothing reads, declared fonts without @font-face.
//
// For quality/accessibility recommendations (WCAG contrast, hardcoded
// border-radius), see theme-lint.js.
// ---------------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { bold, dim, green, yellow, red } = require('../helpers/formatting');
const { auditAssetManifest } = require('../asset-manifest');
const { auditThemeCss } = require('../theme-css-audit');

// Fields `themes pack` adds to the published manifest — not expected in source.
const PACK_ADDED_FIELDS = new Set(['manifestVersion', 'checksums']);

function validateManifestSchema(theme, themeDir) {
  if (!theme.$schema || /^https?:/.test(theme.$schema)) return null;
  const schemaPath = path.resolve(themeDir, theme.$schema);
  if (!fs.existsSync(schemaPath)) return { missing: schemaPath };
  const Ajv = require('ajv');
  const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf-8'));
  delete schema.$schema;
  const validate = new Ajv({ allErrors: true, strict: false, validateFormats: false }).compile(schema);
  if (validate(theme)) return { errors: [] };
  const errors = validate.errors
    .filter(e => !(e.keyword === 'required' && PACK_ADDED_FIELDS.has(e.params.missingProperty)))
    .map(e => `${e.instancePath || '(root)'} ${e.message}`);
  return { errors: [...new Set(errors)] };
}

function validateThemeCss(css, themeDir, theme) {
  const errors = [];
  const warnings = [];
  const results = { manifest: [], assets: [], variables: [], contract: [] };

  // --- theme.json against its $schema ---
  const schema = validateManifestSchema(theme, themeDir);
  if (schema && schema.missing) {
    results.manifest.push({ name: 'theme.json $schema', status: 'warn', detail: `not found: ${schema.missing}` });
    warnings.push('theme.json $schema not found');
  } else if (schema && schema.errors.length > 0) {
    results.manifest.push({ name: 'theme.json does not match its schema', status: 'fail', detail: schema.errors.join('; ') });
    errors.push(`theme.json: ${schema.errors.length} schema error(s)`);
  } else if (schema) {
    results.manifest.push({ name: 'theme.json matches its schema', status: 'pass', detail: '' });
  }

  // --- Asset manifest audit ---
  const audit = auditAssetManifest({ themeDir, theme, cssContent: css });
  if (audit.undeclaredRefs.length === 0) {
    results.assets.push({ name: 'CSS references all declared in theme.json', status: 'pass', detail: '' });
  } else {
    results.assets.push({ name: 'CSS references missing from theme.json', status: 'fail', detail: audit.undeclaredRefs.join(', ') });
    errors.push(`${audit.undeclaredRefs.length} undeclared asset ref(s) — will 404 after publish`);
  }
  if (audit.missingDeclared.length > 0) {
    results.assets.push({ name: 'Manifest declares files missing on disk', status: 'fail', detail: audit.missingDeclared.join(', ') });
    errors.push(`${audit.missingDeclared.length} declared file(s) missing on disk`);
  }
  if (audit.orphans.length > 0) {
    results.assets.push({ name: 'Files in assets/ not in manifest', status: 'warn', detail: audit.orphans.join(', ') });
    warnings.push(`${audit.orphans.length} orphaned asset file(s)`);
  } else if (audit.undeclaredRefs.length === 0 && audit.missingDeclared.length === 0) {
    results.assets.push({ name: 'No orphaned asset files', status: 'pass', detail: '' });
  }

  // --- Required CSS variables ---
  // Foundation tokens carry the --pc-* prefix (pure-css owns accent/text/bg/
  // border/radius/palette); only genuine component tokens stay --pa-*. The
  // foundation names were renamed --pa-* → --pc-* in the rc18 migration, and
  // pure-css 2.0 renamed accent → primary and the colour slots → palette.
  const required = [
    '--pc-border-radius', '--pc-border-radius-sm', '--pc-border-radius-lg',
    '--pc-primary-color', '--pc-primary-color-hover',
    '--pc-text-color-1', '--pc-text-color-2',
    '--pc-main-bg', '--pc-page-bg',
    '--pa-btn-secondary-outline-color',
    '--pc-border-color',
  ];
  for (const varName of required) {
    if (css.includes(varName + ':')) {
      results.variables.push({ name: `${varName} defined`, status: 'pass', detail: '' });
    } else {
      results.variables.push({ name: `${varName}`, status: 'fail', detail: 'missing' });
      errors.push(`${varName} missing`);
    }
  }

  // --- Color slots: error if all missing, warning if some missing ---
  const missingSlots = [];
  for (let i = 1; i <= 9; i++) {
    if (!css.includes(`--pc-palette-${i}:`)) missingSlots.push(i);
  }
  if (missingSlots.length === 0) {
    results.variables.push({ name: '--pc-palette-{1-9} defined', status: 'pass', detail: '' });
  } else if (missingSlots.length === 9) {
    results.variables.push({ name: '--pc-palette-{1-9}', status: 'fail', detail: 'none defined — theme color buttons will be invisible' });
    errors.push('--pc-palette-{1-9} none defined');
  } else {
    results.variables.push({ name: '--pc-palette-{1-9}', status: 'warn', detail: `missing slots: ${missingSlots.join(', ')}` });
    warnings.push(`palette slots missing: ${missingSlots.join(', ')}`);
  }

  // --- Contract checks derived from the compiled CSS ---
  const contract = auditThemeCss({ css, themeDir, theme });
  const check = (list, passName, failName, status, message) => {
    if (list === null) return;
    if (list.length === 0) {
      results.contract.push({ name: passName, status: 'pass', detail: '' });
      return;
    }
    results.contract.push({ name: failName, status, detail: list.join(', ') });
    (status === 'fail' ? errors : warnings).push(`${list.length} ${message}`);
  };
  check(contract.sassLeftovers, 'No Sass syntax in custom properties',
    'Sass syntax left in custom properties (missing #{} interpolation?)', 'fail', 'custom property value(s) with raw Sass');
  check(contract.missingClasses, 'Declared modes / variants present in CSS',
    'Declared in theme.json but no matching class in CSS', 'fail', 'mode/variant class(es) missing');
  check(contract.unresolvedTokens, 'Every token read without a fallback is defined',
    'Read with no fallback, never defined (declaration dropped)', 'warn', 'unresolved token(s)');
  check(contract.deadOverrides, 'Every --pc-*/--pa-* the theme sets is read',
    'Set by the theme, read by nothing (renamed or removed token?)', 'warn', 'dead override(s)');
  check(contract.fontFamiliesWithoutFace, 'Declared font families have @font-face',
    'fonts.files family with no @font-face in CSS', 'warn', 'font family(ies) without @font-face');

  return { results, errors, warnings };
}

async function cmdValidate(themeNames) {
  const root = process.cwd();
  const PASS = green('\u2713');
  const FAIL = red('\u2717');
  const WARN = yellow('\u26A0');

  let allThemes = fs.readdirSync(root).filter(dir =>
    fs.existsSync(path.join(root, dir, 'theme.json'))
    && fs.statSync(path.join(root, dir)).isDirectory()
  );

  let singleMode = false;
  if (allThemes.length === 0 && fs.existsSync(path.join(root, 'theme.json'))) {
    singleMode = true;
  }

  const targets = themeNames.length > 0 ? themeNames : (singleMode ? ['.'] : allThemes);

  if (targets.length === 0) {
    console.log(`\n  No themes found. Run from a theme directory or a multi-theme workspace.\n`);
    return;
  }

  if (!singleMode) {
    for (const t of themeNames) {
      if (!allThemes.includes(t)) {
        throw new Error(`Theme "${t}" not found. Available: ${allThemes.join(', ')}`);
      }
    }
  }

  let totalErrors = 0;
  let totalWarnings = 0;
  let passedThemes = 0;

  console.log();
  for (const t of targets) {
    const themeDir = singleMode ? root : path.join(root, t);
    const themeJsonPath = path.join(themeDir, 'theme.json');
    if (!fs.existsSync(themeJsonPath)) {
      console.log(`  ${bold(t)}: ${red('theme.json not found')}\n`);
      totalErrors++;
      continue;
    }
    const theme = JSON.parse(fs.readFileSync(themeJsonPath, 'utf-8'));
    const id = theme.id || (singleMode ? path.basename(root) : t);
    const cssPath = path.join(themeDir, 'dist', `${id}.css`);

    if (!fs.existsSync(cssPath)) {
      console.log(`  ${bold(id)}: ${red(`CSS not found: dist/${id}.css — run build first`)}\n`);
      totalErrors++;
      continue;
    }

    const css = fs.readFileSync(cssPath, 'utf-8');
    console.log(`  ${bold(`Validating ${theme.name || id}...`)}`);

    const { results, errors, warnings } = validateThemeCss(css, themeDir, theme);

    const sections = [
      ['Manifest', results.manifest],
      ['Assets', results.assets],
      ['CSS Variables', results.variables],
      ['Token Contract', results.contract],
    ];
    for (const [title, rows] of sections) {
      if (rows.length === 0) continue;
      console.log(`\n  ${bold(title)}`);
      for (const r of rows) {
        const icon = r.status === 'pass' ? PASS : r.status === 'warn' ? WARN : FAIL;
        const detail = r.detail ? (r.status === 'fail' ? red(r.detail) : dim(r.detail)) : '';
        const sep = r.detail ? '  ' : '';
        console.log(`    ${icon} ${r.name}${sep}${detail}`);
      }
    }

    const parts = [];
    if (errors.length > 0) parts.push(red(`${errors.length} error(s)`));
    if (warnings.length > 0) parts.push(yellow(`${warnings.length} warning(s)`));
    if (parts.length === 0) parts.push(green('all passed'));
    console.log(`\n  ${dim(id + ':')} ${parts.join(', ')}\n`);

    totalErrors += errors.length;
    totalWarnings += warnings.length;
    if (errors.length === 0) passedThemes++;
  }

  if (targets.length > 1) {
    const failedThemes = targets.length - passedThemes;
    console.log(`  ${bold('Summary:')} Validated ${targets.length} theme(s): ${green(`${passedThemes} passed`)}${failedThemes > 0 ? `, ${red(`${failedThemes} with errors`)}` : ''}\n`);
  }

  if (totalErrors > 0) throw new Error(`Validation failed: ${totalErrors} error(s)`);
}

module.exports = {
  cmdValidate,
  validateThemeCss,
};
