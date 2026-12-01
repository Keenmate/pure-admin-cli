// ---------------------------------------------------------------------------
// Command definitions — single source of truth for commands and flags.
// cli.js parses arguments from these flag definitions (getFlagSpecs);
// help.js renders help and the --llm reference from them.
// ---------------------------------------------------------------------------

/**
 * Command schema:
 * {
 *   description: string,
 *   args: [{ name, required, description }],
 *   flags: [{ flag, alias, value, description }],
 *   subcommands: { name: CommandSchema }
 * }
 */

const commands = {
  create: {
    description: 'Create a Pure Admin app (interactive wizard if no name)',
    args: [
      { name: 'name', required: false, description: 'App name (kebab-case). Omit for interactive wizard.' }
    ],
    flags: [
      { flag: '--template', value: '<id>', description: 'Template to use (fetched from API)' },
      { flag: '--template-path', value: '<dir>', description: 'Use a local template directory' },
      { flag: '--name', value: '<name>', description: 'Display name' },
      { flag: '--themes', value: '<list>', description: 'Comma-separated theme slugs' },
      { flag: '--theme', value: '<slug>', description: 'Default theme' },
      { flag: '--font-awesome', description: 'FontAwesome 6 icons (default)' },
      { flag: '--lucide', description: 'Lucide icons (Svelte components)' },
      { flag: '--fluent-ui', description: 'Fluent UI icons' },
      { flag: '--heroicons', description: 'Heroicons (Phoenix templates)' },
      { flag: '--no-icons', description: 'No icons at all' },
      { flag: '--profile-panel', description: 'User profile panel' },
      { flag: '--settings-panel', description: 'Theme switcher panel' },
      { flag: '--company', value: '<id>', description: 'Company profile from ~/.pureadmin.json' },
      { flag: '--preset', value: '<name>', description: 'Feature/page preset' },
      { flag: '--default-mode', value: '<mode>', description: 'Initial color mode: light, dark or auto (default)' },
      { flag: '--default-variant', value: '<id>', description: 'Initial color variant of the default theme' },
      { flag: '--no-install', description: 'Skip dependency installation' },
      { flag: '--no-build', description: 'Skip initial build' },
      { flag: '--no-makefile', description: 'Skip Makefile generation' },
      { flag: '--verbose', alias: '-v', description: 'Debug output' },
    ],
  },

  themes: {
    description: 'Browse and manage Pure Admin themes',
    subcommands: {
      list: {
        description: 'List all themes from API',
        flags: [
          { flag: '--local', description: 'List themes configured in this project instead' },
        ],
      },
      show: {
        description: 'Show theme details, versions, core compat',
        args: [{ name: 'id', required: true, description: 'Theme identifier' }],
      },
      add: {
        description: 'Add themes to project',
        args: [{ name: 'id', required: true, variadic: true, description: 'Theme identifier(s)' }],
        flags: [
          { flag: '--offline', description: 'Commit theme files to repo' },
          { flag: '--dir', value: '<path>', alias: '--themes-dir', description: 'Theme output directory' },
          { flag: '--path', value: '<dir>', description: 'Add a theme from a local directory instead of the API (slug taken from theme.json)' },
        ],
      },
      search: {
        description: 'Search themes by name or description',
        args: [{ name: 'query', required: true, description: 'Search query' }],
      },
      versions: {
        description: 'Show available versions for a theme',
        args: [{ name: 'id', required: true, description: 'Theme identifier' }],
      },
      compatible: {
        description: 'List themes compatible with a core version',
        args: [{ name: 'version', required: true, description: 'Core version (e.g. 2.0.0)' }],
      },
      download: {
        description: 'Download a theme ZIP',
        args: [{ name: 'id', required: true, description: 'Theme identifier' }],
        flags: [
          { flag: '--version', value: '<ver>', description: 'Specific version (default: latest)' },
          { flag: '--output', value: '<file>', description: 'Output filename' },
        ],
      },
      init: {
        description: 'Scaffold a new theme project',
        args: [
          { name: 'id', required: true, description: 'Theme identifier' },
          { name: 'name', required: false, description: 'Display name' },
        ],
      },
      update: {
        description: 'Bump declared themes to latest versions compatible with pure-admin-core (rewrites lockfile)',
      },
      install: {
        description: 'Install themes from declarations + lockfile; resolves any not yet locked (default dev/setup verb)',
      },
      ci: {
        description: 'Install exactly what the lockfile records, fail if out of sync (npm ci equivalent)',
      },
      build: {
        description: 'Compile SCSS to CSS',
        args: [{ name: 'id', required: false, variadic: true, description: 'Theme(s) to build (default: all)' }],
      },
      pack: {
        description: 'Package theme(s) into ZIP',
        args: [{ name: 'id', required: false, variadic: true, description: 'Theme(s) to pack (default: all)' }],
        flags: [
          { flag: '--no-build', description: 'Skip building before packing' },
          { flag: '--output', value: '<dir>', description: 'Output directory (default: dist)' },
        ],
      },
      publish: {
        description: 'Pack + upload themes to pureadmin.io',
        args: [{ name: 'id', required: false, variadic: true, description: 'Theme(s) to publish (default: all)' }],
        flags: [
          { flag: '--no-build', description: 'Skip building before packing' },
        ],
      },
      validate: {
        description: 'Hard correctness checks: manifest, required vars, color slots',
        args: [{ name: 'id', required: false, variadic: true, description: 'Theme(s) to validate (default: all)' }],
      },
      lint: {
        description: 'Quality recommendations: WCAG contrast, hardcoded values',
        args: [{ name: 'id', required: false, variadic: true, description: 'Theme(s) to lint (default: all)' }],
      },
    },
  },

  templates: {
    description: 'Browse and publish Pure Admin templates',
    subcommands: {
      list: {
        description: 'List available templates from API',
      },
      show: {
        description: 'Show a template with rendered markdown description',
        args: [{ name: 'id', required: true, description: 'Template identifier' }],
      },
      pack: {
        description: 'Package template(s) into ZIP',
        args: [{ name: 'id', required: false, variadic: true, description: 'Template(s) to pack (default: all)' }],
      },
      publish: {
        description: 'Pack + upload templates to pureadmin.io',
        args: [{ name: 'id', required: false, variadic: true, description: 'Template(s) to publish (default: all)' }],
      },
      validate: {
        description: 'Verify manifest integrity and checksums before publish',
        args: [{ name: 'id', required: false, variadic: true, description: 'Template(s) to validate (default: all)' }],
      },
    },
  },

  profiles: {
    description: 'Manage company profiles and workspace mappings',
    subcommands: {
      list: {
        description: 'List all profiles',
      },
      show: {
        description: 'Show profile details',
        args: [{ name: 'id', required: true, description: 'Profile identifier' }],
      },
      delete: {
        description: 'Remove a profile',
        args: [{ name: 'id', required: true, description: 'Profile identifier' }],
      },
    },
  },

  presets: {
    description: 'Manage saved create configurations',
    subcommands: {
      list: {
        description: 'List all presets',
      },
      show: {
        description: 'Show preset details',
        args: [{ name: 'name', required: true, description: 'Preset name' }],
      },
      delete: {
        description: 'Remove a preset',
        args: [{ name: 'name', required: true, description: 'Preset name' }],
      },
    },
  },
};

