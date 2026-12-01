# Bliss alignment plan

Plan for bringing `@keenmate/pureadmin` in line with the Bliss Framework coding standards (naming, layers, error handling). Based on the audit done 2026-12-01.

Standards: see "Coding Standards" in `CLAUDE.md`. Main sources are `layers-of-application.md`, `general-naming-conventions.md`, `coding-guidelines-javascript/naming-conventions.md`.

## Status (2026-12-01)

All five phases are done on `refactor/bliss-alignment`, to ship as 1.4.0. The layout in `CLAUDE.md` → "Repository Structure" is the current one; the "Target structure" below is the plan it was built from (small differences: `browse`/`init`/`build`/… commands are separate `*-commands.js` files; the color/css checks stayed in two files).

- Verification: unit tests (214); generated apps byte-identical to the pre-refactor CLI across the E2E matrix (SvelteKit, SPA, Phoenix; API ZIP and `--template-path`; `--lucide`, `--no-icons`, presets); E2E harness create + Playwright green.
- Not done / follow-ups:
  - The HTTP `timeout` option doesn't abort a hanging request (pre-existing).
  - `ctx` fields other than `themesData` keep their names (`includeFontAwesome`, `skipInstall`, `appName`, …) — they are reachable from template helpers, so renaming them is a contract change.
  - `pure-admin-templates` branch `feat/cli-1.4-helper-names` (new helper names) must be published only after CLI 1.4.0.

## Where we were (audit)

- **Naming (casing, file names):** mostly aligned. Problems are verbs (`load*` returning values), names that hold IDs, abbreviations, and inconsistent command names.
- **Layers:** not present. There are no providers or managers. Every `cmd*` function does I/O, orchestration and the actual work (fs, http, exec, zip) in one body. `cmdCreate` is ~1,100 lines.
  - Direct `fs.` calls: create.js 46, templates.js 31, themes.js 13, theme-pack.js 14, theme-validate.js 10, features.js 10 …
  - Commands call other commands (`create` → `cmdInstall`, `publish` → `pack` → `build`).
  - Lower code calls `process.exit` and prints to the console.
- **Error handling:** many `catch {}` blocks, malformed JSON treated as empty, false "success" output, exit code is always 0.

## Target structure

Feature folders (per `architecture-patterns`), with shared providers and helpers:

```
bin/pureadmin.js
lib/
  cli.js                         # I/O: parse args, route, the ONE catch + exit code
  command-definitions.js         # was lib/commands.js — single source for commands + flags
  help.js                        # help / usage rendering
  features/
    themes/
      themes-commands.js         # I/O: list, show, search, versions, add, update, install, ci, local
      themes-manager.js          # orchestrates install / update / add (returns counts, no printing)
      themes-provider.js         # pureadmin.io theme API (getThemes, getTheme, searchThemes, downloadTheme)
      theme-build-commands.js, theme-pack-commands.js, theme-publish-commands.js,
      theme-validate-commands.js, theme-lint-commands.js
      themes-packaging-manager.js  # build → pack → publish chain (returns produced zip paths)
      theme-css-checks.js        # was theme-css-audit.js + asset-manifest.js (pure checks)
    templates/
      templates-commands.js
      templates-provider.js      # template API (list, get zip, publish)
    apps/                        # `pureadmin create` — named after what it manages (apps), not the verb
      apps-commands.js           # I/O: `create` flags → options, prints progress
      apps-wizard.js             # I/O: interactive wizard (was create-interactive.js)
      apps-manager.js            # orchestrates the pipeline steps
      template-sources-provider.js  # API zip / --template-path / bundled fallback
      scaffolding-provider.js    # sv create / npm create vite
      recipe-steps-provider.js   # create, json-merge, patch, append, call, …
      feature-helpers.js, icon-mappers.js, naming-helpers.js, placeholder-mappers.js
                                 # side layer, was features/icons/naming/preparators (mostly already pure)
    profiles/
      profiles-commands.js
  shared/
    providers/
      http-provider.js           # was http.js (fetchJson, fetchText, downloadFile)
      uploads-provider.js        # was helpers/upload.js
      config-provider.js         # project / local / user (~/.pureadmin.json) / lock file — ONE place
      archives-provider.js       # zip create + extract (archiver, unzip/tar)
      processes-provider.js      # execSync / spawn (package manager install, sass, sv create)
      core-version-provider.js   # was helpers/core-version.js
      version-check-provider.js  # throttle state only; printing moves to cli.js
      files-provider.js          # walk, copy, read/write files + JSON for generated apps and theme packages
    helpers/
      directory-helpers.js        # ensureDirectory and other generic folder plumbing
      formatting-helpers.js, object-helpers.js, hashing-helpers.js, markdown-helpers.js
      version-helpers.js         # compareVersions, stripRangePrefix (pure)
      color-helpers.js           # hexToRgb, contrastRatio (out of theme-lint.js)
      css-helpers.js              # extractCssVars, splitCssModes
    constants.js                 # 'static/themes', 'dist', allowed extensions, …
test/
  unit/  fixtures/
```

