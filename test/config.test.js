const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  getOptionalJsonFile,
  getProjectConfig,
  saveBaseConfig,
  saveLocalConfig,
  saveLockFile,
  TOOL_VERSION,
  TOOL_NAME,
} = require('../lib/shared/providers/config-provider');

describe('config', () => {
  it('TOOL_VERSION matches package.json', () => {
    const pkg = require('../package.json');
    assert.strictEqual(TOOL_VERSION, pkg.version);
  });

  it('TOOL_NAME is pureadmin', () => {
    assert.strictEqual(TOOL_NAME, 'pureadmin');
  });

  it('getOptionalJsonFile returns parsed JSON for valid file', () => {
    const result = getOptionalJsonFile(path.join(__dirname, '..', 'package.json'));
    assert.strictEqual(result.name, '@keenmate/pureadmin');
  });

  it('getOptionalJsonFile returns null for missing file', () => {
    const result = getOptionalJsonFile('/nonexistent/path.json');
    assert.strictEqual(result, null);
  });
});

// Helper for the file-fixture tests below.
function withTempProject(layout, fn) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-cfg-'));
  const cwd = process.cwd();
  try {
    for (const [name, content] of Object.entries(layout)) {
      fs.writeFileSync(path.join(tmp, name), JSON.stringify(content));
    }
    process.chdir(tmp);
    return fn(tmp);
  } finally {
    process.chdir(cwd);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// Regression: bare-string theme entries in .pureadmin.json (legacy attempt at
// local-path themes) used to silently corrupt pureadmin.json. The chain was:
//   1. .pureadmin.json: { themes: { audi: "../path" } }   (string)
//   2. pureadmin.json:  { themes: { audi: { ... } } }
//   3. getProjectConfig deep-merged → audi became the string (overwrote)
//   4. themes update did { ...info, version, ... } where info was a string
//      → string spread into char-indexed keys: { "0": ".", "1": ".", ... }
//   5. saveProjectConfig wrote that mess back to pureadmin.json.
//
// Fix: getProjectConfig auto-promotes string theme entries to { path: <s> }
// in BOTH base and local data, matching the --path feature shape.
describe('getProjectConfig — string theme entry promotion', () => {
  it('normalizes a string theme entry in .pureadmin.json to { path } in localData', () => {
    withTempProject({
      'pureadmin.json': { themes: { audi: { offline: false } } },
      '.pureadmin.json': { themes: { audi: '../pure-admin-themes/audi' } },
    }, () => {
      const proj = getProjectConfig();
      const localAudi = proj.localData.themes.audi;
      assert.strictEqual(typeof localAudi, 'object', 'string entry must be promoted to an object');
      assert.ok(localAudi !== null, 'entry must not be null');
      assert.strictEqual(localAudi.path, '../pure-admin-themes/audi');
      // Corruption signature: spreading a string yields {0:".",1:".",...}.
      assert.strictEqual(localAudi['0'], undefined, 'no character-index keys (corruption signature)');
    });
  });

  it('merged themes view exposes the promoted path with provenance', () => {
    withTempProject({
      'pureadmin.json': { themes: { audi: { offline: false } } },
      '.pureadmin.json': { themes: { audi: '../pure-admin-themes/audi' } },
    }, () => {
      const proj = getProjectConfig();
      const audi = proj.themes.audi;
      assert.strictEqual(audi.path, '../pure-admin-themes/audi');
      assert.strictEqual(audi.offline, false);
      assert.deepStrictEqual(audi._layers, { base: true, local: true, lock: false });
    });
  });
});

// The whole point of the lockfile split: a developer's local override in
// .pureadmin.json must never leak into the shared pureadmin.json, even after
// `themes update` resolves new versions and persists them.
describe('layered save routing', () => {
  it('saveBaseConfig writes only baseData (local override does not leak in)', () => {
    withTempProject({
      'pureadmin.json': { themesDir: 'static/themes', themes: { audi: {} } },
      '.pureadmin.json': { themes: { audi: { path: '../pure-admin-themes/audi' } } },
    }, (tmp) => {
      const proj = getProjectConfig();
      // Sanity: merged view sees the override
      assert.strictEqual(proj.themes.audi.path, '../pure-admin-themes/audi');
      // Save base — should NOT pick up the local path
      saveBaseConfig(proj.baseFile, proj.baseData);
      const baseOnDisk = JSON.parse(fs.readFileSync(path.join(tmp, 'pureadmin.json'), 'utf-8'));
      assert.deepStrictEqual(baseOnDisk.themes.audi, {},
        'pureadmin.json must NOT contain the local override .path');
    });
  });

  it('saveLockFile writes resolved fields (version, content_sha) only into the lockfile', () => {
    withTempProject({
      'pureadmin.json': { themesDir: 'static/themes', themes: { audi: {} } },
    }, (tmp) => {
      const proj = getProjectConfig();
      proj.lockData.themes = {
        audi: {
          version: '2.3.5',
          content_sha: 'sha256:xyz',
          fetched_at: '2026-04-28T00:00:00.000Z',
          source: 'remote',
        },
      };
      saveLockFile(proj.lockFile, proj.lockData);

      const baseOnDisk = JSON.parse(fs.readFileSync(path.join(tmp, 'pureadmin.json'), 'utf-8'));
      const lockOnDisk = JSON.parse(fs.readFileSync(path.join(tmp, 'pureadmin.lock.json'), 'utf-8'));

      // Base file is untouched (no version, no content_sha)
      assert.deepStrictEqual(baseOnDisk.themes.audi, {});
      // Lockfile carries the resolved metadata
      assert.strictEqual(lockOnDisk.themes.audi.version, '2.3.5');
      assert.strictEqual(lockOnDisk.themes.audi.content_sha, 'sha256:xyz');
      assert.strictEqual(lockOnDisk._format, 1, 'lockfile carries the format version');
    });
  });

  it('saveLocalConfig is a no-op when localData is empty', () => {
    withTempProject({
      'pureadmin.json': { themesDir: 'static/themes', themes: {} },
    }, (tmp) => {
      const localPath = path.join(tmp, '.pureadmin.json');
      saveLocalConfig(localPath, {});
      assert.strictEqual(fs.existsSync(localPath), false,
        'empty localData should not create .pureadmin.json');
    });
  });

  it('lockfile entries are sorted by slug for stable diffs', () => {
    withTempProject({
      'pureadmin.json': { themesDir: 'static/themes', themes: { z: {}, a: {}, m: {} } },
    }, (tmp) => {
      const proj = getProjectConfig();
      proj.lockData.themes = {
        z: { version: '1.0.0', source: 'remote' },
        a: { version: '1.0.0', source: 'remote' },
        m: { version: '1.0.0', source: 'remote' },
      };
      saveLockFile(proj.lockFile, proj.lockData);
      const onDisk = fs.readFileSync(path.join(tmp, 'pureadmin.lock.json'), 'utf-8');
      // The first slug-line in the themes block must be "a", then "m", then "z"
      const themesIdx = onDisk.indexOf('"themes"');
      const tail = onDisk.slice(themesIdx);
      const aIdx = tail.indexOf('"a"');
      const mIdx = tail.indexOf('"m"');
      const zIdx = tail.indexOf('"z"');
      assert.ok(aIdx < mIdx && mIdx < zIdx, `expected slugs sorted alphabetically; got order a=${aIdx} m=${mIdx} z=${zIdx}`);
    });
  });
});

describe('malformed config files', () => {
  it('getOptionalJsonFile throws with the file path for malformed JSON', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-cfg-bad-'));
    const filePath = path.join(tmp, 'pureadmin.json');
    fs.writeFileSync(filePath, '{ "themes": { oops');
    try {
      assert.throws(() => getOptionalJsonFile(filePath), (err) => err.message.startsWith(`Cannot parse ${filePath}`));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

// Runs fn with HOME / USERPROFILE pointed at a temp dir laid out from `files`.
function withHome(files, fn) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-home-'));
  const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, cwd: process.cwd() };
  for (const [name, content] of Object.entries(files)) {
    const p = path.join(home, name);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, typeof content === 'string' ? content : JSON.stringify(content));
  }
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  try {
    return fn(home);
  } finally {
    process.chdir(saved.cwd);
    process.env.HOME = saved.HOME;
    process.env.USERPROFILE = saved.USERPROFILE;
    fs.rmSync(home, { recursive: true, force: true });
  }
}

describe('the project search stops at HOME', () => {
  it('~/.pureadmin.json is not taken as a project file for a folder under HOME', () => {
    withHome({ '.pureadmin.json': { defaultTarget: 'x' }, 'sub/dir/keep.txt': '' }, (home) => {
      const start = path.join(home, 'sub', 'dir');
      const project = getProjectConfig(start);
      assert.strictEqual(project.projectRoot, start, 'no project found → the start folder, never HOME');
      assert.deepStrictEqual(project.localData, {});
    });
  });

  it('a real project under HOME is still found', () => {
    withHome({ '.pureadmin.json': {}, 'app/pureadmin.json': { themesDir: 't' }, 'app/src/keep.txt': '' }, (home) => {
      assert.strictEqual(getProjectConfig(path.join(home, 'app', 'src')).projectRoot, path.join(home, 'app'));
    });
  });
});

describe('getUserConfig', () => {
  const { getUserConfig, saveUserConfig } = require('../lib/shared/providers/config-provider');

  it('refuses a malformed ~/.pureadmin.json instead of returning {}', () => {
    withHome({ '.pureadmin.json': '{ "companies": oops' }, () => {
      assert.throws(() => getUserConfig(), /Cannot parse .*\.pureadmin\.json/);
    });
  });

  it('round-trips through saveUserConfig', () => {
    withHome({}, () => {
      assert.deepStrictEqual(getUserConfig(), {});
      const data = { companies: { a: { name: 'A' } }, createPresets: { p: { templateId: 't' } } };
      saveUserConfig(data);
      assert.deepStrictEqual(getUserConfig(), data);
    });
  });
});

describe('resolveTarget and getApiKey', () => {
  const { config, resolveTarget, getApiKey } = require('../lib/shared/providers/config-provider');
  function withConfig(values, env, fn) {
    const savedConfig = { ...config };
    const savedEnv = { PUREADMIN_URL: process.env.PUREADMIN_URL, PUREADMIN_API_KEY: process.env.PUREADMIN_API_KEY };
    for (const key of Object.keys(config)) delete config[key];
    Object.assign(config, values);
    delete process.env.PUREADMIN_URL;
    delete process.env.PUREADMIN_API_KEY;
    Object.assign(process.env, env);
    try {
      return fn();
    } finally {
      for (const key of Object.keys(config)) delete config[key];
      Object.assign(config, savedConfig);
      for (const [k, v] of Object.entries(savedEnv)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    }
  }
  const targets = { targets: { prod: { url: 'https://prod.test/', apiKey: 'prod-key' }, dev: { url: 'http://dev.test' } } };

  it('a target name gives its url (no trailing slash) and key', () => {
    withConfig(targets, {}, () => {
      assert.deepStrictEqual(resolveTarget('prod'), { url: 'https://prod.test', apiKey: 'prod-key', source: 'target "prod"' });
    });
  });

  it('a raw URL takes the key of the target with that URL', () => {
    withConfig(targets, {}, () => {
      assert.strictEqual(resolveTarget('https://prod.test').apiKey, 'prod-key');
      assert.strictEqual(resolveTarget('http://other.test').apiKey, null);
    });
  });

  it('--server beats PUREADMIN_URL, which beats defaultTarget', () => {
    withConfig({ ...targets, defaultTarget: 'dev' }, { PUREADMIN_URL: 'prod' }, () => {
      assert.strictEqual(resolveTarget('http://flag.test').url, 'http://flag.test');
      assert.strictEqual(resolveTarget(undefined).url, 'https://prod.test');
    });
    withConfig({ ...targets, defaultTarget: 'dev' }, {}, () => {
      assert.strictEqual(resolveTarget(undefined).url, 'http://dev.test');
    });
  });

  it('unknown names and a misspelled defaultTarget throw', () => {
    withConfig(targets, {}, () => {
      assert.throws(() => resolveTarget('staging'), /Unknown server target "staging"\. Available targets: prod, dev/);
    });
    withConfig({ ...targets, defaultTarget: 'prdo' }, {}, () => {
      assert.throws(() => resolveTarget(undefined), /defaultTarget = "prdo" but no such target/);
    });
  });

  it('API key: --api-key / target key, then PUREADMIN_API_KEY, then top-level apiKey', () => {
    withConfig({ apiKey: 'config-key' }, { PUREADMIN_API_KEY: 'env-key' }, () => {
      assert.strictEqual(getApiKey({ apiKey: 'flag-key' }), 'flag-key');
      assert.strictEqual(getApiKey({}), 'env-key');
    });
    withConfig({ apiKey: 'config-key' }, {}, () => {
      assert.strictEqual(getApiKey({}), 'config-key');
    });
  });

  it('no API key anywhere is refused with setup help', () => {
    withConfig({}, {}, () => {
      assert.throws(() => getApiKey({}), /API key is required[\s\S]*--api-key[\s\S]*PUREADMIN_API_KEY/);
    });
  });
});
