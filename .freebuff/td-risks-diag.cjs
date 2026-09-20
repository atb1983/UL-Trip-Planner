'use strict';
/**
 * .freebuff/td-risks-diag.cjs — where do the Quick Risks chips come from when the
 * card has NO forecast for the selected place?
 *
 * User report: «here it says [Quick Risks with 5 "Hot day — up to 31/32/35/30/34°C"
 * MED chips] which is wrong. it is showing this when no forecast. this is a bug».
 *
 * So this seeds a multi-day trip whose selected place has no payload, renders the
 * card, and dumps the rendered chips plus EVERY seam `tdEnvDeriveRisks` reads —
 * each row with its own icon/severity/outsideTrip flags — so the leaking source is
 * named from data, not inferred.
 *
 * Run: node .freebuff/td-risks-diag.cjs
 */
const { startHarness, launchAny, PORT } = require('./td-area-settle.cjs');

const SEED = () => {
  const canvas = document.getElementById('shell-canvas');
  const st = window.__tripDesignerState;
  st.origin = 'Madrid'; st.originName = 'Madrid';
  st.originLat = 40.4168; st.originLon = -3.7038;
  st.destination = 'Yosemite'; st.destinationName = 'Yosemite';
  st.destinationLat = 37.8651; st.destinationLon = -119.5383;
  st.destinations = [];
  st.forecastSource = 'live';
  st.envForecastLoc = 'destination';
  const d = new Date();
  d.setDate(d.getDate() + 2);
  st.startDate = d.toISOString().slice(0, 16);
  st.durationDays = 2;
  // NO payload for the selected place: exactly the state the user reported.
  window.__tdLastWeatherData = null;
  window.__tdTripEnvelope = null;
  try { window.AppCache = { get: function () { return null; }, peek: function () { return null; }, put: function () {} }; } catch (_) {}
  window.tdRefreshEnvironmentPreview(canvas, st);

  const card = canvas.querySelector('#td-env-risks')
    || document.querySelector('#shell-inspector #td-env-risks');
  const list = card ? card.querySelector('#td-env-risks-list') : null;
  const chips = list ? [...list.querySelectorAll('.td-risk-chip')].map((c) => {
    const parts = [...c.querySelectorAll('span')].map((s) => String(s.textContent).trim());
    return { sev: c.getAttribute('data-sev'), day: c.getAttribute('data-day'), parts: parts };
  }) : null;

  const stripText = (el) => (el ? String(el.textContent).replace(/\s+/g, ' ').trim() : null);
  const empty = card && card.ownerDocument
    ? card.ownerDocument.querySelector('#td-env-empty') : null;

  // Every row shape the derive seam can consume, with its flags.
  const dump = (rows) => Array.isArray(rows)
    ? rows.map((r) => ({
        icon: r && r.icon, title: r && (r.title || r.label), severity: r && r.severity,
        outsideTrip: !!(r && r.outsideTrip), isOpportunity: !!(r && r.isOpportunity),
        isTacticalShift: !!(r && r.isTacticalShift), day: r && r.day,
      })) : rows;

  const out = {
    cardFound: !!card,
    hidden: card ? !!card.hidden : null,
    countBadge: card ? stripText(card.querySelector('#td-risks-count, #td-env-risks-count')) : null,
    chips: chips,
    emptyStrip: empty ? { hidden: !!empty.hidden, title: stripText(empty.querySelector('[data-bind="env-empty-title"]')), desc: stripText(empty.querySelector('[data-bind="env-empty-desc"]')) } : null,
    deriveRisks: dump(window.tdEnvDeriveRisks ? window.tdEnvDeriveRisks(st, null) : null),
    canonicalHazards: null,
    atAdvisories: null,
    insightsAdvisories: null,
    envelope: window.__tdTripEnvelope ? window.__tdTripEnvelope.hazards : null,
    payload: window.__tdLastWeatherData ? { location: window.__tdLastWeatherData.location, temp: window.__tdLastWeatherData.temp, days: (window.__tdLastWeatherData.days || []).length } : null,
  };
  try {
    out.canonicalHazards = dump(window.tdEnvWeatherRisks ? window.tdEnvWeatherRisks(st, null) : null);
  } catch (e) { out.canonicalHazards = 'threw: ' + e.message; }
  try {
    const draft = window.atReadTripDraft ? window.atReadTripDraft() : null;
    out.atAdvisories = dump(window.atDeriveAdvisories ? window.atDeriveAdvisories(draft) : null);
  } catch (e) { out.atAdvisories = 'threw: ' + e.message; }
  try {
    if (window.InsightsWidgetAdvisories && typeof window.InsightsWidgetAdvisories.derive === 'function') {
      var wData = null;
      if (typeof window.InsightsWidgetAdvisories.fetch === 'function') {
        try { wData = window.InsightsWidgetAdvisories.fetch(st); } catch (_) {}
      }
      out.insightsAdvisories = dump(window.InsightsWidgetAdvisories.derive(st, wData));
      out.insightsFetched = wData ? { location: wData.location, days: (wData.days || []).length, isDemo: !!(wData.isDemo || wData.demo) } : null;
    }
  } catch (e) { out.insightsAdvisories = 'threw: ' + e.message; }
  return out;
};

