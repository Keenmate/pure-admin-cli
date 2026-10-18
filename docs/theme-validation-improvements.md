# Theme validation — improvement plan

Tracks planned upgrades to `pureadmin themes validate` / `themes lint`
(`lib/commands/theme-validate.js`, `lib/commands/theme-lint.js`).

## Background — what the gate covers today

Two checks are wired into `make validate` / `make lint`:

- **`validate`** (hard pass/fail): asset-manifest consistency, presence of
  ~11 foundation vars + `--pc-color-1..9`.
- **`lint`** (soft suggestions): hex-only contrast for buttons (6 outline +
  6 filled), color slots 1-9, command palette (3 pairs); hardcoded
  border-radius sniff.

Measured against a built `corporate.css`: the framework **references 314
distinct `--pc-/--pa-/--base-` tokens** via `var()`, and `validate` checks the
presence of **~20** of them → roughly **6% of the consumed contract**. A theme
that forgot every `--pa-modal-*`, `--pa-card-*`, `--pa-tooltip-*`,
`--pa-alert-*`, etc. would pass `validate` clean — the exact failure mode
behind the 2.8.0 FOUC bug (unresolved `var()` → invalid declaration → surfaces
lose their colour).

The thorough contrast auditor (`contrast-audit.mjs` in the `pure-admin-themes`
repo — name-matched `-text`/`-bg` pairing, composited translucent fills,
color-mix eval) is a **standalone script not wired into any `make` target or
the CLI**. So broad contrast coverage only happens when run by hand.

## Done

- **#1 — mode-split rekey** (`theme-lint.js`, commit `0c98c1f`).
  `splitCssModes` was keyed on the pre-rc18 names (`.pa-mode-*`, `.pa-color-*`)
  and mapped `:root → dark`. Post `--pa-* → --pc-*` migration, themes emit
  light values at `:root` (and `:root, .pc-mode-light`) with dark overrides at
  `.pc-mode-dark`, so the old regex linted the light block *as* dark and never
  matched the real dark block. Rekeyed to `.pc-mode-*` / `.pc-color-*` and
  mapped `:root`/`.pc-mode-light → light`, `.pc-mode-dark → dark`. Verified on
  the `dark` theme: clean 513 KB light / 21 KB dark split.

- **#2 — token-completeness check** (`lib/theme-css-audit.js`, wired into
  `theme-validate.js`). Unresolved tokens (bare `var()`, never defined) and dead
  overrides (a `--pc-`/`--pa-` token the theme's own SCSS sets that nothing reads) as
  warnings; raw Sass in custom-property values, declared mode/variant classes
  missing from the CSS, and the `theme.json` `$schema` check as errors. First run
  found `--pc-text-color` (core split-button menu items, fixed → `-1`) and 8 dead
  `--pc-multiselect-*` in cafeindustrial (removed). The "25 tokens leaning on
  fallbacks" are fine by design — only *bare* references count.
- **pure-css 2.0 renames:** validate/lint read `--pc-primary-color`, `--pc-palette-N`,
  `--pc-on-palette-N-text-color`; lint's variant split keys on `.pa-color-*` (the
  class themes declare), not `.pc-color-*`.

## Planned

### #3 — fold `contrast-audit.mjs` into `themes lint`

**Goal:** retire the orphaned standalone script and make thorough contrast a
first-class part of `make lint`, including real dark-mode coverage.

**Why:** `lint`'s current contrast checks are **hex-only** — they `continue`
whenever a token resolves to `var()`, `color-mix()`, or a non-hex value. In
dark blocks most surfaces are redefined via `var()`/color-mix, so they slip
through even after the #1 mode-split fix (observed: `dark` theme's dark block
reports `page-bg=—`, `modal=—`). `contrast-audit.mjs` already handles
name-matched `-text`/`-bg` pairing, translucent-fill compositing, and color-mix
evaluation — that logic should live in the CLI.

**Approach:**
- Port the pairing + colour-resolution engine from
  `pure-admin-themes/contrast-audit.mjs` into a CLI helper
  (e.g. `lib/helpers/contrast.js`), or a shared module the lint command calls.
- Extend `lintThemeCss` to run the name-matched pass in addition to (or
  replacing) the hardcoded button/slot/palette lists.
- Keep threshold semantics consistent with today's `lint` (3:1 warn floor,
  4.5:1 recommended) and the audit script (3:1).
- Once ported and verified against the themes repo, delete
  `pure-admin-themes/contrast-audit.mjs` (or make it a thin shim that calls the
  CLI) so there's a single source of truth.

**Coupling:** `#3` supersedes the manual audit workflow used during the rc21
theme-contrast pass. After it lands, `make lint` from the themes repo is the
canonical contrast gate.
