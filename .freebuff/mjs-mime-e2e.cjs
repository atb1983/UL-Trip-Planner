'use strict';
/**
 * tmp-mjs-mime-e2e.cjs — real-browser proof for the reported failure:
 *
 *   GET http://127.0.0.1:3000/src/utils/Config.mjs   NS_ERROR_CORRUPTED_CONTENT
 *
 * The built app shell loads `<script type="module" src="src/utils/Config.mjs">`
 * (relative), so the browser asks for `/src/utils/Config.mjs` and — because
 * Config.mjs imports `./Theme.mjs` — `/src/utils/Theme.mjs`. In development
 * server/bootstrap/vite.mjs serves both from live source; outside development
 * nothing did, so the request fell through to Express's HTML 404. Every response
 * carries `X-Content-Type-Options: nosniff`, and a module script served as
 * `text/html` is refused: Firefox reports NS_ERROR_CORRUPTED_CONTENT (Chrome
 * says "Expected a JavaScript module script"), taking window.MAP_CONFIG with it.
 *
 * This drives the REAL composition seam — `setupMiddleware` from
 * server/bootstrap/middleware.mjs, with its dependency-injection options — in
 * two modes, in REAL Firefox:
 *
 *   • NODE_ENV=test    → the built mirror is mounted → modules load, config lives
 *   • NODE_ENV=development → the Vite branch owns /src from source; since this
 *     harness has no Vite, that is exactly the state the bug was reported in:
 *     nothing answers, and the harness must SEE the failure (a probe that can
 *     only pass proves nothing).
 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const express = require('express');
const { firefox } = require('playwright');
const { setupMiddleware } = require('../server/bootstrap/middleware.mjs');
const { isViteDevMode, setupViteDevMiddleware } = require('../server/bootstrap/vite.mjs');

const ROOT = path.resolve(__dirname, '..');
const BUILT_SHELL = path.join(ROOT, 'public', 'index.html');

/** The app's OWN script tag, copied verbatim out of the built shell, so this
 *  harness cannot drift from what the browser is actually asked to load. */
const CONFIG_TAG = (fs.readFileSync(BUILT_SHELL, 'utf8').match(
  /<script type="module" src="src\/utils\/Config\.mjs"><\/script>/,
) || [])[0];
if (!CONFIG_TAG) throw new Error('the built shell no longer carries the Config.mjs module tag');

const PAGE = `<!doctype html><html><head><meta charset="utf-8"></head><body>
${CONFIG_TAG}
</body></html>`;

const nextingPassport = {
  initialize() { return function (_req, _res, next) { next(); }; },
  session() { return function (_req, _res, next) { next(); }; },
};

function compose(nodeEnv) {
  const app = express();
  setupMiddleware(
    app,
    { production: false, sessionSecret: 'mjs-mime-harness-secret', mongoDb: 'trip-planner-probe' },
    Promise.resolve({}),
    nextingPassport,
    {
      env: { NODE_ENV: nodeEnv },
      sessionFactory() { return function fakeSession(_req, _res, next) { next(); }; },
      mongoStoreFactory(options) { return { kind: 'fake-mongo-store', options }; },
    },
  );
  app.get('/', (req, res) => res.type('html').send(PAGE));
  return app;
}

const listen = (app) => new Promise((resolve) => {
  const server = app.listen(0, '127.0.0.1', () => resolve(server));
});

const results = [];
function check(ok, label, detail) {
  results.push({ ok: !!ok, label });
  console.log((ok ? '  ok   ' : '  FAIL ') + label + (ok || detail === undefined ? '' : '  → ' + detail));
}

/** Load the shell in real Firefox and report what the browser did with both
 *  module URLs: the network outcome, the console verdict, and whether the
 *  module's own globals exist afterwards. */
async function loadInFirefox(browser, port) {
  const page = await browser.newPage();
  const failures = [];
  const console_ = [];
  const responses = [];
  page.on('requestfailed', (r) => failures.push(r.url() + ' → ' + (r.failure() ? r.failure().errorText : '?')));
  page.on('console', (m) => console_.push(m.type() + ': ' + m.text()));
  page.on('pageerror', (e) => console_.push('pageerror: ' + String(e).split('\n')[0]));
  page.on('response', (r) => {
    const u = new URL(r.url()).pathname;
    if (u.endsWith('.mjs')) responses.push({ url: u, status: r.status(), type: r.headers()['content-type'] });
  });
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' });
  await page.waitForTimeout(700);
  const globals = await page.evaluate(() => ({
    mapConfig: typeof window.MAP_CONFIG,
    appConstants: typeof window.APP_CONSTANTS,
    activities: typeof window.UNIFIED_ACTIVITIES,
    theme: typeof window.THEME,
  }));
  await page.close();
  return { failures, console: console_, responses, globals };
}

