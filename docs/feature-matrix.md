# Feature matrix — what the tests really check

Reviewed on 2026-12-01 at CLI `1.4.0-rc01` (branch `refactor/bliss-alignment`). This file is maintainer-only: `docs/` is not in `package.json` `files`, so it isn't published.

The matrix has one row per observable behaviour the CLI promises: every command, flag, error and refusal, every exit code, the output formats (`--help`, `--llm`, `--version`), and every promise made by the README, the CHANGELOG and the release notes. No coverage tool was used. Each row was judged by reading the assertions.

**The rule:** a row is covered only if a named assertion would fail when the behaviour breaks.

| Status | Meaning |
|---|---|
| ✅ asserted | Breaking the feature fails a specific assertion (`file:line` given) |
| ⚠ partial | Some cases asserted, others not (named); or a weak check (doesn't throw, passing path only, a substring broken output also matches) |
| 👟 runs only | The code runs in a test, but nothing fails if it breaks |
| ❌ none | No test reaches it |

**Risk:**
- **high:** breaks silently for every user, breaks a publish or CI gate, or loses user data
- **medium**
- **low**

## Totals

| Area | Rows | ✅ | ⚠ | 👟 | ❌ | High-risk not ✅ |
|---|---|---|---|---|---|---|
| CLI core: routing, flags, help, exit codes, server compat, HTTP | 89 | 29 | 11 | 3 | 46 | 10 |
| `create` (`lib/features/apps`) | 123 | 20 | 16 | 2 | 85 | 18 |
| Using themes: list/add/update/install/ci, lockfile, core version | 108 | 15 | 11 | 1 | 80 | 20 |
| Theme and template authoring and publishing | 94 | 19 | 3 | 1 | 71 | 16 |
| Config, profiles/presets, shared providers and helpers | 108 | 28 | 12 | 5 | 63 | 18 |
| **Total** | **522** | **111 (21%)** | **53** | **12** | **345** | **82** |

The themes area also has one n/a row: `--json` doesn't exist.

The suite has 214 tests and they all pass. Most of them check pure helpers: naming, CSS checks, version parsing, data-pa stripping, and the config parse errors. Very little reaches the command and network paths, which are where the 1.4 fixes are.

## Patterns behind the gaps

1. **No test ever talks to a server.** No test starts a local HTTP server or stubs `fetchJson` / `downloadFile`. The only network test points `--server` at `127.0.0.1:1`, which is unreachable. That leaves these untested:
   - the template ZIP download and the 404-only fallback (a 5xx should be an error, not a fallback);
   - every `themes add` / `install` / `update` / `ci` registry path;
   - `X-Pureadmin-Cli-Max-Compat` end to end;
   - upload result handling.
2. **Only the passing path is tested.** Validate's required tokens (`--pc-primary-color`, `--pc-palette-N`, the headline 1.4 rename), the asset audit, `themes ci` and the "no API key" refusal are never given the broken input they exist to catch. Several of the 1.4 "exits 1" fixes are never seen to exit 1: a failed install, a failed theme download, `themes add` of a theme that doesn't exist, and `themes validate`.
3. **`create` is barely run.** Only one test runs it, and it stops at the unknown-flag check. Neither substitution, recipe steps, scaffold, install, icon markup nor the `ctx.themesData` / `collect*` aliases run in a unit test. The E2E harness covers the happy paths for SvelteKit, SPA and Phoenix, but not `--lucide`, not the fallbacks, and not any failures.
4. **Precedence tests don't use conflicting values.** Several precedence rules have no test that gives the sources different values:
   - flags > preset > company > config.create;
   - `--server` > `PUREADMIN_URL` > config;
   - `--api-key` > env > config;
   - `~/.pureadmin.json` < `pureadmin.json` < `.pureadmin.json`.
5. **Guards are tested one layer too high.** `cli.js` calls `loadConfig()` before routing, so the malformed `~/.pureadmin.json` tests fail there and never reach `getUserConfig`. The guard that stops `~/.pureadmin.json` being overwritten isn't proven by any test.
6. **Some tests run against the developer's real machine.**
   - The `profiles list` / `presets list` tests and the `themes publish --help` regression tests use the real HOME and the default server.
   - If `--help` handling broke, the publish test would upload with your real API key.
   - Two tests in `themes.test.js` don't return the async `withTempProject` promise, so a failing assertion inside them doesn't fail the test reliably.
7. **The docs promise flags that do nothing.** `--fluent-ui` outputs FontAwesome markup. `--no-build` and `--no-makefile` are no-ops. `--offline` is only a label. `--shared` works but isn't defined, so it swallows the next argument.

## Bugs found by the review

I confirmed these by reading the code (marked ✔) or the agent found them and they still need confirming (marked ?).

| # | Bug | Where | |
|---|---|---|---|
| B1 | `timeout` / `downloadTimeout` never abort a request, so a stalled server hangs the CLI forever | `shared/providers/http-provider.js` (no `req.destroy()` on `'timeout'`) | ✔ |
| B2 | The `create` wizard swallows every fetch error, including the max-compat refusal and 5xx, and continues with empty lists | `features/apps/apps-wizard.js:73-74` | ✔ |
| B3 | `create --preset` reads `config.presets`, but the wizard and `presets` save to `createPresets`, so wizard-saved presets are ignored. An unknown `--preset` / `--company` is silently ignored too | `app-settings-mappers.js:46` | ✔ |
| B4 | With no project file, the project walk-up reaches HOME and takes `~/.pureadmin.json` as the project's `.pureadmin.json`, so `themes add` can write `pureadmin.json` and the lockfile into HOME | `config-provider.js` `getProjectConfig` / `getMergedConfig` | ✔ |
| B5 | An upload response that starts with `HTTP/1.1 100 Continue` (curl does this for larger multipart bodies) is read as status 100, so publish reports "failed (HTTP 100)" | `uploads-provider.js` `parseCurlIncluded` | ✔ |
| B6 | `themes validate` / `lint` parse `theme.json` with bare `JSON.parse`, so there's no `Cannot parse <file>`, which the 1.4 notes promise | `validate-commands.js:170`, `lint-commands.js:157` | ✔ |
| B7 | The workspace path match has no folder boundary: `C:/Git/KMX` matches the workspace `C:/Git/KM` | `app-settings-mappers.js:17` | ✔ |
| B8 | `--fluent-ui` outputs FontAwesome markup; there is no Fluent path | `icon-mappers.js` | ? |
| B9 | `--no-build` and `--no-makefile` are accepted but nothing reads them | `command-definitions.js:42-43` | ? |
| B10 | When a file has several `data-pa` blocks for the same disabled feature, only the first is removed | `feature-mappers.js` | ? |
| B11 | `themes remove audi` falls into the legacy bare-slug path and tries to add a theme called "remove" | `themes-commands.js` | ? |
| B12 | `--shared` isn't a defined flag, so `--shared audi --path x` takes `audi` as its value | `command-definitions.js` | ? |
| B13 | `templates list` exits 0 on any error | `templates-commands.js` | ? |
| B14 | A broken template ZIP leaves its temp folder behind | `template-sources-provider.js` | ? |
| B15 | Pack's "undeclared JS" check can't fire, because `.js` is filtered out before it runs | `theme-packaging-manager.js` | ? |
| B16 | `create` accepts flags that belong to other commands (`--offline`, `--output`). An unknown flag placed before the app name takes the name as its value, and the wizard starts | `cli.js` | ? |

## High-risk gaps, ranked

| # | Gap | Rows | Test to add |
|---|---|---|---|
| 1 | HTTP timeout (B1) | CORE-47/78 | Stub server that accepts and never answers, `timeout: 200`. The CLI must exit 1 within about 2s |
| 2 | Max-compat gate end to end, plus the rc boundaries | CORE-52/54/55/58/71 | Stub server sending `X-Pureadmin-Cli-Max-Compat: 0.0.1`; spawn the binary and expect exit 1 and the downgrade hint. Unit: `1.4.0-rc01` against `1.3.x` throws, against `1.4.x` passes |
| 3 | `themes validate` required tokens and exit code (the CI gate) | AUTHOR-48/50/64 | CSS with only `--pc-accent` gives errors; spawn validate on a broken theme and expect exit 1 and "Validation failed" |
| 4 | `themes ci` gate | THEMES-76/81/82 | Declared theme, no lock: exit 1, names the theme, writes nothing |
| 5 | Publish result handling (B5) | AUTHOR-32/33/35/42 | `parseCurlIncluded` with a 100-Continue preamble gives 200; `publishPackages` with 200 `<html>` / 500 / unchanged |
| 6 | API key order, "no key" refusal, `resolveTarget` | CONFIG-25..36, CORE-45/49 | Different values in flag, env and config; an unknown target name throws; a misspelled `defaultTarget` throws |
| 7 | Project walk-up into HOME (B4) | CONFIG-23/51 | cwd `home/sub` with only `home/.pureadmin.json`: HOME is not the project root |
| 8 | `create` download, substitution, and a 5xx that must not fall back | CREATE-65..73/89/106 | Stub server serving a fixture ZIP; then 500 gives exit 1 and no bundled recipe |
| 9 | `create` exits 1 when install or a theme download fails | CREATE-84/85 | A fake failing `npm` on PATH; expect "App created, but incomplete" and exit 1 |
| 10 | `themes add` locks the version it downloaded, and exits 1 on failure | THEMES-31..37 | Stub the provider; the download URL has `?version=<locked>`; a partial failure keeps the successes and rejects |
| 11 | The wizard swallows errors (B2) | CORE-84 | Stubbed `fetchJson` throwing a non-unavailable error: the wizard rejects |
| 12 | `--preset` / `createPresets` (B3) | CREATE-45/51 | A preset saved by the wizard is applied; an unknown name errors |
| 13 | User data survives `profiles` / `presets delete`, and `getUserConfig` refuses a malformed file directly | CONFIG-12/13/68/81 | Sandbox HOME with two entries each; delete one; the rest is byte-for-byte intact |
| 14 | `themes pack` builds first and stops on a build failure | AUTHOR-8/25/2 | Stale `dist/` and broken SCSS: pack rejects with "Build failed", no ZIP |
| 15 | `themes install` / `update` registry paths | THEMES-54..74 | Locked version downloaded; fresh resolution writes the lock; undeclared entries pruned; update never touches `pureadmin.json` |
| 16 | Config merge order | CONFIG-17/18/19 | Conflicting values at each level; the home `targets.*.apiKey` survives |
| 17 | `create` settings precedence | CREATE-17..22/49 | Unit `toAppSettings` with conflicting flag, preset, company and config |
| 18 | Template and theme checksums, and the ZIP layout (the server's verifier contract) | AUTHOR-18/20/85 | Golden checksum object for a fixture |
| 19 | `theme.json` parse errors in validate/lint (B6) | AUTHOR | Malformed `theme.json`: `Cannot parse` plus the path, exit 1 |
| 20 | Icon markup and the template contract aliases | CREATE-24..30/115/116 | Table test of provider × framework; `ctx.themesData === ctx.themes`; `collect*` === `get*` |
| 21 | The asset audit is never given bad input | AUTHOR-12/60 | An undeclared `url()` and a declared file that's missing |
| 22 | `--help` regression tests run against your real environment | CORE-10/11 | Move them into `runInSandbox`; assert nothing was uploaded |

## Docs that are now wrong

- README "API key resolution" puts the top-level `apiKey` before `PUREADMIN_API_KEY`. The code, `--llm` and `docs/config-architecture.md` all check the env var first.
- README "Configuration" and CLAUDE.md "Config Resolution" say env vars beat every config file. That's false for API keys: a `targets.<name>.apiKey` from any config file wins over `PUREADMIN_API_KEY`.
- README `.pureadmin.json` section: says your lock records the version under your local path. Since 1.3.1 a `.pureadmin.json` override never writes the lock.
- README mentions `themes remove`, which doesn't exist (B11).
- `--offline` promises committed files for airgapped builds. It's only a label.
- `ci` is described as failing when declarations and the lock are "out of sync". It only fails on declared-but-unlocked themes.
- README `create` flag table:
  - It lacks `--heroicons`, `--no-icons`, `--default-mode` and `--default-variant`.
  - It calls `--font-awesome` "(default)", but the default comes from the template, else no icons.
  - It lists `--fluent-ui`, `--no-build` and `--no-makefile`, which don't do what they say (B8, B9).
- README `themes` block:
  - It says validate "checks CSS quality"; that's lint's job.
  - It doesn't list `themes lint`.
  - The `templates` block lacks `show` and `validate`.
- `--llm`:
  - It omits the four create flags above.
  - It documents `--shared`, which isn't a defined flag.
  - It omits `--help`, `--version` and `--verbose` from the global flags.
- CHANGELOG 1.4.0-rc01 line 129 still says `lib/commands.js`. Stale paths are also in comments in `cli.js`, `apps-manager.js`, the validate/lint/css-checks headers, and `config-provider.js:100` (it says "install is npm ci").
- The core-version "never throws" comments predate 1.4, where a malformed `package.json` is an error.
- `docs/config-architecture.md` says `profiles` uses the merged config (it reads only `~/.pureadmin.json`) and uses old module names.
- Release notes "Failures exit 1": `templates list` still exits 0 (B13).
- "Errors printed once by `cli.js`": usage errors print, then show the whole help, and exit from `usage()`. That's intentional, but it isn't the single catch.

## Keeping it current

- When a change adds or alters a promise (a flag, an error, an exit code, a doc line), add or update its row here in the same commit.
- A new test flips a row to ✅ only after it has been seen to fail: break the code on purpose, watch the test fail, then restore the code. Note "verified" in the row.
- Network behaviour gets a stub server or a stubbed provider. `--server http://127.0.0.1:1` proves only the unreachable branch.
- Each exit code a script or CI depends on gets at least one test that spawns `bin/pureadmin.js`. In-process calls skip routing and `process.exitCode`.
- Re-run this review (one read-only agent per area) before a minor release, and diff the totals.

---

# Area tables

## Feature matrix: CLI core

Scope: bin/pureadmin.js, lib/cli.js, lib/command-definitions.js, lib/help.js, lib/shared/providers/version-check-provider.js, lib/shared/providers/http-provider.js, lib/shared/reporter.js, plus README/CHANGELOG 1.4.0-rc01 promises about help, version, exit codes and printing errors once.
Test files that reach this area: test/cli.test.js (spawns the binary: `run()` via execSync at :9 with the REAL HOME and default server; `runInSandbox()` via spawnSync at :203 with a temp HOME and PUREADMIN_URL=http://127.0.0.1:1), test/http.test.js, test/version-check.test.js. No test starts a local HTTP server, so every response path in http-provider and every header-driven version check on the real wiring is untested.
Note on execSync tests: execSync throws on a non-zero exit, so "expected to throw" tests do show exit != 0. They don't show it is exactly 1. The `assert.fail` inside `try` still fails the test, through a TypeError or an empty string, so those tests are sound.

| ID | Feature (one line) | Status | Risk | Evidence (test file:line + what it asserts) or gap |
|---|---|---|---|---|
| CLI-CORE-1 | bin: `main().then(() => process.exit())` keeps process.exitCode, so a failure exits 1 | ✅ | high | cli.test.js:225 `profiles bogus` status === 1; :247 unreachable server status 1; :296 malformed config status 1 |
| CLI-CORE-2 | Success exits 0 | ✅ | high | cli.test.js:242 `profiles list` status === 0 (sandboxed) |
| CLI-CORE-3 | No args prints global usage, exit 0 | ✅ | low | cli.test.js:28 output includes 'Usage:' (execSync would throw on a non-zero exit) |
| CLI-CORE-4 | `--help` as the first arg prints global usage, exit 0 | ✅ | low | cli.test.js:21 includes 'Commands:', 'Themes:', 'Templates:' |
| CLI-CORE-5 | `-h` as the first arg prints global usage | ❌ | low | Not tested |
| CLI-CORE-6 | `--version` prints `pureadmin v<version>` | ⚠ | low | cli.test.js:16 regex `^pureadmin v\d+\.\d+\.\d+`. Not compared with package.json, so a stale or hard-coded version passes. The prerelease suffix is not checked. |
| CLI-CORE-7 | `-V` prints the version | ❌ | low | Not tested |
| CLI-CORE-8 | `--llm` prints the full reference (exit 0) | ❌ | medium | No test runs `--llm` or calls formatLlmOutput. Nothing checks that it stays in sync with command-definitions (it is hand-written; see Wrong docs). |
| CLI-CORE-9 | Global usage lists every command and subcommand from command-definitions, plus the Global flags and `--llm` | ⚠ | low | cli.test.js:21 checks only the 3 section headings. Dropping a subcommand line or the Global/--llm lines passes. |
| CLI-CORE-10 | `<cmd> <sub> --help` prints subcommand help and does NOT run the command | ✅ | high | cli.test.js:79 `themes publish --help`: includes 'themes publish', includes 'Flags:' or '--no-build', and no 'uploading'. Caveat: uses `run()` with the real HOME and default server, so if this regresses the test runs a real publish with the developer's API key. Should be sandboxed. |
| CLI-CORE-11 | `-h` after a subcommand also intercepts | ⚠ | high | cli.test.js:98 asserts only that the output includes 'themes publish'. No "did not execute" or "Flags:" check, so an executing publish that echoed the name would pass. |
| CLI-CORE-12 | `<cmd> --help` (command with subcommands) prints command help listing its subcommands | ✅ | low | cli.test.js:90 includes 'publish' and 'list' |
| CLI-CORE-13 | `--help` is position-tolerant: `themes --help publish` gives the publish help (promised in README What's New / CHANGELOG 1.3.3) | ❌ | medium | Not tested |
| CLI-CORE-14 | The `--help` subcommand scan skips value-flag values (`themes --server x publish --help`) | ❌ | low | Not tested; the valueFlags logic at cli.js:130-135 is unexercised |
| CLI-CORE-15 | `<cmd> --help` for a subcommand-less command (`create --help`) prints command help | ❌ | low | Not tested |
| CLI-CORE-16 | `<unknown> --help` prints an unknown-command error with a suggestion, exit 1 | ✅ | low | cli.test.js:141 `theme publish --help` → stderr "Did you mean 'themes'" |
| CLI-CORE-17 | `<unknown> --help` with no plausible match prints a plain "Unknown command", exit 1 | ❌ | low | Only the suggestion variant is tested |
| CLI-CORE-18 | `help` with no target prints global usage, exit 0 | ❌ | low | Not tested |
| CLI-CORE-19 | `help <command>` (e.g. `help create`) prints command help | ❌ | medium | No test. The CHANGELOG/README promise that `help create` lists --heroicons, --no-icons, --default-mode, --default-variant is unchecked. |
| CLI-CORE-20 | `help <command> <sub>` (e.g. `help themes download`, the --llm example) | ❌ | low | Not tested |
| CLI-CORE-21 | `help <command> <unknown-sub>` falls back to command help | ❌ | low | Not tested |
| CLI-CORE-22 | `help <sub>` with a unique nested match prints that subcommand's help | ✅ | low | cli.test.js:102 `help add` includes 'themes add' |
| CLI-CORE-23 | `help <sub>` with an ambiguous match is an error that lists the candidates, exit 1 | ✅ | low | cli.test.js:109 output includes 'themes publish' and 'templates publish' |
| CLI-CORE-24 | `help <unknown>` prints "Unknown command", exit 1 | ✅ | low | cli.test.js:121 |
| CLI-CORE-25 | `help <singular-typo> ...` suggests the plural | ✅ | low | cli.test.js:152 |
| CLI-CORE-26 | Unknown top-level command prints "Unknown command", exit 1 | ✅ | medium | cli.test.js:33, :174 (stderr). The exact exit code (1) is not asserted; execSync only proves it is non-zero. |
| CLI-CORE-27 | suggestCommand: singular → plural (`theme` → `themes`) | ✅ | low | cli.test.js:130 |
| CLI-CORE-28 | suggestCommand: plural → singular (`creates` → `create`) | ❌ | low | Not tested |
| CLI-CORE-29 | suggestCommand: edit distance ≤ 1 (`themss`) | ✅ | low | cli.test.js:163 |
| CLI-CORE-30 | No suggestion for unrelated input; the command is never auto-routed | ✅ | medium | cli.test.js:174 asserts no 'Did you mean'. Auto-routing is shown indirectly (:130 errors rather than running). |
| CLI-CORE-31 | `list` prints the "Use themes list / templates list" hint, exit 1 | ✅ | low | cli.test.js:55 stderr includes 'themes list' or 'templates list' (non-zero exit implied) |
| CLI-CORE-32 | `create <name>` routes to appsCommands.create | ✅ | high | cli.test.js:283 sandboxed create with --template-path reaches the unknown-flag check (stderr match) |
| CLI-CORE-33 | `create` with no name launches the wizard | ❌ | medium | Not tested (interactive) |
| CLI-CORE-34 | `themes` routes to themesCommands.route | ✅ | medium | cli.test.js:64 (help), :247, :296, :311, :317 |
| CLI-CORE-35 | `templates` routes to templatesCommands.route | ✅ | low | cli.test.js:305 "Unknown templates subcommand: bogus", status 1 |
| CLI-CORE-36 | `profiles` / `presets` routing | ✅ | low | cli.test.js:225, :231, :237, :242 (status and stderr) |
| CLI-CORE-37 | Defined value flag consumes the next arg (`--template-path ../template`) | ✅ | high | Indirect: cli.test.js:283 fails if --template-path is not parsed (the template would not be found and "supports: --profile-panel" would be missing) |
| CLI-CORE-38 | Defined boolean flag sets true and does not consume the next arg | 👟 | medium | `--no-install` / `--local` are passed (cli.test.js:283, :297), but no assertion depends on them being parsed as booleans rather than swallowing a value |
| CLI-CORE-39 | Value flag at the end of args with no value falls through to the passthrough → `true` | ❌ | low | Not tested |
| CLI-CORE-40 | Unknown `--flag` passes through as a camelCase opts key (template features) | ✅ | high | cli.test.js:289 `unknown flag(s): --profil-panel` (round-trips camelCase → flag). :42 is weaker: an OR substring with an unreachable server and no status check. |
| CLI-CORE-41 | Unknown `--flag` swallows the next non-`--` arg as its value (`create --profile-panel my-app` makes the name a flag value; `themes add --shared audi`) | ❌ | medium | Untested behaviour that is easy to trip over: the positional disappears and the wizard opens, or the slug is lost. No test pins the intended behaviour. |
| CLI-CORE-42 | Aliases: `-v` → verbose, `--themes-dir` → dir | ❌ | low | getFlagSpecs alias mapping has no test |
| CLI-CORE-43 | getFlagSpecs: every defined flag (global, command, subcommand) is mapped; optKey is the camelCase flag name | ❌ | medium | No unit test. The CHANGELOG says parsing moved from a hard-coded list to this function. A dropped flag would become a passthrough and only fail downstream. |
| CLI-CORE-44 | Malformed config file: loadConfig error → printError, exit 1, no stack trace | ✅ | high | cli.test.js:296 status 1, `Cannot parse .*pureadmin\.json`, no `\n\s+at `; :256 ~/.pureadmin.json variant and the file is left untouched |
| CLI-CORE-45 | Unknown `--server` target name → error listing the targets, plus usage, exit 1 | ❌ | medium | No test of the cli.js:188-192 path (resolveTarget has no test anywhere in test/). The --llm doc promises this behaviour. |
| CLI-CORE-46 | Invalid `extractor` in config → usage error, exit 1 | ⚠ | low | files.test.js:57 asserts that setExtractor throws. The cli.js:198 routing to usage and exit 1 is untested. |
| CLI-CORE-47 | Config `timeout` / `downloadTimeout` applied via setTimeouts | ❌ | medium | Not tested. It also does not work: http.get's `timeout` option only emits 'timeout' and there is no handler calling req.destroy() (http-provider.js:52), so a stalled server hangs the CLI forever. |
| CLI-CORE-48 | `--verbose` / config.verbose turns on the files-provider trace | ❌ | low | Not tested from the CLI |
| CLI-CORE-49 | The resolved target's apiKey is stashed on opts.apiKey unless --api-key is given | ❌ | high | Not tested; it is the publish credential path |
| CLI-CORE-50 | Header line `pureadmin vX → <url> (<source>)` on stdout | ❌ | low | Not asserted |
| CLI-CORE-51 | printError: a normal error prints `Error: <msg>` once to stderr | ⚠ | medium | cli.test.js:225/:296 match the message. Nothing asserts "printed once" (an occurrence count), which the CHANGELOG/README promise. |
| CLI-CORE-52 | printError: serverTooOld prints `✗ <msg>` (no "Error:"), exit 1 | ❌ | high | No end-to-end test; the branch at cli.js:96-99 is never reached |
| CLI-CORE-53 | Usage errors (unknown command, bad target, list) go to stderr, with the global help on stdout, via process.exit(1) and not the single catch | ⚠ | low | Exit and stderr text are checked. Nobody asserts the stdout help dump. |
| CLI-CORE-54 | cli wires versionCheck.recordResponse into the http provider (setResponseHeadersHandler) | ❌ | high | No test. If the wiring is removed, the max-compat hard fail silently stops firing. This is the 1.4 rc publish gate. |
| CLI-CORE-55 | cli wires versionCheck.recordResponse into the uploads provider | ❌ | high | Same; publish uploads would skip the hard fail |
| CLI-CORE-56 | recordResponse throws serverTooOld when CLI > X-Pureadmin-Cli-Max-Compat | ✅ | high | version-check.test.js:49 caught.serverTooOld === true, message matches 'Server reports pureadmin.io v0.0.5' and 'Install a CLI compatible'. Unit only, with lowercase headers. |
| CLI-CORE-57 | The serverTooOld message names max-compat in the `npm i -g @keenmate/pureadmin@<max>` hint | ⚠ | low | :66 checks only the phrase, not the version in the npm command |
| CLI-CORE-58 | No throw when CLI ≤ max-compat | ⚠ | high | version-check.test.js:69 uses 999.0.0 only. The boundary cases are untested: equal, wildcard `1.4.x`, and rc CLI `1.4.0-rc01` vs `1.4.0` / `1.3.x` (release-notes:32 depends on 1.3.x refusing 1.4). |
| CLI-CORE-59 | Prerelease handling: compareVersions strips the prerelease | ✅ | medium | version-check.test.js:33 `1.0.0-rc1` == `1.0.0`. Side effect not covered: an rc user is never nudged to the final release of the same version (1.4.0-rc01 vs cliLatest 1.4.0 compares equal). |
| CLI-CORE-60 | Wildcard bounds in compareVersions (`1.2.x`, `1.2.*`) | ✅ | medium | version-check.test.js:16-31 |
| CLI-CORE-61 | Headers with no advertise fields → no-op (state unchanged) | 👟 | low | version-check.test.js:44 doesNotThrow only. The "state unchanged" claim is never checked (lastAdvertise isn't observable without getNewerCliVersion). |
| CLI-CORE-62 | Header names are case-insensitive; array values use [0] | ❌ | low | Tests pass only lowercase strings |
| CLI-CORE-63 | Advertise headers present but no max-compat → no throw | ❌ | low | Not tested |
| CLI-CORE-64 | getNewerCliVersion returns cliLatest when CLI < latest | ❌ | medium | Not tested |
| CLI-CORE-65 | getNewerCliVersion returns null when CLI ≥ latest, or with no advertise | ❌ | low | Not tested |
| CLI-CORE-66 | Nudge throttled to once per 24h via ~/.pureadmin/.last-update-check | ❌ | medium | checkNudgeDue / recordNudgeShown are untested; a broken throttle would nag on every run |
| CLI-CORE-67 | Corrupt throttle state file → nudge treated as due (no crash) | ❌ | low | Not tested |
| CLI-CORE-68 | printUpdateNudge prints the "A newer pureadmin is available: X → Y" plus `npm i -g` lines | ❌ | low | Not tested |
| CLI-CORE-69 | The nudge runs in `finally`, also after a command error; nudge failures are swallowed | ❌ | low | Not tested |
| CLI-CORE-70 | http: X-Pureadmin-Cli-Version request header sent on every request | ❌ | medium | Not tested (no stub server). The server's min-write 426 enforcement depends on it. |
| CLI-CORE-71 | http: a throw from the response-headers handler rejects the request (hard fail bubbles up) | ❌ | high | Not tested |
| CLI-CORE-72 | http: non-200 → `HTTP <status> from <path>` with err.status | ❌ | high | Not tested. Every 404 fallback depends on err.status being set. |
| CLI-CORE-73 | http: 304 → fetchJson returns null | ❌ | low | Not tested |
| CLI-CORE-74 | http: bad JSON → `Invalid JSON from <path>` | ❌ | medium | Only used as an input to isUnavailableError (http.test.js:43); fetchJson's throw is never exercised |
| CLI-CORE-75 | http: request-level network error rejects (code preserved for isUnavailableError) | ⚠ | medium | cli.test.js:247 ECONNREFUSED → status 1. The message and code are not asserted. |
| CLI-CORE-76 | http: `BASE_URL not set` guard | ❌ | low | http.test.js:31 sets null but never calls a fetch to see the guard fire |
| CLI-CORE-77 | http: https vs http module selected by the URL scheme | ❌ | low | Not tested |
| CLI-CORE-78 | http: downloadFile streams the body to disk using downloadTimeout | ❌ | medium | Not tested (see CLI-CORE-47 for the timeout bug) |
| CLI-CORE-79 | getBaseUrl / setBaseUrl | ✅ | low | http.test.js:6-28 |
| CLI-CORE-80 | isUnavailableError true for 404, ECONNREFUSED, ENOTFOUND | ✅ | high | http.test.js:35-38 |
| CLI-CORE-81 | isUnavailableError true for EAI_AGAIN, ETIMEDOUT, ECONNRESET, EHOSTUNREACH, ENETUNREACH | ❌ | medium | 5 of the 7 codes are untested; removing one from the set passes |
| CLI-CORE-82 | isUnavailableError false for 5xx, bad JSON, undefined | ✅ | high | http.test.js:41-45 |
| CLI-CORE-83 | isUnavailableError false for serverTooOld (it must never trigger a fallback) | ❌ | high | Not tested. The comment says "a too-old server is a real error"; it works only because no code/status is set. |
| CLI-CORE-84 | serverTooOld is not swallowed by callers | ❌ | high | apps-wizard.js:73-74 `fetchJson(...).catch(() => ({ templates: [] }))` swallows every error, including serverTooOld and 5xx. The wizard shows empty lists instead of the hard fail. Untested and against the CLAUDE.md fallback rule. |
| CLI-CORE-85 | reporter.line / partial / error / detail (detail only when verbose) | ❌ | low | createConsoleReporter is never tested; features.test.js:127 uses its own silent stub |
| CLI-CORE-86 | README Install: `npm install -g @keenmate/pureadmin` / `npx @keenmate/pureadmin` (bin mapping) | ❌ | medium | Tests spawn bin/pureadmin.js directly; nothing checks package.json `bin` or `files` |
| CLI-CORE-87 | CHANGELOG: "Commands no longer call process.exit" | ⚠ | low | True for commands; the wizard (documented) and cli.js usage() still exit directly. No test guards it. |
| CLI-CORE-88 | CHANGELOG: "errors now exit 1 and are printed once by cli.js" | ⚠ | medium | Exit 1 is asserted (CLI-CORE-1). "Once" is never asserted (no occurrence count on stderr). |
| CLI-CORE-89 | The first-describe cli tests use the real HOME and default server | 👟 | medium | cli.test.js:69 / :74 accept either output ('profile(s)' or 'No company'), so they pass whatever the developer's config is. :186 "create with name but no server still runs" has no assertion at all (it swallows any error). |

### Top gaps (ranked by risk)

1. **Max-compat hard fail never tested end to end (CLI-CORE-52/54/55/71).** Test idea: a local `http.createServer` stub sending `X-Pureadmin-Cli-Max-Compat: 0.0.1`; spawn `themes versions foo` with `--server http://127.0.0.1:<port>`; assert status 1, stderr contains `✗` and `npm i -g @keenmate/pureadmin@0.0.1`, and does not contain `Error:`.
2. **http non-200 / 404 status plumbing (CLI-CORE-72/74/70).** Test idea: a stub returning 404, 500, bad JSON and 200; assert fetchJson rejects with `err.status === 404` and the message `HTTP 404 from /x`, `Invalid JSON from /x`, and that the request carried `x-pureadmin-cli-version`.
3. **The wizard swallows serverTooOld and 5xx (CLI-CORE-84).** Test idea: with fetchJson stubbed to throw a serverTooOld error, the wizard's data load must reject. Fix to `if (!isUnavailableError(err)) throw err`.
4. **Max-compat boundaries for the rc (CLI-CORE-58).** Test idea: recordResponse with max-compat `1.3.x` must throw for TOOL_VERSION 1.4.0-rc01; `1.4.x` and an exact `1.4.0` must not throw.
5. **Target apiKey stash and unknown `--server` name (CLI-CORE-49/45).** Test idea: sandbox `~/.pureadmin.json` with `targets.dev.apiKey`; spawn `--server nope` → status 1 and the list of targets on stderr. Unit-test that opts.apiKey is taken from the target only when --api-key is absent.
6. **HTTP timeouts are not enforced (CLI-CORE-47/78).** Test idea: a stub that accepts and never responds, with `timeout: 200` in pureadmin.json; assert the CLI exits 1 within about 2s. It will currently hang, which is a real bug.
7. **`--help` regression test runs against the real environment (CLI-CORE-10/11).** Test idea: move `themes publish --help` / `-h` into runInSandbox and assert 'Flags:' plus no 'uploading' for both, and add `templates publish --help` and `themes --help publish`.
8. **`--llm` and `help <command>` untested (CLI-CORE-8/19).** Test idea: spawn `--llm` and assert it contains every command and subcommand key from command-definitions. Spawn `help create` and assert --heroicons, --no-icons, --default-mode, --default-variant and 'Global:'.
9. **getFlagSpecs has no unit test (CLI-CORE-43/42/41).** Test idea: assert `--template-path` → {templatePath, hasValue:true}, `-v` → verbose, `--themes-dir` → dir. Add a test that pins what `create --profile-panel my-app` does.
10. **Nudge and throttle untested (CLI-CORE-64/66).** Test idea: recordResponse with cli-latest 999.0.0 and a temp HOME; getNewerCliVersion returns '999.0.0'; after recordNudgeShown it returns null.


## Feature test-coverage matrix: `pureadmin create` (lib/features/apps/)

Repo: C:\Git\KM\pure-admin-cli (branch refactor/bliss-alignment). Read-only review; the assertions were read, no coverage tool was used.
Test files that touch this area: test/cli.test.js (real binary), test/features.test.js, test/icons.test.js, test/preparators.test.js, test/app-settings.test.js, test/naming.test.js, test/http.test.js (isUnavailableError), test/objects.test.js (deepMerge), test/files.test.js (copyDirSync).
No test calls `createApp`, `toAppSettings`, `getTemplateSource`, `mergeTemplateManifest`, `loadTemplateHelper`, `getTemplateFile`, `runRecipeSteps`, any scaffolding-provider or app-files-provider function, `resolveIconMarkup` or `resolveIconAttr`.
The only end-to-end create test (cli.test.js:283) ends at `validateUnknownFlags`, before anything is copied or written.
"E2E only" means covered by ../pure-admin-templates-tests (apps.json matrix). It does not count as coverage here. The E2E matrix has no `--lucide`, `--fluent-ui`, `--default-mode`, `--default-variant` or `--name` app.

| ID | Feature (one line) | Status | Risk | Evidence (test file:line + what it asserts) or gap |
|---|---|---|---|---|
| CLI-CREATE-1 | `create <name>` runs the non-interactive create (real binary) | ✅ | medium | cli.test.js:283-292 spawns bin, asserts exit 1 + `unknown flag(s)` (text produced only by the create pipeline) |
| CLI-CREATE-2 | `create` with no name starts the wizard | ❌ | medium | No test. The wizard needs a TTY (@clack). |
| CLI-CREATE-3 | `create()` throws "create requires an app name" | ❌ | low | Not reachable from the CLI (cli.js routes a missing name to the wizard). Untested. |
| CLI-CREATE-4 | `--default-mode` other than light/dark/auto is rejected before any work | ❌ | medium | apps-commands.js:15. No test passes a bad value. CHANGELOG cites it as the example of a fixed wizard error. |
| CLI-CREATE-5 | `--default-mode` value → ctx.defaultMode → `__DEFAULT_MODE__` (default "auto") | ⚠ | medium | preparators.test.js:125 checks that setDefaultTheme copies ctx.defaultMode. The manager's `opts.defaultMode \|\| 'auto'` wiring is untested. |
| CLI-CREATE-6 | `--default-variant` → `__DEFAULT_VARIANT__` | ⚠ | medium | preparators.test.js:130 asserts only the empty case (`''`). The flag-set value is never asserted. |
| CLI-CREATE-7 | `--template <id>` selects template; default `svelte-sveltekit` | ⚠ | medium | Default asserted only indirectly: cli.test.js:283 loads the bundled svelte-sveltekit helper and would fail on another message if the default broke. The `--template` value and its preset/company/config.create precedence are untested. |
| CLI-CREATE-8 | `--template-path`: local template.json is the recipe (features read from it) | ✅ | high | cli.test.js:290 asserts `supports: --profile-panel`, which comes from the local template.json features |
| CLI-CREATE-9 | `--template-path` without template.json → recipe from API, else bundled | ❌ | low | template-sources-provider.js:36-38 untested |
| CLI-CREATE-10 | `--template-path` to a missing dir → "Template path not found" | ❌ | low | apps-manager.js:315 untested |
| CLI-CREATE-11 | Copy `template/` subfolder, else whole dir (legacy layout) | ❌ | high | apps-manager.js:331-334. No test reaches the copy (E2E only). |
| CLI-CREATE-12 | Copy excludes node_modules/.svelte-kit/dist/.git/build/_build/deps | ⚠ | low | files.test.js:34 asserts that copyDirSync honours an exclude list. The BUILD_OUTPUT_NAMES list is not asserted. |
| CLI-CREATE-13 | `scaffold.runFirst` runs scaffold before copying; template merges over it (mergeMove) | ❌ | medium | E2E only (Phoenix) |
| CLI-CREATE-14 | Files/folders named with placeholders are renamed (`__APP_ID_SNAKE___web` → `my_app_web`) | ❌ | high | renamePlaceholderPaths untested; E2E only (Phoenix) |
| CLI-CREATE-15 | mergeMove dir-vs-file conflict throws a clear error | ❌ | low | app-files-provider.js:42 |
| CLI-CREATE-16 | template.json / template.helper.js removed from generated app | ❌ | medium | removeTemplateArtifacts untested; a leak would ship template internals in every app |
| CLI-CREATE-17 | `--name` display name > company.name > Title-Case(app name) | ❌ | medium | toAppSettings untested; E2E has no `--name` app |
| CLI-CREATE-18 | `--themes` list; precedence flag > preset.themes > company.defaultThemes > config.create.defaultThemes > `corporate,audi,dark` | ❌ | medium | toAppSettings untested |
| CLI-CREATE-19 | `--theme` default theme > preset > company > first of themes | ❌ | medium | toAppSettings untested |
| CLI-CREATE-20 | copyright: preset > company > config.create > display name | ❌ | low | Only setCopyright copying is asserted (preparators.test.js:79) |
| CLI-CREATE-21 | logo resolution (preset > company > config.create, else '') | ⚠ | low | preparators.test.js:87-98 asserts setLogo, including the '' default. The resolution itself is untested. |
| CLI-CREATE-22 | Core promise: CLI flags > preset > company > config.create (resolveWithSource) | ❌ | high | Documented in CLAUDE.md and README. No test builds settings from a config. |
| CLI-CREATE-23 | `--font-awesome` → provider font-awesome | ✅ | low | icons.test.js:6 asserts provider + source |
| CLI-CREATE-24 | FA markup: Svelte `<i class="fa-solid fa-X">`, Phoenix `<.faicon name="X" />` (1.4 change) | ❌ | high | resolveIconMarkup untested; E2E only |
| CLI-CREATE-25 | FA name map + `fa-<name>` fallback | ❌ | low | FONT_AWESOME_ICONS untested |
| CLI-CREATE-26 | `--lucide` → provider lucide | ✅ | low | icons.test.js:12 |
| CLI-CREATE-27 | Lucide Svelte markup `<Rocket size={18} />` + used-icon tracking | ❌ | high | resolveIconMarkup untested; no E2E lucide app either |
| CLI-CREATE-28 | `__EXTRA_IMPORTS__` replaced per file with that file's Lucide imports (empty for other providers) | ❌ | high | resolveExtraImports untested; no E2E lucide app |
| CLI-CREATE-29 | Lucide adds `@lucide/svelte@next` to installed deps | ❌ | medium | apps-manager.js:510 |
| CLI-CREATE-30 | Lucide for Phoenix: `<.icon name="lucide-X">` + resolveIconAttr `lucide-X` (1.4 headline) | ❌ | high | Nothing tests LUCIDE_ICON_FILES or the Elixir branch; no E2E lucide app |
| CLI-CREATE-31 | `--heroicons` → provider heroicons | ✅ | low | icons.test.js:17 |
| CLI-CREATE-32 | Heroicons markup `<.heroicon name="rocket-launch">` (hero- prefix stripped); attr keeps `hero-` | ❌ | medium | E2E only (2 phx apps) |
| CLI-CREATE-33 | `--fluent-ui` → provider fluent-ui | ✅ | low | icons.test.js:22 |
| CLI-CREATE-34 | `--fluent-ui` produces Fluent markup | ❌ | medium | **Not implemented.** resolveIconMarkup/resolveIconAttr have no fluent-ui branch and fall through to FontAwesome `<i class="fa-solid …">`. Docs/help say "Fluent UI icons". |
| CLI-CREATE-35 | `--no-icons` → provider none | ✅ | low | icons.test.js:27 |
| CLI-CREATE-36 | `--no-icons` + provider flag → error (raised before scaffolding) | ✅ | medium | icons.test.js:33,40 assert the message. Unit test only; the phase-1 call site is untested. |
| CLI-CREATE-37 | `--no-icons`: `__ICON:x__` → '' and empty `icon=""` attrs / blank runs stripped | ❌ | medium | stripEmptyIconAttributes untested; E2E only (test-19/20/21) |
| CLI-CREATE-38 | Icon precedence: no-icons > lucide > heroicons > fluent > fa > preset > company > template default > none | ✅ | medium | icons.test.js:47-150 cover each tier |
| CLI-CREATE-39 | Several provider flags (e.g. `--lucide --font-awesome`) → silently picks one | ❌ | low | No error and no test. Only the `--no-icons` conflict is checked. |
| CLI-CREATE-40 | Two-phase icon resolution: with no flag, template default is applied after the recipe loads | ⚠ | medium | The function is asserted (icons.test.js:59). The manager's phase-1 "pending" and phase-2 re-resolve (apps-manager.js:73,215) are untested; this was the registr-smluv bug. |
| CLI-CREATE-41 | Synthetic feature flags `icons`/`font-awesome`/`heroicons`/`lucide` for `if`/`unless` steps | ❌ | medium | apps-manager.js:450-454 untested |
| CLI-CREATE-42 | `--profile-panel` / `--settings-panel` enable features | ✅ | medium | features.test.js:24 (profile-panel via opts). settings-panel only by analogy. |
| CLI-CREATE-43 | profilePanel/settingsPanel/fontAwesome from preset/company/config.create | ❌ | low | toAppSettings untested |
| CLI-CREATE-44 | `--company <id>` loads company profile | ❌ | medium | E2E only (`--company keenmate`) |
| CLI-CREATE-45 | Unknown `--company` / `--preset` id is rejected | ❌ | medium | **Not implemented**: an unknown id gives company/preset = null and is silently ignored; the header still prints the id |
| CLI-CREATE-46 | Workspace lookup: longest prefix, case-insensitive, either slash, string shorthand | ✅ | medium | app-settings.test.js:14-17 deepStrictEqual on both forms |
| CLI-CREATE-47 | Workspace lookup returns null outside every workspace / no workspaces | ✅ | low | app-settings.test.js:19-22 |
| CLI-CREATE-48 | Workspace prefix respects folder boundary (`C:/Git/KMX` ≠ `C:/Git/KM`) | ❌ | low | **Bug**: plain `startsWith`, so a sibling folder with a longer name matches |
| CLI-CREATE-49 | Workspace defaultCompany used when no `--company` (toAppSettings wiring + provenance) | ❌ | medium | Only the lookup function is tested |
| CLI-CREATE-50 | `--preset <name>` reads `config.presets` | ❌ | medium | E2E only (`--preset full/poc`) |
| CLI-CREATE-51 | Wizard-saved presets usable with `--preset` | ❌ | high | **Bug**: the wizard saves to `createPresets`, `presets show/list/delete` read `createPresets`, but `--preset` reads `config.presets` (profiles-commands calls it "legacy"). A saved preset is silently ignored by `create --preset`. |
| CLI-CREATE-52 | preset.features override resolved features | ✅ | medium | features.test.js:66 |
| CLI-CREATE-53 | preset.pages > recipe.defaultPages > `[dashboard]` | ❌ | medium | apps-manager.js:383 |
| CLI-CREATE-54 | `--no-install` skips install and adds `<pm> install` to next steps | 👟 | medium | cli.test.js:189 passes it but has no assertion; cli.test.js:285 passes it but fails before install. (The brief's `--skip-install` does not exist; the flag is `--no-install`.) |
| CLI-CREATE-55 | `--no-build` skips initial build | ❌ | medium | **Dead flag**: no code reads `opts.noBuild` in create (only themes pack). Docs promise it. |
| CLI-CREATE-56 | `--no-makefile` skips Makefile generation | ❌ | medium | **Dead flag**: no code reads `opts.noMakefile`. Docs promise it. |
| CLI-CREATE-57 | `--verbose`/`-v` debug output | ❌ | low | — |
| CLI-CREATE-58 | Unknown flag rejected before scaffold/copy, nothing written, lists supported template flags | ✅ | high | cli.test.js:283-292: exit 1, `/unknown flag\(s\): --profil-panel/`, `/supports: --profile-panel/`, workDir empty |
| CLI-CREATE-59 | Unknown flag rejected on the scaffold-from-scratch path (no --template-path) | ⚠ | medium | cli.test.js:42-53: OR-substring (`unknown flag` \|\| `--bogus-flag`). Uses the real ~/.pureadmin.json (no HOME sandbox), no exit-code check, no no-writes check. |
| CLI-CREATE-60 | Template-declared flags (`cli` string, `cli[]` entries, `cliDisable`) accepted as known | ⚠ | medium | Only the `cli` string form is exercised (cli.test.js:290). Array and `cliDisable` are untested. |
| CLI-CREATE-61 | Flags of other commands (`--offline`, `--output`, `--path`, `--local`, `--dir`, `--version`) rejected for create | ❌ | low | **Gap**: knownOpts = getFlagSpecs() across all commands, so a stray `--offline` passes silently |
| CLI-CREATE-62 | Passthrough flag before the app name (`create --bare my-app`) | ❌ | low | **Bug-prone**: the unknown flag consumes `my-app` as its value, so the wizard runs. A value flag with no value (`--template` last) becomes `true`. |
| CLI-CREATE-63 | `__CREATE_COMMAND__`: reproducible command incl. resolved workspace company + passthrough flags | ⚠ | medium | preparators.test.js:142 asserts only that setCreateCommand copies ctx.createCommand. buildCreateCommand is untested. |
| CLI-CREATE-64 | Template prepare() may override CREATE_COMMAND | ❌ | low | apps-manager.js:227 |
| CLI-CREATE-65 | Default source: download template ZIP, extract, read template.json → recipe + templateDir | ❌ | high | The path every user hits. No test (needs a stub server). |
| CLI-CREATE-66 | ZIP 404 → recipe API fallback | ⚠ | high | The classifier is asserted (http.test.js:35, 404 → true). The getTemplateSource branch is untested. |
| CLI-CREATE-67 | Server unreachable → ZIP → recipe API → bundled recipe | ⚠ | medium | cli.test.js:42 points --server at 127.0.0.1:1 and would fail if ECONNREFUSED were thrown. Nothing asserts that the bundled recipe was used. |
| CLI-CREATE-68 | ZIP 5xx is an error, NOT a fallback (1.4 promise) | ⚠ | high | Only the classifier is tested (http.test.js:41, 500 → false). No test feeds getTemplateSource a 5xx. |
| CLI-CREATE-69 | Broken ZIP is an error, not a fallback | ❌ | medium | Untested. Also **leak**: when extractZip throws, the zip file and partial extract dir in tmp are not removed (cleanup is set only after return). |
| CLI-CREATE-70 | ZIP without template.json → "has no template.json" error, extract dir removed | ❌ | medium | template-sources-provider.js:69-72 untested |
| CLI-CREATE-71 | Recipe API 5xx → error (not bundled) | ❌ | medium | getRecipeFromApiOrBundled untested |
| CLI-CREATE-72 | No recipe anywhere → null recipe → default `npx sv create` scaffold | ❌ | low | — |
| CLI-CREATE-73 | Downloaded template temp folder removed on success and on failure (1.4 promise) | ❌ | medium | createApp finally (apps-manager.js:42-47) untested |
| CLI-CREATE-74 | mergeTemplateManifest: template.json features/pageTypes/name/placeholders/instructions/scaffold win over recipe | 👟 | medium | Runs in cli.test.js:283, but recipe and manifest are the same file there, so a broken merge cannot fail it |
| CLI-CREATE-75 | Helper lookup: template dir first, then bundled templates/<id>/template.helper.js | ⚠ | medium | The bundled fallback is exercised indirectly (cli.test.js:283 would fail with "no helper.prepare()"). Template-dir precedence is untested. |
| CLI-CREATE-76 | Missing prepare() / helper load error → clear error | ❌ | low | loadTemplateHelper errors untested |
| CLI-CREATE-77 | Step template files: template dir → server → bundled (404/unreachable only; 5xx throws) | ❌ | medium | getTemplateFile untested |
| CLI-CREATE-78 | Package manager auto-detect pnpm > bun > npm (README promise) | ❌ | medium | getPackageManager untested |
| CLI-CREATE-79 | Scaffold command: recipe.scaffold.command (substituted) with `--no-install` → `--install <pm>` unless --no-install; default sv create | ❌ | high | Every API-recipe create. Untested. |
| CLI-CREATE-80 | Scaffold fallback command on failure; "Scaffold failed …" when both fail | ❌ | medium | runScaffold untested |
| CLI-CREATE-81 | `__SCAFFOLD_FLAGS__` built from disabled/enabled features | ✅ | medium | features.test.js:75,86,92 exact strings (buildScaffoldFlags). Placeholder wiring: preparators.test.js:134. |
| CLI-CREATE-82 | Install: `<pm> install` then `<pm add> deps` (bun add / pnpm add / npm install) | ❌ | medium | installDependencies untested |
| CLI-CREATE-83 | Default deps (svelte-pure-admin, pure-admin-core @latest); `dependencies:false` or no root package.json skips install | ❌ | medium | apps-manager.js:493-509 |
| CLI-CREATE-84 | Failed install → "App created, but incomplete", `<pm> install` in next steps, exit 1 (1.4 headline) | ❌ | high | No test makes install fail |
| CLI-CREATE-85 | Failed theme install → problem listed, exit 1 | ❌ | high | apps-manager.js:534-540 untested |
| CLI-CREATE-86 | Theme names: unreachable → derived defaults; other errors are reported (1.4 promise) | ❌ | medium | apps-manager.js:357-369 untested |
| CLI-CREATE-87 | Writes pureadmin.json `{themesDir, themes:{id:{}}}` (recipe.themeSetup.themesDir or default) and runs themes install | ❌ | medium | E2E only |
| CLI-CREATE-88 | Next steps: recipe.instructions substituted, `npm run` → `<pm> run`, manual install inserted | ❌ | low | — |
| CLI-CREATE-89 | `substituteVars`: every ctx.placeholders key replaces `__KEY__`; null → '' | ❌ | high | The core of every generated file. Untested in this repo (E2E only). |
| CLI-CREATE-90 | substituteInFiles: only listed extensions + Makefile; skips build dirs | ❌ | medium | — |
| CLI-CREATE-91 | Recipe `create`: template file substituted and written; missing file → warning, continue | ❌ | medium | A missing template file only prints `!` and the run still "succeeds" (not added to problems) |
| CLI-CREATE-92 | With --template-path, non-page `create` steps skipped (files already copied); page steps run | ❌ | medium | apps-manager.js:461-463 |
| CLI-CREATE-93 | Page steps from pages × pageTypes: `{{entity}}`/`{{module}}` route, PAGE_LABEL/ENTITY/MODULE set, then cleared | ❌ | medium | E2E only (preset full) |
| CLI-CREATE-94 | `create-if`: file created only when the feature is on | ❌ | medium | — |
| CLI-CREATE-95 | `json-merge`: deep-merge into existing file, or create it; `data` or `template` source | ⚠ | medium | deepMerge semantics asserted (objects.test.js:7-30). The step itself is untested. |
| CLI-CREATE-96 | `patch`: first-occurrence find/replace; missing target silent unless verbose | ❌ | medium | A template drift makes patches silently no-op |
| CLI-CREATE-97 | `append` / `prepend` (text or template) | ❌ | low | — |
| CLI-CREATE-98 | `delete`: file or directory (recursive) | ❌ | medium | Drives demo-page removal (`unless: demo-pages`) |
| CLI-CREATE-99 | `call`: helper `operations[op](appDir, ...args)` with deep-substituted args | ❌ | medium | — |
| CLI-CREATE-100 | `call` with unknown op → warning only | ❌ | low | Silent at exit-code level |
| CLI-CREATE-101 | `if` / `unless` step gating | ❌ | medium | — |
| CLI-CREATE-102 | Step `path` placeholder substitution (`lib/__APP_ID___web/…`) | ❌ | medium | — |
| CLI-CREATE-103 | resolveFeatures: isRequired, isDefault, opt-in, `--no-X`, cli array, `requires` chain | ✅ | medium | features.test.js:6-63 strictEqual per case |
| CLI-CREATE-104 | `cliDisable` forces a feature off | ❌ | medium | feature-mappers.js:62-69 untested |
| CLI-CREATE-105 | `--no-X` feature with the positive base flag (`opts.ecto` false) | ❌ | low | — |
| CLI-CREATE-106 | Strip HTML `<!-- data-pa="x" -->` blocks of disabled features, keep enabled | ✅ | high | features.test.js:106-131 asserts the disabled block is gone and the enabled one kept |
| CLI-CREATE-107 | Strip JS `// data-pa` and HEEx `<%!-- data-pa --%>` blocks | ❌ | medium | Only the HTML form is tested; HEEx (Phoenix) is E2E only |
| CLI-CREATE-108 | Every block of a disabled point in a file is removed | ❌ | medium | **Bug**: the loop removes only the first block per marker type per file. A second HTML block of the same point survives. |
| CLI-CREATE-109 | Template points use the final flags (requires chain + synthetic icon flags) | ❌ | low | Manager wiring untested |
| CLI-CREATE-110 | helpers.set / derive / setApp* / setCopyright / setLogo / setPackageManager / setDefaultTheme / setScaffoldFlags / setCreateCommand | ✅ | medium | preparators.test.js:38-171 exact values |
| CLI-CREATE-111 | setThemeIds / setThemeOptions / setThemesConfig / setUserDefaults / setSidebarItems (legacy) / prepareLateBound | ⚠ | medium | prepareDefault asserts only a key count ≥ 15 (preparators.test.js:253). The values and the late-bound setters are not asserted. |
| CLI-CREATE-112 | helpers.get* collectors (sidebar, profile, brand, footer, themeOptions, createSummary) | ✅ | medium | preparators.test.js:175-251. getNavbarItems is not tested. |
| CLI-CREATE-113 | setProfiles: README ORG_PROFILE / APP_PROFILE with provenance; describeDemoPages | ❌ | medium | Untested. Also: provenance.defaultVariant is never set, so the "Default variant" row has no source. |
| CLI-CREATE-114 | Deprecated aliases `collect*`, `resolveFA`, `resolveHero` (template contract) | ⚠ | high | preparators.test.js:267-277 asserts identity for 6 collect* + 2 resolve*. `collectNavbarItems` is missing from the assertion. |
| CLI-CREATE-115 | `ctx.themesData` getter/setter alias of `ctx.themes` (template contract, release-notes promise) | ❌ | high | apps-manager.js:136. Nothing reads it in a test; ctx is built only inside buildApp. |
| CLI-CREATE-116 | `helpers.resolveIconAttr` (FA / heroicons / lucide-Svelte / lucide-Elixir / none) | ❌ | high | Public template contract. Entirely untested. |
| CLI-CREATE-117 | ctx contract: prepare(ctx, helpers) then prepareLate after ctx.themes/pages/pageTypes set; operations used by `call` | ❌ | medium | — |
| CLI-CREATE-118 | naming helpers (splitWords, snake/kebab/Pascal/camel/Title, flagToOpt) | ✅ | low | naming.test.js:9-128 |
| CLI-CREATE-119 | Wizard: loads templates/themes, builds opts, saves lastCreate, offers preset save | ❌ | medium | Untested. `.catch(() => ({templates: []}))` also turns a 5xx into "0 templates". Heroicons cannot be picked (only fa/lucide/fluent are mapped). |
| CLI-CREATE-120 | Wizard reports a `create` failure instead of "Done!" (1.4 fix) | ❌ | medium | — |
| CLI-CREATE-121 | `help create` lists `--heroicons`, `--no-icons`, `--default-mode`, `--default-variant` (1.4 promise) | ❌ | low | Data-driven from command-definitions; no help-create assertion |
| CLI-CREATE-122 | "Generated apps are byte-identical to 1.3.4" (release notes) | ❌ | medium | E2E only; no golden-file test here |
| CLI-CREATE-123 | Partially created app dir on a mid-pipeline failure | ❌ | low | Not cleaned (only the temp template is). By design, but undocumented and untested. |

### Top gaps (ranked by risk)
1. **End-to-end create through a stub server (CLI-CREATE-65, 68, 69, 70, 73, 89, 106)**: start an http server in-test that serves a small template ZIP. Run the real binary and assert the files, the substituted `__APP_NAME__`, the removed data-pa block, the absent template.json and a clean tmp. Rerun with the server returning 500 and expect exit 1 and no bundled fallback.
2. **Install/theme failure exit 1 (CLI-CREATE-84, 85)**: stub `installDependencies` to throw, or put a fake `npm` on PATH. Assert "App created, but incomplete", `npm install` in the next steps, and exit 1.
3. **Settings precedence (CLI-CREATE-22, 17-19, 49)**: unit-test `toAppSettings` with flags, preset, company, config.create and a workspace cwd. Assert the values and the provenance strings.
4. **`--preset` ignores wizard-saved presets (CLI-CREATE-51) + unknown preset/company silent (CLI-CREATE-45)**: save a `createPresets.x` in a sandbox HOME and run `create a --preset x`. Assert the preset is applied, or that an unknown name errors.
5. **Icon markup and the template contract (CLI-CREATE-24, 27, 28, 30, 116, 115)**: table-test `resolveIconMarkup` / `resolveIconAttr` for every provider × {svelte, elixir}. Test resolveExtraImports on a fixture file. Assert `ctx.themesData === ctx.themes` through a fixture helper whose prepareLate records it.
6. **`--fluent-ui` emits FontAwesome markup (CLI-CREATE-34)**: assert `resolveIconMarkup('rocket','fluent-ui')` does not contain `fa-`. This fails today, so either implement Fluent markup or drop the flag.
7. **Recipe step actions (CLI-CREATE-91–102)**: call `runRecipeSteps` with a tmp appDir and a fake getTemplateFile, one case per action plus if/unless, page placeholders and unknown op.
8. **data-pa: JS/HEEx markers and repeated blocks (CLI-CREATE-107, 108)**: fixture with two HTML blocks of the same point plus `//` and `<%!-- --%>` markers. The repeated-block case fails today.
9. **Scaffold command build (CLI-CREATE-79, 80)**: stub execSync. Assert the `--no-install` → `--install pnpm` rewrite, the substituted `__APP_ID__`, and the fallback on failure.
10. **Dead/unchecked flags (CLI-CREATE-55, 56, 61, 4)**: assert `--default-mode purple` exits 1. Either implement `--no-build` / `--no-makefile` or remove them. Reject command-foreign flags such as `--offline`.


## Feature matrix — theme consumption (CLI 1.4.0-rc01, branch refactor/bliss-alignment)

Scope: themes-commands.js (router, list/list --local, add, update, install, ci), browse-commands.js, init-commands.js, themes-manager.js, themes-provider.js, theme-folders-provider.js, lock-entry-mappers.js, core-version-provider.js, archives-provider.js (extract side). Read-only review; status from assertions only.

Notes on the harness:
- themes.test.js wraps an *async* `withTempProject` (it `chdir`s into a temp dir). The two config tests at themes.test.js:43 and :76 call it from a sync `it` without returning the promise. An assertion failure surfaces as an unhandled rejection instead of failing that test, and cleanup/chdir races the next test.
- No test stubs the HTTP layer for themes. Every registry path (add, update, install-fresh, ci-download, show/list/search/…) is untested. The only one covered is "server unreachable → exit 1" for `versions`.

| ID | Feature (one line) | Status | Risk | Evidence (test file:line + what it asserts) or gap |
|---|---|---|---|---|
| CLI-THEMES-1 | `themes` with no args prints themes command help | ⚠ | low | cli.test.js:64-67 asserts output contains "list" and "show". These substrings are weak: global usage would also match |
| CLI-THEMES-2 | `themes <sub> --help` shows help, does not run sub | ✅ | medium | cli.test.js:79-100: subcommand help for `publish`, no "uploading". Only `publish` exercised, not add/install/ci |
| CLI-THEMES-3 | `themes help <sub>` (router-level) prints subcommand help | ❌ | low | Router branch themes-commands.js:67-75 with `rest[0]` never runs |
| CLI-THEMES-4 | `help add` resolves to `themes add` help | ✅ | low | cli.test.js:102-107 output includes "themes add" |
| CLI-THEMES-5 | Unknown `themes <word>` falls back to legacy "bare slugs → add" | ❌ | medium | themes-commands.js:115, no test. Hazard: `themes remove audi` (documented in README) tries to add a theme named "remove" |
| CLI-THEMES-6 | `themes list` fetches /api/themes and prints count + name/slug/version/tags | ❌ | low | browse-commands.js:8-24, no HTTP stub |
| CLI-THEMES-7 | `themes list` server unreachable → exit 1 | ❌ | low | Only `versions` is tested for unreachable (CLI-THEMES-17) |
| CLI-THEMES-8 | `themes list --local` lists declared slugs, version, mode, installed/not installed, "(no lock)" tag | ❌ | medium | themes-commands.js:121-159; output never asserted |
| CLI-THEMES-9 | `themes list --local` with no themes prints "No themes configured" hint, exit 0 | ❌ | low | — |
| CLI-THEMES-10 | `themes list --local` with malformed pureadmin.json → `Cannot parse`, exit 1, no stack trace | ✅ | medium | cli.test.js:296-303: status 1, stderr /Cannot parse .*pureadmin\.json/, no "at " frame (real binary) |
| CLI-THEMES-11 | `themes list --local` flags `.pureadmin.json` path entries as "(local override)" | ❌ | low | The layerTag ternary has identical branches (dead logic); untested |
| CLI-THEMES-12 | `themes show <id>` prints details, variants, markdown content, download/detail URLs | ❌ | low | browse-commands.js:26-68, no stub |
| CLI-THEMES-13 | `themes show` without slug → error, exit 1 | ⚠ | low | cli.test.js:311-315: status 1 + /requires a theme slug/. The regex hides that the message says "**info** requires a theme slug" (stale command name) |
| CLI-THEMES-14 | `themes show <unknown>` (404) → error, exit 1 | ❌ | low | — |
| CLI-THEMES-15 | `themes versions <id>` lists versions, marks latest | ❌ | low | — |
| CLI-THEMES-16 | `themes versions` without slug → error, exit 1 | ❌ | low | — |
| CLI-THEMES-17 | `themes versions foo` with unreachable server → exit 1 | ⚠ | medium | cli.test.js:247-250 asserts status 1 only. There is no stderr check, so any crash (e.g. a TypeError) also passes |
| CLI-THEMES-18 | `themes search <q>` prints matches / "No themes found" | ❌ | low | — |
| CLI-THEMES-19 | `themes search` without query → error, exit 1 | ❌ | low | — |
| CLI-THEMES-20 | `themes compatible <core>` uses ?core_version=, prints requirement / "No themes compatible" | ❌ | low | — |
| CLI-THEMES-21 | `themes compatible` without version → error, exit 1 | ❌ | low | — |
| CLI-THEMES-22 | `themes download <id>` saves `pure-admin-theme-<id>-<ver>.zip` | ❌ | low | — |
| CLI-THEMES-23 | `themes download --version` / `--output` honoured | ❌ | low | — |
| CLI-THEMES-24 | `themes download` failure prints "failed" and exits 1 | ❌ | low | — |
| CLI-THEMES-25 | `themes download` without slug → error pointing at add/update, exit 1 | ❌ | low | — |
| CLI-THEMES-26 | `themes init <id> [name]` downloads template, derives display name from id | ❌ | low | init-commands.js:7-10, no test |
| CLI-THEMES-27 | `themes init` uses configured extractor (1.4 promise) | ❌ | medium | CHANGELOG:72, release notes:125. No test reaches extractZip from init |
| CLI-THEMES-28 | `themes init` extraction failure reports fix hint and keeps the ZIP | ❌ | medium | init-commands.js:24-28, untested |
| CLI-THEMES-29 | `themes init` tool download failure → exit 1 | ❌ | low | — |
| CLI-THEMES-30 | `themes init` without id → error, exit 1 | ❌ | low | — |
| CLI-THEMES-31 | `themes add <id>` resolves the core-compatible release (getThemeRelease with core_version) | ❌ | high | 1.4 fix (CHANGELOG:90). No HTTP stub; never run |
| CLI-THEMES-32 | `themes add` downloads exactly the version it locks (not absolute latest) | ❌ | high | 1.4 headline fix. installRemoteTheme(slug, release.version) is untested, so a regression would go unnoticed |
| CLI-THEMES-33 | `themes add` writes declaration `{}` to pureadmin.json and lock entry {version, content_sha, fetched_at, source:'remote'} | ❌ | high | themes-commands.js:219-220, untested |
| CLI-THEMES-34 | `themes add --offline` writes `{ offline: true }` declaration | ❌ | low | — |
| CLI-THEMES-35 | `themes add --dir/--themes-dir` sets themesDir in pureadmin.json and target dir | ❌ | low | — |
| CLI-THEMES-36 | `themes add a b` partial failure: successes saved, then error listing failures | ❌ | high | themes-commands.js:226-231, untested |
| CLI-THEMES-37 | `themes add` for a theme it couldn't add exits 1 (1.4 promise) | ❌ | high | Release notes:77, CHANGELOG:92. No binary test; the throw site is never reached |
| CLI-THEMES-38 | `themes add` with no slug → usage error, exit 1 | ❌ | low | — |
| CLI-THEMES-39 | `themes add` prints detected core version / "not detected — absolute latest" | ❌ | low | getCoreVersionAndReport, untested |
| CLI-THEMES-40 | `themes add --path <dir>` (default) writes `{path}` to .pureadmin.json | ✅ | high | themes.test.js:137-138: local.themes.audi.path === './fake-theme' |
| CLI-THEMES-41 | `themes add --path` (default) leaves pureadmin.lock.json byte-identical | ✅ | high | themes.test.js:129-134: strictEqual lockAfter/lockBefore |
| CLI-THEMES-42 | `themes add --path` (default) writes no version into the override | ✅ | medium | themes.test.js:140 |
| CLI-THEMES-43 | `themes add --path` actually copies the theme files into themesDir/<slug> | 👟 | medium | Runs in themes.test.js:123, but nothing asserts on the static/themes/audi contents |
| CLI-THEMES-44 | `themes add --path --shared` writes `{path}` to pureadmin.json and lock {source:path, version from theme.json} | ✅ | medium | themes.test.js:164-166 |
| CLI-THEMES-45 | `--shared` flag is defined and documented | ❌ | medium | Not in command-definitions.js (passes through as an unknown flag), not in help/README. `--shared audi --path x` swallows the slug as the flag value |
| CLI-THEMES-46 | `themes add --path` with >1 slug → error | ❌ | low | themes-commands.js:170-172 |
| CLI-THEMES-47 | `themes add --path` nonexistent path → "Path does not exist", exit 1 | ❌ | medium | CHANGELOG:93 promises exit 1; untested |
| CLI-THEMES-48 | `themes add --path` dir without theme.json → error, exit 1 | ❌ | medium | CHANGELOG:93 |
| CLI-THEMES-49 | `themes add --path` theme.json without id → error | ❌ | low | — |
| CLI-THEMES-50 | `themes add <slug> --path` slug mismatch → error, exit 1 | ❌ | medium | CHANGELOG:93 |
| CLI-THEMES-51 | `themes add --path` malformed theme.json → Cannot parse, exit 1 | ❌ | low | — |
| CLI-THEMES-52 | `themes add --path --offline` (no --shared) writes offline into pureadmin.json | ❌ | medium | Untested. It also creates a base declaration for a personal-only theme, so `ci` then fails with "not in lock" and `install` resolves it from the registry |
| CLI-THEMES-53 | `themes install` with no declarations prints hint, returns failed=0, exit 0 | ❌ | low | — |
| CLI-THEMES-54 | `themes install` valid registry lock → downloads exactly the locked version, lock untouched | ❌ | high | themes-manager.js:197-207, no stub. This is the core path of every fresh clone |
| CLI-THEMES-55 | `themes install` declared theme missing from lock → resolves with core_version, downloads, writes lock entry | ❌ | high | themes-manager.js:211-249, untested |
| CLI-THEMES-56 | `themes install` heals a leaked path-source lock entry for a registry declaration | ❌ | medium | 1.3.1 promise; untested (only the override-on-valid-lock case is tested) |
| CLI-THEMES-57 | `themes install` .pureadmin.json override on valid registry lock: files from path, lock byte-identical | ✅ | high | themes.test.js:203-214: lock unchanged + installed theme.scss content |
| CLI-THEMES-58 | `themes install` override + no lock entry: resolves from registry into lock, files from path | ❌ | medium | themes-manager.js:229-238 |
| CLI-THEMES-59 | `themes install` local-only (.pureadmin.json-only) theme copied, never locked | ❌ | high | Central invariant for local-only themes; untested |
| CLI-THEMES-60 | `themes install` base `path` theme: copies, writes lock {source:path, version} only when changed | ❌ | medium | themes-manager.js:128-144 |
| CLI-THEMES-61 | `themes install` base path + personal override: files from override, lock keeps base path | ❌ | medium | themes-manager.js:150-174 |
| CLI-THEMES-62 | `themes install` prunes lock entries not declared in pureadmin.json | ❌ | medium | themes-manager.js:252-260 |
| CLI-THEMES-63 | `themes install` writes the lock only when something was resolved/healed/pruned | ⚠ | medium | The negative case (nothing to write) is covered by themes.test.js:204; the cases that should write are untested |
| CLI-THEMES-64 | `themes install` with any failure → "N theme(s) failed to install", exit 1 | ❌ | high | Router themes-commands.js:98-102. No binary test with a failing theme (e.g. unreachable server + no lock) |
| CLI-THEMES-65 | `themes install` announces core version only when something resolves fresh | ❌ | low | — |
| CLI-THEMES-66 | `create` runs installThemes on the new app; theme failure → problem + exit 1 | ❌ | medium | apps-manager.js:541-546 (apps area, but shares the manager) |
| CLI-THEMES-67 | `themes update` bumps each base-declared registry theme to latest core-compatible | ❌ | high | themes-commands.js:420-465, no stub |
| CLI-THEMES-68 | `themes update` skips download when content_sha unchanged | ❌ | medium | — |
| CLI-THEMES-69 | `themes update` never writes pureadmin.json / .pureadmin.json | ❌ | high | README:140 promise. config.test.js:99-113 only tests saveBaseConfig, not update |
| CLI-THEMES-70 | `themes update` with personal override: lock updated, disk download skipped | ❌ | medium | — |
| CLI-THEMES-71 | `themes update` base path theme: re-reads manifest, re-copies, locks path version | ❌ | medium | — |
| CLI-THEMES-72 | `themes update` prunes undeclared lock entries | ❌ | medium | — |
| CLI-THEMES-73 | `themes update` with only .pureadmin.json themes prints "not updated" note | ❌ | low | — |
| CLI-THEMES-74 | `themes update` any failure → exit 1 (lock still saved for successes) | ❌ | high | Router :93-97, untested |
| CLI-THEMES-75 | `themes ci` with no declarations → hint, exit 0 | ❌ | low | — |
| CLI-THEMES-76 | `themes ci` lock missing / declared theme not in lock → fails before any work, hint to run `install`, exit 1 | ❌ | high | themes-commands.js:513-520. This is the CI gate, and no test feeds it an out-of-sync lock |
| CLI-THEMES-77 | `themes ci` lock entry without version treated as missing | ❌ | medium | — |
| CLI-THEMES-78 | `themes ci` downloads exactly the locked versions | ❌ | high | — |
| CLI-THEMES-79 | `themes ci` ignores .pureadmin.json overrides | ❌ | medium | — |
| CLI-THEMES-80 | `themes ci` path-source lock entry: re-copies, prints CI hint on failure | ❌ | low | — |
| CLI-THEMES-81 | `themes ci` writes nothing | ❌ | high | README table promise; untested |
| CLI-THEMES-82 | `themes ci` any download failure → exit 1 | ❌ | high | Router :103-107 |
| CLI-THEMES-83 | `themes ci` fails on lock entries not declared / content_sha mismatch ("exactly cover", "out of sync") | ❌ | medium | Not implemented: extra lock entries are silently ignored, and content_sha is never checked against the downloaded ZIP |
| CLI-THEMES-84 | Malformed pureadmin.lock.json → Cannot parse, exit 1 (install/ci/update) | ⚠ | high | The getOptionalJsonFile throw is covered generically by config.test.js:177-185 (on pureadmin.json). No test runs install/ci with a bad lockfile |
| CLI-THEMES-85 | `{ offline: true }` declaration changes install behaviour (airgapped) | ❌ | medium | Not implemented: install/ci/update download regardless; `offline` is only a label in list --local |
| CLI-THEMES-86 | getProjectConfig: legacy inline version in .pureadmin.json not hoisted to lock | ⚠ | high | themes.test.js:43-74 asserts it, but the promise isn't returned from `it` (a failure becomes an unhandled rejection) |
| CLI-THEMES-87 | getProjectConfig: legacy inline version in pureadmin.json hoisted to lock as remote | ⚠ | medium | themes.test.js:76-93, same not-awaited caveat |
| CLI-THEMES-88 | Lockfile carries `_format: 1`, sorted by slug | ✅ | medium | config.test.js:138, :153-173 |
| CLI-THEMES-89 | String theme entry in .pureadmin.json promoted to {path} | ✅ | medium | config.test.js:66-92 |
| CLI-THEMES-90 | toLockEntry shape {version, content_sha, fetched_at ISO, source} | ⚠ | medium | Only indirect, via add --shared (themes.test.js:165-166: version, source). content_sha/fetched_at never asserted |
| CLI-THEMES-91 | getThemeRelease: `?core_version=` URL, maps latest→version, content_sha→contentSha | ❌ | high | themes-provider.js:18-27. A pure mapping, easy to unit-test with a fetchJson stub |
| CLI-THEMES-92 | getThemeRelease throws "API returned no theme entry" on empty response | ❌ | medium | — |
| CLI-THEMES-93 | downloadThemeZip uses `?version=` when given | ❌ | high | The "download what you lock" contract lives here; untested |
| CLI-THEMES-94 | installRemoteTheme replaces existing theme folder, removes the ZIP | ❌ | medium | themes-manager.js:22-30 |
| CLI-THEMES-95 | copyLocalTheme: missing source → "path does not exist" | ❌ | medium | theme-folders-provider.js:16-18 |
| CLI-THEMES-96 | copyLocalTheme replaces folder, skips .git/node_modules, returns manifest version or previous | ⚠ | medium | Copy content via themes.test.js:212-214; exclusion via files.test.js:34-44 (copyDirSync). Return value and removal of old files untested |
| CLI-THEMES-97 | getCoreVersion: node_modules resolved version wins over declared | ✅ | high | core-version.test.js:260-269 |
| CLI-THEMES-98 | getCoreVersion: deps → devDeps → peerDeps order | ⚠ | medium | Each tested alone (:271-295); precedence when two are present not tested |
| CLI-THEMES-99 | getCoreVersion: assets/package.json (Phoenix) probed; root wins | ✅ | medium | core-version.test.js:297-305, :342-351 |
| CLI-THEMES-100 | getCoreVersion: not declared / non-version specifier / empty → version null + reason | ✅ | medium | core-version.test.js:307-340 |
| CLI-THEMES-101 | getCoreVersion: malformed package.json → `Cannot parse`, command exits 1 (1.4 promise) | ❌ | medium | CHANGELOG:64-66, release notes:81; no test. Code comments ("never throws", "failure is non-fatal") are now wrong |
| CLI-THEMES-102 | stripRangePrefix cases | ✅ | medium | core-version.test.js:241-257 |
| CLI-THEMES-103 | setExtractor validates name, lists valid ones | ✅ | low | files.test.js:56-58 |
| CLI-THEMES-104 | setExtractor actually selects the extractor (incl. 7z alias) | ⚠ | low | files.test.js:49-54 only checks doesNotThrow, so a setter that does nothing passes |
| CLI-THEMES-105 | Invalid `extractor` in config → usage error, exit 1 | ❌ | low | cli.js:181-182 |
| CLI-THEMES-106 | extractZip auto: unzip then tar, else "Could not extract ZIP — install unzip or tar…" | ❌ | medium | archives-provider.js:29-37. No test extracts any ZIP |
| CLI-THEMES-107 | extractZip configured extractor failure → "Extractor X failed — is it installed and on PATH?" | ❌ | medium | — |
| CLI-THEMES-108 | --json output for themes commands | n/a | — | No --json flag exists for any themes command |

### Top gaps (ranked by risk)

1. **`themes ci` gate (CLI-THEMES-76/81/82).** Run the binary in a sandbox with pureadmin.json `{themes:{audi:{}}}` and no lock (and with a lock missing audi). Assert status 1, stderr names `audi` and `themes install`, and no files are written.
2. **`themes add`: locked version = downloaded version, exit 1 on failure (CLI-THEMES-31/32/33/36/37).** Stub http-provider `fetchJson`/`downloadFile` to return `{theme:{latest:'2.1.0',content_sha:'x'}}` and record the download URL. Assert the URL has `?version=2.1.0` and the lock has 2.1.0 + sha. Assert a second slug that 404s makes `add` reject with "1 of 2" while the first is still saved. Add one binary test: `themes add nope` with an unreachable server → status 1.
3. **`themes install` registry paths (CLI-THEMES-54/55/62/64).** Same stub, four cases:
   - (a) valid lock → download URL uses the locked version, lock byte-identical;
   - (b) missing entry → `core_version` query sent, lock written;
   - (c) undeclared lock entry is pruned;
   - (d) binary: declared theme + unreachable server → status 1.
4. **`themes update` (CLI-THEMES-67/69/74).** With a stubbed API, assert pureadmin.json and .pureadmin.json are byte-identical after update, the lock is bumped, and an unchanged sha means no download.
5. **themes-provider unit tests (CLI-THEMES-91/93).** Stub fetchJson/downloadFile. Assert `getThemeRelease('a','2.5.0')` hits `/api/themes/a?core_version=2.5.0` and maps the fields, and `downloadThemeZip('a','1.0.0',p)` hits `/download?version=1.0.0`.
6. **Local-only override never locked (CLI-THEMES-59).** A .pureadmin.json-only path theme + install → files copied, lock has no entry.
7. **Malformed lockfile / package.json (CLI-THEMES-84/101).** Run binary `themes ci` with a bad lock, and `themes install` with a bad package.json and a declared-but-unlocked theme. Both → status 1, `Cannot parse`.
8. **`themes add --path` error exits (CLI-THEMES-47/48/50).** Binary tests for missing path, missing theme.json and slug mismatch → status 1 with the message.
9. **Extraction (CLI-THEMES-106/107, 27/28).** Extract a tiny ZIP made with createZip. Set a valid extractor name on an empty PATH and assert the "is it installed" message.
10. **Fix the test harness.** Make themes.test.js:43/:76 `async` and `await withTempProject(...)`.


## Feature test-coverage matrix: theme + template authoring and publishing

Scope: themes build/pack/publish/validate/lint, theme-css-checks, asset-manifest-checks, sass-provider, templates show/validate/pack/publish, template checksums, publish-packages, uploads-provider, archives-provider (zip side), related docs.
Tests read: test/theme-packaging.test.js, test/theme-validate.test.js, test/uploads.test.js, test/version-check.test.js, test/cli.test.js, test/files.test.js, test/hashing.test.js.

| ID | Feature (one line) | Status | Risk | Evidence (test file:line + what it asserts) or gap |
|---|---|---|---|---|
| CLI-AUTHOR-1 | `themes build` (workspace): missing SCSS file -> reported + build throws "Build failed for N of M" | ✅ | high | theme-packaging.test.js:22 `assert.rejects(... /Build failed for 1 of 1 theme\(s\): broken/)` (in-process, via build-commands) |
| CLI-AUTHOR-2 | `themes build` (workspace): sass compile error -> "failed", stderr shown, build throws | ❌ | high | Only the missing-SCSS branch is tested; the compileScss catch (theme-packaging-manager.js:124-128) never runs in a test. A regression that swallows sass errors would pass. |
| CLI-AUTHOR-3 | `themes build` (workspace): success compiles dist/<id>.css and reports "Built N theme(s)" | ❌ | medium | No test compiles any SCSS (no sass run in tests). |
| CLI-AUTHOR-4 | `themes build` single-theme mode (theme.json in cwd): uses exports.scss, streams sass output, throws on failure | ❌ | medium | Single-package branch (lines 79-95) never reached; also no SCSS-exists check there (raw execSync error). |
| CLI-AUTHOR-5 | `themes build` with `node_modules` present adds `--load-path` | ❌ | low | sass-provider.js untested entirely. |
| CLI-AUTHOR-6 | `themes build`/`pack`/`lint` with unknown theme name fails up front ("Theme \"x\" not found") | ⚠ | low | Shared getWorkspaceTargets asserted only via `themes validate nope` (cli.test.js:317-322); build/pack/lint paths not exercised. |
| CLI-AUTHOR-7 | Build failure exits 1 from the real binary | ❌ | high | Only in-process `assert.rejects`; no spawn of `themes build` checking status 1. |
| CLI-AUTHOR-8 | `themes pack` runs build first and stops on build failure (no stale CSS packed) | ❌ | high | Pack test uses `{ noBuild: true }` (theme-packaging.test.js:46). Nothing proves pack calls build or propagates its throw; deleting `await buildThemes` would pass. |
| CLI-AUTHOR-9 | `themes pack --no-build` skips build | 👟 | low | Used in theme-packaging.test.js:46; skip is only incidentally implied by the error-message regex, not asserted. |
| CLI-AUTHOR-10 | `themes pack`: no CSS -> theme failed, pack throws "Pack failed for N of M" | ✅ | high | theme-packaging.test.js:46 rejects /Pack failed for 1 of 1 theme\(s\): nocss/ |
| CLI-AUTHOR-11 | `themes pack`: missing theme.json in a target -> failure | ❌ | low | Not tested. |
| CLI-AUTHOR-12 | `themes pack`: CSS url() to file not declared in theme.json -> error, pack fails | ❌ | high | Pack-time asset audit (theme-packaging-manager.js:272-279) never given bad input (the "NATO bug"). |
| CLI-AUTHOR-13 | `themes pack`: theme.json declares file missing on disk -> error, pack fails | ❌ | medium | Not tested. |
| CLI-AUTHOR-14 | `themes pack`: orphan files in assets/ -> warning only, still packs | ❌ | low | Not tested. |
| CLI-AUTHOR-15 | `themes pack`: undeclared JS asset -> error, pack fails | ❌ | low | Not tested; `.js` is not in ALLOWED_EXTS, so this branch looks unreachable (dead check). |
| CLI-AUTHOR-16 | `themes pack`: undeclared external domains -> warning; external_domains merged into manifest | ❌ | low | Not tested. |
| CLI-AUTHOR-17 | `themes pack`: url() rewriting to `../assets/...` for bundled assets | ❌ | medium | Not tested; a broken rewrite ships 404ing fonts. |
| CLI-AUTHOR-18 | `themes pack`: ZIP layout (theme.json, css/<id>.css, scss/<id>.scss, preview/, assets, README.md) and name `pure-admin-theme-<id>-<ver>.zip` | ❌ | high | No test produces a ZIP successfully; layout/name unasserted. |
| CLI-AUTHOR-19 | `themes pack`: enriched theme.json (manifestVersion 1.0, exports/colorVariants paths rewritten to css/, $schema removed) | ❌ | medium | Not tested. |
| CLI-AUTHOR-20 | `themes pack`: checksums (css, scss, assets, files, metadata, content_sha) match server verifier | ❌ | high | No test of checksum payload; server-contract drift only shows on publish. |
| CLI-AUTHOR-21 | `themes pack --output <dir>` writes ZIPs there | ❌ | low | Not tested. |
| CLI-AUTHOR-22 | `themes pack` returns [{id, version, zipPath}] consumed by publish | ❌ | medium | Return value never asserted. |
| CLI-AUTHOR-23 | `themes pack` with no themes found -> message, returns [] (exit 0) | ❌ | low | Not tested (inconsistent with `templates pack`, which throws). |
| CLI-AUTHOR-24 | `themes publish`: missing API key fails before packing | ❌ | medium | getApiKey error path untested anywhere. |
| CLI-AUTHOR-25 | `themes publish`: pack failure stops upload | ❌ | high | publish-commands never run in a test; relies on CLI-AUTHOR-10 throw only. |
| CLI-AUTHOR-26 | `themes publish` uploads to `<base>/api/themes/upload` with field `theme` | ❌ | medium | Not tested. |
| CLI-AUTHOR-27 | `themes publish --no-build` honoured | ❌ | low | Not tested. |
| CLI-AUTHOR-28 | `themes publish --help` shows help and does not publish | ✅ | high | cli.test.js:79-88 asserts help text and no "uploading" (real binary). |
| CLI-AUTHOR-29 | API key precedence: `--api-key` > target apiKey > env > top-level config | ❌ | medium | Not tested; README order differs from code (see Wrong docs). |
| CLI-AUTHOR-30 | publishPackages: 200 + JSON `status:"unchanged"` -> counted unchanged | ❌ | medium | publish-packages.js has no test. |
| CLI-AUTHOR-31 | publishPackages: 200 + JSON -> "updated" | ❌ | medium | Not tested. |
| CLI-AUTHOR-32 | publishPackages: 200 with unreadable body is a failure, not "updated" | ❌ | high | CHANGELOG/release-notes promise; no test. |
| CLI-AUTHOR-33 | publishPackages: non-200 shows `failed (HTTP <status>)` | ❌ | medium | Promised in CHANGELOG; not tested. |
| CLI-AUTHOR-34 | publishPackages: 426 prints server message + upgrade command, counts failed | ⚠ | medium | Only parseCurlIncluded parses a 426 (version-check.test.js:97-106); publish branch never runs. |
| CLI-AUTHOR-35 | publishPackages: any failed upload -> throws "N upload(s) failed" (exit 1) | ❌ | high | The CI gate for publish; untested. |
| CLI-AUTHOR-36 | publishPackages: ZIP missing -> failed | ❌ | low | Not tested. |
| CLI-AUTHOR-37 | publishPackages: curl error is a per-upload failure, message shown without --verbose | ❌ | medium | Not tested. |
| CLI-AUTHOR-38 | publishPackages: serverTooOld rethrown (aborts remaining uploads) | ⚠ | medium | recordResponse throws serverTooOld (version-check.test.js:49-66) but the rethrow in the publish loop is untested. |
| CLI-AUTHOR-39 | uploadFile: curl failure error excludes API key, includes exit code | ✅ | high | uploads.test.js:15-19 asserts /curl exited with code/ and message lacks 'SECRET-KEY-123'. |
| CLI-AUTHOR-40 | uploadFile: sends Authorization + X-Pureadmin-Cli-Version headers, multipart field | ❌ | medium | Command construction not asserted. |
| CLI-AUTHOR-41 | uploadFile: response headers passed to onResponseHeaders handler | ❌ | low | setResponseHeadersHandler never exercised. |
| CLI-AUTHOR-42 | parseCurlIncluded: status/headers/body, CRLF+LF, garbled -> status 0 | ✅ | medium | version-check.test.js:83-120, four cases with strictEqual. Gap: `HTTP/1.1 100 Continue` preamble (curl -F can emit it) would parse as status 100; untested, possibly a real bug. |
| CLI-AUTHOR-43 | validate: theme.json not matching $schema -> error (ajv) | ✅ | high | theme-validate.test.js:89-92 status 'fail', detail mentions `name`. |
| CLI-AUTHOR-44 | validate: pack-added manifestVersion/checksums not reported as schema errors | ✅ | medium | theme-validate.test.js:93 doesNotMatch /manifestVersion/ (`checksums` not covered). |
| CLI-AUTHOR-45 | validate: matching schema -> pass | ✅ | low | theme-validate.test.js:95-96. |
| CLI-AUTHOR-46 | validate: $schema file not found -> warning | ❌ | low | Not tested. |
| CLI-AUTHOR-47 | validate: http(s) $schema skipped | ❌ | low | Not tested. |
| CLI-AUTHOR-48 | validate: required `--pc-primary-color` / `--pc-primary-color-hover` missing -> error | ❌ | high | Headline 1.4 change; required-variable list unasserted. theme-validate.test.js:100 passes CSS lacking them but never checks. Reverting to `--pc-accent` passes all tests. |
| CLI-AUTHOR-49 | validate: other required tokens (border-radius x3, text-color-1/2, main-bg, page-bg, border-color, --pa-btn-secondary-outline-color) | ❌ | medium | Not asserted. |
| CLI-AUTHOR-50 | validate: all `--pc-palette-{1-9}` missing -> error | ❌ | high | Not tested; reverting to `--pc-color-N` passes. |
| CLI-AUTHOR-51 | validate: some palette slots missing -> warning listing slots | ❌ | medium | Not tested. |
| CLI-AUTHOR-52 | check: raw Sass (`$var`, `#{}`) in custom property -> error | ✅ | high | theme-validate.test.js:47-53 (2 leftovers, first `--pa-bad: $ci-gold`; `content: "$fine"` ignored); error severity at :100-103. |
| CLI-AUTHOR-53 | check: missing mode class (modeCssClass) | ✅ | high | theme-validate.test.js:55-69 deepStrictEqual incl. `.pc-mode-dark` absent while `.pc-mode-darker` exists. |
| CLI-AUTHOR-54 | check: missing variant class (variantCssClass, `.pa-color-*`) | ✅ | high | Same test: `.pa-color-blue (variant "blue")`. |
| CLI-AUTHOR-55 | missing mode/variant class reported as an error by validate | ❌ | medium | checkThemePackage severity for missingClasses unasserted (only the checkThemeCss list). |
| CLI-AUTHOR-56 | check: token read with no fallback, never defined -> warning | ✅ | medium | theme-validate.test.js:25-29 (fallback ref ignored), warn severity :100-103. Only `--pc-` exercised; `--pa-`/`--base-` and non-framework tokens (should be ignored) not given. |
| CLI-AUTHOR-57 | check: definition only in `@media print` doesn't count | ✅ | low | theme-validate.test.js:31-37 broken + fixed input. |
| CLI-AUTHOR-58 | check: dead override (`--pc-`/`--pa-` set in SCSS, never read); `--base-` and `//` comments excluded | ✅ | medium | theme-validate.test.js:39-45 deepStrictEqual. Warning severity in validate not asserted. |
| CLI-AUTHOR-59 | check: fonts.files family without @font-face | ✅ | medium | theme-validate.test.js:71-77. Warning severity in validate not asserted. |
| CLI-AUTHOR-60 | asset check: CSS url() to undeclared file -> validate error | ❌ | high | checkAssetManifest never given an undeclared ref; only the clean pass path runs (👟 at theme-validate.test.js:100). |
| CLI-AUTHOR-61 | asset check: declared file missing on disk -> validate error | ❌ | medium | Not tested. |
| CLI-AUTHOR-62 | asset check: orphan file in assets/ -> warning | ❌ | low | Not tested. |
| CLI-AUTHOR-63 | asset ref parsing: data:/http(s) skipped, `../`, query/hash stripped | ❌ | low | parseCssAssetRefs/getDeclaredAssets exported but untested. |
| CLI-AUTHOR-64 | `themes validate` command: any error -> throws "Validation failed: N error(s)" -> exit 1 | ❌ | high | Only checkThemePackage tested in-process; the command's throw and exit code never tested (the CI gate). |
| CLI-AUTHOR-65 | `themes validate`: dist/<id>.css missing -> counted error | ❌ | medium | Not tested. |
| CLI-AUTHOR-66 | `themes validate`: malformed theme.json -> `Cannot parse <file>` | ❌ | low | Uses raw JSON.parse (validate-commands.js:427): promised message not produced (see Wrong docs). |
| CLI-AUTHOR-67 | `themes validate nope` -> "Theme \"nope\" not found", exit 1 | ✅ | low | cli.test.js:317-322 status 1 + stderr match (real binary). |
| CLI-AUTHOR-68 | lint: outline button contrast vs `--pc-page-bg` (<3 / <4.5 warn) | ❌ | low | lint-commands.js has zero tests; lintThemeCss exported but unused by tests. |
| CLI-AUTHOR-69 | lint: filled button text contrast, primary reads `--pc-primary-color` | ❌ | medium | 1.4 rename promise; untested. |
| CLI-AUTHOR-70 | lint: `--pc-palette-N` outline + `--pc-on-palette-N-text-color` filled contrast | ❌ | medium | 1.4 promise; untested. |
| CLI-AUTHOR-71 | lint: colour variants split on `.pa-color-*` (not `.pc-color-*`) | ❌ | medium | splitCssModes untested; its regex `[a-z]+` also truncates hyphenated/digit variant ids. |
| CLI-AUTHOR-72 | lint: command palette text/key/highlight contrast | ❌ | low | Untested. |
| CLI-AUTHOR-73 | lint: hardcoded border-radius warning (with allow-list) | ❌ | low | Untested. |
| CLI-AUTHOR-74 | lint: never fails (exit 0); missing CSS skipped with message | ❌ | low | Untested; missing theme.json gives raw ENOENT. |
| CLI-AUTHOR-75 | contrastRatio (color-helpers) correctness | ❌ | low | No test for color-helpers. |
| CLI-AUTHOR-76 | `templates show <id>`: renders metadata + markdown | ❌ | low | Not tested. |
| CLI-AUTHOR-77 | `templates show` without id -> error, exit 1 | ❌ | low | Only `themes show` tested (cli.test.js:311-315). |
| CLI-AUTHOR-78 | `templates list`: unreachable server prints notice | ❌ | low | Not tested; swallows every error and exits 0 (contrary to "failures exit 1"). |
| CLI-AUTHOR-79 | `templates bogus` -> "Unknown templates subcommand", exit 1 | ✅ | low | cli.test.js:305-309. |
| CLI-AUTHOR-80 | `templates validate`: missing id/name/version -> error | ❌ | medium | templates validate wholly untested. |
| CLI-AUTHOR-81 | `templates validate`: no template/ dir -> error; no helper -> warning | ❌ | low | Not tested. |
| CLI-AUTHOR-82 | `templates validate`: declared checksum file missing on disk -> error | ❌ | medium | Not tested. |
| CLI-AUTHOR-83 | `templates validate`: stale checksums / files not in manifest / stale metadata -> warnings | ❌ | low | Not tested. |
| CLI-AUTHOR-84 | `templates validate`: errors -> throw "Validation failed" (exit 1) | ❌ | medium | Not tested. |
| CLI-AUTHOR-85 | template checksums: files/pages/helper/metadata/summary shape matching server verifier | ❌ | high | computeTemplateChecksums untested; drift = server rejects every template upload. |
| CLI-AUTHOR-86 | template file walk: files only, no directory entries, posix paths | ✅ | medium | files.test.js:71-84 for getFiles (used by getFileHashes and template ZIP). |
| CLI-AUTHOR-87 | `templates pack`: ZIP `<id>-<ver>.zip` with fresh checksums, helper, template/, pages/, $schema stripped | ❌ | high | packTemplates untested. |
| CLI-AUTHOR-88 | `templates pack`: error always shown and pack throws (publish stops) | ❌ | high | CHANGELOG fix; untested. |
| CLI-AUTHOR-89 | `templates pack`: no templates -> throws; dir without template.json skipped | ❌ | low | Not tested. |
| CLI-AUTHOR-90 | `templates pack`/`publish` unknown name fails up front | ❌ | low | Not tested for templates. |
| CLI-AUTHOR-91 | `templates publish`: missing API key fails fast; uploads to /api/templates/upload field `template` | ❌ | medium | Not tested. |
| CLI-AUTHOR-92 | createZip: writes zip, resolves on close, rejects on error | ❌ | medium | archives-provider createZip untested (only setExtractor, files.test.js:48-65). |
| CLI-AUTHOR-93 | createZip: archiver fallback to project node_modules / clear install error | ❌ | low | Not tested. |
| CLI-AUTHOR-94 | sha256String / sha256File (used in every checksum) | ✅ | medium | hashing.test.js:7-27 prefix, determinism, distinct inputs. |

### Top gaps (ranked by risk)

1. **Required tokens / palette in `themes validate` (CLI-AUTHOR-48/50)**: the headline 1.4 rename is unasserted. Test: `checkThemePackage('', dir, theme).errors` includes `--pc-primary-color missing` and `--pc-palette-{1-9} none defined`; with all tokens defined, no such errors; CSS with only `--pc-accent` still fails.
2. **`themes validate` exit code (CLI-AUTHOR-64)**: CI gate. Test: spawn the binary in a sandbox with theme.json + dist/t.css containing `--pa-bad: $x;`; assert status 1 and stderr /Validation failed/.
3. **publishPackages result handling (CLI-AUTHOR-32/33/35)**: stub uploadFile (or a tiny local http server) returning 200 `<html>`, 500, 200 `{"status":"unchanged"}`; assert rejects /1 upload\(s\) failed/... and output has `failed (unreadable response)`, `failed (HTTP 500)`, `unchanged`.
4. **Pack runs build and stops on build failure (CLI-AUTHOR-8/25)**: workspace theme with stale `dist/t.css` and broken/missing SCSS; `pack([], {})` rejects /Build failed/ and no ZIP exists in dist.
5. **Asset audit given bad input (CLI-AUTHOR-12/60)**: CSS `url(../assets/fonts/x.woff2)` with no fonts.files entry; assert `checkAssetManifest(...).undeclaredRefs` equals `['assets/fonts/x.woff2']`, validate errors include it, and pack rejects.
6. **Template checksums contract (CLI-AUTHOR-85)**: fixture template dir; assert computeTemplateChecksums against a golden object shared with pure-admin-io's verifier.
7. **Theme pack ZIP + checksums (CLI-AUTHOR-18/20)**: pack a fixture with `--no-build` and precompiled CSS; list ZIP entries and recompute content_sha.
8. **`templates pack` failure stops publish (CLI-AUTHOR-88)**, **templates validate missing-on-disk -> exit 1 (CLI-AUTHOR-82/84)**.
9. **sass compile failure (CLI-AUTHOR-2)**: SCSS with a syntax error (or stubbed compileScss throwing with `stderr`); assert build rejects and stderr is reported.
10. **lint 2.0 names (CLI-AUTHOR-69/70/71)**: `lintThemeCss(':root{--pc-page-bg:#fff;--pc-palette-1:#ffff00;--pc-on-palette-1-text-color:#fff}')` warns on both palette checks; `.pa-color-blue{...}` yields a `blue` mode.
11. **parseCurlIncluded with a `HTTP/1.1 100 Continue` preamble (CLI-AUTHOR-42)**: assert status 200; current code likely returns 100, so publish would report `failed (HTTP 100)`.
12. **API key order + missing key fails before pack (CLI-AUTHOR-24/29)**.


## Feature test-coverage matrix: configuration, profiles/presets, shared providers and helpers

Scope: `lib/shared/providers/config-provider.js`, `lib/features/profiles/profiles-commands.js`, `lib/shared/providers/workspaces-provider.js`, `lib/shared/providers/files-provider.js`, `lib/shared/helpers/*`, `lib/shared/constants.js`, the config paths in `lib/cli.js`, README config sections, `docs/config-architecture.md`, CHANGELOG / release-notes 1.4.0-rc01.

Test files read: `test/config.test.js`, `test/cli.test.js`, `test/themes.test.js`, `test/files.test.js`, `test/formatting.test.js`, `test/hashing.test.js`, `test/objects.test.js`, `test/version-check.test.js`, `test/core-version.test.js`, `test/theme-packaging.test.js`, `test/theme-validate.test.js`, `test/app-settings.test.js`.

Key structural fact: `cli.js main()` calls `loadConfig()` (which reads `~/.pureadmin.json` through `getMergedConfig`) **before** routing to `profiles` / `presets` / `create`. So every CLI test that feeds a malformed `~/.pureadmin.json` fails in `loadConfig`. It never reaches `getUserConfig` / `saveUserConfig`. The per-function guard in `getUserConfig` is never shown to fire on its own.

### Matrix

| ID | Feature (one line) | Status | Risk | Evidence (test file:line + what it asserts) or gap |
|---|---|---|---|---|
| CLI-CONFIG-1 | `TOOL_VERSION` equals package.json version | ✅ | low | config.test.js:18, strictEqual against package.json |
| CLI-CONFIG-2 | `TOOL_NAME` is `pureadmin` | ✅ | low | config.test.js:23 |
| CLI-CONFIG-3 | `getOptionalJsonFile` parses a valid file | ✅ | low | config.test.js:27, `.name === '@keenmate/pureadmin'` |
| CLI-CONFIG-4 | `getOptionalJsonFile` returns null for a missing file | ✅ | medium | config.test.js:32, strictEqual null |
| CLI-CONFIG-5 | `getOptionalJsonFile` / `readJsonFile` throw `Cannot parse <path>: …` on malformed JSON | ✅ | high | config.test.js:177, message startsWith `Cannot parse ${filePath}` |
| CLI-CONFIG-6 | Malformed project `pureadmin.json` gives exit 1, `Cannot parse`, no stack trace (real binary) | ✅ | high | cli.test.js:296-302, status 1 + stderr match + doesNotMatch `\n\s+at ` |
| CLI-CONFIG-7 | Malformed project `.pureadmin.json` is an error (not `{}`) | ⚠ | high | Only by inference: the same `getOptionalJsonFile` is unit-tested (CLI-CONFIG-5). No test puts a broken `.pureadmin.json` in a project dir |
| CLI-CONFIG-8 | Malformed `pureadmin.lock.json` is an error (release-notes promise) | ⚠ | high | getMergedConfig does not read the lock; only getProjectConfig does. No test feeds a broken lockfile to a themes command. Covered only through the generic CLI-CONFIG-5 unit |
| CLI-CONFIG-9 | Malformed `~/.pureadmin.json` gives exit 1 + `Cannot parse …/.pureadmin.json` (CLI) | ✅ | high | cli.test.js:256-261, status 1 + stderr regex. It fires in loadConfig |
| CLI-CONFIG-10 | Malformed `~/.pureadmin.json` is never overwritten by `profiles delete` | ✅ | high | cli.test.js:262, file bytes still equal the malformed content |
| CLI-CONFIG-11 | Malformed `~/.pureadmin.json` is never overwritten by `presets delete` | ✅ | high | cli.test.js:269-270, status 1 + bytes unchanged (no message check) |
| CLI-CONFIG-12 | `getUserConfig` itself throws on malformed JSON (the CHANGELOG fix: "lives in one place") | 👟 | high | The CLI tests stop in loadConfig first. If `getUserConfig` reverted to `return {}` on a parse error, nothing would fail. There is no unit test calling getUserConfig with HOME set to a bad file |
| CLI-CONFIG-13 | Create wizard does not overwrite a malformed `~/.pureadmin.json` (CHANGELOG / release notes) | ❌ | high | No wizard test. Protected only incidentally by loadConfig ordering (CLI-CONFIG-12) |
| CLI-CONFIG-14 | `getUserConfig` returns `{}` when `~/.pureadmin.json` is absent | ✅ | medium | cli.test.js:242, `profiles list` on an empty sandbox HOME exits 0. It would crash on `undefined.companies` |
| CLI-CONFIG-15 | `getUserConfigPath` uses HOME, then USERPROFILE | 👟 | medium | The sandbox sets both HOME and USERPROFILE to the same dir (cli.test.js:219), so the fallback order is never distinguished |
| CLI-CONFIG-16 | `saveUserConfig` writes pretty JSON + newline and round-trips every unrelated key (companies, workspaces, createPresets, lastCreate) | ❌ | high | No test of a successful save of the user config |
| CLI-CONFIG-17 | getMergedConfig: `pureadmin.json` overrides `~/.pureadmin.json` | ❌ | high | No test inspects merged `config` values from different sources |
| CLI-CONFIG-18 | getMergedConfig: `.pureadmin.json` overrides `pureadmin.json` (top-level keys) | ❌ | high | Same. The getProjectConfig theme-level overlay is tested (CLI-CONFIG-47), but the global merge is not |
| CLI-CONFIG-19 | Deep merge keeps home `targets.production.apiKey` when the project sets `defaultTarget` / another target (CHANGELOG 1.1 promise) | ❌ | high | Only the generic deepMergeInto unit (objects.test.js:203). No config-level test |
| CLI-CONFIG-20 | getMergedConfig walks up from cwd to a parent's `pureadmin.json` | ❌ | medium | cli.test.js:296 has the file in cwd itself. No subdirectory case |
| CLI-CONFIG-21 | getMergedConfig stops at the first dir with either file (does not merge grandparents) | ❌ | low | — |
| CLI-CONFIG-22 | getMergedConfig does not read `pureadmin.lock.json` (documented) | ❌ | low | — |
| CLI-CONFIG-23 | Project dir under HOME with no project file: the walk-up reaches HOME and merges `~/.pureadmin.json` a second time as "local" (getProjectConfig then treats HOME as projectRoot, see CLI-CONFIG-51) | ❌ | medium | Untested edge, and probably unintended |
| CLI-CONFIG-24 | `loadConfig` clears and refills the same `config` object (identity stable, stale keys removed) | ❌ | low | — |
| CLI-CONFIG-25 | resolveTarget: `--server <name>` gives the target's url (trailing slash stripped) + apiKey | ❌ | high | No resolveTarget test anywhere |
| CLI-CONFIG-26 | resolveTarget: `--server <raw URL>` is used directly; apiKey from a target with a matching URL | 👟 | medium | The sandbox uses `PUREADMIN_URL=http://127.0.0.1:1` (cli.test.js:219), but no assertion depends on the resolved URL or key |
| CLI-CONFIG-27 | resolveTarget: an unknown target name throws "Unknown server target" with the available list (not treated as a URL) | ❌ | high | 1.3.4 fix, no test. cli.js turns it into usage + exit 1, also untested |
| CLI-CONFIG-28 | Precedence: `--server` flag beats `PUREADMIN_URL` | ❌ | medium | No test sets both to different values |
| CLI-CONFIG-29 | Precedence: `PUREADMIN_URL` beats `defaultTarget` | ❌ | medium | — |
| CLI-CONFIG-30 | `defaultTarget` resolves to `targets[name]` | ❌ | high | — |
| CLI-CONFIG-31 | Misspelled `defaultTarget` throws (no silent fallback to pureadmin.io, a CHANGELOG publish-safety promise) | ❌ | high | Guard never shown to fire |
| CLI-CONFIG-32 | Legacy top-level `url` + `apiKey` (README ~/.pureadmin.json example) | ❌ | medium | — |
| CLI-CONFIG-33 | Fallback `https://pureadmin.io` with `PUREADMIN_API_KEY` when nothing is configured | ❌ | medium | — |
| CLI-CONFIG-34 | cli.js stashes the target apiKey on `opts.apiKey` only when `--api-key` is absent (flag wins) | ❌ | high | — |
| CLI-CONFIG-35 | getApiKey order: opts.apiKey > `PUREADMIN_API_KEY` > top-level `config.apiKey` | ❌ | high | No getApiKey test. README documents a different order (see Wrong docs) |
| CLI-CONFIG-36 | getApiKey throws setup help when no key is set, before anything is packed or uploaded | ❌ | high | Publish gate, never shown to fire |
| CLI-CONFIG-37 | Config `extractor` invalid gives usage error + exit 1 at startup | ⚠ | low | setExtractor throw is unit-tested (files.test.js:56). The config-to-cli.js path and exit code are not |
| CLI-CONFIG-38 | Config `verbose: true` turns on fs tracing; `--verbose` wins | ❌ | low | — |
| CLI-CONFIG-39 | Config `timeout` / `downloadTimeout` are passed to http | ❌ | low | — |
| CLI-CONFIG-40 | getProjectConfig walks up and treats a lock-only dir as project root | ❌ | medium | — |
| CLI-CONFIG-41 | getProjectConfig with no files falls back to cwd paths (callers can create files) | ❌ | medium | Every fixture has a pureadmin.json; the no-files fallback is never reached |
| CLI-CONFIG-42 | Bare-string theme entry promoted to `{ path }` (no char-index corruption) | ✅ | high | config.test.js:66-78, typeof object + `.path` + no `'0'` key |
| CLI-CONFIG-43 | Bare-string promotion in the base `pureadmin.json` too | ❌ | medium | Only the local layer string is tested |
| CLI-CONFIG-44 | Per-theme merged view: local declaration overrides base, base-only fields kept, `_layers` provenance | ✅ | medium | config.test.js:81-91, path + offline + deepStrictEqual `_layers` |
| CLI-CONFIG-45 | Legacy inline version in base is hoisted to the lock, source `remote`, stripped from baseData | ✅ | medium | themes.test.js:76-93 |
| CLI-CONFIG-46 | Legacy inline fields in `.pureadmin.json` are stripped and never hoisted | ✅ | high | themes.test.js:43-73 |
| CLI-CONFIG-47 | An existing lock entry wins over hoisted inline fields | ❌ | medium | Guard `if (lockData.themes[slug]) continue` never shown to fire |
| CLI-CONFIG-48 | Hoisted entry for a path theme uses `source = path` | ❌ | low | — |
| CLI-CONFIG-49 | Top-level `data` = base deep-merged with local (e.g. local `themesDir` wins), immutable, no aliasing | ⚠ | high | The aliasing regression is caught indirectly (config.test.js:99, saveBaseConfig no-leak would fail with deepMergeInto). No test of `data` values or of local winning on top-level keys |
| CLI-CONFIG-50 | Absent lock defaults to `{ _format: 1, themes: {} }` | 👟 | low | Used in config.test.js:115, but saveLockFile re-adds `_format`, so the default is not distinguishable |
| CLI-CONFIG-51 | getProjectConfig under HOME with no project files picks HOME as projectRoot (~/.pureadmin.json read as "local"; themes add / install would write `pureadmin.json` / lock into HOME) | ❌ | medium | Untested, and a likely bug |
| CLI-CONFIG-52 | saveBaseConfig writes only baseData (local override never leaks) | ✅ | high | config.test.js:99-112, on-disk `themes.audi` deepStrictEqual `{}` |
| CLI-CONFIG-53 | saveBaseConfig / saveLocalConfig / saveLockFile strip `_configPath` | ❌ | low | — |
| CLI-CONFIG-54 | save* throws when the file path is missing | ❌ | low | — |
| CLI-CONFIG-55 | saveLocalConfig is a no-op for `{}` (does not create the file) | ✅ | medium | config.test.js:142-150, existsSync false |
| CLI-CONFIG-56 | saveLocalConfig treats `{ themes: {} }` as empty and leaves an existing file alone | ❌ | medium | Only `{}` with no file is tested |
| CLI-CONFIG-57 | saveLocalConfig writes non-empty overrides | ✅ | medium | themes.test.js:97-140, `.pureadmin.json` `themes.audi.path === './fake-theme'` after `themes add --path` |
| CLI-CONFIG-58 | saveLockFile writes resolved fields only to the lock, with `_format: 1` | ✅ | high | config.test.js:115-139 |
| CLI-CONFIG-59 | saveLockFile sorts themes by slug | ✅ | low | config.test.js:153-172, index order a < m < z |
| CLI-CONFIG-60 | saveLockFile keeps an existing `_format` value | ❌ | low | — |
| CLI-CONFIG-61 | `profiles` (no sub) / `profiles help` prints command help, exit 0 | ❌ | low | — |
| CLI-CONFIG-62 | `profiles help <sub>` prints subcommand help | ❌ | low | — |
| CLI-CONFIG-63 | `profiles list` empty: "No company profiles configured" + sample snippet | ⚠ | low | cli.test.js:69 uses the **real** HOME (not hermetic; a broken user file fails the suite) and asserts `includes('profile(s)') \|\| includes('No company')`. cli.test.js:242 checks exit 0 only |
| CLI-CONFIG-64 | `profiles list` with entries: count, name, copyright, themes, workspace lines, `(default)` marker for string and array mappings | ❌ | medium | — |
| CLI-CONFIG-65 | `profiles show <id>` prints name, copyright, theme(s), matching workspaces with default marker | ❌ | medium | — |
| CLI-CONFIG-66 | `profiles show` without id gives Usage error, exit 1 | ❌ | low | CHANGELOG promise "usage errors exit 1" |
| CLI-CONFIG-67 | `profiles show <missing>` gives "not found", exit 1 | ✅ | medium | cli.test.js:231-235, status 1 + `Profile "nope" not found` |
| CLI-CONFIG-68 | `profiles delete <id>` removes the company, saves, keeps all other user-config keys | ❌ | high | Success path of a destructive write never tested |
| CLI-CONFIG-69 | `profiles delete` removes string workspace mappings to that id | ❌ | medium | — |
| CLI-CONFIG-70 | `profiles delete` filters array workspace `companies` and reassigns `defaultCompany` (to first remaining or null) | ❌ | medium | — |
| CLI-CONFIG-71 | `profiles delete` without id gives Usage error, exit 1 | ❌ | low | — |
| CLI-CONFIG-72 | `profiles delete <missing>` gives "not found", exit 1, file untouched | ❌ | medium | Only the malformed-file variant is tested |
| CLI-CONFIG-73 | Unknown `profiles` subcommand exits 1 with the available list | ✅ | low | cli.test.js:225-228, status 1 + message |
| CLI-CONFIG-74 | `presets` (no sub) / `presets help` prints help | ❌ | low | — |
| CLI-CONFIG-75 | `presets list` empty: "No presets saved" | ⚠ | low | cli.test.js:74, real HOME + OR substring |
| CLI-CONFIG-76 | `presets list` create presets: template · flags (without `--`) · themes joined by `+` | ❌ | medium | — |
| CLI-CONFIG-77 | `presets list` legacy `presets` section (FA / profile / N pages) | ❌ | low | — |
| CLI-CONFIG-78 | `presets show <name>` prints template, company, themes, default theme/variant/mode (mode defaults to `dark`), enabled feature flags | ❌ | medium | — |
| CLI-CONFIG-79 | `presets show <missing>` gives "not found", exit 1 | ⚠ | medium | cli.test.js:237-240 asserts only status 1. Any crash would also exit 1, and there is no message check |
| CLI-CONFIG-80 | `presets show` / `presets delete` without name gives Usage error, exit 1 | ❌ | low | — |
| CLI-CONFIG-81 | `presets delete <name>` removes only that preset and saves | ❌ | high | Destructive write, success path untested |
| CLI-CONFIG-82 | `presets delete <missing>` gives "not found", exit 1 | ❌ | low | — |
| CLI-CONFIG-83 | Unknown `presets` subcommand exits 1 | ❌ | low | — |
| CLI-CONFIG-84 | `profiles` / `presets` (home-only commands) are blocked by a bad `defaultTarget` or unknown `--server`, because routing happens after resolveTarget | ❌ | low | Design edge, untested |
| CLI-CONFIG-85 | getWorkspace: subfolders holding the manifest become packageNames | ✅ | medium | theme-packaging.test.js:10-23, rejects with `…: broken` (the package was found) |
| CLI-CONFIG-86 | getWorkspace: `isSinglePackage` when the manifest sits in root with no package subfolders; targets `['.']` | ❌ | medium | Single-theme repos (`themes build/pack/publish` in a theme folder) untested |
| CLI-CONFIG-87 | getWorkspace `excludedNames` skips folders (templates WORKSPACE_OPTIONS) | ❌ | low | — |
| CLI-CONFIG-88 | getWorkspaceTargets: an unknown requested name throws `<Label> "x" not found. Available: …` | ⚠ | medium | cli.test.js:317-322 matches `Theme "nope" not found`; the `Available:` list is not asserted |
| CLI-CONFIG-89 | getWorkspaceTargets: requested names in single-package mode pass through unvalidated | ❌ | low | — |
| CLI-CONFIG-90 | files: copyDirSync copies recursively | ✅ | medium | files.test.js:21-32 |
| CLI-CONFIG-91 | files: copyDirSync excludes names **at any depth** | ⚠ | medium | files.test.js:34-45 covers a top-level `node_modules` only |
| CLI-CONFIG-92 | files: getFiles is recursive with posix relative paths, absolute `path`, no dirs; missing dir gives `[]` | ✅ | medium | files.test.js:71-87 |
| CLI-CONFIG-93 | files: writeJsonFile / writeFile output format (2-space + trailing newline) | ❌ | low | Tests JSON.parse the output; format not asserted |
| CLI-CONFIG-94 | files: setVerbose traces mutating ops (`[fs] write …`), silent otherwise | ❌ | low | — |
| CLI-CONFIG-95 | files: removeFile / removeDir / mkdir recursive | 👟 | low | Run inside other flows; no direct assertion |
| CLI-CONFIG-96 | formatting: bold/dim/cyan/green/yellow/red ANSI codes + nesting gotcha | ✅ | low | formatting.test.js:7-41, exact strings |
| CLI-CONFIG-97 | hashing: sha256String is `sha256:` + 64 hex, deterministic, input-sensitive | ⚠ | medium | hashing.test.js:9-21 check format only, no known test vector. A wrong digest of the right shape passes |
| CLI-CONFIG-98 | hashing: sha256File hashes raw file bytes (same as sha256String of content) | ⚠ | medium | hashing.test.js:25-28 is a format regex only |
| CLI-CONFIG-99 | markdown: renderMarkdown `''` for empty, trims trailing newline, renders via marked-terminal | ❌ | low | — |
| CLI-CONFIG-100 | object: deepMerge / deepMergeInto (flat, scalar overwrite, nested, arrays replace, immutability, returns target) | ✅ | high | objects.test.js:7-56 |
| CLI-CONFIG-101 | object: null in source overwrites; object over scalar replaces; target-only nested objects shared by reference (documented caveat) | ❌ | low | — |
| CLI-CONFIG-102 | version: compareVersions ordering, x/* wildcards both sides, prerelease stripped, missing gives 0 | ✅ | high | version-check.test.js:9-40 (feeds the server max-compat gate) |
| CLI-CONFIG-103 | version: stripRangePrefix `^ ~ >= =`, plain, `2.x`, `2.5.x`, tags / file: / github: / git+ / `*` / empty / non-string give null | ✅ | medium | core-version.test.js:25-39 |
| CLI-CONFIG-104 | version: stripRangePrefix `>`, compound ranges (`>=1 <2`), `link:` / `workspace:` / `https:` | ⚠ | low | Not in the test list |
| CLI-CONFIG-105 | color: hexToRgb (3- and 6-digit, `#` optional, invalid gives null), wcagLuminance, contrastRatio (invalid gives 0) | ❌ | medium | No tests. Drives `themes lint` contrast results |
| CLI-CONFIG-106 | css: extractCssVars / getLastCssVarValue (escaping, last wins, null when absent) | ❌ | medium | No tests (lint only) |
| CLI-CONFIG-107 | css: splitCssModes (`:root` / `.pc-mode-light` gives light, `.pc-mode-dark` gives dark, `.pa-color-x` gives x, merges repeats, `default` when no blocks) | ❌ | medium | No tests. The pure-css 2.0 lint promise depends on it |
| CLI-CONFIG-108 | constants: `DEFAULT_THEMES_DIR = 'static/themes'` used when no `themesDir` | ❌ | medium | Every themes fixture sets `themesDir` explicitly |

### Top gaps (ranked by risk)

1. **CLI-CONFIG-35/36: getApiKey order and the "no key" refusal (high, publish gate).** Unit-test getApiKey with opts / env / config.apiKey set to *different* values, then with none set, using `assert.throws(/API key is required/)`.
2. **CLI-CONFIG-25/27/30/31: resolveTarget untested (high, can publish to the wrong server).** Populate `config` (or loadConfig in a temp HOME/cwd) and assert the url/apiKey/source for name, raw URL with a trailing slash, unknown name throws, `defaultTarget`, and a misspelled `defaultTarget` throws.
3. **CLI-CONFIG-68/81: `profiles delete` / `presets delete` success paths (high, data loss).** Sandbox HOME with two companies, workspaces and presets; delete one; assert the file still has the others plus all unrelated keys, and the workspace mapping was cleaned or reassigned (CLI-CONFIG-69/70).
4. **CLI-CONFIG-12/13/16: the getUserConfig / saveUserConfig guard is masked by loadConfig.** Unit test: set `HOME`/`USERPROFILE` to a temp dir with a malformed file, call `getUserConfig()` directly and expect `Cannot parse`. Also round-trip `saveUserConfig`.
5. **CLI-CONFIG-17/18/19: getMergedConfig precedence (high, every user).** Temp HOME + project with *conflicting* values for one key at each level, plus `targets.production.apiKey` only in HOME. Assert the deepest file wins and the home apiKey survives.
6. **CLI-CONFIG-28/29/34: flag vs env vs config precedence with distinct values.** Spawn the CLI with `--server a` + `PUREADMIN_URL=b` and check the header `→ <url> (source)`. Run `--api-key` vs a target key through publish's getApiKey.
7. **CLI-CONFIG-7/8: malformed `.pureadmin.json` and lockfile through the CLI.** Copy the cli.test.js:296 case with `work/.pureadmin.json` and `work/pureadmin.lock.json` (for `themes install`).
8. **CLI-CONFIG-23/51: project walk-up reaching HOME.** cwd = `home/sub` with only `home/.pureadmin.json`. Assert getProjectConfig does not choose HOME as projectRoot, or document that it does. Today `themes add` there would write `pureadmin.json` / lock into HOME.
9. **CLI-CONFIG-105/106/107: color and css helpers for `themes lint`.** Known vectors: `contrastRatio('#000', '#fff') ≈ 21`, an invalid hex gives 0, splitCssModes on a 2.0-style sheet with `:root, .pc-mode-light`, `.pc-mode-dark`, `.pa-color-red`.
10. **CLI-CONFIG-97/98: hashing correctness.** Assert `sha256String('abc')` equals the NIST vector `sha256:ba7816bf…15ad`, and that sha256File(tmp) equals sha256String(content).
11. **CLI-CONFIG-86: single-package workspace.** A temp folder with `theme.json` at the root: `getWorkspaceTargets(getWorkspace(...), [], 'Theme')` deepEquals `['.']`.
12. **CLI-CONFIG-63/75: list tests use the real HOME.** Move them into `runInSandbox`, seed entries, and assert specific lines instead of `a || b` substrings.


