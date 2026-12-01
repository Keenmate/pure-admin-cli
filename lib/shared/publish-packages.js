// ---------------------------------------------------------------------------
// Upload packed ZIPs and report each result — the upload half of
// `themes publish` and `templates publish`. Prints progress (I/O layer);
// throws when any upload failed so the command exits non-zero.
// ---------------------------------------------------------------------------
const fs = require('fs');
const { bold, dim, green, yellow, red } = require('./helpers/formatting-helpers');
const { uploadFile } = require('./providers/uploads-provider');

// packages: [{ id, version, zipPath }] as returned by pack.
async function publishPackages(packages, { uploadUrl, fieldName, apiKey, isVerbose }) {
  console.log(bold(`  === Uploading ===\n`));

  let updatedCount = 0, unchangedCount = 0, failedCount = 0;

  for (const { id, version, zipPath } of packages) {
    if (!fs.existsSync(zipPath)) {
      console.log(`  ${id}: ${red(`ZIP not found: ${zipPath}`)}`);
      failedCount++;
      continue;
    }

    process.stdout.write(`  ${id} v${version}: uploading... `);
    try {
      const { status, body } = uploadFile({ url: uploadUrl, apiKey, fieldName, filePath: zipPath });
      if (status === 200) {
        let response = null;
        try { response = JSON.parse(body); } catch { /* checked below */ }
        if (!response) {
          // A 200 we can't read is not proof the upload landed.
          console.log(red('failed (unreadable response)'));
          if (isVerbose && body) console.error(`    ${dim(body.slice(0, 300))}`);
          failedCount++;
        } else if (response.status === 'unchanged') {
          console.log(yellow('unchanged'));
          unchangedCount++;
        } else {
          console.log(green('updated'));
          updatedCount++;
        }
      } else if (status === 426) {
        // Server says this CLI is too old for write ops. Surface the message
        // it sent — that's the whole point of the 426 contract.
        console.log(red('upgrade required'));
        let upgradeInfo = {};
        try { upgradeInfo = JSON.parse(body); } catch { /* no details */ }
        if (upgradeInfo.message) console.log(`    ${upgradeInfo.message}`);
        if (upgradeInfo.upgrade) console.log(`    ${dim('Run:')} ${upgradeInfo.upgrade}`);
        failedCount++;
      } else {
        console.log(red(`failed (HTTP ${status})`));
        if (isVerbose && body) console.error(`    ${dim(body.slice(0, 300))}`);
        failedCount++;
      }
    } catch (err) {
      // serverTooOld bubbles up to main(); other errors are this upload's failure.
      if (err.serverTooOld) throw err;
      console.log(red('failed'));
      console.error(`    ${err.message}`);
      failedCount++;
    }
  }

  const failedLabel = `${failedCount} failed`;
  console.log(`\n  ${bold('Summary:')} ${green(`${updatedCount} updated`)}, ${yellow(`${unchangedCount} unchanged`)}, ${failedCount > 0 ? red(failedLabel) : dim(failedLabel)}\n`);
  if (failedCount > 0) throw new Error(`${failedCount} upload(s) failed`);
}

module.exports = { publishPackages };
