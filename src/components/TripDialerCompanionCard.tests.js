import test from 'node:test';
import assert from 'node:assert/strict';
import { computeCompanionReadiness, renderCompanionCardHtml, collectCompanionParams } from './TripDialerCompanionCard.mjs';

// The collector reads the app's canonical browser sources (window.localStorage,
// the weather bridge, the trip-state helper). The unit tests stub `window` so
// every surface that renders the card feeds it the same inputs.
function withWindow(win, fn) {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'window');
  const prev = globalThis.window;
  globalThis.window = win;
  try { return fn(); } finally {
    if (had) globalThis.window = prev;
    else delete globalThis.window;
  }
}

function mkLocalStorage(store) {
  return {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
}

test('TripDialerCompanionCard: collect gathers the canonical inputs for every surface', () => {
  const store = {
    td_gear_checklist: JSON.stringify({ Tent: true, Bag: true, Stove: false }),
    td_user_profile: JSON.stringify({ emergencyName: 'Jordan', emergencyPhone: '555' }),
    crew_explorers_list: JSON.stringify([{ id: 'h1', name: 'Alex', isActive: true }]),
    crew_partners_list: JSON.stringify([{ id: 'p1', name: 'Rex', type: 'partner', isActive: true }]),
  };
  const params = withWindow({
    localStorage: mkLocalStorage(store),
    __tdWeatherService: { getWeatherData: () => ({ current: { temp: 18, wind: 12 } }) },
    atDeriveTripState: () => 'pre-deploy',
    atHazardsNeedAcknowledgement: () => false,
  }, () => collectCompanionParams(
    { origin: 'Sierra', startDate: '2099-04-10T06:00', crew: 'h1,p1' },
    { isPluginEnabled: () => true }
  ));

  assert.equal(params.phase, 'prep', 'phase derives from the trip state machine');
  assert.deepEqual(params.gear, { packed: 2, total: 3 }, 'gear reads the canonical checklist');
  assert.equal(params.crewTxt, '1 pet', 'crew counts only the SELECTED crew members');
  assert.equal(params.env.peakWind, 12, 'peak wind comes from the weather bridge');
  assert.ok(params.env.weatherData, 'live weather payload rides into env');
  assert.equal(params.env.emergencyContact.name, 'Jordan', 'emergency contact reads the profile');
  assert.equal(params.env.hazardsNeedAck, false, 'hazard-ack reads the live confirm state');
  assert.match(params.departs, /^\d+d left$/, 'departs is a real countdown');

  const html = renderCompanionCardHtml(params);
  assert.match(html, /2 of 3 gear packed/);
  assert.match(html, /1 pet/);
  assert.match(html, /Trip Dialer/);
});

test('TripDialerCompanionCard: collect honours plugin gates, state + overrides', () => {
  const store = {};
  // adventureTeam off → crew cell never inflates from the stored roster.
  const offCrew = withWindow({ localStorage: mkLocalStorage(store) }, () => collectCompanionParams(
    { origin: 'Sierra', crew: 'h1,p1' },
    { isPluginEnabled: (id) => id !== 'adventureTeam' }
  ));
  assert.equal(offCrew.crewTxt, '', 'adventureTeam off → no crew text');

  // State override + explicit weather overrides (widgets already hold them).
  const active = withWindow({ localStorage: mkLocalStorage(store) }, () => collectCompanionParams(
    { origin: 'Sierra' },
    { state: 'active', weatherData: { current: { wind: 30 } }, peakWind: 30, hazardsNeedAck: true }
  ));
  assert.equal(active.phase, 'active');
  assert.equal(active.env.peakWind, 30, 'explicit peakWind wins over derivation');
  assert.equal(active.env.hazardsNeedAck, true, 'explicit hazard-ack wins over derivation');

  const done = withWindow({ localStorage: mkLocalStorage(store) }, () => collectCompanionParams(
    { origin: 'Sierra' }, { state: 'complete' }
  ));
  assert.equal(done.phase, 'wrap', 'completed trip collects the wrap phase');
});

test('TripDialerCompanionCard: calculates readiness & radar state correctly', () => {
  const draft = { origin: 'Trailhead', startDate: '2028-09-01T08:00:00' };
  const gear = { packed: 2, total: 3 };
  const env = {
    isPluginEnabled: () => true,
    weatherData: { temp: 20 },
    peakWind: 10,
    emergencyContact: { name: 'Alex' },
    hazardsNeedAck: false
  };

  const result = computeCompanionReadiness(draft, gear, env);
  assert.equal(result.pct, 80);
  assert.equal(result.blocker.icon, '🎒');
  assert.equal(result.blocker.label, '2 of 3 gear packed');
  assert.equal(result.pillars.route, true);
  assert.equal(result.pillars.weather, true);
  assert.equal(result.pillars.gear, false);
  assert.equal(result.pillars.pitch, true);
  assert.equal(result.pillars.sos, true);

  const html = renderCompanionCardHtml({ draft, gear, env, departs: '3d left' });
  assert.match(html, /br-card--tripprep/);
  assert.match(html, /br-micro-radar/);
  assert.match(html, /2 of 3 gear packed/);
  assert.match(html, /80% Ready/);
  assert.match(html, /3d left/);
});

test('TripDialerCompanionCard: 100% readiness when all items packed', () => {
  const draft = { origin: 'Trailhead', startDate: '2028-09-01T08:00:00' };
  const gear = { packed: 3, total: 3 };
  const env = {
    isPluginEnabled: () => true,
    weatherData: { temp: 20 },
    peakWind: 10,
    emergencyContact: { name: 'Alex' },
    hazardsNeedAck: false
  };

  const result = computeCompanionReadiness(draft, gear, env);
  assert.equal(result.pct, 100);
  assert.equal(result.blocker, null);

  const html = renderCompanionCardHtml({ draft, gear, env, departs: 'Today' });
  assert.match(html, /100% Ready/);
  assert.match(html, /No blockers — ready to depart/);
});

test('TripDialerCompanionCard: departure countdown is sub-day aware', () => {
  const store = {};
  const collect = (startIso) => withWindow({
    localStorage: mkLocalStorage(store),
    atDeriveTripState: () => 'pre-deploy',
    atHazardsNeedAcknowledgement: () => false,
    atTripRangeLabel: () => 'Aug 23 10:00 – Aug 25 18:00',
  }, () => collectCompanionParams({ origin: 'Sierra', startDate: startIso }, { isPluginEnabled: () => true }));

  // Minutes away: the old whole-day rounding collapsed this to "1d left".
  const minutes = collect(new Date(Date.now() + 10 * 60000).toISOString());
  assert.match(minutes.departs, /^in \d+m$/, 'minutes-away departure counts minutes (got ' + minutes.departs + ')');

  // Hours away (under a day) counts hours + minutes.
  const hours = collect(new Date(Date.now() + 3 * 3600000 + 20 * 60000).toISOString());
  assert.match(hours.departs, /^in 3h \d+m$/, 'sub-day departure counts hours + minutes (got ' + hours.departs + ')');

  // Multi-day keeps the day countdown (no regression).
  const days = collect(new Date(Date.now() + 3 * 86400000).toISOString());
  assert.match(days.departs, /^\d+d left$/, 'multi-day departure still reads Nd left (got ' + days.departs + ')');

  // Already departed → Today.
  const past = collect(new Date(Date.now() - 60000).toISOString());
  assert.equal(past.departs, 'Today', 'passed start reads Today');
});

test('TripDialerCompanionCard: Window cell carries the canonical trip range', () => {
  const store = {};
  const params = withWindow({
    localStorage: mkLocalStorage(store),
    atDeriveTripState: () => 'pre-deploy',
    atHazardsNeedAcknowledgement: () => false,
    atTripRangeLabel: () => 'Aug 23 10:00 – Aug 25 18:00',
  }, () => collectCompanionParams(
    { origin: 'Sierra', startDate: '2099-08-23T10:00', durationDays: 3 },
    { isPluginEnabled: () => true }
  ));
  assert.equal(params.tripWindow, 'Aug 23 10:00 – Aug 25 18:00',
    'collector forwards the canonical atTripRangeLabel (departure + return date/time)');

  const html = renderCompanionCardHtml(Object.assign({}, params, {
    gear: { packed: 1, total: 2 },
  }));
  assert.match(html, /Window/, 'the Window cell renders');
  assert.match(html, /Aug 23 10:00 – Aug 25 18:00/, 'the Window cell shows the departure + return date/time');

  // No seam / no start → the cell is omitted rather than fabricated.
  const noSeam = withWindow({ localStorage: mkLocalStorage(store) }, () => collectCompanionParams(
    { origin: 'Sierra' }, { isPluginEnabled: () => true }
  ));
  assert.equal(noSeam.tripWindow, '', 'no range seam → empty tripWindow');
  assert.doesNotMatch(renderCompanionCardHtml(Object.assign({}, noSeam, { gear: { packed: 0, total: 0 } })), /br-tp-lbl"><span class="br-tp-ico" aria-hidden="true">🗓️/,
    'no Window cell when there is no range');
});

// ── i18n (audit 2026-09 D6) ─────────────────────────────────────────────
// The card renders in the Briefing side panel AND the Active Trip inspector
// and used to be English-only in both locales. These assertions drive the
// canonical companion keys from js/i18n-dict.mjs so a regression (missing
// key, wrong dict branch, dropped translation) fails here.
async function companionDict() {
  const dict = (await import('../../js/i18n-dict.mjs')).default;
  const out = {};
  for (const k of Object.keys(dict.en)) {
    if (k.indexOf('dashboard.widget.tripDialerCompanion.') === 0) {
      out[k] = { en: dict.en[k], es: dict.es[k] };
    }
  }
  return out;
}

function renderIn(locale, i18nDict) {
  const store = {
    // The canonical locale key every surface persists (Dialog.html::tdGetLocale).
    td_locale: locale,
    td_gear_checklist: JSON.stringify({ Tent: true, Bag: false }),
    crew_explorers_list: JSON.stringify([{ id: 'h1', name: 'Alex', isActive: true }]),
  };
  return withWindow({
    localStorage: mkLocalStorage(store),
    i18nDict: i18nDict,
    navigator: { language: locale },
    atDeriveTripState: () => 'pre-deploy',
    atHazardsNeedAcknowledgement: () => false,
    atTripRangeLabel: () => '23 ago 10:00 – 25 ago 18:00',
  }, () => renderCompanionCardHtml(collectCompanionParams(
    { origin: 'Sierra', destination: 'Lakes', startDate: '2099-08-23T10:00', crew: 'h1' },
    { isPluginEnabled: () => true }
  )));
}

test('TripDialerCompanionCard: renders Spanish copy through window.i18nDict', async () => {
  const dict = await companionDict();
  assert.ok(Object.keys(dict).length >= 25, 'companion keys exist in the canonical dict (' + Object.keys(dict).length + ')');
  for (const k of Object.keys(dict)) {
    assert.equal(typeof dict[k].es, 'string', k + ' carries a Spanish value');
  }

  const es = renderIn('es', dict);
  assert.match(es, /Sintonizador de Viaje/, 'card title localized');
  assert.match(es, /Ruta/, 'radar pillar labels localized');
  assert.match(es, /aria-label="Resumen de preparación de 5 pilares"/, 'radar aria-label localized');
  assert.match(es, /Sale<\/span>/, 'Departs cell label localized');
  assert.match(es, /Revisa el pronóstico/, 'blocker pillar label localized');
  assert.match(es, /1\/2 empaq\./, 'gear cell localized');
  assert.match(es, /quedan \d+ d/, 'departure countdown localized');
  assert.doesNotMatch(es, /No blockers/, 'no English leakage');

  // Fully-ready trip → the all-clear line is localized too (it only renders
  // when no pillar is blocking).
  const store = {
    td_locale: 'es',
    td_gear_checklist: JSON.stringify({ Tent: true, Bag: true }),
    td_user_profile: JSON.stringify({ emergencyName: 'Alex', emergencyPhone: '555' }),
  };
  const esReady = withWindow({
    localStorage: mkLocalStorage(store),
    i18nDict: dict,
    __tdWeatherService: { getWeatherData: () => ({ current: { temp: 18, wind: 5 } }) },
    atDeriveTripState: () => 'pre-deploy',
    atHazardsNeedAcknowledgement: () => false,
  }, () => renderCompanionCardHtml(collectCompanionParams(
    { origin: 'Sierra', startDate: '2099-08-23T10:00' },
    { isPluginEnabled: () => true }
  )));
  assert.match(esReady, /Sin bloqueos — listo para salir/, 'all-clear blocker line localized');
  assert.match(esReady, /100% Listo/, 'ready pill localized');

  const en = renderIn('en', dict);
  assert.match(en, /Trip Dialer/, 'English title from the same dict');
  assert.match(en, /Departs<\/span>/, 'English cell label');
  assert.match(en, /Review the forecast/, 'English blocker pillar label');
  assert.match(en, /\d+d left/, 'English countdown');
});

test('TripDialerCompanionCard: missing dict entries degrade to the English fallback', () => {
  const html = renderIn('es', {});
  assert.match(html, /Trip Dialer/, 'no dict → English fallback title (never a raw key)');
  assert.match(html, /1\/2 pkd/, 'no dict → English fallback gear cell');
  assert.match(html, /Review the forecast/, 'no dict → English fallback pillar label');
  assert.doesNotMatch(html, /dashboard\.widget\.tripDialerCompanion/, 'raw keys never leak into the DOM');
});

// The card's blocker must be the SAME pillar the compact widget names. The two
// used to differ purely because their pillar arrays were ordered differently
// (audit 2026-09); the shared order is route → weather → gear → pitch → sos.
test('TripDialerCompanionCard: blocker order matches the widget readiness order', () => {
  const draft = { origin: 'Trailhead', startDate: '2028-09-01T08:00:00' };
  const env = { isPluginEnabled: () => true, emergencyContact: { name: 'Alex' } };

  // Weather unknown AND gear incomplete → weather wins (it is ranked first).
  const weatherFirst = computeCompanionReadiness(draft, { packed: 1, total: 3 }, env);
  assert.equal(weatherFirst.blocker.key, 'weather', 'weather outranks gear as the blocker');

  // Weather satisfied → gear becomes the blocker, ahead of pitch and SOS.
  const gearNext = computeCompanionReadiness(draft, { packed: 1, total: 3 }, {
    isPluginEnabled: () => true,
    weatherData: { temp: 18 },
    peakWind: 10,
    emergencyContact: { name: 'Alex' },
    hazardsNeedAck: false,
  });
  assert.equal(gearNext.blocker.key, 'gear', 'gear becomes the blocker once weather is satisfied');

  // Always-applicable order is route → weather → gear → pitch → sos.
  const keys = computeCompanionReadiness(draft, { packed: 0, total: 0 }, env).pillars;
  assert.deepEqual(Object.keys(keys).sort(), ['gear', 'pitch', 'route', 'sos', 'weather'],
    'the readiness map exposes all five canonical pillar keys');
});
