// Help, version and the --llm reference through the real binary, in a
// sandbox. The --help regression runs where a publish WOULD succeed (a theme,
// an API key, a server that accepts uploads), so a broken --help shows up as
// an upload, not as a missing string.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { runCli, startStubServer } = require('./support/cli-sandbox');
const { commands } = require('../lib/command-definitions');
const { TOOL_VERSION } = require('../lib/shared/providers/config-provider');

const plain = s => s.replace(/\x1b\[[0-9;]*m/g, '');

describe('--help never runs the command', () => {
  let stub;
  before(async () => {
    stub = await startStubServer({ 'POST /api/themes/upload': { body: { status: 'updated' } } });
  });
  after(() => stub.close());

  const publishable = {
    'work/theme.json': { id: 't', name: 'T', version: '1.0.0' },
    'work/dist/t.css': ':root { --pc-main-bg: #fff; }',
  };

  for (const args of [['themes', 'publish', '--help'], ['themes', 'publish', '-h'], ['templates', 'publish', '--help']]) {
    it(`${args.join(' ')} shows help and uploads nothing`, async () => {
      stub.requests.length = 0;
      const { status, stdout, stderr, workDir } = await runCli([...args, '--no-build'], {
        server: stub.url, files: publishable, env: { PUREADMIN_API_KEY: 'test-key' },
      });
      assert.strictEqual(status, 0, stderr);
      assert.match(plain(stdout), new RegExp(`${args[0]} ${args[1]}`));
      assert.match(plain(stdout), /Global:/);
      assert.strictEqual(stub.requests.length, 0, 'nothing may be uploaded');
      assert.ok(!fs.existsSync(path.join(workDir, 'dist', 'pure-admin-theme-t-1.0.0.zip')), 'nothing may be packed');
    });
  }
});

describe('version and help', () => {
  it('-V prints the version from package.json', async () => {
    const { status, stdout } = await runCli(['-V']);
    assert.strictEqual(status, 0);
    assert.strictEqual(stdout.trim(), `pureadmin v${TOOL_VERSION}`);
  });

  it('-h prints the global usage', async () => {
    const { status, stdout } = await runCli(['-h']);
    assert.strictEqual(status, 0);
    assert.match(plain(stdout), /Usage:/);
  });

  it('help create lists every create flag', async () => {
    const { status, stdout } = await runCli(['help', 'create']);
    assert.strictEqual(status, 0);
    const text = plain(stdout);
    for (const { flag } of commands.create.flags) assert.ok(text.includes(flag), `help create is missing ${flag}`);
  });
});

describe('--llm reference', () => {
  let text;
  before(async () => {
    const { status, stdout } = await runCli(['--llm']);
    assert.strictEqual(status, 0);
    text = stdout;
  });

  it('covers every command and subcommand', () => {
    for (const [name, command] of Object.entries(commands)) {
      assert.ok(text.includes(`pureadmin ${name}`), `--llm is missing pureadmin ${name}`);
      for (const sub of Object.keys(command.subcommands || {})) {
        assert.ok(text.includes(`${name} ${sub}`), `--llm is missing ${name} ${sub}`);
      }
    }
  });

  it('lists every create flag', () => {
    for (const { flag } of commands.create.flags) assert.ok(text.includes(flag), `--llm is missing create ${flag}`);
  });
});
