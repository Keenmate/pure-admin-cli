// ---------------------------------------------------------------------------
// lint — quality/accessibility recommendations for theme CSS
//
// Soft checks: WCAG contrast ratios, hardcoded border-radius, etc. These are
// recommendations, not pass/fail gates. For "the package is broken" checks,
// see theme-validate.js.
// ---------------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { bold, dim, green, yellow, red } = require('../../shared/helpers/formatting-helpers');
const { getWorkspace, getWorkspaceTargets } = require('../../shared/providers/workspaces-provider');
const { contrastRatio } = require('../../shared/helpers/color-helpers');
const { extractCssVars, extractCssVarFromBlock, splitCssModes } = require('../../shared/helpers/css-helpers');

function pushContrastResult(results, warnings, label, ratio, detail) {
  if (ratio < 3) {
    results.readability.push({ name: label, status: 'warn', detail: `${ratio.toFixed(1)}:1  ${detail}  (min 3:1)` });
    warnings.push(`${label} ${ratio.toFixed(1)}:1`);
  } else if (ratio < 4.5) {
    results.readability.push({ name: label, status: 'warn', detail: `${ratio.toFixed(1)}:1  ${detail}  (recommended 4.5:1)` });
    warnings.push(`${label} ${ratio.toFixed(1)}:1`);
  } else {
    results.readability.push({ name: label, status: 'pass', detail: `${ratio.toFixed(1)}:1` });
  }
}

// ---------------------------------------------------------------------------
// Main lint logic
// ---------------------------------------------------------------------------
function lintThemeCss(css) {
  const warnings = [];
  const results = { readability: [], consistency: [] };

  const modes = splitCssModes(css);

  const outlineVariants = [
    { name: 'primary',   varName: '--pa-btn-primary-bg' },
    { name: 'secondary', varName: '--pa-btn-secondary-outline-color' },
    { name: 'success',   varName: '--pa-btn-success-bg' },
    { name: 'danger',    varName: '--pa-btn-danger-bg' },
    { name: 'warning',   varName: '--pa-btn-warning-bg' },
    { name: 'info',      varName: '--pa-btn-info-bg' },
  ];

  const filledVariants = [
    { name: 'primary',   bgVar: '--pc-primary-color',          textVar: '--pa-btn-primary-text' },
    { name: 'secondary', bgVar: '--pa-btn-secondary-bg', textVar: '--pa-btn-secondary-text' },
    { name: 'success',   bgVar: '--pa-btn-success-bg',   textVar: '--pa-btn-success-text' },
    { name: 'danger',    bgVar: '--pa-btn-danger-bg',    textVar: '--pa-btn-danger-text' },
    { name: 'warning',   bgVar: '--pa-btn-warning-bg',   textVar: '--pa-btn-warning-text' },
    { name: 'info',      bgVar: '--pa-btn-info-bg',      textVar: '--pa-btn-info-text' },
  ];

  for (const mode of modes) {
    const pageBg = extractCssVarFromBlock(mode.css, '--pc-page-bg');
    if (!pageBg || !pageBg.startsWith('#')) continue;

    for (const v of outlineVariants) {
      const color = extractCssVarFromBlock(mode.css, v.varName);
      if (!color || !color.startsWith('#')) continue;
      pushContrastResult(results, warnings, `${mode.name} → outline-${v.name}`, contrastRatio(color, pageBg),
        `${v.varName}: ${color} on --pc-page-bg: ${pageBg}`);
    }

    for (const v of filledVariants) {
      const bg = extractCssVarFromBlock(mode.css, v.bgVar);
      const text = extractCssVarFromBlock(mode.css, v.textVar);
      if (!bg || !text || !bg.startsWith('#') || !text.startsWith('#')) continue;
      pushContrastResult(results, warnings, `${mode.name} → filled-${v.name} text`, contrastRatio(text, bg),
        `${v.textVar}: ${text} on ${v.bgVar}: ${bg}`);
    }

    for (let i = 1; i <= 9; i++) {
      const slotColor = extractCssVarFromBlock(mode.css, `--pc-palette-${i}`);
      const slotText = extractCssVarFromBlock(mode.css, `--pc-on-palette-${i}-text-color`);
      if (!slotColor || !slotColor.startsWith('#')) continue;
      pushContrastResult(results, warnings, `${mode.name} → outline-palette-${i}`, contrastRatio(slotColor, pageBg),
        `--pc-palette-${i}: ${slotColor} on --pc-page-bg: ${pageBg}`);
      if (slotText && slotText.startsWith('#')) {
        pushContrastResult(results, warnings, `${mode.name} → filled-palette-${i} text`, contrastRatio(slotText, slotColor),
          `--pc-on-palette-${i}-text-color: ${slotText} on --pc-palette-${i}: ${slotColor}`);
      }
    }
  }

  // Command palette
  for (const mode of modes) {
    const modalBg = extractCssVarFromBlock(mode.css, '--pa-modal-content-bg');
    const textColor = extractCssVarFromBlock(mode.css, '--pc-text-color-1');
    const highlightBg = extractCssVarFromBlock(mode.css, '--pa-command-palette-highlight-bg');
    const highlightText = extractCssVarFromBlock(mode.css, '--pa-command-palette-highlight-text');
    const keyBg = extractCssVarFromBlock(mode.css, '--pa-command-palette-key-bg');
    const keyText = extractCssVarFromBlock(mode.css, '--pa-command-palette-key-text');

    if (modalBg && textColor && modalBg.startsWith('#') && textColor.startsWith('#')) {
      pushContrastResult(results, warnings, `${mode.name} → command palette text`, contrastRatio(textColor, modalBg),
        `--pc-text-color-1: ${textColor} on --pa-modal-content-bg: ${modalBg}`);
    }
    if (keyBg && keyText && keyBg.startsWith('#') && keyText.startsWith('#')) {
      pushContrastResult(results, warnings, `${mode.name} → command palette key badge`, contrastRatio(keyText, keyBg),
        `--pa-command-palette-key-text: ${keyText} on --pa-command-palette-key-bg: ${keyBg}`);
    }
    if (highlightBg && highlightText && highlightBg.startsWith('#') && highlightText.startsWith('#')) {
      pushContrastResult(results, warnings, `${mode.name} → command palette highlight`, contrastRatio(highlightText, highlightBg),
        `--pa-command-palette-highlight-text: ${highlightText} on --pa-command-palette-highlight-bg: ${highlightBg}`);
    }
  }

  // Hardcoded border-radius
  const brRegex = /(?<![-\w])border-radius:\s*([^;]+);/g;
  const hardcoded = new Set();
  let brMatch;
  while ((brMatch = brRegex.exec(css))) {
    const val = brMatch[1].trim();
    if (val.includes('var(') || val === '0' || val === '0px' || val === '0rem'
        || val === 'inherit' || val === '50%' || val.includes('50rem')
        || val.includes('500px') || val.includes('50%')
        || val.includes('12rem') || val === '0 !important'
        || val === '0.8rem') continue;
    hardcoded.add(val);
  }
  if (hardcoded.size === 0) {
    results.consistency.push({ name: 'No hardcoded border-radius values', status: 'pass', detail: '' });
  } else {
    const vals = [...hardcoded].join(', ');
    results.consistency.push({ name: `${hardcoded.size} hardcoded border-radius value(s)`, status: 'warn', detail: vals });
    warnings.push(`${hardcoded.size} hardcoded border-radius: ${vals}`);
  }

  return { results, warnings };
}

