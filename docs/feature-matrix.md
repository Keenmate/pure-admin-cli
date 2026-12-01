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

Updated 2026-12-01 after closing the high-risk gaps. Each cell is before → after.

| Area | Rows | ✅ | ⚠ | 👟 | ❌ | High-risk not ✅ |
|---|---|---|---|---|---|---|
| CLI core: routing, flags, help, exit codes, server compat, HTTP | 89 | 29 → 50 | 11 → 7 | 3 → 3 | 46 → 29 | 10 → 0 |
| `create` (`lib/features/apps`) | 123 | 20 → 54 | 16 → 22 | 2 → 2 | 85 → 45 | 18 → 4 |
| Using themes: list/add/update/install/ci, lockfile, core version | 108 | 15 → 35 | 11 → 14 | 1 → 2 | 80 → 56 | 20 → 5 |
| Theme and template authoring and publishing | 94 | 19 → 50 | 3 → 7 | 1 → 0 | 71 → 37 | 16 → 3 |
| Config, profiles/presets, shared providers and helpers | 108 | 28 → 55 | 12 → 12 | 5 → 3 | 63 → 38 | 18 → 4 |
| **Total** | **522** | **111 (21%) → 244 (47%)** | **53 → 62** | **12 → 10** | **345 → 205** | **82 → 16** |

The themes area also has one n/a row: `--json` doesn't exist.

The suite had 214 tests at the review; it now has 319 and they all pass. At the review most tests checked pure helpers (naming, CSS checks, version parsing, data-pa stripping, the config parse errors) and very little reached the command and network paths, where the 1.4 fixes are. The new tests are mostly on those paths.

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

**What changed (2026-12-01).** Patterns 1, 2, 4 and 5 are mostly gone, and so is 6, except `profiles list` / `presets list` at cli.test.js:69/:74, which still use the real HOME (the async `withTempProject` calls are now awaited). `test/support/cli-sandbox.js` gives every test a throw-away HOME (with the working dir inside it, so the project search never reaches the real `~/.pureadmin.json`) and a stub pureadmin.io that records each request and can answer with any status, header or body, or hang. Tests now spawn `bin/pureadmin.js` to check exit codes, stderr and the files left on disk: the registry commands, `create` from a template ZIP, `themes publish` with real curl, validate/lint, config precedence, `--help`/`--llm`. Precedence tests give every source a different value and check which stub got the request. Broken input is fed to each gate (validate tokens, `ci` without a lock, the asset audit, 5xx vs 404 fallbacks, failed install and theme download). The pack tests check the ZIPs with a JS mirror of the server's ThemeIntegrity / TemplateIntegrity. Pattern 3 is partly gone (recipe steps, scaffold and `--lucide` install are still untested). Pattern 7 is still open (B8, B9, B12, `--offline`). Every new test was mutation-verified: the code was broken on purpose and the test was seen to fail.

## Bugs found by the review

I confirmed these by reading the code (marked ✔) or the agent found them and they still need confirming (marked ?).

| # | Bug | Where | | Status |
|---|---|---|---|---|
| B1 | `timeout` / `downloadTimeout` never abort a request, so a stalled server hangs the CLI forever | `shared/providers/http-provider.js` (no `req.destroy()` on `'timeout'`) | ✔ | fixed, test: server.test.js |
| B2 | The `create` wizard swallows every fetch error, including the max-compat refusal and 5xx, and continues with empty lists | `features/apps/apps-wizard.js:73-74` | ✔ | fixed, test: wizard-data.test.js |
| B3 | `create --preset` reads `config.presets`, but the wizard and `presets` save to `createPresets`, so wizard-saved presets are ignored. An unknown `--preset` / `--company` is silently ignored too | `app-settings-mappers.js:46` | ✔ | partly: an unknown `--company` / `--preset` now errors, test: app-settings.test.js. Wizard-saved presets are still not usable with `--preset`: open, needs a decision |
| B4 | With no project file, the project walk-up reaches HOME and takes `~/.pureadmin.json` as the project's `.pureadmin.json`, so `themes add` can write `pureadmin.json` and the lockfile into HOME | `config-provider.js` `getProjectConfig` / `getMergedConfig` | ✔ | fixed, test: config.test.js |
| B5 | An upload response that starts with `HTTP/1.1 100 Continue` (curl does this for larger multipart bodies) is read as status 100, so publish reports "failed (HTTP 100)" | `uploads-provider.js` `parseCurlIncluded` | ✔ | fixed, test: uploads.test.js |
| B6 | `themes validate` / `lint` parse `theme.json` with bare `JSON.parse`, so there's no `Cannot parse <file>`, which the 1.4 notes promise | `validate-commands.js:170`, `lint-commands.js:157` | ✔ | fixed, test: themes-cli.test.js |
| B7 | The workspace path match has no folder boundary: `C:/Git/KMX` matches the workspace `C:/Git/KM` | `app-settings-mappers.js:17` | ✔ | fixed, test: app-settings.test.js |
| B8 | `--fluent-ui` outputs FontAwesome markup; there is no Fluent path | `icon-mappers.js` | ? | open |
| B9 | `--no-build` and `--no-makefile` are accepted but nothing reads them | `command-definitions.js:42-43` | ? | open |
| B10 | When a file has several `data-pa` blocks for the same disabled feature, only the first is removed | `feature-mappers.js` | ? | fixed, test: create-cli.test.js |
| B11 | `themes remove audi` falls into the legacy bare-slug path and tries to add a theme called "remove" | `themes-commands.js` | ? | open (the README no longer mentions `themes remove`) |
| B12 | `--shared` isn't a defined flag, so `--shared audi --path x` takes `audi` as its value | `command-definitions.js` | ? | open |
| B13 | `templates list` exits 0 on any error | `templates-commands.js` | ? | open |
| B14 | A broken template ZIP leaves its temp folder behind | `template-sources-provider.js` | ? | fixed, test: create-cli.test.js |
| B15 | Pack's "undeclared JS" check can't fire, because `.js` is filtered out before it runs | `theme-packaging-manager.js` | ? | open |
| B16 | `create` accepts flags that belong to other commands (`--offline`, `--output`). An unknown flag placed before the app name takes the name as its value, and the wizard starts | `cli.js` | ? | open |

Also fixed: single-theme `themes build` with a missing SCSS file now reports `Build failed for <id>: SCSS not found: <path>` instead of a raw sass error (test: theme-pack.test.js).

Low-risk notes (no live bug today):
- (a) `themes pack` hashes the metadata with `JSON.stringify` and a key-array replacer. A replacer array applies at every level, so if `theme.json` `content` were ever an object its nested keys would be dropped, while the server canonicalises recursively. Real themes use a string, so the hashes match.
- (b) Template checksums `summary` sorts paths with `localeCompare`; the server's (unused) `compute_summary` sorts by code point. The server never recomputes `summary`, so nothing is compared.

## High-risk gaps, ranked

| # | Gap | Rows | Test to add | Status |
|---|---|---|---|---|
| 1 | HTTP timeout (B1) | CORE-47/78 | Stub server that accepts and never answers, `timeout: 200`. The CLI must exit 1 within about 2s | closed: server.test.js (CORE-78 `downloadTimeout` still ⚠) |
| 2 | Max-compat gate end to end, plus the rc boundaries | CORE-52/54/55/58/71 | Stub server sending `X-Pureadmin-Cli-Max-Compat: 0.0.1`; spawn the binary and expect exit 1 and the downgrade hint. Unit: `1.4.0-rc01` against `1.3.x` throws, against `1.4.x` passes | closed: server.test.js, publish-cli.test.js, version-check.test.js |
| 3 | `themes validate` required tokens and exit code (the CI gate) | AUTHOR-48/50/64 | CSS with only `--pc-accent` gives errors; spawn validate on a broken theme and expect exit 1 and "Validation failed" | closed: theme-validate.test.js, themes-cli.test.js |
| 4 | `themes ci` gate | THEMES-76/81/82 | Declared theme, no lock: exit 1, names the theme, writes nothing | closed: themes-registry.test.js |
| 5 | Publish result handling (B5) | AUTHOR-32/33/35/42 | `parseCurlIncluded` with a 100-Continue preamble gives 200; `publishPackages` with 200 `<html>` / 500 / unchanged | closed: uploads.test.js, publish-packages.test.js, publish-cli.test.js |
| 6 | API key order, "no key" refusal, `resolveTarget` | CONFIG-25..36, CORE-45/49 | Different values in flag, env and config; an unknown target name throws; a misspelled `defaultTarget` throws | closed: config.test.js, config-cli.test.js, publish-cli.test.js (CONFIG-33 pureadmin.io fallback still ❌, medium) |
| 7 | Project walk-up into HOME (B4) | CONFIG-23/51 | cwd `home/sub` with only `home/.pureadmin.json`: HOME is not the project root | closed: config.test.js (getProjectConfig; the getMergedConfig side, CONFIG-23, is ⚠) |
| 8 | `create` download, substitution, and a 5xx that must not fall back | CREATE-65..73/89/106 | Stub server serving a fixture ZIP; then 500 gives exit 1 and no bundled recipe | closed: create-cli.test.js, template-sources.test.js (CREATE-72 null recipe still ❌, low) |
| 9 | `create` exits 1 when install or a theme download fails | CREATE-84/85 | A fake failing `npm` on PATH; expect "App created, but incomplete" and exit 1 | closed: create-cli.test.js |
| 10 | `themes add` locks the version it downloaded, and exits 1 on failure | THEMES-31..37 | Stub the provider; the download URL has `?version=<locked>`; a partial failure keeps the successes and rejects | closed: themes-registry.test.js (THEMES-33 ⚠: fetched_at / source not asserted) |
| 11 | The wizard swallows errors (B2) | CORE-84 | Stubbed `fetchJson` throwing a non-unavailable error: the wizard rejects | closed: wizard-data.test.js |
| 12 | `--preset` / `createPresets` (B3) | CREATE-45/51 | A preset saved by the wizard is applied; an unknown name errors | partly: app-settings.test.js (unknown name errors); CREATE-51 open, needs a decision |
| 13 | User data survives `profiles` / `presets delete`, and `getUserConfig` refuses a malformed file directly | CONFIG-12/13/68/81 | Sandbox HOME with two entries each; delete one; the rest is byte-for-byte intact | partly: config.test.js, config-cli.test.js; CONFIG-13 (the wizard) still ❌ |
| 14 | `themes pack` builds first and stops on a build failure | AUTHOR-8/25/2 | Stale `dist/` and broken SCSS: pack rejects with "Build failed", no ZIP | partly: theme-pack.test.js, publish-cli.test.js; AUTHOR-2 (a sass compile error) still ❌ |
| 15 | `themes install` / `update` registry paths | THEMES-54..74 | Locked version downloaded; fresh resolution writes the lock; undeclared entries pruned; update never touches `pureadmin.json` | partly: themes-registry.test.js; THEMES-55/67 (core_version), 74 (lock saved on partial failure) ⚠ |
| 16 | Config merge order | CONFIG-17/18/19 | Conflicting values at each level; the home `targets.*.apiKey` survives | partly: config-cli.test.js; CONFIG-19 still ❌ |
| 17 | `create` settings precedence | CREATE-17..22/49 | Unit `toAppSettings` with conflicting flag, preset, company and config | closed: app-settings.test.js (CREATE-20 copyright display-name fallback ⚠, CREATE-21 logo ⚠) |
| 18 | Template and theme checksums, and the ZIP layout (the server's verifier contract) | AUTHOR-18/20/85 | Golden checksum object for a fixture | closed: theme-pack.test.js, template-pack.test.js (mirror of the server's integrity check instead of a golden object) |
| 19 | `theme.json` parse errors in validate/lint (B6) | AUTHOR | Malformed `theme.json`: `Cannot parse` plus the path, exit 1 | closed: themes-cli.test.js |
| 20 | Icon markup and the template contract aliases | CREATE-24..30/115/116 | Table test of provider × framework; `ctx.themesData === ctx.themes`; `collect*` === `get*` | partly: icons.test.js, create-cli.test.js; CREATE-34 (B8 Fluent) and CREATE-29 (Lucide dep) still ❌, CREATE-114 ⚠ (`collectNavbarItems`) |
| 21 | The asset audit is never given bad input | AUTHOR-12/60 | An undeclared `url()` and a declared file that's missing | partly: theme-pack.test.js (pack side); AUTHOR-60 ⚠ (validate side) |
| 22 | `--help` regression tests run against your real environment | CORE-10/11 | Move them into `runInSandbox`; assert nothing was uploaded | closed: help-cli.test.js |

## Docs that are now wrong

Status as of 2026-12-01: **fixed** or **open**.

- **Fixed.** README "API key resolution" puts the top-level `apiKey` before `PUREADMIN_API_KEY`. The code, `--llm` and `docs/config-architecture.md` all check the env var first.
- README "Configuration" and CLAUDE.md "Config Resolution" say env vars beat every config file. That's false for API keys: a `targets.<name>.apiKey` from any config file wins over `PUREADMIN_API_KEY`. **Fixed** in both (CLAUDE.md lists the API key order under "Config Resolution").
- **Fixed.** README `.pureadmin.json` section: says your lock records the version under your local path. Since 1.3.1 a `.pureadmin.json` override never writes the lock.
- **Fixed.** README mentions `themes remove`, which doesn't exist (B11; the command itself is still open).
- **Open.** `--offline` promises committed files for airgapped builds. It's only a label.
- **Fixed.** `ci` is described as failing when declarations and the lock are "out of sync". It only fails on declared-but-unlocked themes.
- README `create` flag table:
  - **Fixed.** It lacks `--heroicons`, `--no-icons`, `--default-mode` and `--default-variant`.
  - **Fixed.** It calls `--font-awesome` "(default)", but the default comes from the template, else no icons.
  - **Open.** It lists `--fluent-ui`, `--no-build` and `--no-makefile`, which don't do what they say (B8, B9).
- README `themes` block (**fixed**):
  - It says validate "checks CSS quality"; that's lint's job.
  - It doesn't list `themes lint`.
  - The `templates` block lacks `show` and `validate`.
- `--llm`:
  - **Fixed.** It omits the four create flags above.
  - **Open.** It documents `--shared`, which isn't a defined flag (B12).
  - **Fixed.** It omits `--help`, `--version` and `--verbose` from the global flags.
