/**
 * OfflineMapAction.tests.js — shared offline-map action controller suite.
 * ======================================================================
 * SimpleTester pattern (mirrors src/components/TripMapPreviewCard.tests.js).
 * Loads src/components/OfflineMapAction.mjs via vm.runInContext with a minimal
 * control mock and a stub mapLeaflet seam, then exercises:
 *
 *   1. create(): a missing button yields a safe no-op controller
 *   2. refresh(): hidden without the cache seam / without a target
 *   3. missing → download → 💾 Cached → delete round trip + toasts
 *   4. the re-read throttle (same target re-reads once) + force
 *   5. a target that moved mid-scan never paints a stale state
 *   6. warm opts: active basemap + the shared zoom range; progress labels
 *   7. the failure matrix (timeout / unavailable / unverified / capped)
 *   8. delete goes through the shared confirmation dialog when present
 *
 * Run: `node src/components/OfflineMapAction.tests.js`
 */

function makeTester() {
  const groups = [];
  let current = null;
  let pass = 0;
  let fail = 0;
  function group(name, fn) {
    current = { name, assertions: [] };
    groups.push(current);
    fn(api);
  }
  async function groupAsync(name, fn) {
    current = { name, assertions: [] };
    groups.push(current);
    await fn(api);
  }
  function assert(cond, msg) {
    current.assertions.push({ ok: !!cond, msg });
    if (cond) pass++; else fail++;
  }
  function report() {
    console.log(`\nOfflineMapAction: ${pass} passed, ${fail} failed`);
    for (const g of groups) {
      const bad = g.assertions.filter((a) => !a.ok);
      if (bad.length) {
        console.log(`  ✗ ${g.name}`);
        for (const a of bad) console.log(`    - ${a.msg}`);
      }
    }
    process.exitCode = fail ? 1 : 0;
  }
  const api = { group, groupAsync, assert, report, counts: () => ({ pass, fail }) };
  return api;
}

const tester = makeTester();

const fs = require('fs');
const vm = require('vm');
const path = require('path');

const MODULE_SRC = fs.readFileSync(path.join(__dirname, 'OfflineMapAction.mjs'), 'utf8');

// ─── Minimal control mock ───────────────────────────────────────────────────

function makeControl() {
  const el = {
    hidden: false,
    disabled: false,
    textContent: '',
    _attrs: {},
    _clicks: [],
    _classes: {},
    classList: {
      add(...names) { names.forEach((n) => { el._classes[n] = true; }); },
      remove(...names) { names.forEach((n) => { delete el._classes[n]; }); },
      contains(n) { return !!el._classes[n]; },
    },
    // Selector targets (label/progress) are absent on the mock: the controller
    // must fall back to the control itself without throwing.
    querySelector() { return null; },
    setAttribute(n, v) { el._attrs[String(n).toLowerCase()] = String(v); },
    getAttribute(n) { return Object.prototype.hasOwnProperty.call(el._attrs, String(n).toLowerCase()) ? el._attrs[String(n).toLowerCase()] : null; },
    removeAttribute(n) { delete el._attrs[String(n).toLowerCase()]; },
    addEventListener(type, fn) { el._clicks.push({ type, fn }); },
  };
  return el;
}

const TARGET = {
  waypoints: [{ lat: 40.0, lon: -3.0 }, { lat: 41.0, lon: -4.0 }],
  routeFeature: null
};

// ─── Badge + root mocks (hydrateBadges) ─────────────────────────────────────

function makeBadge(id, attr) {
  return {
    hidden: true,
    textContent: '',
    className: 'badge',
    title: '',
    _id: id,
    _attr: attr || 'data-cache-route',
    getAttribute(name) { return name === this._attr ? this._id : null; },
  };
}

function makeRoot(badges, selector) {
  const sel = selector || '[data-cache-route]';
  return { querySelectorAll(s) { return s === sel ? badges : []; } };
}

// ─── Minimal document mock (the download card) ───────────────────────────────
//
// The progress card is the one part of this component that genuinely creates
// DOM, so the suite needs a real-ish node to write into. It records what the
// module did rather than rendering: `querySelector('.toast-msg')` hands back a
// stable child per class (created on demand), `classList` and `className` share
// one class set the way the browser links them, and `textContent` is a plain
// string. Nothing here simulates layout — the real-browser pass is
// .freebuff/offline-bg-download.cjs.
function makeEl(tag) {
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    id: '',
    children: [],
    onclick: null,
    offsetWidth: 0,
    _txt: '',
    _html: '',
    _attrs: {},
    _q: {},
    _classes: [],
    _set: new Set(),
    appendChild(child) { el.children.push(child); return child; },
    setAttribute(n, v) { el._attrs[String(n).toLowerCase()] = String(v); },
    getAttribute(n) {
      const k = String(n).toLowerCase();
      return Object.prototype.hasOwnProperty.call(el._attrs, k) ? el._attrs[k] : null;
    },
    querySelector(sel) {
      const cls = String(sel).replace(/^\\./, '');
      if (!el._q[cls]) el._q[cls] = makeEl('span');
      return el._q[cls];
    },
  };
  Object.defineProperty(el, 'className', {
    get() { return el._classes.join(' '); },
    set(v) {
      el._classes = String(v == null ? '' : v).split(/\s+/).filter(Boolean);
      el._set = new Set(el._classes);
    },
  });
  Object.defineProperty(el, 'classList', {
    get() {
      return {
        add(...n) { n.forEach((x) => el._set.add(x)); el._classes = [...el._set]; },
        remove(...n) { n.forEach((x) => el._set.delete(x)); el._classes = [...el._set]; },
        contains(n) { return el._set.has(n); },
      };
    },
  });
  Object.defineProperty(el, 'textContent', {
    get() { return el._txt; },
    set(v) { el._txt = String(v == null ? '' : v); },
  });
  Object.defineProperty(el, 'innerHTML', {
    get() { return el._html; },
    set(v) { el._html = String(v); },
  });
  return el;
}

function makeDoc() {
  const byId = {};
  const body = makeEl('body');
  body.appendChild = (child) => {
    body.children.push(child);
    if (child.id) byId[child.id] = child;
    return child;
  };
  return {
    body,
    byId,
    createElement: (tag) => makeEl(tag),
    getElementById: (id) => byId[id] || null,
  };
}