### Providers vs helpers in this tool

Rule (`layers-of-application.md` → "Provider or helper? It depends on the app's business"): whether work is a provider or a helper depends on whether it is the app's business, not on the technology. This CLI's business *is* templates, themes, archives, files and folders, so that work belongs to providers:

- `templates-provider`: read templates, parse `template.json` and recipes
- `archives-provider`: extract and create zips
- `files-provider`: create, copy and write the files and folders of the generated app and of theme packages, and walk them
- `config-provider`, `http-provider`, `processes-provider`, …: as listed above

Helpers stay generic and stateless: `directory-helpers` (`ensureDirectory`), `string-helpers`, `formatting-helpers`, `object-helpers`, `hashing-helpers`, `version-helpers`, `color-helpers`, `css-helpers`. Today's `helpers/files.js` keeps module state (`verbose`, `extractor`), prints, and runs processes. It splits into `files-provider` + `archives-provider` + `directory-helpers`.

Providers use helpers and never call each other.

## Phases

All phases land on one branch, `refactor/bliss-alignment`, one commit (or a few) per phase, and ship together as 1.4.0. Run `make test` after every step. After phases 1, 3 and 5, also run the E2E harness (`C:\Git\KM\pure-admin-templates-tests`).

### Phase 1: Bug fixes (small, ship first)

1. `bin/pureadmin.js:15`: stop forcing exit 0. Every failure currently exits 0.
2. `create-interactive.js:15-26`: a malformed `~/.pureadmin.json` is read as `{}` and then overwritten, losing companies, workspaces and presets. Throw on parse errors, and don't swallow write errors.
3. `create-interactive.js:424`: the wizard passes `() => {}` as `usage`, so validation errors vanish and it still prints "Done!".
4. `create.js:600-646`: validate unknown flags *before* scaffolding/copying into `appDir`.
5. Failures that still report success. Each needs a test:
   - `theme-build.js:74` reports "Built N" after a sass failure.
   - `create.js:1062` prints "App created!" after a failed install.
   - `templates.js:422` hides pack errors without `--verbose`.
   - The publish commands treat an unreadable 200 response as "updated".
6. Add CHANGELOG entries under an Unreleased heading; the version bump to 1.4.0 happens once, at the end.

### Phase 2: Error handling ("let it crash")

1. Lower code throws and never calls `process.exit`. Remove the `usage`-callback-that-exits pattern. `cli.js` keeps the one catch that logs and sets the exit code.
   - Affected: create.js, theme-build.js, browse.js, init.js, templates.js, theme-pack.js, profiles.js.
2. Remove bare `catch {}` around JSON parsing (config.js `tryLoadJson`, themes.js, create.js, core-version.js). "File missing → null" is fine; "malformed → throw".
3. Fallbacks (ZIP → bundled template, server → local) trigger only on a specific "not found" condition. Anything else rethrows.
4. `init.js`: drop the hardcoded `unzip` and the blanket catch, and use the configured extractor.
5. `profiles.js`: usage errors become thrown errors, so the exit code is non-zero.

### Phase 3: Shared providers and helpers (no behaviour change)

