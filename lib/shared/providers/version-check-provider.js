// ---------------------------------------------------------------------------
// Bidirectional CLI ↔ server version checking.
//
// The server advertises 4 headers on every API response:
//   X-Pureadmin-Server-Version  — server's own version
//   X-Pureadmin-Cli-Latest      — newest CLI on npm
//   X-Pureadmin-Cli-Min-Write   — floor for write ops (server enforces via 426)
//   X-Pureadmin-Cli-Max-Compat  — newest CLI version this server understands
//
// recordResponse() captures those, and HARD-FAILS (throws) if THIS CLI is
// newer than the server's max-compat — meaning the server is too old to talk
// to. The thrown error includes a friendly downgrade hint.
//
// getNewerCliVersion() runs once at end of command: if THIS CLI is older than
// the advertised latest, it returns that version — throttled to once per 24h
// via a state file in ~/.pureadmin/ (recordNudgeShown). cli.js prints the nudge.
// ---------------------------------------------------------------------------
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { TOOL_VERSION } = require('./config-provider');
const { compareVersions } = require('../helpers/version-helpers');

const STATE_DIR = path.join(os.homedir(), '.pureadmin');
const STATE_FILE = path.join(STATE_DIR, '.last-update-check');
const THROTTLE_HOURS = 24;

// Last-seen advertise headers. Updated by recordResponse() on every API call.
// `null` until the first response arrives — getNewerCliVersion() then returns null.
let lastAdvertise = null;

function lowercaseHeaders(headers) {
  // Node's http.IncomingMessage.headers is already lowercased, but be defensive
  // so this also works with curl-parsed header dumps that may not be.
  const out = {};
  for (const [k, v] of Object.entries(headers || {})) {
    out[k.toLowerCase()] = Array.isArray(v) ? v[0] : v;
  }
  return out;
}

function parseAdvertisedVersions(headers) {
  const lowercasedHeaders = lowercaseHeaders(headers);
  const advertisedVersions = {
    serverVersion: lowercasedHeaders['x-pureadmin-server-version'],
    cliLatest: lowercasedHeaders['x-pureadmin-cli-latest'],
    cliMinWrite: lowercasedHeaders['x-pureadmin-cli-min-write'],
    cliMaxCompat: lowercasedHeaders['x-pureadmin-cli-max-compat'],
  };
  // If none of the four are present, the response wasn't from a version-aware
  // server (or a CDN stripped them) — return null so the caller skips updating.
  return Object.values(advertisedVersions).some(Boolean) ? advertisedVersions : null;
}

function formatServerTooOld(advertisedVersions) {
  const sv = advertisedVersions.serverVersion || 'unknown';
  return [
    `Server reports pureadmin.io v${sv}, but this CLI (${TOOL_VERSION}) is newer than the highest CLI it understands (${advertisedVersions.cliMaxCompat}).`,
    `Either:`,
    `  - Update the pureadmin.io server, or`,
    `  - Install a CLI compatible with this server: npm i -g @keenmate/pureadmin@${advertisedVersions.cliMaxCompat}`,
  ].join('\n  ');
}

// Response-headers handler for the http and uploads providers (cli.js wires
// it up). Updates module state; throws if the server is too old for this CLI
// (the only hard fail this module emits — the soft nudge is deferred to
// getNewerCliVersion).
function recordResponse(headers) {
  const advertisedVersions = parseAdvertisedVersions(headers);
  if (!advertisedVersions) return;
  lastAdvertise = advertisedVersions;

  if (advertisedVersions.cliMaxCompat && compareVersions(TOOL_VERSION, advertisedVersions.cliMaxCompat) > 0) {
    const err = new Error(formatServerTooOld(advertisedVersions));
    err.serverTooOld = true;
    throw err;
  }
}

function checkNudgeDue() {
  try {
    if (!fs.existsSync(STATE_FILE)) return true;
    const data = JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8'));
    const lastShown = data.lastShown || 0;
    return Date.now() - lastShown > THROTTLE_HOURS * 3600 * 1000;
  } catch {
    return true;
  }
}

function recordNudgeShown() {
  try {
    fs.mkdirSync(STATE_DIR, { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify({ lastShown: Date.now() }) + '\n');
  } catch { /* best-effort — never block the user on a state-file failure */ }
}

// The advertised latest CLI version when THIS CLI is older and the nudge
// wasn't shown in the last 24h; otherwise null. Call recordNudgeShown() after
// showing it.
function getNewerCliVersion() {
  if (!lastAdvertise || !lastAdvertise.cliLatest) return null;
  if (compareVersions(TOOL_VERSION, lastAdvertise.cliLatest) >= 0) return null;
  if (!checkNudgeDue()) return null;
  return lastAdvertise.cliLatest;
}

module.exports = {
  recordResponse,
  getNewerCliVersion,
  recordNudgeShown,
};
