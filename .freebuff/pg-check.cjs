'use strict';
/**
 * .freebuff/pg-check.cjs — the Pitch Guide request items, measured in the REAL
 * built app (headless Chromium against the served public/ bundle).
 *
 * User requests this pins:
 *   1. the wind HUD is COLOUR-GRADED (canonical WeatherGrades palette)
 *   2. …and reads the wind at the SELECTED day + time
 *   3. .pg-sim-container collapses/expands with a persisted toggle
 *   4. .pg-timeline-ribbon names the LOCATION (never coordinates), offers a
 *      picker for a multi-location trip, and shows the SAME fields every day
 *   5. Auto-Align + the overflow tools are right-justified
 *   6. the water card carries no recommendation line
 *   7. the shelter picker lists the user's OWN closet shelters, badges them,
 *      and defaults to the one the gear pack holds
 *   8. every selection survives a remount (td_pitch_guide_prefs)
 *
 * Run: node .freebuff/pg-check.cjs    (exit 0 = all checks pass)
 * Screenshot: .freebuff/pg-check.png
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

const checks = [];
const ok = (n, p, d) => checks.push({ n, p: !!p, d: d === undefined ? '' : String(d) });

/** Two-location trip + two closet shelters (one packed) + a 2-day forecast. */
const SEED = () => {
  const today = new Date();
  const noon = (offsetDays) => {
    const d = new Date(today.getTime() + offsetDays * 86400000);
    d.setHours(12, 0, 0, 0);
    return d;
  };
  // Hourly rows are what the HUD's day+time read comes from.
  const at = (d, hour) => Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour, 0, 0).getTime() / 1000);
  const d0 = noon(0), d1 = noon(1), d2 = noon(2);
  // Sun times: without them the card's overnight-low and dawn-outlook rows
  // cannot resolve, so the field-set parity check below would only ever see
  // the camp row. Seeding them keeps the probe measuring the FULL card.
  const SUN_RISE = 7, SUN_SET = 20;
  // Day keys: production days carry `dt` (epoch seconds at local midnight) and
  // the canonical window seam needs it — without it the payload reads as
  // "unwindowable" and the ribbon silently shows every forecast day instead of
  // the trip's, which is how this probe first measured a 3-day window for a
  // 2-day trip (and left the last trip day with no successor to look ahead to).
  const midnight = (offset) => {
    const m = new Date();
    m.setHours(0, 0, 0, 0);
    return Math.floor(new Date(m.getTime() + offset * 86400000).getTime() / 1000);
  };
  // Evening → overnight → next-morning rows for a day, so the overnight low and
  // the dawn outlook resolve; `wind`/`deg` differ per day AND per hour so the
  // HUD cannot pass by accident.
  const dayWx = (base, windBase, degBase, tempBase) => [
    { dt: at(base, 18), slot: { wind: windBase, windDeg: degBase, temp: tempBase + 3, rain: 5 } },
    { dt: at(base, 20), slot: { wind: windBase, windDeg: degBase, temp: tempBase, rain: 5 } },
    { dt: at(base, 22), slot: { wind: windBase + 20, windDeg: (degBase + 136) % 360, temp: tempBase - 4, rain: 5 } },
    { dt: at(base, 24), slot: { wind: windBase + 12, windDeg: (degBase + 90) % 360, temp: tempBase - 6, rain: 5 } },
  ];
  const tail = (base, windBase, degBase, tempBase) => [
    { dt: at(base, 2), slot: { wind: windBase + 8, windDeg: (degBase + 60) % 360, temp: tempBase - 7, rain: 5 } },
    { dt: at(base, 5), slot: { wind: windBase + 4, windDeg: (degBase + 30) % 360, temp: tempBase - 8, rain: 5 } },
    { dt: at(base, 7), slot: { wind: windBase + 2, windDeg: degBase, temp: tempBase - 5, rain: 5 } },
  ];
  try {
    window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      name: 'Night Ridge Loop', origin: 'Ciudad Real', originName: 'Ciudad Real',
      originLat: 38.984, originLon: -3.9298, activity: 'hike',
      startDate: d0.toISOString(), durationDays: 2, distance: 18,
      destinations: [{ lat: 39.11, lon: -4.02, name: 'Malagón Ridge' }],
      destination: 'Malagón Ridge', destinationName: 'Malagón Ridge',
      destinationLat: 39.11, destinationLon: -4.02,
    }));
    window.localStorage.setItem('plugin_gearManager', 'true');
    window.localStorage.setItem('plugin_weather', 'true');
    window.localStorage.setItem('td_gear_closet', JSON.stringify([
      { name: 'Durston X-Mid 1', category: 'Shelter ⛺', subcategory: 'Shelter ⛺>Tent', weight: 880, bestForActivity: 'hiking' },
      { name: 'Zpacks Duplex', category: 'Shelter ⛺', subcategory: 'Shelter ⛺>Tent', weight: 620, bestForActivity: 'hiking' },
      { name: 'Rain Shell', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shell', weight: 240, bestForActivity: 'hiking' },
    ]));
    // The PACKED shelter is the one that must become the default.
    window.localStorage.setItem('td_gear_checklist', JSON.stringify({ 'Zpacks Duplex': true }));
    window.localStorage.removeItem('td_pitch_guide_prefs');
  } catch (_) { return 'seed failed'; }

  window.__tdWeatherService = {
    getWeatherData: function () {
      return {
        current: { temp: 21, wind: 8, windDeg: 200, rain: 5 },
        days: [
          {
            dateLabel: 'Sat 23', dt: midnight(0), actualHigh: 24, actualLow: 11,
            sunriseRaw: at(d0, SUN_RISE), sunsetRaw: at(d0, SUN_SET),
            current: { temp: 21, wind: 6, windDeg: 114, rain: 5 },
            peak: { temp: 24, wind: 9, windDeg: 120, rain: 5 },
            start: { temp: 18, wind: 4, windDeg: 100, rain: 5 },
            cold: { temp: 11, wind: 5, windDeg: 110, rain: 5 },
            hourly: dayWx(d0, 6, 114, 18).concat(tail(d1, 6, 114, 18)),
          },
          {
            dateLabel: 'Sun 24', dt: midnight(1), actualHigh: 19, actualLow: 8,
            sunriseRaw: at(d1, SUN_RISE), sunsetRaw: at(d1, SUN_SET),
            current: { temp: 17, wind: 12, windDeg: 30, rain: 40 },
            peak: { temp: 19, wind: 14, windDeg: 35, rain: 40 },
            start: { temp: 14, wind: 10, windDeg: 25, rain: 40 },
            cold: { temp: 8, wind: 11, windDeg: 30, rain: 40 },
            hourly: dayWx(d1, 12, 30, 14).concat(tail(d2, 12, 30, 14)),
          },
          // A day PAST the trip window: the lookahead needs it so the last
          // trip day states the same fields (overnight low + dawn outlook) as
          // the first. Out of the window, so the ribbon must not show it.
          {
            dateLabel: 'Mon 25', dt: midnight(2), actualHigh: 21, actualLow: 9,
            sunriseRaw: at(d2, SUN_RISE), sunsetRaw: at(d2, SUN_SET),
            current: { temp: 18, wind: 10, windDeg: 60, rain: 10 },
            peak: { temp: 21, wind: 12, windDeg: 65, rain: 10 },
            start: { temp: 15, wind: 8, windDeg: 55, rain: 10 },
            cold: { temp: 9, wind: 9, windDeg: 60, rain: 10 },
            hourly: dayWx(d2, 10, 60, 15).concat(tail(noon(3), 10, 60, 15)),
          },
        ],
      };
    },
  };
  return 'seeded';
};

