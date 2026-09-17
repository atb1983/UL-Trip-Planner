'use strict';
/**
 * .freebuff/todo-explore-b.cjs — Active Trip hero facts for the TODO items.
 *
 * Seeds a real 2-day solo draft (with route waypoints + a home base that the
 * trip's own start matches), switches the shell to 'deployed', and dumps the
 * markup + metrics of the pieces the TODO file names: the chips hint, the
 * 'when' chip pair, the current-location band, the weather cell, and the Route
 * Map card vs the inspector slot.
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4898;

// Playwright's bundled headless shell may not be downloaded in this checkout;
// fall back to the installed system Chrome/Edge the same way poi-e2e.cjs does.
async function launchAny() {
  const tries = [
    {},
    { channel: 'msedge' },
    { channel: 'chrome' },
    { executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' },
    { executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' },
  ];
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
    const t = setTimeout(() => reject(new Error('harness did not start')), 20000);
    child.stdout.on('data', (d) => {
      if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); resolve(child); }
    });
  });
}

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });

  // Seed a real draft: solo crew, 2 days, a route with waypoints, and a start
  // point that IS the saved home base (the item-7 case).
  const seeded = await page.evaluate(() => {
    const start = new Date();
    start.setDate(start.getDate() + 1);
    const iso = start.toISOString().slice(0, 10);
    const draft = {
      origin: 'My Location',
      originName: 'My Location',
      originLat: 38.984,
      originLon: -3.9298,
      destination: 'madrid',
      destinationName: 'madrid',
      destinationLat: 40.4168,
      destinationLon: -3.7038,
      activity: 'hike',
      crew: 'solo',
      startDate: iso,
      durationDays: 2,
      distance: 46.1,
      packWeight: 8,
      tripName: 'TODO Probe Trip',
      routeId: 'td-todo-probe',
      // The route geometry field the views actually read
      // (RouteUiHelpers.resolveActiveRoute). Waypoint 0 is named by RAW
      // COORDINATES that match the saved home base — the item-7 case.
      route: {
        name: 'TODO Probe Route',
        waypoints: [
          { name: '38.9840, -3.9298', lat: 38.984, lon: -3.9298 },
          { name: 'Penon del Moral', lat: 39.02, lon: -3.9 },
          { name: 'madrid', lat: 40.4168, lon: -3.7038 }
        ]
      }
    };
    try {
      localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
      // The home base the trip's start point matches.
      localStorage.setItem('user_location_coords', JSON.stringify({ lat: 38.984, lon: -3.9298 }));
      localStorage.setItem('user_location_name', 'My Location (38.9840, -3.9298)');
    } catch (e) { return 'seed failed: ' + e.message; }
    return 'seeded';
  });
  console.log('SEED', seeded);

  await page.evaluate(() => {
    if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
      window.globalShellMode.set('deployed');
    }
  });
  await page.waitForSelector('#activetrip-view', { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2500);
  await page.evaluate(() => {
    document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
  });

  // Hover is a real interaction: measure the hero in BOTH states rather than
  // trusting the collapsed one (a hover-only detail can be measured wrong).
  // Synthetic mouse events do NOT set :hover, so the idle read is taken, then
  // a REAL pointer hover is applied by Playwright before reading again.
  const readHero = () => page.evaluate(() => {
    const hero = document.querySelector('.at-hero');
    const cell = document.querySelector('.ha-tel-cell.ha-tel-wx');
    const hint = document.querySelector('#at-chips-hint');
    const row = document.querySelector('#at-hero-chips');
    const hilo = document.querySelector('.ha-tel-cell.ha-tel-wx .wx-hilo');
    const nowTag = document.querySelector('.ha-tel-cell.ha-tel-wx .fc-hero-now-tag');
    const bell = document.querySelector('#at-hero-wx-warn');
    const box = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { h: Math.round(r.height), w: Math.round(r.width), vis: getComputedStyle(el).visibility, disp: getComputedStyle(el).display, op: getComputedStyle(el).opacity };
    };
    return { cell: box(cell), hint: box(hint), row: box(row), hilo: box(hilo), nowTag: box(nowTag), bell: box(bell) };
  });
  await page.mouse.move(5, 5);
  await page.waitForTimeout(400);
  const idleHero = await readHero();
  await page.hover('.at-hero .ha-top-grid');
  await page.waitForTimeout(500);
  const hoveredHero = await readHero();
  const hoverStates = { idle: idleHero, hovered: hoveredHero };
  console.log('HOVER STATES ' + JSON.stringify(hoverStates, null, 1));

  const facts = await page.evaluate(() => {
    const q = (s) => document.querySelector(s);
    const m = (s) => {
      const el = q(s);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return {
        h: Math.round(r.height), w: Math.round(r.width),
        top: Math.round(r.top), display: cs.display, visibility: cs.visibility,
        hidden: el.hidden === true, opacity: cs.opacity,
      };
    };
    return {
      viewPresent: !!q('#activetrip-view'),
      hintText: (q('#at-chips-hint-text') || {}).textContent,
      hintHtml: q('#at-chips-hint') ? q('#at-chips-hint').outerHTML.slice(0, 500) : null,
      hintBox: m('#at-chips-hint'),
      chipsBox: m('#at-hero-chips'),
      whenPair: (() => {
        const p = q('[data-chip-pair="when"]');
        return p ? { html: p.outerHTML.slice(0, 900), hidden: p.hidden, h: Math.round(p.getBoundingClientRect().height) } : null;
      })(),
      startChipText: (q('[data-chip="start"] .trip-chip-txt') || {}).textContent,
      durationChipText: (q('[data-chip="duration"] .trip-chip-txt') || {}).textContent,
      crewChipText: (q('[data-chip="crew"] .trip-chip-txt') || {}).textContent,
      crewChipHidden: q('[data-chip="crew"]') ? q('[data-chip="crew"]').hidden : null,
      currentLoc: q('#at-hero-current-loc') ? {
        html: q('#at-hero-current-loc').outerHTML.slice(0, 700),
        name: (q('[data-bind="at-hero-current-loc-name"]') || {}).textContent,
        meta: (q('[data-bind="at-hero-current-loc-meta"]') || {}).textContent,
        next: (q('[data-bind="at-hero-current-loc-next"]') || {}).textContent,
        hidden: q('#at-hero-current-loc').hidden,
      } : null,
      wxCell: q('.ha-tel-cell.ha-tel-wx') ? q('.ha-tel-cell.ha-tel-wx').outerHTML.slice(0, 1600) : null,
      wxCellBox: m('.ha-tel-cell.ha-tel-wx'),
      routeCard: q('.br-card--route') ? q('.br-card--route').outerHTML.slice(0, 1200) : null,
      atInspector: q('#at-canvas-inspector-activetrip') ? q('#at-canvas-inspector-activetrip').outerHTML.slice(0, 900) : null,
      inspectorChildren: q('#at-canvas-inspector-activetrip')
        ? Array.prototype.map.call(q('#at-canvas-inspector-activetrip').children, (c) => c.className || c.tagName) : null,
    };
  });
  console.log('FACTS ' + JSON.stringify(facts, null, 1));

  // ── Item 8: the Route Map card vs the inspector's own route surface ──
  await page.evaluate(() => {
    document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    try { window.globalRightInspector.mountPanel('map'); } catch (e) { window.__mpErr2 = String(e); }
  });
  await page.waitForTimeout(2500);
  const dup = await page.evaluate(() => {
    const q = (s) => document.querySelector(s);
    const vis = (el) => {
      if (!el) return null;
      const cs = getComputedStyle(el);
      let n = el, hiddenByAncestor = false;
      while (n && n !== document.body) {
        const p = getComputedStyle(n);
        if (p.display === 'none' || p.visibility === 'hidden') { hiddenByAncestor = true; break; }
        n = n.parentNode;
      }
      return { display: cs.display, visibility: cs.visibility, h: Math.round(el.getBoundingClientRect().height), hiddenByAncestor };
    };
    const card = q('.br-card--route');
    const briefContent = q('#at-side-briefing-content');
    const brief = q('.at-side-briefing');
    const slot = q('#at-canvas-inspector-activetrip');
    const mapModal = q('#map-view-modal');
    return {
      mpErr: window.__mpErr2 || null,
      routeCardPresent: !!card,
      routeCardVisible: vis(card),
      routeCardText: card ? card.textContent.trim().slice(0, 80) : null,
      briefContentVisible: vis(briefContent),
      briefVisible: vis(brief),
      inspectorSlotKids: slot ? slot.querySelectorAll('*').length : null,
      inspectorSlotText: slot ? slot.textContent.trim().slice(0, 120) : null,
      mapModalVisible: mapModal ? !mapModal.classList.contains('hidden') : null,
      mapModalParent: mapModal && mapModal.parentNode ? (mapModal.parentNode.id || mapModal.parentNode.tagName) : null,
      mapHosts: Array.prototype.map.call(document.querySelectorAll('#map-inline-container'), (h) => {
        const r = h.getBoundingClientRect();
        return { w: Math.round(r.width), h: Math.round(r.height), inSide: !!h.closest('.at-side-briefing'), inInspector: !!h.closest('#shell-inspector'), hasModal: !!h.querySelector('#map-view-modal') };
      }),
    };
  });
  console.log('DUPLICATION ' + JSON.stringify(dup, null, 1));
  await page.screenshot({ path: path.join(ROOT, '.freebuff/todo-explore-at-map.png') });
  await page.screenshot({ path: path.join(ROOT, '.freebuff/todo-explore-at.png') });
  console.log('ERRORS ' + JSON.stringify(errors.slice(0, 6)));

  await browser.close();
  harness.kill();
})().catch((e) => { console.error(e); process.exit(1); });
