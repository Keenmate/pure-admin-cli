# Changelog

## [1.4.0-rc01] - 2026-12-01

### Added

- **`themes validate` checks the token contract, not just ~20 names.** New checks, derived from the
  built CSS so they keep up as components are added (`lib/features/themes/theme-css-checks.js`):
  - **Errors:** raw Sass (`$var`, `#{…}`) left in a custom-property value; a mode or colour variant
    declared in `theme.json` whose class (`modeCssClass` / `variantCssClass`) is not in the CSS;
    `theme.json` not matching its `$schema` (pack-added `manifestVersion` / `checksums` ignored).
  - **Warnings:** a `--pc-`/`--pa-`/`--base-` token read with no fallback that nothing defines (the
    declaration is dropped); a `--pc-`/`--pa-` token the theme's SCSS sets that nothing reads (renamed
    or removed token); a `fonts.files` family with no `@font-face`.
  - New dependency: `ajv` (schema check).

- **`--lucide` support for the Phoenix template.** Pairs with keen_pure_admin 1.3's `<.icon>` dispatcher + `:icon_callback` config: the generated app ships ~27 Lucide outline SVGs under `priv/static/assets/icons/lucide/`, an `<App>Web.Icons` module that pattern-matches `lucide-X` names into `<img src="/assets/icons/lucide/X.svg">`, and `icon_callback: {<App>Web.Icons, :render}` wired in `config.exs`. Inline `__ICON:name__` and sidebar `icon=` attrs both render as `lucide-X` strings, routed through `<.icon>`.
  - New `LUCIDE_ICON_FILES` in `lib/features/apps/icon-mappers.js` mirrors the heroicons-curated canonical set, mapping to current upstream Lucide filenames (`pen-to-square` → `square-pen`, `house` → `house`, etc.). Decoupled from `LUCIDE_COMPONENTS` (Svelte component names) so the Svelte path is untouched.
  - `resolveIconMarkup` and `resolveIconAttr` are now tech-aware for Lucide — Elixir gets `lucide-X` strings, Svelte keeps PascalCase component names.
  - New synthetic feature flags `lucide` and `heroicons` (alongside existing `font-awesome`) in `lib/features/apps/apps-manager.js`, so recipe steps can gate provider-specific scaffold with `{ if: "lucide" }` / `{ unless: "lucide" }`.

### Changed

- **Validate requires `--pc-primary-color` / `--pc-primary-color-hover`** and lint reads
  `--pc-primary-color`, following the pure-css 2.0.0-rc02 rename of the `--pc-*` role colours.
- **`themes validate` / `themes lint` follow the pure-css 2.0 token names.** Validate required
  `--pc-accent[-hover]` and `--pc-color-{1-9}` — names pure-css 2.0 renamed to `--pc-primary[-hover]`
  and `--pc-palette-{1-9}` — so every 2.0 theme failed with 3 false errors. Lint reads the same new
  names plus `--pc-on-palette-N-text-color`, and splits colour variants on `.pa-color-*` (the class
  themes declare in `variantCssClass`) instead of `.pc-color-*`.
- **`resolveIconMarkup` Font-Awesome branch emits `<.faicon name="X" />` for Phoenix templates** instead of raw `<i class="fa-solid fa-X"></i>`. Renders identically (a `<.icon name="fa-…">` attr also routes through `<.faicon>` via the smart dispatcher), but inline `__ICON:name__` substitutions now flow through the same component path as sidebar / button icon-attr usage — single FA code path. Svelte templates keep the raw `<i class>` emission (HEEx component syntax is invalid there). Tech is detected from `ctx.recipe?.technology`; new optional 4th arg on `resolveIconMarkup`.

### Fixed — failures are reported, and exit non-zero

- **Every failure exited 0.** `bin/pureadmin.js` forced `process.exit(0)` after `main()`, overriding
  the error exit code, so scripts and CI could not detect a failed run. Errors now exit 1.
- **A malformed `~/.pureadmin.json` could be wiped.** The create wizard and `profiles` / `presets`
  read a file they couldn't parse as `{}` and then saved over it, losing companies, workspaces and
  presets. They now stop with `Cannot parse …/.pureadmin.json` and leave the file alone. The
  read/save code lives in one place (`getUserConfig` / `saveUserConfig` in `lib/shared/providers/config-provider.js`).
- **`profiles` / `presets` usage errors and "not found" exit 1** instead of printing and exiting 0.
- **The wizard swallowed `create` validation errors** (e.g. a bad `--default-mode`) and still printed
  "Done!". `create` now throws them; both the CLI and the wizard report them.
- **Unknown `create` flags are rejected before anything is written.** The check ran after scaffolding
  and copying, so a typo (`--profil-panel`) left a half-created app behind.
- **`create` no longer says "App created!" when install failed.** A failed package install or theme
  download is listed under "App created, but incomplete", `<pm> install` is added to the next steps,
  and the command exits 1.
- **`themes build` reported "Built N theme(s)" after a sass failure** (or a missing SCSS file), and
  `themes pack` then packed the stale `dist/` CSS. Build failures now stop the build and pack.
- **`templates pack` hid pack errors unless `--verbose`**, and `templates publish` went on to upload.
  The error is always shown, and publish stops.
- **`themes publish` / `templates publish` counted a 200 response with an unreadable body as
  "updated".** It now counts as failed. Failures show the HTTP status, and upload errors are shown
  without `--verbose`.

### Changed — errors are reported in one place

- **Commands no longer call `process.exit`.** They throw, and `main()` prints the error once and exits 1
  (the interactive wizard still exits 0 when you cancel it). Affects `themes` (show, versions, search,
  compatible, download, init, install, update, ci), `themes build` / `lint` / `validate` / `pack` /
  `publish`, `templates` (show, pack, publish, validate) and `create`.
- **A malformed config file is an error, not an empty config.** `pureadmin.json`, `.pureadmin.json`,
  `~/.pureadmin.json`, the lockfile, a theme's `theme.json`, a template's `template.json`, and the
  project `package.json` used for core-version detection now stop the command with
  `Cannot parse <file>: …` instead of being silently skipped. Config files load when the command
  runs, not when the module is loaded, so the error is reported without a stack trace.
- **`create` falls back only when the server doesn't have the template or can't be reached** (HTTP
  404 or a network error). Before, any failure — a 500, a broken ZIP, a ZIP without `template.json` —
  silently fell back to the recipe API or the bundled recipe. The template ZIP is now extracted with the
  configured extractor (`extractor` in `.pureadmin.json`) instead of a hard-coded `unzip` / `tar`.
- **`themes init` uses the configured extractor** and reports extraction errors, instead of hard-coding
  `unzip` and printing "Could not auto-extract" for any failure (including failed tool downloads).
- **`themes pack` fails when a theme can't be packed** (no CSS, undeclared JS, asset manifest errors),
  so `themes publish` stops instead of uploading the themes that did pack and reporting a missing ZIP.

### Fixed — publish could print the API key

- **A failed upload printed the full curl command, including `Authorization: Bearer <key>`** (with
  `--verbose` in 1.3.4). Upload errors now show curl's exit code and stderr only.

### Changed — publish uploads exactly what pack produced

- `themes publish` / `templates publish` upload the ZIPs `pack` just wrote, instead of finding the
  themes again and reconstructing the ZIP names. `themes pack` / `templates pack` with an unknown
  name now fail up front (`Theme "x" not found. Available: …`), like `build`, `validate` and `lint`.

