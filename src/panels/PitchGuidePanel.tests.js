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

// Wind grading / live day+time read-out (user requests): one shared palette
// (WeatherGrades) and one resolver, so the canvas HUD and the compass agree.
assert.match(panelSrc, /function _pgWindColor/, 'wind severity grading present');
assert.match(panelSrc, /window\.WeatherGrades/, 'wind grading delegates to the canonical WeatherGrades bridge');
assert.match(panelSrc, /function _pgWindAt/, 'wind-at-a-moment resolver present');
assert.match(panelSrc, /function _pgUpdateWindHud/, 'live wind HUD updater present');
assert.match(panelSrc, /data-grad="wind"/, 'wind value carries the data-grad contract');
assert.match(panelSrc, /_pgUpdateWindHud\(slotEl\);/,
  'the time-of-day engine repaints the wind HUD (wind follows the selected hour)');

// Owned shelters + the canonical packed-state key + persisted selections.
assert.match(panelSrc, /function _pgOwnedShelters/, 'owned shelters read from the gear closet');
assert.match(panelSrc, /td_gear_checklist/, 'packed state read from the canonical checklist key');
assert.match(panelSrc, /function _pgDefaultShelterKey/, 'packed-first shelter default resolver present');
assert.match(panelSrc, /function _pgTripLocations/, 'trip locations enumerated for the picker');
assert.match(panelSrc, /td_pitch_guide_prefs/, 'selection prefs key present');
assert.match(panelSrc, /trip: _pgPrefsTripKey,\s*\n\s*surface: _activeSurface,\s*\n\s*shelter: _activeShelter,/,
  'the trip scope, surface and shelter are persisted');
assert.match(panelSrc, /layers: \{ wind: _showWindlines, sun: _showCelestial, hazards: _showHazards \},/,
  'the wind / celestial / hazard layer toggles are persisted');
assert.match(panelSrc, /shelterTouched: _pgShelterTouched,/,
  'whether the shelter was CHOSEN is persisted (the default must not read as a choice)');
