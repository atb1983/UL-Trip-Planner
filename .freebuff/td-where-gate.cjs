'use strict';
/**
 * .freebuff/td-where-gate.cjs — the WHERE chain's two gates as the SERVED app
 * renders and enforces them (headless Chromium against public/).
 *
 * User request: «make add destination disabled until the user has entered a
 * start point. if user removes start point we show a confirm indicator and
 * mentioned that the destination and stops points will be discarded too».
 *
 * So this reads, in order:
 *   1. fresh designer  → the end-point pill's gated state + its COMPUTED
 *      opacity/cursor and the computed display of the picker chevron /
 *      pencil / clear (the CSS half, which the unit sandbox cannot see);
 *   2. a real click     → does the picker open? (it must not);
 *   3. a start point    → the gate lifts and the SAME click now opens it;
 *   4. a filled chain   → the ✕ on the start pill raises the shared confirm,
 *      Cancel changes nothing, Confirm discards start + end + stops.
 *
 * Run: node .freebuff/td-where-gate.cjs
 */
const { startHarness, launchAny, PORT } = require('./td-area-settle.cjs');

/** Everything the report needs, read from the real DOM. */
const READ = () => {
  const canvas = document.getElementById('shell-canvas');
  const st = window.__tripDesignerState;
  const pill = canvas.querySelector('#td-pill-dest');
  const originPill = canvas.querySelector('#td-pill-origin');
  const cs = (el) => (el ? window.getComputedStyle(el) : null);
  const disp = (el) => {
    const s = cs(el);
    return s ? s.display : null;
  };
  const addBtn = canvas.querySelector('#td-add-stop');
  const toasts = canvas.querySelector('#app-toast');
  return {
    originLabel: originPill ? String(originPill.querySelector('.td-pill-text').textContent).trim() : null,
    originFilled: !!(originPill && originPill.classList.contains('filled')),
    originClearDisplay: disp(canvas.querySelector('#td-pill-origin-clear')),
    dest: pill ? {
      gated: pill.classList.contains('is-gated'),
      ariaDisabled: pill.getAttribute('aria-disabled'),
      ariaLabel: pill.getAttribute('aria-label'),
      title: pill.getAttribute('title'),
      text: String(pill.querySelector('.td-pill-text').textContent).trim(),
      opacity: cs(pill).opacity,
      cursor: cs(pill).cursor,
      chevronDisplay: disp(pill.querySelector('.td-pill-chevron')),
      pencilDisplay: disp(pill.querySelector('.td-pill-edit')),
      clearDisplay: disp(pill.querySelector('.td-pill-clear')),
      tabindex: pill.getAttribute('tabindex'),
    } : null,
    pickerField: window._tdPickerField || null,
    panelHidden: (() => {
      const p = document.getElementById('td-picker-panel');
      return p ? { hidden: !!p.hidden, open: p.classList.contains('open') } : null;
    })(),
    state: {
      origin: st.origin, originName: st.originName, originLat: st.originLat,
      destination: st.destination, destinationName: st.destinationName,
      stops: Array.isArray(st.destinations) ? st.destinations.slice() : null,
    },
    addStopHidden: addBtn ? !!addBtn.hidden : null,
    // The toast slot is created LAZILY by window.globalShowToast, so a null
    // here means "no toast was shown", not "no slot" — read the body text too,
    // and report which globalShowToast the page ended up with.
    toast: {
      slot: toasts ? String(toasts.textContent).replace(/\s+/g, ' ').trim() : null,
      bodyHasCleared: !!document.body && String(document.body.innerText || '').indexOf('Start point cleared') !== -1,
      showToast: typeof (window.globalShowToast || globalThis.globalShowToast),
    },
  };
};

/** The shared confirm dialog's own markup. */
const DIALOG = () => {
  const o = document.getElementById('gconfirm-overlay');
  if (!o) return null;
  const t = (sel) => {
    const el = o.querySelector(sel);
    return el ? String(el.textContent).replace(/\s+/g, ' ').trim() : null;
  };
  const confirmBtn = o.querySelector('#gconfirm-confirm-btn');
  return {
    title: t('#gconfirm-title'),
    message: t('#gconfirm-msg'),
    confirmLabel: t('#gconfirm-confirm-btn'),
    cancelLabel: t('#gconfirm-cancel-btn'),
    icon: t('.gconfirm-icon') || t('#gconfirm-icon'),
    confirmBtnBg: confirmBtn ? window.getComputedStyle(confirmBtn).backgroundImage : null,
  };
};

/** Seed a filled chain the way the picker writes it (label + coords). */
const SEED_CHAIN = () => {
  const canvas = document.getElementById('shell-canvas');
  const st = window.__tripDesignerState;
  window.tdSetField(canvas, 'origin', 'Madrid');
  st.originLat = 40.4168; st.originLon = -3.7038;
  window.tdSetField(canvas, 'destination', 'Ciudad Real');
  st.destinationLat = 38.9863; st.destinationLon = -3.9291;
  window.tdSetField(canvas, 'destination-1', 'Alarcos');
  window.tdRenderLocationPills(canvas, st);
  return true;
};

