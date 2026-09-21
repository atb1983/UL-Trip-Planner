/**
 * .freebuff/trip-route-reconcile.cjs — measures the ONE-TIME route reconcile
 * (BOTH halves: the library ASSOCIATION and the inline CALCULATED record)
 * against the SERVED app (headless Chromium + e2e/harness.mjs).
 *
 * The unit tests pin the rule and the writes; this pins the thing the user
 * reported: a stored trip that names a library route it is no longer on comes
 * back clean after a boot, and the surfaces that read the draft never see the
 * residue afterwards.
 *
 *   node .freebuff/trip-route-reconcile.cjs
 *
 * A residue draft is seeded into the served app's own storage, the page is
 * reloaded (so the shell bootstrap runs), and then measured:
 *   · the draft's routeId (and the dropped route's matching name) are gone
 *   · the one-time marker is set
 *   · the server copy was corrected (one saveTripDraft over /api/rpc)
 *   · the resolver now follows the TRIP's chain, not the library route
 *   · a SECOND boot changes nothing (the marker did its job)
 * and reverting the shell call (the two lines in index-shell.html) leaves the
 * draft still carrying the residue — the before/after this change is judged on.
 */

'use strict';

const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4975;
const DRAFT_KEY = 'td_shell_designer_draft';
const DRAFT_ROUTE_KEY = 'sr-1789642833922';
const MARKER = 'td_route_assoc_reconcile_v1';
const INLINE_MARKER = 'td_route_inline_reconcile_v1';
const ROUTES_KEY = 'td_saved_routes';

// Madrid → Toledo is where the TRIP goes. The library route below (Valencia →
// Zaragoza, ~300 km away) is what the trip's stored association still names:
// a drawn route's auto-name, exactly the shape the user reported.
const RESIDUE = {
  id: 'sr-1789642833922',
  name: 'Waypoint 1 \u2192 Waypoint 2',
  activity: 'hiking',
  waypoints: [
    { name: 'Waypoint 1', lat: 39.4699, lon: -0.3763 },
    { name: 'Waypoint 2', lat: 41.6488, lon: -0.8891 }
  ]
};
// The INLINE residue: the Calculate action's own shape (`inline: true`, a real
// ORS routeFeature, name + stats) for places the trip is no longer on.
const INLINE_RESIDUE = {
  id: null,
  inline: true,
  name: 'Old Calculated Ridge',
  activity: 'hiking',
  distance: 14.2,
  ascent: 300,
  routeFeature: {
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: [[-5.0, 38.0, 600], [-5.1, 38.1, 900]] },
    properties: { way_points: [0, 1] }
  },
  gpx: '<gpx/>',
  waypoints: [
    { name: 'Old Start', lat: 38.0, lon: -5.0 },
    { name: 'Old End', lat: 38.1, lon: -5.1 }
  ]
};
const DRAFT = {
  tripName: 'Sunday Walk',
  activity: 'hiking',
  startDate: '2026-09-21T08:00:00.000Z',
  origin: 'Madrid',
  originLat: 40.4168, originLon: -3.7038,
  originObj: { lat: 40.4168, lon: -3.7038 },
  destinationLat: 39.8628, destinationLon: -4.0273,
  destinationName: 'Toledo',
  routeId: RESIDUE.id,
  routeName: RESIDUE.name
};
// The same trip with ONLY the inline calculated record (no library association):
// the ordinary manual-trip shape, where Calculate is the only route there is.
const INLINE_DRAFT = {
  tripName: 'Sunday Walk',
  activity: 'hiking',
  startDate: '2026-09-21T08:00:00.000Z',
  origin: 'Madrid',
  originLat: 40.4168, originLon: -3.7038,
  originObj: { lat: 40.4168, lon: -3.7038 },
  destinationLat: 39.8628, destinationLon: -4.0273,
  destinationName: 'Toledo',
  route: INLINE_RESIDUE
};

