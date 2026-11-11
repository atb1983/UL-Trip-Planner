'use strict';

// Regression: "Cannot GET /landing.html" (user report).
//
// `/` rendered the marketing page for unauthenticated visitors, but every link
// to it points at /landing.html — the page's canonical tag, the auth pages'
// sponsor pills, and any shared link. The route table had no entry, so those
// answered 404. These assertions keep the route registered and pinned to the
// built page (or the template in dev), and keep it public in both auth states.

import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { registerStaticRoutes } from './static.mjs';
import csvDownloadPath from '../csv-download-path.cjs';

function register() {
  const routes = [];
  const app = { get(path, ...handlers) { routes.push({ path: String(path), handler: handlers[handlers.length - 1] }); } };
  registerStaticRoutes(app, {
    ensureAuthenticated: (_req, _res, next) => next(),
    runtimeConfig: {},
    renderTemplate: () => '<!doctype html><html><body>Landing</body></html>',
    bootLog: () => {},
  });
  return routes;
}

function fileRes() {
  const served = [];
  const res = {
    headersSent: false,
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    set() { return this; },
    end() { return this; },
    send() { return this; },
    sendFile(filePath, cb) {
      served.push(filePath);
      if (typeof cb === 'function') cb(null);
      return this;
    },
  };
  return { res, served };
}

// The route the report is about.
const routes = register();
const landing = routes.find((route) => route.path === '/landing.html');
assert.ok(landing, 'registerStaticRoutes registers GET /landing.html');
assert.equal(typeof landing.handler, 'function', '/landing.html has a handler');

// Built app (no Vite dev server): serve public/landing.html — the same file the
// build pipeline produces from src/views/Landing.html.
const previousVite = global.__viteDevServer;
delete global.__viteDevServer;
{
  const { res, served } = fileRes();
  await landing.handler({ originalUrl: '/landing.html', isAuthenticated: () => false }, res);
  assert.equal(served.length, 1, 'serves exactly one file');
  assert.match(served[0], /public[/\\]landing\.html$/, 'serves the BUILT landing page');

  // Public in both auth states: a signed-in user following the link must not be
  // bounced to another page.
  const signedIn = fileRes();
  await landing.handler({ originalUrl: '/landing.html', isAuthenticated: () => true }, signedIn.res);
  assert.equal(signedIn.served.length, 1, 'the page is public for signed-in visitors too');
}

// Dev server: render the Landing template through Vite exactly like `/` does,
// so the two URLs cannot diverge while developing.
global.__viteDevServer = { transformIndexHtml: async (_url, html) => html + '<!--vite-->' };
try {
  const body = { html: '' };
  const res = {
    status() { return this; },
    set() { return this; },
    end(html) { body.html = html; return this; },
  };
  await landing.handler({ originalUrl: '/landing.html' }, res);
  assert.match(body.html, /Landing/, 'dev path renders the Landing template');
  assert.match(body.html, /<!--vite-->/, 'dev path goes through Vite like / does');
} finally {
  if (previousVite === undefined) delete global.__viteDevServer;
  else global.__viteDevServer = previousVite;
}

// The `.csv` download route reads its path from the URL. `%2F..%2F` must not
// escape the project root: an authenticated arbitrary-file read is the bug this
// containment check exists for.
{
  const csv = routes.find((route) => /csv/.test(route.path));
  assert.ok(csv, 'the .csv download route is registered');

  const traversal = fileRes();
  await csv.handler({ path: '/..%2F..%2F..%2Fetc%2Fpasswd.csv' }, traversal.res);
  assert.equal(traversal.served.length, 0, 'traversal never reaches sendFile');
  assert.equal(traversal.res.statusCode, 404, 'traversal answers 404');

  const malformed = fileRes();
  await csv.handler({ path: '/%E0%A4%A.csv' }, malformed.res);
  assert.equal(malformed.res.statusCode, 400, 'malformed percent-encoding answers 400');
}

// The shared resolver is what both this route and the live route in server.js
// use; traversal must be rejected before any file is touched.
{
  const { resolveCsvDownloadPath } = csvDownloadPath;
  const tmpRoot = await mkdtemp(join(tmpdir(), 'td-csv-'));
  await writeFile(join(tmpRoot, 'ok.csv'), 'a,b\n1,2\n');
  try {
    const ok = resolveCsvDownloadPath(tmpRoot, '/ok.csv');
    assert.equal(ok.ok, true, 'a CSV inside the root resolves');
    assert.equal(ok.filePath, join(tmpRoot, 'ok.csv'), '…to the file itself');
    assert.equal(resolveCsvDownloadPath(tmpRoot, '/..%2F..%2Fetc%2Fpasswd.csv').ok, false, 'encoded traversal is rejected');
    assert.equal(resolveCsvDownloadPath(tmpRoot, '/../../etc/passwd.csv').ok, false, 'plain traversal is rejected');
    assert.equal(resolveCsvDownloadPath(tmpRoot, '/%E0%A4%A.csv').status, 400, 'malformed encoding is a 400');
    assert.equal(resolveCsvDownloadPath(tmpRoot, '/missing.csv').status, 404, 'a missing file is a 404');
  } finally {
    await rm(tmpRoot, { recursive: true, force: true });
  }
}

// The auth pages must still be registered alongside it — this file owns those
// routes, and a refactor that drops one is the same class of defect.
for (const path of ['/login.html', '/forgot-password.html', '/reset-password.html', '/terms.html']) {
  assert.ok(routes.some((route) => route.path === path), `${path} is still registered`);
}

console.log('✓ server/routes/static.tests.mjs — landing route serves the built page');
