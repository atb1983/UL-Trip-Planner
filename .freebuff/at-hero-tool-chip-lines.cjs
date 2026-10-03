'use strict';
/**
 * .freebuff/at-hero-tool-chip-lines.cjs — MEASUREMENT probe (read-only).
 *
 * Question: the hero tool chip (#sc-gear / #sc-journal) should render as ONE
 * line — icon + name — with both on the same vertical centre. Measure what the
 * box actually does: how many text lines the chip paints, whether the icon's
 * ink centre and the label's centre agree, and how much of the chip's height is
 * padding rather than content.
 *
 * Runs IN THE PAGE at every viewport width, then reports. It never edits source.
 *
 * Run: node .freebuff/at-hero-tool-chip-lines.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4999;

async function launchAny() {
  const fs = require('fs');
  const CACHED = '/Users/alex/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/'
    + 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  const tries = [];
  if (fs.existsSync(CACHED)) tries.push({ executablePath: CACHED });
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

/** Runs IN THE PAGE. A live trip so the hero + both tool chips are on screen. */
function SEED() {
  const draft = {
    origin: 'My Location', originName: 'My Location', originLat: 38.984, originLon: -3.9298,
    destination: 'madrid', destinationName: 'madrid', destinationLat: 40.4168, destinationLon: -3.7038,
    activity: 'hike', crew: 'solo', startDate: '2026-09-22T07:00', durationDays: 2, distance: 46.1,
    packWeight: 8, tripName: 'Chip Lines', routeId: 'td-chip-lines',
    tripState: 'active',
    route: {
      name: 'Chip Lines Route',
      waypoints: [
        { name: 'Camp Ridge', lat: 38.984, lon: -3.9298 },
        { name: 'madrid', lat: 40.4168, lon: -3.7038 },
      ],
    },
  };
  localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
  localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({
    weatherConfirmed: true, packedComplete: true, hazardsAcknowledged: true, tripState: 'active',
  }));
  localStorage.setItem('mission_deployed_at', String(Date.now() - 3 * 3600 * 1000));
  localStorage.setItem('plugin_map', 'true');
  return 'seeded';
}

/**
 * Runs IN THE PAGE. Per chip: the box, every child's rect, the child's own line
 * count (scrollHeight vs one line-height) and the ink centres, so "one line and
 * centred" is two numbers rather than an impression.
 */
function MEASURE() {
  const r2 = (n) => Math.round(n * 100) / 100;
  function readChip(sel) {
    const chip = document.querySelector(sel);
    if (!chip) return null;
    const cs = window.getComputedStyle(chip);
    const cr = chip.getBoundingClientRect();
    const pad = {
      t: parseFloat(cs.paddingTop) || 0, b: parseFloat(cs.paddingBottom) || 0,
      l: parseFloat(cs.paddingLeft) || 0, r: parseFloat(cs.paddingRight) || 0,
    };
    const kids = Array.prototype.map.call(chip.children, function (el) {
      const r = el.getBoundingClientRect();
      const ks = window.getComputedStyle(el);
      const lh = parseFloat(ks.lineHeight) || parseFloat(ks.fontSize) * 1.2;
      return {
        cls: el.className,
        w: r2(r.width), h: r2(r.height),
        centre: r2(r.top + r.height / 2),
        lineHeight: r2(lh),
        // > 1.05 lines of box height means the text WRAPPED inside its own cell.
        lines: r2(r.height / lh),
        scrollLines: r2(el.scrollHeight / lh),
        overflow: ks.overflow, textOverflow: ks.textOverflow, ws: ks.whiteSpace,
      };
    });
    const contentH = r2(cr.height - pad.t - pad.b);
    const ico = kids[0];
    const name = kids[1];
    return {
      sel: sel,
      w: r2(cr.width), h: r2(cr.height),
      centre: r2(cr.top + cr.height / 2),
      display: cs.display,
      gridTemplateColumns: cs.gridTemplateColumns,
      gridTemplateRows: cs.gridTemplateRows,
      alignItems: cs.alignItems, alignContent: cs.alignContent,
      justifyItems: cs.justifyItems,
      minHeight: cs.minHeight, maxWidth: cs.maxWidth, whiteSpace: cs.whiteSpace,
      pad: pad, contentH: contentH,
      // A grid whose icon spans 2 rows creates an implicit second row; with only
      // one text child that row is empty, and the 1px row-gap + the stretched
      // row it can add is exactly what turns "one line" into a tall chip.
      implicitRows: (cs.gridTemplateRows || '').split(' ').filter(Boolean).length,
      kids: kids,
      // Optical agreement: the icon's centre and the label's centre, in px.
      centreDelta: (ico && name) ? r2(Math.abs(ico.centre - name.centre)) : null,
      oneLine: kids.every((k) => k.lines <= 1.15),
    };
  }
  return {
    vw: window.innerWidth,
    gear: readChip('#sc-gear'),
    journal: readChip('#sc-journal'),
  };
}

function line(m, key) {
  const c = m[key];
  if (!c) return '  ' + String(m.vw).padStart(5) + 'px  (absent)';
  const kids = c.kids.map((k) => k.cls.replace(/^.*\s|\s.*$/g, '') + ' ' + k.w + 'x' + k.h
    + ' @' + k.centre + ' lines=' + k.lines).join('  |  ');
  return '  ' + String(m.vw).padStart(5) + 'px  chip=' + c.w + 'x' + c.h + ' content=' + c.contentH
    + ' pad=' + c.pad.t + '/' + c.pad.b
    + ' rows=' + c.implicitRows + ' dCentre=' + c.centreDelta
    + '  ' + kids;
}

