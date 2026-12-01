// ---------------------------------------------------------------------------
// HTTP helpers
//
// BASE_URL is set by cli.js after resolveTarget() runs — single source of
// truth for "which server are we talking to". Kept on an object property so
// mutations are visible to everyone who imported the module.
// ---------------------------------------------------------------------------
const fs = require('fs');
const { TOOL_VERSION } = require('./config-provider');

// Defaults used when neither the config nor a per-call override sets a value.
// fetchTimeout covers fetchJson/fetchText; downloadTimeout covers downloadFile
// (larger because theme zips can be several hundred KB over a slow link).
const state = { BASE_URL: null, fetchTimeout: 10000, downloadTimeout: 30000, onResponseHeaders: null };

// Called with the headers of every response. cli.js points it at
// version-check, which may throw when the server is too old for this CLI.
function setResponseHeadersHandler(handler) {
  state.onResponseHeaders = handler;
}

function requireBaseUrl() {
  if (!state.BASE_URL) {
    throw new Error('BASE_URL not set — setBaseUrl() must be called before any HTTP request (normally done by cli.js after resolveTarget).');
  }
  return state.BASE_URL;
}

function setTimeouts({ fetch, download } = {}) {
  if (Number.isFinite(fetch) && fetch > 0) state.fetchTimeout = fetch;
  if (Number.isFinite(download) && download > 0) state.downloadTimeout = download;
}

function getHttpModule() {
  return require(requireBaseUrl().startsWith('https') ? 'https' : 'http');
}

// Issue a GET and resolve with the response stream once the status check
// passes. Centralizes URL construction, timeout, status-code handling, and
// request-level error plumbing so each caller just consumes the body.
//
// Sends X-Pureadmin-Cli-Version on every request and passes the response
// headers to the response-headers handler. The handler may throw (server too
// old for this CLI) — that bubbles up as a hard fail.
//
// Returns `null` when the server replies 304 and `allow304` is set (used by
// fetchJson for ETag-style caching). Otherwise resolves with the IncomingMessage.
function fetchResponse(urlPath, { timeout, allow304 = false } = {}) {
  const t = Number.isFinite(timeout) ? timeout : state.fetchTimeout;
  return new Promise((resolve, reject) => {
    const url = `${requireBaseUrl()}${urlPath}`;
    const headers = { 'X-Pureadmin-Cli-Version': TOOL_VERSION };
    const req = getHttpModule().get(url, { timeout: t, headers }, (res) => {
      try { if (state.onResponseHeaders) state.onResponseHeaders(res.headers); }
      catch (err) { return reject(err); }
      if (allow304 && res.statusCode === 304) return resolve(null);
      if (res.statusCode !== 200) {
        res.resume(); // drain so the socket is released
        const err = new Error(`HTTP ${res.statusCode} from ${urlPath}`);
        err.status = res.statusCode;
        return reject(err);
      }
      resolve(res);
    }).on('error', reject);
    // `timeout` only emits an event — the request has to be aborted here, or a
    // stalled server hangs the CLI. ETIMEDOUT counts as unreachable.
    req.on('timeout', () => {
      const err = new Error(`Request to ${urlPath} timed out after ${t} ms`);
      err.code = 'ETIMEDOUT';
      req.destroy(err);
    });
  });
}

function readBody(res) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    res.on('data', c => chunks.push(c));
    res.on('end', () => resolve(Buffer.concat(chunks).toString()));
    res.on('error', reject);
  });
}

async function fetchJson(urlPath) {
  const res = await fetchResponse(urlPath, { allow304: true });
  if (res === null) return null;
  const body = await readBody(res);
  try {
    return JSON.parse(body);
  } catch {
    throw new Error(`Invalid JSON from ${urlPath}`);
  }
}

async function fetchText(urlPath) {
  const res = await fetchResponse(urlPath);
  return readBody(res);
}

async function downloadFile(urlPath, destPath) {
  const res = await fetchResponse(urlPath, { timeout: state.downloadTimeout });
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(destPath);
    res.pipe(file);
    file.on('finish', () => { file.close(); resolve(); });
    file.on('error', reject);
  });
}

// Network-level failures: the server can't be reached at all (offline, DNS,
// refused, reset, timed out).
const UNREACHABLE_CODES = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH']);

// True when a request failed because the resource isn't there (404) or the
// server can't be reached — the cases where falling back to a bundled or
// local copy is right. A 5xx, bad JSON, or a too-old server is a real error.
function isUnavailableError(err) {
  return err?.status === 404 || UNREACHABLE_CODES.has(err?.code);
}

function getBaseUrl() {
  return state.BASE_URL;
}

function setBaseUrl(url) {
  state.BASE_URL = url;
}

module.exports = { getHttpModule, fetchJson, fetchText, downloadFile, isUnavailableError, getBaseUrl, setBaseUrl, setTimeouts, setResponseHeadersHandler };