async function launchAny() {
  const tries = [{}, { channel: 'msedge' }, { channel: 'chrome' },
    { executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' },
    { executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' }];
  let last = null;
  for (const a of tries) {
    try { return await chromium.launch(Object.assign({ headless: true }, a)); }
    catch (e) { last = e; }
  }
  throw last;
}

function startHarness() {
  const child = spawn(process.execPath, [path.join(ROOT, 'e2e/harness.mjs')], {
    cwd: ROOT,
    env: Object.assign({}, process.env, { E2E_PORT: String(PORT) }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('harness did not start')), 25000);
    child.stdout.on('data', (d) => {
      if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); resolve(child); }
    });
  });
}

/** Read the stored draft + markers + what the resolver answers for it. */
const READ_STATE = () => {
  let draft = null;
  let marker = null;
  let inlineMarker = null;
  try { draft = JSON.parse(localStorage.getItem('td_shell_designer_draft') || 'null'); } catch (_) {}
  try { marker = localStorage.getItem('td_route_assoc_reconcile_v1'); } catch (_) {}
  try { inlineMarker = localStorage.getItem('td_route_inline_reconcile_v1'); } catch (_) {}
  let checkins = [];
  try { checkins = JSON.parse(localStorage.getItem('td_wp_checkins') || '[]'); } catch (_) {}
  const out = { draft: draft, marker: marker, inlineMarker: inlineMarker,
    hasInlineRoute: !!(draft && draft.route), resolved: null, checkins: checkins.map((e) => e && e.routeKey) };
  try {
    if (window.RouteUiHelpers && typeof window.RouteUiHelpers.resolveActiveRoute === 'function') {
      const r = window.RouteUiHelpers.resolveActiveRoute(draft, { synthesize: true });
      out.resolved = { source: r.source, routeId: r.routeId, routeName: r.routeName,
        firstLat: r.waypoints && r.waypoints[0] ? r.waypoints[0].lat : null };
    }
  } catch (e) { out.resolved = { error: String(e) }; }
  return out;
};