### Fixed — `themes add`

- **`themes add` installed the absolute latest version but locked the core-compatible one.** It now
  downloads exactly the version it records in `pureadmin.lock.json`.
- **A theme that could not be added was skipped silently** (exit 0). The others are still added, then
  the command exits 1 listing the failures. `--path` errors (missing path, no `theme.json`, slug
  mismatch) exit 1 too.

### Changed — `create`

- `help create` lists `--heroicons`, `--no-icons`, `--default-mode` and `--default-variant`, which
  `create` already accepted.
- The downloaded template's temp folder is removed also when `create` fails.
- Theme names/versions for the generated app fall back to defaults only when pureadmin.io can't be
  reached; other errors are reported.
- **An unknown `--company` or `--preset` is an error** listing the available names. It was ignored,
  so a typo built the app without that company's branding or the preset's settings.
- **The create wizard stops on server errors.** It treated every failure to load templates and themes
  (a 5xx, or a server too old for this CLI) as "no templates" and exited 0. Only an unreachable server
  falls back now, and no templates is an error (exit 1).

### Changed — template helper API names (old names still work)

- Template helpers: `helpers.getSidebarItems` / `getNavbarItems` / `getProfileItems` / `getBrand` /
  `getFooter` / `getThemeOptions` / `getCreateSummary` (were `collect*`), `resolveFontAwesome` /
  `resolveHeroicons` (were `resolveFA` / `resolveHero`), and `ctx.themes` (was `ctx.themesData`).
- The old names remain as **deprecated aliases** — templates written for 1.3 work unchanged. They will
  be removed in a later release. Templates using the new names need CLI ≥ 1.4.0.

### Fixed — found by the test-coverage review

- **A stalled server hung the CLI forever.** The `timeout` / `downloadTimeout` settings (default 10 s /
  30 s) only raised an event; the request is now aborted and the command fails with "timed out".
- **A successful publish could report `failed (HTTP 100)`.** curl prints an interim
  `HTTP/1.1 100 Continue` before the real response for larger uploads, and it was read as the status.
- **Outside a project, the config search reached your home folder** and took `~/.pureadmin.json` as
  the project's `.pureadmin.json` — so `themes add` run anywhere under your home folder could write
  `pureadmin.json` and `pureadmin.lock.json` there. The search now stops at the home folder.
- **`themes validate` / `themes lint` reported a malformed `theme.json` as a bare SyntaxError**; they
  now say `Cannot parse <file>`, like the other commands.
- **`create` removed only the first `data-pa` block of a disabled feature in a file**; it removes all
  of them.
- **A template ZIP that could not be extracted left its temp files behind**; they are removed, and the
  error names the template.
- **Workspace detection matched string prefixes**, so `C:/Git/KMX` counted as inside the workspace
  `C:/Git/KM`. It matches whole folders now.
- **`themes build` in a single-theme folder ran sass on a missing SCSS file** and failed with sass's
  raw output; it reports "SCSS not found".
- **`--llm` omitted `--heroicons`, `--no-icons`, `--default-mode`, `--default-variant`** and the
  global `--help` / `--version` / `--verbose` flags; it lists them, and the exit codes.

### Internal — tests

- Tests run the real binary against an in-process stub pureadmin.io (`test/support/cli-sandbox.js`),
  in a sandbox whose home folder contains the working folder, so they never read your real
  `~/.pureadmin.json`. New coverage: `themes add` / `install` / `update` / `ci`, `create` from a
  template ZIP (fallbacks, failures, exit codes, the template contract aliases), publish end to end with
  curl, config precedence with conflicting values, and theme / template ZIPs checked the way the
  server's integrity check does. Every new test was seen to fail with the code broken on purpose.
- `docs/feature-matrix.md` (not published): one row per promised behaviour and whether a test would
  catch it breaking.

### Internal — layout and naming (Bliss Framework)

- Code lives in `lib/features/{apps,themes,templates,profiles}/` and `lib/shared/{providers,helpers}/`;
  `lib/commands.js` → `lib/command-definitions.js` (data) + `lib/help.js` (rendering). See
  `CLAUDE.md` → "Repository Structure".
- `*-commands.js` export plain verbs (`themesCommands.install`) instead of `cmd*` functions; verbs follow
  the Bliss registry (`get*` returns data, `load*` fills state, `fetch*` is raw transport, `check*`
  inspects); no abbreviations; constant maps in SCREAMING_SNAKE.

### Internal — managers (commands no longer call commands)

- `create` is a 47-line command over `lib/features/apps/` — `apps-manager` (the pipeline),
  `app-settings-mappers`, and providers for template sources, scaffolding, recipe steps and app
  files. Generated apps are byte-identical to before.
- `themes install` / `create` share `features/themes/themes-manager.installThemes` (no more
  `process.chdir`); build/pack/publish go through `theme-packaging-manager` and
  `templates-packaging-manager`.
- Arguments are parsed from the flag definitions in `lib/command-definitions.js` (was a hard-coded list).

### Internal — shared providers and helpers

- New `lib/shared/`: `providers/` (files, archives, workspaces, uploads), `helpers/` (version, color,
  CSS), `publish-packages.js` (the upload loop both publish commands share) and `constants.js`.
  `lib/helpers/files.js` and `lib/helpers/upload.js` are gone. Theme/template discovery (8 copies),
  directory walking (3), ZIP creation (2), the upload loop (2) and API-key lookup (2) each exist once.
- The http and uploads providers no longer call version-check; `cli.js` connects them and prints the
  update nudge.

## [1.3.4] - 2026-05-12

### Fixed — `--llm` reference and `help` output inconsistencies

Auditing the `pureadmin --llm` reference doc turned up several
discrepancies between what it claimed and what the code does:

- `--server` accepts a target name *or* a raw URL, not just a URL.
  Placeholder renamed to `<target|url>`; unknown names error with the
  list of available targets instead of being silently treated as URLs.
- API key resolution chain was misordered. The doc claimed
  `PUREADMIN_API_KEY` was the fallback *after* the merged config's
  top-level `apiKey`, but the publish code checks env first
  (`opts.apiKey || process.env.PUREADMIN_API_KEY || config.apiKey`).
  Reordered the chain to match.
- The per-command `themes publish` blurb listed `PUREADMIN_API_KEY env >
  .pureadmin.json > pureadmin.json > ~/.pureadmin.json`, which inverted
  the priority and contradicted the resolution-chain section. Dropped,
  replaced with a pointer to the canonical chain.
- The config-priority list was tagged "later wins on conflict" but was
  actually ordered highest-first. Rephrased.
- `themes add` also accepts `--themes-dir` as an alias for `--dir`; now
  documented.
- `--api-key` is now surfaced as a global flag in every help screen and
  in the `--llm` reference.

Two rendering bugs in the help formatter:

- `themes add <id>` displayed without the variadic ellipsis even though
  it accepts multiple slugs and the description says "Theme
  identifier(s)". The arg formatter only applied `...` to optional args;
  now it applies to required+variadic too. Affects the signature line,
  the Arguments table, and the `help themes` subcommand listing.
- `help create` (and any other top-level command) didn't render a
  `Global:` section — only subcommand help did. `formatCommandHelp` now
  appends the same Global block as `formatSubcommandHelp`, so `--server`
  and `--api-key` are visible everywhere.

