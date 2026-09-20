'use strict';
/**
 * .freebuff/td-weather-args.cjs — the weather fetch's ARGS, observed on the
 * wire in the served app (headless Chromium + POST /api/rpc interception).
 *
 * User report: "I think there is an issue the way we get current weather. we
 * store the location name and coordinates. for getting the weather it is more
 * reliable if we send the coordinates" — with a server answer of
 * "Validation failed for 'getCurrentWeather': Invalid input: expected object,
 * received string" and a cache key of "madrid".
 *
 * Also checks the Quick Risks card in the same served app: with no weather
 * payload for the trip it may not render a dummy hazard.
 *
 * Run: node .freebuff/td-weather-args.cjs
 */
const { startHarness, launchAny, READ, PORT } = require('./td-area-settle.cjs');

let passed = 0;
const failures = [];
function ok(label, cond, detail) {
  if (cond) { passed++; console.log('  ✓ ' + label); }
  else { failures.push(label + (detail ? ' — ' + detail : '')); console.log('  ✗ ' + label + (detail ? ' — ' + detail : '')); }
}

const SETUP = (arg) => {
  const st = window.__tripDesignerState;
  st.forecastSource = 'live';
  st.origin = arg.origin;
  st.originName = arg.originName == null ? arg.origin : arg.originName;
  if (typeof arg.lat === 'number') { st.originLat = arg.lat; st.originLon = arg.lon; }
  else { delete st.originLat; delete st.originLon; }
  delete st.originObj;
  st.envForecastLoc = 'origin';
  window.__tdForecastOrigin = undefined;
  window.__tdForecastFetchTime = 0;
  window.__tdLastWeatherData = undefined;
  window.apiKeyPresent = true;
  try { window.localStorage.setItem('td_api_keys', JSON.stringify({ openweather: 'demo-key' })); } catch (_) {}
  return true;
};

const FIRE = () => {
  const canvas = document.getElementById('shell-canvas');
  window.tdRefreshForecastForLocation(canvas, window.__tripDesignerState, true);
  return true;
};

/** The Quick Risks chips as the card renders them (icon + label per chip). */
const RISKS = () => {
  const canvas = document.getElementById('shell-canvas');
  const html = canvas.querySelector('#td-env-risks-list');
  if (!html) return { missing: true, chips: [] };
  const chips = Array.from(html.querySelectorAll('.td-risk-chip')).map((c) => ({
    icon: (c.querySelector('.td-risk-ico') || {}).textContent || '',
    label: (c.querySelector('.td-risk-txt') || {}).textContent || '',
  }));
  const weather = chips.filter((c) => window.tdEnvIsWeatherAdvisory(c));
  return { missing: false, chips: chips, weather: weather };
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));

  const rpcCalls = [];
  page.on('request', (req) => {
    if (req.method() !== 'POST' || !/\/api\/rpc$/.test(req.url())) return;
    try {
      const body = JSON.parse(req.postData() || '{}');
      rpcCalls.push({ method: body.method, args: body.args });
    } catch (_) { /* not a JSON envelope */ }
  });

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

  // ── 1. Known coordinates → the RPC carries the object ─────────────────
  console.log('\n1. a trip whose start point has coordinates');
  await page.evaluate(SETUP, { origin: 'Madrid', originName: 'Madrid', lat: 40.4168, lon: -3.7038 });
  rpcCalls.length = 0;
  await page.evaluate(FIRE);
  await page.waitForTimeout(2500);
  const w1 = rpcCalls.filter((c) => c.method === 'getCurrentWeather');
  ok('getCurrentWeather fired', w1.length >= 1, JSON.stringify(rpcCalls.map((c) => c.method)));
  ok('its first arg is an object with numeric lat/lon',
    w1.length > 0 && w1[0].args && w1[0].args[0] && typeof w1[0].args[0] === 'object'
      && typeof w1[0].args[0].lat === 'number' && typeof w1[0].args[0].lon === 'number',
    JSON.stringify(w1[0] && w1[0].args));
  ok('no string arg is ever sent to a weather method',
    rpcCalls.every((c) => !/weather/i.test(String(c.method)) || typeof c.args[0] !== 'string'),
    JSON.stringify(rpcCalls.filter((c) => /weather/i.test(String(c.method))).map((c) => c.args)));

  // ── 2. Name only → coordinates are resolved first (or no call at all) ──
  console.log('\n2. a trip whose start point is only a NAME');
  await page.evaluate(SETUP, { origin: 'Madrid', originName: 'Madrid', lat: null });
  rpcCalls.length = 0;
  await page.evaluate(FIRE);
  await page.waitForTimeout(3000);
  const stringArgs = rpcCalls.filter((c) => /weather/i.test(String(c.method))
    && typeof c.args[0] === 'string');
  ok('a bare NAME never reaches a weather method (that was the HTTP 400)',
    stringArgs.length === 0, JSON.stringify(stringArgs));
  const w2 = rpcCalls.filter((c) => c.method === 'getCurrentWeather');
  console.log('   calls: ' + JSON.stringify(rpcCalls.map((c) => [c.method,
    typeof c.args[0] === 'object' ? { lat: c.args[0].lat, lon: c.args[0].lon } : c.args[0]])));
  ok('if the name was resolved, the call carries coordinates',
    w2.length === 0 || (w2[0].args[0] && typeof w2[0].args[0].lat === 'number'),
    JSON.stringify(w2[0] && w2[0].args));

  // ── 3. Quick Risks without a payload ──────────────────────────────────
  console.log('\n3. Quick Risks with NO weather payload for the trip');
  await page.evaluate(() => {
    const st = window.__tripDesignerState;
    // A real trip shape and a weather-free payload: exactly the state a failed
    // fetch leaves (the user report showed six near-duplicate heat chips here).
    st.origin = 'Madrid'; st.originName = 'Madrid';
    st.originLat = 40.4168; st.originLon = -3.7038;
    st.startDate = new Date(Date.now() + 86400000).toISOString().slice(0, 16);
    st.durationDays = 2;
    window.__tdLastWeatherData = undefined;
    window.tdRefreshEnvironmentPreview(document.getElementById('shell-canvas'), st);
    return true;
  });
  await page.waitForTimeout(600);
  const r = await page.evaluate(RISKS);
  console.log('   chips: ' + JSON.stringify(r.chips));
  ok('the risks list resolves', !r.missing);
  ok('no weather-derived dummy hazard is claimed without a payload',
    (r.weather || []).length === 0, JSON.stringify(r.weather));

  console.log('\nPAGE ERRORS: ' + (errors.length ? JSON.stringify(errors.slice(0, 4)) : 'none'));
  console.log('\n' + passed + ' passed, ' + failures.length + ' failed');
  failures.forEach((f) => console.log('  - ' + f));

  await browser.close();
  harness.kill();
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
