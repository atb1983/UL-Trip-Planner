// Regression suite for the trip designer's route cache status dots.
//
// The defect this pins is an ESLint finding with a real behaviour change
// behind it: `tdRefreshRouteCacheBadges` ended with a bare
// `return window.OfflineMapAction.hydrateBadges({...})`, and the block below it
// — which mirrors the resolved badge state onto each row's inline
// `[data-route-status]` dot — was UNREACHABLE. ESLint reported dead code; the
// user-visible effect is that a route with a real offline copy kept reading as
// uncached in the designer's route list.
//
// The ordering is the whole difficulty. `hydrateBadges` paints the badges
// ASYNCHRONOUSLY (one shared `isRouteCached` read per route, settled through
// Promise.all) and the dot block READS that painted state
// (`badgeEl.hidden` / `.cached` / `.partial`). So the block cannot simply move
// above the call — that would read the PREVIOUS render's badges. It runs when
// the promise settles, on both outcomes.
//
// Every check is AWAITED. An earlier draft of this file routed async checks
// through a sync `check()` that ignored the returned promise, so a failing
// async assertion would have been dropped silently and the suite would report
// green.
import assert from 'node:assert/strict';
import { routeStatsSource } from '../../route-ui-helpers.mjs';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mapSrc = fs.readFileSync(path.join(__dirname, 'map.mjs'), 'utf8');

let passed = 0;
const failures = [];

/** Run one check, awaiting it, and record the outcome. */
async function check(name, fn) {
  try {
    await fn();
    passed++;
    process.stdout.write('  \u2713 ' + name + '\n');
  } catch (e) {
    failures.push(name + ' \u2014 ' + e.message);
    process.stdout.write('  \u2717 ' + name + '\n');
  }
}

// ── Harness ─────────────────────────────────────────────────────────────
// Only tdRefreshRouteCacheBadges is exercised, so the module is not evaluated
// wholesale: the function source is sliced out and run in its own context with
// the two module-level helpers it calls stubbed.
const FN_START = 'globalThis.tdRefreshRouteCacheBadges = function';
const FN_END = '\n};';
const fnStart = mapSrc.indexOf(FN_START);
const fnSrc = mapSrc.slice(fnStart, mapSrc.indexOf(FN_END, fnStart) + FN_END.length);

function makeRow(id, { badgeHidden = true, badgeClass = '' } = {}) {
  const badge = {
    hidden: badgeHidden,
    classList: {
      _s: new Set(badgeClass.split(' ').filter(Boolean)),
      contains(c) { return this._s.has(c); },
    },
  };
  const cacheItem = { hidden: true };
  const partialItem = { hidden: true };
  const statusEl = {
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    getAttribute(k) { return k === 'data-route-status' ? id : this.attrs[k]; },
    querySelector(sel) {
      if (sel === '.td-route-status-item.is-cache') return cacheItem;
      if (sel === '.td-route-status-item.is-partial') return partialItem;
      return null;
    },
  };
  return { statusEl, badge, cacheItem, partialItem };
}

const WARMED = [{ id: 'r1', mapCachedAt: 1700000000, mapCacheZoomMin: 12, mapCacheZoomMax: 16 }];

function mountRefresh(seam, routes = WARMED) {
  const row = makeRow('r1');
  const canvasEl = {
    querySelectorAll: (sel) => (sel === '[data-route-status]' ? [row.statusEl] : []),
    querySelector: () => row.badge,
  };
  const ctx = {
    globalThis: { OfflineMapAction: seam },
    // The guard reads `window.OfflineMapAction`, so the seam must be on window
    // or the function early-returns and nothing under test runs.
    window: { OfflineMapAction: seam },
    // The helpers are called as BARE globals (`tdReadSavedRoutes(...)`), so
    // they are context properties — not hung off globalThis, which is a
    // different object inside the vm.
    tdReadSavedRoutes: () => routes,
    tdResolveBadgeText: (key, fallback) => fallback,
    Promise, Object, String, Array, Math, Boolean, console,
  };
  vm.createContext(ctx);
  vm.runInContext(fnSrc, ctx);
  return { row, call: () => ctx.globalThis.tdRefreshRouteCacheBadges(canvasEl) };
}

