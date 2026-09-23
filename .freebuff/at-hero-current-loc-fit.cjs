'use strict';
/**
 * .freebuff/at-hero-current-loc-fit.cjs — is the hero's current-location pill
 * fitted to its content?
 *
 * Todo item (TODO): `id="at-hero-current-loc" should be fixed to content`.
 *
 * The pill used to be shrinkable inside the footer's hint row (`min-width: 0`
 * + flex 0 1 auto), so a tight row CRUSHED it below its own content instead of
 * moving anything — measured 54.72px at a 700px hero and 20px at 520px, a
 * sliver reading "📍 C…", while the tool cluster and the CTA kept their boxes.
 * It is now `flex: 0 0 auto`, the hint row refuses to shrink below it and the
 * footer wraps (the CTA drops to its own line).
 *
 * The probe drives the REAL built app: seeds a live trip with route waypoints,
 * flips the shell to `deployed`, and reads the pill out of the live hero at six
 * viewport widths — rendered width against its own content box, and its
 * position against the CTA.
 *
 * The live slot is shared with safety copy (the blocking hazard gate / the
 * acknowledged-advisories summary win the row and hide the pill), so the
 * harness FORCES the pill's own mode (.has-current-loc) before measuring: the
 * CSS is what is under test, and `has-safety-copy` still hides the pill (that
 * exclusivity is asserted at the end).
 *
 * Run: node .freebuff/at-hero-current-loc-fit.cjs    (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4997;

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

/** A live trip whose route describes the draft's own chain (origin → dest). */
const SEED = () => {
  const draft = {
    origin: 'My Location', originName: 'My Location', originLat: 38.984, originLon: -3.9298,
    destination: 'madrid', destinationName: 'madrid', destinationLat: 40.4168, destinationLon: -3.7038,
    activity: 'hike', crew: 'solo', startDate: '2026-09-22T07:00', durationDays: 2, distance: 46.1,
    packWeight: 8, tripName: 'Pill Fit', routeId: 'td-pill-fit', tripState: 'active',
    route: {
      name: 'Pill Fit Route',
      waypoints: [
        { name: 'Camp Ridge', lat: 38.984, lon: -3.9298 },
        { name: 'madrid', lat: 40.4168, lon: -3.7038 },
      ],
    },
  };
  localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
  localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: true, hazardsAcknowledged: true, tripState: 'active' }));
  localStorage.setItem('mission_deployed_at', String(Date.now() - 3 * 3600 * 1000));
  localStorage.setItem('plugin_map', 'true');
  return 'seeded';
};

/** Put the pill in its own slot mode (the harness step described above). */
const FORCE_PILL_MODE = `(function () {
  var pill = document.querySelector('#at-hero-current-loc');
  var hint = document.querySelector('#at-footer-hint');
  if (!pill || !hint) return { error: 'no-band' };
  pill.hidden = false;
  hint.classList.remove('has-safety-copy');
  hint.classList.add('has-current-loc');
  return { hinted: true, text: (pill.textContent || '').replace(/\\s+/g, ' ').trim() };
}())`;

const MEASURE = `(function () {
  var pill = document.querySelector('#at-hero-current-loc');
  var hint = document.querySelector('#at-footer-hint');
  var footer = document.querySelector('#at-hero-footer');
  var cta = document.querySelector('#at-hero-footer .hf-btn-group');
  if (!pill) return { error: 'no-pill' };
  var kids = 0, content = 0;
  for (var i = 0; i < pill.children.length; i++) {
    var c = pill.children[i];
    var ccs = window.getComputedStyle(c);
    // Only RENDERED children own a gap: the ≤560px query hides the "next:"
    // line with CSS, so it must not add a phantom 6px to the content box.
    if (c.hidden || ccs.display === 'none') continue;
    kids++;
    content += c.getBoundingClientRect().width
      + (parseFloat(ccs.marginLeft) || 0) + (parseFloat(ccs.marginRight) || 0);
  }
  var cs = window.getComputedStyle(pill);
  content += Math.max(0, kids - 1) * (parseFloat(cs.columnGap) || 0);
  content += (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
  content += (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.borderRightWidth) || 0);
  var r = pill.getBoundingClientRect();
  var hr = hint ? hint.getBoundingClientRect() : null;
  var cr = cta ? cta.getBoundingClientRect() : null;
  return {
    vw: window.innerWidth,
    pillW: Math.round(r.width * 100) / 100,
    contentW: Math.round(content * 100) / 100,
    pillRight: Math.round(r.right * 100) / 100,
    pillBottom: Math.round(r.bottom * 100) / 100,
    display: cs.display, flex: cs.flex,
    hintRight: hr ? Math.round(hr.right * 100) / 100 : null,
    hintW: hr ? Math.round(hr.width * 100) / 100 : null,
    ctaLeft: cr ? Math.round(cr.left * 100) / 100 : null,
    ctaTop: cr ? Math.round(cr.top * 100) / 100 : null,
    ctaBottom: cr ? Math.round(cr.bottom * 100) / 100 : null,
    // Overlap in BOTH axes = the pill paints over the CTA (the retired failure
    // mode the old min-width:0 was compensating for).
    overlapsCta: !!(cr && r.right > cr.left + 0.5 && r.bottom > cr.top + 0.5 && r.top < cr.bottom - 0.5),
    text: (pill.textContent || '').replace(/\\s+/g, ' ').trim(),
  };
}())`;

