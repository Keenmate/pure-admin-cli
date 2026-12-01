// ---------------------------------------------------------------------------
// features — resolve feature state, build scaffold flags, strip data-pa blocks
// ---------------------------------------------------------------------------
'use strict';

const fs = require('fs');
const { writeFile } = require('../../shared/providers/files-provider');
const path = require('path');
const { dim, green } = require('../../shared/helpers/formatting-helpers');
const { flagToOpt } = require('./naming-helpers');

/**
 * Resolve which features are enabled based on recipe.features + CLI opts + preset.
 *
 * Resolution rules per feature:
 *   - isRequired: always true
 *   - cli is string "--flag":  enabled if opts[camelCase(flag)] is truthy.
 *                              Negative form "--no-X" enables when opts.noX is set.
 *                              Falls back to isDefault if opts is undefined.
 *   - cli is array (multi-option group, e.g. icons):
 *                              enabled if ANY option flag is set, OR if any option has isDefault: true
 *   - no cli, only isDefault:  enabled = isDefault
 *   - no cli, no defaults:     enabled = false
 *
 * Then preset overrides apply, then dependency chains are auto-enabled (transitive).
 *
 * Returns { [featureId]: boolean }.
 */
function resolveFeatures(features, opts, preset) {
  features = features || {};
  opts = opts || {};
  const enabled = {};

  for (const [id, feat] of Object.entries(features)) {
    if (feat.isRequired) {
      enabled[id] = true;
      continue;
    }

    if (Array.isArray(feat.cli)) {
      let isOn = false;
      let hasDefault = false;
      for (const entry of feat.cli) {
        const flag = typeof entry === 'string' ? entry : entry.flag;
        if (!flag) continue;
        const optKey = flagToOpt(flag);
        if (opts[optKey]) isOn = true;
        if (typeof entry === 'object' && entry.isDefault) hasDefault = true;
      }
      enabled[id] = isOn || hasDefault || feat.isDefault === true;
      continue;
    }

    // `cliDisable: "--bare"` — any flag can be a disable trigger, useful when
    // the natural CLI verb isn't `--no-feature`. When the named flag is set,
    // the feature is forced OFF (overriding isDefault and any preset/company).
    if (typeof feat.cliDisable === 'string') {
      const optKey = flagToOpt(feat.cliDisable);
      if (opts[optKey]) {
        enabled[id] = false;
        continue;
      }
      // Flag not set → fall through to normal resolution (isDefault wins).
    }

    if (typeof feat.cli === 'string') {
      const flag = feat.cli;
      const optKey = flagToOpt(flag);
      if (flag.startsWith('--no-')) {
        const baseKey = flagToOpt(flag.slice(5));
        if (opts[baseKey] !== undefined) {
          enabled[id] = !!opts[baseKey];
        } else if (opts[optKey] !== undefined) {
          enabled[id] = !opts[optKey];
        } else {
          enabled[id] = feat.isDefault !== false;
        }
      } else {
        if (opts[optKey] !== undefined) {
          enabled[id] = !!opts[optKey];
        } else {
          enabled[id] = feat.isDefault === true;
        }
      }
      continue;
    }

    enabled[id] = feat.isDefault === true;
  }

  if (preset && preset.features) {
    for (const [id, val] of Object.entries(preset.features)) {
      if (id in enabled) enabled[id] = !!val;
    }
  }

  let changed = true;
  while (changed) {
    changed = false;
    for (const [id, feat] of Object.entries(features)) {
      if (enabled[id] && Array.isArray(feat.requires)) {
        for (const dep of feat.requires) {
          if (!enabled[dep]) {
            enabled[dep] = true;
            changed = true;
          }
        }
      }
    }
  }

  return enabled;
}

/**
 * Build the __SCAFFOLD_FLAGS__ string from feature state.
 */