(async () => {
  const browser = await firefox.launch({ headless: true });

  console.log('\n[A] Outside dev (NODE_ENV=test) — the shipped fix');
  check(isViteDevMode({ NODE_ENV: 'test' }) === false, 'the mode predicate says "not dev"');
  const prodServer = await listen(compose('test'));
  const prodPort = prodServer.address().port;
  let report = await loadInFirefox(browser, prodPort);
  console.log('    responses:', JSON.stringify(report.responses));
  report.console.forEach((l) => console.log('    ' + l));
  const configResp = report.responses.find((r) => r.url === '/src/utils/Config.mjs');
  const themeResp = report.responses.find((r) => r.url === '/src/utils/Theme.mjs');
  check(!!configResp && configResp.status === 200 && /^application\/javascript/.test(configResp.type),
    'the shell\'s module URL answers with JavaScript', JSON.stringify(configResp));
  check(!!themeResp && themeResp.status === 200 && /^application\/javascript/.test(themeResp.type),
    "...and Config.mjs's relative import resolves too", JSON.stringify(themeResp));
  check(report.failures.length === 0, 'no blocked request', JSON.stringify(report.failures));
  check(report.globals.mapConfig === 'object' && report.globals.appConstants === 'object'
    && report.globals.unifiedActivities !== 'undefined' || report.globals.activities !== 'undefined',
    'the module actually RAN (window.MAP_CONFIG / APP_CONSTANTS exist on the page)',
    JSON.stringify(report.globals));
  prodServer.close();
  if (prodServer.closeAllConnections) prodServer.closeAllConnections();

  console.log('\n[B] The reported state (no route for /src) — the probe must see it fail');
  // NODE_ENV=development selects the Vite-source branch; this harness has no Vite
  // middleware, so it reproduces exactly what the user hit: nothing answers.
  const brokenServer = await listen(compose('development'));
  const brokenPort = brokenServer.address().port;
  report = await loadInFirefox(browser, brokenPort);
  console.log('    responses:', JSON.stringify(report.responses));
  report.console.forEach((l) => console.log('    ' + l));
  const brokenResp = report.responses.find((r) => r.url === '/src/utils/Config.mjs');
  check(!!brokenResp && /^text\/html/.test(brokenResp.type),
    'the module URL is answered with HTML (the confusing part: it is not a "not found" to the user)',
    JSON.stringify(brokenResp));
  check(report.failures.some((f) => /NS_ERROR_CORRUPTED_CONTENT/.test(f)) ||
    report.console.some((l) => /disallowed MIME type|Expected a JavaScript module script|NS_ERROR_CORRUPTED_CONTENT/.test(l)),
    'Firefox refuses it exactly as reported',
    JSON.stringify({ failures: report.failures, console: report.console.slice(0, 3) }));
  check(report.globals.mapConfig === 'undefined',
    '...and the page loses window.MAP_CONFIG (the app-wide damage behind the one-line error)',
    JSON.stringify(report.globals));
  brokenServer.close();
  if (brokenServer.closeAllConnections) brokenServer.closeAllConnections();

  console.log('\n[C] Development still serves the SAME URL from live source');
  // The mirror mount is skipped in dev, so this proves the other half of the
  // contract: the Vite branch owns the URL, and the predicate normalisation in
  // `isViteDevMode` did not quietly disable it.
  process.env.NODE_ENV = 'development';
  const devApp = compose('development');
  // The real boot call: mounts Vite (middleware mode) + the three source routes.
  // It must be handed the EXPRESS app, before it starts listening.
  await setupViteDevMiddleware(devApp);
  const devServer = await listen(devApp);
  const devPort = devServer.address().port;
  const devReport = await loadInFirefox(browser, devPort);
  console.log('    responses:', JSON.stringify(devReport.responses));
  devReport.console.forEach((l) => console.log('    ' + l));
  const devResp = devReport.responses.find((r) => r.url === '/src/utils/Config.mjs');
  check(!!devResp && devResp.status === 200 && /^application\/javascript/.test(devResp.type),
    'in dev the URL is served from source by the Vite branch', JSON.stringify(devResp));
  check(devReport.globals.mapConfig === 'object', '...and the module runs there too', JSON.stringify(devReport.globals));
  devServer.close();
  if (devServer.closeAllConnections) devServer.closeAllConnections();

  await browser.close();

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  if (failed.length) {
    console.log('FAILURES:');
    failed.forEach((f) => console.log('  - ' + f.label));
  }
  // The dev section boots Vite, whose watcher/HMR socket keeps the event loop
  // alive; the verdict is already printed, so exit on it explicitly.
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
