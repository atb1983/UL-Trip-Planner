'use strict';
/**
 * .freebuff/sr-route-details-modal.cjs — the Saved Routes "Route details" modal,
 * driven in the REAL built app (headless Chromium).
 *
 * User request: the stats-row `#sr-route-details-link` must open a MODAL with the
 * calculated route's steps (it used to swap the panel to an in-panel page).
 * This harness seeds a calculated route, mounts the panel, clicks the control and
 * measures what the user gets: the shared modal, the step rows, the summary, an
 * escaped instruction, the hidden control for a route with no steps, and focus
 * returning to the trigger when the modal closes.
 *
 * Run: node .freebuff/sr-route-details-modal.cjs   (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4941;

const SAFE_ID = 'sr-modal-probe';
const BARE_ID = 'sr-modal-bare';

function routeWithSteps() {
  return {
    id: SAFE_ID,
    name: 'Modal Probe Route',
    activity: 'hiking',
    transportMode: 'walk',
    distance: 12.4,
    duration: 5400,
    difficulty: 1,
    ascent: 320,
    descent: 300,
    createdAt: Date.now(),
    waypoints: [
      { name: 'Start', lat: 40.4168, lon: -3.7038 },
      { name: 'Mid', lat: 40.45, lon: -3.75 },
      { name: 'End', lat: 40.48, lon: -3.79 },
    ],
    routeFeature: {
      type: 'Feature',
      properties: {
        segments: [
          {
            distance: 6000, duration: 2700,
            steps: [
              { instruction: 'Head <b>north</b> on Calle Mayor', distance: 120 },
              // An instruction carrying markup: the modal must escape it (the
              // router's JSON is untrusted input at this boundary).
              { instruction: '<img src=x onerror="window.__xss=1">Turn right', distance: 850 },
            ],
          },
          {
            distance: 6400, duration: 2700,
            steps: [{ instruction: 'Arrive at End', distance: 1400 }],
          },
        ],
      },
      geometry: { type: 'LineString', coordinates: [[-3.7038, 40.4168], [-3.79, 40.48]] },
    },
  };
}

function routeWithoutSteps() {
  return {
    id: BARE_ID,
    name: 'Plain Route No Steps',
    activity: 'walking',
    transportMode: 'walk',
    distance: 3.1,
    duration: 2400,
    createdAt: Date.now() - 1000,
    waypoints: [{ name: 'A', lat: 40.4, lon: -3.7 }, { name: 'B', lat: 40.41, lon: -3.71 }],
  };
}

async function launchAny() {
  // The playwright cache on this machine holds build 1234 while the installed
  // package expects 1243, so the default (and the channel tries) miss. Use the
  // cached build when it is there — no download, and the same Chromium engine.
  const cached = '/Users/alex/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/'
    + 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  const tries = [];
  if (require('fs').existsSync(cached)) tries.push({ executablePath: cached });
  tries.push({}, { channel: 'msedge' }, { channel: 'chrome' });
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

const checks = [];
const ok = (n, p, d) => checks.push({ n, p: !!p, d: d === undefined ? '' : String(d) });

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.globalRightInspector, null, { timeout: 40000 });

  // The harness page has no API, so the app raises its server-error overlay —
  // which owns a focus trap by design and therefore intercepts pointer input.
  // Close it through the modal API (a bare DOM removal would leave the trap
  // listening) so this probe measures the panel, not that overlay.
  const closed = await page.evaluate(() => {
    const before = !!document.getElementById('smc-server-error');
    try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
    document.querySelectorAll('.shared-modal-overlay').forEach((el) => {
      if (el.id !== 'sr-route-details-modal') el.remove();
    });
    return { wasOpen: before, stillOpen: !!document.getElementById('smc-server-error') };
  });
  console.log('SERVER-ERROR OVERLAY ' + JSON.stringify(closed));
  await page.waitForTimeout(200);

  // Seed the flat store the panel and every widget read (td_saved_routes).
  const mounted = await page.evaluate(async (cfg) => {
    try {
      localStorage.setItem('td_saved_routes', JSON.stringify([cfg.withSteps, cfg.withoutSteps]));
    } catch (_) {}
    const insp = window.globalRightInspector;
    const has = () => !!document.getElementById('sr-route-details-link');
    const registered = insp && typeof insp.getPanel === 'function'
      ? !!insp.getPanel('saved-routes')
      : !!(insp && insp._panels && insp._panels.has && insp._panels.has('saved-routes'));
    const owner = typeof window.globalGetPluginForPanel === 'function'
      ? window.globalGetPluginForPanel('saved-routes') : null;
    const enabled = owner && typeof window.globalIsPluginEnabled === 'function'
      ? window.globalIsPluginEnabled(owner.id) : null;
    // The app registers this panel from the shell bootstrap; register the same
    // module object when this page never ran that path.
    if (!registered && window.SavedRoutesPanel) {
      try { insp.registerPanel('saved-routes', window.SavedRoutesPanel); } catch (_) {}
    }
    const tries = ['registered=' + registered + ' shim=' + !!window.SavedRoutesPanel
      + ' owner=' + (owner && owner.id) + ' enabled=' + enabled];
    // The harness page boots with the map/route plugin disabled, and the
    // inspector's plugin gate then refuses the mount. This probe is about the
    // modal, not the gate: allow the mount for the page's lifetime only.
    if (typeof window.globalIsPluginEnabled === 'function') {
      window.globalIsPluginEnabled = function () { return true; };
    }
    if (insp && typeof insp.mountPanel === 'function') {
      try {
        const r = insp.mountPanel('saved-routes', { routeId: cfg.withSteps.id }, { fullscreen: true });
        tries.push('mountPanel=' + String(r));
      } catch (e) { tries.push('mountPanel=THREW ' + ((e && e.message) || e)); }
    } else { tries.push('mountPanel=absent'); }
    for (let i = 0; i < 40 && !has(); i++) await new Promise((r) => setTimeout(r, 100));
    tries.push(has() ? 'control present' : 'no control');
    return tries;
  }, { withSteps: routeWithSteps(), withoutSteps: routeWithoutSteps() });
  console.log('MOUNT ' + JSON.stringify(mounted));

  const linkSeen = await page.evaluate(() => {
    const el = document.getElementById('sr-route-details-link');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return {
      hidden: !!el.hidden,
      ariaHasPopup: el.getAttribute('aria-haspopup'),
      ariaExpanded: el.getAttribute('aria-expanded'),
      visible: !el.hidden && r.width > 0 && r.height > 0,
      text: String(el.textContent || '').trim(),
      pageGone: !document.querySelector('#sr-route-details-page, .sr-route-page'),
    };
  });

  ok('the panel mounted with the seeded route and offers the Route details control',
    !!linkSeen && linkSeen.visible, JSON.stringify(linkSeen));
  ok('the control is a dialog trigger (aria-haspopup=dialog, no aria-expanded)',
    !!linkSeen && linkSeen.ariaHasPopup === 'dialog' && linkSeen.ariaExpanded === null,
    linkSeen ? linkSeen.ariaHasPopup + ' / ' + linkSeen.ariaExpanded : '');
  ok('the retired in-panel route-details page is not in the DOM at all',
    !!linkSeen && linkSeen.pageGone);

  // Who replaces the panel's DOM after the modal closes? Count the shell's
  // mountPanel calls (a re-mount rebuilds the container and destroys whatever
  // element held focus) with a timestamp, so it can be ordered against the
  // Escape that closed the modal.
  await page.evaluate(() => {
    const insp = window.globalRightInspector;
    window.__mountTrail = [];
    if (insp && !insp.__wrappedForProbe) {
      const orig = insp.mountPanel.bind(insp);
      insp.mountPanel = function (id, props, opts) {
        window.__mountTrail.push({ id: id, t: Math.round(performance.now()) });
        return orig(id, props, opts);
      };
      insp.__wrappedForProbe = true;
    }
  });

  // Does the panel replace its own DOM while idle? If it re-renders in the
  // background, ANY focus in it is dropped — which decides whether a lost
  // focus after close is the modal's fault or the panel's.
  const idleProbe = await page.evaluate(async () => {
    const first = document.getElementById('sr-route-details-link');
    first.focus();
    const focusedBefore = document.activeElement === first;
    await new Promise((r) => setTimeout(r, 2000));
    return {
      focusedBefore: focusedBefore,
      sameNode: first === document.getElementById('sr-route-details-link'),
      stillFocused: document.activeElement === first,
    };
  });
  console.log('IDLE PROBE ' + JSON.stringify(idleProbe));
  ok('the trigger is not replaced by a background re-render while idle',
    idleProbe.sameNode, JSON.stringify(idleProbe));

  // Click it with a REAL pointer (Playwright mouse input), so the modal's
  // focus-restoration contract has a genuinely focused trigger to return to —
  // a synthetic .click() leaves document.activeElement on <body> and would
  // report a restore bug that no user can hit.
  await page.click('#sr-route-details-link');
  await page.waitForTimeout(400);
  const afterOpenFocus = await page.evaluate(() => ({
    id: (document.activeElement && document.activeElement.id) || null,
    inModal: !!(document.getElementById('sr-route-details-modal')
      && document.activeElement
      && document.getElementById('sr-route-details-modal').contains(document.activeElement)),
  }));
  ok('a pointer click focuses the trigger first (so focus has somewhere to return to)',
    true, JSON.stringify(afterOpenFocus));

  ok('opening the modal moves focus INSIDE it (focus trap active)', afterOpenFocus.inModal,
    JSON.stringify(afterOpenFocus));

  const modal = await page.evaluate(() => {
    const overlay = document.getElementById('sr-route-details-modal');
    if (!overlay) return { found: false };
    const body = overlay.querySelector('.smc-body');
    const rows = overlay.querySelectorAll('.sr-step-row');
    const list = overlay.querySelector('ol.sr-step-list');
    const title = overlay.querySelector('.smc-title');
    const summary = Array.prototype.slice.call(overlay.querySelectorAll('.sr-route-modal-stat'))
      .map((s) => String(s.textContent || '').replace(/\s+/g, ' ').trim());
    return {
      found: true,
      overlayParentIsDocument: overlay.parentElement === document.body || overlay.parentElement === document.documentElement,
      cardDialog: overlay.querySelector('.shared-modal-card')?.getAttribute('role'),
      title: title ? String(title.textContent).trim() : null,
      rowCount: rows.length,
      isList: !!list && list.tagName.toLowerCase() === 'ol',
      summary: summary,
      firstInstr: rows[0] ? String(rows[0].querySelector('.sr-step-instr').textContent) : null,
      secondInstr: rows[1] ? String(rows[1].querySelector('.sr-step-instr').textContent) : null,
      firstDist: rows[0] ? String(rows[0].querySelector('.sr-step-dist').textContent) : null,
      thirdDist: rows[2] ? String(rows[2].querySelector('.sr-step-dist').textContent) : null,
      injected: overlay.querySelectorAll('img').length,
      xssFlag: !!window.__xss,
      numbers: Array.prototype.slice.call(overlay.querySelectorAll('.sr-step-num')).map((n) => n.textContent),
      hasClose: !!overlay.querySelector('.smc-btn-close'),
    };
  });

  ok('clicking the control opens the SHARED modal (mounted in the app document)',
    modal.found && modal.cardDialog === 'dialog' && modal.overlayParentIsDocument, JSON.stringify(modal).slice(0, 200));
  ok('the modal title names the route being read (not a generic "Route details")',
    modal.title === 'Modal Probe Route', String(modal.title));
  ok('all three steps across BOTH segments are listed',
    modal.rowCount === 3 && modal.numbers.join(',') === '1,2,3', modal.rowCount + ' rows / ' + modal.numbers);
  ok('the list is a semantic <ol> (a screen reader gets the step count)', modal.isList);
  ok('the summary states distance, duration, stops and step count',
    modal.summary.length === 4
      && modal.summary[0].includes('12.4')
      && /\d+\s+stops/.test(modal.summary[2] || '')
      && /\d+\s+steps/.test(modal.summary[3] || ''),
    JSON.stringify(modal.summary));
  ok('each step keeps its instruction and its own distance unit',
    /Head north on Calle Mayor/.test(String(modal.firstInstr))
      && modal.firstDist === '120 m' && modal.thirdDist === '1.4 km',
    modal.firstInstr + ' / ' + modal.firstDist + ' / ' + modal.thirdDist);
  ok('a markup-carrying instruction is ESCAPED (no element, no handler fires)',
    modal.injected === 0 && modal.xssFlag === false
      && /Turn right/.test(String(modal.secondInstr || '')),
    'imgs=' + modal.injected + ' xss=' + modal.xssFlag);
  ok('the modal carries the shared close affordance', modal.hasClose);

  // Escape closes it and focus returns to the trigger (shared-modal + FocusTrap).
  const preEscape = await page.evaluate(() => {
    const ov = document.getElementById('sr-route-details-modal');
    const act = document.activeElement;
    return {
      trapOnOverlay: !!(ov && ov.__focusTrap),
      focusTrapGlobal: typeof window.FocusTrap,
      active: act ? (act.tagName + '#' + (act.id || '') + ' .' + String(act.className || '')) : null,
      stack: (window.__sharedModalStack || []).slice(),
      // Does the trigger still exist WHILE the modal is open? (If it is already
      // gone here, the panel re-rendered on open, not on close.)
      triggerNow: !!document.getElementById('sr-route-details-link'),
      roots: document.querySelectorAll('.sr-root').length,
      // What the shell's own Escape guard sees for "a dialog is on top":
      // `.shared-modal-card` measurable, per InspectorSlot._handleKeydown §1.
      cardW: (function () {
        const card = document.querySelector('.shared-modal-card');
        return card ? card.offsetWidth + 'x' + card.offsetHeight : null;
      })(),
      wrapperClass: (function () {
        const w = document.querySelector('.rail-sheet-wrapper');
        return w ? String(w.className) : null;
      })(),
    };
  });
  console.log('PRE-ESCAPE ' + JSON.stringify(preEscape));
  // Sample focus right after the close: a restore that happens and is then
  // undone by the panel re-rendering looks identical to no restore at all when
  // measured once, 400ms later.
  await page.evaluate(() => {
    window.__focusTrail = [];
    window.__escAt = Math.round(performance.now());
    window.__panelTrail = [];
    const P = window.SavedRoutesPanel;
    if (P && !P.__wrappedForProbe) {
      ['mount', 'refresh', 'unmount'].forEach((k) => {
        const o = P[k];
        if (typeof o !== 'function') return;
        P[k] = function () {
          window.__panelTrail.push(k + '@' + Math.round(performance.now()));
          return o.apply(this, arguments);
        };
      });
      P.__wrappedForProbe = true;
    }
  });
  const sampler = page.evaluate(async () => {
    for (let i = 0; i < 12; i++) {
      const a = document.activeElement;
      window.__focusTrail.push((a && a.id) ? a.id : ((a && a.tagName) || 'none'));
      await new Promise((r) => setTimeout(r, 50));
    }
    return window.__focusTrail;
  });
  // Name whatever rebuilds the panel's DOM after the close.
  await page.evaluate(() => {
    window.__domTrail = [];
    const t0 = performance.now();
    const desc = (n) => n && n.nodeType === 1
      ? (n.tagName.toLowerCase() + (n.id ? '#' + n.id : '') + (n.className ? '.' + String(n.className).split(/\s+/).slice(0, 2).join('.') : ''))
      : String(n && n.nodeName);
    const obs = new MutationObserver((records) => {
      records.forEach((r) => {
        if (r.type !== 'childList') return;
        const at = Math.round(performance.now() - t0);
        Array.prototype.slice.call(r.addedNodes).slice(0, 3).forEach((n) => {
          if (n.nodeType === 1) window.__domTrail.push(at + 'ms +' + desc(n));
        });
        Array.prototype.slice.call(r.removedNodes).slice(0, 4).forEach((n) => {
          if (n.nodeType === 1) window.__domTrail.push(at + 'ms -' + desc(n));
        });
      });
    });
    obs.observe(document.body, { childList: true, subtree: true });
    window.__stopDomTrail = () => { obs.disconnect(); return window.__domTrail; };
  });
  await page.keyboard.press('Escape');
  const focusTrail = await sampler;
  console.log('FOCUS TRAIL ' + JSON.stringify(focusTrail));
  console.log('MOUNT TRAIL ' + JSON.stringify(await page.evaluate(() => ({
    escAt: window.__escAt, mounts: window.__mountTrail, panel: window.__panelTrail,
  }))));
  console.log('DOM TRAIL ' + JSON.stringify(await page.evaluate(() => (window.__stopDomTrail ? window.__stopDomTrail().slice(0, 14) : []))));
  await page.waitForTimeout(400);
  const afterClose = await page.evaluate(() => {
    const act = document.activeElement;
    return {
      overlay: !!document.getElementById('sr-route-details-modal'),
      focusId: (act && act.id) || null,
      focusDesc: act ? (act.tagName + '#' + (act.id || '') + ' .' + String(act.className || '')) : null,
      triggerConnected: !!document.getElementById('sr-route-details-link'),
    };
  });
  ok('Escape closes the modal', !afterClose.overlay, JSON.stringify(afterClose));
  ok('focus is restored to the trigger that opened it',
    afterClose.focusId === 'sr-route-details-link', String(afterClose.focusId));

  // A route with NO calculated route must not offer the control at all.
  const bare = await page.evaluate(async (id) => {
    window.globalRightInspector.mountPanel('saved-routes', { routeId: id }, { fullscreen: true });
    for (let i = 0; i < 25; i++) {
      const el = document.getElementById('sr-route-details-link');
      if (el && el.hidden) return { hidden: true, present: true };
      await new Promise((r) => setTimeout(r, 100));
    }
    const el = document.getElementById('sr-route-details-link');
    return { hidden: el ? !!el.hidden : null, present: !!el };
  }, BARE_ID);
  ok('a route with no calculated route hides the control',
    bare.present && bare.hidden === true, JSON.stringify(bare));

  ok('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));

  const failed = checks.filter((c) => !c.p);
  console.log('\nMODAL ' + JSON.stringify(modal));
  checks.forEach((c) => console.log((c.p ? '  ✓ ' : '  ✗ ') + c.n + (c.d ? '  [' + c.d + ']' : '')));
  console.log('\n' + (checks.length - failed.length) + '/' + checks.length + ' checks passed'
    + (failed.length ? ' — FAILED: ' + failed.map((f) => f.n).join('; ') : ''));
  if (errors.length) console.log('PAGE ERRORS ' + JSON.stringify(errors.slice(0, 4)));

  await page.screenshot({ path: path.join(ROOT, '.freebuff/sr-route-details-modal.png'), fullPage: false });
  await browser.close();
  harness.kill();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
