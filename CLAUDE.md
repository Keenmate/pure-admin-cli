# CLAUDE.md

This file provides guidance to Claude Code when working with code in this repository.

## Project Overview

`@keenmate/pureadmin` — CLI for Pure Admin. Manages themes, templates, and app scaffolding via [pureadmin.io](https://pureadmin.io).

## Repository Structure

Layered per Bliss: **commands** (I/O — parse, print, exit code) → **managers** (orchestrate, report progress through a `reporter`, never touch the console) → **providers** (one purpose each, never call each other) + **side layer** (mappers, helpers, constants).

```
bin/pureadmin.js                  # Entry point: main(), exit code from process.exitCode
lib/
  cli.js                          # Arg parsing (from command-definitions), routing, the ONE catch + printError
  command-definitions.js          # Commands, subcommands, flags (data) + getFlagSpecs()
  help.js                         # Usage, command help, --llm reference
  features/
    apps/                         # `pureadmin create`
      apps-commands.js            # create (I/O)
      apps-wizard.js              # Interactive wizard (@clack/prompts)
      apps-manager.js             # createApp — the create pipeline (see below)
      app-settings-mappers.js     # flags > preset > company > config.create, workspace lookup
      template-sources-provider.js  # template ZIP / --template-path / recipe API / bundled
      scaffolding-provider.js     # package manager, scaffold command, dependency install
      recipe-steps-provider.js    # create, create-if, json-merge, patch, append, prepend, delete, call
      app-files-provider.js       # copy, rename/substitute placeholders, Lucide imports, icon strip
      feature-mappers.js          # resolveFeatures, buildScaffoldFlags, processTemplatePoints
      icon-mappers.js             # __ICON:name__ → provider markup
      placeholder-mappers.js      # the `helpers` templates call (set*, get*); deprecated collect* aliases
      naming-helpers.js           # case conversions, flag ↔ opts key
    themes/
      themes-commands.js          # themes router: list --local, add, update, install, ci
      browse-commands.js, init-commands.js, build-commands.js, pack-commands.js,
      publish-commands.js, validate-commands.js, lint-commands.js
      themes-manager.js           # installThemes (themes install + create), installRemoteTheme
      theme-packaging-manager.js  # buildThemes, packThemes (returns the ZIPs written)
      themes-provider.js          # registry API: getThemes, getThemeRelease, downloadThemeZip
      theme-folders-provider.js   # installed theme folders (copyLocalTheme)
      sass-provider.js            # npx sass
      lock-entry-mappers.js       # pureadmin.lock.json entry shape
      theme-css-checks.js, asset-manifest-checks.js  # pure checks used by validate / pack
    templates/
      templates-commands.js       # show, validate, pack, publish
      templates-packaging-manager.js, template-checksums-provider.js
    profiles/
      profiles-commands.js        # profiles + presets (~/.pureadmin.json)
  shared/
    providers/                    # config, http, uploads, files, archives, workspaces, core-version, version-check
    helpers/                      # formatting, hashing, markdown, object, version, color, css (pure)
    publish-packages.js           # upload loop shared by both publish commands (I/O)
    reporter.js                   # createConsoleReporter — how managers report progress
    constants.js
templates/                        # Bundled recipe + template files (offline fallback)
test/
  *.test.js                       # Tests using node:test
```

Errors: lower layers throw; only `cli.js` prints them (once) and sets the exit code. A malformed JSON file is an error, never an empty config. Fallbacks (template ZIP → recipe API → bundled) apply only on 404 / network unreachable (`isUnavailableError`).

## Commands

```bash
make test                     # Run all tests (node --test)
node bin/pureadmin.js --help  # Show usage
npm pack --dry-run            # Check what gets published
npm publish --access public --tag rc  # Publish to npm
```

## Create Pipeline

`pureadmin create` (`apps-manager.createApp`) processes templates in this order:

1. **Fetch** — download template ZIP from API or copy from `--template-path`
2. **Scaffold** — run `sv create` / `npm create vite` (API recipe only)
3. **Substitute** — replace `__VAR__` placeholders + `__ICON:name__` → provider markup
4. **Extra imports** — resolve `__EXTRA_IMPORTS__` per file (Lucide imports or empty)
5. **Recipe steps** — `create`, `create-if`, `json-merge`, `patch`, `append`, `prepend`, `delete`, `call`
6. **Feature strip** — remove `data-pa` blocks for disabled features
7. **Install** — pnpm/npm/bun install + add extra deps (e.g. @lucide/svelte)
8. **Themes** — download theme ZIPs from API

### Template Operations

Recipe steps can call template-defined operations via `{ "action": "call", "op": "...", "args": [...] }`. Operations are defined in `template.helper.js` and are technology-specific:

- `addDependency(name, version)` — add to package.json / mix.exs
- `setConfigValue(key, value)` — set in pureadmin.json / config.exs
- `inject(file, marker, content, position)` — insert at marker
- `addHeadTag(tag)` — add to HTML head
- `addRoute(path, ...)` — add route
- `addSidebarItem(href, label, iconMarkup)` — add sidebar entry

### Icon Provider System

Templates use `__ICON:name__` placeholders. The CLI resolves based on `--font-awesome` (default), `--lucide`, or `--fluent-ui`:

- FA: `<i class="fas fa-rocket"></i>` + CDN link
- Lucide: `<Rocket size={18} />` + per-file imports + npm dep

## Config Resolution (highest priority first)

1. CLI flags (`--server`)
2. Env vars (`PUREADMIN_URL`, `PUREADMIN_API_KEY`)
3. `.pureadmin.json` — local overrides (gitignored)
4. `pureadmin.json` — project config (checked in)
5. `~/.pureadmin.json` — user defaults

API keys differ: `--api-key` > the resolved target's `apiKey` (from any config file) > `PUREADMIN_API_KEY` > top-level `apiKey`. The search for project files walks up from cwd and stops at HOME.

## Tests

`make test` runs `test/*.test.js`. Tests that exercise a command spawn the real binary (`test/support/cli-sandbox.js` → `runCli`) in a sandbox whose HOME contains the working dir, against an in-process stub server (`startStubServer`) — never pureadmin.io or your real `~/.pureadmin.json`. `docs/feature-matrix.md` records which promised behaviours a test would catch breaking; update its row when you add or change a behaviour, and only mark a row ✅ after seeing the test fail with the code broken.

## Dependencies

- `@clack/prompts` — interactive wizard (ESM, loaded via dynamic import)
- `ajv` — theme.json schema check (`themes validate`)
- `archiver` — ZIP creation (theme / template packs)
- `marked`, `marked-terminal` — markdown rendering in `themes show` / `templates show`

## Template contract

`template.helper.js` files in `../pure-admin-templates` receive `ctx` and `helpers` (placeholder-mappers). Names they use are a public contract: `ctx.placeholders`, `recipe`, `iconProvider`, `pages`, `themes`, `footer`, `brand`; `prepare` / `prepareLate` / `operations`; `helpers.set*`, `helpers.get*`, `resolveIconAttr`. Renaming any of these needs a deprecated alias for a release (as `ctx.themesData` and `helpers.collect*` have since 1.4).

## Coding Standards (Bliss Framework)

Naming conventions and code structure follow the Bliss Framework. Read the relevant file before naming things or restructuring code:

- `C:\Git\BlissFramework\web\docs\coding-guidelines\general-naming-conventions.md` — shared vocabulary, singular/plural, verb registry
- `C:\Git\BlissFramework\web\docs\coding-guidelines\layers-of-application.md` — I/O → Management → Providers (+ Side layer)
- `C:\Git\BlissFramework\web\docs\coding-guidelines-javascript\naming-conventions.md` — JS casing, verbs (`get`/`fetch`/`load`, `check`/`validate`/`verify`/`ensure`), callbacks vs events
- `C:\Git\BlissFramework\guidelines\web-components\` — component-library rules (prefixes, BEM, CSS layers, `--base-*` variables); relevant to templates and themes

If the condensed `web\docs\claude\*.txt` files disagree with the `.md` docs, follow the `.md`.

## Related Repositories

- **pure-admin** — CSS framework (`../pure-admin`)
- **pure-admin-templates** — template definitions (`../pure-admin-templates`)
- **pure-admin-themes** — theme packages (`../pure-admin-themes`)
- **pure-admin-io** — pureadmin.io website (`../pure-admin-io`)
- **svelte-pure-admin** — Svelte component library (`../svelte-pure-admin`)
