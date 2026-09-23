/**
 * PitchGuidePanel.tests.js — Full Campsite Pitch Guide & Simulator Panel tests.
 * ==============================================================================
 *
 * Run: node src/panels/PitchGuidePanel.tests.js
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const panelPath = path.join(__dirname, 'PitchGuidePanel.mjs');
const cssPath = path.join(__dirname, 'PitchGuidePanel.css');
const panelSrc = fs.readFileSync(panelPath, 'utf8');
const cssSrc = fs.readFileSync(cssPath, 'utf8');

function stripEsm(src) {
  return src.replace(/^\s*import\s+[^;]+;\s*$/gm, '').replace(/^\s*export\s+/gm, '');
}

// 1. Static source checks
assert.match(panelSrc, /window\.PitchGuidePanel\s*=/, 'PitchGuidePanel attached to window');
assert.match(panelSrc, /mount:\s*pitchGuidePanelMount/, 'mount method exported on PitchGuidePanel');
assert.match(panelSrc, /unmount:\s*pitchGuidePanelUnmount/, 'unmount method exported on PitchGuidePanel');
assert.match(panelSrc, /refresh:\s*pitchGuidePanelRefresh/, 'refresh method exported on PitchGuidePanel');
assert.match(panelSrc, /_pgRenderShelterCad/, 'shelter CAD renderer present');
assert.match(panelSrc, /Lanshan 1 Pro/, 'Lanshan 1 Pro shelter model included');
assert.match(panelSrc, /SURFACE_SCENARIOS/, 'surface scenarios present');
assert.match(panelSrc, /rocky|grass|river|shale|dirt/, 'all 5 surface scenarios defined');
assert.match(panelSrc, /_pgSetTimeOfDay/, 'time-of-day engine present');
assert.match(panelSrc, /_pgAeroStatus/, 'aerodynamic scoring present');
assert.match(panelSrc, /_pgComputePitchScore/, 'canonical pitch scorer used');
assert.match(panelSrc, /window\.pitchGuideOpenFullPanel\s*=/, 'full-modal opener attached to window');
assert.match(panelSrc, /window\.pitchGuideCloseFullPanel\s*=/, 'full-modal closer attached to window');
assert.match(panelSrc, /pitchGuideOpenFullPanel\(slotEl, props\)/, 'pitchGuideOpenFullPanel defined');
assert.match(panelSrc, /tent\.setAttribute\('transform', 'translate\('\s*\+\s*anchor\.x/, 'tent rotation applied as an SVG transform attribute (pivots at anchor, not viewBox centre)');
assert.match(panelSrc, /tent\.style\.transform = ''/, 'stale inline tent transform cleared so CSS cannot override the attribute');
assert.match(panelSrc, /doorAnnot\.setAttribute\('transform'/, 'door annotation moves via SVG transform attribute');
assert.match(panelSrc, /doorAnnot\.style\.transform = ''/, 'stale inline door transform cleared');
assert.match(panelSrc, /windAnnot\.setAttribute\('transform'/, 'windward annotation moves via SVG transform attribute');
assert.match(panelSrc, /windAnnot\.style\.transform = ''/, 'stale inline windward transform cleared');

// 2. CSS checks
assert.match(cssSrc, /\.pg-full-modal/, 'full-screen modal class defined in CSS');
assert.match(cssSrc, /\.pg-panel-wrap/, 'wrapper class defined in CSS');
assert.match(cssSrc, /\.pg-sim-container/, 'simulator container class defined in CSS');
assert.match(cssSrc, /\.pg-canvas-svg/, 'canvas SVG class defined in CSS');
assert.match(cssSrc, /\.pg-hud-br/, 'staking HUD class defined in CSS');
assert.match(cssSrc, /\.pg-env-grid/, 'env grid class defined in CSS');
assert.match(cssSrc, /data-pg-surface/, 'surface scenario tints defined in CSS');

// Canonical components (AGENTS.md §5.1/§5.2):
// - toolbar buttons reuse the canonical .ul-cta CTA primitive
// - range sliders are panel-scoped with a proper track/thumb + flex:1
// - every interactive control has a visible :focus-visible state
assert.match(cssSrc, /\.pg-tool-btn/, 'dense-toolbar sizing modifier defined');
assert.match(cssSrc, /\.time-slider/, 'time-of-day slider styled (flex:1 fills the bar)');
assert.match(cssSrc, /\.orient-range/, 'heading slider styled (flex:1 fills the strip)');
assert.match(cssSrc, /\.time-slider::-webkit-slider-thumb/, 'slider thumb styled');
assert.match(cssSrc, /\.pg-day-card:focus-visible/, 'day-card focus ring (native button)');
assert.match(cssSrc, /\.pg-accordion-head:focus-visible/, 'accordion head focus ring');
assert.match(cssSrc, /\.pg-overflow-item:focus-visible/, 'overflow item focus ring');
assert.match(cssSrc, /\.pg-time-overflow \.pg-tool-btn/, 'collapsed time menu trigger styled (Layers-like)');
assert.match(cssSrc, /\.pg-picker select:focus-visible/, 'picker select focus ring');
assert.match(cssSrc, /\.pg-hud-label/, 'HUD label typography class');
assert.match(cssSrc, /\.pg-aero-badge/, 'aero badge class (no inline styles)');

// Reduced motion covers the new transitions too (AGENTS.md §5.2)
assert.match(cssSrc, /prefers-reduced-motion: reduce[\s\S]*\.pg-day-card,/, 'reduced-motion kills day-card transition');

// Legacy _forms.css leak neutralization (AGENTS.md §5.2): the unscoped
// `input, select, button { padding:20px; margin-top:10px; width:100% }`
// + `button { margin-top:25px }` + global `select { height:48px }` rules
// in Styles.html push every un-reset control down / blow it up. The panel
// controls must self-neutralize.
// The selector-to-body gap may carry a comment, so tolerate it with [\s\S].
assert.match(cssSrc, /\.pg-picker select \{[\s\S]{0,400}margin: 0;[\s\S]{0,400}padding: 0;[\s\S]{0,400}width: auto;[\s\S]{0,400}height: auto;[\s\S]{0,400}line-height: normal;/, 'picker select neutralizes the 48px/full-width/padding leak');
assert.match(cssSrc, /appearance: none;/, 'picker select strips native arrow so it sits in the pill');
assert.match(cssSrc, /\.time-slider,\s*\.orient-range \{[\s\S]{0,400}padding: 0;[\s\S]{0,400}border: none;[\s\S]{0,400}width: auto;/, 'sliders neutralize the padding/border/width leak (stay 6px)');
assert.match(cssSrc, /\.pg-time-overflow \.pg-tool-btn \{[\s\S]{0,300}margin: 0;/, 'time menu trigger neutralizes the button margin-top leak');
assert.match(cssSrc, /\.pg-sim-container \.pg-slider-strip \{[\s\S]{0,200}padding: 6px 10px;/, 'modal heading strip compacted for a single row');
assert.match(cssSrc, /\.pg-overflow-item \{[\s\S]{0,400}margin: 0;/, 'overflow items neutralize the button margin-top leak');

// 3. Execution checks with sandbox
const sandbox = {
  window: {
    atReadTripDraft: function () {
      return { origin: 'Mount Whitney High Camp', startDate: '2026-08-22', durationDays: 2 };
    },
    __tdWeatherService: {
      getWeatherData: function () {
        return {
          current: { wind: 24, windDeg: 270, gust: 30, temp: 4, rain: 0 },
          days: [
            { current: { wind: 24, windDeg: 270, gust: 30, temp: 4, rain: 0 } },
            { current: { wind: 36, windDeg: 340, gust: 48, temp: 1, rain: 10 } }
          ]
        };
      }
    },
    globalRightInspector: {
      registerPanel: function (id, p) {
        sandbox.window._registeredPanel = { id, p };
      }
    }
  },
  console: console,
  document: {},
  Date: Date
};

vm.createContext(sandbox);
vm.runInContext(stripEsm(panelSrc), sandbox);

assert.ok(sandbox.window.PitchGuidePanel, 'PitchGuidePanel exists on window in sandbox');
assert.equal(typeof sandbox.window.PitchGuidePanel.mount, 'function', 'mount is a function');
assert.equal(typeof sandbox.window.PitchGuidePanel.unmount, 'function', 'unmount is a function');

// Test getContent / HTML structure
const html = sandbox.window.PitchGuidePanel.getContent();
assert.ok(html.includes('Interactive Campsite Blueprint'), 'HTML includes Interactive Campsite Blueprint');
assert.ok(html.includes('pg-day-card'), 'HTML includes multiday cards');
assert.ok(html.includes('pgShelterSelect'), 'HTML includes shelter picker');
assert.ok(html.includes('pgSurfaceSelect'), 'HTML includes surface scenario picker');
assert.ok(html.includes('Rocky Terrain'), 'HTML includes Rocky Terrain surface option');
assert.ok(html.includes('Exposed Dirt'), 'HTML includes Exposed Dirt surface option');
assert.ok(html.includes('pgTimeSlider'), 'HTML includes time-of-day slider');
assert.ok(html.includes('pgLayersDropdown'), 'HTML includes Layers overflow menu');
assert.ok(html.includes('pgPresetDropdown'), 'HTML includes Presets overflow menu');
assert.ok(html.includes('pgBtnTimeOverflow'), 'time presets collapse behind an overflow trigger');
assert.ok(html.includes('pgTimeDropdown'), 'HTML includes the time-of-day overflow menu');
assert.ok(!html.includes('class="pg-time-preset"'), 'time preset chips replaced by the overflow menu');
assert.ok(html.includes('🪨 Rocky Terrain'), 'surface options carry icons (e.g. rocky)');
assert.ok(html.includes('⛺ Normal Tent'), 'shelter options carry icons (e.g. tent)');
assert.ok(html.includes('pgStakingHud'), 'HTML includes staking HUD');
assert.ok(html.includes('pg-env-grid'), 'HTML includes env grid');

// Canonical components in the HTML:
// - day cards are native <button>s (keyboard a11y, AGENTS.md §5.2)
// - accordion heads are native <button>s with aria-controls
// - toolbar buttons use the canonical .ul-cta primitive
assert.ok(html.includes('<button type="button" class="pg-day-card'), 'day cards are native buttons');
assert.ok(html.includes('aria-pressed="true"'), 'day card carries aria-pressed state');
assert.ok(html.includes('class="pg-accordion-head"'), 'accordion head is a native button');
assert.ok(html.includes('aria-controls="pgAccTactical"'), 'accordion head has aria-controls');
// Advice count moved out of the body into the head, right of the title
// (user request): Tactical head → title → count chip → caret, before body.
const accOpen = html.indexOf('id="pgAccTactical"');
const headStart = html.indexOf('id="pgHeadTactical"', accOpen);
const titleIdx = html.indexOf('pg-accordion-title', headStart);
const countIdx = html.indexOf('pgAdviceCount', titleIdx);
const bodyIdx = html.indexOf('pg-accordion-body', headStart);
assert.ok(titleIdx !== -1 && countIdx > titleIdx && countIdx < bodyIdx,
  'advice count sits in the accordion head, right of the title');
assert.ok(html.includes('ul-cta ul-cta--sm pg-tool-btn'), 'Layers/Presets use canonical .ul-cta');
assert.ok(html.includes('ul-cta ul-cta--primary ul-cta--sm'), 'Auto-Align uses canonical primary .ul-cta');

// Missing live weather must not expose the mockup's campsite/scoring data.
const liveWeatherService = sandbox.window.__tdWeatherService;
sandbox.window.__tdWeatherService = { getWeatherData: function () { return null; } };
const noWeatherHtml = sandbox.window.PitchGuidePanel.getContent();
assert.ok(noWeatherHtml.includes('Live pitch conditions unavailable'), 'no-weather state explains missing live conditions');
assert.ok(!noWeatherHtml.includes('pg-day-card'), 'no-weather state omits fabricated itinerary cards');
assert.ok(!noWeatherHtml.includes('Interactive Campsite Blueprint'), 'no-weather state omits fabricated simulator markup');
sandbox.window.__tdWeatherService = liveWeatherService;

// Surface scenario data: each scenario has anchor, groundType, env, advice
assert.match(panelSrc, /anchor:\s*\{\s*x:\s*300,\s*y:\s*320\s*\}/, 'river scenario has its own shelter anchor');
assert.match(panelSrc, /dirt:\s*\{/, 'dirt scenario defined');

// Mount test with mock slot
let innerHTML = '';
const mockSlot = {
  get innerHTML() { return innerHTML; },
  set innerHTML(v) { innerHTML = v; },
  querySelectorAll: function () { return []; },
  querySelector: function () { return null; }
};

sandbox.window.PitchGuidePanel.mount(mockSlot);
assert.ok(innerHTML.length > 100, 'mount populated slot with markup');
assert.ok(innerHTML.includes('pgBtnAutoAlign'), 'Auto-Align button mounted');
assert.ok(innerHTML.includes('pgAngleSlider'), 'rotation slider mounted');
assert.ok(innerHTML.includes('pgTimeSlider'), 'time slider mounted');

sandbox.window.PitchGuidePanel.unmount(mockSlot);
assert.equal(innerHTML, '', 'unmount cleared the slot');

// Full-modal opener: guards against a bare document (no body) — returns
// false instead of throwing (mirrors the Gear Pack modal contract).
assert.equal(sandbox.window.pitchGuideOpenFullPanel(null, {}), false,
  'pitchGuideOpenFullPanel returns false without a real DOM');
assert.equal(typeof sandbox.window.pitchGuideCloseFullPanel, 'function',
  'pitchGuideCloseFullPanel is a function (safe no-op without a DOM)');
sandbox.window.pitchGuideCloseFullPanel(); // must not throw

// ── Regression: full panel must read the AT live bridge + the REAL trip
// origin (user report: panel showed dummy data while the Forecast widget
// showed live). The panel must (a) route through window.atWxService() so a
// legacy mock service left on the raw seam is reclaimed, and (b) fall back
// to the raw designer draft origin when the strict atReadTripDraft gate
// fails (designer auto-save is a no-op) instead of the unresolvable
// 'Current Location'.
let legacySeamReads = 0;
const bridgeCalls = [];
const bridgeService = {
  getWeatherData: function (origin, refresh, mode) {
    bridgeCalls.push({ origin: origin, mode: mode });
    return {
      current: { wind: 24, windDeg: 270, gust: 30, temp: 4, rain: 0 },
      days: [
        { current: { wind: 24, windDeg: 270, gust: 30, temp: 4, rain: 0 } },
        { current: { wind: 36, windDeg: 340, gust: 48, temp: 1, rain: 10 } },
      ],
    };
  },
};
const regSandbox = {
  window: {
    atReadTripDraft: function () { return null; }, // strict gate fails
    atWxService: function () { return bridgeService; },
    // A legacy mock-serving service left on the raw seam — must NOT be read.
    __tdWeatherService: {
      getWeatherData: function () { legacySeamReads++; return null; },
    },
    WeatherInteractor: undefined,
    localStorage: {
      getItem: function (k) {
        return k === 'td_shell_designer_draft'
          ? JSON.stringify({ origin: 'Real Origin', startDate: '2026-08-22' })
          : null;
      },
    },
    globalRightInspector: { registerPanel: function () {} },
  },
  console: console,
  document: {},
  Date: Date,
};
vm.createContext(regSandbox);
vm.runInContext(stripEsm(panelSrc), regSandbox);
const regHtml = regSandbox.window.PitchGuidePanel.getContent();
assert.ok(bridgeCalls.length === 1 && bridgeCalls[0].origin === 'Real Origin',
  'panel routes through atWxService() with the REAL draft origin (got ' + JSON.stringify(bridgeCalls) + ')');
assert.ok(legacySeamReads === 0,
  'stomped legacy seam on window.__tdWeatherService is never read (atWxService reclaims)');
assert.ok(regHtml.includes('pg-day-card'), 'live bridge data renders itinerary cards');
assert.ok(regHtml.includes('Real Origin'), 'day rows carry the real camp origin');

// Derived analysis & honesty cleanup (audit): factors + tactical advice are
// always estimated from the live conditions (never empty/canned), the two
// honesty notes render, and the blueprint no longer asserts fabricated
// elevation or moon data.
assert.ok(regHtml.includes('pg-factor-row'), 'live panel derives the 6 quality factors');
assert.ok(regHtml.includes('pg-factors-note'), 'factors section carries the estimates note');
assert.ok(regHtml.includes('pg-sim-note'), 'scenario-honesty note rendered');
assert.ok(regHtml.includes('role="img"') && regHtml.includes('aria-label="Campsite blueprint'),
  'blueprint svg exposes an accessible summary');
assert.ok(!regHtml.includes('2,420m') && !regHtml.includes('2,430m') && !regHtml.includes('2,410m'),
  'blueprint no longer prints fabricated elevations');
assert.ok(!regHtml.includes('SE (135°)'), 'no fabricated moon azimuth in the celestial HUD');
assert.ok(regHtml.includes('pg-advice-item'), 'derived tactical advice renders in live mode');

// ── Regression: itinerary respects the TRIP WINDOW + lunar seam (parity
// with the compact Pitch widget/drawer). A 1-day trip must render exactly
// one itinerary day even when the provider returns a longer horizon, and
// the AT lunar seam must populate the moon card/HUD with the real phase.
let winCalls = 0;
const winService = {
  getWeatherData: function () {
    return {
      current: { dt: 1780000000, wind: 10, temp: 5, rain: 0 },
      days: [
        { dt: 1780000000, current: { wind: 30, windDeg: 340, gust: 46, temp: 2, rain: 10 }, hourly: [] },
        { dt: 1780086400, current: { wind: 12, windDeg: 200, gust: 16, temp: 8, rain: 0 } },
      ],
    };
  },
};
const winSandbox = {
  window: {
    atReadTripDraft: function () { return { origin: 'Camp Site', startDate: '2026-08-22T12:00', durationDays: 1 }; },
    atWxService: function () { return winService; },
    atTripWindowDays: function (days, draft) {
      winCalls++;
      return (draft && draft.durationDays === 1) ? [days[0]] : days; // simulate a 1-day window
    },
    atComputeLunarPhase: function () { return { phaseName: 'Full Moon', illumination: 98, fraction: 0.5 }; },
    localStorage: { getItem: function () { return null; } },
    globalRightInspector: { registerPanel: function () {} },
  },
  console: console,
  document: {},
  Date: Date,
};
vm.createContext(winSandbox);
vm.runInContext(stripEsm(panelSrc), winSandbox);
const winHtml = winSandbox.window.PitchGuidePanel.getContent();
assert.ok(winCalls > 0, 'itinerary scopes the forecast through atTripWindowDays');
assert.equal((winHtml.match(/pg-day-card/g) || []).length, 1,
  '1-day trip renders exactly one itinerary day');
assert.ok(winHtml.includes('Full Moon 98%'), 'lunar seam populates the moon card/HUD with the real phase');
assert.ok(winHtml.includes('pg-factor-row'), 'windowed live data still derives factors');

// ── Regression: scenario content + panel copy localize to Spanish ──
const esDict = {
  'widget.pitch.day': 'Día {n}',
  'widget.pitch.tipsCount': '{n} CONSEJOS',
  'widget.pitch.surf.rocky.label': 'Terreno rocoso',
  'widget.pitch.surf.rocky.ground': 'Granito / grava · estacas con buen agarre',
  'widget.pitch.surf.rocky.water': 'Arroyo estacional cerca',
  'widget.pitch.surf.rocky.waterSub': 'Guía LNT: acampa a 60 m+ de las fuentes de agua',
  'widget.pitch.surf.rocky.tip1': 'Anclajes roca tipo deadman',
  'widget.pitch.canvasAria': 'Plano del campamento: escenario {surface}. {wind}Rumbo de la tienda: {deg} grados.',
  'widget.pitch.canvasAriaWind': 'Viento {dir} {speed}, ráfagas {gust}. ',
  'widget.pitch.moon.last': 'Cuarto menguante',
  'widget.pitch.night.wind': 'Viento',
  'widget.pitch.night.gusts': 'Ráfagas',
  'widget.pitch.night.temp': 'Temp',
  'widget.pitch.night.rain': 'Lluvia',
  'widget.pitch.night.daySum': 'Resumen del día',
  'widget.pitch.night.campAt': 'Acampada {t}',
  'widget.pitch.night.morning': 'Amanecer {t}',
  'widget.pitch.night.moonLabel': 'Luna · {m}',
};
const esService = {
  getWeatherData: function () {
    return {
      current: { wind: 24, windDeg: 270, gust: 30, temp: 4, rain: 0 },
      days: [{ current: { wind: 24, windDeg: 270, gust: 30, temp: 4, rain: 0 } }],
    };
  },
};
const esSandbox = {
  window: {
    atReadTripDraft: function () { return { origin: 'Real Origin', startDate: '2026-08-22T12:00', durationDays: 1 }; },
    atWxService: function () { return esService; },
    atComputeLunarPhase: function () { return { phaseName: 'Last Quarter', illumination: 46 }; },
    globalT: function (k) { return esDict[k]; },
    globalRightInspector: { registerPanel: function () {} },
  },
  console: console,
  document: {},
  Date: Date,
};
vm.createContext(esSandbox);
vm.runInContext(stripEsm(panelSrc), esSandbox);
const esHtml = esSandbox.window.PitchGuidePanel.getContent();
assert.ok(esHtml.includes('🪨 Terreno rocoso'), 'surface option label localized (Terreno rocoso)');
assert.ok(esHtml.includes('Día 1'), 'itinerary day label localized (Día 1)');
assert.ok(esHtml.includes('Arroyo estacional cerca'), 'env water value localized');
assert.ok(esHtml.includes('Guía LNT: acampa a 60 m+'), 'env water sub is LNT guidance, not a measured claim');
assert.ok(esHtml.includes('Granito / grava'), 'staking ground pill localized');
assert.ok(esHtml.includes('Anclajes roca tipo deadman'), 'scenario tactical tip localized');
assert.ok(esHtml.includes('CONSEJOS'), 'advice count localized');
assert.ok(esHtml.includes('Plano del campamento: escenario Terreno rocoso.'), 'blueprint aria summary localized');
assert.ok(esHtml.includes('Cuarto menguante 46%') && !esHtml.includes('Last Quarter'),
  'moon phase name localized (Cuarto menguante, not Last Quarter)');
assert.ok(esHtml.includes('Resumen del día') && esHtml.includes('pg-night-chip'),
  'day card shows the night block with a labeled time tag');
assert.ok(esHtml.includes('Viento') && esHtml.includes('Lluvia') && esHtml.includes('Temp'),
  'night chips spell out what the icons mean (Wind/Temp/Rain localized)');
assert.ok(esHtml.includes('74/100'), 'itinerary pill aggregates the six quality metrics (74/100, got ' +
  (esHtml.match(/pg-day-score[^>]*>([\d]+)\/100/) || ['', '?'])[1] + ')');
const fv = [];
let fm;
const fmRe = /pg-factor-val">(\d+)%</g;
while ((fm = fmRe.exec(esHtml)) !== null) fv.push(Number(fm[1]));
assert.ok(fv.length === 6, 'six factor bars rendered (' + fv.join(',') + ')');
const fAvg = Math.round(fv.reduce((a, b) => a + b, 0) / fv.length);
assert.ok(fAvg === 74, 'factor bars average equals the pill (74, got ' + fAvg + ')');

// ── Regression: tick-season sub-line in the Bug Activity env card ──
// The card must mirror the trip insight gate (Mar–Oct by the TRIP start
// month, camp temp unknown or > 4°C): a warm August night shows the 🕷️
// line, but a January trip and a cold (≤4°C) in-season night must not
// claim ticks. Copy reuses the trip insight's own keys (EN fallback when
// no locale dict is wired).
const tickEs = {
  'widget.insights.adv.tickSeason': 'La temporada de garrapatas está activa',
  'widget.insights.adv.tickSeasonSub': 'Haz revisiones corporales periódicas. Trata la ropa con permetrina si pasas por matorrales o hierba alta.',
};
function runTickSandbox(startDate, temp, dict) {
  const svc = {
    getWeatherData: function () {
      return {
        current: { wind: 8, windDeg: 200, temp: temp, rain: 0 },
        days: [{ current: { wind: 8, windDeg: 200, temp: temp, rain: 0 } }],
      };
    },
  };
  const sb = {
    window: {
      atReadTripDraft: function () { return { origin: 'Real Origin', startDate: startDate, durationDays: 1 }; },
      atWxService: function () { return svc; },
      globalT: function (k) { return (dict && dict[k]) || null; },
      globalRightInspector: { registerPanel: function () {} },
    },
    console: console,
    document: {},
    Date: Date,
  };
  vm.createContext(sb);
  vm.runInContext(stripEsm(panelSrc), sb);
  return sb.window.PitchGuidePanel.getContent();
}
const tickOn = runTickSandbox('2026-08-22T12:00', 18, tickEs);
assert.ok(tickOn.includes('pg-env-sub--tick'), 'warm August night renders the tick-season sub-line');
assert.ok(tickOn.includes('La temporada de garrapatas está activa'), 'tick title reuses the trip insight copy (Spanish)');
assert.ok(tickOn.includes('Haz revisiones corporales periódicas'), 'tick advice localized (Spanish)');
assert.ok(tickOn.includes('🦟'), 'mosquito label still rendered above the tick line');
assert.ok(!runTickSandbox('2026-01-15T12:00', 18, tickEs).includes('pg-env-sub--tick'),
  'January trip never claims tick season');
assert.ok(!runTickSandbox('2026-08-22T12:00', 2, tickEs).includes('pg-env-sub--tick'),
  'cold (≤4°C) in-season night suppresses the tick line');
const tickEn = runTickSandbox('2026-06-10T12:00', 22, null);
assert.ok(tickEn.includes('pg-env-sub--tick') && tickEn.includes('Tick season is active'),
  'EN fallback copy when no locale dict is wired');

// ── Regression: overnight-low chip in the timeline night block ──
// The day card's night block must surface the coldest forecast hour from
// that day's sunset through the NEXT day's sunrise (the night you sleep in
// the tent), taken from real hourly rows — never fabricated. Sandbox feeds
// two windowed days with hourly rows; day-0 evening cools 12→8°C and
// day-1 pre-dawn drops to 2°C at 05:00, so the chip must read 2°C · 05:00.
function runLowSandbox(dict) {
  const base = new Date(2026, 7, 22, 0, 0, 0).getTime() / 1000;
  const h = (day, hour) => base + day * 86400 + hour * 3600;
  const svc = {
    getWeatherData: function () {
      return {
        current: { wind: 8, windDeg: 200, temp: 14, rain: 0 },
        days: [
          {
            current: { wind: 8, windDeg: 200, temp: 12, rain: 0 },
            sunrise: '06:00',
            sunset: '20:00',
            hourly: [
              { dt: h(0, 20), temp: 12 },
              { dt: h(0, 21), temp: 11 },
              { dt: h(0, 22), temp: 10 },
              { dt: h(0, 23), temp: 8 }
            ]
          },
          {
            current: { wind: 6, windDeg: 200, temp: 4, rain: 0 },
            sunrise: '06:00',
            sunset: '20:30',
            hourly: [
              { dt: h(1, 0), temp: 6 },
              { dt: h(1, 1), temp: 5 },
              { dt: h(1, 2), temp: 4 },
              { dt: h(1, 3), temp: 3 },
              { dt: h(1, 4), temp: 2.2 },
              { dt: h(1, 5), temp: 2 },
              { dt: h(1, 6), temp: 3 }
            ]
          }
        ]
      };
    }
  };
  const sb = {
    window: {
      atReadTripDraft: function () { return { origin: 'Real Origin', startDate: '2026-08-22T12:00', durationDays: 2 }; },
      atWxService: function () { return svc; },
      globalT: function (k) { return (dict && dict[k]) || null; },
      globalRightInspector: { registerPanel: function () {} },
    },
    console: console,
    document: {},
    Date: Date,
  };
  vm.createContext(sb);
  vm.runInContext(stripEsm(panelSrc), sb);
  return sb.window.PitchGuidePanel.getContent();
}
const lowEs = {
  'widget.pitch.night.lowTag': 'Mínimo nocturno',
  'widget.pitch.day': 'Día {n}',
  'widget.pitch.night.campAt': 'Acampada {t}',
  'widget.pitch.night.morning': 'Amanecer {t}',
  'widget.pitch.night.wind': 'Viento',
  'widget.pitch.night.gusts': 'Ráfagas',
  'widget.pitch.night.temp': 'Temp',
  'widget.pitch.night.rain': 'Lluvia',
  'widget.pitch.night.daySum': 'Resumen del día',
  'widget.pitch.night.moonLabel': 'Luna · {m}',
};
const lowEsHtml = runLowSandbox(lowEs);
assert.ok(lowEsHtml.includes('pg-night-chip--low'), 'overnight-low chip rendered when hourly rows cover the window');
assert.ok(lowEsHtml.includes('Mínimo nocturno'), 'overnight-low tag localized (Mínimo nocturno)');
assert.ok(lowEsHtml.includes('2°C · 05:00'), 'chip shows the coldest pre-dawn hour of the real forecast (2°C at 05:00, got ' +
  (lowEsHtml.match(/pg-night-chip--low[^>]*>([^<]*)/) || ['', '?'])[1] + ')');
assert.ok(!lowEsHtml.includes('8°C · 23:00'), 'chip does not show the evening-cool low over the full night window');
const lowEnHtml = runLowSandbox(null);
assert.ok(lowEnHtml.includes('Overnight low') && lowEnHtml.includes('2°C · 05:00'),
  'EN fallback for the overnight-low chip');

// ── Regression: the simulator collapses, and the choice persists ──
// User request: "class="pg-sim-container" needs a collapsable / expandable
// toggle (other sections of the view also got the same toggle, so copy the
// style of those) . persist it". The disclosure is the accordions' shape — a
// native button head carrying aria-expanded/aria-controls, a `.collapsed` state
// on the container, the shared caret — and only the sim BODY folds.
assert.ok(/<button type="button" class="pg-sim-title-btn" id="pgSimToggle" aria-expanded="true" aria-controls="pgSimBody">/.test(html),
  'the simulator head is a real disclosure button (aria-expanded + aria-controls)');
assert.ok(/<div class="pg-sim-body" id="pgSimBody">[\s\S]*?pg-time-bar[\s\S]*?pg-canvas-wrap[\s\S]*?pg-slider-strip/.test(html),
  'the sim body wraps the time bar, the canvas and the slider strip (those are what fold)');
assert.ok(!/class="pg-sim-container collapsed"/.test(html),
  'the simulator ships EXPANDED, so a first-time user still sees the blueprint');
assert.ok(/\.pg-sim-container\.collapsed \.pg-sim-body\s*\{\s*display:\s*none/.test(cssSrc),
  'collapsed hides the body from the panel stylesheet (never an inline display)');
assert.ok(/\.pg-sim-container:not\(\.collapsed\) \.pg-sim-title-btn \.pg-caret[\s\S]{0,80}rotate\(180deg\)/.test(cssSrc),
  'the caret follows the open state (same caret the accordions use)');
assert.ok(/simOpen: _pgSimOpen/.test(panelSrc)
  && /if \(typeof p\.simOpen === 'boolean'\) _pgSimOpen = p\.simOpen;/.test(panelSrc)
  && /if \(simToggle && simBox\)/.test(panelSrc),
  'the collapse choice is persisted with the other prefs and restored on open');

// A stored closed state paints closed on the FIRST render (no flash of an open
// blueprint, and no dependence on the wiring having run).
function runPrefsSandbox(prefs) {
  const sb = {
    window: {
      atReadTripDraft: function () { return { origin: 'Real Origin', startDate: '2026-08-22T12:00', durationDays: 1 }; },
      atWxService: function () { return esService; },
      globalT: function () { return null; },
      globalRightInspector: { registerPanel: function () {} },
      localStorage: {
        getItem: function (k) { return k === 'td_pitch_guide_prefs' ? JSON.stringify(prefs) : null; },
        setItem: function () {}
      }
    },
    console: console,
    document: {},
    Date: Date,
  };
  vm.createContext(sb);
  vm.runInContext(stripEsm(panelSrc), sb);
  return sb.window.PitchGuidePanel.getContent();
}
const collapsedHtml = runPrefsSandbox({ simOpen: false });
assert.ok(/class="pg-sim-container collapsed"/.test(collapsedHtml)
  && /id="pgSimToggle" aria-expanded="false"/.test(collapsedHtml),
  'a stored collapsed choice opens collapsed with aria-expanded=false');

// ── Regression: the water card states the site, never a water plan ──
// User request: "remove the water recommendation". A dry-camp scene renders NO
// sub line, while genuine site guidance (the LNT setback) still reads.
assert.ok(!/id="pgEnvWaterSub"/.test(runPrefsSandbox({ surface: 'shale' })),
  'a dry-camp scenario renders no water advice line');
assert.ok(/id="pgEnvWaterSub"/.test(html),
  'site guidance that is not a water plan (the LNT setback) still renders');
assert.ok(/waterSub: '',/.test(panelSrc),
  'the water-carry strings are gone from the scenario data (one owner: hydration)');

// ── Regression: the heading tools are justified right ────────────────
assert.ok(/\.pg-sim-container \.pg-slider-strip #pgBtnAutoAlign\s*\{\s*margin-left:\s*auto/.test(cssSrc),
  'Auto-Align (and the presets menu after it) are pushed to the strip\u2019s right edge');

// ── Regression: the HUD wind follows the selected time, and is graded ──
// User request: "we need color gradign for the wind. also if available, we need
// to show the wind related to the selected time and day". The colour is the
// canonical WeatherGrades ladder, the value follows the SELECTED hour when the
// payload carries hourly rows, and the day's camp-hour figure is the fallback.
assert.ok(/hourly: Array\.isArray\(wd\.hourly\) \? wd\.hourly : null,/.test(panelSrc),
  'the itinerary day keeps its provider hourly rows (the HUD has something to follow)');
assert.ok(/_pgApplyHudWind\(slotEl, cur, minsOfDay\);/.test(panelSrc)
  && /function _pgApplyHudWind\(slotEl, day, minsOfDay\)/.test(panelSrc),
  'the time engine repaints the HUD wind for the selected day + hour');
assert.ok(/WG\.windColor\(kph\)/.test(panelSrc) && /kph < 12/.test(panelSrc),
  'the wind colour comes from the canonical grader (with its documented fallback)');
assert.ok(/var row = _pgNearestHourly\(day\.hourly, minsOfDay\);/.test(panelSrc)
  && /if \(speed == null\) return;/.test(panelSrc),
  'the nearest hourly row answers, and no measurement leaves the line as rendered');
assert.ok(/hud\.style\.color = color;/.test(panelSrc),
  'the value itself is tinted by the grade (the reading, not a decoration)');

// ── Regression: every SELECTION survives, and a seeded value does not ──
// User request: "all the selectiosn in the pitch guide should be preserved".
// Only a value the user moved is written; a value still seeded from the trip
// stays unpinned so the next trip opens on its own sunset and heading.
assert.ok(/if \(_pgTimeUserTouched\) prefs\.time = _activeTimeOfDay;/.test(panelSrc)
  && /if \(_pgRotationUserTouched\) prefs\.rotation = _activeRotation;/.test(panelSrc)
  && /if \(_pgDayUserTouched\) prefs\.dayIndex = _activeDayIndex;/.test(panelSrc),
  'only USER-MADE day/time/rotation choices reach the prefs key');
assert.ok(/if \(typeof p\.time === 'number'[\s\S]{0,220}_pgTimeUserTouched = true; _pgTimeInitialized = true;/.test(panelSrc)
  && /_pgRotationUserTouched = true; _pgRotationInitialized = true;/.test(panelSrc),
  'a restored choice comes back as user-chosen (the first-open seeding cannot overwrite it)');
assert.ok(/if \(!_pgRotationUserTouched\) _activeRotation = days\[idx\]\.optimalHeading;/.test(panelSrc),
  'a hand-set heading survives a day switch (same rule the time already followed)');
assert.ok(/timeSlider\.addEventListener\('change'/.test(panelSrc)
  && /angleSlider\.addEventListener\('change'/.test(panelSrc),
  'the sliders commit their choice when the drag ends (not on every frame)');
const restoredHtml = runPrefsSandbox({ time: 6.5, rotation: 90, dayIndex: 1 });
assert.ok(/id="pgTimeSlider"[^>]*value="6\.5"/.test(restoredHtml),
  'a stored time opens the slider on it (6.5)');
assert.ok(/id="pgAngleSlider"[^>]*value="90"/.test(restoredHtml),
  'a stored heading opens the slider on it (90°)');

// ── Regression: the user's own shelters join the shelter picker ──────
// User request: "if the user has shelters in the gear closet, add it to the list
// of pg-picker. and add a badge. the user´s shelter is the one shown as default.
// if multiple shelters try to see if the user has packed a shelter in his gear
// pack. if that is the case show a badge indicating it and that would be the one
// shown as default".
function runClosetSandbox(opts) {
  const closet = opts.closet || [];
  const packed = opts.packed || {};
  const sb = {
    window: {
      atReadTripDraft: function () { return { origin: 'Real Origin', startDate: '2026-08-22T12:00', durationDays: 1 }; },
      atWxService: function () { return esService; },
      globalT: function () { return null; },
      globalRightInspector: { registerPanel: function () {} },
      GearRepository: { getAll: function () { return closet; } },
      GearTaxonomy: { resolveCategory: function (it) { return (it && it.category) || 'Other'; } },
      localStorage: {
        getItem: function (k) {
          if (k === 'td_gear_checklist') return JSON.stringify(packed);
          if (k === 'td_pitch_guide_prefs') return opts.prefs ? JSON.stringify(opts.prefs) : null;
          return null;
        },
        setItem: function () {}
      }
    },
    console: console,
    document: {},
    Date: Date,
  };
  vm.createContext(sb);
  vm.runInContext(stripEsm(panelSrc), sb);
  return sb.window.PitchGuidePanel.getContent();
}
const CLOSET = [
  { name: 'Lanshan 1 Pro', category: 'Shelter', weight: 740 },
  { name: 'Sea to Summit Tarp', category: 'Shelter', weight: 280 },
  { name: 'Sun Hoody', category: 'Clothing', weight: 180 }
];
const closetHtml = runClosetSandbox({ closet: CLOSET, packed: { 'Lanshan 1 Pro': true } });
assert.ok(/value="closet:Lanshan 1 Pro"/.test(closetHtml), 'a closet shelter is an option in the shelter picker');
assert.ok(/Lanshan 1 Pro · 740g · PACKED/.test(closetHtml),
  'the PACKED closet shelter is badged in its own option');
assert.ok(/id="pgShelterBadge"/.test(closetHtml), 'the picker carries the packed badge');
assert.ok(closetHtml.indexOf('Sun Hoody') === -1, 'non-shelter closet items never enter the shelter picker');
assert.ok(closetHtml.indexOf('closet:Sea to Summit Tarp') !== -1, 'every closet shelter is offered, not just the packed one');
assert.ok(/value="closet:Lanshan 1 Pro" selected/.test(runClosetSandbox({
  closet: CLOSET, packed: {}, prefs: { shelterModel: 'Lanshan 1 Pro', shelterTouched: true }
})), 'a stored shelter model comes back selected (the user\u2019s shelter stays the default)');
const noClosetHtml = runClosetSandbox({ closet: [], packed: {} });
assert.ok(!/id="pgShelterBadge"/.test(noClosetHtml)
  && /value="normal" selected/.test(noClosetHtml)
  && noClosetHtml.indexOf('closet:') === -1,
  'no closet shelters → the built-in kits only, with no badge');
assert.ok(/if \(!_activeShelterModel && !_pgShelterUserTouched\) \{/.test(panelSrc)
  && /_pgDefaultClosetShelter\(closetNow\)/.test(panelSrc)
  && /if \(!stillThere\) _activeShelterModel = '';/.test(panelSrc),
  'the packed (else first) closet shelter is the default — never over a hand-made pick, and a shelter that left the closet releases it');

// ── Regression: every day card carries the SAME fields ───────────────
// User report: "if multiple days, we need to display the same fields. currently
// we show more info in the day 1 than in day 2". The night block always renders
// its four rows; a reading the payload does not cover is a placeholder chip, and
// a day with no following morning says so.
assert.ok((lowEnHtml.match(/class="pg-night-row"/g) || []).length === 8,
  'both day cards carry the same four night rows (got ' +
  (lowEnHtml.match(/class="pg-night-row"/g) || []).length + ')');
assert.ok(lowEnHtml.indexOf('Trip ends — no later morning') !== -1,
  'the last day\u2019s dawn row states that the trip has no later morning');
assert.ok(lowEnHtml.indexOf('Next morning') !== -1 && lowEnHtml.indexOf('Overnight low') !== -1,
  'the row labels are stated on every card (nothing is only implied by day 1)');

// ── Regression: the day card names the place, never raw coordinates ──
// User request: "if possible show the locaiton name instead of the coordinates".
function runOriginSandbox(origin, formatter) {
  const sb = {
    window: {
      atReadTripDraft: function () { return { origin: origin, startDate: '2026-08-22T12:00', durationDays: 1 }; },
      atWxService: function () { return esService; },
      globalT: function () { return null; },
      globalRightInspector: { registerPanel: function () {} },
      tdFormatLocation: formatter,
      localStorage: { getItem: function () { return null; }, setItem: function () {} }
    },
    console: console,
    document: {},
    Date: Date,
  };
  vm.createContext(sb);
  vm.runInContext(stripEsm(panelSrc), sb);
  return sb.window.PitchGuidePanel.getContent();
}
const namedCard = runOriginSandbox('38.9840,-3.9298', function () { return 'My location'; });
assert.ok(/class="pg-day-title">My location</.test(namedCard),
  'the camp title resolves through the canonical place formatter (My location)');
assert.ok(namedCard.indexOf('38.9840,-3.9298') === -1,
  'the raw coordinate pair never reaches the card title');
const rawCard = runOriginSandbox('Wild Camp', undefined);
assert.ok(/class="pg-day-title">Wild Camp</.test(rawCard),
  'without the formatter the place name still renders as given');

console.log('PitchGuidePanel.tests.js: All tests passed successfully.');