(async () => {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  try {
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window.globalShellMode && window.globalMountActiveTripView), { timeout: 40000 });
    await page.evaluate(SEED);
    await page.evaluate(() => {
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
      window.globalShellMode.set('deployed');
    });
    await page.waitForSelector('.at-hero', { timeout: 30000 }).catch(() => {});
    await page.evaluate(() => {
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
      if (window.globalMountActiveTripView) window.globalMountActiveTripView();
    });
    await page.waitForTimeout(2500);
    await page.evaluate(() => {
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });

    console.log('\n── #sc-gear (emoji icon) ──');
    for (const w of [1440, 1100, 900, 700, 520, 375]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.waitForTimeout(350);
      console.log(line(await page.evaluate(MEASURE), 'gear'));
    }
    console.log('\n── #sc-journal (svg icon) ──');
    for (const w of [1440, 700, 375]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.waitForTimeout(350);
      console.log(line(await page.evaluate(MEASURE), 'journal'));
    }
    const wide = await page.evaluate(MEASURE);
    console.log('\ncomputed @' + wide.vw + 'px: display=' + wide.gear.display
      + ' columns=' + wide.gear.gridTemplateColumns
      + ' rows=' + wide.gear.gridTemplateRows
      + ' alignItems=' + wide.gear.alignItems
      + ' alignContent=' + wide.gear.alignContent
      + ' minHeight=' + wide.gear.minHeight
      + ' maxWidth=' + wide.gear.maxWidth);

    // ── REACTIVITY: a chip must LOOK clickable before it is clicked. The state
    //    tints are the hard part of that here — a `.tool-ready` gear chip is
    //    already green and the Journal chip already purple, so a weak wash has
    //    nothing left to shift. Measure what the pointer actually changes, per
    //    chip, with the hover asserted as REGISTERED (a pointer that landed on
    //    empty canvas would otherwise read as "no hover style").
    console.log('\n── hover ──');
    const HOVER_LOOK = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const cs = window.getComputedStyle(el);
      return {
        hovered: el.matches(':hover'),
        bg: cs.backgroundColor, border: cs.borderTopColor, color: cs.color,
        shadow: cs.boxShadow,
        transform: cs.transform, cursor: cs.cursor,
      };
    };
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(400);
    const rest = { gear: await page.evaluate(HOVER_LOOK, '#sc-gear'), journal: await page.evaluate(HOVER_LOOK, '#sc-journal') };
    const hovered = {};
    for (const [name, sel] of [['gear', '#sc-gear'], ['journal', '#sc-journal']]) {
      hovered[name] = null;
      for (let attempt = 0; attempt < 4 && !hovered[name]; attempt++) {
        const pt = await page.evaluate((s) => {
          const el = document.querySelector(s);
          if (!el) return null;
          el.scrollIntoView({ block: 'center', inline: 'center' });
          const r = el.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        }, sel);
        if (!pt) break;
        await page.mouse.move(pt.x, pt.y);
        await page.waitForTimeout(220);
        const look = await page.evaluate(HOVER_LOOK, sel);
        if (look && look.hovered) hovered[name] = look;
      }
      hovered[name] = hovered[name] || await page.evaluate(HOVER_LOOK, sel);
    }
    console.log('  rest:    ' + JSON.stringify(rest));
    console.log('  gear:    ' + JSON.stringify(hovered.gear));
    console.log('  journal: ' + JSON.stringify(hovered.journal));
    const results = [];
    const check = (ok, label, detail) => {
      results.push({ ok: !!ok, label });
      console.log((ok ? '  ok   ' : '  FAIL ') + label + (ok || detail === undefined ? '' : '  → ' + detail));
    };
    for (const name of ['gear', 'journal']) {
      const r = rest[name], h = hovered[name];
      check(!!(r && h) && h.hovered === true, name + ': the hover actually reached the chip',
        JSON.stringify(h));
      check(!!(r && h) && h.bg !== r.bg && h.border !== r.border,
        name + ': hover repaints the surface AND the border (a wash alone is invisible on a tinted chip)',
        'rest=' + JSON.stringify(r) + ' hover=' + JSON.stringify(h));
      // Compare the shadow STRING, not "set vs none": these chips already ship
      // an inset highlight at rest, so a presence check would pass on the
      // unmodified chip and prove nothing.
      check(!!(r && h) && h.shadow !== r.shadow && h.shadow !== 'none',
        name + ': hover RAISES the shadow (a ring/glow over the resting inset highlight)',
        'rest=' + (r ? r.shadow : '?') + ' hover=' + (h ? h.shadow : '?'));
      check(!!(r && h) && h.transform !== r.transform,
        name + ': hover lifts the chip (motion is the clearest "pressable" signal)',
        'rest=' + (r ? r.transform : '?') + ' hover=' + (h ? h.transform : '?'));
      check(!!(r && h) && h.cursor === 'pointer',
        name + ': says it is clickable', h ? h.cursor : '?');
    }
    const failed = results.filter((x) => !x.ok).length;
    console.log('\n  ' + (results.length - failed) + ' passed, ' + failed + ' failed');
    if (failed) process.exitCode = 1;
  } finally {
    await browser.close();
    child.kill();
  }
})();