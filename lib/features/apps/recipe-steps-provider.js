// ---------------------------------------------------------------------------
// Recipe steps provider — apply a template recipe's steps to the generated
// app: create, create-if, json-merge, patch, append, prepend, delete, call.
//
// Steps may be gated with `if: "<feature>"` / `unless: "<feature>"`. Page
// steps carry _pageLabel / _pageEntity / _pageModule, exposed to their
// templates as __PAGE_LABEL__ / __PAGE_ENTITY__ / __PAGE_MODULE__.
// ---------------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { dim, green, yellow } = require('../../shared/helpers/formatting-helpers');
const { deepMerge } = require('../../shared/helpers/object-helpers');
const { mkdir, writeFile, removeFile, removeDir, readJsonFile } = require('../../shared/providers/files-provider');

// steps: recipe steps (+ generated page steps)
// featureFlags: { [featureId]: boolean } for if / unless / create-if
// placeholders: ctx.placeholders — the PAGE_* entries are set per page step
// substitute(text): placeholder + icon substitution
// getTemplateFile(name): { content, source } | null
// templateOperations: template.helper.js operations for "call" steps
async function runRecipeSteps({ steps, appDir, featureFlags, placeholders, substitute, getTemplateFile, templateOperations, reporter }) {
  reporter.line(`  Applying ${steps.length} template steps...`);
  for (const step of steps) {
    // Substitute placeholders in step.path (e.g. lib/__APP_ID___web/router.ex).
    // Some actions (e.g. "call") have no path — in that case destPath is unused.
    const resolvedStepPath = substitute(step.path);
    const destPath = resolvedStepPath ? path.join(appDir, resolvedStepPath) : null;
    const action = step.action || 'create';

    // Skip step entirely when `unless: "feature-id"` matches an enabled feature.
    // Universal — applies to delete, patch, append, prepend, create, json-merge, call.
    // (create-if has its own positive `feature` field; don't combine the two.)
    if (step.unless && featureFlags[step.unless]) {
      reporter.detail(`    ${dim('-')} ${resolvedStepPath || step.action || step.op || '?'} ${dim(`[skipped: ${step.unless} enabled]`)}`);
      continue;
    }

    // Symmetric positive condition — skip when `if: "feature-id"` is disabled.
    // Lets opt-in features add their own patches/deletes without abusing
    // create-if (which is restricted to file creation).
    if (step.if && !featureFlags[step.if]) {
      reporter.detail(`    ${dim('-')} ${resolvedStepPath || step.action || step.op || '?'} ${dim(`[skipped: ${step.if} disabled]`)}`);
      continue;
    }

    // --- delete action ---
    // Handles both files and directories (recursive when dir).
    if (action === 'delete') {
      if (fs.existsSync(destPath)) {
        if (fs.statSync(destPath).isDirectory()) {
          removeDir(destPath);
        } else {
          removeFile(destPath);
        }
        reporter.line(`    ${green('-')} ${resolvedStepPath || step.path} ${reporter.isVerbose ? dim('[deleted]') : ''}`);
      } else if (reporter.isVerbose) {
        reporter.line(`    ${dim('-')} ${resolvedStepPath || step.path} ${dim('[already absent]')}`);
      }
      continue;
    }

    // --- json-merge action ---
    if (action === 'json-merge') {
      let mergeData;
      if (step.template) {
        const templateFile = await getTemplateFile(step.template);
        if (templateFile) mergeData = JSON.parse(substitute(templateFile.content));
      } else if (step.data) {
        mergeData = JSON.parse(substitute(JSON.stringify(step.data)));
      }
      if (mergeData && fs.existsSync(destPath)) {
        const existing = readJsonFile(destPath);
        const merged = deepMerge(existing, mergeData);
        writeFile(destPath, JSON.stringify(merged, null, 2) + '\n');
        reporter.line(`    ${green('~')} ${resolvedStepPath || step.path} ${reporter.isVerbose ? dim(`[json-merge, ${Object.keys(mergeData).length} keys]`) : ''}`);
      } else if (mergeData) {
        mkdir(path.dirname(destPath));
        writeFile(destPath, JSON.stringify(mergeData, null, 2) + '\n');
        reporter.line(`    ${green('+')} ${resolvedStepPath || step.path} ${reporter.isVerbose ? dim('[json-merge, new file]') : ''}`);
      }
      continue;
    }

    // --- patch action (find/replace in existing file) ---
    if (action === 'patch') {
      if (fs.existsSync(destPath) && step.find && step.replace != null) {
        let fileContent = fs.readFileSync(destPath, 'utf-8');
        const find = substitute(step.find);
        const replace = substitute(step.replace);
        if (fileContent.includes(find)) {
          fileContent = fileContent.replace(find, replace);
          writeFile(destPath, fileContent);
          reporter.line(`    ${green('~')} ${resolvedStepPath || step.path} ${reporter.isVerbose ? dim('[patch]') : ''}`);
        } else if (reporter.isVerbose) {
          reporter.line(`    ${yellow('!')} ${resolvedStepPath || step.path} ${dim('[patch target not found]')}`);
        }
      }
      continue;
    }

    // --- call action (invoke template.helper.js operation) ---
    // Use the already-loaded helper (from effectiveTemplatePath / bundled
    // fallback) — re-requiring from appDir fails when the app's package.json
    // has "type": "module" (Node treats the .js file as ESM and rejects the
    // helper's top-level require() calls).
    if (action === 'call') {
      if (step.op) {
        const op = templateOperations?.[step.op];
        if (op) {
          // Recursively substitute placeholders in args (strings, including nested objects/arrays)
          function substDeep(v) {
            if (typeof v === 'string') return substitute(v);
            if (Array.isArray(v)) return v.map(substDeep);
            if (v && typeof v === 'object') {
              const out = {};
              for (const [k, val] of Object.entries(v)) out[k] = substDeep(val);
              return out;
            }
            return v;
          }
          const args = (step.args || []).map(substDeep);
          const result = op(appDir, ...args);
          reporter.line(`    ${green('*')} ${step.op}(${args.map(a => typeof a === 'string' ? `"${a}"` : a).join(', ')}) ${reporter.isVerbose ? dim(`[call${result === false ? ', no match' : ''}]`) : ''}`);
        } else {
          reporter.line(`    ${yellow('!')} ${step.op} ${dim('[operation not found in template.helper.js]')}`);
        }
      }
      continue;
    }

    // --- create-if action (create file only if feature is enabled) ---
    if (action === 'create-if') {
      if (!featureFlags[step.feature]) {
        reporter.detail(`    ${dim('-')} ${resolvedStepPath || step.path} ${dim(`[create-if: ${step.feature} disabled]`)}`);
        continue;
      }
      // Enabled — create the file (same as create action)
      mkdir(path.dirname(destPath));
      const templateFile = step.template ? await getTemplateFile(step.template) : null;
      if (templateFile) {
        // Per-page placeholders (null/undefined clears so they don't leak
        // into later steps that aren't page steps)
        placeholders.PAGE_LABEL = step._pageLabel || '';
        placeholders.PAGE_ENTITY = step._pageEntity || '';
        placeholders.PAGE_MODULE = step._pageModule || '';
        writeFile(destPath, substitute(templateFile.content));
        reporter.line(`    ${green('+')} ${resolvedStepPath || step.path} ${reporter.isVerbose ? dim(`[create-if: ${step.feature}]`) : ''}`);
      }
      continue;
    }

    // --- append / prepend actions ---
    if (action === 'append' || action === 'prepend') {
      const templateFile = step.template ? await getTemplateFile(step.template) : null;
      const text = templateFile ? substitute(templateFile.content) : (step.text ? substitute(step.text) : null);
      if (text && fs.existsSync(destPath)) {
        let fileContent = fs.readFileSync(destPath, 'utf-8');
        fileContent = action === 'append' ? fileContent + text : text + fileContent;
        writeFile(destPath, fileContent);
        reporter.line(`    ${green('~')} ${resolvedStepPath || step.path} ${reporter.isVerbose ? dim(`[${action}]`) : ''}`);
      }
      continue;
    }

    // --- create action (default) ---
    mkdir(path.dirname(destPath));

    const templateFile = step.template ? await getTemplateFile(step.template) : null;
    if (!templateFile) {
      reporter.line(`    ${yellow('!')} ${resolvedStepPath || step.path} ${dim('(template not available)')}`);
      continue;
    }

    // Set per-page placeholders (cleared for non-page steps so they don't
    // leak PAGE_LABEL/PAGE_ENTITY/PAGE_MODULE from a prior page step)
    placeholders.PAGE_LABEL = step._pageLabel || '';
    placeholders.PAGE_ENTITY = step._pageEntity || '';
    placeholders.PAGE_MODULE = step._pageModule || '';

    let content = substitute(templateFile.content);
    writeFile(destPath, content);

    if (reporter.isVerbose) {
      const sizeKB = (content.length / 1024).toFixed(1);
      const vars = (content.match(/\{\{[A-Z_]+\}\}/g) || []);
      const unreplaced = vars.length > 0 ? yellow(` ${vars.length} unreplaced var(s): ${vars.join(', ')}`) : '';
      reporter.line(`    ${green('+')} ${resolvedStepPath || step.path} ${dim(`[${templateFile.source}, ${step.template}, ${sizeKB}KB]`)}${unreplaced}`);
    } else {
      reporter.line(`    ${green('+')} ${resolvedStepPath || step.path}`);
    }
  }
}

module.exports = { runRecipeSteps };