### Fixed — typo suggestions for unknown top-level commands

`pureadmin theme list`, `pureadmin theme publish --help`, and
`pureadmin help theme publish` all used to error with a bare
`Unknown command: theme` (and the `--help` variant dumped global usage with
no hint at all), even though the user was clearly one letter off from a
real command.

All three "unknown command" sites now share a `suggestCommand` helper that:

1. Tries singular↔plural first — the dominant typo class for this CLI
   (`theme` ↔ `themes`, `template` ↔ `templates`, `profile` ↔ `profiles`,
   `preset` ↔ `presets`).
2. Falls back to Levenshtein edit distance ≤ 1 — catches things like
   `themss list` → "Did you mean 'themes'?".
3. Returns nothing for unrelated input — `pureadmin xyzzy` still errors
   with the plain message so we don't hallucinate suggestions.

The suggestion is shown in the error; the command is **not** auto-routed —
silent autocorrect would be dangerous for destructive verbs like
`themes publish`.

## [1.3.3] - 2026-05-12 [PUBLISHED]

### Fixed — `--help` after a subcommand no longer executes the command

Until 1.3.3, the CLI only honored `--help` / `-h` as the very first argument.
Anywhere else, the catch-all flag parser silently captured it as a passthrough
boolean (`opts.help = true`) and the command continued to run. For inspection
verbs like `themes list --help` this was merely confusing; for destructive
verbs like `themes publish --help` and `templates publish --help` it performed
a real pack-and-upload against the resolved target.

`--help` / `-h` is now intercepted immediately after the command name and
before any flag parsing or network setup. The CLI prints the matching help
screen and exits:

- `pureadmin themes publish --help` → `themes publish` subcommand help
- `pureadmin themes --help` → `themes` command help
- `pureadmin themes --help publish` → same (position-tolerant)
- `pureadmin <unknown> --help` → falls back to global usage

A CLI test (`test/cli.test.js`) asserts the no-execute behavior so the same
regression can't reach destructive verbs again unnoticed.

### Fixed — `help <subcommand>` now resolves across nested commands

`pureadmin help publish` used to fail with `Unknown command: publish` because
the `help` handler only looked up top-level commands. Subcommands like
`publish`, `add`, `pack`, and `list` were therefore reachable only via the
full nested form (`help themes publish`).

The `help` handler now falls back to scanning every command's subcommands
when the top-level lookup misses:

- Unique match (e.g. `help add` → only `themes add`) → renders that
  subcommand's help directly.
- Multiple matches (e.g. `help publish` exists under `themes` and
  `templates`) → reports the ambiguity and lists the disambiguated forms:
  `pureadmin help themes publish`, `pureadmin help templates publish`.
- No match → unchanged `Unknown command: <name>` error.

## [1.3.2] - 2026-05-02 [PUBLISHED]

### Fixed — packed `theme.json` paths now match the published ZIP layout

`pureadmin themes pack` was rewriting the file *locations* on the way into the
ZIP (`dist/<id>.css` → `css/<id>.css`, `src/scss/<id>.scss` → `scss/<id>.scss`)
but leaving the source-tree paths in the embedded manifest untouched. The
published `theme.json` therefore declared `colorVariants[].file: "dist/<id>.css"`
and `exports.css: "./dist/<id>.css"` while the actual files lived at `css/<id>.css`,
causing 404s for any consumer that trusted the manifest.

The enriched manifest now normalizes:

- `colorVariants[*].file` → `css/<id>.css`
- `exports.css` → `css/<id>.css`
- `exports.scss` → `scss/<id>.scss` (or removed if the theme has no SCSS)

Already-published ZIPs need a repack-and-republish to pick up the corrected
manifest; consumers can probe `css/<id>.css` first as a defensive fallback.

## [1.3.1] - 2026-05-01

### Fixed — `.pureadmin.json` overrides no longer leak into `pureadmin.lock.json`

The 1.3.0 lockfile-split correctly identified declarations vs resolutions but
the install / update / add code paths consulted the merged view (base ⊕
local) when computing what to write into the lock. So if a developer had a
personal `.pureadmin.json` path override active and ran any theme verb, the
resulting lock entry recorded the local filesystem path. Once committed, the
leaked lock pointed at a path that existed only on that developer's machine —
breaking CI, Docker builds, and other developers' clones until someone reset
the lockfile by hand.

The invariant the 1.3.1 fix enforces:

> `pureadmin.lock.json` mirrors `pureadmin.json` exclusively. `.pureadmin.json`
> is a runtime overlay only — it affects what files end up on disk, but it
> never causes a lock write.

Concrete behavior changes:

- **`themes install`** — separates "what to put on disk" (uses merged view, so
  a `.pureadmin.json` `path` override snapshots from the path) from "what to
  write to the lock" (uses `pureadmin.json` exclusively). When a base
  declaration is registry but the lock entry has a path source (= leaked from
  a pre-1.3.1 install), the entry is treated as missing and re-resolved from
  the registry — so existing polluted lockfiles self-heal on next install.
- **`themes update`** — iterates `pureadmin.json` only. `.pureadmin.json`
  overrides are ignored entirely for both lock writes and disk writes (when an
  override is active, the on-disk override is left in place; the lock is
  updated to reflect the registry resolution).
- **`themes ci`** — operates on `pureadmin.json` + `pureadmin.lock.json`
  exclusively. `.pureadmin.json` is ignored even when present locally — the
  whole point of `ci` is strict reproduction of what's checked in.
- **`themes add --path <dir>`** — default mode (`.pureadmin.json`) no longer
  writes the lock. `--shared` mode (declaration goes into `pureadmin.json`)
  retains the lock write.
- **`loadProjectConfig`** — legacy inline `version` / `content_sha` /
  `fetched_at` fields in `.pureadmin.json` are stripped in memory rather than
  hoisted into the lock. Existing projects with this legacy shape simply lose
  the inline metadata on first read; `themes install` resolves the base
  declaration fresh from the registry next time.

### Local-theme dev workflow (unchanged from intent, now actually correct)

```bash
pureadmin themes add audi --path ../pure-admin-themes/audi   # → .pureadmin.json
# iterate on ../pure-admin-themes/audi
pureadmin themes install                                      # re-snapshots from the path; lock untouched
# when done:
pureadmin themes publish                                      # push to registry
pureadmin themes add audi                                     # → pureadmin.json + lock (registry)
# remove the .pureadmin.json entry, or leave it (you keep using your local copy, CI uses registry)
```

Other developers and CI/Docker clone the repo, run `pureadmin themes install`
or `pureadmin themes ci`, and reproduce the team's resolved versions exactly —
without ever needing the contributor's sibling theme repo.

### Tests

- New `test/themes.test.js` covers the lock-mirrors-base invariant from three
  angles: legacy `.pureadmin.json` inline fields are stripped (not hoisted),
  `themes add --path` default mode leaves the lock byte-identical, and
  `cmdInstall` with an override on top of a valid registry lock entry
  installs from the path while leaving the lock untouched.

## [1.3.0] - 2026-04-30

### Added — three-file project config (lockfile split)

The project config is now split across three files, modeled on the
`package.json` / `package-lock.json` convention:

- **`pureadmin.json`** — declarations only: which themes the project uses, and
  for each theme whether it's sourced from the API or from a path. Hand-edited
  by humans, checked in, and now **never modified by `themes update` or any
  other automated command**.
