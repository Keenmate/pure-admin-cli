// ---------------------------------------------------------------------------
// Scaffolding provider — the external tools `create` runs: the package
// manager probe, the template's scaffold command (sv create, mix phx.new, …)
// and the dependency install. Their output goes straight to the terminal.
// ---------------------------------------------------------------------------
const { execSync } = require('child_process');

// The package manager to use: pnpm, else bun, else npm.
function getPackageManager() {
  for (const packageManager of ['pnpm', 'bun']) {
    try {
      execSync(`${packageManager} --version`, { stdio: 'pipe' });
      return packageManager;
    } catch {
      // Not installed — try the next one.
    }
  }
  return 'npm';
}

// Run the scaffold command in cwd; if it fails, the fallback command.
// Throws when both fail.
function runScaffold({ command, fallbackCommand, cwd }) {
  try {
    execSync(command, { cwd, stdio: 'inherit' });
  } catch {
    try {
      execSync(fallbackCommand, { cwd, stdio: 'inherit' });
    } catch (err) {
      throw new Error(`Scaffold failed (${err.message.split('\n')[0]}). Create the project manually and re-run.`, { cause: err });
    }
  }
}

// `<pm> install`, then add `dependencies` ({ name: version }). Throws on failure.
function installDependencies({ appDir, packageManager, dependencies }) {
  const addCommand = packageManager === 'bun' ? 'bun add' : packageManager === 'pnpm' ? 'pnpm add' : 'npm install';
  const installCommand = packageManager === 'bun' ? 'bun install' : packageManager === 'pnpm' ? 'pnpm install' : 'npm install';
  const dependencyList = Object.entries(dependencies).map(([name, version]) => `${name}@${version}`).join(' ');
  execSync(installCommand, { cwd: appDir, stdio: 'inherit' });
  if (dependencyList) {
    execSync(`${addCommand} ${dependencyList}`, { cwd: appDir, stdio: 'inherit' });
  }
}

module.exports = { getPackageManager, runScaffold, installDependencies };