// Global flags (available on all commands)
const globalFlags = [
  { flag: '--server', value: '<target|url>', description: 'Target name from config.targets, or raw URL (must have scheme)' },
  { flag: '--api-key', value: '<key>', description: 'Override resolved API key (for publish commands)' },
];

// ---------------------------------------------------------------------------
// Help text generators
// ---------------------------------------------------------------------------

// Render an arg as it appears in a command signature: `<name>`, `<name...>`,
// `[name]`, `[name...]`. Variadic applies to required AND optional args.
// Every defined flag (global, command and subcommand), for the argument
// parser: flag or alias → { optKey, hasValue }. The opts key is the camelCase
// flag name (--template-path → templatePath); an alias maps to its flag's key
// (--themes-dir → dir, -v → verbose).
function getFlagSpecs() {
  const flagSpecs = new Map();
  const addFlag = (definition) => {
    const optKey = definition.flag.replace(/^--/, '').replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
    const spec = { optKey, hasValue: !!definition.value };
    flagSpecs.set(definition.flag, spec);
    if (definition.alias) flagSpecs.set(definition.alias, spec);
  };
  globalFlags.forEach(addFlag);
  for (const command of Object.values(commands)) {
    (command.flags || []).forEach(addFlag);
    for (const subcommand of Object.values(command.subcommands || {})) {
      (subcommand.flags || []).forEach(addFlag);
    }
  }
  return flagSpecs;
}

module.exports = { commands, globalFlags, getFlagSpecs };