- **`pureadmin.lock.json`** *(new, checked in)* — the resolved state: the
  exact `version`, `content_sha`, `fetched_at`, and `source` per theme. Same
  shape and purpose as `package-lock.json`. Tool-managed; humans don't edit it
  directly.
- **`.pureadmin.json`** *(unchanged, gitignored)* — per-developer overrides:
  a personal local `path` for a theme they're reworking, dev API keys, etc.

The previous footgun was that `themes update` (and `themes add`, etc.)
mutated and re-saved the entire merged blob into `pureadmin.json`. So if a
developer added a personal `--path` override in `.pureadmin.json`, the next
`themes update` would silently bake that personal path into the team-shared
`pureadmin.json` — a guaranteed conflict on the next `git pull`. The
lockfile split eliminates this entirely: each command writes only the
file(s) appropriate for the change it's making.

### Added — three install verbs that mirror npm

| pureadmin verb | npm equivalent | Behavior |
|---|---|---|
| `themes install` | `npm install` | Default dev/setup verb. Lock present → install from lock. Lock missing or some declared theme not yet locked → resolve fresh from API (filtered by core version), download, write lockfile. |
| `themes update` | `npm update` | Bump every declared theme to the latest version compatible with the project's pure-admin-core. Re-download changed ones. Rewrite lockfile. |
| `themes ci` | `npm ci` | Strict reproduce. Fail if declarations and lock are out of sync, never write. CI use. |

`themes install` is the default — fresh clones, "get this project running"
flows. `themes update` is the deliberate "bump versions" verb. `themes ci`
is the strict CI verb that fails fast on lockfile drift instead of
silently advancing versions mid-pipeline.

### Added — theme resolution filtered by `@keenmate/pure-admin-core` version

`themes install`, `themes update`, and `themes add` auto-detect the
project's `@keenmate/pure-admin-core` version and pass it to the API as
`?core_version=X` so themes resolve to versions compatible with the
project's CSS framework. Detection probes:

1. `<projectRoot>/package.json` (Svelte / generic npm projects)
2. `<projectRoot>/assets/package.json` (Phoenix LiveView projects)

The resolved version in `node_modules/@keenmate/pure-admin-core/package.json`
wins over the declared range; declared ranges are stripped to their concrete
lower bound (e.g. `^2.5.0` → `2.5.0`). Non-version specifiers (`latest`,
`file:...`, `github:...`) skip the filter and warn — themes resolve to
absolute latest in that case.

### Added — `themes add --path <dir> [--shared]`

`themes add --path <dir>` now writes to `.pureadmin.json` (per-developer
override) by default, since the typical scenario is one developer reworking
a theme that the rest of the team consumes from the API. Pass `--shared` to
write to `pureadmin.json` instead — for the rare case where the team
genuinely co-locates theme source alongside the project.

### Changed — save routing per command

| Command | Writes |
|---|---|
| `themes install` | `pureadmin.lock.json` (only when something resolved fresh) |
| `themes update` | `pureadmin.lock.json` (always) |
| `themes ci` | nothing |
| `themes add <id>` | `pureadmin.json` (declarations) + `pureadmin.lock.json` (resolutions) |
| `themes add <id> --path <dir>` | `.pureadmin.json` (default) or `pureadmin.json` (`--shared`) + `pureadmin.lock.json` |

`pureadmin.json` is touched only when a human explicitly adds or removes a
team-shared theme. `git diff pureadmin.json` now shows intent changes only;
version movements show up in `git diff pureadmin.lock.json` for review.

### Changed — `pureadmin.json` schema for new projects

The `themes` block in `pureadmin.json` now contains declarations only:

```json
{
  "themes": {
    "audi": {},
    "ayu": { "offline": true }
  }
}
```

`version`, `content_sha`, and `fetched_at` are no longer written here —
they live in `pureadmin.lock.json`. `pureadmin create` now writes both
files. **Existing projects with the old shape continue to work**:
`loadProjectConfig` auto-migrates any `version` / `content_sha` /
`fetched_at` fields it finds in `pureadmin.json` into the lockfile in
memory. The base file isn't physically rewritten until a `themes add` /
`themes remove` triggers a base save, at which point the inline resolved
fields are stripped.

### Changed — `pureadmin create` no longer ships `pureadmin.json`

`pureadmin create` now generates `pureadmin.json` from `--themes` and
`recipe.themeSetup.themesDir`, then runs `themes install` to download themes
and write `pureadmin.lock.json`. Same flow a fresh-cloned project would use.
Templates no longer ship `template/pureadmin.json` — `themeSetup.themesDir`
in each `template.json` is the single source of truth for where themes are
extracted (`static/themes` for sveltekit, `public/themes` for spa,
`priv/static/themes` for phoenix). Phoenix LiveView projects now get a
`pureadmin.json` for free (was previously missing).

### Migration

For existing projects:

1. Run `pureadmin themes install` once. The auto-migration in
   `loadProjectConfig` hoists any inline `version` / `content_sha` /
   `fetched_at` fields from `pureadmin.json` into the lockfile in memory,
   and `themes install` then writes `pureadmin.lock.json` to disk.
2. Commit `pureadmin.lock.json` alongside `pureadmin.json`.
3. (Optional) Hand-edit `pureadmin.json` to remove the now-redundant `version`
   / `content_sha` fields. Or wait for the next `themes add` / `themes remove`
   to do it for you.
4. Update CI to call `pureadmin themes ci` instead of any prior verb — it's
   the strict-reproduce verb (fails fast on lockfile drift, writes nothing).

The `.pureadmin.json` file (per-developer overrides) is unchanged.

### Internal

- `lib/config.js` — `loadProjectConfig()` now returns `{ baseFile, baseData,
  localFile, localData, lockFile, lockData, data, themes, projectRoot }`.
  `data` is the merged top-level view (for `themesDir`, `targets`, etc.);
  `themes` is the per-theme merged view with provenance (`_layers: { base,
  local, lock }`). Replaces the old `{ path, data }` return.
- `saveProjectConfig` is replaced by three separate `saveBaseConfig` /
  `saveLocalConfig` / `saveLockData`. The merged blob is never round-tripped
  through a single save — each layer is written explicitly.
- The merged `data` view is computed via the immutable `deepMerge` helper
  (not `deepMergeInto`). Prevents `data.themes[slug]` mutations from
  silently mutating `baseData.themes[slug]` through shared references — a
  subtle bug that would have re-introduced the leak the refactor was meant
  to fix.
- `loadProjectConfig` walks up from cwd looking for any of the three files
  (previously only base + local). Project root is wherever the first match
  is found.
- New tests in `test/config.test.js` exercise the layered save routing
  (asserting that local overrides do NOT leak into the base file on
  `saveBaseConfig`, and that the lockfile is sorted for stable diffs).
- New `lib/helpers/core-version.js` with `detectCoreVersion(projectRoot)`
  and `stripRangePrefix(range)`. Pure functions, 25 tests.
- `cmdInstall` / `cmdUpdate` / `cmdCi` no longer call `process.exit` — they
  return `{ installed, failed, ... }`. The router converts non-zero failure
  counts into exit codes; internal callers (like `pureadmin create`) inspect
  the result and decide whether to continue.

### Documentation

