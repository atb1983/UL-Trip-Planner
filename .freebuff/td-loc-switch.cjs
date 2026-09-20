'use strict';
/**
 * .freebuff/td-loc-switch.cjs — what the Conditions card's strip does while the
 * user swaps forecast locations, read from the SERVED app.
 *
 * User report: «when switching between forecast locations, there is a brief
 * moment where it says 'Hit Refresh to fetch conditions for Waypoint 2.' I
 * think we refresh automatically, which is fine but that case, we just need to
 * show a loading indicator. also, if we already have the data (it is cached) we
 * should see the forecast when swapping between days or locations without delay
 * or flickering».
 *
 * So this measures, per swap:
 *   • every frame the strip changed (hidden / loading class / title), with ms,
 *   • how many of those frames showed the GUIDANCE (the flicker), and
 *   • whether the RPC for the newly selected place was actually fired.
 *
 * Run: node .freebuff/td-loc-switch.cjs
 */
const { startHarness, launchAny, PORT } = require('./td-area-settle.cjs');

const SEED = {
  originLabel: 'Madrid', oLat: 40.4168, oLon: -3.7038,
  destLabel: 'Yosemite', dLat: 37.8651, dLon: -119.5383,
  destinations: [{ lat: 37.8651, lon: -119.5383, name: 'Yosemite' }],
};

/** Install a recorder on the strip + the RPC channel. */
const INSTALL = () => {
  const canvas = document.getElementById('shell-canvas');
  const st = window.__tripDesignerState;
  st.origin = 'Madrid'; st.originName = 'Madrid';
  st.originLat = 40.4168; st.originLon = -3.7038;
  st.destination = 'Yosemite'; st.destinationName = 'Yosemite';
  st.destinationLat = 37.8651; st.destinationLon = -119.5383;
  st.destinations = [];
  st.forecastSource = 'live';
  // A live weather source: without a key the card renders its seasonal sample
  // and never shows the strip at all, so the loading state could not be seen.
  try {
    localStorage.setItem('td_api_keys', JSON.stringify({ openweather: 'demo-key' }));
  } catch (_) {}
  const d = new Date();
  d.setDate(d.getDate() + 3);
  st.startDate = d.toISOString().slice(0, 16);
  st.envForecastLoc = 'origin';
  window.tdRefreshEnvironmentPreview(canvas, st);

  const empty = canvas.querySelector('#td-env-empty');
  const title = canvas.querySelector('[data-bind="env-empty-title"]');
  const desc = canvas.querySelector('[data-bind="env-empty-desc"]');
  const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const snap = () => ({
    t: Math.round(performance.now()),
    hidden: !!empty.hidden,
    loading: !!(empty.classList && empty.classList.contains('td-env-empty--loading')),
    title: norm(title && title.textContent),
    desc: norm(desc && desc.textContent),
  });
  const frames = [snap()];
  const sample = () => {
    const s = snap();
    if (!frames.length) { frames.push(s); return; }
    const p = frames[frames.length - 1];
    if (p.hidden !== s.hidden || p.loading !== s.loading || p.title !== s.title || p.desc !== s.desc) {
      frames.push(s);
    }
  };
  window.__tdSwap = { frames, sample, snap };
  // ── Diagnostic: does the prefill ever hand back ANOTHER place's payload?
  const diag = {};
  try {
    const prevLoc = st.envForecastLoc;
    st.envForecastLoc = 'destination';
    const args = window.tdResolveForecastLocation(st);
    diag.args = args;
    if (window.__tdWeatherService && typeof window.__tdWeatherService.getWeatherData === 'function') {
      const svc = window.__tdWeatherService.getWeatherData(args, false, 'live');
      diag.serviceReturned = svc ? { location: svc.location, current: svc.current && svc.current.temp } : null;
      // A provider answering from its own cache can name ANOTHER place. The
      // prefill must refuse that payload, or the card paints it under this
      // place's name; report both halves so the verdict is explicit.
      diag.serviceNamesOtherPlace = !!(svc && svc.location
        && String(svc.location).toLowerCase() !== String(args && args.name).toLowerCase());
    } else {
      diag.serviceReturned = 'no-service';
    }
    const pre = window.tdPrefillForecastForLocation(st);
    diag.prefill = pre ? { location: pre.location, temp: pre.temp } : null;
    st.envForecastLoc = prevLoc;
  } catch (e) { diag.error = String(e && e.message || e); }
  window.__tdSwapDiag = diag;

  const mo = new MutationObserver(sample);
  mo.observe(empty, { attributes: true, childList: true, subtree: true, characterData: true });
  window.__tdSwapMo = mo;

  // Record which weather RPCs go out (the tap must start one).
  const rpcs = [];
  window.__tdSwapRpcs = rpcs;
  const orig = window.cachedRpc;
  window.cachedRpc = function (method, args) {
    rpcs.push({ method: method, lat: args && args.lat, lon: args && args.lon, at: Math.round(performance.now()) });
    return orig.apply(this, arguments);
  };
  return {
    chips: [...canvas.querySelectorAll('#td-env-loc-chips .td-env-loc-chip')].map((c) => ({
      key: c.getAttribute('data-loc-key'), label: norm(c.textContent), pressed: c.getAttribute('aria-pressed'),
    })),
    diag: diag,
  };
};