/** Load the module with a fake mapLeaflet seam. Returns the controller. */
function load(overrides) {
  const o = overrides || {};
  const button = o.button || makeControl();
  const label = o.label || makeControl();
  const toasts = [];
  const updates = [];
  const dismisses = [];
  const win = Object.assign({
    console: console,
    globalShowToast: (m, l, d) => toasts.push({ m, l, d: d !== undefined ? d : undefined }),
    globalUpdateToast: (m, l) => updates.push({ m, l }),
    globalDismissToast: () => dismisses.push(1),
  }, o.window || {});
  if (o.mapLeaflet !== null) {
    win.mapLeaflet = Object.assign({
      activeTileId: () => 'osm',
      isRouteCached: () => Promise.resolve('missing'),
      warmRouteTiles: () => Promise.resolve({}),
      clearRouteCache: () => Promise.resolve({ deleted: 0, total: 0 }),
    }, o.mapLeaflet || {});
  }
  // Diagnostics go to console.warn (see the module's diag()). The suite owns
  // the console: a group that asserts them passes its own capture, every other
  // group stays quiet so the summary stays readable.
  // A second HOST means a second controller, not a second copy of the module:
  // the in-flight-warm registry lives in the module's closure, so two hosts can
  // only share a warm when they share an instance. `sandbox` reuses one.
  let sandbox = o.sandbox || null;
  if (!sandbox) {
    sandbox = { window: win, console: o.console || SILENT_CONSOLE };
    // Only a group that exercises the download card supplies one; everywhere
    // else `document` is genuinely absent, which the module must tolerate (it
    // is include-loaded and may run before body exists).
    if (o.document) sandbox.document = o.document;
    vm.createContext(sandbox);
    vm.runInContext(MODULE_SRC, sandbox, { filename: 'OfflineMapAction.mjs' });
  }
  const controller = sandbox.window.OfflineMapAction.create(Object.assign({
    button: button,
    label: label,
    getTarget: () => TARGET,
  }, o.opts || {}));
  return { win: sandbox.window, sandbox, controller, button, label, toasts, updates, dismisses };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

/** Swallows the module's [offline-map] diagnostics (see load()). */
const SILENT_CONSOLE = { log() {}, error() {}, warn() {} };

// ─── Groups ─────────────────────────────────────────────────────────────────

tester.group('create() — a missing button yields a safe no-op controller', (t) => {
  const { win } = load();
  const c = win.OfflineMapAction.create({});
  t.assert(typeof c.refresh === 'function' && typeof c.toggle === 'function'
    && typeof c.download === 'function' && typeof c.deleteCached === 'function',
    'all controller methods exist without a button');
  t.assert(c.refresh() === false, 'refresh reports nothing to do');
  c.toggle(); c.download(); c.deleteCached();
  t.assert(c.state() === 'missing', 'state stays missing');
  t.assert(typeof win.OfflineMapAction.create === 'function', 'window.OfflineMapAction.create exposed');
});

(async function runAsyncGroups() {
  await tester.groupAsync('refresh() — hidden without the seam or without a target', async (t) => {
    const noSeam = load({ mapLeaflet: null });
    t.assert(noSeam.controller.refresh() === false, 'no cache seam → refresh false');
    t.assert(noSeam.button.hidden === true, 'no cache seam → control hidden (never dead)');

    const noTarget = load({ opts: { getTarget: () => null } });
    t.assert(noTarget.controller.refresh() === false, 'no target → refresh false');
    t.assert(noTarget.button.hidden === true, 'no target → control hidden');

    const short = load({ opts: { getTarget: () => ({ waypoints: [{ lat: 1, lon: 2 }] }) } });
    t.assert(short.controller.refresh() === true, 'a target object still refreshes');
    await tick();
    // A single-point target is the host's business; the controller only needs a
    // signature-safe target, so it must not throw while signing it.
    t.assert(short.label.textContent === '⬇️ Download map', 'single-point target paints the idle label');
  });

  await tester.groupAsync('download → 💾 Cached → delete round trip', async (t) => {
    const warmCalls = [];
    const clearCalls = [];
    const coverageCalls = [];
    let cacheState = 'missing';
    const { controller, button, label, toasts, updates, dismisses } = load({
      mapLeaflet: {
        activeTileId: () => 'cycle',
        isRouteCached: (route, opts) => { coverageCalls.push({ route, opts }); return Promise.resolve(cacheState); },
        warmRouteTiles: (route, opts) => {
          warmCalls.push({ route, opts });
          cacheState = 'cached';
          opts.onComplete(2, 0, { attempted: 2, cached: 2, total: 2, coverage: 100, verified: 2, verifiedAll: true });
          return Promise.resolve({ attempted: 2, cached: 2, total: 2 });
        },
        clearRouteCache: (route, opts) => {
          clearCalls.push({ route, opts });
          cacheState = 'missing';
          return Promise.resolve({ deleted: 2, total: 2 });
        },
      },
    });

    t.assert(controller.refresh() === true, 'refresh reads the real cache state');
    await tick();
    t.assert(button.hidden === false, 'control shown with the seam present');
    t.assert(label.textContent === '⬇️ Download map', 'missing coverage reads "Download map"');
    t.assert(button.getAttribute('data-cache-state') === null, 'no cached marker yet');
    t.assert(coverageCalls.length === 1 && coverageCalls[0].route === TARGET,
      'coverage is read for the host target');
    t.assert(coverageCalls[0].opts.tileId === 'cycle' && coverageCalls[0].opts.minZoom === 12
      && coverageCalls[0].opts.maxZoom === 16 && coverageCalls[0].opts.maxTiles === 2000,
      'reads use the active basemap + the shared 12–16 / 2000-tile range');
    t.assert(button.getAttribute('aria-label') === 'Download map', 'idle accessible name says download');

    controller.toggle();
    await tick();
    t.assert(warmCalls.length === 1, 'toggle warms the target');
    t.assert(warmCalls[0].opts.minZoom === 12 && warmCalls[0].opts.maxZoom === 16,
      'warm uses the same zoom range as the read');
    t.assert(label.textContent === '💾 Cached' && button.getAttribute('data-cache-state') === 'cached',
      'verified warm flips to the 💾 Cached indicator');
    t.assert(button.disabled === false && button.getAttribute('aria-busy') === null,
      'the control is re-enabled after the warm settles');
    t.assert(controller.state() === 'cached', 'controller state reflects the cache');
    t.assert(button.getAttribute('aria-label') === 'Delete cached map',
      'the cached indicator announces the delete action');
    // Progress does NOT go through the app toast: a warm outlives the surface
    // that started it, and the app toast is ONE element shared with every other
    // message (a check-in during a minutes-long warm silently replaced the
    // progress line). The job gets its own card (see the download-card group);
    // the app toast carries the OUTCOME only, and nothing clears it — the old
    // flow called globalDismissToast() from settle(), so "Map cached for
    // offline use" was shown and wiped in the same breath (user report).
    t.assert(!toasts.some((x) => x.d === 0),
      'no sticky app toast — progress lives on the job card, not the shared slot');
    t.assert(dismisses.length === 0,
      'settling never dismisses the app toast (the outcome must survive)');
    t.assert(toasts.some((x) => x.m === 'Map cached for offline use' && x.l === 'success'),
      'the outcome is announced exactly once, on the app toast');
    t.assert(updates.length === 0,
      'progress never goes through globalUpdateToast (the shared #app-toast)');

    controller.toggle();
    await tick();
    t.assert(clearCalls.length === 1 && clearCalls[0].route === TARGET, 'clicking Cached deletes the area');
    t.assert(label.textContent === '⬇️ Download map', 'delete flips back to Download map');
    t.assert(toasts.some((x) => x.m === 'Cached map deleted'), 'deletion is announced');
  });

  await tester.groupAsync('the download card — the job belongs to the page, not the control', async (t) => {
    const doc = makeDoc();
    const warmCalls = [];
    const seam = {
      isRouteCached: () => Promise.resolve('missing'),
      warmRouteTiles: (route, opts) => { warmCalls.push(opts); return Promise.resolve({}); },
    };
    const a = load({ document: doc, mapLeaflet: Object.assign({}, seam) });
    a.controller.refresh();
    await tick();
    t.assert(!doc.byId['offline-download-toast'], 'no card exists before a download starts');

    a.controller.download();
    const card = doc.byId['offline-download-toast'];
    t.assert(!!card, 'the card is created on first use');
    // It must NOT be the shared slot: #app-toast is one element that every
    // message in the app writes to, which is why a check-in during a long warm
    // used to overwrite the progress line and the next tick wrote a tile count
    // into the unrelated message.
    t.assert(card && card.id !== 'app-toast', 'the card is its own element, not #app-toast');
    t.assert(card && card.classList.contains('show'), 'the card is on screen while the warm runs');
    t.assert(card && card.querySelector('.toast-title').textContent === 'Downloading map',
      'the card title names the job');
    t.assert(card && card.getAttribute('role') === 'status'
      && card.getAttribute('aria-live') === 'polite',
      'the card is a polite live region (progress without stealing focus)');
    t.assert(a.toasts.length === 0 && a.updates.length === 0,
      'starting a download writes nothing to the app toast');
    const stored = doc.body.children.filter((n) => n.id === 'offline-download-toast');
    t.assert(stored.length === 1, 'exactly one card is ever appended to the document');

    const opts = warmCalls[0];
    opts.onProgress(5, 10, 'warming');
    t.assert(card.querySelector('.toast-msg').textContent === '50% · 5/10',
      'the card carries the one progress line');
    t.assert(a.label.textContent === '⏳ Caching… 50% · 5/10',
      'the control and the card state the same progress');

    // A second host (the panel reopened, a re-render that produced a fresh
    // control, a second surface showing the same route) JOINS the warm instead
    // of starting a duplicate copy of the same work. Same module instance, its
    // own control, its own toast channel.
    const bToasts = [];
    const b = load({
      sandbox: a.sandbox,
      opts: { toast: (m, l) => bToasts.push({ m, l }) },
    });
    b.controller.refresh();
    await tick();
    b.controller.download();
    t.assert(warmCalls.length === 1, 'a second host joins the warm in flight (one warm, one tile set)');
    t.assert(doc.byId['offline-download-toast'] === card, 'both hosts share the ONE card');

    // A surface that mounts MID-download must show the job, not a fresh
    // "⬇️ Download map" that reads as if nothing were happening — the download
    // is page-owned, so a control cannot know from its own state alone.
    const cToasts = [];
    const c = load({
      sandbox: a.sandbox,
      opts: { toast: (m, l) => cToasts.push({ m, l }) },
    });
    t.assert(c.controller.refresh() === true, 'refresh on a mid-download area reports the job');
    t.assert(c.label.textContent === '⏳ Caching… 50% · 5/10',
      'a newly mounted control adopts the RUNNING progress instead of offering a download');
    t.assert(c.button.disabled === true && c.button.getAttribute('aria-busy') === 'true',
      'the adopting control is busy');
    t.assert(warmCalls.length === 1, 'adopting starts no second warm');
    c.controller.refresh();
    t.assert(warmCalls.length === 1 && doc.body.children.filter(
      (n) => n.id === 'offline-download-toast').length === 1,
      'a repeated refresh neither starts a warm nor adds a card');

    // Settling an UNRELATED job must not take the running download's card down:
    // a delete of a different area runs through the same settle() path.
    const other = load({
      sandbox: a.sandbox,
      opts: { getTarget: () => ({ waypoints: [{ lat: 7, lon: 7 }, { lat: 8, lon: 8 }] }) },
    });
    t.assert(other.controller.state() === 'missing', 'the other host speaks for another area');
    other.controller.deleteCached();
    await tick();
    t.assert(card.classList.contains('show'),
      'an unrelated delete does not hide a running download\u2019s card');

    // Dismissing hides the card; it never cancels the job, and progress ticks
    // must not resurrect a card the user put away.
    card.querySelector('.toast-close').onclick();
    t.assert(!card.classList.contains('show'), 'the close control hides the card');
    const dismissedLine = card.querySelector('.toast-msg').textContent;
    opts.onProgress(7, 10, 'warming');
    t.assert(!card.classList.contains('show'), 'a progress tick does not bring a dismissed card back');
    t.assert(card.querySelector('.toast-msg').textContent === dismissedLine,
      'a hidden card is left alone (a tick never writes into a card the user put away)');
    t.assert(a.label.textContent === '⏳ Caching… 70% · 7/10',
      'the download keeps running after its card is dismissed');

    // Settling takes the card away and announces the outcome on the app toast —
    // which nothing then clears.
    opts.onComplete(10, 0,
      { attempted: 10, cached: 10, total: 10, coverage: 100, verified: 10, verifiedAll: true });
    await tick();
    t.assert(!card.classList.contains('show'), 'the card leaves the screen when the job settles');
    t.assert(card.getAttribute('data-state') === 'idle', 'the card reports itself idle');
    const done = a.toasts.filter((x) => x.m === 'Map cached for offline use');
    t.assert(done.length === 1, 'the initiating host announces the outcome exactly once');
    t.assert(bToasts.length === 0 && cToasts.length === 0,
      'only the initiating host speaks — the joiners did not do the work');
    t.assert(a.dismisses.length === 0 && b.dismisses.length === 0,
      'settling never clears the app toast the outcome was just written to');
  });

  await tester.groupAsync('refresh() — throttled per target, force re-reads', async (t) => {
    let calls = 0;
    const { controller } = load({
      mapLeaflet: { isRouteCached: () => { calls++; return Promise.resolve('missing'); } },
    });
    controller.refresh();
    await tick();
    t.assert(calls === 1, 'first refresh scans');
    controller.refresh();
    await tick();
    t.assert(calls === 1, 'a second refresh with the same target does not re-scan');
    controller.refresh(true);
    await tick();
    t.assert(calls === 2, 'force re-reads the cache');

    // A different target always re-scans.
    const moved = load({
      mapLeaflet: { isRouteCached: () => { calls++; return Promise.resolve('missing'); } },
      opts: { getTarget: () => ({ waypoints: [{ lat: 10, lon: 10 }, { lat: 11, lon: 11 }] }) },
    });
    moved.controller.refresh();
    await tick();
    t.assert(calls === 3, 'a moved target re-scans immediately');
  });

  await tester.groupAsync('refresh() — a target that moved mid-scan never paints stale state', async (t) => {
    let resolveFirst = null;
    let calls = 0;
    let current = TARGET;
    const { controller, label } = load({
      mapLeaflet: {
        isRouteCached: () => {
          calls++;
          if (calls === 1) return new Promise((res) => { resolveFirst = res; });
          return Promise.resolve('missing');
        },
      },
      opts: { getTarget: () => current },
    });
    controller.refresh();
    await tick();
    t.assert(calls === 1, 'the first scan runs');
    current = { waypoints: [{ lat: 5, lon: 5 }, { lat: 6, lon: 6 }] };
    controller.refresh();
    await tick();
    t.assert(calls === 1, 'a refresh while a scan is in flight is not duplicated');
    resolveFirst('cached');       // the stale answer for the OLD points
    await tick();
    t.assert(calls === 2, 'the moved target gets its own scan once the first settles');
    t.assert(controller.state() === 'missing',
      'the stale "cached" answer is discarded');
    t.assert(label.textContent === '⬇️ Download map', 'the label keeps the current target\'s state');
  });

  await tester.groupAsync('warm progress + failure matrix', async (t) => {
    let warmOpts = null;
    let warmed = false;
    const progress = makeControl();
    const { controller, button, label, toasts, updates } = load({
      mapLeaflet: {
        // The controller re-reads the REAL cache after a warm, so the stub has
        // to report the stored state once the download completed.
        isRouteCached: () => Promise.resolve(warmed ? 'cached' : 'missing'),
        warmRouteTiles: (route, opts) => { warmOpts = opts; return Promise.resolve({}); },
      },
      opts: { progress: progress },
    });
    controller.refresh();
    await tick();
    t.assert(progress.hidden === true, 'the warming spinner stays hidden at rest');
    controller.download();
    t.assert(button.disabled === true && button.getAttribute('aria-busy') === 'true',
      'the control is disabled + aria-busy while warming');
    t.assert(label.textContent === '⏳ Caching…', 'warming label');
    t.assert(progress.hidden === false, 'the warming spinner shows while tiles are fetched');
    warmOpts.onProgress(5, 10, 'warming');
    // ONE progress string ("{pct}% · {done}/{total}", see progressLine) rides
    // both the control and the job card, so the two cannot disagree.
    t.assert(label.textContent === '⏳ Caching… 50% · 5/10', 'per-tile progress rides the label');
    warmOpts.onProgress(2, 10, 'verifying');
    t.assert(label.textContent === '⏳ Caching… Verifying…', 'the verification pass has its own label');
    t.assert(updates.length === 0,
      'the verification label never travels through the shared #app-toast');
    warmed = true;
    warmOpts.onComplete(10, 0, { attempted: 10, cached: 10, total: 10, coverage: 100, verified: 10, verifiedAll: true });
    await tick();
    t.assert(label.textContent === '💾 Cached', 'a fully verified warm reports Cached');
    t.assert(progress.hidden === true, 'the warming spinner hides once the download settled');

    // Failure outcomes (one controller each, driven through onComplete).
    const run = async (result, loaded, failed) => {
      const hint = makeControl();
      const h = load({
        mapLeaflet: { warmRouteTiles: (r, opts) => { h.opts = opts; return Promise.resolve({}); } },
        opts: { hint: hint },
      });
      h.hint = hint;
      h.controller.refresh();
      await tick();
      h.controller.download();
      h.opts.onComplete(loaded, failed, result);
      await tick();
      return h;
    };
    const timedOut = await run({ attempted: 1, timedOut: true }, 0, 1);
    t.assert(timedOut.toasts.some((x) => x.m === 'Map download timed out — try again' && x.l === 'error'),
      'a deadline reports a timeout, not a silent freeze');
    t.assert(timedOut.hint.textContent === 'Map download timed out — try again'
      && timedOut.button.getAttribute('data-cache-reason') === 'Map download timed out — try again',
      'the ↻ Retry control says WHY it failed (hint line + data-cache-reason)');
    const unavailable = await run({ attempted: 0, cacheUnavailable: true }, 0, 0);
    t.assert(unavailable.toasts.some((x) => x.m === 'Offline maps are not available on this device'),
      'no usable service worker reports the offline-unavailable error');
    const allFailed = await run({ attempted: 3, cached: 0, total: 3, coverage: 0, verified: 0 }, 0, 3);
    t.assert(allFailed.toasts.some((x) => x.m === 'Could not cache the map — check your connection' && x.l === 'error'),
      'every tile failing reports the connection error');
    // An area the shared tile cache already held: nothing to fetch, everything
    // verified. This used to be reported as a FAILURE — so the control stayed on
    // "↻ Retry" and never recorded the marker that flips it to Cached, for a
    // route that was in fact fully available offline (user report).
    const alreadyStored = await run(
      { attempted: 0, skipped: 834, cached: 834, total: 834, coverage: 100, verified: 834, verifiedAll: true, capped: false },
      0, 0);
    t.assert(alreadyStored.toasts.some((x) => x.m === 'Map cached for offline use' && x.l === 'success'),
      'a warm with nothing to fetch but a fully verified cache reports success');
    t.assert(alreadyStored.button.getAttribute('data-cache-reason') === null,
      '...and leaves no failure reason on the control');
    // ...but a no-op warm with NOTHING stored is still the connection error: the
    // relaxation is about stored tiles, not about calling any empty run a win.
    const didNothing = await run(
      { attempted: 0, skipped: 0, cached: 0, total: 834, coverage: 0, verified: 0, verifiedAll: false }, 0, 0);
    t.assert(didNothing.toasts.some((x) => x.m === 'Could not cache the map — check your connection'),
      'a warm that fetched nothing AND stored nothing still reports the connection error');
    const stalled = await run({ attempted: 4, cached: 0, total: 4, coverage: 0, verified: 0, verifiedAll: false }, 4, 0);
    t.assert(stalled.toasts.some((x) => x.m === 'The map could not be stored for offline use — try again'),
      'a warm that stored nothing reports the store failure (never "Cached")');
    // A reasonless "↻ Retry" was the user report this pins: whatever failed
    // has to stay readable after the toast is gone.
    t.assert(stalled.hint.textContent === 'The map could not be stored for offline use — try again',
      'the retry hint line carries the reason, not the area cost');
    // The reason is cleared once an attempt genuinely stores the area — a stale
    // warning must not survive a working download.
    const recHint = makeControl();
    const rec = load({
      mapLeaflet: {
        isRouteCached: () => Promise.resolve('cached'),
        warmRouteTiles: (r, opts) => {
          opts.onComplete(2, 0, { attempted: 2, cached: 2, total: 2, coverage: 100, verified: 2, verifiedAll: true });
          return Promise.resolve({});
        },
      },
      opts: { hint: recHint },
    });
    rec.controller.refresh();
    await tick();
    rec.controller.download();
    await tick();
    t.assert(rec.controller.state() === 'cached', 'a successful retry reaches Cached');
    t.assert(rec.button.getAttribute('data-cache-reason') === null && recHint.textContent === '',
      'a stored area carries no failure reason');
    const capped = await run({ attempted: 2000, cached: 900, total: 2400, coverage: 38, verified: 900, verifiedAll: false, capped: true }, 2000, 0);
    t.assert(capped.toasts.some((x) => x.m === 'Partial offline coverage' && x.l === 'warn'),
      'a capped/partial download says so');
  });

  await tester.groupAsync('deleteCached() — confirmation dialog owns the destructive step', async (t) => {
    const clearCalls = [];
    let confirmed = null;
    let cancelled = null;
    const dialogs = [];
    const { win, controller } = load({
      window: {
        globalShowConfirmDialogV2: (o) => { dialogs.push(o); confirmed = o.onConfirm; cancelled = o.cancel; },
      },
      mapLeaflet: {
        isRouteCached: () => Promise.resolve('cached'),
        clearRouteCache: (route, opts) => { clearCalls.push({ route, opts }); return Promise.resolve({ deleted: 2, total: 2 }); },
      },
    });
    controller.refresh();
    await tick();
    t.assert(controller.state() === 'cached', 'cached state picked up');
    controller.deleteCached();
    t.assert(dialogs.length === 1 && dialogs[0].type === 'danger',
      'the destructive delete goes through the shared dialog');
    t.assert(typeof cancelled !== 'function', 'no side effect is wired to a cancel path');
    t.assert(dialogs[0].cancelLabel === 'Cancel' && dialogs[0].confirmLabel === 'Delete cache',
      'the dialog offers an explicit cancel + confirm');
    t.assert(clearCalls.length === 0, 'nothing is deleted before confirmation');
    confirmed();
    await tick();
    t.assert(clearCalls.length === 1 && clearCalls[0].route === TARGET,
      'confirming deletes exactly the host target');

    // No dialog available → delete proceeds directly (never a native confirm).
    const direct = load({
      mapLeaflet: {
        isRouteCached: () => Promise.resolve('cached'),
        clearRouteCache: () => Promise.resolve({ deleted: 1, total: 1 }),
      },
    });
    direct.controller.refresh();
    await tick();
    direct.controller.deleteCached();
    await tick();
    t.assert(direct.toasts.some((x) => x.m === 'Cached map deleted'),
      'without a dialog the delete still runs and reports');

    // No clearRouteCache on the seam → honest error, no crash.
    const noClear = load({ mapLeaflet: { clearRouteCache: null } });
    delete noClear.win.mapLeaflet.clearRouteCache;
    noClear.controller.refresh();
    await tick();
    noClear.controller.deleteCached();
    t.assert(noClear.toasts.some((x) => x.m === 'Offline maps are not available on this device'),
      'a seam without delete support reports it instead of throwing');
  });

  await tester.groupAsync('host hooks — optsFor, download-marker gate, settle/state callbacks', async (t) => {
    const settled = [];
    const states = [];
    const reads = [];
    const route = {
      id: 'r1', mapCachedAt: 1234, mapCacheTileId: 'cycle', mapCacheZoomMin: 10, mapCacheZoomMax: 14,
      waypoints: TARGET.waypoints.slice(),
    };
    const h = load({
      mapLeaflet: {
        isRouteCached: (r, opts) => { reads.push(opts); return Promise.resolve('cached'); },
        warmRouteTiles: (r, opts) => {
          reads.push(opts);
          opts.onComplete(2, 0, { attempted: 2, cached: 2, total: 2, coverage: 100, verified: 2, verifiedAll: true });
          return Promise.resolve({});
        },
      },
      opts: {
        getTarget: () => route,
        optsFor: (tg) => ({ tileId: tg.mapCacheTileId, minZoom: tg.mapCacheZoomMin, maxZoom: tg.mapCacheZoomMax }),
        hasDownloadMarker: (tg) => !!tg.mapCachedAt,
        onSettled: (tg, outcome) => settled.push({ id: tg && tg.id, outcome }),
        onStateChange: (tg, state) => states.push({ id: tg && tg.id, state }),
      },
    });
    h.controller.refresh();
    await tick();
    t.assert(reads.length === 1 && reads[0].tileId === 'cycle' && reads[0].minZoom === 10 && reads[0].maxZoom === 14
      && reads[0].maxTiles === 2000,
      "the host's own tile/zoom window drives the read (bounds still enforced)");
    t.assert(h.label.textContent === '💾 Cached' && h.controller.state() === 'cached',
      'a marked target reports its stored coverage');
    t.assert(states.length === 1 && states[0].state === 'cached' && states[0].id === 'r1',
      'onStateChange reports the fresh read to the host');

    h.controller.download();
    await tick();
    t.assert(settled.length === 1 && settled[0].id === 'r1'
      && settled[0].outcome.kind === 'download' && settled[0].outcome.ok === true,
      'a verified download settles ok:true so the host can persist its marker');
    t.assert(settled[0].outcome.opts && settled[0].outcome.opts.tileId === 'cycle'
      && settled[0].outcome.opts.minZoom === 10 && settled[0].outcome.opts.maxZoom === 14,
      'the settled outcome carries the tile window that was actually warmed');

    // Same coverage, no marker: the SW cache is shared with ordinary browsing,
    // so this target must NOT claim an offline copy.
    const unmarked = load({
      mapLeaflet: { isRouteCached: () => Promise.resolve('partial') },
      opts: {
        getTarget: () => ({ id: 'r2', waypoints: TARGET.waypoints.slice() }),
        hasDownloadMarker: () => false,
      },
    });
    unmarked.controller.refresh();
    await tick();
    t.assert(unmarked.label.textContent === '⬇️ Download map' && unmarked.controller.state() === 'missing',
      'coverage is never claimed for a target with no download marker');
  });

  await tester.groupAsync('a failed warm keeps offering ↻ Retry (never a silent reset)', async (t) => {
    let opts = null;
    const h = load({ mapLeaflet: { warmRouteTiles: (r, o) => { opts = o; return Promise.resolve({}); } } });
    h.controller.refresh();
    await tick();
    h.controller.download();
    opts.onComplete(0, 3, { attempted: 3, cached: 0, total: 3, coverage: 0, verified: 0 });
    await tick();
    t.assert(h.label.textContent === '↻ Retry', 'a failed warm paints Retry');
    t.assert(h.button.disabled === false, 'the Retry control stays clickable');
    t.assert(h.button.getAttribute('data-cache-state') === null,
      'a failed warm never marks the control as stored');
    t.assert(h.controller.state() === 'missing', 'state stays missing after a failure');
    h.controller.toggle();
    await tick();
    t.assert(h.label.textContent === '⏳ Caching…', 'Retry re-runs the download');
  });

  await tester.groupAsync('attach() — rebinds a re-rendered control, bind:false leaves activation to the host', async (t) => {
    const missing = [];
    let el = makeControl();
    const { win } = load({ opts: { getTarget: () => null } });
    const action = win.OfflineMapAction.attach({
      getButton: () => el,
      getTarget: () => TARGET,
      label: '[data-cache-label]',
      activeClass: 'is-cached',
      bind: false,
      onMissingTarget: () => missing.push(Date.now()),
    });
    t.assert(action.refresh(true) === true, 'attach() resolves the control through getButton');
    await tick();
    t.assert(el.textContent === '⬇️ Download map', 'a missing selector label falls back to the control itself');
    t.assert(el._clicks.length === 0, 'bind:false adds no listener (the host drives toggle)');

    // A re-render replaces the element: the same handle must bind the new one.
    const first = el;
    el = makeControl();
    action.refresh(true);
    await tick();
    t.assert(first.textContent === '⬇️ Download map' && el.textContent === '⬇️ Download map',
      'a new control element is picked up by the same action handle');
    t.assert(action.state() === 'missing', 'state is reported through the handle');

    // The stored state toggles the host class + the marker attribute.
    let stored = true;
    const cached = load({
      opts: { activeClass: 'is-cached', getTarget: () => TARGET },
      mapLeaflet: {
        isRouteCached: () => Promise.resolve(stored ? 'cached' : 'missing'),
        clearRouteCache: () => { stored = false; return Promise.resolve({ deleted: 3, total: 3 }); },
      },
    });
    cached.controller.refresh(true);
    await tick();
    t.assert(cached.button._classes['is-cached'] === true && cached.button.getAttribute('data-cache-state') === 'cached',
      'activeClass + data-cache-state mark the stored control');
    cached.controller.deleteCached();
    await tick();
    t.assert(!cached.button._classes['is-cached'], 'deleting the area drops the stored class');

    // Nothing to cache + a visible control → the host hook explains it.
    const noTarget = load({
      opts: { getTarget: () => null, hideWhenNoTarget: false, onMissingTarget: () => missing.push('x') },
    });
    noTarget.controller.refresh();
    t.assert(noTarget.button.hidden === false, 'hideWhenNoTarget:false keeps the control visible');
    noTarget.controller.toggle();
    t.assert(missing.length === 1 && missing[0] === 'x', 'activating it calls onMissingTarget');

    // No seam at all + hideWhenUnavailable:false → visible, honest error.
    const noSeam = load({ mapLeaflet: null, opts: { hideWhenUnavailable: false } });
    noSeam.controller.refresh();
    t.assert(noSeam.button.hidden === false, 'hideWhenUnavailable:false keeps the control visible');
    noSeam.controller.download();
    t.assert(noSeam.toasts.some((x) => x.m === 'Offline maps are not available on this device'),
      'a visible control without the seam reports the device limitation');
  });

  await tester.groupAsync('deleteCached() — the control reports progress while the area is cleared', async (t) => {
    let resolveClear = null;
    let stored = true;
    const { controller, label } = load({
      mapLeaflet: {
        isRouteCached: () => Promise.resolve(stored ? 'cached' : 'missing'),
        clearRouteCache: () => new Promise((res) => {
          resolveClear = () => { stored = false; res({ deleted: 3, total: 3 }); };
        }),
      },
    });
    controller.refresh();
    await tick();
    controller.deleteCached();
    await tick();
    t.assert(label.textContent === '⏳ Deleting…', 'the control says it is deleting');
    resolveClear();
    await tick();
    t.assert(label.textContent === '⬇️ Download map', 'the control returns to Download map after the delete');
  });

  await tester.groupAsync('cost estimate — the action prices the area before it starts', async (t) => {
    const hint = makeControl();
    const seam = {
      routeBbox: () => [40, -3, 40.1, -3.1],
      countTilesForBbox: () => 412,
    };
    const h = load({ opts: { hint: hint }, mapLeaflet: seam });
    h.controller.refresh();
    await tick();
    t.assert(hint.hidden === false && hint.textContent === '~7.2 MB',
      'the action shows the approximate size before anything is fetched');
    t.assert(h.button.getAttribute('data-cache-estimate') === '~7.2 MB',
      'the cost is readable off the control (hosts/tests), not just painted');
    t.assert(String(h.button.getAttribute('title')).indexOf('about 7.2 MB — 100% of it will be cached') !== -1,
      'the tooltip explains the area cost');
    t.assert(String(h.button.getAttribute('aria-label')).indexOf('Download map · ~7.2 MB') === 0,
      'the accessible name carries the cost with the action');
    // The full area needs no coverage figure — only the size.
    t.assert(hint.textContent.indexOf('tiles') === -1,
      'no tile count in the inline hint (user request: it ran the CTA too wide)');

    // A warm opens its card with the SAME number it advertised — the cost does
    // not vanish the moment the user commits to the download.
    const cardDoc = makeDoc();
    const c = load({ opts: { hint: makeControl() }, mapLeaflet: seam, document: cardDoc });
    c.controller.refresh();
    await tick();
    c.controller.download();
    const costCard = cardDoc.byId['offline-download-toast'];
    t.assert(costCard && costCard.querySelector('.toast-msg').textContent === '~7.2 MB',
      'the download card opens with the advertised cost');
    t.assert(c.toasts.length === 0,
      'the cost is stated on the card, not duplicated onto the app toast');

    // Once the area is stored the question changes (click deletes) — the cost
    // goes away with the download affordance.
    const stored = load({
      opts: { hint: makeControl() },
      mapLeaflet: Object.assign({ isRouteCached: () => Promise.resolve('cached') }, seam),
    });
    stored.controller.refresh();
    await tick();
    t.assert(stored.controller.state() === 'cached', 'the area reads as stored');
    t.assert(stored.button.getAttribute('data-cache-estimate') === null,
      'a stored area drops the download cost');

    // Over the cap: the estimate reports what will ACTUALLY be fetched.
    const capped = load({
      opts: { hint: makeControl() },
      mapLeaflet: { routeBbox: () => [40, -3, 41, -2], countTilesForBbox: () => 50000 },
    });
    capped.controller.refresh();
    await tick();
    // Coverage reads as a SHARE of the area (user request): the tile counts made
    // the button wide, and a percentage says the same thing in less space.
    t.assert(capped.button.getAttribute('data-cache-estimate') === '~4% · ~35 MB',
      'a bbox past maxTiles reports the covered share + the capped set size');
    t.assert(String(capped.button.getAttribute('title')).indexOf('~4%') !== -1
      || String(capped.button.getAttribute('title')).indexOf('4%') !== -1,
      'the tooltip states the covered share');
    t.assert(String(capped.button.getAttribute('title')).indexOf('tiles') === -1,
      'no tile counts anywhere in the painted copy');

    // Small areas read in KB rather than a misleading "0.5 MB".
    const small = load({
      opts: { hint: makeControl() },
      mapLeaflet: { routeBbox: () => [40, -3, 40.01, -3.01], countTilesForBbox: () => 30 },
    });
    small.controller.refresh();
    await tick();
    t.assert(small.button.getAttribute('data-cache-estimate') === '~540 KB',
      'a small area is priced in KB');

    // Hosts may tune the average tile size; the ~ prefix stays.
    const heavy = load({
      opts: { hint: makeControl(), avgTileBytes: 64 * 1024 },
      mapLeaflet: { routeBbox: () => [40, -3, 40.1, -3.1], countTilesForBbox: () => 412 },
    });
    heavy.controller.refresh();
    await tick();
    t.assert(heavy.button.getAttribute('data-cache-estimate') === '~26 MB',
      'avgTileBytes overrides the average tile size');

    // A seam without the tile math: no price, and the action still works.
    const noMath = load({ opts: { hint: makeControl() }, mapLeaflet: { routeBbox: null } });
    delete noMath.win.mapLeaflet.routeBbox;
    noMath.controller.refresh();
    await tick();
    t.assert(noMath.button.getAttribute('data-cache-estimate') === null,
      'no tile math → no invented cost');
    t.assert(noMath.label.textContent === '⬇️ Download map', 'the action itself still renders');
  });

  await tester.groupAsync('hydrateBadges() — the one route-coverage reader', async (t) => {
    // Two badges for the SAME route must share a single cache read.
    const reads = [];
    let state = 'cached';
    const h = load({
      mapLeaflet: {
        activeTileId: () => 'osm',
        isRouteCached: (route, opts) => { reads.push({ route, opts }); return Promise.resolve(state); },
      },
    });
    const route = { id: 'r1', name: 'Loop', mapCachedAt: 1, waypoints: TARGET.waypoints };
    const b1 = makeBadge('r1');
    const b2 = makeBadge('r1');
    const seenKeys = [];
    const painted = await h.win.OfflineMapAction.hydrateBadges({
      root: makeRoot([b1, b2]),
      resolveRoute: (id) => (id === 'r1' ? route : null),
      hasDownloadMarker: (r) => !!r.mapCachedAt,
      baseClass: 'x-badge',
      t: (k, fb) => { seenKeys.push(k); return fb; },
      keys: { available: 'k.avail', partial: 'k.partial' },
    });
    t.assert(reads.length === 1, 'two badges for one route → ONE cache read');
    t.assert(reads[0].route === route, 'the read uses the host-resolved route record');
    t.assert(painted === 2, 'both badges report as painted');
    t.assert(b1.hidden === false && b1.textContent === '\uD83D\uDCBE'
      && b1.className === 'x-badge cached', 'cached paints the 💾 marker + modifier class');
    t.assert(b2.className === 'x-badge cached' && b2.title === 'Available offline',
      'every badge of that route gets the same paint + host title');
    t.assert(seenKeys.length === 2 && seenKeys[0] === 'k.avail' && seenKeys[1] === 'k.avail',
      'the host dictionary supplies the badge copy (its own key namespace)');

    // Partial coverage is its own state, not a synonym for cached.
    state = 'partial';
    const pb = makeBadge('r1');
    await h.win.OfflineMapAction.hydrateBadges({
      root: makeRoot([pb]), resolveRoute: () => route, baseClass: 'x-badge',
      t: (k, fb) => k + '|' + fb, keys: { available: 'k.avail', partial: 'k.partial' },
    });
    t.assert(pb.hidden === false && pb.textContent === '\u26A0\uFE0F'
      && pb.className === 'x-badge partial' && pb.title === 'k.partial|Partial offline coverage',
      'partial paints ⚠️ + the partial key');

    // Missing coverage (and an unknown route) resets the badge to its empty state.
    state = 'missing';
    const mb = makeBadge('r1');
    mb.hidden = false; mb.textContent = '💾'; mb.className = 'x-badge cached';
    await h.win.OfflineMapAction.hydrateBadges({
      root: makeRoot([mb]), resolveRoute: () => route, baseClass: 'x-badge',
    });
    t.assert(mb.hidden === true && mb.textContent === '' && mb.className === 'x-badge',
      'missing coverage hides + clears the badge');
    const unknown = makeBadge('gone');
    const readsBefore = reads.length;
    const nobody = await h.win.OfflineMapAction.hydrateBadges({
      root: makeRoot([unknown]), resolveRoute: () => null, baseClass: 'x-badge',
    });
    t.assert(nobody === 0 && unknown.hidden === true, 'an unknown route id paints nothing');
    t.assert(reads.length === readsBefore, 'an unknown route is never read');

    // The marker gate: the SW tile cache is shared with ordinary browsing, so a
    // route the user never downloaded is hidden WITHOUT a read.
    const untrusted = makeBadge('r2');
    const before = reads.length;
    const skipped = await h.win.OfflineMapAction.hydrateBadges({
      root: makeRoot([untrusted]),
      resolveRoute: () => ({ id: 'r2', waypoints: TARGET.waypoints }),
      hasDownloadMarker: (r) => !!r.mapCachedAt,
      baseClass: 'x-badge',
    });
    t.assert(untrusted.hidden === true, 'a route with no download marker stays hidden');
    t.assert(reads.length === before && skipped === 0,
      'an untrusted route is not read at all (the answer could never be shown)');

    // The host's persisted tile window reaches the read (a non-OSM basemap or
    // custom zoom range would otherwise always report missing).
    const windowed = [];
    const h2 = load({
      mapLeaflet: {
        activeTileId: () => 'osm',
        isRouteCached: (r, opts) => { windowed.push(opts); return Promise.resolve('cached'); },
      },
    });
    await h2.win.OfflineMapAction.hydrateBadges({
      root: makeRoot([makeBadge('r3')]),
      resolveRoute: () => ({ id: 'r3', mapCachedAt: 1, mapCacheTileId: 'cycle',
        mapCacheZoomMin: 14, mapCacheZoomMax: 15, waypoints: TARGET.waypoints }),
      optsFor: (r) => ({ tileId: r.mapCacheTileId, minZoom: r.mapCacheZoomMin, maxZoom: r.mapCacheZoomMax }),
      hasDownloadMarker: (r) => !!r.mapCachedAt,
      baseClass: 'x-badge',
    });
    t.assert(windowed.length === 1 && windowed[0].tileId === 'cycle'
      && windowed[0].minZoom === 14 && windowed[0].maxZoom === 15,
      'the badge reads the window the route was actually warmed with');

    // Defaults when the host declares nothing: the active basemap + 12–16.
    const dflt = load({
      mapLeaflet: {
        activeTileId: () => 'topo',
        isRouteCached: (r, opts) => { windowed.push(opts); return Promise.resolve('cached'); },
      },
    });
    await dflt.win.OfflineMapAction.hydrateBadges({
      root: makeRoot([makeBadge('r4')]), resolveRoute: () => ({ id: 'r4' }), baseClass: 'x-badge',
    });
    const last = windowed[windowed.length - 1];
    t.assert(last.tileId === 'topo' && last.minZoom === 12 && last.maxZoom === 16,
      'no host window → the active basemap over the shared 12–16 range');

    // A READ-ONLY seam is enough for a badge (no warm/clear needed)…
    const readOnly = load({ mapLeaflet: { isRouteCached: () => Promise.resolve('cached') } });
    delete readOnly.win.mapLeaflet.warmRouteTiles;
    await readOnly.win.OfflineMapAction.hydrateBadges({
      root: makeRoot([makeBadge('r5')]), resolveRoute: () => ({ id: 'r5' }), baseClass: 'x-badge',
    });
    t.assert(readOnly.controller.refresh() === false, 'a read-only seam hides the control (no warm)');

    // …while no seam at all leaves every badge untouched (never a broken paint).
    const noSeam = load({ mapLeaflet: null });
    const orphan = makeBadge('r6');
    orphan.hidden = false; orphan.className = 'x-badge cached';
    const nada = await noSeam.win.OfflineMapAction.hydrateBadges({
      root: makeRoot([orphan]), resolveRoute: () => ({ id: 'r6' }), baseClass: 'x-badge',
    });
    t.assert(nada === 0 && orphan.hidden === false,
      'no cache seam → nothing painted, no throw');

    // A failed read is not evidence of an offline copy.
    const failing = load({ mapLeaflet: { isRouteCached: () => Promise.reject(new Error('boom')) } });
    const fb = makeBadge('r7');
    fb.hidden = false; fb.className = 'x-badge cached';
    const failed = await failing.win.OfflineMapAction.hydrateBadges({
      root: makeRoot([fb]), resolveRoute: () => ({ id: 'r7' }), baseClass: 'x-badge',
    });
    t.assert(failed === 0 && fb.hidden === true && fb.className === 'x-badge',
      'a rejected read hides the badge instead of claiming coverage');

    // No badges / no root → a resolved 0, never a rejection.
    t.assert(await h.win.OfflineMapAction.hydrateBadges({ root: makeRoot([]) }) === 0,
      'no badges → 0');
    t.assert(await h.win.OfflineMapAction.hydrateBadges({}) === 0, 'no root → 0');
  });

  await tester.groupAsync('diagnostics — the flow says what it did (console.warn only)', async (t) => {
    // Logger's info/debug levels are SUPPRESSED once window.__APP_MODE is
    // 'production' (the build stamps it), and bare console.log/debug are banned
    // by audit:console — so console.warn is the ONE channel these lines can use
    // to reach the user. Pinned behaviourally because a silent offline-map
    // action is exactly the failure mode they exist to expose.
    const lines = [];
    const capture = {
      log() {}, error() {},
      warn(...args) { lines.push(args.filter((a) => typeof a === 'string').join(' ')); },
    };

    const ok = load({
      console: capture,
      mapLeaflet: {
        activeTileId: () => 'osm',
        isRouteCached: () => Promise.resolve('cached'),
        warmRouteTiles: (route, opts) => {
          opts.onComplete(2, 0, { attempted: 2, cached: 2, total: 2, coverage: 100, verified: 2, verifiedAll: true });
          return Promise.resolve({ attempted: 2, cached: 2, total: 2 });
        },
      },
    });
    ok.controller.download();
    await tick();
    t.assert(lines.some((l) => l.includes('[offline-map] download start')),
      'a download names its start (target + tile window + estimate)');
    t.assert(lines.some((l) => l.includes('warm result')),
      'the warm reports the loaded/failed counts and the seam result object');
    t.assert(lines.some((l) => l.includes('download verdict: OK')),
      'a successful download states its verdict (coverage + verified count)');
    t.assert(lines.some((l) => l.includes('[offline-map] settled')),
      'the settle point logs once, so a hung action is distinguishable from a finished one');
    t.assert(lines.every((l) => l.startsWith('[offline-map] ')),
      'every diagnostic is tagged, so one filter finds the whole flow');
    t.assert(!lines.some((l) => /\b(lat|lon|latitude|longitude)\b/i.test(l)) && !/40\.0/.test(lines.join(' ')),
      'no line carries the target\u2019s coordinates (AGENTS §4.5)');

    // A seam that throws / rejects / calls onError: the ONE failure path.
    const boomLines = [];
    const boom = load({
      console: { log() {}, error() {}, warn(...a) { boomLines.push(a.filter((x) => typeof x === 'string').join(' ')); } },
      mapLeaflet: { activeTileId: () => 'osm', isRouteCached: () => Promise.resolve('missing'),
        warmRouteTiles: () => Promise.reject(new Error('boom')) },
    });
    boom.controller.download();
    await tick();
    await tick();
    t.assert(boomLines.some((l) => l.includes('download failed hard')),
      'a rejected warm reports the hard failure instead of failing silently');

    // Delete is instrumented too (an offline action that "does nothing" is
    // usually a delete that found nothing).
    const delLines = [];
    const del = load({
      console: { log() {}, error() {}, warn(...a) { delLines.push(a.filter((x) => typeof x === 'string').join(' ')); } },
      mapLeaflet: { activeTileId: () => 'osm', isRouteCached: () => Promise.resolve('cached'),
        warmRouteTiles: () => Promise.resolve({}),
        clearRouteCache: () => Promise.resolve({ deleted: 0, total: 12 }) },
      opts: {}, window: { globalShowConfirmDialogV2: (o) => o.onConfirm() },
    });
    del.controller.refresh();
    await tick();
    del.controller.deleteCached();
    await tick();
    t.assert(delLines.some((l) => l.includes('delete start'))
      && delLines.some((l) => l.includes('delete done')),
      'a delete reports its start and its deleted/total result');

    // The missing-seam line is once-per-controller: hosts re-render on every
    // form edit, so a repeating line would drown the console.
    const seamLines = [];
    const noSeam = load({
      console: { log() {}, error() {}, warn(...a) { seamLines.push(a.filter((x) => typeof x === 'string').join(' ')); } },
      mapLeaflet: null,
    });
    noSeam.controller.refresh(); noSeam.controller.refresh(); noSeam.controller.refresh();
    await tick();
    t.assert(seamLines.filter((l) => l.includes('is missing')).length === 1,
      'the missing-seam warning is emitted once, not once per render');
  });

  tester.report();
})().catch((e) => { console.error(e); process.exitCode = 1; });