/**
 * The user's report needs the state that RENDERS chips: a multi-day trip whose
 * selected place has a payload (or not), with the widget/service holding some
 * other place's 5 hot days. This runs each candidate state and dumps what the
 * card renders plus every source row, so the leaking seam is named from data.
 */
const SCENARIO = (spec) => {
  const canvas = document.getElementById('shell-canvas');
  const st = window.__tripDesignerState;
  st.origin = 'Madrid'; st.originName = 'Madrid';
  st.originLat = 40.4168; st.originLon = -3.7038;
  st.destination = 'Yosemite'; st.destinationName = 'Yosemite';
  st.destinationLat = 37.8651; st.destinationLon = -119.5383;
  st.forecastSource = 'live';
  st.envForecastLoc = spec.loc || 'destination';
  const d = new Date();
  d.setDate(d.getDate() + (spec.startOffset == null ? 2 : spec.startOffset));
  st.startDate = d.toISOString().slice(0, 16);
  st.durationDays = spec.days || 2;

  // A 5-day payload with hot afternoons, shaped like the RPC's own days[].
  const mkDays = (n, loc) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      const day = new Date(); day.setDate(day.getDate() + i);
      const hourly = [];
      for (let h = 6; h <= 20; h += 2) {
        hourly.push({ time: String(h).padStart(2, '0') + ':00', temp: 30 + i + (h > 12 && h < 18 ? 2 : 0), rain: 0, wind: 8, uvi: 4 });
      }
      out.push({
        dt: Math.floor(day.getTime() / 1000), dateKey: day.toISOString().slice(0, 10),
        hourly: hourly, peak: { temp: 32 + i, wind: 12, rain: 0, uvi: 5 },
        actualLow: 18 + i, actualHigh: 33 + i,
      });
    }
    return out;
  };
  let payload = null;
  if (spec.payload === 'selected') {
    payload = { location: 'Yosemite', temp: 33, wind: 8, days: mkDays(5, 'Yosemite') };
  } else if (spec.payload === 'other') {
    // The widget's forced fetch can only leave the OTHER place's payload behind.
    payload = { location: 'Madrid', temp: 33, wind: 8, days: mkDays(5, 'Madrid') };
  }
  window.__tdLastWeatherData = payload;
  // Book the fetch key exactly as a real fetch does — that is what makes the
  // coverage check meaningful (an unbooked key is treated as covering).
  if (spec.payload === 'selected') window.__tdForecastOrigin = '37.8651,-119.5383';
  else if (spec.payload === 'other') window.__tdForecastOrigin = '40.4168,-3.7038';
  else delete window.__tdForecastOrigin;
  window.__tdTripEnvelope = null;
  if (payload) {
    // The device copy answers for the asked place → the prefill path.
    const store = { get: function () { return payload; }, peek: function () { return payload; }, put: function () {} };
    window.AppCache = store;
  }
  window.tdRefreshEnvironmentPreview(canvas, st);

  const card = canvas.querySelector('#td-env-risks');
  const list = card ? card.querySelector('#td-env-risks-list') : null;
  const chips = list ? [...list.querySelectorAll('.td-risk-chip')].map((c) => ({ sev: c.getAttribute('data-sev'), txt: String(c.textContent).replace(/\s+/g, ' ').trim() })) : null;
  const rows = (rs) => Array.isArray(rs) ? rs.map((r) => ({ i: r && r.icon, t: String((r && (r.title || r.label)) || ''), s: r && r.severity, o: !!(r && r.outsideTrip) })) : rs;
  return {
    spec: spec,
    cardHidden: card ? !!card.hidden : null,
    count: card ? String((card.querySelector('#td-risks-count') || {}).textContent || '').trim() : null,
    chips: chips,
    canonical: rows(window.tdEnvWeatherRisks ? window.tdEnvWeatherRisks(st, window.__tdLastWeatherData) : null),
    derived: rows(window.tdEnvDeriveRisks ? window.tdEnvDeriveRisks(st, window.__tdLastWeatherData) : null),
    atAdv: rows(window.atDeriveAdvisories ? window.atDeriveAdvisories(window.atReadTripDraft ? window.atReadTripDraft() : null) : null),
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
    const scenarios = [
      { name: 'A selected-place payload, 2-day trip', payload: 'selected', days: 2, startOffset: 2 },
      { name: 'B OTHER place payload (fetch key booked for it), 2-day trip', payload: 'other', days: 2, startOffset: 2 },
      { name: 'C no payload at all, 2-day trip', payload: null, days: 2, startOffset: 2 },
      { name: 'D selected-place payload, start TODAY (whole 5-day window)', payload: 'selected', days: 5, startOffset: 0 },
    ];
    for (const s of scenarios) {
      const res = await page.evaluate(SCENARIO, s);
      console.log('\n══ ' + s.name);
      console.log('   cardHidden=' + res.cardHidden + ' count=' + res.count);
      console.log('   CHIPS   ' + JSON.stringify(res.chips));
      console.log('   canon   ' + JSON.stringify(res.canonical));
      console.log('   derived ' + JSON.stringify(res.derived));
      console.log('   atAdv   ' + JSON.stringify(res.atAdv));
    }
    console.log('\nPAGE ERRORS: ' + (errors.length ? errors.join(' | ') : 'none'));
    await browser.close();
    if (harness && typeof harness.kill === 'function') harness.kill();
  })();
}

module.exports = { SEED };