function buildScaffoldFlags(features, enabled) {
  features = features || {};
  const flags = [];
  for (const [id, feat] of Object.entries(features)) {
    const isOn = !!enabled[id];
    if (!isOn) {
      const f = feat.scaffoldFlag || feat.scaffoldFlagWhenDisabled;
      if (f) flags.push(f);
    } else {
      if (feat.scaffoldFlagWhenEnabled) flags.push(feat.scaffoldFlagWhenEnabled);
    }
  }
  return flags.join(' ');
}

/**
 * Remove the marked blocks (data-pa="<point>") of every disabled feature's
 * points from the app's source files.
 *   features        — recipe.features
 *   enabledFeatures — on/off per feature id from resolveFeatures (requires
 *                     chains already applied)
 */
function processTemplatePoints({ appDir, features, enabledFeatures, reporter }) {
  const pointsToRemove = new Set();
  for (const [id, feat] of Object.entries(features || {})) {
    if (!enabledFeatures[id] && feat.points) {
      for (const p of feat.points) pointsToRemove.add(p);
    }
  }

  if (pointsToRemove.size === 0) {
    reporter.detail(dim('    all features enabled, no points to remove'));
    return;
  }

  reporter.detail(dim(`    removing ${pointsToRemove.size} point(s) for disabled features`));

  const htmlStart = (id) => `<!-- data-pa="${id}" -->`;
  const htmlEnd = (id) => `<!-- /data-pa="${id}" -->`;
  const jsStart = (id) => `// data-pa="${id}"`;
  const jsEnd = (id) => `// /data-pa="${id}"`;
  // HEEx markers
  const heexStart = (id) => `<%!-- data-pa="${id}" --%>`;
  const heexEnd = (id) => `<%!-- /data-pa="${id}" --%>`;

  const filesToScan = new Set();
  const scanExts = ['.svelte', '.html', '.heex', '.css', '.ts', '.js', '.ex', '.exs'];
  function findFiles(dir) {
    for (const entry of fs.readdirSync(dir)) {
      if (['node_modules', '.svelte-kit', '.git', 'build', 'dist', '_build', 'deps'].includes(entry)) continue;
      const p = path.join(dir, entry);
      if (fs.statSync(p).isDirectory()) findFiles(p);
      else if (scanExts.some(e => entry.endsWith(e))) {
        const content = fs.readFileSync(p, 'utf-8');
        if (content.includes('data-pa=')) filesToScan.add(path.relative(appDir, p));
      }
    }
  }
  findFiles(appDir);

  for (const relPath of filesToScan) {
    const filePath = path.join(appDir, relPath);
    if (!fs.existsSync(filePath)) continue;

    let content = fs.readFileSync(filePath, 'utf-8');
    let modified = false;

    for (const pointId of pointsToRemove) {
      // Try each marker format: HTML, JS, HEEx
      for (const [startFn, endFn] of [[htmlStart, htmlEnd], [jsStart, jsEnd], [heexStart, heexEnd]]) {
        const hStart = startFn(pointId);
        const hEnd = endFn(pointId);
        // Every block of the point, not just the first.
        while (content.includes(hStart) && content.indexOf(hEnd, content.indexOf(hStart)) !== -1) {
          const startIdx = content.indexOf(hStart);
          const endIdx = content.indexOf(hEnd, startIdx) + hEnd.length;
          const before = content.lastIndexOf('\n', startIdx - 1);
          const after = content.indexOf('\n', endIdx);
          content = content.slice(0, before >= 0 ? before : startIdx) + content.slice(after >= 0 ? after : endIdx);
          modified = true;
        }
      }
    }

    if (modified) {
      content = content.replace(/\n{3,}/g, '\n\n');
      writeFile(filePath, content);
      reporter.detail(`    ${green('~')} ${relPath} ${dim('(points removed)')}`);
    }
  }

}

module.exports = {
  resolveFeatures,
  buildScaffoldFlags,
  processTemplatePoints,
};
