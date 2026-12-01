// ---------------------------------------------------------------------------
// CLI parsing and command routing
// ---------------------------------------------------------------------------
const { TOOL_VERSION, config, initConfig } = require('./shared/providers/config-provider');
const { bold, dim, cyan, yellow, red } = require('./shared/helpers/formatting-helpers');
const { getBaseUrl, setBaseUrl, setTimeouts, setResponseHeadersHandler: setHttpResponseHeadersHandler } = require('./shared/providers/http-provider');
const { setResponseHeadersHandler: setUploadResponseHeadersHandler } = require('./shared/providers/uploads-provider');
const versionCheck = require('./shared/providers/version-check-provider');
const { setVerbose: setFsVerbose } = require('./shared/providers/files-provider');
const { setExtractor } = require('./shared/providers/archives-provider');
const { cmdList, cmdInfo, cmdVersions, cmdSearch, cmdCompatible, cmdDownload } = require('./features/themes/browse-commands');
const { cmdInit } = require('./features/themes/init-commands');
const { cmdCreate } = require('./features/apps/apps-commands');
const { cmdThemesRouter, cmdUpdate } = require('./features/themes/themes-commands');
const { cmdBuild } = require('./features/themes/build-commands');
const { cmdPack } = require('./features/themes/pack-commands');
const { cmdPublish } = require('./features/themes/publish-commands');
const { cmdValidate } = require('./features/themes/validate-commands');
const { cmdTemplates } = require('./features/templates/templates-commands');
const { cmdProfiles, cmdPresets } = require('./features/profiles/profiles-commands');

const { formatGlobalHelp, formatCommandHelp, getFlagSpecs, commands: cmdDefs } = require('./command-definitions');

function usage(error) {
  if (error) console.error(`\n  ${red(`Error: ${error}`)}`);
  console.log(formatGlobalHelp());
  process.exit(error ? 1 : 0);
}