const MOUNT = () => {
  const host = document.createElement('div');
  host.id = 'pg-harness';
  host.className = 'rail-sheet-wrapper fullscreen';
  host.style.cssText = 'position:fixed;left:0;top:0;width:1200px;height:1500px;overflow:auto;z-index:99999;background:#0b1220;';
  document.body.appendChild(host);
  window.PitchGuidePanel.mount(host);
  return host.innerHTML.length;
};

const READ = () => {
  const host = document.getElementById('pg-harness');
  if (!host) return { found: false };
  const cs = (el) => (el ? getComputedStyle(el) : null);
  const rect = (el) => (el ? el.getBoundingClientRect() : null);
  const round = (v) => Math.round(v * 100) / 100;
  const txt = (el) => (el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : null);
  const hud = host.querySelector('#pgHudWind');
  const loc = host.querySelector('#pgHudLoc');
  const ribbon = host.querySelector('.pg-timeline-ribbon');
  const days = ribbon ? Array.prototype.slice.call(ribbon.querySelectorAll('.pg-day-card')) : [];
  // The card's OWN field set: the label of every value row (.pg-night-row),
  // which is what "day 1 shows more info than day 2" is about.
  const dayFields = days.map((d) => Array.prototype.slice.call(d.querySelectorAll('.pg-night-row'))
    .map((r) => {
      const tag = r.querySelector('.pg-night-tag');
      const chips = r.querySelectorAll('.pg-night-chip').length;
      // Field IDENTITY + a chip count: the camp clock, the moon phase and the
      // temps are legitimately day-specific, the FIELD SET must not be.
      if (tag) return ((tag.textContent || '').replace(/\d+[:.]\d+/g, '').replace(/\s+/g, ' ').trim()) + '[' + chips + ']';
      return 'chips' + '[' + chips + ']';
    })
    .join(' | '));
  const tools = rect(host.querySelector('#pgBtnAutoAlign'));
  const overflow = rect(host.querySelector('.pg-overflow'));
  const body = host.querySelector('#pgSimBody');
  const container = host.querySelector('#pgSimContainer');
  const sel = host.querySelector('#pgShelterSelect');
  const opts = sel ? Array.prototype.slice.call(sel.options).map((o) => ({ v: o.value, t: o.textContent })) : [];
  const badge = host.querySelector('.pg-shelter-badge');
  const locSel = host.querySelector('#pgLocationSelect');
  const prefs = (function () {
    try { return JSON.parse(window.localStorage.getItem('td_pitch_guide_prefs') || 'null'); } catch (_) { return null; }
  })();
  // What the CANONICAL trip-window seam says this trip covers — the ribbon must
  // render exactly that, so the check reads the contract instead of assuming a
  // card count from the seed.
  const expectedDays = (function () {
    try {
      const wx = window.__tdWeatherService.getWeatherData();
      const draft = JSON.parse(window.localStorage.getItem('td_shell_designer_draft') || 'null');
      const win = window.atTripWindowDays(wx.days, draft);
      return Array.isArray(win) ? win.length : null;
    } catch (_) { return null; }
  })();
  const box = (r) => (r ? { l: round(r.left), r: round(r.right), w: round(r.width), h: round(r.height) } : null);
  return {
    found: true,
    hudText: txt(hud),
    hudGrad: hud ? hud.getAttribute('data-grad') : null,
    hudGx: hud ? cs(hud).getPropertyValue('--gx').trim() : null,
    hudColor: hud ? cs(hud).color : null,
    hudLoc: txt(loc),
    ribbonText: txt(ribbon),
    ribbonLoc: txt(host.querySelector('.pg-ribbon-loc')),
    expectedDays: expectedDays,
    dayTags: dayFields,
    cardsHaveCoords: days.some((d) => /-?\d+\.\d{3,}\s*,\s*-?\d+\.\d{3,}/.test(d.textContent || '')),
    dayCount: days.length,
    dayFields: dayFields,
    dayActive: (function () {
      const a = days.find((d) => d.getAttribute('aria-pressed') === 'true');
      return a ? a.getAttribute('data-pg-day') : null;
    })(),
    timeText: txt(host.querySelector('#pgTimeText')),
    timeValue: host.querySelector('#pgTimeSlider') ? host.querySelector('#pgTimeSlider').value : null,
    simCollapsed: !!(container && container.classList.contains('pg-sim-collapsed')),
    simBodyH: body ? Math.round(body.getBoundingClientRect().height) : null,
    simAria: (function () {
      const b = host.querySelector('#pgBtnSimToggle');
      return b ? b.getAttribute('aria-expanded') : null;
    })(),
    simIcon: txt(host.querySelector('#pgBtnSimToggle')),
    autoAlign: box(tools),
    overflow: box(overflow),
    hostBox: box(rect(host)),
    waterSub: !!host.querySelector('#pgEnvWaterSub'),
    waterVal: txt(host.querySelector('#pgEnvWater')),
    shelterOptions: opts,
    shelterBadge: txt(badge),
    shelterBadgePacked: !!(badge && badge.classList.contains('pg-shelter-badge--packed')),
    locationPicker: !!locSel,
    locationOptions: locSel ? Array.prototype.slice.call(locSel.options).map((o) => o.value) : [],
    // The rest of the guide's selection surface — "all the selections in the
    // pitch guide should be preserved" is about every one of these, not just
    // the day/time/sim trio.
    surface: (function () { const el = host.querySelector('#pgSurfaceSelect'); return el ? el.value : null; })(),
    rotation: (function () { const el = host.querySelector('#pgAngleSlider'); return el ? el.value : null; })(),
    layersWind: (function () {
      const el = host.querySelector('#pgToggleWind');
      return el ? el.classList.contains('active') : null;
    })(),
    locationValue: locSel ? locSel.value : null,
    prefs: prefs,
  };
};