async function main() {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  // A FRESH designer is the point: the autosaved draft restores a start point
  // from a previous session (measured: originName 'London' on first boot), and
  // a restored start point is exactly what lifts the gate. Clear storage, then
  // reload so nothing is restored.
  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => { try { window.localStorage.clear(); } catch (_) {} });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
  await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });
  await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    if (typeof window.globalMountTripDesignerView === 'function') {
      window.globalMountTripDesignerView(canvas, { locale: 'en' });
    }
  });
  await page.waitForTimeout(900);

  // The harness' RPC stub answers some calls with a server-error snippet, and
  // that overlay sits over the canvas and swallows real pointer events (a
  // reported "intercepts pointer events" on every click). Drop it before each
  // real click — it is not part of what is being measured.
  const dropOverlays = () => page.evaluate(() => {
    const gone = [];
    document.querySelectorAll('.shared-modal-overlay[data-open="true"]').forEach((o) => {
      gone.push(o.id || '(anon)');
      o.remove();
    });
    return gone;
  });
  console.log('overlays dropped at boot: ' + JSON.stringify(await dropOverlays()));

  // Expand the Where section so the pills are really hittable (the section
  // mounts collapsed), then click the pill like a user would.
  await page.evaluate(() => {
    const sec = document.getElementById('td-sec-where');
    if (sec && sec.classList.contains('collapsed') && typeof window.tdToggleFormSection === 'function') {
      window.tdToggleFormSection(sec);
    }
    sec.classList.remove('collapsed');
    const hdr = sec.querySelector('.sec-h');
    if (hdr) hdr.setAttribute('aria-expanded', 'true');
  });
  await page.waitForTimeout(200);

  // NOTE on "fresh": the designer PREFILLS the start point from the user's
  // saved home location (the harness stub answers London), so a brand-new
  // mount is never start-less — the gate legitimately lifts. The gated state
  // is therefore reached the way the user reaches it: by removing the start
  // point, through the ✕ and its confirm.
  console.log('══ 1. mount (home-location prefill, so the gate is lifted)');
  const boot = await page.evaluate(READ);
  console.log(JSON.stringify({ origin: boot.originLabel, originFilled: boot.originFilled, dest: boot.dest, state: boot.state }, null, 2));

  console.log('\n══ 2. remove the start point → the confirm, then the gated chain');
  await dropOverlays();
  await page.click('#td-pill-origin-clear');
  await page.waitForTimeout(350);
  console.log('── dialog (nothing downstream): ');
  console.log(JSON.stringify(await page.evaluate(DIALOG), null, 2));
  await page.click('#gconfirm-confirm-btn');
  await page.waitForTimeout(700);
  const cleared = await page.evaluate(READ);
  console.log(JSON.stringify({ origin: cleared.originLabel, originFilled: cleared.originFilled, dest: cleared.dest, state: cleared.state, toast: cleared.toast }, null, 2));

  console.log('\n══ 3. a REAL click on the gated end-point pill (must not open)');
  await dropOverlays();
  try { await page.click('#td-pill-dest', { timeout: 2500 }); } catch (e) { console.log('click threw: ' + e.message.split('\n')[0]); }
  await page.waitForTimeout(400);
  const gatedClick = await page.evaluate(READ);
  console.log('picker field after the click: ' + gatedClick.pickerField
    + ' | panel: ' + JSON.stringify(gatedClick.panelHidden));

  console.log('\n══ 4. a start point → the gate lifts and the SAME click opens it');
  await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    window.tdSetField(canvas, 'origin', 'Madrid');
    window.__tripDesignerState.originLat = 40.4168;
    window.__tripDesignerState.originLon = -3.7038;
  });
  await page.waitForTimeout(250);
  const lifted = await page.evaluate(READ);
  console.log(JSON.stringify({ dest: lifted.dest, state: lifted.state }, null, 2));
  await dropOverlays();
  try { await page.click('#td-pill-dest', { timeout: 2500 }); } catch (e) { console.log('click threw: ' + e.message.split('\n')[0]); }
  await page.waitForTimeout(400);
  const afterClick = await page.evaluate(READ);
  console.log('picker field after the SAME click: ' + afterClick.pickerField
    + ' | panel: ' + JSON.stringify(afterClick.panelHidden));
  await page.evaluate(() => { if (typeof window.tdCloseLocationPicker === 'function') window.tdCloseLocationPicker(); });
  await page.waitForTimeout(400);

  console.log('\n══ 5. the ✕ on a FILLED chain (the confirm must name the cascade)');
  await page.evaluate(SEED_CHAIN);
  await page.waitForTimeout(250);
  const seeded = await page.evaluate(READ);
  console.log(JSON.stringify({ originClearDisplay: seeded.originClearDisplay, state: seeded.state, addStopHidden: seeded.addStopHidden }, null, 2));
  await dropOverlays();
  await page.click('#td-pill-origin-clear');
  await page.waitForTimeout(350);
  console.log('── dialog (start + end + stop present):');
  console.log(JSON.stringify(await page.evaluate(DIALOG), null, 2));

  console.log('\n══ 5b. Cancel (nothing may be discarded)');
  await page.click('#gconfirm-cancel-btn');
  await page.waitForTimeout(350);
  const cancelled = await page.evaluate(READ);
  console.log(JSON.stringify({ state: cancelled.state, addStopHidden: cancelled.addStopHidden, destGated: cancelled.dest.gated }, null, 2));

  console.log('\n══ 5c. Confirm (start + end + stops go together)');
  await dropOverlays();
  await page.click('#td-pill-origin-clear');
  await page.waitForTimeout(350);
  await page.click('#gconfirm-confirm-btn');
  await page.waitForTimeout(700);
  console.log(JSON.stringify(await page.evaluate(READ), null, 2));

  console.log('\nPAGE ERRORS: ' + (errors.length ? errors.join(' | ') : 'none'));
  await browser.close();
  if (harness && typeof harness.kill === 'function') harness.kill();
}

if (require.main === module) main();
module.exports = { READ, DIALOG, SEED_CHAIN };