/** A seam that paints the badge and settles ONE MICROTASK later, like the real one. */
function deferredSeam() {
  let resolvePaint;
  const painted = new Promise((res) => { resolvePaint = res; });
  return {
    painted,
    seam: { hydrateBadges: () => painted },
    paint(after) {
      Promise.resolve().then(() => { after(); resolvePaint(1); });
    },
  };
}

const drain = () => new Promise((r) => setTimeout(r, 0));

// ── The suite ───────────────────────────────────────────────────────────

process.stdout.write('\nroute cache status dots: the sync is reachable and ordered\n');

await check('the dot sync is not dead code (the ESLint finding itself)', () => {
  assert.ok(/\.then\(syncStatusDots, syncStatusDots\)/.test(fnSrc),
    'the dot sync must be attached to the paint promise, not stranded after a return');
  assert.ok(!/return window\.OfflineMapAction\.hydrateBadges/.test(fnSrc),
    'there must be no bare `return hydrateBadges(...)` orphaning the dot block');
});

await check('the dots follow the ASYNC badge paint, not the previous render', async () => {
  const d = deferredSeam();
  const m = mountRefresh(d.seam);
  d.paint(() => { m.row.badge.hidden = false; m.row.badge.classList._s.add('cached'); });
  const ret = m.call();
  assert.ok(ret && typeof ret.then === 'function',
    'the paint promise is still returned to the two call sites that ignore it');
  assert.equal(m.row.statusEl.attrs['data-cached'], undefined,
    'nothing is synced before the badges resolve — a sync here would read stale state');
  await d.painted; await drain();
  assert.equal(m.row.statusEl.attrs['data-cached'], 'true', 'data-cached follows the resolved route');
  assert.equal(m.row.cacheItem.hidden, false, 'the cached dot is SHOWN once the badge is painted');
  assert.equal(m.row.partialItem.hidden, true, 'the partial dot stays hidden for a full cache');
});

await check('a PARTIAL cache shows the partial dot, not the cached one', async () => {
  const d = deferredSeam();
  const m = mountRefresh(d.seam);
  d.paint(() => { m.row.badge.hidden = false; m.row.badge.classList._s.add('partial'); });
  m.call();
  await d.painted; await drain();
  assert.equal(m.row.partialItem.hidden, false, 'the partial dot is shown for a partial cache');
  assert.equal(m.row.cacheItem.hidden, true, 'the cached dot is NOT shown for a partial cache');
});

await check('a failed cache read leaves the dot hidden (no false "cached" claim)', async () => {
  const d = deferredSeam();
  const m = mountRefresh(d.seam);
  d.paint(() => { m.row.badge.hidden = true; m.row.badge.classList._s.delete('cached'); });
  m.call();
  await d.painted; await drain();
  assert.equal(m.row.cacheItem.hidden, true, 'a failed read must not light the cached dot');
});

await check('a seam that paints synchronously and returns nothing still syncs', async () => {
  let m;
  const seam = { hydrateBadges: () => { m.row.badge.hidden = false; m.row.badge.classList._s.add('cached'); } };
  m = mountRefresh(seam);
  const ret = m.call();
  await drain();
  assert.equal(ret, undefined, 'an absent promise is returned unchanged');
  assert.equal(m.row.cacheItem.hidden, false, 'the dots are synced for a synchronous seam too');
});

await check('a route with no download marker never claims a cached dot', async () => {
  const d = deferredSeam();
  const m = mountRefresh(d.seam, [{ id: 'r1' }]); // no mapCachedAt → never warmed
  d.paint(() => { m.row.badge.hidden = true; });
  m.call();
  await d.painted; await drain();
  assert.equal(m.row.statusEl.attrs['data-cached'], 'false', 'data-cached is false without a marker');
  assert.equal(m.row.cacheItem.hidden, true, 'the cached dot stays hidden');
});

