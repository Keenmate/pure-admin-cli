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

## Planned

### #2 — token-completeness check in `validate`

**Goal:** replace the hand-maintained ~11-var `required` list with a check that
derives the *consumed* token set from the compiled framework and flags tokens a
theme never resolves — per mode. This is the check that would have caught the
FOUC class of bug, and it scales automatically as components are added (no list
to maintain).

**Approach:**
- From the built theme CSS, extract the set of tokens **referenced** via
  `var(--pc-…/--pa-…/--base-…)` and the set **defined** (`--x:`), reusing the
  same parsing as `contrast-audit`/`lint`.
- A referenced token is "resolved" if it's either defined in-theme (in `:root`
  or the relevant mode block) **or** every `var()` reference to it supplies an
  inline fallback (`var(--x, <fallback>)`). Tokens with no definition *and* a
  bare reference somewhere are the real risk.
- Report per mode (light/dark): tokens referenced-but-unresolved.

**Decision — hard fail vs. warn:** start as a **`validate` warning**, not a
hard fail. On `corporate` there are currently **25 referenced-but-never-defined
tokens** that lean purely on inline `var(…, fallback)` (range slider, KPI cell,
splitter structural defaults — mostly legitimate). Hard-failing would break
every theme until those 25 are triaged. Ship as a warning, triage the list,
then consider promoting genuinely-required tokens to hard failures.

**Triage note — two suspicious tokens** surfaced in the 25:
- `--pc-text-color` (no numeric suffix — likely a typo for `--pc-text-color-1`)
- `--pc-text-color-3`

  Both are *referenced by the framework* but *not defined by themes*; confirm
  whether they have inline fallbacks everywhere they're used, and whether the
  reference itself is a bug in core/pure-css. This check would surface them.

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