(async () => {
  let harness = null; let browser = null;
  const lines = [];
  const log = (s) => { lines.push(s); console.log(s); };
  const fail = [];
  const check = (cond, msg) => { log((cond ? '  OK   ' : '  FAIL ') + msg); if (!cond) fail.push(msg); };

  try {
    harness = await startHarness();
    browser = await launchAny();
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await ctx.newPage();

    // Count the server corrections this app makes (the harness has no DB, so
    // the request is what matters — the call site is the designer's own seam).
    const saveCalls = [];
    await page.route('**/api/rpc', async (route) => {
      let method = '';
      try { method = JSON.parse(route.request().postData() || '{}').method || ''; } catch (_) {}
      if (method === 'saveTripDraft') saveCalls.push(route.request().postData());
      return route.continue();
    });

    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'load' });
    await page.waitForFunction(() => !!(window.CONFIG && document.getElementById('shell')), null, { timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(1200);

    // ── Seed the residue the way an earlier session would have left it ──
    // Plus a CHECK-IN recorded while the trip was still on that route: dropping
    // the association changes the bucket every check-in surface asks for, so a
    // reconcile that did not carry the records would hide the user's own work.
    await page.evaluate((seed) => {
      localStorage.setItem(seed.draftKey, JSON.stringify(seed.draft));
      localStorage.setItem(seed.routesKey, JSON.stringify([seed.route]));
      localStorage.setItem('td_wp_checkins', JSON.stringify([
        { wpId: 'wp1', routeKey: seed.draft.routeId, timestamp: Date.now() - 60000, lat: 40.4168, lon: -3.7038 },
        { wpId: 'other', routeKey: 'sr-somewhere-else', timestamp: Date.now() - 90000, lat: 1, lon: 1 }
      ]));
      localStorage.removeItem(seed.marker);
    }, { draftKey: DRAFT_KEY, routesKey: ROUTES_KEY, marker: MARKER, draft: DRAFT, route: RESIDUE });
    log('  [seed] stored draft carries routeId=' + DRAFT.routeId + ' with a library route that is 300 km away');

    // ── BOOT 1: the reconcile runs ─────────────────────────────────────
    saveCalls.length = 0;
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => !!(window.CONFIG && window.RouteUiHelpers), null, { timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(2500);
    const after1 = await page.evaluate(READ_STATE);

    check(after1.draft && !after1.draft.routeId,
      'the stored draft no longer names the residue route (routeId ' + JSON.stringify(after1.draft && after1.draft.routeId) + ')');
    check(after1.draft && after1.draft.routeName !== RESIDUE.name,
      "and it no longer carries that route's name (routeName " + JSON.stringify(after1.draft && after1.draft.routeName) + ')');
    check(after1.draft && after1.draft.destinationName === 'Toledo' && after1.draft.tripName === 'Sunday Walk',
      'the rest of the trip is untouched (destination + name intact)');
    check(after1.marker === '1', 'the one-time marker is recorded (' + JSON.stringify(after1.marker) + ')');
    check(after1.resolved && after1.resolved.source === 'itinerary' && after1.resolved.routeId === null,
      'the resolver now follows the TRIP chain, not the library route (source '
      + JSON.stringify(after1.resolved && after1.resolved.source) + ')');
    check(after1.resolved && Math.abs(after1.resolved.firstLat - 40.4168) < 0.001,
      'and its first point is the trip\'s own start (Madrid), not the route\'s first vertex');
    check(saveCalls.length === 1,
      'the server copy was corrected through the designer\'s own seam (saveTripDraft calls: ' + saveCalls.length + ')');
    let sentDraft = null;
    // The RPC body is `{ method, args }` — args[1] is the draft OBJECT.
    try { sentDraft = JSON.parse(saveCalls[0] || '{}').args[1]; } catch (_) {}
    check(sentDraft && !sentDraft.routeId,
      'and what was uploaded is the CLEANED draft (a second device cannot re-hydrate the residue)');

    check(after1.checkins && after1.checkins[0] === 'default' && after1.checkins[1] === 'sr-somewhere-else',
      'the trip\'s check-in moved to the bucket it now reads, and another trip\'s stayed put ('
      + JSON.stringify(after1.checkins) + ')');
    const seenByReader = await page.evaluate((oldKey) => {
      try {
        const C = window.WaypointCheckins;
        return {
          own: C.loadCheckins(localStorage, 'default').length,
          old: C.loadCheckins(localStorage, oldKey).length
        };
      } catch (_) { return null; }
    }, DRAFT_ROUTE_KEY).catch(() => null);
    check(seenByReader && seenByReader.own === 1 && seenByReader.old === 0,
      'and the check-in readers see it again under the new key (own='
      + (seenByReader && seenByReader.own) + ', old=' + (seenByReader && seenByReader.old) + ')');

    const writesAfter1 = saveCalls.length;

    // ── BOOT 2: one-time means once ────────────────────────────────────
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => !!(window.CONFIG && window.RouteUiHelpers), null, { timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(2500);
    const after2 = await page.evaluate(READ_STATE);
    check(after2.marker === '1' && after2.draft && !after2.draft.routeId,
      'a second boot leaves the cleaned draft cleaned');
    check(saveCalls.length === writesAfter1,
      'and uploads nothing again (the pass is once per device, not once per boot)');

    // ── The read path is what keeps a device that never ran the pass honest ──
    const readPath = await page.evaluate((residue) => {
      const draft = { activity: 'hiking', origin: 'Madrid', originLat: 40.4168, originLon: -3.7038,
        destinationLat: 39.8628, destinationLon: -4.0273, routeId: residue.id, routeName: residue.name };
      const r = window.RouteUiHelpers.resolveActiveRoute(draft, { synthesize: true });
      return { source: r.source, routeId: r.routeId };
    }, RESIDUE);
    check(readPath.source === 'itinerary' && readPath.routeId === null,
      'a draft that still carries the residue (e.g. written after the pass) is not DRAWN as that route (source '
      + JSON.stringify(readPath.source) + ')');

    // ── The INLINE half (`draft.route`) ───────────────────────────────
    // Seeded with the ASSOCIATION marker already burned, which is the real
    // situation on every device that ever ran the first pass: the association
    // half must stay quiet while this one does its work. A shared marker would
    // have made the inline cleanup skip exactly this draft.
    saveCalls.length = 0;
    await page.evaluate((seed) => {
      localStorage.setItem(seed.draftKey, JSON.stringify(seed.draft));
      localStorage.setItem(seed.assocMarker, '1');
      localStorage.removeItem(seed.inlineMarker);
    }, { draftKey: DRAFT_KEY, draft: INLINE_DRAFT, assocMarker: MARKER, inlineMarker: INLINE_MARKER });
    log('  [seed] stored draft carries a calculated record for ' + INLINE_RESIDUE.name
      + ' (38.0,-5.0 → 38.1,-5.1) over a trip whose own chain is Madrid → Toledo');

    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => !!(window.CONFIG && window.RouteUiHelpers), null, { timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(2500);
    const inl = await page.evaluate(READ_STATE);

    check(inl.hasInlineRoute === false,
      'the inline calculated record is dropped from the stored draft (hasInlineRoute '
      + inl.hasInlineRoute + ')');
    check(inl.draft && inl.draft.routeId === undefined && inl.draft.route === undefined,
      'and neither of the two route fields is left behind ('
      + JSON.stringify({ routeId: inl.draft && inl.draft.routeId, route: inl.draft && inl.draft.route }) + ')');
    check(inl.draft && inl.draft.destinationName === 'Toledo' && inl.draft.originLat === 40.4168,
      "the trip's own chain is untouched — it is the truth, not the residue");
    check(inl.inlineMarker === '1', 'the inline half\'s OWN marker is recorded (' + JSON.stringify(inl.inlineMarker) + ')');
    check(inl.marker === '1', 'and the association marker was already there, untouched');
    check(inl.resolved && inl.resolved.source === 'itinerary' && inl.resolved.firstLat === 40.4168,
      'the resolver follows the trip chain, not the dropped record (source '
      + JSON.stringify(inl.resolved && inl.resolved.source) + ')');
    check(saveCalls.length === 1,
      'the correction is uploaded through the designer\'s own seam (saveTripDraft calls: ' + saveCalls.length + ')');
    let sentInline = null;
    try { sentInline = JSON.parse(saveCalls[0] || '{}').args[1]; } catch (_) {}
    check(sentInline && !sentInline.routeId && !sentInline.route,
      'and what travels is the CLEANED draft (a second device cannot re-hydrate the residue)');

    // ── BOOT 4: the inline pass is one-time too ───────────────────────
    const writesAfterInline = saveCalls.length;
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => !!(window.CONFIG && window.RouteUiHelpers), null, { timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(2500);
    const inl2 = await page.evaluate(READ_STATE);
    check(inl2.inlineMarker === '1' && inl2.hasInlineRoute === false,
      'a later boot leaves it cleaned and marked');
    check(saveCalls.length === writesAfterInline,
      'and uploads nothing again (one-time per device for this half too)');

    // ── The read path alone, with BOTH markers set ────────────────────
    // The half the sweep can never cover: a draft hydrated from the server on
    // another device, after this one was already marked done.
    await page.evaluate((seed) => {
      localStorage.setItem(seed.draftKey, JSON.stringify(seed.draft));
      localStorage.setItem(seed.assocMarker, '1');
      localStorage.setItem(seed.inlineMarker, '1');
    }, { draftKey: DRAFT_KEY, draft: INLINE_DRAFT, assocMarker: MARKER, inlineMarker: INLINE_MARKER });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => !!(window.CONFIG && window.RouteUiHelpers), null, { timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(2500);
    const inl3 = await page.evaluate(READ_STATE);
    check(inl3.hasInlineRoute === true,
      'with both markers burned the sweep does NOT act (the record is still stored)');
    check(inl3.resolved && inl3.resolved.source === 'itinerary' && inl3.resolved.firstLat === 40.4168,
      'but the READ path still refuses to chart it (source '
      + JSON.stringify(inl3.resolved && inl3.resolved.source) + ') — the guard is what covers a device the sweep never visits');
  } catch (e) {
    log('  PROBE CRASHED — ' + (e && e.stack || e));
    fail.push('probe crashed');
  } finally {
    try { if (browser) await browser.close(); } catch (_) {}
    try { if (harness) harness.kill(); } catch (_) {}
  }

  console.log('\n' + (fail.length === 0 ? 'ALL CHECKS PASSED' : fail.length + ' CHECK(S) FAILED')
    + ' (' + lines.filter((l) => l.indexOf('  OK   ') === 0 || l.indexOf('  FAIL ') === 0).length + ' checks)');
  process.exit(fail.length === 0 ? 0 : 1);
})();
