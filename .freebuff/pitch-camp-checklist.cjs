'use strict';
/**
 * .freebuff/pitch-camp-checklist.cjs — what the Pitch widget's "Camp Checklist"
 * button actually does in the served app.
 *
 * User report: '<button class="pw-btn" id="pwBtnCampChecklist">🏕️ Camp
 * Checklist</button> shows nothing'.
 *
 * The modal is appended to <body> (#cc-modal-container) and styled by the
 * .cc-* rules that ship inside the widget's own <style> block, so this probe
 * mounts the REAL widget, clicks the REAL button and reads the container, its
 * geometry, the computed styles and any console/page error.
 *
 * Run: node .freebuff/pitch-camp-checklist.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4994;

async function launchAny() {
  const CACHED = '/Users/alex/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/'
    + 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  const tries = [];
  if (require('fs').existsSync(CACHED)) tries.push({ executablePath: CACHED });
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

const results = [];
function check(ok, label, detail) {
  results.push({ ok: !!ok, label });
  console.log((ok ? '  ok   ' : '  FAIL ') + label + (ok || detail === undefined ? '' : '  → ' + detail));
}

const MOUNT = `(function () {
  var host = document.getElementById('pcc-host');
  if (!host) {
    host = document.createElement('div');
    host.id = 'pcc-host';
    host.style.cssText = 'position:fixed;left:0;top:0;width:420px;z-index:1;background:#0b1220;';
    document.body.appendChild(host);
  }
  host.innerHTML = '';
  var slot = document.createElement('div');
  slot.id = 'pcc-slot';
  host.appendChild(slot);
  window.mountPitchWidget(slot);
  var btn = slot.querySelector('#pwBtnCampChecklist');
  return { btn: !!btn, len: slot.innerHTML.length, btnText: btn ? btn.textContent : null };
}())`;

const CLICK = `(function () {
  var slot = document.getElementById('pcc-slot');
  var btn = slot.querySelector('#pwBtnCampChecklist');
  if (!btn) return { error: 'no-button' };
  btn.click();
  var box = document.getElementById('cc-modal-container');
  if (!box) return { opened: false, bodyTail: document.body.lastElementChild ? document.body.lastElementChild.id : null };
  var backdrop = box.querySelector('#cc-modal-backdrop');
  var modal = box.querySelector('.cc-modal');
  var rows = box.querySelectorAll('.cc-row');
  var br = backdrop ? backdrop.getBoundingClientRect() : null;
  var mr = modal ? modal.getBoundingClientRect() : null;
  var cs = backdrop ? window.getComputedStyle(backdrop) : null;
  var centerEl = (function () {
    if (!mr) return null;
    var el = document.elementFromPoint(Math.round(mr.left + mr.width / 2), Math.round(mr.top + 20));
    return el ? (el.id || el.className || el.tagName) : null;
  }());
  return {
    opened: true,
    inBody: box.parentNode === document.body,
    backdropRules: !!document.querySelector('style'),
    display: cs ? cs.display : null,
    position: cs ? cs.position : null,
    zIndex: cs ? cs.zIndex : null,
    background: cs ? cs.backgroundColor : null,
    backdropBox: br ? [Math.round(br.width), Math.round(br.height)] : null,
    modalBox: mr ? [Math.round(mr.width), Math.round(mr.height), Math.round(mr.top)] : null,
    rows: rows.length,
    centerElAtModal: centerEl,
    visible: !!(mr && mr.width > 0 && mr.height > 0),
  };
}())`;

/** Phase 2: the same button in the REAL Active Trip canvas. */
const MOUNT_AT = `(function () {
  if (window.WidgetRegistry && window.WidgetRegistry._pluginUnavailable) {
    window.WidgetRegistry._pluginUnavailable = function () { return false; };
  }
  var ls = window.localStorage;
  ls.setItem('td_shell_designer_draft', JSON.stringify({
    tripName: 'Madrid Ridge Walk', name: 'Madrid Ridge Walk', activity: 'hike',
    intensity: 'Moderate', durationDays: 2, origin: 'malagon', originLat: 39.17, originLon: -3.93,
    destination: 'madrid', destinationLat: 40.42, destinationLon: -3.70,
  }));
  ls.setItem('td_active_trip_confirm_state', JSON.stringify({
    weatherConfirmed: true, packedComplete: true, hazardsAcknowledged: true, tripState: 'active',
  }));
  // Phase 1's host (and its widget) is out of the way — the AT renders into
  // the shell canvas, and a second copy of the button id would make
  // querySelector report on the wrong one.
  var prevHost = document.getElementById('pcc-host');
  if (prevHost) prevHost.remove();
  var loader = document.getElementById('loader');
  if (loader) { loader.classList.add('hidden'); loader.style.display = 'none'; }
  var canvas = document.getElementById('shell-canvas') || document.body;
  canvas.innerHTML = '';
  try { window.globalMountActiveTripView(canvas, {}); } catch (e) { return { error: String(e && e.message) }; }
  var slot = document.getElementById('slot-pitch-at');
  if (slot && typeof window.mountPitchWidget === 'function' && !slot.querySelector('#pwBtnCampChecklist')) {
    // The AT mounts its own card there; if the plugin gate kept it out, mount
    // the card directly so the button under test exists.
    try { window.mountPitchWidget(slot, { compact: true }); } catch (e) { return { error: String(e && e.message) }; }
  }
  // The step's secondary grid can be display:none, which makes a REAL click
  // impossible; a visible copy inside the AT canvas (same widget, same
  // document) is what lets the trusted-click half be measured.
  var visHost = document.createElement('div');
  visHost.id = 'pcc-at-visible';
  visHost.style.cssText = 'width:420px;margin:12px;';
  canvas.appendChild(visHost);
  try { window.mountPitchWidget(visHost, {}); } catch (e) { return { error: String(e && e.message) }; }
  var btn = document.querySelector('#pwBtnCampChecklist');
  var dup = document.querySelectorAll('#pwBtnCampChecklist').length;
  return { slot: !!slot, btn: !!btn, dupIds: dup, btnInSlot: !!(slot && btn && slot.contains(btn)), canvas: !!document.getElementById('shell-canvas') };
}())`;

