const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { cmdBuild } = require('../lib/features/themes/build-commands');

describe('cmdBuild', () => {
  it('throws when a theme cannot be built, so pack does not use stale CSS', async () => {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'pureadmin-build-'));
    // A theme with theme.json but no SCSS source
    fs.mkdirSync(path.join(workspace, 'broken'));
    fs.writeFileSync(path.join(workspace, 'broken', 'theme.json'), JSON.stringify({ id: 'broken' }));
    const previousCwd = process.cwd();
    const originalConsoleError = console.error;
    const originalConsoleLog = console.log;
    console.error = () => {};
    console.log = () => {};
    try {
      process.chdir(workspace);
      await assert.rejects(() => cmdBuild([]), /Build failed for 1 of 1 theme\(s\): broken/);
    } finally {
      console.error = originalConsoleError;
      console.log = originalConsoleLog;
      process.chdir(previousCwd);
      fs.rmSync(workspace, { recursive: true, force: true });
    }
  });
});

describe('cmdPack', () => {
  const { cmdPack } = require('../lib/features/themes/pack-commands');

  it('throws when a theme has no CSS, so publish does not upload', async () => {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'pureadmin-pack-'));
    fs.mkdirSync(path.join(workspace, 'nocss'));
    fs.writeFileSync(path.join(workspace, 'nocss', 'theme.json'), JSON.stringify({ id: 'nocss', version: '1.0.0' }));
    const previousCwd = process.cwd();
    const originalConsoleError = console.error;
    const originalConsoleLog = console.log;
    console.error = () => {};
    console.log = () => {};
    try {
      process.chdir(workspace);
      await assert.rejects(() => cmdPack([], { noBuild: true }), /Pack failed for 1 of 1 theme\(s\): nocss/);
    } finally {
      console.error = originalConsoleError;
      console.log = originalConsoleLog;
      process.chdir(previousCwd);
      fs.rmSync(workspace, { recursive: true, force: true });
    }
  });
});
