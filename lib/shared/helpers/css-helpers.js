// ---------------------------------------------------------------------------
// CSS helpers — read custom-property values and split theme CSS into its
// mode / color-variant blocks. Pure functions over CSS text.
// ---------------------------------------------------------------------------

function extractCssVars(css, name) {
  const re = new RegExp(`${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:\\s*([^;]+);`, 'g');
  const matches = [];
  let m;
  while ((m = re.exec(css))) matches.push(m[1].trim());
  return matches;
}

function extractCssVarFromBlock(css, name) {
  const matches = extractCssVars(css, name);
  return matches.length > 0 ? matches[matches.length - 1] : null;
}

function splitCssModes(css) {
  const modes = [];
  const modeRegex = /(:root[^{]*|\.pc-mode-light|\.pc-mode-dark|\.pa-color-[a-z]+)\s*\{/g;
  const blocks = [];
  let m;
  while ((m = modeRegex.exec(css))) {
    blocks.push({ selector: m[1].trim(), start: m.index });
  }

  if (blocks.length === 0) return [{ name: 'default', css }];

  for (let i = 0; i < blocks.length; i++) {
    const start = blocks[i].start;
    const end = i + 1 < blocks.length ? blocks[i + 1].start : css.length;
    const blockCss = css.slice(start, end);
    let name;
    const sel = blocks[i].selector;
    if (sel.includes('.pc-mode-dark')) {
      name = 'dark';
    } else if (sel.includes(':root') || sel.includes('.pc-mode-light')) {
      // Themes emit light-mode values at `:root` (and `:root, .pc-mode-light`);
      // the dark block is the only `.pc-mode-dark` override set.
      name = 'light';
    } else {
      const variantMatch = sel.match(/\.pa-color-([a-z]+)/);
      name = variantMatch ? variantMatch[1] : sel;
    }
    const existing = modes.find(b => b.name === name);
    if (existing) {
      existing.css += '\n' + blockCss;
    } else {
      modes.push({ name, css: blockCss });
    }
  }

  return modes;
}

module.exports = { extractCssVars, extractCssVarFromBlock, splitCssModes };
