'use strict';
/**
 * .freebuff/pitch-camp-click-trace.cjs — WHY a real click on the Active Trip
 * canvas's Camp Checklist button does nothing.
 *
 * User report (Active Trip canvas, symptom: "nothing happens at all" — no
 * dialog, no toast). The two probes that came before this one BOTH pass, and
 * both of them remove the boot overlays first:
 *   - .freebuff/pitch-camp-checklist.cjs removes every `.shared-modal-overlay`
 *     and `#loader` before clicking ("the harness boots with the API-contract
 *     server-error modal OPEN … a z-index 100040+ overlay that swallows pointer
 *     events everywhere"), and its real click happens on a copy mounted in a
 *     side host, not in the AT's own collapsed section;
 *   - .freebuff/pitch-camp-checklist-all.cjs inventories every copy and finds
 *     the AT one inside a `display:none` secondary section (0x0 box), so it
 *     cannot click it either.
 *
 * So neither probe has ever performed a trusted click on the button AS THE USER
 * SEES IT, with the page's overlays left exactly as they booted. This one does,
 * and when the click fails it names the culprit instead of inferring it:
 *   - every element painted over the button's centre (elementFromPoint), with
 *     its computed z-index / display / opacity / pointer-events;
 *   - every `.shared-modal-overlay` / `#loader` in the document and whether it
 *     is visible, invisible-but-present, or gone;
 *   - whether the slot's delegated handler ran (a marker listener on the slot);
 *   - and, if some ancestor calls stopPropagation(), the CALLER, captured by
 *     patching Event.prototype.stopPropagation for the duration of the click.
 *
 * Run: node .freebuff/pitch-camp-click-trace.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4998;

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

// Boot the REAL Active Trip canvas, expand the section the pitch card lands in,
// and report the button's box + whatever is painted over it. Overlays are left
// EXACTLY as they booted — that is the whole point of this probe.
const BOOT = `(function () {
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
  var canvas = document.getElementById('shell-canvas') || document.body;
  canvas.innerHTML = '';
  try { window.globalMountActiveTripView(canvas, {}); } catch (e) {}
  var slot = document.getElementById('slot-pitch-at');
  if (slot && typeof window.mountPitchWidget === 'function' && !slot.querySelector('#pwBtnCampChecklist')) {
    try { window.mountPitchWidget(slot, { compact: true }); } catch (e) {}
  }
  // Open the section the card lands in, so the button gets a box.
  var btn = document.querySelector('#slot-pitch-at #pwBtnCampChecklist');
  if (btn && btn.getBoundingClientRect().height === 0) {
    var sec = btn.closest('.ov-section, .at-card-grid, [data-section]');
    if (sec && sec.classList) sec.classList.remove('collapsed');
    var grid = btn.closest('.ov-secondary-grid, .ov-grid');
    if (grid && grid.style) { grid.style.display = ''; grid.style.removeProperty('display'); }
    if (window.WidgetRegistry && window.WidgetRegistry.setWidgetState && slot) {
      try { window.WidgetRegistry.setWidgetState(slot, 'expanded'); } catch (e) {}
    }
  }
  btn = document.querySelector('#slot-pitch-at #pwBtnCampChecklist');
  // The AT canvas is taller than the viewport, so a button with a real box can
  // still sit OFF-SCREEN — and a mouse click at those coordinates lands on
  // whatever is really there (this probe's first run "reached the document but
  // not the slot" for exactly that reason: elementFromPoint returned null).
  // Scroll it into view first, then measure, so the click is aimed at the
  // button and at nothing else.
  if (btn && btn.scrollIntoView) {
    try { btn.scrollIntoView({ block: 'center', inline: 'center' }); } catch (e) {}
  }
  var r = btn ? btn.getBoundingClientRect() : null;
  var inViewport = !!(r && r.width > 0 && r.height > 0
    && r.top >= 0 && r.left >= 0
    && r.bottom <= window.innerHeight && r.right <= window.innerWidth);

  // Does the SLOT's own delegated handler exist, and is this very button inside
  // that slot (not a detached copy)?
  var slotBound = slot ? !!slot._pwClickBound : null;
  var inSlot = !!(btn && slot && slot.contains(btn));

  // Everything painted over the button's centre, and every boot overlay present.
  var over = [];
  if (btn && r && r.width > 0) {
    var cx = Math.round(r.left + r.width / 2), cy = Math.round(r.top + r.height / 2);
    var el = document.elementFromPoint(cx, cy);
    while (el && over.length < 8) {
      var cs = window.getComputedStyle(el);
      over.push((el.tagName || '?').toLowerCase() + (el.id ? '#' + el.id : '')
        + (el.className && typeof el.className === 'string'
          ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : '')
        + '[z' + cs.zIndex + ' pe:' + cs.pointerEvents + ' disp:' + cs.display + ' op:' + cs.opacity + ']');
      el = el.parentElement;
    }
  }
  var overlays = [];
  var nodes = document.querySelectorAll('.shared-modal-overlay, #loader, .scrim, [data-overlay]');
  for (var i = 0; i < nodes.length; i++) {
    var n = nodes[i], ncs = window.getComputedStyle(n), nr = n.getBoundingClientRect();
    overlays.push({
      who: (n.id || String(n.className).trim().split(/\\s+/)[0] || n.tagName),
      z: ncs.zIndex, display: ncs.display, opacity: ncs.opacity,
      pointerEvents: ncs.pointerEvents, visibility: ncs.visibility,
      box: [Math.round(nr.width), Math.round(nr.height)],
      coversButtonPoint: !!(btn && r && r.width > 0
        && nr.left <= (r.left + r.width / 2) && nr.right >= (r.left + r.width / 2)
        && nr.top <= (r.top + r.height / 2) && nr.bottom >= (r.top + r.height / 2)),
    });
  }
  return {
    btn: !!btn, box: r ? [Math.round(r.width), Math.round(r.height)] : null,
    at: r ? [Math.round(r.left), Math.round(r.top)] : null,
    inViewport: inViewport,
    slotBound: slotBound, inSlot: inSlot,
    ancestors: btn ? (function () {
      var out = [], n = btn;
      for (var k = 0; n && n !== document.body && k < 8; k++, n = n.parentElement) {
        out.push((n.tagName || '?').toLowerCase() + (n.id ? '#' + n.id : '')
          + (n.className && typeof n.className === 'string'
            ? '.' + n.className.trim().split(/\\s+/).slice(0, 2).join('.') : ''));
      }
      return out;
    }()) : [],
    overButton: over, overlays: overlays,
  };
})()`;

// Install the instrumentation: a marker on the slot (did the delegated handler
// run?), a marker on the button's own ancestors, and a stopPropagation tracer.
const ARM = `(function () {
  window.__ccTrace = { slotHandlerRan: false, stopCalls: [], docClicks: 0 };
  var slot = document.getElementById('slot-pitch-at');
  if (slot) {
    slot.addEventListener('click', function () { window.__ccTrace.slotHandlerRan = true; }, true);
    slot.addEventListener('click', function () { window.__ccTrace.slotHandlerRan = true; });
  }
  document.addEventListener('click', function () { window.__ccTrace.docClicks += 1; }, true);
  if (!window.__ccStopPatched) {
    window.__ccStopPatched = true;
    var origStop = Event.prototype.stopPropagation;
    var origStopImm = Event.prototype.stopImmediatePropagation;
    Event.prototype.stopPropagation = function () {
      try {
        var st = new Error('stopPropagation').stack || '';
        window.__ccTrace.stopCalls.push(st.split('\\n').slice(1, 5).join(' | '));
      } catch (e) {}
      return origStop.apply(this, arguments);
    };
    Event.prototype.stopImmediatePropagation = function () {
      try {
        var st = new Error('stopImmediatePropagation').stack || '';
        window.__ccTrace.stopCalls.push('IMMEDIATE: ' + st.split('\\n').slice(1, 5).join(' | '));
      } catch (e) {}
      return origStopImm.apply(this, arguments);
    };
  }
  return true;
})()`;

const RESULT = `(function () {
  var box = document.getElementById('cc-modal-container');
  return {
    trace: window.__ccTrace,
    opened: !!box,
    containers: document.querySelectorAll('#cc-modal-container').length,
    rows: box ? box.querySelectorAll('.cc-row').length : 0,
  };
})()`;

(async () => {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message)));
  try {
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window.mountPitchWidget && window.globalMountActiveTripView), { timeout: 30000 });
    // NOTHING is removed or hidden here: the page is left as it booted.
    const boot = await page.evaluate(BOOT);
    console.log('\n  button:', JSON.stringify({ btn: boot.btn, box: boot.box, at: boot.at,
      inViewport: boot.inViewport, slotBound: boot.slotBound, inSlot: boot.inSlot }));
    console.log('  ancestors:', JSON.stringify(boot.ancestors));
    console.log('  painted over the button centre, outermost last:');
    for (const l of boot.overButton) console.log('    ' + l);
    console.log('  boot overlays present: ' + boot.overlays.length);
    for (const o of boot.overlays) console.log('    ' + JSON.stringify(o));

    if (!boot.btn || !boot.box || boot.box[0] === 0 || !boot.inViewport) {
      console.log('\n  RESULT: the button has no box even after expanding the section — '
        + 'the section stays display:none, so the user cannot be clicking THIS node.');
    } else {
      await page.evaluate(ARM);
      const box = await page.locator('#slot-pitch-at #pwBtnCampChecklist').first().boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(400);
      const res = await page.evaluate(RESULT);
      console.log('\n  after a REAL click:', JSON.stringify(res));
      if (!res.opened) {
        console.log('  the slot handler ran: ' + res.trace.slotHandlerRan);
        console.log('  the document saw the click: ' + res.trace.docClicks);
        console.log('  stopPropagation callers:');
        for (const s of res.trace.stopCalls) console.log('    ' + s);
        if (!res.trace.slotHandlerRan && res.trace.docClicks > 0) {
          console.log('  → the click reached the document but NOT the slot: something between '
            + 'the button and the slot stopped propagation (or replaced the slot).');
        } else if (res.trace.slotHandlerRan) {
          console.log('  → the slot handler RAN, so the click reached it: the failure is INSIDE '
            + '_openCampChecklist (an exception it swallows into a toast).');
        } else {
          console.log('  → NO listener anywhere saw the click: an element is painted over the '
            + 'button and eats the hit (see "painted over" above).');
        }
      }
    }
    console.log('  page errors:', JSON.stringify(errors.slice(0, 4)));
  } finally {
    await browser.close();
    try { child.kill(); } catch (_) {}
  }
  process.exit(0);
})().catch((e) => { console.error('probe failed:', e && e.message); process.exit(2); });