await check('a missing OfflineMapAction seam early-returns without throwing', async () => {
  const row = makeRow('r1');
  const canvasEl = { querySelectorAll: () => [row.statusEl], querySelector: () => row.badge };
  const ctx = {
    globalThis: {},
    window: {},
    tdReadSavedRoutes: () => WARMED,
    tdResolveBadgeText: (key, fallback) => fallback,
    Promise, Object, String, Array, Math, Boolean, console,
  };
  vm.createContext(ctx);
  vm.runInContext(fnSrc, ctx);
  assert.equal(ctx.globalThis.tdRefreshRouteCacheBadges(canvasEl), undefined,
    'the guard returns early and nothing is painted or synced');
});

// ── Applied-route row: Calculated + Saved markers ───────────────────────
// The row under the applied chip states what is UNIQUE to an applied route — a
// routed line, and that the route now lives in the library. Distance, ascent
// and the straight-line estimate are NOT here (user request 2026-11-18:
// "combine all the elements, remove duplications"): they have one home each on
// the shape/distance line and the facts row, so this row can no longer state a
// route's numbers twice. The Saved marker lands because tdSaveCalculatedRoute
// repaints the row from the stored copy (the Save action itself disappears).
const DETAIL_START = 'globalThis.tdRefreshRouteDetailsCard = function';
const detailFnStart = mapSrc.indexOf(DETAIL_START);
const detailFnSrc = mapSrc.slice(detailFnStart, mapSrc.indexOf('\n};', detailFnStart) + 3);

function makeAppliedChip() {
  const mk = () => ({ hidden: false, textContent: '', setAttribute() {} });
  const nodes = {
    '#td-route-name': mk(),
    '#td-route-meta': mk(),
    '#td-route-detail-act': mk(),
    '#td-route-detail-waypoints': mk(),
  };
  // The directions badge is a STATE now: it never hides, it reports missing
  // (user request 2026-11-22). The fake keeps the two things the renderer
  // touches — the class list and the title attribute — so the state is testable.
  const mkCalcItem = () => ({
    hidden: true,
    classList: { isMissing: false, toggle(name, on) { if (name === 'is-missing') this.isMissing = !!on; } },
    setAttribute(k, v) { this[k] = String(v); },
  });
  const items = { calc: mkCalcItem(), saved: { hidden: true } };
  const status = {
    hidden: true,
    querySelector(sel) {
      if (sel === '.td-route-status-item.is-calc') return items.calc;
      if (sel === '.td-route-status-item.is-saved') return items.saved;
      return null;
    },
  };
  nodes['#td-route-detail-status'] = status;
  const chip = { querySelector: (sel) => nodes[sel] || null };
  const canvas = { querySelector: (sel) => (sel === '#td-route-applied' ? chip : null) };
  return { canvas, items };
}

function refreshDetails(route, helpers) {
  const h = makeAppliedChip();
  const ctx = {
    globalThis: {},
    window: {
      RouteUiHelpers: Object.assign({ routeStatsSource }, helpers || {}),
      TripMapPreviewCard: { refreshRouteDetails() {} },
    },
    tdRouteActivityMeta: () => ({ ico: '🥾', label: 'Hike' }),
    tdFormatRouteDist: (n) => n + ' km',
    tdRouteDurationText: () => '2h',
    tdResolveBadgeText: (key, fallback) => fallback,
    tdI18nFmt: (key, fallback, vars) => String(fallback).replace('{n}', String(vars.n)),
    tdGetState: () => ({}),
    tdTripAscentLabel: () => '',
    tdTripDistanceLabel: () => '10.3 km',
    tdFormatRouteElev: (n) => n + ' m',
    _tdRouteCacheAction: () => null,
    tdSyncRouteCacheChips: () => {},
    Object, String, Array, Math, Boolean, Number, isFinite, console,
  };
  vm.createContext(ctx);
  vm.runInContext(detailFnSrc, ctx);
  ctx.globalThis.tdRefreshRouteDetailsCard(h.canvas, route);
  return h;
}