/** The retired rule, re-applied after the widget's own stylesheet. */
const APPLY_OLD = `(function () {
  var s = document.getElementById('atl-old');
  if (!s) {
    s = document.createElement('style');
    s.id = 'atl-old';
    s.textContent = '.ha-current-loc { flex: 0 1 auto; } .hf-hint.has-current-loc { min-width: 0; } .hero-footer { flex-wrap: nowrap; } .hf-hint { flex-wrap: nowrap; }';
    document.body.appendChild(s);
  }
  return true;
}())`;
const DROP_OLD = `(function () { var s = document.getElementById('atl-old'); if (s) s.remove(); return true; }())`;

(async () => {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message)));
  try {
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window.globalShellMode && window.globalMountActiveTripView), { timeout: 40000 });
    await page.evaluate(SEED);
    await page.evaluate(() => {
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
      window.globalShellMode.set('deployed');
    });
    await page.waitForSelector('.at-hero', { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(2500);
    await page.evaluate(() => { document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove()); });

    const forced = await page.evaluate(FORCE_PILL_MODE);
    console.log('  pill:', JSON.stringify(forced));
    check(!forced.error && forced.text.indexOf('Camp Ridge') !== -1,
      'the live hero paints the current-location pill for the trip', JSON.stringify(forced));

    const widths = [1440, 1100, 900, 700, 520, 375];
    const read = [];
    for (const w of widths) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.waitForTimeout(400);
      const m = await page.evaluate(MEASURE);
      read.push(m);
      console.log('  ' + w + 'px: ' + JSON.stringify({
        pillW: m.pillW, contentW: m.contentW, flex: m.flex,
        hintW: m.hintW, ctaLeft: m.ctaLeft, ctaTop: m.ctaTop, overlapsCta: m.overlapsCta,
      }));
    }

    check(read.every((m) => m.flex === '0 0 auto'),
      'the pill never shrinks (flex: ' + read.map((m) => m.flex).join(' / ') + ')');
    check(read.every((m) => Math.abs(m.pillW - m.contentW) <= 1),
      'at every width the pill IS its own content box ('
        + read.map((m) => m.pillW + ' vs ' + m.contentW).join(' / ') + ')');
    check(read.every((m) => m.pillW >= 100),
      'and is never crushed to a sliver (min ' + Math.min.apply(null, read.map((m) => m.pillW)) + 'px)');
    check(read.every((m) => !m.overlapsCta),
      'it never paints over the CTA (the footer wraps instead)');
    check(read.every((m) => m.hintRight === null || m.pillRight <= m.hintRight + 1),
      'the pill stays inside its hint row (' + read.map((m) => m.pillRight + '/' + m.hintRight).join(' ') + ')');

    // The retired rule, measured: the same pill crushed below its content.
    await page.setViewportSize({ width: 520, height: 900 });
    await page.evaluate(APPLY_OLD);
    await page.waitForTimeout(400);
    const old = await page.evaluate(MEASURE);
    console.log('  retired rule at 520px: ' + JSON.stringify({
      pillW: old.pillW, contentW: old.contentW, flex: old.flex, overlapsCta: old.overlapsCta,
    }));
    check(old.pillW < old.contentW - 50,
      'the retired shrinkable rule crushed the same pill below its content ('
        + old.pillW + 'px of ' + old.contentW + 'px)');
    check(old.pillW < read[4].pillW,
      'so the fix is a real geometry change (' + old.pillW + 'px → ' + read[4].pillW + 'px at 520px)');
    await page.evaluate(DROP_OLD);

    // Exclusivity is unchanged: safety copy still hides the pill (CSS, no JS).
    await page.setViewportSize({ width: 1440, height: 900 });
    const excl = await page.evaluate(`(function () {
      var hint = document.querySelector('#at-footer-hint');
      var pill = document.querySelector('#at-hero-current-loc');
      hint.classList.remove('has-current-loc');
      hint.classList.add('has-safety-copy');
      var hidden = window.getComputedStyle(pill).display === 'none';
      hint.classList.remove('has-safety-copy');
      hint.classList.add('has-current-loc');
      return { hiddenWithSafetyCopy: hidden, shownAfter: window.getComputedStyle(pill).display !== 'none' };
    }())`);
    console.log('  exclusivity: ' + JSON.stringify(excl));
    check(excl.hiddenWithSafetyCopy && excl.shownAfter,
      'safety copy still hides the pill and giving the slot back shows it again');

    check(errors.length === 0, 'no page errors', JSON.stringify(errors.slice(0, 3)));
  } finally {
    await browser.close();
    try { child.kill(); } catch (_) {}
  }
  const failed = results.filter((r) => !r.ok);
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
  process.exit(failed.length ? 1 : 0);
})();