/** Does a normal AT state sync re-render the slot the modal's CSS lives in? */
const RESYNC = `(function () {
  var slot = document.getElementById('slot-pitch-at');
  var before = document.querySelector('#pwBtnCampChecklist');
  if (before) before.__marker = 'before';
  if (typeof window.globalUpdateTripUI === 'function') window.globalUpdateTripUI();
  var after = document.querySelector('#pwBtnCampChecklist');
  var modal = document.getElementById('cc-modal-container');
  var backdrop = modal ? modal.querySelector('#cc-modal-backdrop') : null;
  var cs = backdrop ? window.getComputedStyle(backdrop) : null;
  var styles = document.querySelectorAll('style');
  var ccStyleTags = 0;
  for (var i = 0; i < styles.length; i++) {
    if (String(styles[i].textContent || '').indexOf('.cc-modal-backdrop') !== -1) ccStyleTags++;
  }
  return {
    slotSameChildren: slot ? slot.children.length : null,
    buttonReplaced: !!before && before !== after,
    buttonStillThere: !!after,
    modal: !!modal,
    overflowY: cs ? cs.position : null,
    display: cs ? cs.display : null,
    ccStyleTags: ccStyleTags,
  };
}())`;

const CLICK_AT = `(function () {
  var btn = document.querySelector('#pwBtnCampChecklist');
  if (!btn) return { error: 'no-button' };
  btn.click();
  var boxes = document.querySelectorAll('#cc-modal-container');
  var box = boxes.length ? boxes[boxes.length - 1] : null;
  if (!box) return { opened: false };
  var modal = box.querySelector('.cc-modal');
  var mr = modal ? modal.getBoundingClientRect() : null;
  var hit = mr ? document.elementFromPoint(Math.round(mr.left + mr.width / 2), Math.round(mr.top + 20)) : null;
  var hitDescr = hit ? (hit.id || hit.className || hit.tagName) : null;
  // Who else claims that point: walk the stack at the modal's center.
  var stack = [];
  if (mr) {
    var x = Math.round(mr.left + mr.width / 2), y = Math.round(mr.top + 20);
    var el = document.elementFromPoint(x, y);
    while (el && stack.length < 8) {
      stack.push((el.id || el.className || el.tagName) + '@z' + window.getComputedStyle(el).zIndex);
      el = el.parentElement;
    }
  }
  return { opened: true, containers: boxes.length, modalBox: mr ? [Math.round(mr.width), Math.round(mr.height)] : null,
           hit: hitDescr, stack: stack, inModal: !!(hit && box.contains(hit)) };
}())`;