(async () => {
  const server = await startHarness();
  const browser = await launchAny();
  try {
    const page = await browser.newPage({ viewport: { width: 1300, height: 1700 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
    await page.addInitScript(SEED);
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.PitchGuidePanel, null, { timeout: 25000 });
    const dismiss = () => page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });
    await dismiss();
    const len = await page.evaluate(MOUNT);
    await page.waitForTimeout(900);
    await dismiss();
    ok('the Pitch Guide mounts in the real app', len > 0, 'html ' + len + ' chars');

    const a = await page.evaluate(READ);
    ok('the guide rendered', !!(a.found && a.hudText));

    // 1. Colour-graded wind (canonical palette → --gx + data-grad hook).
    ok('the wind value is colour-graded through the canonical palette',
      a.hudGrad === 'wind' && !!a.hudGx && a.hudGx !== '',
      'data-grad=' + a.hudGrad + " --gx='" + a.hudGx + "' color " + a.hudColor);

    // 2. …and it reads the SELECTED day + time (hourly rows, not the day total).
    ok('the ribbon shows exactly the canonical trip window, first day active',
      a.dayCount === a.expectedDays && a.expectedDays >= 2 && a.dayActive === '0',
      a.dayCount + ' cards vs window ' + a.expectedDays + ' · active ' + a.dayActive);
    await dismiss();
    await page.evaluate(() => {
      const s = document.querySelector('#pg-harness #pgTimeSlider');
      s.value = '22';
      s.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.waitForTimeout(350);
    const late = await page.evaluate(READ);
    ok('moving the time slider re-reads the wind at that hour',
      !!late.hudText && late.hudText !== a.hudText,
      JSON.stringify(a.hudText) + ' → ' + JSON.stringify(late.hudText));
    ok('the late hour is graded differently (stronger wind → different palette step)',
      late.hudGx !== a.hudGx, a.hudGx + ' → ' + late.hudGx);
    await dismiss();
    await page.evaluate(() => {
      const b = document.querySelector('#pg-harness [data-pg-day="1"]');
      if (b) b.click();
    });
    await page.waitForTimeout(350);
    const day2 = await page.evaluate(READ);
    ok('switching the DAY re-reads the wind for that day',
      day2.dayActive === '1' && day2.hudText !== late.hudText,
      'active ' + day2.dayActive + ' · ' + JSON.stringify(late.hudText) + ' → ' + JSON.stringify(day2.hudText));

    // 3. Collapsible, persisted simulator container.
    ok('the blueprint container starts expanded with a real toggle',
      day2.simCollapsed === false && day2.simAria === 'true' && !!day2.simBodyH,
      'collapsed=' + day2.simCollapsed + ' aria=' + day2.simAria + ' body ' + day2.simBodyH + 'px');
    await dismiss();
    await page.evaluate(() => document.querySelector('#pg-harness #pgBtnSimToggle').click());
    await page.waitForTimeout(300);
    const shut = await page.evaluate(READ);
    ok('the toggle collapses it (class + aria, body gone)',
      shut.simCollapsed === true && shut.simAria === 'false' && !shut.simBodyH,
      'collapsed=' + shut.simCollapsed + ' aria=' + shut.simAria + ' body ' + shut.simBodyH);
    ok('the collapse is persisted under the prefs key (sim=false)',
      !!(shut.prefs && shut.prefs.sim === false), JSON.stringify(shut.prefs && shut.prefs.sim));

    // 4. Ribbon: location name, picker for 2 locations, same fields every day.
    ok('the ribbon head names the LOCATION, never a coordinate',
      shut.ribbonLoc === '📍 Ciudad Real' && shut.cardsHaveCoords === false,
      JSON.stringify(shut.ribbonLoc));
    ok('a multi-location trip offers the location picker',
      shut.locationPicker && shut.locationOptions.length >= 2,
      'options ' + JSON.stringify(shut.locationOptions));
    ok('every day card states the SAME fields (the last day is as detailed as the first)',
      shut.dayFields.length >= 2 && shut.dayFields.every((f) => f === shut.dayFields[0])
        && shut.dayFields[0].split(' | ').length >= 3,
      JSON.stringify(shut.dayFields));

    // 5. Right-justified tools — measured BEFORE the blueprint is collapsed
    //    (the heading strip lives inside the sim body).
    ok('Auto-Align and the overflow tools are right-justified',
      !!(day2.autoAlign && day2.overflow && day2.hostBox
        && Math.abs(day2.overflow.r - day2.autoAlign.r) <= 2
        && day2.hostBox.r - day2.autoAlign.r < day2.hostBox.w * 0.25
        && day2.autoAlign.l > day2.hostBox.l + day2.hostBox.w * 0.5),
      'tools right ' + (day2.autoAlign && day2.autoAlign.r) + ' · overflow right '
        + (day2.overflow && day2.overflow.r) + ' · container right ' + day2.hostBox.r);

    // 6. Water proximity without the recommendation.
    ok('the water card states proximity only (no recommendation line)',
      shut.waterSub === false && !!shut.waterVal, JSON.stringify(shut.waterVal));

    // 7. Shelter picker: owned shelters, badged, packed one is the default.
    const ownOpts = shut.shelterOptions.filter((o) => o.v.indexOf('own:') === 0);
    ok("the picker lists the user's OWN closet shelters",
      ownOpts.length === 2 && ownOpts.some((o) => o.t.indexOf('Durston X-Mid 1') !== -1)
        && ownOpts.some((o) => o.t.indexOf('Zpacks Duplex') !== -1),
      JSON.stringify(ownOpts.map((o) => o.v)));
    ok('the packed shelter is the one selected by default',
      !!(shut.prefs && String(shut.prefs.shelter || '').indexOf('Zpacks Duplex') !== -1),
      'shelter ' + JSON.stringify(shut.prefs && shut.prefs.shelter));
    ok('the badge marks the active shelter as in-pack',
      shut.shelterBadgePacked === true && shut.shelterBadge !== null,
      JSON.stringify(shut.shelterBadge));

    // 8. Every selection survives a remount — driven through the real controls
    //    first, so this measures restore rather than "did we ever set it".
    await dismiss();
    const before = await page.evaluate(() => {
      const h = document.getElementById('pg-harness');
      const set = (sel, val) => {
        const el = h.querySelector(sel);
        if (!el) return null;
        el.value = val;
        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.dispatchEvent(new Event('input', { bubbles: true }));
        return el.value;
      };
      const surface = (function () {
        const el = h.querySelector('#pgSurfaceSelect');
        if (!el || el.options.length < 2) return null;
        const next = Array.prototype.map.call(el.options, (o) => o.value).filter((v) => v !== el.value)[0];
        return set('#pgSurfaceSelect', next);
      })();
      const rotation = set('#pgAngleSlider', '137');
      const locSel = h.querySelector('#pgLocationSelect');
      let location = null;
      if (locSel && locSel.options.length >= 2) location = set('#pgLocationSelect', locSel.options[1].value);
      const windBtn = h.querySelector('#pgToggleWind');
      const wasWind = !!(windBtn && windBtn.classList.contains('active'));
      if (windBtn) windBtn.click();
      return { surface: surface, rotation: rotation, location: location, wasWind: wasWind };
    });
    await page.waitForTimeout(350);
    await page.evaluate(() => {
      const h = document.getElementById('pg-harness');
      window.PitchGuidePanel.unmount(h);
      h.innerHTML = '';
      window.PitchGuidePanel.mount(h);
    });
    await page.waitForTimeout(700);
    const again = await page.evaluate(READ);
    ok('the day/time/sim selections are restored after a remount',
      again.simCollapsed === true && again.timeValue === '22' && again.dayActive === '1',
      'collapsed=' + again.simCollapsed + ' time=' + again.timeValue + ' day=' + again.dayActive);
    ok('the surface, heading rotation and chosen location are restored too',
      !!before.surface && again.surface === before.surface
        && !!before.rotation && again.rotation === before.rotation
        && !!before.location && again.locationValue === before.location,
      'driven surface=' + before.surface + ' rotation=' + before.rotation + ' location=' + before.location
        + ' → restored ' + again.surface + ' / ' + again.rotation + ' / ' + again.locationValue);
    ok('the layer toggles are restored (wind flipped off, still off)',
      before.wasWind === true && again.layersWind === false,
      'was wind=' + before.wasWind + ' → now ' + again.layersWind);
    ok('the packed shelter is still the default after the remount',
      again.shelterBadgePacked === true && !!(again.prefs && String(again.prefs.shelter).indexOf('Zpacks Duplex') !== -1),
      JSON.stringify(again.prefs && again.prefs.shelter));

    await page.evaluate(() => {
      const h = document.getElementById('pg-harness');
      const r = h.getBoundingClientRect();
      window.scrollTo(0, 0);
      if (r.width) h.style.height = '1100px';
    });
    await page.screenshot({ path: path.join(__dirname, 'pg-check.png'), fullPage: false });
    if (errors.length) {
      console.log('\n[page errors]');
      errors.slice(0, 5).forEach((e) => console.log('  ' + e));
    }
  } finally {
    await browser.close();
    server.kill();
  }

  let pass = 0;
  for (const c of checks) {
    console.log((c.p ? '  ✓ ' : '  ✗ ') + c.n + (c.d ? '  — ' + c.d : ''));
    if (c.p) pass++;
  }
  console.log('\n' + pass + '/' + checks.length + ' checks passed');
  process.exit(pass === checks.length ? 0 : 1);
})().catch((e) => {
  console.error('probe crashed:', (e && e.stack) || e);
  process.exit(1);
});
