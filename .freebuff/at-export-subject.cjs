'use strict';
/**
 * .freebuff/at-export-subject.cjs — WHICH TRIP does the Active Trip's Export PDF
 * describe? Driven in the REAL built app (headless Chromium against public/).
 *
 * User report: "active trip -> export PDF it is showing data and a trip from
 * older trips! instead of the active trip."
 *
 * This harness seeds BOTH a live designer draft (the active trip) and an
 * unrelated, much older archived trip, mounts the real Active Trip view, clicks
 * the real More → Export PDF item and reads what the export seams were handed:
 * the composed trip-pack mission (the PDF's first page) and the journal pages.
 *
 * Run: node .freebuff/at-export-subject.cjs   (exit 0 = every check passes)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4964;

const LIVE_TRIP = {
  tripName: 'Live Ridge Walk',
  origin: 'Live Creek',
  originName: 'Live Creek',
  originLat: 40.1, originLon: -3.1,
  destination: 'Live Summit',
  destinationName: 'Live Summit',
  destinationLat: 40.25, destinationLon: -3.2,
  activity: 'hike',
  intensity: 'mod',
  startDate: '2026-10-01T07:30',
  durationDays: 1,
  distance: 12.4,
  ascent: 640,
  forecastSource: 'live',
  notes: 'the live trip',
  // A loaded route so the hub's GPX action is genuinely available.
  route: {
    inline: true,
    name: 'Live Ridge Walk',
    waypoints: [
      { lat: 40.1, lon: -3.1, name: 'Live Creek' },
      { lat: 40.18, lon: -3.15, name: 'Saddle' },
      { lat: 40.25, lon: -3.2, name: 'Live Summit' },
    ],
  },
};
const OLD_TRIP = {
  id: 'log-old-1',
  title: 'Old Glacier Trek',
  name: 'Old Glacier Trek',
  origin: 'Old Lake',
  destination: 'Old Pass',
  activity: 'cycle',
  startDate: '2026-06-02T05:00',
  durationDays: 3,
  distance: 209.32,
  ascent: 2402,
  score: 41,
  days: { D0: { distance: 70, elevation: 800, notes: 'old day one' } },
  missionParams: { origin: 'Old Lake', activity: 'cycle', distance: 209.32, ascent: 2402, durationDays: 3 },
};
const LIVE_JOURNAL = {
  version: 3,
  tripName: 'Live Ridge Walk',
  days: { D0: { mood: 'great', distance: 12.4, notes: 'live day notes', moments: [] } },
};

let passed = 0;
const failures = [];
function ok(label, cond, detail) {
  if (cond) { passed++; console.log('  ok   ' + label); }
  else { failures.push(label + (detail ? ' — ' + detail : '')); console.log('  FAIL ' + label + (detail ? ' — ' + detail : '')); }
}

async function launchAny() {
  const tries = [{}, { channel: 'msedge' }, { channel: 'chrome' }];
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
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('harness did not start')), 25000);
    child.stdout.on('data', (d) => {
      if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); resolve(child); }
    });
  });
}

/** Mount the real Active Trip view and click its real Export PDF menu item. */
const DRIVE_EXPORT = () => {
  const host = document.createElement('div');
  host.id = 'at-export-host';
  host.style.cssText = 'position:fixed;left:0;top:0;width:1280px;z-index:99998;background:#0b1220;';
  document.body.appendChild(host);
  if (typeof window.globalMountActiveTripView === 'function') {
    window.globalMountActiveTripView(host, {});
  }
  const captured = { pack: null, report: null, journal: null, calls: [] };
  window.__exportCapture = captured;
  // The plugin gate is not this probe's subject (the harness has no plugin
  // catalogue, so every gate reads false and the journal/gear pages are dropped
  // before the subject can be inspected). Force the gates ON so the pages that
  // ACTUALLY carried the old trip are handed to the seam and can be read.
  window.atIsPluginEnabled = function () { return true; };
  try { window.atPitchGuideShown = function () { return true; }; } catch (_) {}
  window.PrintExport = {
    openTripPackPdf: function (mission, pages) {
      captured.calls.push('openTripPackPdf');
      captured.pack = { mission: mission, pages: pages };
      return true;
    },
    openTripReport: function (report) {
      captured.calls.push('openTripReport');
      captured.report = report;
      return true;
    },
    openJournalPdf: function (payload) {
      captured.calls.push('openJournalPdf');
      captured.journal = payload;
      return true;
    },
    openTripPack: function () { captured.calls.push('openTripPack'); return true; },
  };
  try { window.print = function () { captured.calls.push('window.print'); }; } catch (_) {}

  const item = document.querySelector('[data-at-action="export-pdf"]');
  if (!item) return { error: 'no Export PDF menu item in the Active Trip hero' };
  try { window.globalDownloadTripSummary = window.globalDownloadTripSummary; } catch (_) {}
  item.click();
  return {
    captured: captured,
    draft: (typeof window.atReadTripDraft === 'function') ? window.atReadTripDraft() : null,
    archived: (typeof window.atReadLatestArchivedTrip === 'function') ? window.atReadLatestArchivedTrip() : null,
    resolved: (typeof window.atResolveTripSummaryDraft === 'function') ? window.atResolveTripSummaryDraft() : null,
    hasGlobalPdf: typeof window.globalDownloadTripSummary === 'function',
    packFn: typeof window._jfExportTripPackPdf === 'function',
    printExport: !!window.PrintExport,
  };
};