- **Fixed.** CHANGELOG 1.4.0-rc01 line 129 still says `lib/commands.js`. Stale paths are also in comments in `cli.js`, `apps-manager.js`, the validate/lint/css-checks headers, and `config-provider.js:100` (it says "install is npm ci").
- **Fixed.** The core-version "never throws" comments predate 1.4, where a malformed `package.json` is an error.
- **Fixed.** `docs/config-architecture.md` says `profiles` uses the merged config (it reads only `~/.pureadmin.json`) and uses old module names.
- **Fixed.** `themes show` without a slug said "info requires a theme slug" (the old command name).
- Release notes "Failures exit 1": `templates list` still exits 0 (B13). The release notes' template lines were corrected; the exit code is **open**.
- **Open.** "Errors printed once by `cli.js`": usage errors print, then show the whole help, and exit from `usage()`. That's intentional, but it isn't the single catch.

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
Test files that reach this area: test/cli.test.js (spawns the binary: `run()` via execSync at :9 with the REAL HOME and default server; `runInSandbox()` via spawnSync at :187 with a temp HOME and PUREADMIN_URL=http://127.0.0.1:1), test/http.test.js, test/version-check.test.js. No test starts a local HTTP server, so every response path in http-provider and every header-driven version check on the real wiring is untested.
Update 2026-12-01: test/server.test.js, help-cli.test.js, config-cli.test.js, publish-cli.test.js (binary + stub server, test/support/cli-sandbox.js) and wizard-data.test.js now cover those paths. Two unsandboxed `--help` tests moved from cli.test.js to help-cli.test.js, so cli.test.js line numbers below are the current ones.
Note on execSync tests: execSync throws on a non-zero exit, so "expected to throw" tests do show exit != 0. They don't show it is exactly 1. The `assert.fail` inside `try` still fails the test, through a TypeError or an empty string, so those tests are sound.

| ID | Feature (one line) | Status | Risk | Evidence (test file:line + what it asserts) or gap |
|---|---|---|---|---|
| CLI-CORE-1 | bin: `main().then(() => process.exit())` keeps process.exitCode, so a failure exits 1 | ✅ | high | cli.test.js:210 `profiles bogus` status === 1; :232 unreachable server status 1; :281 malformed config status 1 |
| CLI-CORE-2 | Success exits 0 | ✅ | high | cli.test.js:227 `profiles list` status === 0 (sandboxed) |
| CLI-CORE-3 | No args prints global usage, exit 0 | ✅ | low | cli.test.js:28 output includes 'Usage:' (execSync would throw on a non-zero exit) |
| CLI-CORE-4 | `--help` as the first arg prints global usage, exit 0 | ✅ | low | cli.test.js:21 includes 'Commands:', 'Themes:', 'Templates:' |
| CLI-CORE-5 | `-h` as the first arg prints global usage | ✅ | low | help-cli.test.js:49 `-h` → status 0, stdout matches `Usage:` (sandboxed) |
| CLI-CORE-6 | `--version` prints `pureadmin v<version>` | ✅ | low | cli.test.js:16 regex for `--version`; help-cli.test.js:43 `-V` (same branch, cli.js:93) prints exactly `pureadmin v${TOOL_VERSION}` from package.json, prerelease suffix included |
| CLI-CORE-7 | `-V` prints the version | ✅ | low | help-cli.test.js:43 status 0, stdout === `pureadmin v<package.json version>` |
| CLI-CORE-8 | `--llm` prints the full reference (exit 0) | ✅ | medium | help-cli.test.js:63-82 status 0; contains `pureadmin <command>` and `<command> <sub>` for every entry in command-definitions, and every create flag. Descriptions and examples are not checked |
| CLI-CORE-9 | Global usage lists every command and subcommand from command-definitions, plus the Global flags and `--llm` | ⚠ | low | cli.test.js:21 checks only the 3 section headings. Dropping a subcommand line or the Global/--llm lines passes. |
| CLI-CORE-10 | `<cmd> <sub> --help` prints subcommand help and does NOT run the command | ✅ | high | help-cli.test.js:27-38 (sandboxed): `themes publish --help` and `templates publish --help` run where a publish would succeed (theme, API key, stub server accepting uploads). Status 0, subcommand help + `Global:`, zero requests to the stub, no ZIP written (mutation-verified) |
| CLI-CORE-11 | `-h` after a subcommand also intercepts | ✅ | high | help-cli.test.js:27-38 runs `themes publish -h` through the same assertions: help shown, zero uploads, no ZIP |
| CLI-CORE-12 | `<cmd> --help` (command with subcommands) prints command help listing its subcommands | ✅ | low | cli.test.js:79 includes 'publish' and 'list' |
| CLI-CORE-13 | `--help` is position-tolerant: `themes --help publish` gives the publish help (promised in README What's New / CHANGELOG 1.3.3) | ❌ | medium | Not tested |
| CLI-CORE-14 | The `--help` subcommand scan skips value-flag values (`themes --server x publish --help`) | ❌ | low | Not tested; the valueFlags logic at cli.js:130-135 is unexercised |
| CLI-CORE-15 | `<cmd> --help` for a subcommand-less command (`create --help`) prints command help | ❌ | low | Not tested |
| CLI-CORE-16 | `<unknown> --help` prints an unknown-command error with a suggestion, exit 1 | ✅ | low | cli.test.js:125 `theme publish --help` → stderr "Did you mean 'themes'" |
| CLI-CORE-17 | `<unknown> --help` with no plausible match prints a plain "Unknown command", exit 1 | ❌ | low | Only the suggestion variant is tested |
| CLI-CORE-18 | `help` with no target prints global usage, exit 0 | ❌ | low | Not tested |
| CLI-CORE-19 | `help <command>` (e.g. `help create`) prints command help | ✅ | medium | help-cli.test.js:55 `help create` exits 0 and lists every flag in `commands.create.flags` (incl. --heroicons, --no-icons, --default-mode, --default-variant) |
| CLI-CORE-20 | `help <command> <sub>` (e.g. `help themes download`, the --llm example) | ❌ | low | Not tested |
| CLI-CORE-21 | `help <command> <unknown-sub>` falls back to command help | ❌ | low | Not tested |
| CLI-CORE-22 | `help <sub>` with a unique nested match prints that subcommand's help | ✅ | low | cli.test.js:86 `help add` includes 'themes add' |
| CLI-CORE-23 | `help <sub>` with an ambiguous match is an error that lists the candidates, exit 1 | ✅ | low | cli.test.js:93 output includes 'themes publish' and 'templates publish' |
| CLI-CORE-24 | `help <unknown>` prints "Unknown command", exit 1 | ✅ | low | cli.test.js:105 |
| CLI-CORE-25 | `help <singular-typo> ...` suggests the plural | ✅ | low | cli.test.js:136 |
| CLI-CORE-26 | Unknown top-level command prints "Unknown command", exit 1 | ✅ | medium | cli.test.js:33, :158 (stderr). The exact exit code (1) is not asserted; execSync only proves it is non-zero. |
| CLI-CORE-27 | suggestCommand: singular → plural (`theme` → `themes`) | ✅ | low | cli.test.js:114 |
| CLI-CORE-28 | suggestCommand: plural → singular (`creates` → `create`) | ❌ | low | Not tested |
| CLI-CORE-29 | suggestCommand: edit distance ≤ 1 (`themss`) | ✅ | low | cli.test.js:147 |
| CLI-CORE-30 | No suggestion for unrelated input; the command is never auto-routed | ✅ | medium | cli.test.js:158 asserts no 'Did you mean'. Auto-routing is shown indirectly (:114 errors rather than running). |
| CLI-CORE-31 | `list` prints the "Use themes list / templates list" hint, exit 1 | ✅ | low | cli.test.js:55 stderr includes 'themes list' or 'templates list' (non-zero exit implied) |
| CLI-CORE-32 | `create <name>` routes to appsCommands.create | ✅ | high | cli.test.js:268 sandboxed create with --template-path reaches the unknown-flag check (stderr match) |
| CLI-CORE-33 | `create` with no name launches the wizard | ❌ | medium | Not tested (interactive) |
| CLI-CORE-34 | `themes` routes to themesCommands.route | ✅ | medium | cli.test.js:64 (help), :232, :281, :296, :302 |
| CLI-CORE-35 | `templates` routes to templatesCommands.route | ✅ | low | cli.test.js:290 "Unknown templates subcommand: bogus", status 1 |
| CLI-CORE-36 | `profiles` / `presets` routing | ✅ | low | cli.test.js:210, :216, :222, :227 (status and stderr) |
| CLI-CORE-37 | Defined value flag consumes the next arg (`--template-path ../template`) | ✅ | high | Indirect: cli.test.js:268 fails if --template-path is not parsed (the template would not be found and "supports: --profile-panel" would be missing) |
| CLI-CORE-38 | Defined boolean flag sets true and does not consume the next arg | 👟 | medium | `--no-install` / `--local` are passed (cli.test.js:268, :282), but no assertion depends on them being parsed as booleans rather than swallowing a value |
| CLI-CORE-39 | Value flag at the end of args with no value falls through to the passthrough → `true` | ❌ | low | Not tested |
| CLI-CORE-40 | Unknown `--flag` passes through as a camelCase opts key (template features) | ✅ | high | cli.test.js:274 `unknown flag(s): --profil-panel` (round-trips camelCase → flag). :42 is weaker: an OR substring with an unreachable server and no status check. |
| CLI-CORE-41 | Unknown `--flag` swallows the next non-`--` arg as its value (`create --profile-panel my-app` makes the name a flag value; `themes add --shared audi`) | ❌ | medium | Untested behaviour that is easy to trip over: the positional disappears and the wizard opens, or the slug is lost. No test pins the intended behaviour. |
| CLI-CORE-42 | Aliases: `-v` → verbose, `--themes-dir` → dir | ❌ | low | getFlagSpecs alias mapping has no test |
| CLI-CORE-43 | getFlagSpecs: every defined flag (global, command, subcommand) is mapped; optKey is the camelCase flag name | ❌ | medium | No unit test. The CHANGELOG says parsing moved from a hard-coded list to this function. A dropped flag would become a passthrough and only fail downstream. |
| CLI-CORE-44 | Malformed config file: loadConfig error → printError, exit 1, no stack trace | ✅ | high | cli.test.js:281 status 1, `Cannot parse .*pureadmin\.json`, no `\n\s+at `; :241 ~/.pureadmin.json variant and the file is left untouched |
| CLI-CORE-45 | Unknown `--server` target name → error listing the targets, plus usage, exit 1 | ✅ | medium | config-cli.test.js:63 `--server staging`: status 1, stderr `Unknown server target "staging". Available targets: dev`, no request made (mutation-verified). The usage dump on stdout is not asserted |
| CLI-CORE-46 | Invalid `extractor` in config → usage error, exit 1 | ⚠ | low | files.test.js:57 asserts that setExtractor throws. The cli.js:198 routing to usage and exit 1 is untested. |
| CLI-CORE-47 | Config `timeout` / `downloadTimeout` applied via setTimeouts | ✅ | medium | server.test.js:41 a stub that never answers, `timeout: 300` in pureadmin.json: the CLI exits on its own (not killed by the harness), status 1, stderr /timed out/, in < 6s. Fixed (B1) |
| CLI-CORE-48 | `--verbose` / config.verbose turns on the files-provider trace | ❌ | low | Not tested from the CLI |
| CLI-CORE-49 | The resolved target's apiKey is stashed on opts.apiKey unless --api-key is given | ✅ | high | publish-cli.test.js:26 the upload carries `Bearer target-key` from `targets.dev.apiKey`; :40 `--api-key flag-key` wins (mutation-verified) |
| CLI-CORE-50 | Header line `pureadmin vX → <url> (<source>)` on stdout | ❌ | low | Not asserted |
| CLI-CORE-51 | printError: a normal error prints `Error: <msg>` once to stderr | ⚠ | medium | cli.test.js:210/:281 match the message. Nothing asserts "printed once" (an occurrence count), which the CHANGELOG/README promise. |
| CLI-CORE-52 | printError: serverTooOld prints `✗ <msg>` (no "Error:"), exit 1 | ✅ | high | server.test.js:67 max-compat 0.0.1: status 1, stderr has `✗` (added only by the serverTooOld branch, cli.js:82), the 'newer than the highest CLI' message and the npm hint. The absence of `Error:` is not asserted |
| CLI-CORE-53 | Usage errors (unknown command, bad target, list) go to stderr, with the global help on stdout, via process.exit(1) and not the single catch | ⚠ | low | Exit and stderr text are checked. Nobody asserts the stdout help dump. |
| CLI-CORE-54 | cli wires versionCheck.recordResponse into the http provider (setResponseHeadersHandler) | ✅ | high | server.test.js:67 real binary + stub sending `X-Pureadmin-Cli-Max-Compat: 0.0.1`: status 1, the response is not used (mutation-verified) |
| CLI-CORE-55 | cli wires versionCheck.recordResponse into the uploads provider | ✅ | high | publish-cli.test.js:75 an upload response carrying max-compat 0.0.1 → status 1 + the message (real curl) (mutation-verified) |
| CLI-CORE-56 | recordResponse throws serverTooOld when CLI > X-Pureadmin-Cli-Max-Compat | ✅ | high | version-check.test.js:56 caught.serverTooOld === true, message matches 'Server reports pureadmin.io v0.0.5' and 'Install a CLI compatible'. Unit, lowercase headers. End to end: server.test.js:67 |
| CLI-CORE-57 | The serverTooOld message names max-compat in the `npm i -g @keenmate/pureadmin@<max>` hint | ✅ | low | server.test.js:72 stderr matches `npm i -g @keenmate/pureadmin@0.0.1` (the advertised max-compat) |
| CLI-CORE-58 | No throw when CLI ≤ max-compat | ✅ | high | version-check.test.js:16 `1.4.0-rc01` vs `1.3.x` → 1 (refused), vs `1.4.x` / `1.4.0` → 0; server.test.js:76 max-compat `<major>.<minor>.x` → status 0 (mutation-verified) |
| CLI-CORE-59 | Prerelease handling: compareVersions strips the prerelease | ✅ | medium | version-check.test.js:40 `1.0.0-rc1` == `1.0.0`. Side effect not covered: an rc user is never nudged to the final release of the same version (1.4.0-rc01 vs cliLatest 1.4.0 compares equal). |
| CLI-CORE-60 | Wildcard bounds in compareVersions (`1.2.x`, `1.2.*`) | ✅ | medium | version-check.test.js:23-38 |
| CLI-CORE-61 | Headers with no advertise fields → no-op (state unchanged) | 👟 | low | version-check.test.js:51 doesNotThrow only. The "state unchanged" claim is never checked (lastAdvertise isn't observable without getNewerCliVersion). |
| CLI-CORE-62 | Header names are case-insensitive; array values use [0] | ❌ | low | Tests pass only lowercase strings |
| CLI-CORE-63 | Advertise headers present but no max-compat → no throw | ❌ | low | Not tested |
| CLI-CORE-64 | getNewerCliVersion returns cliLatest when CLI < latest | ❌ | medium | Not tested |
| CLI-CORE-65 | getNewerCliVersion returns null when CLI ≥ latest, or with no advertise | ❌ | low | Not tested |
| CLI-CORE-66 | Nudge throttled to once per 24h via ~/.pureadmin/.last-update-check | ❌ | medium | checkNudgeDue / recordNudgeShown are untested; a broken throttle would nag on every run |
| CLI-CORE-67 | Corrupt throttle state file → nudge treated as due (no crash) | ❌ | low | Not tested |
| CLI-CORE-68 | printUpdateNudge prints the "A newer pureadmin is available: X → Y" plus `npm i -g` lines | ❌ | low | Not tested |
| CLI-CORE-69 | The nudge runs in `finally`, also after a command error; nudge failures are swallowed | ❌ | low | Not tested |
| CLI-CORE-70 | http: X-Pureadmin-Cli-Version request header sent on every request | ✅ | medium | server.test.js:22 request header `x-pureadmin-cli-version` === TOOL_VERSION (mutation-verified) |
| CLI-CORE-71 | http: a throw from the response-headers handler rejects the request (hard fail bubbles up) | ✅ | high | server.test.js:67 status 1 and stdout lacks the theme name, so the response was not used after the handler threw |
| CLI-CORE-72 | http: non-200 → `HTTP <status> from <path>` with err.status | ✅ | high | server.test.js:29 500 → status 1, stderr `HTTP 500 from /api/themes/broken` (mutation-verified). err.status for 404: template-sources.test.js:23 (ZIP 404 → recipe fallback) |
| CLI-CORE-73 | http: 304 → fetchJson returns null | ❌ | low | Not tested |
| CLI-CORE-74 | http: bad JSON → `Invalid JSON from <path>` | ✅ | medium | server.test.js:35 `{ not json` → status 1, stderr `Invalid JSON from /api/themes/garbled` (mutation-verified) |
| CLI-CORE-75 | http: request-level network error rejects (code preserved for isUnavailableError) | ✅ | medium | The code is preserved: template-sources.test.js:36 and wizard-data.test.js:34 (unreachable → fallback / empty lists, both through isUnavailableError). cli.test.js:232 status 1. The message is not asserted |
| CLI-CORE-76 | http: `BASE_URL not set` guard | ❌ | low | http.test.js:31 sets null but never calls a fetch to see the guard fire |
| CLI-CORE-77 | http: https vs http module selected by the URL scheme | ❌ | low | Not tested |
| CLI-CORE-78 | http: downloadFile streams the body to disk using downloadTimeout | ⚠ | medium | Streaming to disk: themes-registry.test.js:53/:84 and create-cli.test.js:105 extract downloaded ZIPs. `downloadTimeout` is not tested (only `timeout`, CLI-CORE-47) |
| CLI-CORE-79 | getBaseUrl / setBaseUrl | ✅ | low | http.test.js:6-28 |
| CLI-CORE-80 | isUnavailableError true for 404, ECONNREFUSED, ENOTFOUND | ✅ | high | http.test.js:35-38 |
| CLI-CORE-81 | isUnavailableError true for EAI_AGAIN, ETIMEDOUT, ECONNRESET, EHOSTUNREACH, ENETUNREACH | ❌ | medium | 5 of the 7 codes are untested; removing one from the set passes |
| CLI-CORE-82 | isUnavailableError false for 5xx, bad JSON, undefined | ✅ | high | http.test.js:41-45 |
| CLI-CORE-83 | isUnavailableError false for serverTooOld (it must never trigger a fallback) | ✅ | high | wizard-data.test.js:44 a serverTooOld error rejects loadWizardData instead of giving empty lists, which isUnavailableError → true would do |
| CLI-CORE-84 | serverTooOld is not swallowed by callers | ✅ | high | wizard-data.test.js:39 a 5xx and :44 serverTooOld reject loadWizardData; :34 unreachable still gives empty lists (mutation-verified). Fixed (B2) |
| CLI-CORE-85 | reporter.line / partial / error / detail (detail only when verbose) | ❌ | low | createConsoleReporter is never tested; features.test.js:127 uses its own silent stub |
| CLI-CORE-86 | README Install: `npm install -g @keenmate/pureadmin` / `npx @keenmate/pureadmin` (bin mapping) | ❌ | medium | Tests spawn bin/pureadmin.js directly; nothing checks package.json `bin` or `files` |
| CLI-CORE-87 | CHANGELOG: "Commands no longer call process.exit" | ⚠ | low | True for commands; the wizard (documented) and cli.js usage() still exit directly. No test guards it. |
| CLI-CORE-88 | CHANGELOG: "errors now exit 1 and are printed once by cli.js" | ⚠ | medium | Exit 1 is asserted (CLI-CORE-1). "Once" is never asserted (no occurrence count on stderr). |
| CLI-CORE-89 | The first-describe cli tests use the real HOME and default server | 👟 | medium | cli.test.js:69 / :74 still use the real HOME and accept either output ('profile(s)' or 'No company'). :170 "create with name but no server still runs" has no assertion at all. The `--help` publish tests moved to help-cli.test.js (sandboxed) |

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
The only end-to-end create test (cli.test.js:268) ends at `validateUnknownFlags`, before anything is copied or written.
Update 2026-12-01: create-cli.test.js runs the binary against a stub server serving template ZIPs (download, substitution, data-pa, themes, fallbacks, install/theme failures); template-sources.test.js covers getTemplateSource / getTemplateFile; app-settings.test.js covers toAppSettings; icons.test.js covers resolveIconMarkup / resolveIconAttr; wizard-data.test.js covers the wizard's data load. createApp's recipe steps, scaffold and install success paths are still untested.
"E2E only" means covered by ../pure-admin-templates-tests (apps.json matrix). It does not count as coverage here. The E2E matrix has no `--lucide`, `--fluent-ui`, `--default-mode`, `--default-variant` or `--name` app.

| ID | Feature (one line) | Status | Risk | Evidence (test file:line + what it asserts) or gap |
|---|---|---|---|---|
| CLI-CREATE-1 | `create <name>` runs the non-interactive create (real binary) | ✅ | medium | cli.test.js:268-277 spawns bin, asserts exit 1 + `unknown flag(s)`; create-cli.test.js:105 builds a whole app from a stub server, status 0 |
| CLI-CREATE-2 | `create` with no name starts the wizard | ❌ | medium | No test. The wizard needs a TTY (@clack). |
| CLI-CREATE-3 | `create()` throws "create requires an app name" | ❌ | low | Not reachable from the CLI (cli.js routes a missing name to the wizard). Untested. |
| CLI-CREATE-4 | `--default-mode` other than light/dark/auto is rejected before any work | ❌ | medium | apps-commands.js:15. No test passes a bad value. CHANGELOG cites it as the example of a fixed wizard error. |
| CLI-CREATE-5 | `--default-mode` value → ctx.defaultMode → `__DEFAULT_MODE__` (default "auto") | ⚠ | medium | preparators.test.js:125 checks that setDefaultTheme copies ctx.defaultMode. The manager's `opts.defaultMode \|\| 'auto'` wiring is untested. |
| CLI-CREATE-6 | `--default-variant` → `__DEFAULT_VARIANT__` | ⚠ | medium | preparators.test.js:130 asserts only the empty case (`''`). The flag-set value is never asserted. |
| CLI-CREATE-7 | `--template <id>` selects template; default `svelte-sveltekit` | ✅ | medium | app-settings.test.js:44 `--template` wins, :54 preset, :63 company, :73 config.create, then the default `svelte-sveltekit` (mutation-verified) |
| CLI-CREATE-8 | `--template-path`: local template.json is the recipe (features read from it) | ✅ | high | cli.test.js:275 asserts `supports: --profile-panel`, which comes from the local template.json features |
| CLI-CREATE-9 | `--template-path` without template.json → recipe from API, else bundled | ❌ | low | template-sources-provider.js:36-38 untested |
| CLI-CREATE-10 | `--template-path` to a missing dir → "Template path not found" | ❌ | low | apps-manager.js:315 untested |
| CLI-CREATE-11 | Copy `template/` subfolder, else whole dir (legacy layout) | ⚠ | high | create-cli.test.js:105 the ZIP's `template/` subfolder is copied (README.md, index.html, src/ asserted). The legacy whole-dir layout is untested |
| CLI-CREATE-12 | Copy excludes node_modules/.svelte-kit/dist/.git/build/_build/deps | ⚠ | low | files.test.js:34 asserts that copyDirSync honours an exclude list. The BUILD_OUTPUT_NAMES list is not asserted. |
| CLI-CREATE-13 | `scaffold.runFirst` runs scaffold before copying; template merges over it (mergeMove) | ❌ | medium | E2E only (Phoenix) |
| CLI-CREATE-14 | Files/folders named with placeholders are renamed (`__APP_ID_SNAKE___web` → `my_app_web`) | ✅ | high | create-cli.test.js:126 `template/src/__APP_ID_SNAKE__/Nav.svelte` lands at `src/my_app/Nav.svelte` (mutation-verified) |
| CLI-CREATE-15 | mergeMove dir-vs-file conflict throws a clear error | ❌ | low | app-files-provider.js:42 |
| CLI-CREATE-16 | template.json / template.helper.js removed from generated app | ✅ | medium | create-cli.test.js:119-120 no template.json / template.helper.js in the app |
| CLI-CREATE-17 | `--name` display name > company.name > Title-Case(app name) | ✅ | medium | app-settings.test.js:44 `--name` → 'Flag Name', :63 company.name 'Acme', :73 Title Case 'My App' |
| CLI-CREATE-18 | `--themes` list; precedence flag > preset.themes > company.defaultThemes > config.create.defaultThemes > `corporate,audi,dark` | ✅ | medium | app-settings.test.js:44/:54/:63/:73 themeIds per tier with conflicting values, default `corporate,audi,dark`, provenance strings (mutation-verified) |
| CLI-CREATE-19 | `--theme` default theme > preset > company > first of themes | ✅ | medium | app-settings.test.js:44/:54/:63 defaultTheme flag-b / preset-b / company-b; :73 first of the themes, `corporate` |
| CLI-CREATE-20 | copyright: preset > company > config.create > display name | ⚠ | low | app-settings.test.js:54 preset, :63 company, :73 config.create. The display-name fallback is not asserted |
| CLI-CREATE-21 | logo resolution (preset > company > config.create, else '') | ⚠ | low | preparators.test.js:87-98 asserts setLogo, including the '' default. The resolution itself is untested. |
| CLI-CREATE-22 | Core promise: CLI flags > preset > company > config.create (resolveWithSource) | ✅ | high | app-settings.test.js:44-83 toAppSettings with conflicting flag, preset, company and config.create values, incl. provenance (mutation-verified) |
| CLI-CREATE-23 | `--font-awesome` → provider font-awesome | ✅ | low | icons.test.js:6 asserts provider + source |
| CLI-CREATE-24 | FA markup: Svelte `<i class="fa-solid fa-X">`, Phoenix `<.faicon name="X" />` (1.4 change) | ✅ | high | icons.test.js:154 exact markup: FA svelte `<i class="fa-solid fa-rocket"></i>`, elixir `<.faicon name="rocket" />`; create-cli.test.js:113/:130 in a generated file |
| CLI-CREATE-25 | FA name map + `fa-<name>` fallback | ❌ | low | FONT_AWESOME_ICONS untested |
| CLI-CREATE-26 | `--lucide` → provider lucide | ✅ | low | icons.test.js:12 |
| CLI-CREATE-27 | Lucide Svelte markup `<Rocket size={18} />` + used-icon tracking | ✅ | high | icons.test.js:154 `<Rocket size={18} />`; :168 the used-icon map is `[['Rocket','rocket']]` (mutation-verified: import tracking) |
| CLI-CREATE-28 | `__EXTRA_IMPORTS__` replaced per file with that file's Lucide imports (empty for other providers) | ✅ | high | create-cli.test.js:126-135 exact Nav.svelte: FA → empty import block, Lucide → `import Rocket from '@lucide/svelte/icons/rocket';` (mutation-verified: lucide imports not added) |
| CLI-CREATE-29 | Lucide adds `@lucide/svelte@next` to installed deps | ❌ | medium | apps-manager.js:510 |
| CLI-CREATE-30 | Lucide for Phoenix: `<.icon name="lucide-X">` + resolveIconAttr `lucide-X` (1.4 headline) | ✅ | high | icons.test.js:154 elixir `<.icon name="lucide-rocket" class="size-5" />`; :178 resolveIconAttr → `lucide-rocket` (mutation-verified: Lucide Phoenix path / attr) |
| CLI-CREATE-31 | `--heroicons` → provider heroicons | ✅ | low | icons.test.js:17 |
| CLI-CREATE-32 | Heroicons markup `<.heroicon name="rocket-launch">` (hero- prefix stripped); attr keeps `hero-` | ✅ | medium | icons.test.js:154 `<.heroicon name="rocket-launch" class="size-5" />`; :176 attr `hero-rocket-launch` |
| CLI-CREATE-33 | `--fluent-ui` → provider fluent-ui | ✅ | low | icons.test.js:22 |
| CLI-CREATE-34 | `--fluent-ui` produces Fluent markup | ❌ | medium | **Not implemented.** resolveIconMarkup/resolveIconAttr have no fluent-ui branch and fall through to FontAwesome `<i class="fa-solid …">`. Docs/help say "Fluent UI icons". |
| CLI-CREATE-35 | `--no-icons` → provider none | ✅ | low | icons.test.js:27 |
| CLI-CREATE-36 | `--no-icons` + provider flag → error (raised before scaffolding) | ✅ | medium | icons.test.js:33,40 assert the message. Unit test only; the phase-1 call site is untested. |
| CLI-CREATE-37 | `--no-icons`: `__ICON:x__` → '' and empty `icon=""` attrs / blank runs stripped | ⚠ | medium | icons.test.js:154 provider none → ''. stripEmptyIconAttributes (empty `icon=""`, blank runs) is untested; E2E only (test-19/20/21) |
| CLI-CREATE-38 | Icon precedence: no-icons > lucide > heroicons > fluent > fa > preset > company > template default > none | ✅ | medium | icons.test.js:47-150 cover each tier |
| CLI-CREATE-39 | Several provider flags (e.g. `--lucide --font-awesome`) → silently picks one | ❌ | low | No error and no test. Only the `--no-icons` conflict is checked. |
| CLI-CREATE-40 | Two-phase icon resolution: with no flag, template default is applied after the recipe loads | ⚠ | medium | The function is asserted (icons.test.js:59). The manager's phase-1 "pending" and phase-2 re-resolve (apps-manager.js:73,215) are untested; this was the registr-smluv bug. |
| CLI-CREATE-41 | Synthetic feature flags `icons`/`font-awesome`/`heroicons`/`lucide` for `if`/`unless` steps | ❌ | medium | apps-manager.js:450-454 untested |
| CLI-CREATE-42 | `--profile-panel` / `--settings-panel` enable features | ✅ | medium | features.test.js:24 (profile-panel via opts). settings-panel only by analogy. |
| CLI-CREATE-43 | profilePanel/settingsPanel/fontAwesome from preset/company/config.create | ❌ | low | toAppSettings untested |
| CLI-CREATE-44 | `--company <id>` loads company profile | ✅ | medium | app-settings.test.js:63 `company: 'acme'` → template, themes, default theme, display name and copyright from the profile. E2E also (`--company keenmate`) |
| CLI-CREATE-45 | Unknown `--company` / `--preset` id is rejected | ✅ | medium | app-settings.test.js:91 `Company "acmee" not found` / `Preset "quik" not found`, each with the available names (mutation-verified). Unit only; the exit code is not spawned. Fixed (B3, this part) |
| CLI-CREATE-46 | Workspace lookup: longest prefix, case-insensitive, either slash, string shorthand | ✅ | medium | app-settings.test.js:14-17 deepStrictEqual on both forms |
| CLI-CREATE-47 | Workspace lookup returns null outside every workspace / no workspaces | ✅ | low | app-settings.test.js:19-22 |
| CLI-CREATE-48 | Workspace prefix respects folder boundary (`C:/Git/KMX` ≠ `C:/Git/KM`) | ✅ | low | app-settings.test.js:26 `C:/Git/KMX/app` → null; the exact folder and a trailing-slash workspace still match (mutation-verified). Fixed (B7) |
| CLI-CREATE-49 | Workspace defaultCompany used when no `--company` (toAppSettings wiring + provenance) | ✅ | medium | app-settings.test.js:85 cwd `C:/work/app` → companyId 'acme', provenance `workspace "C:/work" defaultCompany` |
| CLI-CREATE-50 | `--preset <name>` reads `config.presets` | ✅ | medium | app-settings.test.js:54 `preset: 'quick'` read from `config.presets` beats the company (mutation-verified: preset ignored) |
| CLI-CREATE-51 | Wizard-saved presets usable with `--preset` | ❌ | high | **Open (B3)**: `--preset` still reads `config.presets`; the wizard and `presets show/list/delete` use `createPresets`. A saved preset is still ignored by `create --preset` (and is now an unknown-preset error). Needs a decision |
| CLI-CREATE-52 | preset.features override resolved features | ✅ | medium | features.test.js:66 |
| CLI-CREATE-53 | preset.pages > recipe.defaultPages > `[dashboard]` | ❌ | medium | apps-manager.js:383 |
| CLI-CREATE-54 | `--no-install` skips install and adds `<pm> install` to next steps | 👟 | medium | Passed by every create-cli.test.js run, but those templates have no package.json, so nothing would install anyway. The `<pm> install` next step is asserted only after a failed install (:192). (The flag is `--no-install`; `--skip-install` does not exist.) |
| CLI-CREATE-55 | `--no-build` skips initial build | ❌ | medium | **Dead flag**: no code reads `opts.noBuild` in create (only themes pack). Docs promise it. |
| CLI-CREATE-56 | `--no-makefile` skips Makefile generation | ❌ | medium | **Dead flag**: no code reads `opts.noMakefile`. Docs promise it. |
| CLI-CREATE-57 | `--verbose`/`-v` debug output | ❌ | low | — |
| CLI-CREATE-58 | Unknown flag rejected before scaffold/copy, nothing written, lists supported template flags | ✅ | high | cli.test.js:268-277: exit 1, `/unknown flag\(s\): --profil-panel/`, `/supports: --profile-panel/`, workDir empty |
| CLI-CREATE-59 | Unknown flag rejected on the scaffold-from-scratch path (no --template-path) | ⚠ | medium | cli.test.js:42-53: OR-substring (`unknown flag` \|\| `--bogus-flag`). Uses the real ~/.pureadmin.json (no HOME sandbox), no exit-code check, no no-writes check. |
| CLI-CREATE-60 | Template-declared flags (`cli` string, `cli[]` entries, `cliDisable`) accepted as known | ⚠ | medium | Only the `cli` string form is exercised (cli.test.js:275). Array and `cliDisable` are untested. |
| CLI-CREATE-61 | Flags of other commands (`--offline`, `--output`, `--path`, `--local`, `--dir`, `--version`) rejected for create | ❌ | low | **Gap**: knownOpts = getFlagSpecs() across all commands, so a stray `--offline` passes silently |
| CLI-CREATE-62 | Passthrough flag before the app name (`create --bare my-app`) | ❌ | low | **Bug-prone**: the unknown flag consumes `my-app` as its value, so the wizard runs. A value flag with no value (`--template` last) becomes `true`. |
| CLI-CREATE-63 | `__CREATE_COMMAND__`: reproducible command incl. resolved workspace company + passthrough flags | ⚠ | medium | preparators.test.js:142 asserts only that setCreateCommand copies ctx.createCommand. buildCreateCommand is untested. |
| CLI-CREATE-64 | Template prepare() may override CREATE_COMMAND | ❌ | low | apps-manager.js:227 |
| CLI-CREATE-65 | Default source: download template ZIP, extract, read template.json → recipe + templateDir | ✅ | high | create-cli.test.js:105 the stub serves a template ZIP; the app is built from it, status 0 |
| CLI-CREATE-66 | ZIP 404 → recipe API fallback | ✅ | high | template-sources.test.js:23 ZIP 404 → the recipe from `/api/tools/templates/<id>` (mutation-verified) |
| CLI-CREATE-67 | Server unreachable → ZIP → recipe API → bundled recipe | ✅ | medium | template-sources.test.js:36 unreachable → bundled recipe (version equals templates/svelte-sveltekit.json); :29 ZIP 404 + recipe 404 → bundled (mutation-verified: recipe 404 no fallback) |
| CLI-CREATE-68 | ZIP 5xx is an error, NOT a fallback (1.4 promise) | ✅ | high | create-cli.test.js:152 ZIP 503 → status 1, `HTTP 503`, no app dir, no recipe request (mutation-verified) |
| CLI-CREATE-69 | Broken ZIP is an error, not a fallback | ✅ | medium | create-cli.test.js:173 not a ZIP → status 1, `could not be extracted`, no temp folder left (mutation-verified). Fixed (B14) |
| CLI-CREATE-70 | ZIP without template.json → "has no template.json" error, extract dir removed | ✅ | medium | create-cli.test.js:166 status 1, `Template ZIP for "nozip" has no template.json`, no temp folder left |
| CLI-CREATE-71 | Recipe API 5xx → error (not bundled) | ✅ | medium | create-cli.test.js:160 ZIP 404 then recipe 500 → status 1, `HTTP 500 from /api/tools/templates/recipe500` (mutation-verified) |
| CLI-CREATE-72 | No recipe anywhere → null recipe → default `npx sv create` scaffold | ❌ | low | — |
| CLI-CREATE-73 | Downloaded template temp folder removed on success and on failure (1.4 promise) | ✅ | medium | create-cli.test.js:123 on success, :166/:173 on failure: no `pureadmin-template-<id>-*` left in tmp (mutation-verified) |
| CLI-CREATE-74 | mergeTemplateManifest: template.json features/pageTypes/name/placeholders/instructions/scaffold win over recipe | 👟 | medium | Runs in cli.test.js:268 and create-cli.test.js:105, but recipe and manifest are the same file in both, so a broken merge cannot fail them |
| CLI-CREATE-75 | Helper lookup: template dir first, then bundled templates/<id>/template.helper.js | ✅ | medium | Template dir: create-cli.test.js:111 `greeting: hello` comes from the ZIP's helper. Bundled fallback: cli.test.js:268 (would fail with "no helper.prepare()") |
| CLI-CREATE-76 | Missing prepare() / helper load error → clear error | ❌ | low | loadTemplateHelper errors untested |
| CLI-CREATE-77 | Step template files: template dir → server → bundled (404/unreachable only; 5xx throws) | ⚠ | medium | template-sources.test.js:42 server 404 → bundled copy, 5xx → rejects `HTTP 500` (mutation-verified: template file 5xx falls back). Template dir first, and a file the server serves, are untested |
| CLI-CREATE-78 | Package manager auto-detect pnpm > bun > npm (README promise) | ⚠ | medium | create-cli.test.js:192 a fake `pnpm` first on PATH is the one used (`pnpm install failed`). The bun / npm order is untested |
| CLI-CREATE-79 | Scaffold command: recipe.scaffold.command (substituted) with `--no-install` → `--install <pm>` unless --no-install; default sv create | ❌ | high | Every API-recipe create. Untested. |
| CLI-CREATE-80 | Scaffold fallback command on failure; "Scaffold failed …" when both fail | ❌ | medium | runScaffold untested |
| CLI-CREATE-81 | `__SCAFFOLD_FLAGS__` built from disabled/enabled features | ✅ | medium | features.test.js:75,86,92 exact strings (buildScaffoldFlags). Placeholder wiring: preparators.test.js:134. |
| CLI-CREATE-82 | Install: `<pm> install` then `<pm add> deps` (bun add / pnpm add / npm install) | ⚠ | medium | create-cli.test.js:192 only that a failing `pnpm install` is reported. The `<pm add>` deps step is never reached |
| CLI-CREATE-83 | Default deps (svelte-pure-admin, pure-admin-core @latest); `dependencies:false` or no root package.json skips install | ❌ | medium | apps-manager.js:493-509 |
| CLI-CREATE-84 | Failed install → "App created, but incomplete", `<pm> install` in next steps, exit 1 (1.4 headline) | ✅ | high | create-cli.test.js:192 fake failing pnpm: status 1, `App created, but incomplete`, `- pnpm install failed`, next steps include `pnpm install` (mutation-verified: install failure not a problem, incomplete app exits 0, next steps omit install) |
| CLI-CREATE-85 | Failed theme install → problem listed, exit 1 | ✅ | high | create-cli.test.js:180 `--themes audi,broken`, broken's download 500s: status 1, `1 theme(s) failed to install`, the app is kept (mutation-verified) |
| CLI-CREATE-86 | Theme names: unreachable → derived defaults; other errors are reported (1.4 promise) | ❌ | medium | apps-manager.js:357-369 untested |
| CLI-CREATE-87 | Writes pureadmin.json `{themesDir, themes:{id:{}}}` (recipe.themeSetup.themesDir or default) and runs themes install | ✅ | medium | create-cli.test.js:121-122 pureadmin.json `themes: { audi: {} }`, static/themes/audi/dist/audi.css installed |
| CLI-CREATE-88 | Next steps: recipe.instructions substituted, `npm run` → `<pm> run`, manual install inserted | ⚠ | low | create-cli.test.js:214 the manual `pnpm install` step is inserted after a failed install. Recipe instructions and the `npm run` rewrite are not asserted |
| CLI-CREATE-89 | `substituteVars`: every ctx.placeholders key replaces `__KEY__`; null → '' | ✅ | high | create-cli.test.js:105 README: `# My App`, a helper-set placeholder, and no `__X__` left |
| CLI-CREATE-90 | substituteInFiles: only listed extensions + Makefile; skips build dirs | ⚠ | medium | create-cli.test.js:105/:126 .md and .svelte files substituted. The extension list and the build-dir skips are not asserted |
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
| CLI-CREATE-106 | Strip HTML `<!-- data-pa="x" -->` blocks of disabled features, keep enabled | ✅ | high | features.test.js:106-131 asserts the disabled block is gone and the enabled one kept. End to end: create-cli.test.js:105 removed, :146 kept with `--profile-panel` (mutation-verified: data-pa points never removed) |
| CLI-CREATE-107 | Strip JS `// data-pa` and HEEx `<%!-- data-pa --%>` blocks | ❌ | medium | Only the HTML form is tested; HEEx (Phoenix) is E2E only |
| CLI-CREATE-108 | Every block of a disabled point in a file is removed | ✅ | medium | create-cli.test.js:116 the second `profile-panel` block is gone too, the text between them kept (mutation-verified). Fixed (B10) |
| CLI-CREATE-109 | Template points use the final flags (requires chain + synthetic icon flags) | ⚠ | low | create-cli.test.js:105/:146 the `--profile-panel` flag decides the point. The requires chain and the synthetic icon flags are not used |
| CLI-CREATE-110 | helpers.set / derive / setApp* / setCopyright / setLogo / setPackageManager / setDefaultTheme / setScaffoldFlags / setCreateCommand | ✅ | medium | preparators.test.js:38-171 exact values |
| CLI-CREATE-111 | setThemeIds / setThemeOptions / setThemesConfig / setUserDefaults / setSidebarItems (legacy) / prepareLateBound | ⚠ | medium | prepareDefault asserts only a key count ≥ 15 (preparators.test.js:253). The values and the late-bound setters are not asserted. |
| CLI-CREATE-112 | helpers.get* collectors (sidebar, profile, brand, footer, themeOptions, createSummary) | ✅ | medium | preparators.test.js:175-251. getNavbarItems is not tested. |
| CLI-CREATE-113 | setProfiles: README ORG_PROFILE / APP_PROFILE with provenance; describeDemoPages | ❌ | medium | Untested. Also: provenance.defaultVariant is never set, so the "Default variant" row has no source. |
| CLI-CREATE-114 | Deprecated aliases `collect*`, `resolveFA`, `resolveHero` (template contract) | ⚠ | high | preparators.test.js:267-277 asserts identity for 6 collect* + 2 resolve*; create-cli.test.js:138 `helpers.collectSidebarItems === helpers.getSidebarItems` as a template sees it (mutation-verified: collect alias removed). `collectNavbarItems` is still missing from the assertion. |
| CLI-CREATE-115 | `ctx.themesData` getter/setter alias of `ctx.themes` (template contract, release-notes promise) | ✅ | high | create-cli.test.js:138 the template's prepareLate writes `ctx.themesData === ctx.themes` into the README → `true` (mutation-verified) |
| CLI-CREATE-116 | `helpers.resolveIconAttr` (FA / heroicons / lucide-Svelte / lucide-Elixir / none) | ✅ | high | icons.test.js:174 FA, heroicons, lucide-Svelte, lucide-Elixir and none (mutation-verified: Lucide attr) |
| CLI-CREATE-117 | ctx contract: prepare(ctx, helpers) then prepareLate after ctx.themes/pages/pageTypes set; operations used by `call` | ⚠ | medium | create-cli.test.js:105 prepare sets a placeholder; prepareLate sees ctx.themes (`themes: audi`). `operations` used by `call` are untested |
| CLI-CREATE-118 | naming helpers (splitWords, snake/kebab/Pascal/camel/Title, flagToOpt) | ✅ | low | naming.test.js:9-128 |
| CLI-CREATE-119 | Wizard: loads templates/themes, builds opts, saves lastCreate, offers preset save | ⚠ | medium | wizard-data.test.js:29 loadWizardData returns the templates + theme slugs; a 5xx is now an error, not "0 templates" (:39). Prompts, opts, lastCreate and the preset save are untested. Heroicons still cannot be picked |
| CLI-CREATE-120 | Wizard reports a `create` failure instead of "Done!" (1.4 fix) | ❌ | medium | — |
| CLI-CREATE-121 | `help create` lists `--heroicons`, `--no-icons`, `--default-mode`, `--default-variant` (1.4 promise) | ✅ | low | help-cli.test.js:55 every create flag appears in `help create` |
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
- Update 2026-12-01: both points are fixed. The two tests now await `withTempProject`, and themes-registry.test.js runs `add` / `install` / `update` / `ci` through the binary against a stub registry.

| ID | Feature (one line) | Status | Risk | Evidence (test file:line + what it asserts) or gap |
|---|---|---|---|---|
| CLI-THEMES-1 | `themes` with no args prints themes command help | ⚠ | low | cli.test.js:64-67 asserts output contains "list" and "show". These substrings are weak: global usage would also match |
| CLI-THEMES-2 | `themes <sub> --help` shows help, does not run sub | ✅ | medium | help-cli.test.js:27-38 (sandboxed): `themes publish --help` / `-h` show help, upload nothing, pack nothing (mutation-verified). Only `publish` is exercised, not add/install/ci |
| CLI-THEMES-3 | `themes help <sub>` (router-level) prints subcommand help | ❌ | low | Router branch themes-commands.js:67-75 with `rest[0]` never runs |
| CLI-THEMES-4 | `help add` resolves to `themes add` help | ✅ | low | cli.test.js:86-91 output includes "themes add" |
| CLI-THEMES-5 | Unknown `themes <word>` falls back to legacy "bare slugs → add" | ❌ | medium | themes-commands.js:115, no test. Hazard: `themes remove audi` (documented in README) tries to add a theme named "remove" |
| CLI-THEMES-6 | `themes list` fetches /api/themes and prints count + name/slug/version/tags | ❌ | low | browse-commands.js:8-24, no HTTP stub |
| CLI-THEMES-7 | `themes list` server unreachable → exit 1 | ❌ | low | Only `versions` is tested for unreachable (CLI-THEMES-17) |
| CLI-THEMES-8 | `themes list --local` lists declared slugs, version, mode, installed/not installed, "(no lock)" tag | ❌ | medium | themes-commands.js:121-159; output never asserted |
| CLI-THEMES-9 | `themes list --local` with no themes prints "No themes configured" hint, exit 0 | ❌ | low | — |
| CLI-THEMES-10 | `themes list --local` with malformed pureadmin.json → `Cannot parse`, exit 1, no stack trace | ✅ | medium | cli.test.js:281-288: status 1, stderr /Cannot parse .*pureadmin\.json/, no "at " frame (real binary) |
| CLI-THEMES-11 | `themes list --local` flags `.pureadmin.json` path entries as "(local override)" | ❌ | low | The layerTag ternary has identical branches (dead logic); untested |
| CLI-THEMES-12 | `themes show <id>` prints details, variants, markdown content, download/detail URLs | 👟 | low | server.test.js:22 and config-cli.test.js run `themes show audi` against a stub (status 0), but the printed details are not asserted |
| CLI-THEMES-13 | `themes show` without slug → error, exit 1 | ⚠ | low | cli.test.js:296-300: status 1 + /requires a theme slug/. The message now says `themes show` (it said "info"), but the regex doesn't pin the name |
| CLI-THEMES-14 | `themes show <unknown>` (404) → error, exit 1 | ❌ | low | — |
| CLI-THEMES-15 | `themes versions <id>` lists versions, marks latest | ❌ | low | — |
| CLI-THEMES-16 | `themes versions` without slug → error, exit 1 | ❌ | low | — |
| CLI-THEMES-17 | `themes versions foo` with unreachable server → exit 1 | ⚠ | medium | cli.test.js:232-235 asserts status 1 only. There is no stderr check, so any crash (e.g. a TypeError) also passes |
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
| CLI-THEMES-31 | `themes add <id>` resolves the core-compatible release (getThemeRelease with core_version) | ✅ | high | themes-registry.test.js:95 project core `^2.5.0` → request `/api/themes/audi?core_version=2.5.0` (mutation-verified: provider core_version dropped) |
| CLI-THEMES-32 | `themes add` downloads exactly the version it locks (not absolute latest) | ✅ | high | themes-registry.test.js:84 the only download is `/api/themes/audi/download?version=2.1.0`, the version it locks (mutation-verified) |
| CLI-THEMES-33 | `themes add` writes declaration `{}` to pureadmin.json and lock entry {version, content_sha, fetched_at, source:'remote'} | ⚠ | high | themes-registry.test.js:84 pureadmin.json `themes: { audi: {} }`, lock version 2.1.0 + content_sha (mutation-verified: content_sha dropped). fetched_at and source are not asserted |
| CLI-THEMES-34 | `themes add --offline` writes `{ offline: true }` declaration | ❌ | low | — |
| CLI-THEMES-35 | `themes add --dir/--themes-dir` sets themesDir in pureadmin.json and target dir | ❌ | low | — |
| CLI-THEMES-36 | `themes add a b` partial failure: successes saved, then error listing failures | ✅ | high | themes-registry.test.js:104 `add audi nope`: status 1, `1 of 2 theme(s) could not be added: nope`, audi still in pureadmin.json and the lock (mutation-verified) |
| CLI-THEMES-37 | `themes add` for a theme it couldn't add exits 1 (1.4 promise) | ✅ | high | themes-registry.test.js:104 status 1 from the binary (mutation-verified: add partial failure exits 0) |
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
| CLI-THEMES-54 | `themes install` valid registry lock → downloads exactly the locked version, lock untouched | ✅ | high | themes-registry.test.js:114 the download is `?version=2.0.0` (the locked one), lock byte-identical |
| CLI-THEMES-55 | `themes install` declared theme missing from lock → resolves with core_version, downloads, writes lock entry | ⚠ | high | themes-registry.test.js:125 lock written with version 2.1.0 + content_sha. The `core_version` query is asserted only for add (no package.json here) |
| CLI-THEMES-56 | `themes install` heals a leaked path-source lock entry for a registry declaration | ❌ | medium | 1.3.1 promise; untested (only the override-on-valid-lock case is tested) |
| CLI-THEMES-57 | `themes install` .pureadmin.json override on valid registry lock: files from path, lock byte-identical | ✅ | high | themes.test.js:203-214: lock unchanged + installed theme.scss content |
| CLI-THEMES-58 | `themes install` override + no lock entry: resolves from registry into lock, files from path | ❌ | medium | themes-manager.js:229-238 |
| CLI-THEMES-59 | `themes install` local-only (.pureadmin.json-only) theme copied, never locked | ✅ | high | themes-registry.test.js:145 a `.pureadmin.json`-only path theme is copied to static/themes/mine, no lockfile written |
| CLI-THEMES-60 | `themes install` base `path` theme: copies, writes lock {source:path, version} only when changed | ❌ | medium | themes-manager.js:128-144 |
| CLI-THEMES-61 | `themes install` base path + personal override: files from override, lock keeps base path | ❌ | medium | themes-manager.js:150-174 |
| CLI-THEMES-62 | `themes install` prunes lock entries not declared in pureadmin.json | ✅ | medium | themes-registry.test.js:133 the undeclared `gone` entry is removed from the lock (mutation-verified) |
| CLI-THEMES-63 | `themes install` writes the lock only when something was resolved/healed/pruned | ✅ | medium | Writes: themes-registry.test.js:125 (resolved), :133 (pruned). No write: :114 and themes.test.js:204 (lock byte-identical) |
| CLI-THEMES-64 | `themes install` with any failure → "N theme(s) failed to install", exit 1 | ✅ | high | themes-registry.test.js:156 a locked theme whose download 500s → status 1 (mutation-verified). The "N theme(s) failed" text is not asserted |
| CLI-THEMES-65 | `themes install` announces core version only when something resolves fresh | ❌ | low | — |
| CLI-THEMES-66 | `create` runs installThemes on the new app; theme failure → problem + exit 1 | ✅ | medium | create-cli.test.js:180 a theme download 500 → problem listed, status 1 (mutation-verified) |
| CLI-THEMES-67 | `themes update` bumps each base-declared registry theme to latest core-compatible | ⚠ | high | themes-registry.test.js:166 lock bumped 2.0.0 → 2.1.0, download `?version=2.1.0`. The core-compatible resolution is not exercised (no package.json) |
| CLI-THEMES-68 | `themes update` skips download when content_sha unchanged | ✅ | medium | themes-registry.test.js:181 lock sha equals the server's → no download request (mutation-verified) |
| CLI-THEMES-69 | `themes update` never writes pureadmin.json / .pureadmin.json | ✅ | high | themes-registry.test.js:166 pureadmin.json and .pureadmin.json byte-identical after update |
| CLI-THEMES-70 | `themes update` with personal override: lock updated, disk download skipped | ❌ | medium | — |
| CLI-THEMES-71 | `themes update` base path theme: re-reads manifest, re-copies, locks path version | ❌ | medium | — |
| CLI-THEMES-72 | `themes update` prunes undeclared lock entries | ❌ | medium | — |
| CLI-THEMES-73 | `themes update` with only .pureadmin.json themes prints "not updated" note | ❌ | low | — |
| CLI-THEMES-74 | `themes update` any failure → exit 1 (lock still saved for successes) | ⚠ | high | themes-registry.test.js:190 a theme the server doesn't know (404) → status 1 (mutation-verified). "Lock still saved for successes" is untested |
| CLI-THEMES-75 | `themes ci` with no declarations → hint, exit 0 | ❌ | low | — |
| CLI-THEMES-76 | `themes ci` lock missing / declared theme not in lock → fails before any work, hint to run `install`, exit 1 | ✅ | high | themes-registry.test.js:43 no lock: status 1, stderr names `audi` and `themes install`, no request made (mutation-verified) |
| CLI-THEMES-77 | `themes ci` lock entry without version treated as missing | ❌ | medium | — |
| CLI-THEMES-78 | `themes ci` downloads exactly the locked versions | ✅ | high | themes-registry.test.js:53 lock 2.0.0 → the only download is `?version=2.0.0` (mutation-verified: ci downloads latest) |
| CLI-THEMES-79 | `themes ci` ignores .pureadmin.json overrides | ❌ | medium | — |
| CLI-THEMES-80 | `themes ci` path-source lock entry: re-copies, prints CI hint on failure | ❌ | low | — |
| CLI-THEMES-81 | `themes ci` writes nothing | ✅ | high | themes-registry.test.js:43 the work dir still holds only pureadmin.json; :53 lock byte-identical after a successful ci |
| CLI-THEMES-82 | `themes ci` any download failure → exit 1 | ✅ | high | themes-registry.test.js:65 a locked theme whose download 500s → status 1 (mutation-verified) |
| CLI-THEMES-83 | `themes ci` fails on lock entries not declared / content_sha mismatch ("exactly cover", "out of sync") | ❌ | medium | Not implemented: extra lock entries are silently ignored, and content_sha is never checked against the downloaded ZIP |
| CLI-THEMES-84 | Malformed pureadmin.lock.json → Cannot parse, exit 1 (install/ci/update) | ⚠ | high | themes-registry.test.js:73 `themes ci` with a malformed lock: status 1, `Cannot parse …pureadmin.lock.json`. install / update with a bad lock are not run |
| CLI-THEMES-85 | `{ offline: true }` declaration changes install behaviour (airgapped) | ❌ | medium | Not implemented: install/ci/update download regardless; `offline` is only a label in list --local |
| CLI-THEMES-86 | getProjectConfig: legacy inline version in .pureadmin.json not hoisted to lock | ✅ | high | themes.test.js:43-74; the `it` is now `async` and awaits withTempProject, so a failing assertion fails the test |
| CLI-THEMES-87 | getProjectConfig: legacy inline version in pureadmin.json hoisted to lock as remote | ✅ | medium | themes.test.js:76-93, same fix (awaited) |
| CLI-THEMES-88 | Lockfile carries `_format: 1`, sorted by slug | ✅ | medium | config.test.js:138, :153-173 |
| CLI-THEMES-89 | String theme entry in .pureadmin.json promoted to {path} | ✅ | medium | config.test.js:66-92 |
| CLI-THEMES-90 | toLockEntry shape {version, content_sha, fetched_at ISO, source} | ⚠ | medium | version + content_sha: themes-registry.test.js:84/:125; source: themes.test.js:165-166 (add --shared). fetched_at is never asserted |
| CLI-THEMES-91 | getThemeRelease: `?core_version=` URL, maps latest→version, content_sha→contentSha | ✅ | high | themes-registry.test.js:95 `?core_version=2.5.0` URL; :84 latest → locked version, content_sha → lock (mutation-verified: provider core_version dropped, content_sha dropped) |
| CLI-THEMES-92 | getThemeRelease throws "API returned no theme entry" on empty response | ❌ | medium | — |
| CLI-THEMES-93 | downloadThemeZip uses `?version=` when given | ✅ | high | themes-registry.test.js:53/:84/:114 download URLs carry `?version=` (mutation-verified: add downloads latest not locked) |
| CLI-THEMES-94 | installRemoteTheme replaces existing theme folder, removes the ZIP | ⚠ | medium | themes-registry.test.js:53/:84 the theme folder ends up with the ZIP's files. Replacing an existing folder and removing the ZIP are not asserted |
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
| CLI-THEMES-106 | extractZip auto: unzip then tar, else "Could not extract ZIP — install unzip or tar…" | ⚠ | medium | Auto extraction succeeds in themes-registry.test.js, create-cli.test.js and theme-pack.test.js. The unzip → tar fallback and the "install unzip or tar" message are untested |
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
Update 2026-12-01: also test/theme-pack.test.js, template-pack.test.js (ZIPs checked against a JS mirror of the server's integrity check), themes-cli.test.js (validate/lint through the binary), publish-packages.test.js, publish-cli.test.js (real curl against a stub), help-cli.test.js.

| ID | Feature (one line) | Status | Risk | Evidence (test file:line + what it asserts) or gap |
|---|---|---|---|---|
| CLI-AUTHOR-1 | `themes build` (workspace): missing SCSS file -> reported + build throws "Build failed for N of M" | ✅ | high | theme-packaging.test.js:22 `assert.rejects(... /Build failed for 1 of 1 theme\(s\): broken/)` (in-process, via build-commands); theme-pack.test.js:101 through pack |
| CLI-AUTHOR-2 | `themes build` (workspace): sass compile error -> "failed", stderr shown, build throws | ❌ | high | Only the missing-SCSS branch is tested; the compileScss catch (theme-packaging-manager.js:124-128) never runs in a test. A regression that swallows sass errors would pass. |
| CLI-AUTHOR-3 | `themes build` (workspace): success compiles dist/<id>.css and reports "Built N theme(s)" | ❌ | medium | No test compiles any SCSS (no sass run in tests). |
| CLI-AUTHOR-4 | `themes build` single-theme mode (theme.json in cwd): uses exports.scss, streams sass output, throws on failure | ⚠ | medium | theme-pack.test.js:94 single theme, missing SCSS → `Build failed for t: SCSS not found` (it was a raw sass error). A real sass run, output streaming and the compile-failure path are untested |
| CLI-AUTHOR-5 | `themes build` with `node_modules` present adds `--load-path` | ❌ | low | sass-provider.js untested entirely. |
| CLI-AUTHOR-6 | `themes build`/`pack`/`lint` with unknown theme name fails up front ("Theme \"x\" not found") | ⚠ | low | Shared getWorkspaceTargets asserted only via `themes validate nope` (cli.test.js:302-307); build/pack/lint paths not exercised. |
| CLI-AUTHOR-7 | Build failure exits 1 from the real binary | ❌ | high | Only in-process `assert.rejects`; no spawn of `themes build` checking status 1. |
| CLI-AUTHOR-8 | `themes pack` runs build first and stops on build failure (no stale CSS packed) | ✅ | high | theme-pack.test.js:94 (single theme) and :101 (workspace): stale dist CSS, no SCSS; pack without --no-build rejects with "Build failed" and writes no ZIP (mutation-verified) |
| CLI-AUTHOR-9 | `themes pack --no-build` skips build | ✅ | low | publish-cli.test.js:26 a theme with no SCSS packs and publishes with --no-build; a build would fail with "SCSS not found" |
| CLI-AUTHOR-10 | `themes pack`: no CSS -> theme failed, pack throws "Pack failed for N of M" | ✅ | high | theme-packaging.test.js:46 rejects /Pack failed for 1 of 1 theme\(s\): nocss/ |
| CLI-AUTHOR-11 | `themes pack`: missing theme.json in a target -> failure | ❌ | low | Not tested. |
| CLI-AUTHOR-12 | `themes pack`: CSS url() to file not declared in theme.json -> error, pack fails | ✅ | high | theme-pack.test.js:108 an undeclared `url(../assets/img/bg.png)` → "Pack failed", output names the file (mutation-verified) |
| CLI-AUTHOR-13 | `themes pack`: theme.json declares file missing on disk -> error, pack fails | ✅ | medium | theme-pack.test.js:119 a declared font removed from disk → pack rejects, `declares files that are missing on disk` (mutation-verified) |
| CLI-AUTHOR-14 | `themes pack`: orphan files in assets/ -> warning only, still packs | ❌ | low | Not tested. |
| CLI-AUTHOR-15 | `themes pack`: undeclared JS asset -> error, pack fails | ❌ | low | Not tested; `.js` is not in ALLOWED_EXTS, so this branch looks unreachable (dead check). |
| CLI-AUTHOR-16 | `themes pack`: undeclared external domains -> warning; external_domains merged into manifest | ❌ | low | Not tested. |
| CLI-AUTHOR-17 | `themes pack`: url() rewriting to `../assets/...` for bundled assets | ❌ | medium | Not tested; a broken rewrite ships 404ing fonts. |
| CLI-AUTHOR-18 | `themes pack`: ZIP layout (theme.json, css/<id>.css, scss/<id>.scss, preview/, assets, README.md) and name `pure-admin-theme-<id>-<ver>.zip` | ✅ | high | theme-pack.test.js:78 name `pure-admin-theme-t-1.2.0.zip`; entries besides theme.json are exactly README.md, assets/fonts/b.woff2, css/t.css, scss/t.scss. preview/ is not covered |
| CLI-AUTHOR-19 | `themes pack`: enriched theme.json (manifestVersion 1.0, exports/colorVariants paths rewritten to css/, $schema removed) | ⚠ | medium | theme-pack.test.js:78 manifestVersion '1.0', exports.css → `css/t.css`. The colorVariants rewrite and the $schema removal are not asserted |
| CLI-AUTHOR-20 | `themes pack`: checksums (css, scss, assets, files, metadata, content_sha) match server verifier | ✅ | high | theme-pack.test.js:78 a JS mirror of the server's ThemeIntegrity: checksums.files equals the ZIP both ways, the metadata hash, content_sha (mutation-verified: content_sha sort reversed, README not in checksums.files, metadata field dropped). See low-risk note (a) under the bugs table |
| CLI-AUTHOR-21 | `themes pack --output <dir>` writes ZIPs there | ❌ | low | Not tested. |
| CLI-AUTHOR-22 | `themes pack` returns [{id, version, zipPath}] consumed by publish | ✅ | medium | theme-pack.test.js:82 `[[id 't', version '1.2.0', pure-admin-theme-t-1.2.0.zip]]` |
| CLI-AUTHOR-23 | `themes pack` with no themes found -> message, returns [] (exit 0) | ❌ | low | Not tested (inconsistent with `templates pack`, which throws). |
| CLI-AUTHOR-24 | `themes publish`: missing API key fails before packing | ✅ | medium | publish-cli.test.js:49 no key: status 1, `API key is required`, no ZIP, no request (mutation-verified: key checked after packing) |
| CLI-AUTHOR-25 | `themes publish`: pack failure stops upload | ✅ | high | publish-cli.test.js:58 a theme without CSS: status 1, `Pack failed`, no upload |
| CLI-AUTHOR-26 | `themes publish` uploads to `<base>/api/themes/upload` with field `theme` | ✅ | medium | publish-cli.test.js:26 POST `/api/themes/upload`, multipart `name="theme"; filename="pure-admin-theme-t-1.0.0.zip"` (real curl) |
| CLI-AUTHOR-27 | `themes publish --no-build` honoured | ✅ | low | publish-cli.test.js:26 a theme with no SCSS publishes with --no-build (status 0); a build would fail |
| CLI-AUTHOR-28 | `themes publish --help` shows help and does not publish | ✅ | high | help-cli.test.js:27-38 sandboxed, set up so a publish would succeed: zero uploads, no ZIP (mutation-verified) |
| CLI-AUTHOR-29 | API key precedence: `--api-key` > target apiKey > env > top-level config | ✅ | medium | config.test.js:298 flag > env > top-level config; publish-cli.test.js:26 target key sent, :40 `--api-key` wins (mutation-verified: API key order, target key beats --api-key) |
| CLI-AUTHOR-30 | publishPackages: 200 + JSON `status:"unchanged"` -> counted unchanged | ✅ | medium | publish-packages.test.js:56 `unchanged` per package and `1 unchanged` in the summary (mutation-verified: unchanged miscounted) |
| CLI-AUTHOR-31 | publishPackages: 200 + JSON -> "updated" | ✅ | medium | publish-packages.test.js:56 `updated` shown, `1 updated`, no throw |
| CLI-AUTHOR-32 | publishPackages: 200 with unreadable body is a failure, not "updated" | ✅ | high | publish-packages.test.js:64 an `<html>` body → `failed (unreadable response)`, rejects `1 upload(s) failed` (mutation-verified) |
| CLI-AUTHOR-33 | publishPackages: non-200 shows `failed (HTTP <status>)` | ✅ | medium | publish-packages.test.js:71 `failed (HTTP 500)`, the next package is still uploaded; publish-cli.test.js:68 the same through real curl (mutation-verified: status not shown) |
| CLI-AUTHOR-34 | publishPackages: 426 prints server message + upgrade command, counts failed | ✅ | medium | publish-packages.test.js:78 `upgrade required`, the server message, `Run: npm i -g …` (mutation-verified: 426 message hidden) |
| CLI-AUTHOR-35 | publishPackages: any failed upload -> throws "N upload(s) failed" (exit 1) | ✅ | high | publish-packages.test.js:64/:71 reject `1 upload(s) failed`; publish-cli.test.js:68 status 1 (mutation-verified: never throws) |
| CLI-AUTHOR-36 | publishPackages: ZIP missing -> failed | ✅ | low | publish-packages.test.js:87 `ZIP not found`, rejects |
| CLI-AUTHOR-37 | publishPackages: curl error is a per-upload failure, message shown without --verbose | ✅ | medium | publish-packages.test.js:93 the curl error text is shown with isVerbose false; rejects `1 upload(s) failed` |
| CLI-AUTHOR-38 | publishPackages: serverTooOld rethrown (aborts remaining uploads) | ✅ | medium | publish-packages.test.js:93 serverTooOld is rethrown as-is; publish-cli.test.js:75 end to end (mutation-verified) |
| CLI-AUTHOR-39 | uploadFile: curl failure error excludes API key, includes exit code | ✅ | high | uploads.test.js:15-19 asserts /curl exited with code/ and message lacks 'SECRET-KEY-123'. |
| CLI-AUTHOR-40 | uploadFile: sends Authorization + X-Pureadmin-Cli-Version headers, multipart field | ✅ | medium | publish-cli.test.js:26 the stub sees `authorization: Bearer target-key`, `x-pureadmin-cli-version` and multipart field `theme` |
| CLI-AUTHOR-41 | uploadFile: response headers passed to onResponseHeaders handler | ✅ | low | publish-cli.test.js:75 max-compat on the upload response → status 1 (mutation-verified: uploads not wired to max-compat) |
| CLI-AUTHOR-42 | parseCurlIncluded: status/headers/body, CRLF+LF, garbled -> status 0 | ✅ | medium | version-check.test.js:90-127, four cases with strictEqual; uploads.test.js:28, and :35 an `HTTP/1.1 100 Continue` preamble → 200 with the real headers and body (mutation-verified). Fixed (B5) |
| CLI-AUTHOR-43 | validate: theme.json not matching $schema -> error (ajv) | ✅ | high | theme-validate.test.js:89-92 status 'fail', detail mentions `name`. |
| CLI-AUTHOR-44 | validate: pack-added manifestVersion/checksums not reported as schema errors | ✅ | medium | theme-validate.test.js:93 doesNotMatch /manifestVersion/ (`checksums` not covered). |
| CLI-AUTHOR-45 | validate: matching schema -> pass | ✅ | low | theme-validate.test.js:95-96. |
| CLI-AUTHOR-46 | validate: $schema file not found -> warning | ❌ | low | Not tested. |
| CLI-AUTHOR-47 | validate: http(s) $schema skipped | ❌ | low | Not tested. |
| CLI-AUTHOR-48 | validate: required `--pc-primary-color` / `--pc-primary-color-hover` missing -> error | ✅ | high | theme-validate.test.js:125 `--pc-accent` / `--pc-accent-hover` give exactly `--pc-primary-color missing` + `--pc-primary-color-hover missing`; themes-cli.test.js:29 the binary exits 1 naming `--pc-primary-color` (mutation-verified) |
| CLI-AUTHOR-49 | validate: other required tokens (border-radius x3, text-color-1/2, main-bg, page-bg, border-color, --pa-btn-secondary-outline-color) | ⚠ | medium | theme-validate.test.js:120 the full list defined → no missing-token errors, so renaming an entry fails. Dropping one from the list passes |
| CLI-AUTHOR-50 | validate: all `--pc-palette-{1-9}` missing -> error | ✅ | high | theme-validate.test.js:132 only `--pc-color-N` → `--pc-palette-{1-9} none defined` (mutation-verified: palette names reverted, no-palette error dropped) |
| CLI-AUTHOR-51 | validate: some palette slots missing -> warning listing slots | ✅ | medium | theme-validate.test.js:136-138 7 slots → warning `palette slots missing: 8, 9`, no error |
| CLI-AUTHOR-52 | check: raw Sass (`$var`, `#{}`) in custom property -> error | ✅ | high | theme-validate.test.js:47-53 (2 leftovers, first `--pa-bad: $ci-gold`; `content: "$fine"` ignored); error severity at :100-103. |
| CLI-AUTHOR-53 | check: missing mode class (modeCssClass) | ✅ | high | theme-validate.test.js:55-69 deepStrictEqual incl. `.pc-mode-dark` absent while `.pc-mode-darker` exists. |
| CLI-AUTHOR-54 | check: missing variant class (variantCssClass, `.pa-color-*`) | ✅ | high | Same test: `.pa-color-blue (variant "blue")`. |
| CLI-AUTHOR-55 | missing mode/variant class reported as an error by validate | ❌ | medium | checkThemePackage severity for missingClasses unasserted (only the checkThemeCss list). |
| CLI-AUTHOR-56 | check: token read with no fallback, never defined -> warning | ✅ | medium | theme-validate.test.js:25-29 (fallback ref ignored), warn severity :100-103. Only `--pc-` exercised; `--pa-`/`--base-` and non-framework tokens (should be ignored) not given. |
| CLI-AUTHOR-57 | check: definition only in `@media print` doesn't count | ✅ | low | theme-validate.test.js:31-37 broken + fixed input. |
| CLI-AUTHOR-58 | check: dead override (`--pc-`/`--pa-` set in SCSS, never read); `--base-` and `//` comments excluded | ✅ | medium | theme-validate.test.js:39-45 deepStrictEqual. Warning severity in validate not asserted. |
| CLI-AUTHOR-59 | check: fonts.files family without @font-face | ✅ | medium | theme-validate.test.js:71-77. Warning severity in validate not asserted. |
| CLI-AUTHOR-60 | asset check: CSS url() to undeclared file -> validate error | ⚠ | high | Asserted on the pack side (theme-pack.test.js:108, same checkAssetManifest). `themes validate` reporting it as an error is not |
| CLI-AUTHOR-61 | asset check: declared file missing on disk -> validate error | ⚠ | medium | Asserted on the pack side (theme-pack.test.js:119). The validate error is not |
| CLI-AUTHOR-62 | asset check: orphan file in assets/ -> warning | ❌ | low | Not tested. |
| CLI-AUTHOR-63 | asset ref parsing: data:/http(s) skipped, `../`, query/hash stripped | ❌ | low | parseCssAssetRefs/getDeclaredAssets exported but untested. |
| CLI-AUTHOR-64 | `themes validate` command: any error -> throws "Validation failed: N error(s)" -> exit 1 | ✅ | high | themes-cli.test.js:29 binary: status 1, stderr `Validation failed: 1 error(s)`; :23 a valid theme exits 0 (mutation-verified) |
| CLI-AUTHOR-65 | `themes validate`: dist/<id>.css missing -> counted error | ❌ | medium | Not tested. |
| CLI-AUTHOR-66 | `themes validate`: malformed theme.json -> `Cannot parse <file>` | ✅ | low | themes-cli.test.js:37 validate and :45 lint: status 1, `Cannot parse …theme.json` (mutation-verified: validate/lint raw JSON.parse). Fixed (B6) |
| CLI-AUTHOR-67 | `themes validate nope` -> "Theme \"nope\" not found", exit 1 | ✅ | low | cli.test.js:302-307 status 1 + stderr match (real binary). |
| CLI-AUTHOR-68 | lint: outline button contrast vs `--pc-page-bg` (<3 / <4.5 warn) | ❌ | low | lint-commands.js has zero tests; lintThemeCss exported but unused by tests. |
| CLI-AUTHOR-69 | lint: filled button text contrast, primary reads `--pc-primary-color` | ❌ | medium | 1.4 rename promise; untested. |
| CLI-AUTHOR-70 | lint: `--pc-palette-N` outline + `--pc-on-palette-N-text-color` filled contrast | ❌ | medium | 1.4 promise; untested. |
| CLI-AUTHOR-71 | lint: colour variants split on `.pa-color-*` (not `.pc-color-*`) | ❌ | medium | splitCssModes untested; its regex `[a-z]+` also truncates hyphenated/digit variant ids. |
| CLI-AUTHOR-72 | lint: command palette text/key/highlight contrast | ❌ | low | Untested. |
| CLI-AUTHOR-73 | lint: hardcoded border-radius warning (with allow-list) | ❌ | low | Untested. |
| CLI-AUTHOR-74 | lint: never fails (exit 0); missing CSS skipped with message | ❌ | low | Untested; missing theme.json gives raw ENOENT. |
| CLI-AUTHOR-75 | contrastRatio (color-helpers) correctness | ❌ | low | No test for color-helpers. |
| CLI-AUTHOR-76 | `templates show <id>`: renders metadata + markdown | ❌ | low | Not tested. |
| CLI-AUTHOR-77 | `templates show` without id -> error, exit 1 | ❌ | low | Only `themes show` tested (cli.test.js:296-300). |
| CLI-AUTHOR-78 | `templates list`: unreachable server prints notice | ❌ | low | Not tested; swallows every error and exits 0 (contrary to "failures exit 1"). |
| CLI-AUTHOR-79 | `templates bogus` -> "Unknown templates subcommand", exit 1 | ✅ | low | cli.test.js:290-294. |
| CLI-AUTHOR-80 | `templates validate`: missing id/name/version -> error | ❌ | medium | templates validate wholly untested. |
| CLI-AUTHOR-81 | `templates validate`: no template/ dir -> error; no helper -> warning | ❌ | low | Not tested. |
| CLI-AUTHOR-82 | `templates validate`: declared checksum file missing on disk -> error | ❌ | medium | Not tested. |
| CLI-AUTHOR-83 | `templates validate`: stale checksums / files not in manifest / stale metadata -> warnings | ❌ | low | Not tested. |
| CLI-AUTHOR-84 | `templates validate`: errors -> throw "Validation failed" (exit 1) | ❌ | medium | Not tested. |
| CLI-AUTHOR-85 | template checksums: files/pages/helper/metadata/summary shape matching server verifier | ✅ | high | template-pack.test.js:44 a JS mirror of the server's TemplateIntegrity: files and pages both ways, helper hash, metadata hash (mutation-verified: template metadata field dropped, helper missing from ZIP, pages missing from ZIP). `summary` is not compared; see low-risk note (b) |
| CLI-AUTHOR-86 | template file walk: files only, no directory entries, posix paths | ✅ | medium | files.test.js:71-84 for getFiles (used by getFileHashes and template ZIP). |
| CLI-AUTHOR-87 | `templates pack`: ZIP `<id>-<ver>.zip` with fresh checksums, helper, template/, pages/, $schema stripped | ✅ | high | template-pack.test.js:44 `mini-1.0.0.zip`, fresh checksums, helper, template/, pages/, $schema stripped (mutation-verified) |
| CLI-AUTHOR-88 | `templates pack`: error always shown and pack throws (publish stops) | ✅ | high | template-pack.test.js:69 a malformed template.json → packTemplates rejects `Cannot parse …template.json` |
| CLI-AUTHOR-89 | `templates pack`: no templates -> throws; dir without template.json skipped | ❌ | low | Not tested. |
| CLI-AUTHOR-90 | `templates pack`/`publish` unknown name fails up front | ❌ | low | Not tested for templates. |
| CLI-AUTHOR-91 | `templates publish`: missing API key fails fast; uploads to /api/templates/upload field `template` | ❌ | medium | Not tested. |
| CLI-AUTHOR-92 | createZip: writes zip, resolves on close, rejects on error | ⚠ | medium | Writes and resolves: the ZIP fixtures in themes-registry, create-cli and theme-pack tests are built with createZip and extract cleanly. Rejection on error is untested |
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

Update 2026-12-01: config.test.js now calls `getUserConfig`, `getProjectConfig`, `resolveTarget` and `getApiKey` directly with a temp HOME, and config-cli.test.js runs the binary with a different stub server per config source, so a wrong precedence shows up as a request to the wrong server.

### Matrix

| ID | Feature (one line) | Status | Risk | Evidence (test file:line + what it asserts) or gap |
|---|---|---|---|---|
| CLI-CONFIG-1 | `TOOL_VERSION` equals package.json version | ✅ | low | config.test.js:18, strictEqual against package.json |
| CLI-CONFIG-2 | `TOOL_NAME` is `pureadmin` | ✅ | low | config.test.js:23 |
| CLI-CONFIG-3 | `getOptionalJsonFile` parses a valid file | ✅ | low | config.test.js:27, `.name === '@keenmate/pureadmin'` |
| CLI-CONFIG-4 | `getOptionalJsonFile` returns null for a missing file | ✅ | medium | config.test.js:32, strictEqual null |
| CLI-CONFIG-5 | `getOptionalJsonFile` / `readJsonFile` throw `Cannot parse <path>: …` on malformed JSON | ✅ | high | config.test.js:177, message startsWith `Cannot parse ${filePath}` |
| CLI-CONFIG-6 | Malformed project `pureadmin.json` gives exit 1, `Cannot parse`, no stack trace (real binary) | ✅ | high | cli.test.js:281-287, status 1 + stderr match + doesNotMatch `\n\s+at ` |
| CLI-CONFIG-7 | Malformed project `.pureadmin.json` is an error (not `{}`) | ✅ | high | config-cli.test.js:76 a malformed `work/.pureadmin.json`: status 1, `Cannot parse …\.pureadmin\.json` |
| CLI-CONFIG-8 | Malformed `pureadmin.lock.json` is an error (release-notes promise) | ✅ | high | themes-registry.test.js:73 `themes ci` with a malformed lock: status 1, `Cannot parse …pureadmin.lock.json` |
| CLI-CONFIG-9 | Malformed `~/.pureadmin.json` gives exit 1 + `Cannot parse …/.pureadmin.json` (CLI) | ✅ | high | cli.test.js:241-246, status 1 + stderr regex. It fires in loadConfig |
| CLI-CONFIG-10 | Malformed `~/.pureadmin.json` is never overwritten by `profiles delete` | ✅ | high | cli.test.js:247, file bytes still equal the malformed content |
| CLI-CONFIG-11 | Malformed `~/.pureadmin.json` is never overwritten by `presets delete` | ✅ | high | cli.test.js:254-255, status 1 + bytes unchanged (no message check) |
| CLI-CONFIG-12 | `getUserConfig` itself throws on malformed JSON (the CHANGELOG fix: "lives in one place") | ✅ | high | config.test.js:230 getUserConfig with HOME pointing at a malformed file throws `Cannot parse` (mutation-verified) |
| CLI-CONFIG-13 | Create wizard does not overwrite a malformed `~/.pureadmin.json` (CHANGELOG / release notes) | ❌ | high | No wizard test. Protected only incidentally by loadConfig ordering (CLI-CONFIG-12) |
| CLI-CONFIG-14 | `getUserConfig` returns `{}` when `~/.pureadmin.json` is absent | ✅ | medium | cli.test.js:227, `profiles list` on an empty sandbox HOME exits 0; config.test.js:236 getUserConfig() → {} |
| CLI-CONFIG-15 | `getUserConfigPath` uses HOME, then USERPROFILE | 👟 | medium | The sandbox sets both HOME and USERPROFILE to the same dir (cli.test.js:204), so the fallback order is never distinguished |
| CLI-CONFIG-16 | `saveUserConfig` writes pretty JSON + newline and round-trips every unrelated key (companies, workspaces, createPresets, lastCreate) | ⚠ | high | config.test.js:236 saveUserConfig → getUserConfig round-trip; config-cli.test.js:96/:107 workspaces, targets, lastCreate, createPresets survive a delete. Pretty format + newline not asserted |
| CLI-CONFIG-17 | getMergedConfig: `pureadmin.json` overrides `~/.pureadmin.json` | ✅ | high | config-cli.test.js:44 a different `url` in each file: pureadmin.json beats ~/.pureadmin.json (the request goes to the project's stub) |
| CLI-CONFIG-18 | getMergedConfig: `.pureadmin.json` overrides `pureadmin.json` (top-level keys) | ✅ | high | config-cli.test.js:44 the `.pureadmin.json` url wins over both |
| CLI-CONFIG-19 | Deep merge keeps home `targets.production.apiKey` when the project sets `defaultTarget` / another target (CHANGELOG 1.1 promise) | ❌ | high | Only the generic deepMergeInto unit (objects.test.js:203). No config-level test |
| CLI-CONFIG-20 | getMergedConfig walks up from cwd to a parent's `pureadmin.json` | ❌ | medium | cli.test.js:281 has the file in cwd itself. No subdirectory case |
| CLI-CONFIG-21 | getMergedConfig stops at the first dir with either file (does not merge grandparents) | ❌ | low | — |
| CLI-CONFIG-22 | getMergedConfig does not read `pureadmin.lock.json` (documented) | ❌ | low | — |
| CLI-CONFIG-23 | Project dir under HOME with no project file: the walk-up reaches HOME and merges `~/.pureadmin.json` a second time as "local" (getProjectConfig then treats HOME as projectRoot, see CLI-CONFIG-51) | ⚠ | medium | Fixed in code (getMergedConfig and getProjectConfig both stop at HOME). Only getProjectConfig is asserted (config.test.js:211, mutation-verified); a double merge in getMergedConfig would not fail a test. Fixed (B4) |
| CLI-CONFIG-24 | `loadConfig` clears and refills the same `config` object (identity stable, stale keys removed) | ❌ | low | — |
| CLI-CONFIG-25 | resolveTarget: `--server <name>` gives the target's url (trailing slash stripped) + apiKey | ✅ | high | config.test.js:266 `prod` → `{ url: 'https://prod.test', apiKey: 'prod-key', source }` (slash stripped); config-cli.test.js:56 through the binary |
| CLI-CONFIG-26 | resolveTarget: `--server <raw URL>` is used directly; apiKey from a target with a matching URL | ✅ | medium | config.test.js:272 a raw URL takes the matching target's key; another URL gets null |
| CLI-CONFIG-27 | resolveTarget: an unknown target name throws "Unknown server target" with the available list (not treated as a URL) | ✅ | high | config.test.js:289 throws with `Available targets: prod, dev`; config-cli.test.js:63 binary exit 1 (mutation-verified) |
| CLI-CONFIG-28 | Precedence: `--server` flag beats `PUREADMIN_URL` | ✅ | medium | config-cli.test.js:31 different stubs for flag and env: only the flag's is hit; config.test.js:279 (mutation-verified: env beats --server) |
| CLI-CONFIG-29 | Precedence: `PUREADMIN_URL` beats `defaultTarget` | ✅ | medium | config.test.js:279 env `prod` beats defaultTarget `dev`; config-cli.test.js:36 env beats pureadmin.json and ~/.pureadmin.json |
| CLI-CONFIG-30 | `defaultTarget` resolves to `targets[name]` | ✅ | high | config.test.js:284 defaultTarget `dev` → its url; config-cli.test.js:56 through the binary |
| CLI-CONFIG-31 | Misspelled `defaultTarget` throws (no silent fallback to pureadmin.io, a CHANGELOG publish-safety promise) | ✅ | high | config.test.js:289 `defaultTarget = "prdo" but no such target`; config-cli.test.js:70 binary exit 1 (mutation-verified) |
| CLI-CONFIG-32 | Legacy top-level `url` + `apiKey` (README ~/.pureadmin.json example) | ✅ | medium | Top-level `url`: config-cli.test.js:44 (every file sets it). Top-level `apiKey`: config.test.js:303 |
| CLI-CONFIG-33 | Fallback `https://pureadmin.io` with `PUREADMIN_API_KEY` when nothing is configured | ❌ | medium | — |
| CLI-CONFIG-34 | cli.js stashes the target apiKey on `opts.apiKey` only when `--api-key` is absent (flag wins) | ✅ | high | publish-cli.test.js:26 the target key is sent; :40 `--api-key` wins (mutation-verified: target key not stashed, target key beats --api-key) |
| CLI-CONFIG-35 | getApiKey order: opts.apiKey > `PUREADMIN_API_KEY` > top-level `config.apiKey` | ✅ | high | config.test.js:298 flag > env > top-level config, three different values (mutation-verified) |
| CLI-CONFIG-36 | getApiKey throws setup help when no key is set, before anything is packed or uploaded | ✅ | high | config.test.js:308 throws setup help naming --api-key and PUREADMIN_API_KEY; publish-cli.test.js:49 nothing packed or uploaded (mutation-verified: key checked after packing) |
| CLI-CONFIG-37 | Config `extractor` invalid gives usage error + exit 1 at startup | ⚠ | low | setExtractor throw is unit-tested (files.test.js:56). The config-to-cli.js path and exit code are not |
| CLI-CONFIG-38 | Config `verbose: true` turns on fs tracing; `--verbose` wins | ❌ | low | — |
| CLI-CONFIG-39 | Config `timeout` / `downloadTimeout` are passed to http | ✅ | low | server.test.js:41 `timeout: 300` in pureadmin.json makes a stalled request fail in < 6s |
| CLI-CONFIG-40 | getProjectConfig walks up and treats a lock-only dir as project root | ❌ | medium | — |
| CLI-CONFIG-41 | getProjectConfig with no files falls back to cwd paths (callers can create files) | ✅ | medium | config.test.js:211 no project files → projectRoot is the start folder |
| CLI-CONFIG-42 | Bare-string theme entry promoted to `{ path }` (no char-index corruption) | ✅ | high | config.test.js:66-78, typeof object + `.path` + no `'0'` key |
| CLI-CONFIG-43 | Bare-string promotion in the base `pureadmin.json` too | ❌ | medium | Only the local layer string is tested |
| CLI-CONFIG-44 | Per-theme merged view: local declaration overrides base, base-only fields kept, `_layers` provenance | ✅ | medium | config.test.js:81-91, path + offline + deepStrictEqual `_layers` |
| CLI-CONFIG-45 | Legacy inline version in base is hoisted to the lock, source `remote`, stripped from baseData | ✅ | medium | themes.test.js:76-93 |
| CLI-CONFIG-46 | Legacy inline fields in `.pureadmin.json` are stripped and never hoisted | ✅ | high | themes.test.js:43-73 |
| CLI-CONFIG-47 | An existing lock entry wins over hoisted inline fields | ❌ | medium | Guard `if (lockData.themes[slug]) continue` never shown to fire |
| CLI-CONFIG-48 | Hoisted entry for a path theme uses `source = path` | ❌ | low | — |
| CLI-CONFIG-49 | Top-level `data` = base deep-merged with local (e.g. local `themesDir` wins), immutable, no aliasing | ⚠ | high | The aliasing regression is caught indirectly (config.test.js:99, saveBaseConfig no-leak would fail with deepMergeInto). No test of `data` values or of local winning on top-level keys |
| CLI-CONFIG-50 | Absent lock defaults to `{ _format: 1, themes: {} }` | 👟 | low | Used in config.test.js:115, but saveLockFile re-adds `_format`, so the default is not distinguishable |
| CLI-CONFIG-51 | getProjectConfig under HOME with no project files picks HOME as projectRoot (~/.pureadmin.json read as "local"; themes add / install would write `pureadmin.json` / lock into HOME) | ✅ | medium | config.test.js:211 cwd under HOME with only ~/.pureadmin.json: projectRoot is the start folder, localData {}; :220 a real project under HOME is still found (mutation-verified). Fixed (B4) |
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
| CLI-CONFIG-63 | `profiles list` empty: "No company profiles configured" + sample snippet | ✅ | low | config-cli.test.js:127 sandboxed empty HOME → `No company profiles configured`. (cli.test.js:69 still uses the real HOME) |
| CLI-CONFIG-64 | `profiles list` with entries: count, name, copyright, themes, workspace lines, `(default)` marker for string and array mappings | ⚠ | medium | config-cli.test.js:116 `2 profile(s)`, `acme  Acme`, the array workspace with `(default)`. Copyright, themes and string mappings are not asserted |
| CLI-CONFIG-65 | `profiles show <id>` prints name, copyright, theme(s), matching workspaces with default marker | ❌ | medium | — |
| CLI-CONFIG-66 | `profiles show` without id gives Usage error, exit 1 | ❌ | low | CHANGELOG promise "usage errors exit 1" |
| CLI-CONFIG-67 | `profiles show <missing>` gives "not found", exit 1 | ✅ | medium | cli.test.js:216-220, status 1 + `Profile "nope" not found` |
| CLI-CONFIG-68 | `profiles delete <id>` removes the company, saves, keeps all other user-config keys | ✅ | high | config-cli.test.js:96 companies, workspaces, createPresets, targets, lastCreate compared after the delete |
| CLI-CONFIG-69 | `profiles delete` removes string workspace mappings to that id | ✅ | medium | config-cli.test.js:101 the string mapping `C:/work/acme` is gone |
| CLI-CONFIG-70 | `profiles delete` filters array workspace `companies` and reassigns `defaultCompany` (to first remaining or null) | ✅ | medium | config-cli.test.js:101 `companies: ['globex'], defaultCompany: 'globex'` (mutation-verified: profiles delete stale defaultCompany). The null case is untested |
| CLI-CONFIG-71 | `profiles delete` without id gives Usage error, exit 1 | ❌ | low | — |
| CLI-CONFIG-72 | `profiles delete <missing>` gives "not found", exit 1, file untouched | ❌ | medium | Only the malformed-file variant is tested |
| CLI-CONFIG-73 | Unknown `profiles` subcommand exits 1 with the available list | ✅ | low | cli.test.js:210-213, status 1 + message |
| CLI-CONFIG-74 | `presets` (no sub) / `presets help` prints help | ❌ | low | — |
| CLI-CONFIG-75 | `presets list` empty: "No presets saved" | ✅ | low | config-cli.test.js:129 sandboxed empty HOME → /No presets\|No saved presets/i |
| CLI-CONFIG-76 | `presets list` create presets: template · flags (without `--`) · themes joined by `+` | ⚠ | medium | config-cli.test.js:122 preset names only; the template · flags · themes line is not asserted |
| CLI-CONFIG-77 | `presets list` legacy `presets` section (FA / profile / N pages) | ❌ | low | — |
| CLI-CONFIG-78 | `presets show <name>` prints template, company, themes, default theme/variant/mode (mode defaults to `dark`), enabled feature flags | ❌ | medium | — |
| CLI-CONFIG-79 | `presets show <missing>` gives "not found", exit 1 | ⚠ | medium | cli.test.js:222-225 asserts only status 1. Any crash would also exit 1, and there is no message check |
| CLI-CONFIG-80 | `presets show` / `presets delete` without name gives Usage error, exit 1 | ❌ | low | — |
| CLI-CONFIG-81 | `presets delete <name>` removes only that preset and saves | ✅ | high | config-cli.test.js:107 only `fast` removed; every other key deepStrictEqual |
| CLI-CONFIG-82 | `presets delete <missing>` gives "not found", exit 1 | ❌ | low | — |
| CLI-CONFIG-83 | Unknown `presets` subcommand exits 1 | ❌ | low | — |
| CLI-CONFIG-84 | `profiles` / `presets` (home-only commands) are blocked by a bad `defaultTarget` or unknown `--server`, because routing happens after resolveTarget | ❌ | low | Design edge, untested |
| CLI-CONFIG-85 | getWorkspace: subfolders holding the manifest become packageNames | ✅ | medium | theme-packaging.test.js:10-23, rejects with `…: broken` (the package was found) |
| CLI-CONFIG-86 | getWorkspace: `isSinglePackage` when the manifest sits in root with no package subfolders; targets `['.']` | ✅ | medium | theme-pack.test.js:78 and themes-cli.test.js:23/:29 use a theme.json at the root: pack returns that theme, validate fails on its errors. targets `['.']` is not compared directly |
| CLI-CONFIG-87 | getWorkspace `excludedNames` skips folders (templates WORKSPACE_OPTIONS) | ❌ | low | — |
| CLI-CONFIG-88 | getWorkspaceTargets: an unknown requested name throws `<Label> "x" not found. Available: …` | ⚠ | medium | cli.test.js:302-307 matches `Theme "nope" not found`; the `Available:` list is not asserted |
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
| CLI-CONFIG-102 | version: compareVersions ordering, x/* wildcards both sides, prerelease stripped, missing gives 0 | ✅ | high | version-check.test.js:9-47 (feeds the server max-compat gate) |
| CLI-CONFIG-103 | version: stripRangePrefix `^ ~ >= =`, plain, `2.x`, `2.5.x`, tags / file: / github: / git+ / `*` / empty / non-string give null | ✅ | medium | core-version.test.js:25-39 |
| CLI-CONFIG-104 | version: stripRangePrefix `>`, compound ranges (`>=1 <2`), `link:` / `workspace:` / `https:` | ⚠ | low | Not in the test list |
| CLI-CONFIG-105 | color: hexToRgb (3- and 6-digit, `#` optional, invalid gives null), wcagLuminance, contrastRatio (invalid gives 0) | ❌ | medium | No tests. Drives `themes lint` contrast results |
| CLI-CONFIG-106 | css: extractCssVars / getLastCssVarValue (escaping, last wins, null when absent) | ❌ | medium | No tests (lint only) |
| CLI-CONFIG-107 | css: splitCssModes (`:root` / `.pc-mode-light` gives light, `.pc-mode-dark` gives dark, `.pa-color-x` gives x, merges repeats, `default` when no blocks) | ❌ | medium | No tests. The pure-css 2.0 lint promise depends on it |
| CLI-CONFIG-108 | constants: `DEFAULT_THEMES_DIR = 'static/themes'` used when no `themesDir` | ✅ | medium | themes-registry.test.js:53/:84 no `themesDir` in pureadmin.json → files land in static/themes/audi |

### Top gaps (ranked by risk)

1. **CLI-CONFIG-35/36: getApiKey order and the "no key" refusal (high, publish gate).** Unit-test getApiKey with opts / env / config.apiKey set to *different* values, then with none set, using `assert.throws(/API key is required/)`.
2. **CLI-CONFIG-25/27/30/31: resolveTarget untested (high, can publish to the wrong server).** Populate `config` (or loadConfig in a temp HOME/cwd) and assert the url/apiKey/source for name, raw URL with a trailing slash, unknown name throws, `defaultTarget`, and a misspelled `defaultTarget` throws.
3. **CLI-CONFIG-68/81: `profiles delete` / `presets delete` success paths (high, data loss).** Sandbox HOME with two companies, workspaces and presets; delete one; assert the file still has the others plus all unrelated keys, and the workspace mapping was cleaned or reassigned (CLI-CONFIG-69/70).
4. **CLI-CONFIG-12/13/16: the getUserConfig / saveUserConfig guard is masked by loadConfig.** Unit test: set `HOME`/`USERPROFILE` to a temp dir with a malformed file, call `getUserConfig()` directly and expect `Cannot parse`. Also round-trip `saveUserConfig`.
5. **CLI-CONFIG-17/18/19: getMergedConfig precedence (high, every user).** Temp HOME + project with *conflicting* values for one key at each level, plus `targets.production.apiKey` only in HOME. Assert the deepest file wins and the home apiKey survives.
6. **CLI-CONFIG-28/29/34: flag vs env vs config precedence with distinct values.** Spawn the CLI with `--server a` + `PUREADMIN_URL=b` and check the header `→ <url> (source)`. Run `--api-key` vs a target key through publish's getApiKey.
7. **CLI-CONFIG-7/8: malformed `.pureadmin.json` and lockfile through the CLI.** Copy the cli.test.js:281 case with `work/.pureadmin.json` and `work/pureadmin.lock.json` (for `themes install`).
8. **CLI-CONFIG-23/51: project walk-up reaching HOME.** cwd = `home/sub` with only `home/.pureadmin.json`. Assert getProjectConfig does not choose HOME as projectRoot, or document that it does. Today `themes add` there would write `pureadmin.json` / lock into HOME.
9. **CLI-CONFIG-105/106/107: color and css helpers for `themes lint`.** Known vectors: `contrastRatio('#000', '#fff') ≈ 21`, an invalid hex gives 0, splitCssModes on a 2.0-style sheet with `:root, .pc-mode-light`, `.pc-mode-dark`, `.pa-color-red`.
10. **CLI-CONFIG-97/98: hashing correctness.** Assert `sha256String('abc')` equals the NIST vector `sha256:ba7816bf…15ad`, and that sha256File(tmp) equals sha256String(content).
11. **CLI-CONFIG-86: single-package workspace.** A temp folder with `theme.json` at the root: `getWorkspaceTargets(getWorkspace(...), [], 'Theme')` deepEquals `['.']`.
12. **CLI-CONFIG-63/75: list tests use the real HOME.** Move them into `runInSandbox`, seed entries, and assert specific lines instead of `a || b` substrings.


