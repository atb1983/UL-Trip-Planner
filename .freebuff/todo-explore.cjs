'use strict';
/**
 * .freebuff/todo-explore.cjs — reproduce TODO items against the REAL built app.
 *
 * Records the #map-view-modal timeline (a sub-second flash is invisible to a
 * screenshot, so it is sampled by MutationObserver + rAF) for every entry point
 * that can boot the shared map from a picker, and dumps the markup of the pieces
 * the TODO file describes.
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4899;
const PHASE = process.argv[2] || 'a';

// Playwright's bundled headless shell may be absent in this checkout;
// fall back to the installed system Chrome/Edge (same as poi-e2e.cjs).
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

const INSTRUMENT = () => {
  window.__modalLog = [];
  // Trap the ONE thing that makes the modal visible while it is still a body
  // child (the fullscreen flash): classList.remove('hidden'). Re-installed on
  // every mutation because a fragment remount replaces the element.
  // Who touches the modal's class/style? Prototype-level so it cannot be
  // missed by element timing. The modal is the only element whose class is
  // exactly 'hidden' / '' AND gets 'hidden' toggled, so a stack is enough to
  // identify the caller.
  window.__mutLog = window.__mutLog || [];
  window.__fsStack = window.__fsStack || null;
  if (!window.__patched) {
    window.__patched = true;
    const short = (v) => String(v == null ? '' : v).slice(0, 40);
    const stackOf = () => String(new Error('x').stack).split('\n').slice(2, 6).join('  <<  ');
    const note = (op, detail) => {
      if (window.__mutLog.length > 60) return;
      window.__mutLog.push({ t: Math.round(performance.now()), op, detail, stack: stackOf() });
    };
    const proto = DOMTokenList.prototype;
    const origAdd = proto.add, origRemove = proto.remove;
    proto.add = function () {
      const a = Array.prototype.slice.call(arguments);
      if (a.indexOf('hidden') !== -1 && (this.value === '' || this.value === 'hidden')) {
        note('classList.add(hidden)', 'before=' + short(this.value));
      }
      return origAdd.apply(this, a);
    };
    proto.remove = function () {
      const a = Array.prototype.slice.call(arguments);
      if (a.indexOf('hidden') !== -1 && (this.value === '' || this.value === 'hidden')) {
        note('classList.remove(hidden)', 'before=' + short(this.value));
        if (!window.__fsStack) window.__fsStack = stackOf();
      }
      return origRemove.apply(this, a);
    };
    const origSet = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (name, value) {
      if (this && this.id === 'map-view-modal' && (name === 'class' || name === 'style')) {
        note('setAttribute ' + name, short(value));
      }
      return origSet.call(this, name, value);
    };
  }
  function sample(why) {
    const m = document.getElementById('map-view-modal');
    if (!m) { window.__modalLog.push({ t: Math.round(performance.now()), why, state: 'absent' }); return; }
    const r = m.getBoundingClientRect();
    const cs = getComputedStyle(m);
    const visible = !m.classList.contains('hidden') && cs.display !== 'none' && r.width > 0;
    window.__modalLog.push({
      t: Math.round(performance.now()),
      why,
      hidden: m.classList.contains('hidden'),
      parent: m.parentNode ? (m.parentNode.id || m.parentNode.tagName) : null,
      pos: cs.position,
      w: Math.round(r.width), h: Math.round(r.height),
      top: Math.round(r.top), left: Math.round(r.left),
      // A "fullscreen flash" = visible while still fixed to the viewport
      fullscreenVisible: visible && cs.position === 'fixed' && r.width > 800,
      stack: (visible && cs.position === 'fixed' && r.width > 800 && !window.__fsStack)
        ? (window.__fsStack = String(new Error('fullscreen-visible').stack).split('\n').slice(1, 9).join('\n'))
        : undefined,
    });
  }
  window.__sampleModal = sample;
  const obs = new MutationObserver(() => sample('m'));
  obs.observe(document.documentElement, {
    subtree: true, attributes: true, childList: true, attributeFilter: ['class', 'style'],
  });
  window.__modalObs = obs;
};

function summariseTimeline(log) {
  const fs = log.filter((s) => s.fullscreenVisible);
  const first = log.find((s) => s.parent && s.parent !== 'map-view-mount' && s.parent !== 'absent');
  return {
    samples: log.length,
    fullscreenVisibleFrames: fs.length,
    firstFullscreen: fs[0] || null,
    firstInlineSample: first || null,
  };
}

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  page.on('console', (m) => {
    if (m.type() === 'warning' || m.type() === 'error') {
      errors.push('[' + Math.round(Date.now() % 100000) + '] ' + m.type() + ': ' + m.text().slice(0, 220));
    }
  });

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });

  const dismissOverlays = () => page.evaluate(() => {
    document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
  });
  const rawLog = {};
  // Every boot request the picker makes goes through the shared preview boot
  // (and then the deep openMap interface). Recording both separates "the
  // picker never asked" from "the ask never landed".
  const installBootHook = () => page.evaluate(() => {
    window.__boots = window.__boots || [];
    const ml = window.mapLeaflet;
    if (!ml) return 'no mapLeaflet';
    ml.__hookTag = (ml.__hookTag || 0) + 1;
    if (ml.__hooked) return 'already hooked, tag=' + ml.__hookTag;
    ml.__hooked = true;
    const orig = ml.bootMapPreview;
    if (typeof orig !== 'function') return 'no bootMapPreview';
    ml.bootMapPreview = function (opts) {
      window.__boots.push({
        t: Math.round(performance.now()),
        hasContainer: !!(opts && opts.container),
        containerConnected: !!(opts && opts.container && opts.container.isConnected),
      });
      return orig.apply(this, arguments);
    };
    return 'hooked';
  });

  if (PHASE === 'a') {
    await page.evaluate(() => window.globalShellMode.set('designing'));
    await page.waitForSelector('#tripdesigner-view', { timeout: 30000 });
    await page.waitForTimeout(800);
    await dismissOverlays();
    await page.evaluate(INSTRUMENT);

    // ── Where-section markup + summary card ─────────────────────────
    const structure = await page.evaluate(() => {
      const canvas = document.getElementById('shell-canvas');
      const card = canvas.querySelector('.td-summary-card');
      return {
        summaryCardHtml: card ? card.outerHTML.slice(0, 1400) : null,
        summaryHeadHtml: card && card.querySelector('.td-insp-head') ? card.querySelector('.td-insp-head').outerHTML : null,
        inspectorPanels: Array.prototype.map.call(
          document.querySelectorAll('#shell-inspector .panel, #shell-inspector [data-panel]'),
          (el) => el.id || el.className
        ).slice(0, 10),
        hostCount: document.querySelectorAll('#map-inline-container').length,
      };
    });
    console.log('STRUCTURE', JSON.stringify(structure, null, 1));

    // ── 1. origin pill click ────────────────────────────────────────
    await page.evaluate(() => { window.__modalLog.length = 0; });
    await page.evaluate(() => document.getElementById('td-pill-origin').click());
    await page.waitForTimeout(1600);
    console.log('\n[PILL] ' + JSON.stringify(summariseTimeline(await page.evaluate(() => window.__modalLog)), null, 1));
    const after = await page.evaluate(() => {
      const prev = document.getElementById('td-loc-map-preview');
      const host = prev ? prev.querySelector('#map-inline-container') : null;
      return {
        prevVisible: prev ? prev.classList.contains('visible') : null,
        prevH: prev ? Math.round(prev.getBoundingClientRect().height) : null,
        hostInDrawer: host ? !!host.closest('#td-picker-panel') : null,
        hostH: host ? Math.round(host.getBoundingClientRect().height) : null,
        hostCount: document.querySelectorAll('#map-inline-container').length,
      };
    });
    console.log('[PILL] after', JSON.stringify(after));
    await page.screenshot({ path: path.join(ROOT, '.freebuff/todo-explore-designer.png') });

    // ── 1b. Close and REOPEN the same drawer, nothing else touched ──
    await page.evaluate(() => window.tdCloseLocationPicker());
    await page.waitForTimeout(700);
    await dismissOverlays();
    await page.evaluate(() => { window.__tdTrace = []; var w = document.getElementById('td-loc-map-preview'); if (w) w.__tag = 'live'; });
    await page.evaluate(() => document.getElementById('td-pill-origin').click());
    await page.waitForTimeout(1800);
    const reopen = await page.evaluate(() => {
      const wrap = document.getElementById('td-loc-map-preview');
      const d = document.getElementById('map-view-modal');
      return {
        trace: (window.__tdTrace || []).slice(-4),
        wrapHasHost: wrap ? !!wrap.querySelector('#map-inline-container') : null,
        modalInWrapper: (wrap && d) ? wrap.contains(d) : null,
        modalExists: !!d,
        label: (document.getElementById('td-loc-map-label') || {}).textContent,
      };
    });
    console.log('\n[REOPEN] ' + JSON.stringify(reopen, null, 1));

    // ── 2. Close the drawer, mount the inspector Map panel, repeat ───
    await page.evaluate(() => window.tdCloseLocationPicker());
    await page.waitForTimeout(600);
    await dismissOverlays();
    await page.evaluate(() => {
      try { window.globalRightInspector.mountPanel('map'); } catch (e) { window.__mpErr = String(e); }
    });
    await page.waitForTimeout(1500);
    const withMapPanel = await page.evaluate(() => ({
      mpErr: window.__mpErr || null,
      hostCount: document.querySelectorAll('#map-inline-container').length,
      hosts: Array.prototype.map.call(document.querySelectorAll('#map-inline-container'), (h) => {
        const r = h.getBoundingClientRect();
        return {
          w: Math.round(r.width), h: Math.round(r.height),
          display: getComputedStyle(h).display,
          inDrawer: !!h.closest('#td-picker-panel'),
          inInspector: !!h.closest('#shell-inspector'),
          modalHere: !!h.querySelector('#map-view-modal'),
        };
      }),
    }));
    console.log('\nWITH MAP PANEL', JSON.stringify(withMapPanel, null, 1));

    await page.evaluate(() => { window.__modalLog.length = 0; });
    await dismissOverlays();
    console.log('HOOK#2 ' + await installBootHook());
    await page.evaluate(() => { window.__tdTrace = []; document.getElementById('td-pill-origin').click(); });
    await page.waitForTimeout(1800);
    console.log('\n[PILL after map panel] ' + JSON.stringify(summariseTimeline(rawLog.pill2 = await page.evaluate(() => window.__modalLog)), null, 1));
    const after2 = await page.evaluate(() => {
      const prev = document.getElementById('td-loc-map-preview');
      const drawerHost = prev ? prev.querySelector('#map-inline-container') : null;
      const m = document.getElementById('map-view-modal');
      window.__diag = {
        modalExists: !!m,
        modalParentId: m && m.parentNode ? (m.parentNode.id || m.parentNode.tagName) : null,
        drawerHostKids: drawerHost ? drawerHost.querySelectorAll('*').length : null,
        boots: window.__boots,
        tdTrace: (window.__tdTrace || []).slice(-12),
        wrapperDiag: (() => {
          const wrap = document.getElementById('td-loc-map-preview');
          if (!wrap) return 'no wrapper';
          const host = document.querySelector('#map-inline-container');
          return {
            wrapHasHost: !!wrap.querySelector('#map-inline-container'),
            wrapKids: wrap.querySelectorAll('*').length,
            wrapDisplay: getComputedStyle(wrap).display,
            wrapVisible: wrap.classList.contains('visible'),
            wrapParent: wrap.parentNode ? (wrap.parentNode.id || wrap.parentNode.className) : null,
            hostIsDescendantOfWrap: host ? wrap.contains(host) : null,
            hostParentChain: (() => {
              const chain = [];
              let n = host;
              while (n && n !== document.body && chain.length < 8) { chain.push(n.id || n.className || n.tagName); n = n.parentNode; }
              return chain;
            })(),
            dupWrappers: document.querySelectorAll('[id="td-loc-map-preview"]').length,
          };
        })(),
        hookTag: window.mapLeaflet ? (window.mapLeaflet.__hookTag || 0) : -1,
        hookSurvived: !!(window.mapLeaflet && window.mapLeaflet.__hooked),
        previewLabel: (document.getElementById('td-loc-map-label') || {}).textContent,
        previewCoords: (document.getElementById('td-loc-map-coords') || {}).textContent,
        inputValue: (document.getElementById('td-loc-input') || {}).value,
        applyDisabled: (document.getElementById('td-loc-apply') || {}).disabled,
        allHosts: Array.prototype.map.call(document.querySelectorAll('#map-inline-container'), (h) => {
          const r = h.getBoundingClientRect();
          return {
            w: Math.round(r.width), h: Math.round(r.height),
            inDrawer: !!h.closest('#td-picker-panel'),
            inInspector: !!h.closest('#shell-inspector'),
            hasModal: !!h.querySelector('#map-view-modal'),
            kids: h.querySelectorAll('*').length,
          };
        }),
      };
      return {
        prevVisible: prev ? prev.classList.contains('visible') : null,
        drawerHostH: drawerHost ? Math.round(drawerHost.getBoundingClientRect().height) : null,
        modalParent: m && m.parentNode ? (m.parentNode.id || m.parentNode.tagName) : null,
        modalInDrawer: m ? !!m.closest('#td-picker-panel') : null,
        hostCount: document.querySelectorAll('#map-inline-container').length,
      };
    });
    console.log('[PILL after map panel] after', JSON.stringify(after2));
    await page.screenshot({ path: path.join(ROOT, '.freebuff/todo-explore-designer-mp.png') });

    // ── 3. Topbar location badge (the shell's Set Location entry point) ──
    await page.evaluate(() => window.tdCloseLocationPicker());
    await page.waitForTimeout(500);
    await dismissOverlays();
    await page.evaluate(() => { window.__modalLog.length = 0; });
    const badge = await page.evaluate(() => {
      const el = document.getElementById('topbar-location');
      if (!el) return { present: false, candidates: Array.prototype.map.call(document.querySelectorAll('#shell-topbar [id*="loc"]'), (n) => n.id) };
      el.click();
      return { present: true, text: el.textContent.trim().slice(0, 40) };
    });
    console.log('\nBADGE', JSON.stringify(badge));
    await page.waitForTimeout(2000);
    console.log('[BADGE] ' + JSON.stringify(summariseTimeline(rawLog.badge = await page.evaluate(() => window.__modalLog)), null, 1));
    const after3 = await page.evaluate(() => {
      const prev = document.getElementById('setloc-map-preview');
      const host = prev ? prev.querySelector('#map-inline-container') : null;
      const m = document.getElementById('map-view-modal');
      return {
        prevPresent: !!prev,
        prevVisible: prev ? prev.classList.contains('visible') : null,
        prevH: prev ? Math.round(prev.getBoundingClientRect().height) : null,
        hostParent: host && host.parentNode ? host.parentNode.id : null,
        modalParent: m && m.parentNode ? (m.parentNode.id || m.parentNode.tagName) : null,
        modalHidden: m ? m.classList.contains('hidden') : null,
        hostCount: document.querySelectorAll('#map-inline-container').length,
      };
    });
    console.log('[BADGE] after', JSON.stringify(after3, null, 1));
    await page.screenshot({ path: path.join(ROOT, '.freebuff/todo-explore-badge.png') });
  }    console.log('\nDIAG', JSON.stringify(await page.evaluate(() => window.__diag), null, 1));
    console.log('\nRAW PILL-AFTER-MP', JSON.stringify(rawLog.pill2, null, 1));
  console.log('\nRAW BADGE', JSON.stringify(rawLog.badge, null, 1));
  console.log('\nMUTATIONS\n' + JSON.stringify(await page.evaluate(() => window.__mutLog), null, 1));
  console.log('\nERRORS', JSON.stringify(errors.slice(0, 6), null, 1));

  await browser.close();
  harness.kill();
})().catch((e) => { console.error(e); process.exit(1); });
