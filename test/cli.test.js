const { describe, it, after } = require('node:test');
const assert = require('node:assert');
const { execSync, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CLI = path.join(__dirname, '..', 'bin', 'pureadmin.js');
const run = (args, cwd) => execSync(`node "${CLI}" ${args}`, { encoding: 'utf-8', timeout: 10000, cwd });

// `create` tests run here, not in the repo root, so generated apps don't land in the repo.
const scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pureadmin-cli-scratch-'));
after(() => fs.rmSync(scratchDir, { recursive: true, force: true }));

describe('CLI', () => {
  it('--version prints version', () => {
    const output = run('--version');
    assert.match(output, /^pureadmin v\d+\.\d+\.\d+/);
  });

  it('--help shows usage', () => {
    const output = run('--help');
    assert.ok(output.includes('Commands:'));
    assert.ok(output.includes('Themes:'));
    assert.ok(output.includes('Templates:'));
  });

  it('no args shows usage', () => {
    const output = run('');
    assert.ok(output.includes('Usage:'));
  });

  it('unknown command shows error', () => {
    try {
      run('nonexistent');
      assert.fail('should have thrown');
    } catch (err) {
      assert.ok(err.stderr.includes('Unknown command'));
    }
  });

  it('unknown flags show error after template features are resolved', () => {
    // After template features are loaded, the CLI validates that every
    // passthrough flag matches a declared feature. Bogus flags error.
    try {
      run('create tmp-flag-test --bogus-flag --server http://127.0.0.1:1', scratchDir);
      assert.fail('should have thrown');
    } catch (err) {
      const output = (err.stdout || '') + (err.stderr || '');
      assert.ok(output.includes('unknown flag') || output.includes('--bogus-flag'),
        'Should show error for unrecognized flag');
    }
  });

  it('list shows hint to use themes/templates list', () => {
    try {
      run('list');
      assert.fail('should have thrown');
    } catch (err) {
      assert.ok(err.stderr.includes('themes list') || err.stderr.includes('templates list'));
    }
  });

  it('themes with no args shows help', () => {
    const output = run('themes');
    assert.ok(output.includes('list') && output.includes('show'));
  });

  it('profiles list works', () => {
    const output = run('profiles list');
    assert.ok(output.includes('profile(s)') || output.includes('No company'));
  });

  it('presets list works', () => {
    const output = run('presets list');
    assert.ok(output.includes('preset(s)') || output.includes('No presets'));
  });

  it('--help after a subcommand shows help, does not execute', () => {
    // Regression: `themes publish --help` used to run a real publish because
    // --help fell through to the unknown-flag passthrough as opts.help = true.
    const output = run('themes publish --help');
    assert.ok(output.includes('themes publish'), 'should show subcommand help');
    assert.ok(output.includes('Flags:') || output.includes('--no-build'),
      'should show flag listing, not run the command');
    assert.ok(!output.toLowerCase().includes('uploading'),
      'must not actually publish');
  });

  it('--help on a command with subcommands shows command help', () => {
    const output = run('themes --help');
    assert.ok(output.includes('themes'));
    assert.ok(output.includes('publish') && output.includes('list'),
      'should list subcommands');
  });

  it('-h after a subcommand also shows help', () => {
    const output = run('themes publish -h');
    assert.ok(output.includes('themes publish'));
  });

  it('help <subcommand> resolves unique nested subcommands', () => {
    // `add` exists only under `themes` — should resolve unambiguously.
    const output = run('help add');
    assert.ok(output.includes('themes add'),
      'should render themes add subcommand help');
  });

  it('help <subcommand> lists candidates when ambiguous', () => {
    // `publish` exists under both `themes` and `templates`.
    try {
      run('help publish');
      assert.fail('should have errored on ambiguous subcommand');
    } catch (err) {
      const output = (err.stdout || '') + (err.stderr || '');
      assert.ok(output.includes('themes publish') && output.includes('templates publish'),
        'should list both candidates');
    }
  });

  it('help <unknown> still reports unknown command', () => {
    try {
      run('help totally-not-a-thing');
      assert.fail('should have errored');
    } catch (err) {
      assert.ok(err.stderr.includes('Unknown command'));
    }
  });

  it('singular typo on default branch suggests plural', () => {
    // `theme list` (singular) → did-you-mean 'themes'
    try {
      run('theme list');
      assert.fail('should have errored');
    } catch (err) {
      assert.ok(err.stderr.includes("Did you mean 'themes'"),
        `expected suggestion, got: ${err.stderr}`);
    }
  });

  it('singular typo with --help suggests plural', () => {
    // `theme publish --help` → did-you-mean 'themes'
    try {
      run('theme publish --help');
      assert.fail('should have errored');
    } catch (err) {
      assert.ok(err.stderr.includes("Did you mean 'themes'"),
        `expected suggestion, got: ${err.stderr}`);
    }
  });

  it('help <singular-typo> suggests plural', () => {
    // `help theme publish` → did-you-mean 'themes'
    try {
      run('help theme publish');
      assert.fail('should have errored');
    } catch (err) {
      assert.ok(err.stderr.includes("Did you mean 'themes'"),
        `expected suggestion, got: ${err.stderr}`);
    }
  });

  it('edit-distance-1 typo suggests the closest command', () => {
    // `themss` → one substitution from `themes`
    try {
      run('themss list');
      assert.fail('should have errored');
    } catch (err) {
      assert.ok(err.stderr.includes("Did you mean 'themes'"),
        `expected suggestion, got: ${err.stderr}`);
    }
  });

  it('totally unrelated typo has no suggestion', () => {
    try {
      run('xyzzy');
      assert.fail('should have errored');
    } catch (err) {
      assert.ok(err.stderr.includes('Unknown command'),
        `expected plain unknown-command error, got: ${err.stderr}`);
      assert.ok(!err.stderr.includes('Did you mean'),
        'should not hallucinate a suggestion for unrelated input');
    }
  });

  it('create with name but no server still runs', () => {
    // create with a name works (will fail at template fetch, but doesn't error on arg parsing)
    try {
      run('create test-cli-check --no-build --no-install --server http://127.0.0.1:1', scratchDir);
    } catch {
      // Expected to fail (no server), but shouldn't fail on arg parsing
    }
  });
});

// ── Exit codes and user-config safety ──
// Each test runs the CLI with HOME pointed at a temp dir, so the real
// ~/.pureadmin.json is never read or written.

const sandboxes = [];
after(() => { for (const dir of sandboxes) fs.rmSync(dir, { recursive: true, force: true }); });

function runInSandbox(args, { files = {} } = {}) {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'pureadmin-cli-'));
  sandboxes.push(sandbox);
  // The sandbox is HOME and contains the working dir, so the project search
  // (which stops at HOME) never reaches the real ~/.pureadmin.json.
  const home = sandbox;
  const workDir = path.join(sandbox, 'work');
  fs.mkdirSync(workDir);
  for (const [relativePath, content] of Object.entries(files)) {
    const filePath = path.join(sandbox, relativePath.replace(/^home\//, ''));
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content);
  }
  const result = spawnSync('node', [CLI, ...args], {
    cwd: workDir,
    encoding: 'utf-8',
    timeout: 10000,
    env: { ...process.env, HOME: home, USERPROFILE: home, PUREADMIN_URL: 'http://127.0.0.1:1' },
  });
  return { ...result, sandbox, home, workDir };
}