/**
 * The rest of the SAME hub: the wrap-up Export menu (PDF Report / GPX /
 * Social Card). All three answered "which trip?" on their own, so the probe
 * drives each one and reads the subject it actually used.
 */
const DRIVE_WRAP = () => {
  const captured = {};
  window.__wrapCapture = captured;
  // GPX → the shared download helper carries the file name.
  if (window.mapLeaflet && typeof window.mapLeaflet === 'object') {
    window.mapLeaflet.downloadTextFile = function (o) {
      captured.gpx = { filename: o && o.filename, hasText: !!(o && o.text) };
    };
  }
  // Social Card → the anchor's `download` attribute names the file.
  try {
    const origClick = window.HTMLAnchorElement && window.HTMLAnchorElement.prototype
      && window.HTMLAnchorElement.prototype.click;
    if (origClick) {
      window.HTMLAnchorElement.prototype.click = function () {
        if (this.download) captured.cardDownload = String(this.download);
        return undefined;
      };
    }
  } catch (_) {}
  // PDF Report → the details drawer is handed the trip it describes.
  const realInsp = window.globalRightInspector;
  window.globalRightInspector = {
    openSubPanel: function (id, opts) {
      captured.drawer = { id: id, trip: opts && opts.props && opts.props.trip };
      return true;
    },
    mountPanel: function (id, opts) {
      captured.mountPanel = { id: id, trip: opts && opts.trip };
      return true;
    },
  };
  const click = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return 'missing:' + sel;
    el.click();
    return 'clicked';
  };
  const out = {
    gpx: click('[data-at-wrap-export="gpx"]'),
    card: click('[data-at-wrap-export="card"]'),
    pdf: click('[data-at-wrap-export="pdf"]'),
    gpxItemHidden: (() => {
      const el = document.querySelector('#at-wrap-export-gpx');
      return el ? el.classList.contains('at-wrap-export-item-hidden') : null;
    })(),
  };
  try { window.globalRightInspector = realInsp; } catch (_) {}
  return { clicked: out, captured: captured };
};