/** Tap a chip by key, sample for `ms`, and report the frames. */
const TAP = async ({ key, ms }) => {
  window.__tdSwap.frames.length = 0;
  window.__tdSwapRpcs.length = 0;
  const canvas = document.getElementById('shell-canvas');
  const chip = canvas.querySelector('#td-env-loc-chips .td-env-loc-chip[data-loc-key="' + key + '"]');
  if (!chip) return { error: 'no chip ' + key };
  window.__tdSwap.frames.push(window.__tdSwap.snap());
  chip.click();
  window.__tdSwap.sample();
  await new Promise((r) => setTimeout(r, ms));
  window.__tdSwap.sample();
  const frames = window.__tdSwap.frames.slice();
  // Frames AFTER the tap: frames[0] is the pre-click state, where the guidance
  // sentence is the CORRECT thing to show (nothing has been asked of the app
  // yet), so counting it would report a flicker that never happened.
  const after = frames.slice(1);
  const guidance = after.filter((f) => !f.hidden && !f.loading && /Hit Refresh/.test(f.desc));
  return {
    key,
    frames,
    afterTapFrames: after,
    guidanceFrames: guidance.length,
    sawLoading: after.some((f) => f.loading),
    rpcs: window.__tdSwapRpcs.slice(),
    after: {
      fetched: window.__tdForecastFetched,
      loading: (typeof window.tdForecastIsLoading === 'function') ? window.tdForecastIsLoading() : null,
      bookedOrigin: window.__tdForecastOrigin,
      payloadLocation: window.__tdLastWeatherData ? (window.__tdLastWeatherData.location || null) : null,
      payloadTemp: window.__tdLastWeatherData ? window.__tdLastWeatherData.temp : null,
      selected: window.__tripDesignerState.envForecastLoc,
    },
    tempNow: (() => {
      const el = canvas.querySelector('[data-bind="env-temp-now"]');
      return el ? String(el.textContent).trim() : null;
    })(),
  };
};

/**
 * The two halves of the user's request, on a fetch that behaves like a REAL one:
 *   SLOW — a fetch that takes time must state that it is loading the whole way,
 *          never fall back to "Hit Refresh" while it is still in flight;
 *   CACHED — a place whose payload is already on the device must paint straight
 *          away, with no strip frame at all (no delay, no flicker).
 */
const SLOW = async ({ ms }) => {
  window.__tdSwap.frames.length = 0;
  window.__tdSwapRpcs.length = 0;
  const real = window.cachedRpc;
  window.cachedRpc = function (method, args) {
    const name = args && args.name;
    if (method === 'getCurrentWeather') {
      return new Promise((r) => setTimeout(() => r({ temp: 17, wind: 5, location: name }), ms));
    }
    return real.apply(this, arguments);
  };
  const canvas = document.getElementById('shell-canvas');
  const chip = canvas.querySelector('#td-env-loc-chips .td-env-loc-chip[data-loc-key="destination"]');
  const before = window.__tdSwap.snap();
  chip.click();
  window.__tdSwap.sample();
  await new Promise((r) => setTimeout(r, Math.max(120, ms - 120)));
  const during = window.__tdSwap.snap();
  await new Promise((r) => setTimeout(r, 400));
  window.cachedRpc = real;
  const frames = window.__tdSwap.frames.slice();
  return {
    before,
    duringFetch: during,
    frames,
    guidanceWhileLoading: frames.filter((f) => f.loading && !f.hidden).length,
  };
};

