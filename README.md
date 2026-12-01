# @keenmate/pureadmin

The official CLI for [Pure Admin](https://github.com/keenmate/pure-admin) — a lightweight, data-focused CSS/SCSS admin framework built for real applications.

Build themes, validate accessibility, scaffold apps, and publish to [pureadmin.io](https://pureadmin.io).

## What's New in v1.4.0-rc01

Upgrade guide: the [1.4.0-rc01 release notes](release-notes/1.4.0-rc01.md); full list: the [CHANGELOG 1.4.0-rc01 section](CHANGELOG.md).

- **Exit codes — failures finally exit non-zero** — Through 1.3.4 every run exited 0, because the entry point forced `process.exit(0)` after `main()`, so CI could not tell a failed `themes publish` or `create` from a good one. Errors now exit 1 and are printed once by `cli.js`; commands throw instead of calling `process.exit` themselves. Several commands also claimed success after a failure: `create` printed "App created!" after a failed install (it now lists the problems and exits 1), `themes build` reported "Built N theme(s)" after a sass error, and publish counted an unreadable 200 response as "updated".
- **Config files — a malformed file is an error, never silently wiped** — `pureadmin.json`, `.pureadmin.json`, `~/.pureadmin.json`, the lockfile, `theme.json` and `template.json` used to be read as `{}` when they didn't parse. The `create` wizard and `profiles delete` then saved over `~/.pureadmin.json`, losing companies, workspaces and presets. Every one of them now stops with `Cannot parse <file>: …` and leaves the file alone.
- **themes validate / lint — the pure-css 2.0 token contract** — Validate now checks the whole token contract, derived from the built CSS: raw Sass left in custom properties, mode/variant classes declared in `theme.json` but missing from the CSS, `theme.json` against its `$schema`, tokens read with no fallback that nothing defines, and tokens a theme sets that nothing reads. Both commands follow the pure-css 2.0 names (`--pc-primary-color`, `--pc-palette-{1-9}`, `.pa-color-*` variants), so 2.0 themes no longer fail with false errors.
- **create — Lucide for Phoenix, and flag typos fail before anything is written** — `--lucide` now works for the Phoenix template: the generated app ships Lucide SVGs, an `<App>Web.Icons` module and the `icon_callback` wiring for keen_pure_admin 1.3's `<.icon>`. A misspelled flag (`--profil-panel`) used to be reported only after scaffolding and copying, leaving a half-created app; it is now rejected first. `help create` lists `--heroicons`, `--no-icons`, `--default-mode` and `--default-variant`.
- **themes add / publish — lockfile matches disk, and the API key stays private** — `themes add` recorded the core-compatible version in `pureadmin.lock.json` but downloaded the absolute latest; it now installs exactly the locked version, and a theme it can't add makes it exit 1. A failed upload no longer prints the curl command line, which contained `Authorization: Bearer <api key>` (in 1.3.4 with `--verbose`).
- **Templates — new helper names, old ones still work** — Template helpers are now `helpers.getSidebarItems` / `getBrand` / `getFooter` / `getThemeOptions` / `getCreateSummary` and `ctx.themes`. The 1.3 names (`collect*`, `ctx.themesData`, `resolveFA`, `resolveHero`) remain as deprecated aliases, so existing templates generate the same apps. Templates that use the new names need CLI 1.4 or newer.

## What's New in v1.3.4
- **Fix: typo suggestions for unknown top-level commands** — `pureadmin theme list`, `pureadmin theme publish --help`, and `pureadmin help theme publish` all used to error with a bare `Unknown command: theme` (and the `--help` variant dumped global usage with no hint), even though the user was one letter off from a real command. All three "unknown command" sites now share a `suggestCommand` helper that tries singular↔plural first (the dominant typo class — `theme` ↔ `themes`, `template` ↔ `templates`, `profile` ↔ `profiles`, `preset` ↔ `presets`) then falls back to Levenshtein edit distance ≤ 1 (so `themss list` → "Did you mean 'themes'?"). Unrelated input like `pureadmin xyzzy` still errors plainly — no hallucinated suggestions. The command is **not** auto-routed; silent autocorrect would be dangerous for destructive verbs like `themes publish`.

## What's New in v1.3.3
- **Fix: `--help` after a subcommand no longer executes the command** — `pureadmin themes publish --help` and other subcommand `--help` invocations used to fall through the catch-all flag parser as a passthrough boolean and run the real command — which for destructive verbs like `themes publish` and `templates publish` meant a live pack-and-upload against the resolved target. `--help` / `-h` is now intercepted immediately after the command name and routed to the matching help screen before any flag parsing or network setup. Works at any position: `themes publish --help`, `themes --help publish`, and `<unknown> --help` all do the right thing.
- **Fix: `help <subcommand>` now resolves across nested commands** — `pureadmin help publish` used to error with `Unknown command: publish` because the `help` handler only searched top-level commands. It now falls back to scanning subcommands: `help add` shows `themes add` directly (unique match), and `help publish` reports the ambiguity and lists the disambiguated forms (`help themes publish`, `help templates publish`). Unknown names still error as before.

- **14 themes** — Audi, Ayu, Cobalt2, Corporate, Dark, Darkmatter, Dracula, Express, Gruvbox, Minimal, Night Owl, One Dark, Tokyo Night, Cafe Industrial
- **Browse & download** — [pureadmin.io](https://pureadmin.io)
- **Theme source** — [github.com/keenmate/pure-admin-themes](https://github.com/keenmate/pure-admin-themes)
- **Framework source** — [github.com/keenmate/pure-admin](https://github.com/keenmate/pure-admin)

## Install

```bash
npm install -g @keenmate/pureadmin
```

Or use without installing:

```bash
npx @keenmate/pureadmin <command>
```

## Commands

### create — Create a Pure Admin app

```bash
# Interactive wizard
pureadmin create

# Direct
pureadmin create my-app --template svelte-spa --font-awesome --profile-panel

# With company preset
pureadmin create my-app --company keenmate --preset full
```

| Flag | Description |
|------|-------------|
| `--template <id>` | Template to use (fetched from API) |
| `--template-path <dir>` | Use a local template directory |
| `--name <name>` | Custom display name |
| `--themes <list>` | Comma-separated theme slugs |
| `--theme <slug>` | Default theme |
| `--font-awesome` | FontAwesome 6 icons |
| `--lucide` | Lucide icons (Svelte components; Phoenix: bundled SVGs) |
| `--heroicons` | Heroicons (Phoenix templates) |
| `--fluent-ui` | Fluent UI icons |
| `--no-icons` | No icons at all |
| `--profile-panel` | User profile panel |
| `--settings-panel` | Theme switcher panel |
| `--company <id>` | Company profile from `~/.pureadmin.json` |
| `--preset <name>` | Feature/page preset |
| `--default-mode <mode>` | Initial color mode: `light`, `dark` or `auto` (default) |
| `--default-variant <id>` | Initial color variant of the default theme |
| `--no-install` | Skip dependency installation |
| `--no-build` | Skip initial build |
| `--no-makefile` | Skip Makefile |
| `--verbose` | Debug output |

Without an icon flag, the template's default icon provider is used (none if it declares no default). An unknown `--company` or `--preset` is an error.

Package manager is auto-detected (pnpm > bun > npm).

### themes — Browse and manage themes

```bash
pureadmin themes list                   # List all themes from API
pureadmin themes list --local           # List project-configured themes
pureadmin themes show audi              # Show theme details
pureadmin themes search "dark font"     # Search themes
pureadmin themes versions audi          # Available versions
pureadmin themes compatible 2.0.0       # Themes for a core version
pureadmin themes download audi          # Download theme ZIP
pureadmin themes add express dark       # Add themes to project
pureadmin themes add express --offline  # Add and commit to repo
pureadmin themes add audi --path ../pure-admin-themes/audi  # Local-dev override (writes to .pureadmin.json by default)
pureadmin themes install                # Install themes from declarations + lock; resolves any not yet locked (default dev/setup verb; like npm install)
pureadmin themes update                 # Bump declared themes to latest compatible with pure-admin-core (like npm update)
pureadmin themes ci                     # Strict reproduce — fail if a declared theme isn't locked (CI use; like npm ci)
pureadmin themes init my-theme          # Scaffold a new theme project
pureadmin themes build                  # Compile SCSS to CSS
pureadmin themes pack                   # Package into ZIP
pureadmin themes publish                # Pack + upload to pureadmin.io
pureadmin themes validate               # Correctness checks (tokens, assets, manifest); exits 1 on errors
pureadmin themes lint                   # Quality advice (contrast, hardcoded values); never fails
```

### templates — Browse and publish templates

```bash
pureadmin templates list                # List available templates from API
pureadmin templates show svelte-spa     # Show template details
pureadmin templates validate            # Check manifest and checksums before publishing
pureadmin templates pack                # Package into ZIP
pureadmin templates publish             # Pack + upload to pureadmin.io
```

### profiles — Company profiles

```bash
pureadmin profiles list                 # List profiles and workspace mappings
pureadmin profiles show keenmate        # Show profile details
pureadmin profiles delete keenmate      # Remove a profile
```

### presets — Saved create configurations

```bash
pureadmin presets list                  # List saved presets
pureadmin presets show my-setup         # Show preset details
pureadmin presets delete my-setup       # Remove a preset
```

## Configuration

JSON files at three levels for global config, plus a project-local lockfile. Modeled on npm's `package.json` / `package-lock.json` split.

| File | Purpose | Check in? |
|------|---------|-----------|
| `~/.pureadmin.json` | User defaults (API URL, default target, API keys) | N/A |
| `pureadmin.json` | **Declarations**: which themes the project uses, themesDir, etc. Hand-edited by humans. | Yes |
| `pureadmin.lock.json` | **Resolutions**: resolved version + content_sha + fetched_at per theme. Tool-managed. | Yes |
| `.pureadmin.json` | **Per-developer overrides**: personal local `path`, dev API keys, etc. | No (gitignore) |

CLI flags (`--server`, `--api-key`) and env vars (`PUREADMIN_URL`, `PUREADMIN_API_KEY`) override all config files — except that a target's `apiKey` in a config file wins over `PUREADMIN_API_KEY` (see [API key resolution](#api-key-resolution)). A malformed config file stops the command with `Cannot parse <file>`. The search for `pureadmin.json` / `.pureadmin.json` walks up from the current folder and stops at your home folder.

### pureadmin.json (declarations)

Checked into the repo. **Never modified by `themes install`, `update` or `ci`** — only by `themes add` (and by you). So `git diff pureadmin.json` always shows intent changes only:

```json
{
  "themesDir": "static/themes",
  "themes": {
    "audi": {},
    "ayu": { "offline": true }
  }
}
```

A theme entry can be `{}` (remote, default), `{ "offline": true }` (commit theme files to repo for airgapped builds), or `{ "path": "../shared-themes/audi" }` (rare: team co-locates the source).

### pureadmin.lock.json (resolutions)

Checked into the repo. Tool-managed. Records exact resolved state per theme so installs are reproducible. Same purpose as `package-lock.json`:

```json
{
  "_format": 1,
  "themes": {
    "audi": {
      "version": "2.3.4",
      "content_sha": "sha256:abc...",
      "fetched_at": "2026-04-28T09:38:05.110Z",
      "source": "remote"
    }
  }
}
```

Updated by `themes install`, `themes update`, and `themes add`. Read by `themes ci`. Sorted alphabetically by slug for stable diffs.

### .pureadmin.json (per-developer overrides)

Gitignored. Merges on top of `pureadmin.json` — use for personal local-path overrides and secrets:

```json
{
  "themes": {
    "audi": { "path": "../pure-admin-themes/audi" }
  },
  "targets": {
    "local": { "url": "http://localhost:8888", "apiKey": "dev-key" }
  }
}
```

Your personal `path` overrides the team's `pureadmin.json` declaration for `audi`. **Crucially, no automated command (`install`, `update`, `ci`) writes your override into `pureadmin.json`** — that file stays pristine. Your override never reaches `pureadmin.lock.json` either: the lock records only what `pureadmin.json` declares, so CI and your teammates reproduce the build without it.

### Three install verbs (mirror npm)

| | `themes install` | `themes update` | `themes ci` |
|---|---|---|---|
| **npm equivalent** | `npm install` | `npm update` | `npm ci` |
| **Purpose** | "Get this project running" | "Bump versions" | "Reproduce exactly" |
| **Use case** | Default dev/setup verb; fresh clone | Developer wants newer versions | CI pipeline |
| **Source of truth** | Declarations + lock | Declarations | Lock |
| **Resolves fresh from API?** | Only for declared themes not in lock | Always (every declared theme) | Never |
| **Writes lockfile?** | Yes, when something resolved fresh | Yes, every run | Never |
| **Fails if a declared theme isn't locked?** | No (resolves it) | No (rewrites lock) | Yes (with hint to run `install`) |

All three pass the project's `@keenmate/pure-admin-core` version (auto-detected from `package.json` or `assets/package.json` for Phoenix) to the API as `?core_version=X` so themes resolve to compatible versions.

Use `themes install` for normal setup. Use `themes update` deliberately when you want to bump versions, then commit the lockfile diff. Use `themes ci` in CI pipelines so they always install exactly what was reviewed and merged.

### ~/.pureadmin.json (user defaults)

Base defaults for all projects. On Windows: `C:\Users\<username>\.pureadmin.json`

```json
{
  "url": "https://pureadmin.io",
  "apiKey": "your-default-key",
  "companies": {
    "keenmate": {
      "name": "KeenMate s.r.o.",
      "copyright": "© 2026 KeenMate s.r.o.",
      "defaultThemes": "corporate,audi,dark",
      "defaultTheme": "corporate"
    }
  },
  "workspaces": {
    "C:/Git/KM": {
      "defaultCompany": "keenmate",
      "companies": ["keenmate", "babetti"]
    }
  }
}
```

**Workspace detection:** When you run `pureadmin create` from a directory matching a workspace path (e.g. `C:\Git\KM\my-project`), the matching company profile is auto-selected. The wizard filters to workspace companies and preselects `defaultCompany`.

### API key resolution

Used by `themes publish` and `templates publish`. Resolved in this order; first match wins:

1. **`--api-key <key>`** flag on the command line.
2. **The resolved target's `apiKey`** — comes from a `targets.<name>.apiKey` block in any of the three JSON files (most-local file wins on conflict). The target name is set by `--server <name>` or `defaultTarget` in your config.
3. **`PUREADMIN_API_KEY` env var** — for CI environments that don't want to commit a config file.
4. **Top-level `apiKey`** — same three JSON files, deepest one wins. So you can put an `apiKey` at the root of `~/.pureadmin.json` for a global default, or in `./.pureadmin.json` for a project-specific override.

With no key from any of these, publish stops before packing anything.

**Where to put your apiKey in practice:**

- **For everyday personal use across all projects** → `~/.pureadmin.json` top-level `apiKey`.
- **For a project-specific key (e.g. a different test/staging key)** → `./.pureadmin.json` (gitignored).
- **For CI** → `PUREADMIN_API_KEY` env var via your CI platform's secret store.

**Don't put apiKeys in `./pureadmin.json`** — that file is checked in.

## License

MIT