// Levenshtein edit distance (small inputs — command names).
function editDistance(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

// Suggest a top-level command for a typo. Singular/plural first (the most
// common case — `theme` vs `themes`), then edit distance ≤ 1. Returns null
// when no plausible match exists, so callers can fall back to the plain
// "Unknown command" error.
function suggestCommand(name) {
  if (!name) return null;
  const known = Object.keys(cmdDefs);
  if (known.includes(name + 's')) return name + 's';
  if (name.endsWith('s') && known.includes(name.slice(0, -1))) return name.slice(0, -1);
  for (const cmd of known) {
    if (editDistance(name, cmd) <= 1) return cmd;
  }
  return null;
}

function unknownCommandError(name) {
  const suggestion = suggestCommand(name);
  return suggestion
    ? `Unknown command '${name}'. Did you mean '${suggestion}'?`
    : `Unknown command: ${name}`;
}

// Soft nudge when the server advertises a newer CLI. Best-effort: a failure
// here (e.g. the throttle file can't be written) must not fail the command.
function printUpdateNudge() {
  try {
    const newerVersion = versionCheck.getNewerCliVersion();
    if (!newerVersion) return;
    console.log(`\n${yellow('▲')} A newer ${bold('pureadmin')} is available: ${TOOL_VERSION} ${dim('→')} ${yellow(newerVersion)}`);
    console.log(`  ${dim('Update:')} npm i -g @keenmate/pureadmin@latest`);
    versionCheck.recordNudgeShown();
  } catch { /* never block the user on the nudge */ }
}

// The one place errors are reported: print once, exit code 1.
function printError(err) {
  if (err.serverTooOld) {
    // Hard fail — this CLI is too new for the server it's talking to.
    // Message already includes the downgrade-CLI hint formatted for humans.
    console.error(`\n  ${red('✗')} ${err.message}\n`);
  } else {
    console.error(`\n  ${red(`Error: ${err.message}`)}\n`);
  }
  process.exitCode = 1;
}

async function main() {
  const args = process.argv.slice(2);

  if (args.length === 0 || args[0] === '--help' || args[0] === '-h') return usage();
  if (args[0] === '--version' || args[0] === '-V') {
    console.log(`pureadmin v${TOOL_VERSION}`);
    return;
  }
  if (args[0] === '--llm') {
    const { formatLlmOutput } = require('./command-definitions');
    console.log(formatLlmOutput());
    return;
  }

  const command = args[0];
  const rest = args.slice(1);

  // Intercept --help / -h anywhere after the command name. Without this, the
  // catch-all flag parser below silently sets opts.help and the command runs —
  // which for destructive verbs (themes publish, templates publish) means a
  // real upload instead of a help screen.
  if (rest.includes('--help') || rest.includes('-h')) {
    const def = cmdDefs[command];
    if (!def) return usage(unknownCommandError(command));
    // Skip flag values when looking for the subcommand positional.
    const valueFlags = new Set([...getFlagSpecs()].filter(([, spec]) => spec.hasValue).map(([flag]) => flag));
    let sub;
    for (let i = 0; i < rest.length; i++) {
      const a = rest[i];
      if (a === '--help' || a === '-h') continue;
      if (valueFlags.has(a)) { i++; continue; }
      if (a.startsWith('-')) continue;
      sub = a;
      break;
    }
    if (def.subcommands && sub && def.subcommands[sub]) {
      const { formatSubcommandHelp } = require('./command-definitions');
      console.log(formatSubcommandHelp(command, sub, def.subcommands[sub]));
    } else {
      console.log(formatCommandHelp(command, def));
    }
    return;
  }

  // Parse flags. Defined flags (lib/commands.js) map to camelCase opts keys;
  // a value flag takes the next argument. Unknown --flags pass through as
  // template-defined features (e.g. --no-ecto → opts.noEcto = true), taking
  // the next argument as a value unless it is another --flag.
  const flagSpecs = getFlagSpecs();
  const opts = {};
  const positional = [];
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    const spec = flagSpecs.get(arg);
    if (spec && spec.hasValue && rest[i + 1]) {
      opts[spec.optKey] = rest[++i];
    } else if (spec && !spec.hasValue) {
      opts[spec.optKey] = true;
    } else if (arg.startsWith('--')) {
      const camelKey = arg.slice(2).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
      const next = rest[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        opts[camelKey] = next;
        i++;
      } else {
        opts[camelKey] = true;
      }
    } else {
      positional.push(arg);
    }
  }

  // Every server response goes through version-check (it may hard-fail when
  // the server is too old for this CLI).
  setHttpResponseHeadersHandler(versionCheck.recordResponse);
  setUploadResponseHeadersHandler(versionCheck.recordResponse);

  // Load config files. A malformed one is reported like any other error.
  try { initConfig(); }
  catch (err) { printError(err); return; }

  // Resolve target: --server flag → target name or URL → config.targets → default
  const { resolveTarget } = require('./shared/providers/config-provider');
  let target;
  try {
    target = resolveTarget(opts.server);
  } catch (err) {
    return usage(err.message);
  }
  setBaseUrl(target.url);
  // Config-driven HTTP timeouts (ms). Optional — defaults kick in when unset.
  // Accepts top-level "timeout" / "downloadTimeout" in pureadmin.json / ~/.pureadmin.json.
  setTimeouts({ fetch: config.timeout, download: config.downloadTimeout });
  // Optional zip extractor override: "unzip" | "tar" | "7zip" | "auto" (default).
  try { setExtractor(config.extractor); }
  catch (err) { return usage(err.message); }
  // Verbose mode — CLI flag --verbose wins over config.verbose. When on, all
  // mutating filesystem ops in lib/helpers/files.js print a one-line trace.
  setFsVerbose(opts.verbose || config.verbose);
  // Stash resolved API key on opts so commands can read it (e.g. templates publish)
  if (target.apiKey && !opts.apiKey) opts.apiKey = target.apiKey;

  // Header
  const urlSource = dim(` (${target.source})`);
  console.log(`${bold('pureadmin')} ${dim(`v${TOOL_VERSION}`)}  ${dim('\u2192')} ${cyan(getBaseUrl())}${urlSource}`);

  try {
    switch (command) {
      case 'list': return usage('Use "themes list" or "templates list"');
      case 'create': {
        if (!positional[0]) {
          const { cmdCreateInteractive } = require('./features/apps/apps-wizard');
          return await cmdCreateInteractive(opts);
        }
        return await cmdCreate(positional[0], opts);
      }
      case 'themes': return await cmdThemesRouter(positional, opts);
      case 'templates': return await cmdTemplates(positional, opts);
      case 'profiles': return await cmdProfiles(positional);
      case 'presets': return await cmdPresets(positional);
      case 'help': {
        const target = positional[0];
        if (!target) return usage();
        const def = cmdDefs[target];
        const { formatSubcommandHelp } = require('./command-definitions');
        if (def) {
          if (def.subcommands) {
            const subTarget = positional[1];
            if (subTarget && def.subcommands[subTarget]) {
              console.log(formatSubcommandHelp(target, subTarget, def.subcommands[subTarget]));
            } else {
              console.log(formatCommandHelp(target, def));
            }
          } else {
            console.log(formatCommandHelp(target, def));
          }
          return;
        }
        // Not a top-level command — search nested subcommands (e.g. `help publish`
        // matches both `themes publish` and `templates publish`).
        const matches = [];
        for (const [parent, p] of Object.entries(cmdDefs)) {
          if (p.subcommands && p.subcommands[target]) {
            matches.push({ parent, sub: p.subcommands[target] });
          }
        }
        if (matches.length === 1) {
          console.log(formatSubcommandHelp(matches[0].parent, target, matches[0].sub));
          return;
        }
        if (matches.length > 1) {
          const hint = matches.map(m => `pureadmin help ${m.parent} ${target}`).join(', ');
          return usage(`'${target}' is a subcommand of multiple commands. Try: ${hint}`);
        }
        return usage(unknownCommandError(target));
      }
      default: return usage(unknownCommandError(command));
    }
  } catch (err) {
    printError(err);
  } finally {
    // Soft nudge — fires only if THIS CLI is older than the server-advertised
    // latest, throttled to once per 24h. Safe no-op when no nudge applies
    // (e.g. server didn't send the advertise headers, or we're already on
    // latest, or we just hard-failed because we're newer than max-compat).
    printUpdateNudge();
  }
}

module.exports = { main, usage };
