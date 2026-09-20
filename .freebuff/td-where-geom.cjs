'use strict';
/**
 * .freebuff/td-where-geom.cjs — the WHERE section's route bar / chain / stops
 * hint as the served app LAYS THEM OUT (boxes + a screenshot), so a layout
 * change is judged from measured geometry, not from reading CSS.
 *
 * Run: node .freebuff/td-where-geom.cjs
 */
const path = require('path');
const { startHarness, launchAny, PORT } = require('./td-area-settle.cjs');

const GEO = () => {
  const canvas = document.getElementById('shell-canvas');
  const box = (sel) => {
    const el = canvas.querySelector(sel);
    if (!el) return null;
    if (el.hidden) return { sel: sel, hidden: true };
    const r = el.getBoundingClientRect();
    return { sel: sel, x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
  };
  const bar = canvas.querySelector('.td-route-bar');
  return {
    bar: box('.td-route-bar'),
    trigger: box('#td-route-open'),
    applied: box('#td-route-applied'),
    actions: box('#td-route-actions'),
    calc: box('#td-route-calc'),
    save: box('#td-route-save'),
    chain: box('#td-route-chain'),
    pills: box('.td-route-pills-row'),
    addStop: box('#td-add-stop'),
    hint: box('#td-stops-hint'),
    barDisplay: bar ? getComputedStyle(bar).display + ' / flex-wrap ' + getComputedStyle(bar).flexWrap : null,
  };
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
  await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });
  await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    if (typeof window.globalMountTripDesignerView === 'function') {
      window.globalMountTripDesignerView(canvas, { locale: 'en' });
    }
  });
  await page.waitForTimeout(700);

  // A manual trip with a stop: both the actions and the hint are in play.
  await page.evaluate(() => {
    const st = window.__tripDesignerState;
    st.origin = 'Start'; st.originName = 'Start'; st.originLat = 38.9838; st.originLon = -3.9305;
    st.destination = 'Camp'; st.destinationName = 'Camp'; st.destinationLat = 38.9945; st.destinationLon = -3.86;
    st.destinations = [{ name: 'Water', lat: 38.99, lon: -3.9, pointType: 'water' }];
    const canvas = document.getElementById('shell-canvas');
    if (typeof window.tdRefreshRouteBarMode === 'function') window.tdRefreshRouteBarMode(canvas);
    if (typeof window.tdRefreshAddStopCap === 'function') window.tdRefreshAddStopCap(canvas);
    if (typeof window.tdRefreshRouteActions === 'function') window.tdRefreshRouteActions(canvas);
  });
  await page.waitForTimeout(500);
  const wide = await page.evaluate(GEO);
  console.log('WIDE (1440px form column)\n' + JSON.stringify({
    bar: wide.bar, trigger: wide.trigger, actions: wide.actions, calc: wide.calc,
    hint: wide.hint, chain: wide.chain, addStop: wide.addStop,
  }, null, 2));
  const sameRow = wide.hint && wide.actions && !wide.hint.hidden
    && wide.hint.y < wide.actions.y + wide.actions.h
    && wide.hint.y + wide.hint.h > wide.actions.y;
  console.log('  → hint shares the actions\' line: ' + sameRow
    + ' (actions y ' + wide.actions.y + '+' + wide.actions.h + ', hint y ' + wide.hint.y + '+' + wide.hint.h + ')');
  console.log('  → nothing overflows the form column: '
    + (wide.hint.x + wide.hint.w <= wide.chain.x + wide.chain.w));

  // ── Narrow form column: the bar wraps the hint onto its own line ──
  await page.setViewportSize({ width: 560, height: 1100 });
  await page.waitForTimeout(500);
  const narrow = await page.evaluate(GEO);
  console.log('\nNARROW (560px viewport)\n' + JSON.stringify({
    bar: narrow.bar, actions: narrow.actions, hint: narrow.hint, chain: narrow.chain,
  }, null, 2));
  const overflow = await page.evaluate(() => {
    const el = document.getElementById('td-sec-where');
    return { scrollW: el.scrollWidth, clientW: el.clientWidth };
  });
  console.log('  → no horizontal overflow: ' + (overflow.scrollW <= overflow.clientW + 1)
    + ' (' + JSON.stringify(overflow) + ')');
  // ── Narrow form column: the hint drops to its own line (the bar wraps) ──
  // The designer's own shell layout keeps #td-sec-where at a fixed width and
  // scrolls instead of narrowing it, so the wrap is measured on the REAL markup
  // with the bar constrained, rather than waiting for a viewport the shell
  // never produces.
  const wrapped = await page.evaluate(() => {
    const bar = document.querySelector('#td-sec-where .td-route-bar');
    bar.style.maxWidth = '340px';
    const actions = bar.querySelector('#td-route-actions').getBoundingClientRect();
    const hint = bar.querySelector('#td-stops-hint').getBoundingClientRect();
    const out = { actions: Math.round(actions.y) + '+' + Math.round(actions.height),
      hint: Math.round(hint.y) + '+' + Math.round(hint.height),
      wrapped: hint.y >= actions.y + actions.height,
      insideBar: hint.right <= bar.getBoundingClientRect().right + 1 };
    bar.style.maxWidth = '';
    return out;
  });
  console.log('\nNARROW ROW (bar constrained to 340px)\n' + JSON.stringify(wrapped));
  console.log('  → the hint wrapped onto its own line: ' + wrapped.wrapped);
  console.log('  → and stayed inside the bar: ' + wrapped.insideBar);

  // ── A library route applied: the hint must be hidden ──
  const routeCase = await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    const st = window.__tripDesignerState;
    st.origin = 'Start'; st.originName = 'Start'; st.originLat = 38.9838; st.originLon = -3.9305;
    st.destination = 'Camp'; st.destinationName = 'Camp'; st.destinationLat = 38.9945; st.destinationLon = -3.86;
    window.tdApplyRoute(canvas, { id: 'sr-geom', name: 'Waypoint 1 → Waypoint 2',
      waypoints: [{ lat: 38.9838, lon: -3.9305, name: 'Start' }, { lat: 38.9945, lon: -3.86, name: 'Camp' }] });
    const applied = canvas.querySelector('#td-route-applied');
    const hint = canvas.querySelector('#td-stops-hint');
    const chain = canvas.querySelector('#td-route-chain');
    // Read the APPLIED state BEFORE clearing — this is the case the chain's own
    // hidden flag used to cover for free.
    const whileApplied = {
      appliedHidden: !!applied.hidden, chainHidden: !!chain.hidden,
      hintHidden: hint.hidden, hintBox: hint.getBoundingClientRect().height,
    };
    window.tdClearRoute(canvas);
    return {
      whileApplied: whileApplied,
      hintAfterClear: canvas.querySelector('#td-stops-hint').hidden,
      destinationAfterClear: window.__tripDesignerState.destination,
    };
  });
  console.log('\nLIBRARY ROUTE\n' + JSON.stringify(routeCase));
  console.log('  → hint hidden while the route owns the section (chip shown, chain hidden): '
    + (routeCase.whileApplied.hintHidden === true && routeCase.whileApplied.hintBox === 0));
  console.log('  → hint hidden again after Clear (the destination went with the route): '
    + (routeCase.hintAfterClear === true));

  const sec = await page.evaluate(() => {
    const el = document.getElementById('td-sec-where');
    if (!el) return null;
    el.classList.remove('collapsed');
    el.scrollIntoView({ block: 'start' });
    return true;
  });
  await page.waitForTimeout(400);
  const whereEl = await page.$('#td-sec-where');
  if (whereEl) await whereEl.screenshot({ path: '/tmp/td-where.png' });
  console.log('screenshot: /tmp/td-where.png (' + JSON.stringify(sec) + ')');

  await browser.close();
  harness.kill();
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