describe('exit codes', () => {
  it('a failing command exits 1', () => {
    const { status, stderr } = runInSandbox(['profiles', 'bogus']);
    assert.strictEqual(status, 1);
    assert.match(stderr, /Unknown profiles subcommand: bogus/);
  });

  it('a missing profile exits 1', () => {
    const { status, stderr } = runInSandbox(['profiles', 'show', 'nope']);
    assert.strictEqual(status, 1);
    assert.match(stderr, /Profile "nope" not found/);
  });

  it('a missing preset exits 1', () => {
    const { status } = runInSandbox(['presets', 'show', 'nope']);
    assert.strictEqual(status, 1);
  });

  it('a successful command exits 0', () => {
    const { status } = runInSandbox(['profiles', 'list']);
    assert.strictEqual(status, 0);
  });

  it('an unreachable server exits 1', () => {
    const { status } = runInSandbox(['themes', 'versions', 'foo']);
    assert.strictEqual(status, 1);
  });
});

describe('malformed ~/.pureadmin.json', () => {
  const malformed = '{ "companies": { "acme": { "name": "Acme" } }, oops';

  it('profiles delete fails and leaves the file untouched', () => {
    const { status, stderr, home } = runInSandbox(['profiles', 'delete', 'acme'], {
      files: { 'home/.pureadmin.json': malformed },
    });
    assert.strictEqual(status, 1);
    assert.match(stderr, /Cannot parse .*\.pureadmin\.json/);
    assert.strictEqual(fs.readFileSync(path.join(home, '.pureadmin.json'), 'utf-8'), malformed);
  });

  it('presets delete fails and leaves the file untouched', () => {
    const { status, home } = runInSandbox(['presets', 'delete', 'x'], {
      files: { 'home/.pureadmin.json': malformed },
    });
    assert.strictEqual(status, 1);
    assert.strictEqual(fs.readFileSync(path.join(home, '.pureadmin.json'), 'utf-8'), malformed);
  });
});

describe('create — unknown flags', () => {
  const minimalTemplate = {
    'template/template.json': JSON.stringify({
      id: 'mini', version: '1.0.0',
      features: { profilePanel: { cli: '--profile-panel' } },
    }),
    'template/template/README.md': '# __APP_NAME__\n',
  };

  it('a typo fails before anything is written', () => {
    const { status, stderr, workDir } = runInSandbox(
      ['create', 'my-app', '--template-path', '../template', '--no-install', '--profil-panel'],
      { files: minimalTemplate },
    );
    assert.strictEqual(status, 1, stderr);
    assert.match(stderr, /unknown flag\(s\): --profil-panel/);
    assert.match(stderr, /supports: --profile-panel/);
    assert.deepStrictEqual(fs.readdirSync(workDir), [], 'no app directory should be created');
  });
});

describe('errors are reported once, with exit code 1', () => {
  it('a malformed pureadmin.json is reported without a stack trace', () => {
    const { status, stderr } = runInSandbox(['themes', 'list', '--local'], {
      files: { 'work/pureadmin.json': '{ "themes": { oops' },
    });
    assert.strictEqual(status, 1);
    assert.match(stderr, /Cannot parse .*pureadmin\.json/);
    assert.doesNotMatch(stderr, /\n\s+at /, 'no stack trace');
  });

  it('an unknown templates subcommand exits 1', () => {
    const { status, stderr } = runInSandbox(['templates', 'bogus']);
    assert.strictEqual(status, 1);
    assert.match(stderr, /Unknown templates subcommand: bogus/);
  });

  it('a missing required argument exits 1', () => {
    const { status, stderr } = runInSandbox(['themes', 'show']);
    assert.strictEqual(status, 1);
    assert.match(stderr, /requires a theme slug/);
  });

  it('an unknown theme name exits 1', () => {
    const { status, stderr } = runInSandbox(['themes', 'validate', 'nope'], {
      files: { 'work/real/theme.json': JSON.stringify({ id: 'real' }) },
    });
    assert.strictEqual(status, 1);
    assert.match(stderr, /Theme "nope" not found/);
  });
});