- README — config section rewritten to describe the four-file model with a
  comparison table, full schema examples for each file, and a new
  "API key resolution" subsection that walks through the resolution chain
  and recommends where to put apiKeys (home for global default,
  `./.pureadmin.json` for project-specific, `PUREADMIN_API_KEY` env var for
  CI). Plus an `install` / `update` / `ci` comparison table.
- `--llm` reference output (`pureadmin --llm`) — config-files priority list
  expanded to include `pureadmin.lock.json` and the API-key resolution chain.
  Themes section now describes the lockfile model and the update/install
  split.
- New `docs/config-architecture.md` — long-form technical reference for
  future maintainers covering: the four files and their roles, the two load
  functions (`loadConfig` vs `loadProjectConfig`), the three save functions,
  save routing per command, auto-migration of legacy schemas, the
  immutable-deepMerge gotcha (and the regression test that catches it),
  guidance on adding new top-level / per-theme fields, and the API key
  resolution chain.

## [1.2.2] - 2026-04-26 [PUBLISHED]

### Changed
- **Wildcard segments in the version comparator.** `compareVersions` (`lib/version-check.js`) now treats explicit `x` or `*` segments as wildcards rather than 0. Lets pure-admin-io advertise `max_compat: "1.2.x"` (or `latest: "1.2.x"`) once and have any `1.2.*` CLI match — no more per-patch server-config bumps. The previous coincidental `"1.2.0" === "1.2.x"` case is preserved (1.2.0 falls within the 1.2.* wildcard). Server-side `min_write` parsing is unchanged: Elixir's `Version.parse!` still rejects wildcards there, so wildcards are useful for the two CLI-checked fields (`max_compat`, `latest`) only.

## [1.2.1] - 2026-04-26 [PUBLISHED]

### Added
- **`themes add --path <dir>`** — register a theme from a local directory instead of fetching from the API. Slug is read from `<dir>/theme.json`'s `id`; if a slug arg is also passed, it's validated against the manifest. The directory contents are snapshotted to `<projectRoot>/<themesDir>/<slug>/` (excluding `.git` / `node_modules`); the destination is wiped first so leftover files from a prior version don't linger. Persisted in `pureadmin.json` as `{ "path": "...", "version": "...", "offline": false }`.
- **`themes update` re-snapshots local-path themes** from disk instead of hitting the API. `theme.json`'s version becomes the new entry version on each refresh. Lets devs iterate on a sibling theme repo (e.g. `../pure-admin-themes/audi`) and pull changes into the consuming app with a single command.
- **`themes list --local` shows path-based themes distinctly** — entries with a `path` field render as `local: <path>` instead of the online/offline label, so you can see at a glance which themes are dev-iteration sources vs. published downloads.

### Fixed
- **`loadProjectConfig` now merges `.pureadmin.json` over `pureadmin.json`** for reads. Previously only `pureadmin.json` was loaded, so all `themes` commands silently ignored entries declared in the local override file (`themes update` would print "No themes configured" even when `.pureadmin.json` listed them). Saves still target `pureadmin.json` only — overrides stay in `.pureadmin.json` as intended. Brings `loadProjectConfig` in line with the global `loadConfig` layering.

## [1.2.0] - 2026-04-26 [PUBLISHED]