process.stdout.write('\napplied-route row: Calculated + Saved markers\n');

await check('the row no longer restates distance, ascent or the estimate', () => {
  assert.ok(detailFnSrc.length > 0, 'the applied-row renderer was sliced out of map.mjs');
  assert.equal(/td-route-detail-distance|td-route-detail-ascent|is-est/.test(detailFnSrc), false,
    'distance, ascent and the estimate each have ONE home outside this row');
  const h = refreshDetails({
    name: 'Hand-drawn', activity: 'hiking', distance: 10.3,
    waypoints: [{ lat: 40.1, lon: -3.1 }, { lat: 40.4, lon: -3.4 }],
  });
  assert.equal(h.items.calc.hidden, false,
    'the directions badge stays on the row instead of vanishing (user request 2026-11-22)');
  assert.equal(h.items.calc.classList.isMissing, true,
    '…and says the directions are missing rather than leaving a blank');
  assert.equal(h.items.saved.hidden, true, 'an inline route is not saved yet');
});

await check('a routed route shows the Calculated marker', () => {
  const h = refreshDetails({
    name: 'Routed', activity: 'hiking',
    // Three coordinates: the shared provenance rule treats a bare 2-point
    // segment as an inferred estimate, not a routed line.
    routeFeature: { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-3.1, 40.1], [-3.25, 40.25], [-3.4, 40.4]] } },
    waypoints: [{ lat: 40.1, lon: -3.1 }, { lat: 40.4, lon: -3.4 }],
  });
  assert.equal(h.items.calc.hidden, false, 'the directions badge is shown');
  assert.equal(h.items.calc.classList.isMissing, true,
    'a routed line with nothing to open is missing its step-by-step directions');
});

await check('a routed route with steps wears the directions tick', () => {
  // User request 2026-11-22 supersedes the 2026-11-19 hide: the badge STATES
  // the directions — a tick when the line carries a step-by-step list, grey when
  // it does not — so its absence can no longer mean two different things.
  const routed = {
    name: 'Routed', activity: 'hiking',
    routeFeature: { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-3.1, 40.1], [-3.25, 40.25], [-3.4, 40.4]] } },
    waypoints: [{ lat: 40.1, lon: -3.1 }, { lat: 40.4, lon: -3.4 }],
  };
  const withSteps = refreshDetails(routed, {
    routeSteps: () => [{ instruction: 'Head north' }, { instruction: 'Turn right' }],
  });
  assert.equal(withSteps.items.calc.hidden, false,
    'the badge stays on the row while Directions is offered');
  assert.equal(withSteps.items.calc.classList.isMissing, false,
    '…and wears the tick because the steps exist');
  const noSteps = refreshDetails(routed, { routeSteps: () => [] });
  assert.equal(noSteps.items.calc.hidden, false,
    'a routed route with no steps keeps the badge');
  assert.equal(noSteps.items.calc.classList.isMissing, true,
    '…greyed, because there is nothing to open');
});

await check('a library route no longer restates itself as Saved', () => {
  const h = refreshDetails({
    id: 'sr-1', name: 'Saved', activity: 'hiking', distance: 10.3,
    waypoints: [{ lat: 40.1, lon: -3.1 }, { lat: 40.4, lon: -3.4 }],
  });
  // User request 2026-11-19: the applied row IS a saved route being loaded, so a
  // "Saved" badge only restated where the user came from. The marker is gone
  // from the writer as well as the template, so nothing can paint it back.
  assert.equal(h.items.saved.hidden, true, 'no Saved marker is painted for a library route');
  assert.equal(/is-saved/.test(detailFnSrc), false,
    'the row no longer owns a Saved marker at all');
});