/** A place already on the device: the strip must never show, in any frame. */
const CACHED_SWAP = async () => {
  window.__tdSwap.frames.length = 0;
  window.__tdService = window.__tdWeatherService;
  window.__tdWeatherService = {
    getWeatherData: function (args) {
      return { location: (args && args.name) || '', current: { temp: 17, wind: 5 } };
    },
  };
  const canvas = document.getElementById('shell-canvas');
  const chip = canvas.querySelector('#td-env-loc-chips .td-env-loc-chip[data-loc-key="origin"]');
  chip.click();
  window.__tdSwap.sample();
  await new Promise((r) => setTimeout(r, 250));
  window.__tdSwap.sample();
  const frames = window.__tdSwap.frames.slice();
  const temp = canvas.querySelector('[data-bind="env-temp-now"]');
  window.__tdWeatherService = window.__tdService;
  return {
    frames,
    stripFrames: frames.filter((f) => !f.hidden).length,
    tempNow: temp ? String(temp.textContent).trim() : null,
  };
};

/** Tap a day chip (the multi-day strip) with the same recorder. */
const TAP_DAY = async ({ index, ms }) => {
  window.__tdSwap.frames.length = 0;
  const canvas = document.getElementById('shell-canvas');
  const days = [...canvas.querySelectorAll('[data-env-day], [data-env-preview-day], .td-env-day-chip, .td-env-days button')];
  const chip = days[index];
  if (!chip) return { error: 'no day chip at ' + index, count: days.length };
  window.__tdSwap.frames.push(window.__tdSwap.snap());
  chip.click();
  window.__tdSwap.sample();
  await new Promise((r) => setTimeout(r, ms));
  window.__tdSwap.sample();
  const frames = window.__tdSwap.frames.slice();
  const after = frames.slice(1);
  return {
    index,
    frames,
    guidanceFrames: after.filter((f) => !f.hidden && !f.loading && /Hit Refresh/.test(f.desc)).length,
    sawLoading: after.some((f) => f.loading),
  };
};

if (require.main === module) {
  (async () => {
    const harness = await startHarness();
    const browser = await launchAny();
    const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e.message || e)));

    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
    await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });
    await page.evaluate(() => {
      const canvas = document.getElementById('shell-canvas');
      if (typeof window.globalMountTripDesignerView === 'function') {
        window.globalMountTripDesignerView(canvas, { locale: 'en' });
      }
    });
    await page.waitForTimeout(900);

    const seeded = await page.evaluate(INSTALL);
    console.log('CHIPS');
    console.log(JSON.stringify(seeded, null, 2));

    // First swap: the place has never been fetched → loading, then data.
    const cold = await page.evaluate(TAP, { key: 'destination', ms: 2500 });
    console.log('\nSWAP → destination (nothing stored yet)');
    console.log(JSON.stringify(cold, null, 2));

    // Second swap: back to the origin, whose payload the cache holds.
    const warm = await page.evaluate(TAP, { key: 'origin', ms: 1500 });
    console.log('\nSWAP → origin (already fetched once)');
    console.log(JSON.stringify(warm, null, 2));

    // Third: forward again — now BOTH places are stored.
    const again = await page.evaluate(TAP, { key: 'destination', ms: 1500 });
    console.log('\nSWAP → destination (cached from the first tap)');
    console.log(JSON.stringify(again, null, 2));

    const day = await page.evaluate(TAP_DAY, { index: 0, ms: 700 });
    console.log('\nDAY CHIP → first day');
    console.log(JSON.stringify(day, null, 2));

    // A fetch that actually takes time (the harness's real one fails instantly,
    // which is the only reason the loading line was a blink above).
    const slow = await page.evaluate(SLOW, { ms: 1200 });
    console.log('\nSLOW FETCH → destination (1200ms)');
    console.log(JSON.stringify(slow, null, 2));
    console.log('VERDICT slow: loading-while-in-flight=' + (slow.duringFetch.loading && !slow.duringFetch.hidden)
      + ' guidance-while-loading=' + slow.guidanceWhileLoading);

    // The place is already on the device: no strip, no waiting.
    const cached = await page.evaluate(CACHED_SWAP);
    console.log('\nCACHED PLACE → origin');
    console.log(JSON.stringify(cached, null, 2));
    console.log('VERDICT cached: strip-frames=' + cached.stripFrames + ' temp=' + cached.tempNow);

    console.log('\nPAGE ERRORS: ' + (errors.length ? errors.join(' | ') : 'none'));
    await browser.close();
    // The harness is the spawned dev server: kill it, or it keeps the event loop
    // alive and the script never exits (the child stays up after the run).
    if (harness && typeof harness.kill === 'function') harness.kill();
  })();
}

module.exports = { INSTALL, TAP, TAP_DAY, SEED };
