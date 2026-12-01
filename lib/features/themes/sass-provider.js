// ---------------------------------------------------------------------------
// Sass provider — compile a theme's SCSS to CSS with the sass CLI (npx sass).
// ---------------------------------------------------------------------------
const { execSync } = require('child_process');

// Compile scssPath → cssPath (paths relative to cwd, or absolute).
// isOutputShown: stream sass output to the terminal (single-theme builds);
// otherwise it's captured and attached to the thrown error as err.stderr.
function compileScss({ scssPath, cssPath, cwd, loadPaths = [], isOutputShown = false }) {
  const loadPathArgs = loadPaths.map(loadPath => `--load-path="${loadPath}"`).join(' ');
  execSync(`npx sass "${scssPath}" "${cssPath}" --no-source-map --silence-deprecation=import ${loadPathArgs}`, {
    cwd,
    stdio: isOutputShown ? 'inherit' : 'pipe',
  });
}

module.exports = { compileScss };