assert.match(panelSrc, /sim: _showSimulator,\s*\n\s*shelterTouched: _pgShelterTouched,\s*\n\s*day: _activeDayIndex,\s*\n\s*time: _activeTimeOfDay,\s*\n\s*rotation: _activeRotation,\s*\n\s*location: _activeLocationId/,
  'every selection (sim / shelter / day / time / rotation / location) is persisted');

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
assert.match(cssSrc, /\.pg-hud-value\[data-grad="wind"\] \{[\s\S]{0,80}color: var\(--gx/, 'wind value graded through --gx');
assert.match(cssSrc, /\.pg-sim-collapsed \.pg-sim-body \{[\s\S]{0,60}display: none/, 'collapsed blueprint hides its body by class (one owner)');
assert.match(cssSrc, /\.pg-slider-strip #pgBtnAutoAlign \{[\s\S]{0,80}margin-left: auto/, 'Auto-Align + Presets hug the right edge of the heading strip');
assert.match(cssSrc, /\.pg-shelter-badge \{/, 'owned/packed shelter badge styled');
assert.match(cssSrc, /\.pg-sim-toggle:focus-visible/, 'blueprint toggle has a visible focus ring');
assert.match(cssSrc, /prefers-reduced-motion: reduce[\s\S]*\.pg-sim-toggle,/, 'reduced-motion kills the blueprint toggle transition');
assert.ok(!/\.pg-day-title/.test(cssSrc) && !panelSrc.includes('pg-day-title'),
  'the per-card location title is retired (the ribbon states the location once)');
assert.ok(!/waterSub/.test(panelSrc), 'no water-recommendation data remains');

// EN + ES copy for every new string (AGENTS.md §5.5) — one dict entry line each,
// appearing exactly twice (English + Spanish).
const dictSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
['widget.pitch.location', 'widget.pitch.locationAria', 'widget.pitch.shelterOwned',
  'widget.pitch.shelterPacked', 'widget.pitch.shelterBadgeTitle', 'widget.pitch.kitOwned',
  'widget.pitch.sim.toggle', 'widget.pitch.sim.toggleShort'].forEach(function (key) {
  const hits = (dictSrc.match(new RegExp("'" + key.replace(/\./g, '\\.') + "':", 'g')) || []).length;
  assert.equal(hits, 2, key + ' has EN + ES entries (got ' + hits + ')');
});
assert.ok(!/'widget\.pitch\.surf\.[a-z]+\.waterSub'/.test(dictSrc),
  'water-recommendation copy removed from the dictionary (EN + ES)');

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
// Water recommendation RETIRED (user request): the card states proximity only.
assert.ok(!/pgEnvWaterSub/.test(esHtml) && !panelSrc.includes('waterSub'),
  'no water recommendation line remains (card states proximity only)');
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

// ── Regression: every selection is preserved, the shelter picker carries the
// user's OWN closet shelters (badged, the packed one default), the location
// picker appears for a multi-location trip, the blueprint collapses, and the
// wind HUD reads the SELECTED day + hour through the canonical palette.
//
// These sandboxes give the panel a small DOM of stubs so the LIVE updates are
// observable (mount + the time-of-day engine repaint those nodes).
function elStub() {
  var el = {
    textContent: '',
    value: '',
    _style: {},
    attrs: {},
    classList: { toggle: function () {}, add: function () {}, remove: function () {} },
    addEventListener: function () {},
    setAttribute: function (k, v) { this.attrs[k] = v; },
    getAttribute: function (k) { return this.attrs[k]; },
    style: null
  };
  el.style = { setProperty: function (k, v) { el._style[k] = v; }, transform: '' };
  return el;
}
function slotWithDom() {
  var els = {
    '#pgHudWind': elStub(),
    '#pgHudLoc': elStub(),
    '#pgCompassArrow': elStub(),
    '.pg-canvas-svg': elStub()
  };
  var slot = {
    _html: '',
    _els: els,
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = v; },
    querySelector: function (sel) { return els[sel] || null; },
    querySelectorAll: function () { return []; }
  };
  return slot;
}

function buildSelectionSandbox(prefs, draft) {
  var base = new Date(2026, 7, 22, 0, 0, 0).getTime() / 1000;
  var h = function (day, hour) { return base + day * 86400 + hour * 3600; };
  var store = {
    'td_pitch_guide_prefs': JSON.stringify(prefs),
    'td_gear_closet': JSON.stringify([
      { name: 'Zpacks Duplex', category: 'Shelter', weight: 560, weightType: 'carry' },
      { name: 'Copper Spur 2', category: 'Sleep 🛌', subcategory: 'Sleep 🛌>Tent', weight: 1400 }
    ]),
    'td_gear_checklist': JSON.stringify({ 'Zpacks Duplex': true })
  };
  var svc = {
    getWeatherData: function () {
      return {
        current: { wind: 24, windDeg: 270, gust: 30, temp: 4, rain: 0 },
        days: [
          {
            current: { wind: 24, windDeg: 270, gust: 30, temp: 4, rain: 0 },
            sunrise: '06:00', sunset: '20:00',
            hourly: [
              { dt: h(0, 20), temp: 12, wind: 20, gust: 25, windDeg: 250, rain: 0 },
              { dt: h(0, 21), temp: 11, wind: 50, gust: 60, windDeg: 90, rain: 0 }
            ]
          },
          { current: { wind: 36, windDeg: 340, gust: 48, temp: 1, rain: 10 }, sunrise: '06:00', sunset: '20:30' }
        ]
      };
    }
  };
  var sb = {
    window: {
      atReadTripDraft: function () { return draft; },
      atWxService: function () { return svc; },
      // The canonical trip-point enumeration (stubbed — its own contract is
      // pinned by js/route-ui-helpers.tests.js).
      RouteUiHelpers: {
        orderedTripPoints: function () {
          return [{ lat: 39.05, lon: -3.85, name: 'Malagon' }, { lat: 40.4, lon: -3.7, name: 'Madrid' }];
        }
      },
      localStorage: {
        getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
        setItem: function (k, v) { store[k] = String(v); },
        removeItem: function (k) { delete store[k]; }
      },
      globalRightInspector: { registerPanel: function () {} }
    },
    console: console,
    document: {},
    Date: Date
  };
  vm.createContext(sb);
  vm.runInContext(stripEsm(panelSrc), sb);
  return { sb: sb, store: store };
}

const TRIP_A = { origin: 'Malagon', originName: 'Malagon', startDate: '2026-08-22T12:00', durationDays: 2 };
const SAVED_PREFS = {
  trip: '2026-08-22T12:00|Malagon|2',
  surface: 'grass',
  shelter: 'own:Zpacks Duplex',
  layers: { wind: false, sun: true, hazards: true },
  sim: false,
  day: 0,
  time: 21,
  rotation: 100,
  location: 'Madrid'
};

// A) Same trip → every persisted selection comes back.
const sandboxA = buildSelectionSandbox(SAVED_PREFS, TRIP_A);
const slotA = slotWithDom();
sandboxA.sb.window.PitchGuidePanel.mount(slotA);
const htmlA = slotA.innerHTML;
assert.ok(htmlA.includes('value="own:Zpacks Duplex" selected'),
  'the user\'s OWN shelter is the default selection (persisted)');
assert.ok(htmlA.includes('value="own:Copper Spur 2"') && htmlA.includes('Copper Spur 2 · Owned'),
  'every closet shelter is offered and marked Owned (legacy Sleep>Tent reclassified)');
assert.ok(htmlA.includes('pg-shelter-badge--packed') && htmlA.includes('In pack'),
  'the shelter this trip\'s pack holds carries the In pack badge');
assert.ok(htmlA.includes('id="pgLocationSelect"') && htmlA.includes('value="Madrid" selected'),
  'a multi-location trip gets a picker, restored to the saved location');
assert.ok(htmlA.includes('value="grass" selected'), 'surface preference restored');
assert.ok(htmlA.includes('id="pgSimContainer"') && htmlA.includes('pg-sim-collapsed') && htmlA.includes('aria-expanded="false"'),
  'blueprint collapsed from the persisted preference');
assert.ok(/id="pgTimeSlider"[^>]*value="21"/.test(htmlA), 'selected hour restored');
assert.ok(htmlA.includes('value="100"') && htmlA.includes('100° (E)'), 'manual heading restored');
assert.ok(htmlA.includes('class="pg-day-card active"'), 'the persisted day is the active one');
assert.ok(htmlA.includes('style="--gx:#f87171;"'), 'initial HUD wind carries the graded color');

// The HUD follows the SELECTED hour of the active day — day 0 at 21:00 is the
// 50 km/h hourly row, not the day's 24 km/h camp-hour value.
const windElA = slotA._els['#pgHudWind'].textContent;
assert.ok(/50 km\/h/.test(windElA) && windElA.indexOf('E (90°)') !== -1,
  'wind HUD reads the selected hour + day (got "' + windElA + '")');
assert.ok(/Gusts 60 km\/h/.test(windElA), 'gusts come from the same hourly row (got "' + windElA + '")');
assert.equal(slotA._els['#pgHudWind']._style['--gx'], '#f87171',
  '50 km/h grades red through the canonical WeatherGrades palette');
assert.equal(slotA._els['#pgCompassArrow'].attrs.transform, 'rotate(90)',
  'the compass reads the same hour as the HUD text');
const locElA = slotA._els['#pgHudLoc'].textContent;
assert.ok(locElA.includes('Madrid') && locElA.includes('21:00'),
  'the HUD names the location + the moment (got "' + locElA + '")');
assert.ok((slotA._els['.pg-canvas-svg'].attrs['aria-label'] || '').indexOf('Wind E 50 km/h') !== -1,
  'the blueprint aria summary states the same hour');

// B) A DIFFERENT trip → the trip-scoped four re-seed, preferences survive.
const sandboxB = buildSelectionSandbox(SAVED_PREFS, {
  origin: 'Malagon', originName: 'Malagon', startDate: '2026-09-10T12:00', durationDays: 2
});
const slotB = slotWithDom();
sandboxB.sb.window.PitchGuidePanel.mount(slotB);
const htmlB = slotB.innerHTML;
assert.ok(htmlB.includes('pg-sim-collapsed') && htmlB.includes('value="grass" selected') &&
  htmlB.includes('value="own:Zpacks Duplex" selected'),
  'preferences (collapsed / surface / shelter) survive a different trip');
// Day 0's camp hour is the 20:00 row (wind 250°) ⇒ its optimal heading is
// 70° — the heading this NEW trip seeds from, never the saved 100°.
assert.ok(htmlB.includes('70° (ENE)') && !htmlB.includes('100° (E)'),
  'a different trip re-seeds the heading from its own day (no stale 100° carried over)');
assert.ok(slotB._els['#pgHudLoc'].textContent.includes('Malagon'),
  'a different trip describes its own start point (the saved location is dropped)');

// C) The persisted DAY is restored; a day with no hourly rows falls back to
// its camp-hour values (honest — no fabricated hour).
const sandboxC = buildSelectionSandbox(Object.assign({}, SAVED_PREFS, { day: 1 }), TRIP_A);
const slotC = slotWithDom();
sandboxC.sb.window.PitchGuidePanel.mount(slotC);
assert.ok(slotC.innerHTML.includes('data-pg-day="1" aria-pressed="true"'), 'the persisted day index is restored');
const windElC = slotC._els['#pgHudWind'].textContent;
assert.ok(/36 km\/h/.test(windElC), 'no hourly rows → the day\'s camp-hour wind stands (got "' + windElC + '")');
assert.equal(slotC._els['#pgHudWind']._style['--gx'], '#fb923c', '36 km/h grades orange');

// ── Regression: the ribbon states the location ONCE and every trip day
// carries the SAME fields. The trip window (2 days) is a SLICE of a 3-day
// payload, so the last windowed day used to lose its overnight low + dawn
// outlook — the payload lookahead is what keeps the cards comparable.
function buildRibbonSandbox() {
  var base = new Date(2026, 7, 22, 0, 0, 0).getTime() / 1000;
  var h = function (day, hour) { return base + day * 86400 + hour * 3600; };
  var day = function (idx, eveningTemp, lowTemp) {
    return {
      current: { wind: 10, windDeg: 200, gust: 14, temp: 12, rain: 0 },
      sunrise: '06:00', sunset: '20:00',
      hourly: [
        { dt: h(idx, 20), temp: eveningTemp, wind: 9, gust: 12, windDeg: 200, rain: 0 },
        { dt: h(idx, 23), temp: eveningTemp - 2, wind: 8, gust: 10, windDeg: 200, rain: 0 },
        { dt: h(idx + 1, 5), temp: lowTemp, wind: 6, gust: 8, windDeg: 200, rain: 0 }
      ]
    };
  };
  var svc = {
    getWeatherData: function () {
      return {
        current: { wind: 10, windDeg: 200, gust: 14, temp: 12, rain: 0 },
        days: [day(0, 12, 6), day(1, 9, 3), day(2, 7, -1)]
      };
    }
  };
  var sb = {
    window: {
      atReadTripDraft: function () {
        return { origin: 'Trailhead', originName: 'Trailhead', startDate: '2026-08-22T12:00', durationDays: 2 };
      },
      atWxService: function () { return svc; },
      // The TRIP WINDOW is a 2-day slice of a 3-day payload.
      atTripWindowDays: function (days) { return days.slice(0, 2); },
      localStorage: { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {} },
      globalRightInspector: { registerPanel: function () {} }
    },
    console: console,
    document: {},
    Date: Date
  };
  vm.createContext(sb);
  vm.runInContext(stripEsm(panelSrc), sb);
  return sb;
}
const ribbonHtml = buildRibbonSandbox().window.PitchGuidePanel.getContent();
assert.ok(ribbonHtml.includes('pg-ribbon-loc') && ribbonHtml.includes('Trailhead'),
  'the ribbon states the trip location once, above the cards');
assert.equal((ribbonHtml.match(/pg-night-chip--low/g) || []).length, 2,
  'BOTH trip days carry the overnight-low chip (payload lookahead), never just the first');
assert.equal((ribbonHtml.match(/Overnight low/g) || []).length, 2, 'both cards label the overnight low');
assert.equal((ribbonHtml.match(/Dawn /g) || []).length, 2, 'both cards carry the next-morning outlook');
assert.ok(ribbonHtml.includes('3°C') && ribbonHtml.includes('-1°C'),
  'each low is the coldest pre-dawn hour of ITS OWN night');

// ── Regression: the DEFAULT shelter is the user's OWN (user request — "the
// user's shelter is the one shown as default … if the user has packed a
// shelter … that would be the one shown as default"). The placeholder ships as
// 'normal' and EVERY release before this one wrote that placeholder on mount,
// so a stored 'normal' must NOT be read as a choice — otherwise the users this
// default exists for would never get it.
function mountWithPrefs(prefs) {
  const sb = buildSelectionSandbox(prefs, TRIP_A);
  const slot = slotWithDom();
  sb.sb.window.PitchGuidePanel.mount(slot);
  const selected = (slot.innerHTML.match(/value="(own:[^"]+|[a-z]+)" selected/) || [])[1] || null;
  return { html: slot.innerHTML, selected: selected, store: sb.store };
}

// D1) No stored preference at all → the PACKED closet shelter.
const d1 = mountWithPrefs({ trip: '2026-08-22T12:00|Malagon|2' });
assert.equal(d1.selected, 'own:Zpacks Duplex',
  'with no stored preference the user\'s own PACKED shelter is the default (got ' + d1.selected + ')');
assert.ok(d1.html.includes('pg-shelter-badge--packed'),
  'and it carries the In pack badge');
assert.ok(JSON.parse(d1.store['td_pitch_guide_prefs']).shelterTouched === false,
  'the adopted default is NOT recorded as a choice (the closet may change)');

// D2) The pre-change placeholder ('normal', no flag) → still the own shelter.
const d2 = mountWithPrefs({ trip: '2026-08-22T12:00|Malagon|2', shelter: 'normal' });
assert.equal(d2.selected, 'own:Zpacks Duplex',
  'a stored placeholder from an older build does not pin the generic model (got ' + d2.selected + ')');

// D3) A recorded choice sticks — including the generic model, deliberately.
const d3 = mountWithPrefs({
  trip: '2026-08-22T12:00|Malagon|2', shelter: 'normal', shelterTouched: true
});
assert.equal(d3.selected, 'normal',
  'a RECORDED choice survives, even when it is the generic model (got ' + d3.selected + ')');
const d4 = mountWithPrefs({
  trip: '2026-08-22T12:00|Malagon|2', shelter: 'own:Copper Spur 2', shelterTouched: true
});
assert.equal(d4.selected, 'own:Copper Spur 2',
  'a recorded pick of another owned shelter survives the packed-shelter default (got ' + d4.selected + ')');

// D5) A PRE-FLAG payload holding a non-placeholder shelter was necessarily a
// pick (only 'normal' was ever auto-written) → it sticks too.
const d5 = mountWithPrefs({ trip: '2026-08-22T12:00|Malagon|2', shelter: 'own:Copper Spur 2' });
assert.equal(d5.selected, 'own:Copper Spur 2',
  'a pre-flag payload holding another owned shelter is honoured as a choice (got ' + d5.selected + ')');

// D6) Nothing to default to → the generic model, and no crash.
const d6 = (function () {
  const sb = buildSelectionSandbox({ trip: '2026-08-22T12:00|Malagon|2' }, TRIP_A);
  sb.store['td_gear_closet'] = JSON.stringify([]);
  sb.store['td_gear_checklist'] = JSON.stringify({});
  const slot = slotWithDom();
  sb.sb.window.PitchGuidePanel.mount(slot);
  return slot.innerHTML;
})();
assert.ok(d6.includes('value="normal" selected'),
  'a user who owns no shelter falls back to the generic model');

// D7) A chosen shelter that LEFT the closet falls back, never a dangling key.
const d7 = mountWithPrefs({
  trip: '2026-08-22T12:00|Malagon|2', shelter: 'own:Gone From Closet', shelterTouched: true
});
assert.equal(d7.selected, 'own:Zpacks Duplex',
  'a chosen shelter that is no longer owned falls back to the closet default (got ' + d7.selected + ')');

console.log('PitchGuidePanel.tests.js: All tests passed successfully.');
