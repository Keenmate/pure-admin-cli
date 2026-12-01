// Test support: run the real binary in a throw-away HOME + working dir, and a
// stub pureadmin.io server it can talk to. Async on purpose — the stub server
// lives in the test process, so the CLI must not be run with spawnSync.
'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const CLI = path.join(__dirname, '..', '..', 'bin', 'pureadmin.js');

function createSandbox(files = {}) {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'pureadmin-cli-'));
  // The sandbox IS the HOME, with the working dir inside it: the project
  // search stops at HOME, so it never reaches the developer's real
  // ~/.pureadmin.json. 'home/<file>' keys land in the sandbox root.
  const home = sandbox;
  const workDir = path.join(sandbox, 'work');
  fs.mkdirSync(workDir);
  for (const [relativePath, content] of Object.entries(files)) {
    const filePath = path.join(sandbox, relativePath.replace(/^home\//, ''));
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, typeof content === 'string' || Buffer.isBuffer(content) ? content : JSON.stringify(content, null, 2));
  }
  return { sandbox, home, workDir, remove: () => fs.rmSync(sandbox, { recursive: true, force: true }) };
}

// Runs `node bin/pureadmin.js ...args` with HOME pointed into the sandbox.
// `server` defaults to an unreachable address so nothing ever hits pureadmin.io.
function runCli(args, { files = {}, server = 'http://127.0.0.1:1', env = {}, cwd, timeout = 15000 } = {}) {
  const box = createSandbox(files);
  return new Promise((resolve) => {
    const child = spawn('node', [CLI, ...args], {
      cwd: cwd ? path.join(box.sandbox, cwd) : box.workDir,
      env: { ...process.env, HOME: box.home, USERPROFILE: box.home, PUREADMIN_URL: server, PUREADMIN_API_KEY: '', ...env },
    });
    let stdout = '', stderr = '', timedOut = false;
    child.stdout.on('data', d => { stdout += d; });
    child.stderr.on('data', d => { stderr += d; });
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, timeout);
    child.on('close', (status) => {
      clearTimeout(timer);
      resolve({ status, stdout, stderr, timedOut, ...box });
    });
  });
}

// A stub server. `routes` maps "METHOD /path" (or "/path" for GET) to a
// response { status = 200, headers = {}, body } or to a handler (req, res).
// A route whose value is 'hang' accepts the request and never answers.
// Unknown paths get 404. Every request is recorded in `requests`.
async function startStubServer(routes = {}, { headers: commonHeaders = {} } = {}) {
  const requests = [];
  const hanging = [];
  const server = http.createServer((req, res) => {
    const pathOnly = req.url.split('?')[0];
    let body = '';
    req.on('data', d => { body += d; });
    req.on('end', () => {
      requests.push({ method: req.method, url: req.url, path: pathOnly, headers: req.headers, body });
      const route = routes[`${req.method} ${pathOnly}`] ?? (req.method === 'GET' ? routes[pathOnly] : undefined);
      if (route === 'hang') { hanging.push(res); return; }
      if (typeof route === 'function') return route(req, res);
      if (!route) { res.writeHead(404, commonHeaders); return res.end('not found'); }
      const payload = Buffer.isBuffer(route.body) || typeof route.body === 'string' ? route.body : JSON.stringify(route.body ?? {});
      res.writeHead(route.status ?? 200, { ...commonHeaders, ...route.headers });
      res.end(payload);
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  const close = () => new Promise(resolve => {
    for (const res of hanging) res.destroy();
    server.closeAllConnections?.();
    server.close(resolve);
  });
  return { url, requests, close };
}

module.exports = { CLI, createSandbox, runCli, startStubServer };