await check('saving repaints the applied row from the library copy', () => {
  const saveFnStart = mapSrc.indexOf('globalThis.tdSaveCalculatedRoute = function');
  const saveFnSrc = mapSrc.slice(saveFnStart, mapSrc.indexOf('\n};', saveFnStart) + 3);
  assert.ok(/tdRefreshRouteDetailsCard\(canvasEl, saved\)/.test(saveFnSrc),
    'the row is repainted from the stored copy, not left saying nothing changed');
});

await check('an unrouted route states the walking time the ONE derivation knows', () => {
  // User report 2026-11-19: a manual chain's chip read "≈ —" while the WHEN note
  // beside it already quoted the walking time. The fix is a READER of
  // atRouteFeasibility, so the two surfaces cannot grow separate pace models.
  const estStart = mapSrc.indexOf('globalThis.tdEstimatedRouteTimeText = function');
  assert.ok(estStart !== -1, 'the estimate reader exists');
  const estSrc = mapSrc.slice(estStart, mapSrc.indexOf('\n};', estStart) + 3);
  let seen = null;
  const fmt = (r) => {
    const m = Math.round(r.duration / 60);
    const h = Math.floor(m / 60), rem = m % 60;
    return rem ? h + 'h ' + rem + 'm' : h + 'h';
  };
  const ctx = {
    globalThis: {},
    window: {
      atRouteFeasibility: (d) => {
        seen = d;
        return { canScore: true, neededMin: 2261, movingMin: 2261 };
      },
    },
    // Called as BARE globals by the module, so they are context properties.
    tdGetState: () => ({ distance: 0, activity: 'walk', durationDays: 6, ascent: 300, intensity: 'low' }),
    tdEnvScoreDraft: (st) => ({
      distance: 12, activity: st.activity, durationDays: st.durationDays, ascent: 300, intensity: 'low',
    }),
    tdRouteDurationText: fmt,
    Object, Number, Math, String, isFinite,
  };
  vm.createContext(ctx);
  vm.runInContext(estSrc, ctx);
  const txt = ctx.globalThis.tdEstimatedRouteTimeText({ distance: 160.1, ascent: 620, manual: true });
  assert.equal(txt, '37h 41m', 'quotes the derivation, in the same shape as every other duration');
  assert.equal(seen.distance, 160.1, 'the shown route wins on distance over the state copy');
  assert.equal(seen.ascent, 620, 'and on ascent');
  ctx.window.atRouteFeasibility = () => ({ canScore: false });
  assert.equal(ctx.globalThis.tdEstimatedRouteTimeText({ distance: 10 }), '',
    'an unscoreable draft yields no text, so the caller keeps its own fallback');
  // The meta path actually uses it when the formatter reports nothing.
  assert.ok(/durTxt === '\\u2014'[\s\S]{0,160}tdEstimatedRouteTimeText\(effectiveRoute\)/.test(detailFnSrc),
    'the chip falls back to the estimate when the route has no duration');
});

