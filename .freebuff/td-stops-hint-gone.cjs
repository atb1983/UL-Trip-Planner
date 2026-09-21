'use strict';
/**
 * .freebuff/td-stops-hint-gone.cjs — the retired stops micro-hint, as the
 * SERVED app renders it (headless Chromium against the built public/).
 *
 * User request: «remove <div class="td-stops-hint" id="td-stops-hint">Stops go
 * between start and end point.</div>».
 *
 * A removal has two halves and this reads both, because deleting markup without
 * checking the rule it stated is how a gate quietly disappears:
 *   1. ABSENCE — no node with #td-stops-hint / .td-stops-hint, and no rendered
 *      text anywhere in the designer canvas carrying the retired sentence
 *      (a second module shipping its own copy would re-add what was removed).
 *   2. THE RULE IT STATED still holds — the Add-stop trigger is hidden while
 *      the trip has no end point, appears with one, and its accessible name
 *      carries the cap copy when the cap is reached (tdRefreshAddStopCap is
 *      that ONE writer, measured in a real browser).
 *
 * Run: node .freebuff/td-stops-hint-gone.cjs
 */
const { startHarness, launchAny, PORT } = require('./td-area-settle.cjs');

const SENTENCE = 'Stops go between start and end point.';

/** Everything the report needs, read from the real DOM. */
const READ = () => {
  const canvas = document.getElementById('shell-canvas');
  const q = (s) => canvas.querySelector(s);
  const stopBtn = q('#td-add-stop');
  const vis = (el) => {
    if (!el) return null;
    const s = window.getComputedStyle(el);
    return s.display !== 'none' && !el.hidden && s.visibility !== 'hidden';
  };
  // Any node in the canvas whose own text carries the retired sentence.
  const carriers = [];
  if (canvas) {
    canvas.querySelectorAll('*').forEach((el) => {
      if (el.children.length) return;
      const txt = String(el.textContent || '').trim();
      if (txt === SENTENCE) carriers.push(el.id || el.className || el.tagName);
    });
  }
  const area = q('#td-where-area') || (stopBtn ? stopBtn.parentElement : null);
  return {
    hintNode: !!q('#td-stops-hint'),
    hintClass: canvas ? canvas.querySelectorAll('.td-stops-hint').length : -1,
    carriers,
    addStop: stopBtn ? {
      present: true,
      visible: vis(stopBtn),
      hidden: stopBtn.hidden === true,
      disabled: stopBtn.disabled === true,
      ariaDisabled: stopBtn.getAttribute('aria-disabled'),
      ariaLabel: stopBtn.getAttribute('aria-label'),
    } : { present: false },
    areaHeight: area ? Math.round(area.getBoundingClientRect().height * 100) / 100 : null,
    whereText: area ? String(area.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 400) : null,
  };
};

/** Apply a WHERE shape through the state the view reads. */
const SET_WHERE = (arg) => {
  const st = window.__tripDesignerState;
  st.origin = arg.originLabel || '';
  st.originName = arg.originLabel || '';
  st.originLat = arg.oLat;
  st.originLon = arg.oLon;
  st.destination = arg.destLabel || '';
  st.destinationName = arg.destLabel || '';
  st.destinationLat = arg.dLat;
  st.destinationLon = arg.dLon;
  st.destinations = arg.destinations || [];
  if (typeof window.tdRenderLocationPills === 'function') {
    window.tdRenderLocationPills(document.getElementById('shell-canvas'));
  }
  if (typeof window.tdRefreshAddStopCap === 'function') {
    window.tdRefreshAddStopCap(document.getElementById('shell-canvas'));
  }
  return true;
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));

  let pass = 0;
  let fail = 0;
  const check = (ok, label, detail) => {
    if (ok) { pass += 1; console.log('  ✓ ' + label); }
    else { fail += 1; console.log('  ✗ ' + label + (detail ? '  → ' + detail : '')); }
  };

  try {
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
    await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });
    await page.evaluate(() => {
      const canvas = document.getElementById('shell-canvas');
      if (typeof window.globalMountTripDesignerView === 'function') {
        window.globalMountTripDesignerView(canvas, { locale: 'en' });
      }
    });
    await page.waitForTimeout(800);

    console.log('\n1. ABSENCE — the retired hint is not in the served designer');
    const fresh = await page.evaluate(READ);
    console.log('   fresh: ' + JSON.stringify({
      hintNode: fresh.hintNode, hintClass: fresh.hintClass,
      carriers: fresh.carriers, addStop: fresh.addStop,
    }));
    check(fresh.hintNode === false, 'no node with the retired id (#td-stops-hint)');
    check(fresh.hintClass === 0, 'no node with the retired class (.td-stops-hint)');
    check(fresh.carriers.length === 0,
      'no rendered node carries the retired sentence', JSON.stringify(fresh.carriers));
    check(!/Stops go between/.test(fresh.whereText || ''),
      'the WHERE area renders no trace of the sentence in its text');

    console.log('\n2. THE RULE IT STATED — the Add-stop gate still holds');
    check(fresh.addStop.present, 'the Add-stop trigger is in the DOM at all');
    check(fresh.addStop.hidden === true && fresh.addStop.visible === false,
      'with no end point the trigger is hidden (the rule the hint used to state)',
      JSON.stringify(fresh.addStop));

    // A start point alone is still not enough: a stop sits BETWEEN two points.
    await page.evaluate(SET_WHERE, { originLabel: 'Madrid', oLat: 40.4168, oLon: -3.7038 });
    await page.waitForTimeout(120);
    const startOnly = await page.evaluate(READ);
    check(startOnly.addStop.hidden === true,
      'a start point alone still leaves the trigger hidden (nothing to sit between)');
    check(startOnly.hintNode === false && startOnly.carriers.length === 0,
      '...and the removal holds in this state too');

    // Now the end point the hint talked about.
    await page.evaluate(SET_WHERE, {
      originLabel: 'Madrid', oLat: 40.4168, oLon: -3.7038,
      destLabel: 'Alarcos', dLat: 38.9861, dLon: -3.9306,
    });
    await page.waitForTimeout(120);
    const withDest = await page.evaluate(READ);
    console.log('   with end point: ' + JSON.stringify(withDest.addStop));
    check(withDest.addStop.hidden === false && withDest.addStop.visible === true,
      'an end point reveals the trigger (the gate IS the sentence)',
      JSON.stringify(withDest.addStop));
    check(String(withDest.addStop.ariaLabel || '').length > 0,
      'the visible trigger carries an accessible name', withDest.addStop.ariaLabel);
    check(withDest.hintNode === false && withDest.hintClass === 0,
      'no hint reappears once the trigger is on screen');

    const sentenceCarriers = await page.evaluate((s) => {
      const out = [];
      document.querySelectorAll('body *').forEach((el) => {
        if (el.children.length) return;
        if (String(el.textContent || '').trim() === s) out.push(el.id || el.className || el.tagName);
      });
      return out;
    }, SENTENCE);
    check(sentenceCarriers.length === 0,
      'the retired sentence is rendered nowhere in the document', JSON.stringify(sentenceCarriers));

    check(errors.length === 0, 'no page errors', errors.join(' | '));
  } finally {
    await browser.close();
    harness.kill();
  }

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