1. `files-provider`: merge the three walkers (`walkFiles`, `walkAssets`, `walkScss`), `copyDirSync` and JSON read/write. `directory-helpers` gets `ensureDirectory`. Neither keeps module state or prints.
2. `config-provider`: one implementation of user-config read/save. It is currently copied in config.js, profiles.js and create-interactive.js. Also covers lock-file read/save and API-key resolution (duplicated in theme-publish and templates). Remove the import-time `loadConfig()` side effect at config.js:314.
3. `archives-provider` (archiver loading and zip promise, duplicated twice; extraction) and `processes-provider` (exec wrappers).
4. Theme discovery (5 copies) and template discovery (3 copies) become one function each.
5. `version-check`: a pure `compareVersions` helper, a state provider, and the nudge printing in `cli.js`. `http.js` returns headers instead of calling version-check.
6. Move `hexToRgb`/`contrastRatio`/`extractCssVars`/`splitCssModes` out of `theme-lint.js` into helpers.
7. Constants: `'static/themes'`, `'dist'`, allowed extensions, metadata fields.
8. Use `formatting.red` and friends instead of raw `\x1b[...]` strings.

### Phase 4: Managers, so commands stop calling commands

1. `themes-manager.install(appDir, …)` returns counts. Both `cmdInstall` and the create pipeline call it, so `process.chdir` goes away.
2. `themes-packaging-manager`: build → pack → publish returns the produced zip paths, so publish no longer has to guess them.
3. `apps-manager`: split `cmdCreate` into a thin I/O function plus a manager that runs the pipeline steps. Template source, scaffold, substitution, recipe steps and install each become a provider.
4. `processTemplatePoints`: take the resolved feature map instead of re-reading the manifest and re-resolving `requires`. Return counts rather than printing.
5. `command-definitions.js` drives both the arg parser and `valueFlags`. Either define `--heroicons`/`--no-icons` or remove them.

### Phase 5: Renames and folder moves

Mechanical changes, done last so the diffs from earlier phases stay readable.

- **Verbs:**
  - `loadConfig`/`loadUserConfig`/`loadSavedPresets`/`loadLastCreate` → `get*`
  - `fetchTemplate` → `getTemplateFile`
  - `collect*` → `get*`
  - `audit*` → `check*`
  - `detectCoreVersion` → `getCoreVersion`
  - `extractAdvertise` → `parseAdvertisedVersions`
  - `shouldShowNudge` → `checkNudgeDue`
  - `downloadAndExtract` → `installRemoteTheme`
- **Values:**
  - `appName` → `appId` (where it holds the id)
  - `company`/`template` → `companyId`/`templateId` where they are ids
  - `scss`/`css` → `scssPath`/`cssPath`
- **Booleans:** `skipInstall` → `shouldSkipInstall`, `verbose` → `isVerbose`, `offline` → `isOffline`, `singleMode` → `isSingleThemeMode`, `include*` → `shouldInclude*`.
- **Commands:** drop the `cmd*` prefix; `*-commands.js` files export plain verbs (`install`, `pack`, `create`).
- **Abbreviations:** `cfg`, `ws`, `tmpl`, `faMap`, `t`, `r`, `adv`, `lc`, …; generic `result`/`data`.
- **Constant maps:** `faMap` → `FONT_AWESOME_ICONS`, etc.
- Move files into the target layout. Delete dead code and unused imports. Move test fixtures to `test/fixtures/`.
- Update `CLAUDE.md` "Repository Structure" (already out of date).

## Contract with templates: do not break

`template.helper.js` files in `../pure-admin-templates` read the `ctx` object: `ctx.placeholders`, `ctx.recipe`, `ctx.iconProvider`, `ctx.pages`, `ctx.themesData`, `ctx.footer`, `ctx.brand`. Recipe ops (`addDependency`, `inject`, …) and placeholder names (`__APP_ID__`, …) are part of the same contract.

- Internal renames must keep these names. `themesData` breaks the "no `Data` suffix" rule, so it is renamed to `ctx.themes` with `ctx.themesData` kept as a deprecated alias (Phase 5). Update `pure-admin-templates` to `ctx.themes` in step; drop the alias in a later release.
- Preparators that set placeholders are fine to refactor internally.

## Decisions (2026-12-01)

1. **Provider, manager and service names:** natural plural for countable nouns (`templates-provider`, `files-provider`, `apps-manager`); singular for uncountable nouns and a single external system.
2. **`ctx.themesData`:** rename to `ctx.themes` with an alias. The CLI provides both; `themesData` is marked deprecated; `pure-admin-templates` switches to `ctx.themes`; the alias is removed in a later release.
3. **Command functions:** drop the `cmd*` prefix. `themes-commands.js` exports `install`, `add`, `list`, … and callers use `themesCommands.install`.
4. **Release:** one release. All phases land on the `refactor/bliss-alignment` branch and ship together as 1.4.0.