await check('the thumbnail opens the map for a manual chain, with every point', () => {
  // User report 2026-11-19: tapping the shape did nothing. The handler required
  // `_tdRoute || state.route`, and a manual chain publishes NEITHER, so the
  // control was dead for the trips that draw their own chain.
  const wiringSrc = fs.readFileSync(path.join(__dirname, 'wiring.mjs'), 'utf8');
  assert.equal(/if \(route && typeof tdOpenRouteInMap === 'function'\)/.test(wiringSrc), false,
    'the handler no longer refuses a manual chain');
  assert.ok(/viewMapBtn\.addEventListener\('click',[\s\S]{0,700}?canvasEl\._tdManualRoute[\s\S]{0,300}?tdOpenRouteInMap\(canvasEl, route,\s*\{\s*readOnly:\s*true\s*\}\)/.test(wiringSrc),
    'the manual record is handed to the one opener in read-only mode');

  // tdOpenRouteInMap forwards the points the map modal pins.
  const openStart = mapSrc.indexOf('globalThis.tdOpenRouteInMap = function');
  const openSrc = mapSrc.slice(openStart, mapSrc.indexOf('\n};', openStart) + 3);
  const calls = [];
  const ctx = {
    globalThis: {},
    window: {
      globalRightInspector: {
        mountPanel: (id, props, opts) => calls.push({ id, props, opts }),
      },
    },
    Object, Array, String, Number, Math, isFinite,
  };
  vm.createContext(ctx);
  vm.runInContext(openSrc, ctx);
  const manual = {
    name: 'Ciudad Real → Segovia → madrid',
    transportMode: 'walk',
    waypoints: [
      { lat: 38.98, lon: -3.93, name: 'Ciudad Real' },
      { lat: 40.94, lon: -4.11, name: 'Segovia' },
      { lat: 40.41, lon: -3.7, name: 'madrid' },
    ],
  };
  ctx.globalThis.tdOpenRouteInMap({ _tdManualRoute: manual }, null);
  assert.equal(calls.length, 1, 'a manual chain opens the map panel');
  assert.equal(calls[0].id, 'map');
  assert.equal(calls[0].props.waypoints.length, 3, 'every location is pinned, not just the ends');
  assert.equal(calls[0].opts.fullscreen, true, 'it opens as the fullscreen preview');
});

await check('the map modal carries the saved places near the route (user request 2026-11-27)', () => {
  // "tapping here it should also show the POIs": a read-only mount draws only
  // the places its caller points at, so the opener has to point at them. The
  // list comes from the SAME `routePoisNearby` rule the facts chip counts with,
  // plus whatever the record already carried — never a second radius.
  const openStart = mapSrc.indexOf('globalThis.tdOpenRouteInMap = function');
  const openSrc = mapSrc.slice(openStart, mapSrc.indexOf('\n};', openStart) + 3);
  const calls = [];
  let seenWps = null;
  const ctx = {
    globalThis: {},
    window: {
      globalRightInspector: { mountPanel: (id, props, opts) => calls.push({ id, props, opts }) },
      RouteUiHelpers: {
        routePoisNearby: (wps) => {
          seenWps = wps;
          // The helper owns the radius rule (and its own tests); this fake
          // answers with what it would return INSIDE the radius.
          return [{ poi: { id: 'p1', name: 'Fuente', lat: 40.42, lon: -3.7, pointType: 'water' }, routeKm: 0.3 }];
        },
      },
    },
    Object, Array, String, Number, Math, isFinite,
  };
  vm.createContext(ctx);
  vm.runInContext(openSrc, ctx);
  const route = {
    name: 'Ciudad Real → Madrid',
    focusPois: [{ lat: 40.5, lon: -4, name: 'Own place' }],
    waypoints: [
      { lat: 38.98, lon: -3.93, name: 'Ciudad Real' },
      { lat: 40.41, lon: -3.7, name: 'Madrid' },
    ],
  };
  ctx.globalThis.tdOpenRouteInMap({}, route, { readOnly: true });
  assert.equal(calls.length, 1, 'the opener still mounts the map panel');
  const focus = calls[0].props.focusPois;
  assert.ok(Array.isArray(focus), 'focusPois is handed over (the read-only pin contract)');
  assert.equal(focus.length, 2,
    'the route’s own place plus the saved one near the line (got ' + JSON.stringify(focus) + ')');
  assert.ok(focus.some((p) => p.name === 'Fuente' && p.pointType === 'water'),
    'the saved place keeps its name and type, so its pin reads as what it is');
  assert.ok(focus.some((p) => p.name === 'Own place'), 'a place the record already carried is kept');
  assert.equal(seenWps.length, 2, 'asked with the same waypoints the map will draw');
  assert.equal(calls[0].props.readOnly, true, 'still the read-only viewer');
});

process.stdout.write(`\n${passed} passed, ${failures.length} failed\n`);
failures.forEach((f) => process.stdout.write('  - ' + f + '\n'));
process.exit(failures.length ? 1 : 0);