(async () => {
  let harness = null;
  let browser = null;
  try {
    harness = await startHarness();
    browser = await launchAny();
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e && e.message || e)));
    await page.addInitScript((seed) => {
      try {
        Object.keys(seed).forEach((k) => window.localStorage.setItem(k, seed[k]));
      } catch (_) {}
    }, {
      td_shell_designer_draft: JSON.stringify(LIVE_TRIP),
      td_active_trip_journal: JSON.stringify(LIVE_JOURNAL),
      trip_dialed_pastLogs_cache: JSON.stringify([OLD_TRIP]),
      mission_history_logs: JSON.stringify([OLD_TRIP]),
    });
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.globalMountActiveTripView === 'function',
      null, { timeout: 40000 });
    await page.waitForTimeout(800);

    const out = await page.evaluate(DRIVE_EXPORT);
    if (out.error) throw new Error(out.error);
    const pack = out.captured.pack || {};
    const mission = pack.mission || {};
    console.log('\n  -- what the app resolved --');
    console.log('  live draft   : ' + JSON.stringify(out.draft && { name: out.draft.tripName, origin: out.draft.origin, distance: out.draft.distance }));
    console.log('  archived[0]  : ' + JSON.stringify(out.archived && { name: out.archived.title || out.archived.name, origin: out.archived.origin, distance: out.archived.distance }));
    console.log('  seams        : globalDownloadTripSummary=' + out.hasGlobalPdf + ' _jfExportTripPackPdf=' + out.packFn
      + ' PrintExport=' + out.printExport);
    console.log('  print calls  : ' + JSON.stringify(out.captured.calls));
    console.log('  pack mission : ' + JSON.stringify({
      name: mission.name, origin: mission.origin, destination: mission.destination,
      distance: mission.distance, ascent: mission.ascent, durationDays: mission.durationDays, score: mission.score,
    }));
    console.log('  journal page : ' + JSON.stringify(out.captured.journal && {
      tripName: out.captured.journal.tripName, days: Object.keys(out.captured.journal.days || {}),
    }));
    console.log('  report       : ' + JSON.stringify(out.captured.report && { tripName: out.captured.report.tripName, origin: out.captured.report.origin, distance: out.captured.report.distance }));

    ok('the export path actually ran', out.captured.calls.length > 0, JSON.stringify(out.captured.calls));
    ok('the PDF pages describe the ACTIVE trip (name)',
      mission.name === 'Live Ridge Walk', 'name=' + mission.name);
    ok('the PDF pages describe the ACTIVE trip (origin)',
      mission.origin === 'Live Creek', 'origin=' + mission.origin);
    ok('the PDF pages carry the ACTIVE trip’s numbers, not the archived trip’s',
      Number(mission.distance) !== 209.32 && Number(mission.distance) === 12.4,
      'distance=' + mission.distance);
    ok('the old trip’s score/days never leak into the pages',
      String(mission.name || '').indexOf('Old') === -1
        && String(mission.origin || '').indexOf('Old') === -1,
      JSON.stringify({ name: mission.name, origin: mission.origin }));
    ok('the composed pack was preferred over the plain report (one PDF, one subject)',
      out.captured.calls.indexOf('openTripPackPdf') !== -1,
      JSON.stringify(out.captured.calls));
    // ── the JOURNAL pages: the half of the doc that carried the old trip ──
    const jrn = (pack.pages && pack.pages.journal) || null;
    ok('the journal page was handed to the seam at all (gate forced on)',
      !!jrn, 'journal=' + JSON.stringify(jrn && Object.keys(jrn)));
    ok('the journal pages describe the ACTIVE trip, not the archived one',
      !!jrn && String(jrn.tripName || '').indexOf('Old') === -1
        && String(jrn.tripName || '') === 'Live Ridge Walk',
      'tripName=' + (jrn && jrn.tripName));
    ok('the journal pages carry the LIVE day set, not the archived trip’s days',
      !!jrn && Array.isArray(jrn.days) && jrn.days.length >= 1
        && JSON.stringify(jrn.days).indexOf('old day one') === -1
        && JSON.stringify(jrn.days).indexOf('live day notes') !== -1,
      'days=' + JSON.stringify(jrn && jrn.days && jrn.days.map((d) => d && d.title)));
    ok('no page of the composed PDF names the archived trip',
      JSON.stringify(pack).indexOf('Old Glacier') === -1
        && JSON.stringify(pack).indexOf('Old Lake') === -1,
      'pack mentions the old trip');
    // ── the rest of the hub: GPX, Social Card, the wrap-up PDF Report ──────
    const wrap = await page.evaluate(DRIVE_WRAP);
    console.log('\n  -- the same hub\u2019s other exports --');
    console.log('  clicked : ' + JSON.stringify(wrap.clicked));
    console.log('  captured: ' + JSON.stringify(wrap.captured));
    const gpxName = String((wrap.captured.gpx && wrap.captured.gpx.filename) || '');
    ok('GPX: the file is named after the ACTIVE trip',
      /live-ridge-walk/.test(gpxName) && !/old-glacier/.test(gpxName), 'filename=' + gpxName);
    const cardName = String(wrap.captured.cardDownload || '');
    ok('Social Card: the image is named after the ACTIVE trip',
      /live-ridge-walk/.test(cardName) && !/old-glacier/.test(cardName), 'download=' + cardName);
    const drawerTrip = (wrap.captured.drawer && wrap.captured.drawer.trip) || null;
    ok('PDF Report (wrap-up menu): the details drawer is handed the ACTIVE trip',
      !!drawerTrip && drawerTrip.origin === 'Live Creek',
      JSON.stringify(drawerTrip && { origin: drawerTrip.origin, distance: drawerTrip.distance, title: drawerTrip.title }));
    ok('no page errors after the hub pass', pageErrors.length === 0, pageErrors.join(' | '));
  } catch (e) {
    failures.push('probe crashed — ' + (e && e.stack || e));
    console.log('  FAIL probe crashed — ' + (e && e.stack || e));
  } finally {
    try { if (browser) await browser.close(); } catch (_) {}
    try { if (harness) harness.kill(); } catch (_) {}
  }
  console.log('\n  ' + passed + ' passed, ' + failures.length + ' failed');
  if (failures.length) { failures.forEach((f) => console.log('   - ' + f)); process.exit(1); }
})();