// ---------------------------------------------------------------------------
// Command
// ---------------------------------------------------------------------------
async function cmdLint(themeNames) {
  const root = process.cwd();
  const PASS = green('\u2713');
  const WARN = yellow('\u26A0');
  const FAIL = red('\u2717');

  const workspace = getWorkspace(root, 'theme.json');
  const singleMode = workspace.isSinglePackage;
  const targets = getWorkspaceTargets(workspace, themeNames, 'Theme');

  if (targets.length === 0) {
    console.log(`\n  No themes found. Run from a theme directory or a multi-theme workspace.\n`);
    return;
  }

  let totalWarnings = 0;
  let cleanThemes = 0;

  console.log();
  for (const t of targets) {
    const themeDir = singleMode ? root : path.join(root, t);
    const theme = JSON.parse(fs.readFileSync(path.join(themeDir, 'theme.json'), 'utf-8'));
    const id = theme.id || (singleMode ? path.basename(root) : t);
    const cssPath = path.join(themeDir, 'dist', `${id}.css`);

    if (!fs.existsSync(cssPath)) {
      console.log(`  ${bold(id)}: ${yellow(`CSS not found: dist/${id}.css — run build first`)}\n`);
      continue;
    }

    const css = fs.readFileSync(cssPath, 'utf-8');
    console.log(`  ${bold(`Linting ${theme.name || id}...`)}`);

    const { results, warnings } = lintThemeCss(css);

    if (results.readability.length > 0) {
      console.log(`\n  ${bold('Readability')}`);
      for (const r of results.readability) {
        const icon = r.status === 'pass' ? PASS : WARN;
        const detail = r.detail ? dim(`  ${r.detail}`) : '';
        console.log(`    ${icon} ${r.name}${detail}`);
      }
    }

    if (results.consistency.length > 0) {
      console.log(`\n  ${bold('Consistency')}`);
      for (const r of results.consistency) {
        const icon = r.status === 'pass' ? PASS : WARN;
        const detail = r.detail ? dim(`  (${r.detail})`) : '';
        console.log(`    ${icon} ${r.name}${detail}`);
      }
    }

    const summary = warnings.length > 0 ? yellow(`${warnings.length} suggestion(s)`) : green('clean');
    console.log(`\n  ${dim(id + ':')} ${summary}\n`);

    totalWarnings += warnings.length;
    if (warnings.length === 0) cleanThemes++;
  }

  if (targets.length > 1) {
    console.log(`  ${bold('Summary:')} Linted ${targets.length} theme(s): ${green(`${cleanThemes} clean`)}, ${yellow(`${totalWarnings} suggestion(s) total`)}\n`);
  }
}

module.exports = {
  cmdLint,
  lintThemeCss,
};