(async () => {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  const logs = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message)));
  page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text().slice(0, 240)); });
  try {
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window.mountPitchWidget), { timeout: 30000 });
    await page.evaluate(() => {
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });
    const mounted = await page.evaluate(MOUNT);
    console.log('  mounted:', JSON.stringify(mounted));
    check(mounted.btn === true, 'the Pitch widget paints the Camp Checklist button', JSON.stringify(mounted));

    // The boot loader (z-index 10000) sits above any body-appended modal while
    // it is still up; it is not this probe's subject.
    await page.evaluate(() => {
      const l = document.getElementById('loader');
      if (l) { l.classList.add('hidden'); l.style.display = 'none'; }
    });
    const clicked = await page.evaluate(CLICK);
    console.log('  clicked:', JSON.stringify(clicked));
    check(clicked.opened === true, 'clicking it appends #cc-modal-container to the body', JSON.stringify(clicked));
    if (clicked.opened) {
      check(clicked.visible === true, 'the modal has a real box', JSON.stringify(clicked.modalBox));
      // The dialog lives in the widget-owned band: ABOVE the full-screen loader
      // (10000) and every legacy sheet/menu, and BELOW the shared-modal stack
      // (100040+) so a system dialog the user opens afterwards still wins.
      const z = Number(clicked.zIndex);
      check(clicked.position === 'fixed' && z > 10000 && z < 100040,
        'its backdrop is a fixed overlay above the loader, below the shared-modal stack ('
          + clicked.position + ' z ' + clicked.zIndex + ')');
      check(clicked.rows > 0, 'and it lists the checklist rows', String(clicked.rows));
      const at = String(clicked.centerElAtModal || '');
      check(/cc-/.test(at), 'the modal — not the shell — is what the pointer hits', at);
    }
    console.log('  console errors:', JSON.stringify(logs.slice(0, 3)));
    check(errors.length === 0, 'no page errors', JSON.stringify(errors.slice(0, 3)));

    // ── Phase 2: the same button in the REAL Active Trip canvas ──
    await page.evaluate(() => {
      var box = document.getElementById('cc-modal-container');
      if (box) box.remove();
    });
    const at = await page.evaluate(MOUNT_AT);
    console.log('  at mount:', JSON.stringify(at));
    check(at.btn === true, 'the Active Trip canvas paints the Camp Checklist button', JSON.stringify(at));
    // A REAL (trusted) mouse click, not a synthetic .click(): a handler that
    // gates on isTrusted, or any document-level dismissal reacting to a real
    // interaction, would only show up here.
    const vis = await page.evaluate(`(function () {
      var btn = document.querySelector('#slot-pitch-at #pwBtnCampChecklist');
      if (!btn) return { error: 'no-button' };
      var chain = [];
      var n = btn;
      while (n && n.nodeType === 1 && chain.length < 12) {
        var cs = window.getComputedStyle(n);
        var r = n.getBoundingClientRect();
        chain.push(((n.className || n.tagName) + '').slice(0, 34)
          + ' display=' + cs.display + ' vis=' + cs.visibility + ' opacity=' + cs.opacity
          + ' box=' + Math.round(r.width) + 'x' + Math.round(r.height)
          + ' hidden=' + (n.hidden === true));
        n = n.parentElement;
      }
      return { chain: chain, rect: (function () { var r = btn.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), Math.round(r.top)]; }()) };
    }())`);
    console.log('  AT button visibility:');
    (vis.chain || []).forEach((l) => console.log('    ' + l));
    // Expand the AT card if its body is hidden (the button ships in the body).
    await page.evaluate(`(function () {
      var btn = document.querySelector('#slot-pitch-at #pwBtnCampChecklist');
      if (!btn) return false;
      if (btn.getBoundingClientRect().height > 0) return true;
      var slot = document.getElementById('slot-pitch-at');
      var t = slot && slot.querySelector('.br-card-toggle, [data-widget-toggle], .widget-toggle, .wam-trigger');
      if (window.WidgetRegistry && window.WidgetRegistry.setWidgetState && slot) {
        try { window.WidgetRegistry.setWidgetState(slot, 'expanded'); } catch (e) {}
      }
      return { toggle: !!t };
    }())`).then((r) => console.log('  expand attempt:', JSON.stringify(r)));
    await page.waitForTimeout(200);
    // The AT lands the pitch card in a step's secondary grid (display:none on
    // this mount), so a real click can only happen when the button has a box;
    // otherwise drive the handler directly and say so.
    const box = await page.evaluate(`(function () {
      var b = document.querySelector('#pcc-at-visible #pwBtnCampChecklist');
      if (!b) return null;
      var r = b.getBoundingClientRect();
      return [Math.round(r.width), Math.round(r.height)];
    }())`);
    // The harness boots with the API-contract server-error modal OPEN (no
    // backend); it is a z-index 100040+ overlay that swallows pointer events
    // everywhere. Clear it so a REAL click can reach the button, and say what
    // the modal's own layer did while it was up.
    const blocked = await page.evaluate(`(function () {
      var ovs = document.querySelectorAll('.shared-modal-overlay, #loader');
      var out = [];
      for (var i = 0; i < ovs.length; i++) {
        var cs = window.getComputedStyle(ovs[i]);
        if (ovs[i].hidden || cs.display === 'none' || cs.opacity === '0') continue;
        out.push((ovs[i].id || ovs[i].className) + ' z=' + cs.zIndex);
      }
      for (var j = 0; j < ovs.length; j++) ovs[j].remove();
      return out;
    }())`);
    console.log('  overlays cleared:', JSON.stringify(blocked));
    const clickable = !!(box && box[0] > 0 && box[1] > 0);
    console.log('  AT button box:', JSON.stringify(box), 'clickable:', clickable);
    if (clickable) {
      await page.locator('#pcc-at-visible #pwBtnCampChecklist').first().click({ timeout: 8000 });
    } else {
      await page.evaluate(`(function () {
        var b = document.querySelector('#pcc-at-visible #pwBtnCampChecklist')
          || document.querySelector('#slot-pitch-at #pwBtnCampChecklist');
        if (b) b.click();
      }())`);
    }
    await page.waitForTimeout(150);
    const atClick = await page.evaluate(CLICK_AT);
    console.log('  at click:', JSON.stringify(atClick));
    check(atClick.opened === true,
      'clicking it in the AT appends the modal (' + (clickable ? 'real click' : 'synthetic — the card is in a display:none secondary grid here') + ')',
      JSON.stringify(atClick));
    if (atClick.opened) {
      check(atClick.inModal === true,
        'and the modal is what the pointer hits (not an overlay above it)', JSON.stringify(atClick.hit));
    }
    console.log('  stack at modal center:', JSON.stringify(atClick.stack));

    // Does the modal survive the AT's own state sync (the CSS it needs ships
    // inside the widget slot, which a re-render clears)?
    const resync = await page.evaluate(RESYNC);
    console.log('  after globalUpdateTripUI:', JSON.stringify(resync));
    check(resync.modal === true && resync.overflowY === 'fixed' && resync.display === 'flex',
      'the open modal keeps its overlay styles across a state sync',
      JSON.stringify(resync));

    // ── Phase 3: the FULL panel's own Camp Checklist CTA, on a clean page ──
    // PitchFullWidget renders the same #cc-modal-backdrop markup but ships no
    // .cc-* rules of its own; if nothing mounted the compact PitchWidget, the
    // ".cc" stylesheet is not in the document at all.
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window.mountPitchFull), { timeout: 30000 });
    const full = await page.evaluate(`(function () {
      document.querySelectorAll('#cc-modal-container').forEach(function (n) { n.remove(); });
      var home = document.createElement('div');
      home.id = 'pcc-full-host';
      home.style.cssText = 'position:fixed;left:0;top:0;width:900px;z-index:1;background:#0b1220;';
      document.body.appendChild(home);
      window.mountPitchFull(home, {});
      var cta = home.querySelector('[data-pg-camp-checklist]');
      return { cta: !!cta, ctaText: cta ? cta.textContent.replace(/\\s+/g, ' ').trim() : null,
               leftoverWidgetStyles: document.querySelectorAll('style').length };
    }())`);
    console.log('  full panel:', JSON.stringify(full));
    check(full.cta === true, 'the full panel paints its Camp Checklist CTA', JSON.stringify(full));
    const fullClick = await page.evaluate(`(function () {
      var cta = document.querySelector('#pcc-full-host [data-pg-camp-checklist]');
      if (!cta) return { error: 'no-cta' };
      cta.click();
      var box = document.getElementById('cc-modal-container');
      if (!box) return { opened: false };
      var backdrop = box.querySelector('#cc-modal-backdrop');
      var cs = backdrop ? window.getComputedStyle(backdrop) : null;
      var r = backdrop ? backdrop.getBoundingClientRect() : null;
      return { opened: true, position: cs ? cs.position : null, display: cs ? cs.display : null,
               zIndex: cs ? cs.zIndex : null, box: r ? [Math.round(r.width), Math.round(r.height)] : null };
    }())`);
    console.log('  full-panel modal:', JSON.stringify(fullClick));
    check(fullClick.position === 'fixed' && fullClick.display === 'flex',
      'and its modal is a styled, fixed overlay (CSS reachable from the panel alone)',
      JSON.stringify(fullClick));
  } finally {
    await browser.close();
    try { child.kill(); } catch (_) {}
  }
  const failed = results.filter((r) => !r.ok);
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
  process.exit(failed.length ? 1 : 0);
})();
