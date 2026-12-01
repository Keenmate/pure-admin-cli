// ---------------------------------------------------------------------------
// Uploads provider — curl-based multipart upload, used by `themes publish`
// and `templates publish`. We shell out to curl (rather than use Node's https)
// so that multipart streaming, retries, and progress are handled by an
// existing well-tested binary instead of reinventing them.
//
//   1. Sends X-Pureadmin-Cli-Version on the request so the server can
//      gate writes on minimum-version compliance (and return 426).
//   2. Uses `-i` to include response headers in stdout, and drops `-f`
//      so the body comes back even on 4xx/5xx. This lets the caller
//      distinguish 200/unchanged/426/other and surface the server's
//      error message.
// ---------------------------------------------------------------------------
'use strict';

const { execSync } = require('child_process');
const { TOOL_VERSION } = require('./config-provider');

// Called with the response headers of every upload. cli.js points it at
// version-check, which may throw when the server is too old for this CLI.
const state = { onResponseHeaders: null };

function setResponseHeadersHandler(handler) {
  state.onResponseHeaders = handler;
}

// Parse `curl -i` output: HTTP status line, headers, blank line, body.
// Tolerates \r\n and bare \n line endings (Windows curl + Unix curl).
function parseCurlIncluded(raw) {
  // curl prints interim responses (`HTTP/1.1 100 Continue`, sent for larger
  // multipart bodies) as their own header block — skip to the final one.
  const interim = /^HTTP\/[\d.]+\s+1\d\d[^\r\n]*\r?\n(?:[^\r\n]+\r?\n)*\r?\n/;
  while (interim.test(raw)) raw = raw.replace(interim, '');

  // Split on the first blank line — that separates headers from body.
  const splitMatch = raw.match(/\r?\n\r?\n/);
  if (!splitMatch) {
    // No blank line — treat the whole thing as body, no headers/status.
    return { status: 0, headers: {}, body: raw };
  }
  const headerBlock = raw.slice(0, splitMatch.index);
  const body = raw.slice(splitMatch.index + splitMatch[0].length);

  const lines = headerBlock.split(/\r?\n/);
  const statusLine = lines.shift() || '';
  const statusMatch = statusLine.match(/^HTTP\/[\d.]+\s+(\d+)/);
  const status = statusMatch ? parseInt(statusMatch[1], 10) : 0;

  const headers = {};
  for (const line of lines) {
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
  }
  return { status, headers, body };
}

// Multipart POST of `filePath` as form field `fieldName`.
// Returns { status, headers, body }; never throws on an HTTP error status —
// the caller checks `status`. The response-headers handler may throw.
function uploadFile({ url, apiKey, fieldName, filePath }) {
  const cmd = [
    'curl', '-s', '-i', '-X', 'POST',
    `"${url}"`,
    '-H', `"Authorization: Bearer ${apiKey}"`,
    '-H', `"X-Pureadmin-Cli-Version: ${TOOL_VERSION}"`,
    '-F', `"${fieldName}=@${filePath}"`,
  ].join(' ');

  let raw;
  try {
    raw = execSync(cmd, { encoding: 'utf-8', stdio: ['pipe', 'pipe', 'pipe'] });
  } catch (err) {
    // execSync's message contains the full command line — including the API
    // key. Report curl's exit code and stderr only.
    const stderr = (err.stderr || '').toString().trim();
    throw new Error(`curl exited with code ${err.status ?? 'unknown'} uploading to ${url}${stderr ? `: ${stderr}` : ''}`);
  }
  const response = parseCurlIncluded(raw);
  if (state.onResponseHeaders) state.onResponseHeaders(response.headers);
  return response;
}

module.exports = { setResponseHeadersHandler, parseCurlIncluded, uploadFile };