### Added
- **Symmetric `if: "feature-id"` condition on recipe steps** in `lib/commands/create.js`. Previously only `unless:` was supported (skip when feature enabled); now `if:` skips when feature is disabled. Universal — applies to `delete`, `patch`, `append`, `prepend`, `create`, `json-merge`, `call`. Lets opt-in features (e.g. Phoenix template's new `--form-demo`) attach their own patches and conditional creates without abusing `create-if` (which is restricted to file creation).
- **Bidirectional CLI ↔ server version negotiation.** The CLI now sends `X-Pureadmin-Cli-Version` on every API request (Node `http.get` and both `curl` upload sites). The server (pure-admin-io) advertises four headers on every API response: `X-Pureadmin-Server-Version`, `X-Pureadmin-Cli-Latest`, `X-Pureadmin-Cli-Min-Write`, `X-Pureadmin-Cli-Max-Compat`. Server-side values live in `config :pure_admin_io, :cli_compat` and can be overridden at boot via `PUREADMIN_CLI_LATEST` / `PUREADMIN_CLI_MIN_WRITE` / `PUREADMIN_CLI_MAX_COMPAT` env vars (no recompile).
- **Soft upgrade nudge on reads.** When the server's `Cli-Latest` is newer than this CLI, a one-line `▲ A newer pureadmin is available` notice prints after the command finishes. Throttled to once per 24 h via `~/.pureadmin/.last-update-check`.
- **Hard upgrade gate on writes.** `themes publish` / `templates publish` surface a `426 Upgrade Required` response from the server (when this CLI is below the server's `Cli-Min-Write`), printing the server's `message` and the `npm i -g @keenmate/pureadmin@latest` hint instead of the previous mute "failed".
- **Server-too-old detection (CLI side).** When this CLI is newer than the server's `Cli-Max-Compat`, the very first response triggers a hard fail with a downgrade hint pointing to a CLI version compatible with that server. Prevents footguns when developing against an outdated local pureadmin.io instance.
- **`lib/helpers/upload.js`** — shared `curlUpload({ url, apiKey, fieldName, filePath })` + `parseCurlIncluded(raw)`. Replaces the duplicated `curl -sf` blocks in `theme-publish.js` and `templates.js` with one helper that captures status + headers + body (so 4xx/5xx responses surface their messages instead of being swallowed by `-f`).
- **`lib/version-check.js`** — single source of truth for the version-negotiation contract: `recordResponse(headers)` (called by `http.js` and `upload.js`), `printPendingNudge()` (wired into `lib/cli.js` `finally`), `getCliVersion()`. Includes a tolerant semver compare that handles `1.2.x`-style ranges and prerelease suffixes.

### Changed
- **Upload error handling.** Both publish commands now distinguish 200 / unchanged / 426 / other-error and report each with its own status line + colored label.
- **`themes download` error message.** When invoked without a slug, the error now points to `themes add <slug>` / `themes update` for project-driven flows (those use `pureadmin.json`) instead of leaving users to wonder why the project file wasn't picked up.

## [1.1.0] - 2026-04-17 [UNPUBLISHED]

### Added
- **Asset manifest audit** (`lib/asset-manifest.js`) — cross-checks `assets/` folder, `theme.json` declarations, and CSS `url()` references. Catches the case where CSS uses a font that isn't listed in `theme.json` (file gets omitted from the zip → 404 after publish).
- **`themes pack` blocks bad packs** — undeclared CSS asset references and manifest-declared files missing on disk now stop the zip with a red error pointing to the fix. Files in `assets/` not declared in `theme.json` are flagged as yellow warnings.
- **`themes lint` (new command)** — quality/accessibility recommendations: WCAG contrast ratios for buttons and color slots, hardcoded border-radius detection. Advisory only; never exits non-zero.
- **Auto mode** — `--default-mode auto` (and new default for fresh apps) follows the OS `prefers-color-scheme` at runtime. Wizard offers an "Auto — follow OS" option per theme alongside the theme's declared modes.
- **Provenance tracking for `create`** — every resolved input (company, template, themes, default theme, display name, copyright, icon provider, default mode) now records where it came from (CLI flag / preset / company / workspace default / built-in fallback).
- **`ORG_PROFILE` and `APP_PROFILE` README placeholders** — new `setProfiles` preparator (`lib/create/preparators.js`) renders the raw company profile and the resolved app inputs as markdown bullet lists, each value annotated with a muted `_(source)_` suffix. Templates can drop these placeholders into their generated README.
- **`--default-mode` validation** — CLI rejects values outside `light|dark|auto` before the pipeline starts.
- **`templates validate` (new command)** — verifies manifest integrity before publish. Checks required fields (id, name, version), required structure (`template/` dir), and cross-checks declared checksums against actual file contents. Catches the stale-manifest case that causes server-side upload rejections.
- **`archiver` runtime dependency** — added to enable cross-platform zip creation in `templates pack` (previously relied on platform-specific PowerShell + Python fallbacks).
- **Configurable HTTP timeouts** — `pureadmin.json` / `~/.pureadmin.json` now honors optional top-level `"timeout"` (default 10000 ms, applies to API fetches) and `"downloadTimeout"` (default 30000 ms, applies to theme/template ZIP downloads). Useful for slow networks or local dev servers that are slower to respond.
- **Configurable zip extractor** — new optional `"extractor"` config field: `"unzip"`, `"tar"`, `"7zip"` (alias `"7z"`), or `"auto"` (default — tries unzip, falls back to tar). Set it in `.pureadmin.json` when your environment uses a specific tool. Unknown values fail fast at startup with the list of valid names; named extractors error clearly if the binary isn't on PATH.
- **`extractZip` renamed from `extractThemeZip`** — the function is fully generic (used to unpack theme *and* template ZIPs). The old name was misleading.
- **Markdown rendering in detail views.** `themes show <id>` and the new `templates show <id>` now render the manifest's `content` field (rich markdown with headings, lists, inline code, etc.) using `marked` + `marked-terminal`. Reflow to 80 columns, indented 2 spaces to align with the metadata block above.
- **New `templates show` command** — mirrors `themes show`: compact metadata (id, version, technology/variant, author, license, tags) on top, rendered markdown description below.
- **`marked` + `marked-terminal` runtime dependencies** added (~150KB) for the above.
- **Mutating filesystem ops centralized in `lib/helpers/files.js`.** Five new wrappers — `mkdir`, `writeFile`, `removeFile`, `removeDir`, `copyFile` — cover all 42 mutating `fs.*Sync` call sites across the CLI. They provide ergonomic defaults (mkdir is always recursive; removeDir is always recursive + force, matching every existing usage) and emit a one-line dim trace `[fs] <action> <path>` when verbose mode is on. Read-only ops (`readFileSync`, `existsSync`, `statSync`, `readdirSync`) are intentionally NOT wrapped — they don't mutate state and tracing them would drown out the useful output.
- **Verbose mode now reachable from config too.** Existing `--verbose` / `-v` CLI flag still works; you can also set `"verbose": true` in `pureadmin.json` / `~/.pureadmin.json`. The CLI flag wins when both are set.
- **`templates pack` no longer emits directory entries in zips.** The previous switch to `archiver.directory()` re-introduced explicit dir entries (`template/lib/`, `template/src/`, etc.), which the server's integrity check rejects with "file in ZIP but not declared". Pack now walks the tree and adds files individually via `archive.file()`, matching the server's per-file manifest model. The walker (`walkFiles`) is shared with checksum computation so both views of the tree stay in sync.
- **`cliDisable` feature field** — companion to the existing `cli` field in `template.json` features. `cli: "--foo"` enables a feature when the flag is passed; `cliDisable: "--bare"` *disables* a feature when the flag is passed. Lets templates expose meaningful opt-out flags without forcing the `--no-foo` naming convention. Used by the `demo-pages` feature in all three official templates.
- **Universal `unless: "feature-id"` on recipe steps.** Any recipe step (`delete`, `patch`, `append`, `prepend`, `json-merge`, `call`, etc.) can now skip itself when a named feature is enabled. Lives at the top of the steps loop in `create.js` so all action types get the gate for free. Templates use this to delete demo content when `--bare` flips the corresponding feature off.
- **`delete` recipe action handles directories.** Detects whether the path is a file or a directory and dispatches to `removeFile` or `removeDir` accordingly. Templates can now `{ "action": "delete", "path": "src/routes/users" }` to drop an entire route folder.
- **`--template-path` prefers the local `template.json`.** When iterating on a template via `--template-path /path/to/template`, the CLI now loads that path's `template.json` first instead of always hitting the API. API and bundled-CLI templates remain the fallback. Edits to a local template.json take effect on the next `create` run with no publish step needed.
- **"Generated pages" label** in the README App Profile + Project Info card (was "Pages"). The old label read as "all pages in the app" but only ever meant "pages from `--pages` flag-driven generators" — the rename makes the field's scope honest.
- **"Demo pages" row** in the README App Profile + Project Info card. Surfaces the bundled scaffold routes (Users, Settings) gated by the optional `demo-pages` template feature. Reads "Users, Settings (pass --bare to remove)" by default; "none (--bare)" when the feature was disabled. Skipped entirely when the template doesn't declare the feature.

### Fixed
- **`__ICON:*` placeholders no longer emit Font Awesome `<i>` tags when no icon flag is set.** Previously `iconProvider` silently defaulted to `'font-awesome'` even with no `--font-awesome` flag, so the resolver emitted `<i class="fa-solid fa-X">` tags but the FA stylesheet never loaded — invisible empty boxes in every generated app. Now `iconProvider = 'none'` when no flag/preset/company chose one, and `resolveIconMarkup` / `resolveIconAttr` return empty strings for `'none'`. The `collectCreateSummary` workaround that masked the lie for display ("font-awesome but actually none") is removed too.

### Changed
- **`themes validate` is now a hard correctness gate.** Checks asset manifest integrity, required `--pa-*` CSS variables, and color slot definitions. Exits non-zero on any error so it works as a CI gate. The previous WCAG/border-radius checks moved to `themes lint`.
- **Default mode flipped from `dark` to `auto`.** New apps follow OS appearance by default instead of forcing dark.
- **Reproducible `create` command includes more flags.** The "run this to recreate the app" line now emits `--name`, `--default-mode`, `--default-variant`, and the resolved `--company` (workspace-auto-detected) so the command works outside the matched workspace directory.
- **`lib/http.js` single source of truth for server URL.** Removed the stale init block that picked BASE_URL from env/config at module load — that value was always overwritten by `setBaseUrl()` in `cli.js:118`. Fetch functions now throw a clear error if called before `setBaseUrl()`, eliminating the two-different-precedence-orders smell.
- **`lib/http.js` refactored for shared error handling.** Extracted private `httpGet()` (URL + timeout + status check + request-level error plumbing) and `readBody()` (promisified buffer collector). `fetchJson` / `fetchText` / `downloadFile` each drop to 1–5 lines and use a consistent `HTTP <code> from <path>` error format (previously `downloadFile` just said `HTTP <code>`).
- **Helpers reorganized under `lib/helpers/`.** The old grab-bag `lib/files.js` had drifted to hold file ops, hashing, and object merging; `lib/formatting.js` was the only other pure helper. Split into four modules by concern: `lib/helpers/files.js` (copyDirSync, extractThemeZip), `lib/helpers/objects.js` (deepMerge + deepMergeInto), `lib/helpers/hashing.js` (sha256File, sha256String), `lib/helpers/formatting.js` (ANSI wrappers). All call sites updated; tests split correspondingly into `test/files.test.js`, `test/objects.test.js`, `test/hashing.test.js`.
- **Consolidated the duplicate `deepMerge` implementation.** Previously `lib/config.js` had a private `deepMergeConfig` (mutating) and `lib/files.js` exported `deepMerge` (immutable) — same semantics, different bodies, drift hazard. Both now route through `lib/helpers/objects.js` which exports two variants with shared behavior: `deepMerge(target, source)` (immutable, returns new object) for fresh bindings; `deepMergeInto(target, source)` (in-place) for `const`-held state like the module-level config object.

### Removed
- **Theme-manifest default-mode fallback in `create`** — the block that fetched `/api/themes/<id>` to read the theme's default mode is gone. `auto` handles the "don't force a mode" case without a network round-trip.

### Fixed
- **Unknown `--server <name>` now errors early.** Previously, `--server development` (with no "development" target defined) was silently treated as a raw URL — the CLI proceeded happily until it failed at upload time with cryptic network errors. Now `resolveTarget` distinguishes URL vs name by checking for `://` and throws `Unknown server target "X". Available targets: ...` before any command runs.
- **Misspelled `config.defaultTarget` no longer falls through silently.** Previously, a typo in `defaultTarget` would silently drop to the `https://pureadmin.io` fallback, risking unintended publishes to production. Now it throws with the available target list.
- **`templates pack` now recomputes checksums at pack time.** Previously, the CLI shipped whatever `checksums` block `template.json` had on disk — if files in `template/` or `pages/` had been edited since the last manual run of `scripts/update-checksums.js`, the server would reject the upload with "checksum mismatch". Pack now walks the template directory, hashes every file, computes metadata + summary shas, and injects an enriched `template.json` into the zip. No external script required; no side effects on the source tree.
- **`templates pack` now uses `archiver` instead of PowerShell/`zip`/Python.** Removes the platform-specific fallback dance and the Python-based directory-entry stripping workaround. Same module already used by `themes pack`.

---

## 1.0.1 (2026-04-15)

### Fixed
- **Config deep merge** — project-level `.pureadmin.json` with `targets` no longer nukes home-level apiKeys. Objects merge recursively; scalars/arrays overwrite.
- **Icon provider for Phoenix** — `--heroicons` flag + `lib/create/icons.js` with FA/Heroicons/Lucide maps
- **Makefile ecto-create** — gracefully skips when Ecto not installed (`--no-ecto`)
- **Endpoint URL display** — patch adds `port: 4000` to Phoenix config so it shows `http://localhost:4000`

---

## 1.0.0 (2026-04-15)

First stable release. Cross-technology template system with Phoenix LiveView support.

### Added
- **Phoenix LiveView template** (`--template phoenix-liveview`) — full Phoenix app with PureAdmin layout, sidebar, navbar, footer, profile panel, settings panel, toast container, page context, Makefile
- **Icon provider system** — `lib/create/icons.js` with FA + Heroicons for Phoenix (`--heroicons`), Lucide for Svelte (`--lucide`). Canonical icon maps, per-provider resolution
- **Template lifecycle** — `prepare(ctx, helpers)` + `prepareLate(ctx, helpers)`. Templates declare which preparators they need
- **Data collectors** — `collectSidebarItems/NavbarItems/ProfileItems/Brand/Footer/ThemeOptions/CreateSummary`. Technology-agnostic objects; templates render their own markup
- **`ctx` pipeline** — explicit `ctx.placeholders` dictionary, no closure magic
- **Extracted modules** — `naming.js` (case conversion), `preparators.js` (25+ helpers), `features.js` (resolve/scaffold/points), `icons.js` (maps + resolution)
- **Named targets** — `targets: { production: { url, apiKey }, local: { ... } }` in config
- **`scaffold.runFirst`** — run `mix phx.new` / `rails new` before template overrides
- **Flag validation** — unknown `--flags` checked against template features, catches typos
- **New placeholders** — `__APP_MODULE__`, `__APP_ID_SNAKE__`, `__PAGE_MODULE__`, `__CREATE_COMMAND__`, `__SCAFFOLD_FLAGS__`, `__ICON_CDN__`
- **Project Info card** — generated home pages show features, themes, CLI command
- **97 unit tests**

### Changed
- Single `__VAR__` format (dropped `{{VAR}}`)
- Default template: `svelte-sveltekit`
- Strict `prepare()` requirement for all templates
- Windows ZIP packer strips directory entries

---

## 1.0.0-rc09 (2026-04-06)

### Added
- **Data-driven command definitions** (`lib/commands.js`) — single source of truth for all commands, subcommands, args, flags. Drives help text, validation, and `--llm` output
- **`pureadmin help <command> [subcommand]`** — detailed help for any command (args, flags, descriptions)
- **`<resource> help <subcommand>`** — same, e.g. `pureadmin themes help download`
- **`--llm`** — outputs comprehensive reference document (concepts, commands, context) for LLM consumption
- **Per-resource help** — `pureadmin themes`, `templates`, `profiles`, `presets` show subcommand list

### Changed
- **Removed all legacy aliases** — no more top-level `build/pack/publish/info/rm`. All through `themes`/`templates` subcommands
- **`themes show`** replaces `themes info`
- **`profiles/presets delete`** replaces `rm`
- **Unknown flag validation** now reads known flags from command definitions, not hardcoded list

---

## 1.0.0-rc08 (2026-04-06)

### Added
- **`profiles list/show/delete`** — manage company profiles and workspace mappings
- **`presets list/show/delete`** — manage saved create presets
- **Workspace auto-detection** — `~/.pureadmin.json` → `workspaces` maps directory paths to companies with `defaultCompany` and `companies` list
- **Preset hints** — preset selection shows template, features, and themes

### Changed
- **Consistent command verbs** — all resources use `list`, `show`, `delete` (not `info`/`rm`)
- **`themes list`** replaces bare `themes` (no-args shows hint)
- **`themes list --local`** for project-configured themes
- **`themes add [id...]`** replaces bare `themes [id...]`
- **Top-level `list` removed** — use `themes list` or `templates list`

---

## 1.0.0-rc07 (2026-04-06)

### Added
- **Template operations API** — `template.helper.js` exports technology-specific operations: `addDependency`, `setConfigValue`, `inject`, `addHeadTag`, `addRoute`, `addSidebarItem`. Invoked via `{ "action": "call", "op": "...", "args": [...] }` recipe steps
- **`create-if` pipeline action** — create files conditionally based on feature flags
- **Wizard presets** — save wizard selections as named presets in `~/.pureadmin.json` → `createPresets`. Load "Last used" or any saved preset at wizard start to pre-fill all defaults
- **Condensed wizard** — parallel data loading, combined template select (technology+variant), single multiselect for features, combined theme/variant/mode "Default appearance" picker, summary as `note` box. ~5 prompts instead of 10+
- **`CLAUDE.md`** — CLI project documentation with pipeline, operations API, icon system

### Changed
- **Wizard company/profile moved first** — select profile before template
- **Display name auto-derived** — from company name or app name, no longer prompted separately

---

## 1.0.0-rc06 (2026-04-04)

### Added
- **Icon provider system** — `--font-awesome` (default), `--lucide`, `--fluent-ui` flags. Templates use `__ICON:name__` placeholders resolved to provider-specific markup at create time
- **Lucide support** — `@lucide/svelte@next` added as dependency, per-file imports auto-generated via `__EXTRA_IMPORTS__` placeholder
- **Interactive create wizard** — `pureadmin create` (no args) launches @clack/prompts wizard: pick technology → template → name → features → icon provider → themes → variant → mode → company
- **Wizard remembers selections** — saves to `~/.pureadmin.json` `lastCreate`, preselects on next run
- **Theme variant + mode selection** — wizard fetches theme metadata, prompts for default variant (e.g. Default/Blue/Green/Red) and mode (dark/light)
- **`__DEFAULT_MODE__` and `__DEFAULT_VARIANT__`** — FOUC script uses theme's actual default mode and variant instead of hardcoding
- **`pureadmin templates list/pack/publish`** — template management commands
- **`pureadmin themes` subcommands** — `update`, `build`, `pack`, `publish`, `validate` moved under `themes`
- **`--template <id>` fetches from API** — downloads template ZIP from `/api/templates/<id>/download`
- **`--no-install`** — skip dependency installation
- **Package manager detection** — pnpm > bun > npm, used for install, Makefile (`{{PM}}`/`{{PM_RUN}}`/`{{PM_EXEC}}`), and next steps
- **`template/` subfolder support** — separates tooling from project files
- **CLI split into 14 modules** under `lib/` — entry point is 15 lines
- **31 tests** using `node:test` (zero test dependencies)

### Fixed
- **`sv create` failed on names with spaces** — `{{APP_NAME}}` → `{{APP_ID}}` in scaffold commands
- **Makefile not substituted** in template-path (missing from extension list)
- **`ppnpm run` doubling** — `\b` word boundary in npm run replacement
- **`themesDir` priority** — app's `pureadmin.json` wins over recipe
- **Process hanging** — `process.exit(0)` after `main()`
- **Feature stripping** with downloaded templates (recipe object passed directly)
- **API key priority** — env var now overrides config files

### Changed
- **`pureadmin list`** — now lists templates (matches `create` flow), themes moved to `themes list`
- **Template manifest naming** — `id` + `name` aligned with theme convention
- **`sv create` uses detected pm** — `--install pnpm` instead of `--no-install`

---

## 1.0.0-rc05 (2026-04-04) — published to npm

(see rc06 for consolidated changelog)
- **`sv create` uses detected pm** — `--install pnpm` instead of always `--no-install`

---

## 1.0.0-rc04 (2026-04-02)

### Added
- **Template manifest system** — templates self-describe via `template.json` with features, placeholders, and dependencies. CLI reads manifest, resolves features, strips disabled `data-pa` blocks.
- **`--template-path`** — use a local template repo instead of downloading: `pureadmin create my-app --template-path ../svelte-pure-admin-template`
- **`--settings-panel`** — opt-in SettingsPanel (theme switcher)
- **`--profile-panel`** — opt-in ProfilePanel (now opt-in, not opt-out)
- **Recipe system for `create`** — templates fetched from API, bundled locally as fallback
- **6 recipe step actions** — `create`, `patch`, `append`, `prepend`, `delete`, `json-merge`
- **Page generators** — `pageTypes` (dashboard, list, detail, master-detail, form) with auto-generated routes + sidebar items
- **Company/preset profiles** — `--company keenmate --preset full` from `~/.pureadmin.json`
- **`--name`** — custom display name
- **`--font-awesome`** — FontAwesome CDN
- **`--no-makefile`** — skip Makefile
- **`--verbose`** — debug output (template sources, file sizes, unreplaced vars)
- **`--themes-dir`** — alias for `--dir`
- **Unknown flag detection** — aborts with error and lists known flags

### Changed
- **`create` rewritten as pipeline** — copy/scaffold → substitute placeholders → process template points → generate pages → install deps → download themes
- **Placeholder syntax `__VAR__`** — replaces `{{VAR}}` which conflicts with Svelte's expression syntax
- **`npx sv create`** — updated from deprecated `npm create svelte@latest`
- **Both panels opt-in** — ProfilePanel and SettingsPanel excluded by default (no flash on load)
- **Sidebar toggle** — uses `document.body.classList` like svelte-pure-admin demo (not Svelte bindings)
- **SidebarItem `labelText`** — matches svelte-pure-admin API (was `label`)
- **Card `titleText`** — matches svelte-pure-admin API (was `title`)
- **Svelte 5 `onsubmit`** — no `|preventDefault` modifier syntax

---

## 1.0.0-rc03 (2026-03-30)

### Added
- **`validate` command** — check theme CSS for readability (WCAG contrast ratios for outline/filled buttons and color slots per mode), required CSS variable definitions, and hardcoded border-radius consistency
- **Version from package.json** — `TOOL_VERSION` now reads from `package.json` instead of hardcoded constant

### Changed
- **JSON-only config** — removed dotenv `.pureadmin` support. Config files are now `pureadmin.json` (project, checked in) + `.pureadmin.json` (local overrides, gitignored) + `~/.pureadmin.json` (user defaults)
- **Config layering** — `.pureadmin.json` merges on top of `pureadmin.json` in the same directory, so secrets stay gitignored while project config is shared

---

## 1.0.0-rc02 (2026-03-29)

### Added
- **`build` command** — compile SCSS to CSS for one or all themes in a workspace. Works in multi-theme workspaces and single-theme projects.
- **`pack` command** — build + package themes into distributable ZIPs with SHA-256 integrity checksums (`checksums.files`, `checksums.metadata`, `content_sha`). Detects external domains in CSS, rejects undeclared JavaScript. Supports `--no-build` to skip compilation.
- **`publish` command** — build + pack + upload themes to pureadmin.io. API key resolved from `--api-key` flag, config files, or `$PUREADMIN_API_KEY`. Detects unchanged themes via checksum comparison.
- **`pure-admin.json` config** — project-level configuration file. Searched up from cwd. Stores URL, API key, theme directory, and theme state (version, content_sha, offline flag).
- **`~/.pure-admin.json` user config** — user-level defaults merged under project config.
- **`--server` flag** — override API base URL for any command.
- **Config merge** — user config loads first as defaults, project config overrides on top.
- **Header on every command** — shows tool version, target server URL, and config source.

### Changed
- Standalone scripts (`build-themes.js`, `pack-theme.js`, `pack-themes.js`, `publish-themes.js`) are now superseded by built-in CLI commands. The CLI is the single tool for all theme operations.

## 1.0.0-rc01 (2026-03-28)

### Added
- **`list` command** — list all available themes with slug, version, core compatibility, and tags
- **`info` command** — show full theme details (versions, variants, modes, content SHA, etc.)
- **`versions` command** — show available versions for a theme
- **`search` command** — search themes by name or description
- **`compatible` command** — filter themes by pure-admin-core version compatibility (supports `^`, `~`, `>=` semver ranges)
- **`download` command** — download theme ZIP, supports `--version` for specific version and `--output` for custom filename
- **`themes` command** — manage project themes: list configured themes, add new ones with download + extract. Supports `--offline` for air-gapped builds and `--dir` for custom output directory.
- **`update` command** — check configured themes for updates via `content_sha` comparison, re-download only what changed
- **`init` command** — scaffold a new theme project with template files and development tools
- **`create` command** — scaffold a SvelteKit app with Pure Admin components, theme switching, and FOUC prevention. Supports `--themes` and `--theme` for theme selection.
- Zero dependencies — uses only Node.js builtins
- Self-contained single-file CLI
