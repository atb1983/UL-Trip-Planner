/**
 * ActiveTripFullWidget.mjs — Active Trip & Launch Inspector Companion.
 * ==============================================================================
 * Matches proposal/depart_scenario_right_panel_mockup.html 1:1.
 *
 * Implements the full-featured Active Trip & Trailhead Launch Inspector:
 *   1. Pre-Trail Go / No-Go Radar (4 verification pillars + telemetry explainers)
 *   2. Enhanced Solar Horizon & Departure/Arrival Timeline Gauge (time-bands + split cards)
 *   3. Interactive Route Map Preview (SVG topo canvas) & 5-Point Waypoints Table
 *   4. Interactive 🎒 Gear Pack verification with dynamic live weight recalculation
 *   5. High-contrast 🚀 START TRIP · LAUNCH TIMER primary launch trigger
 *
 * Mount contract:
 *   window.mountActiveTripFull(slotEl, props) -> fills slot.innerHTML + wires handlers
 *   window.unmountActiveTripFull(slotEl) -> clears slot
 */

'use strict';

// ── Shared Helpers ─────────────────────────────────────────────────────────

function _esc(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// i18n (established in-shell pattern — window._sharedPanel.t wraps
// window.globalT against TD_ATTR_BRIDGE_DICT; falls back to the English
// fallback string when the helper isn't wired).
var _S = (typeof window !== 'undefined' && window._sharedPanel) || { t: function (_, f) { return f || ''; } };
var _t = function _t(key, fallback) {
  if (typeof _S.t === 'function') return _S.t(key, fallback || key);
  return fallback || key;
}

function _getDraft() {
  try {
    if (typeof window !== 'undefined' && window.atReadTripDraft) {
      return window.atReadTripDraft();
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem('td_shell_designer_draft');
      if (raw) return JSON.parse(raw);
    }
  } catch (_) {}
  return null;
}

function _getTripState() {
  try {
    if (typeof window !== 'undefined' && window.atDeriveTripState) {
      return window.atDeriveTripState();
    }
    var cs = _readConfirmState();
    if (cs && cs.tripState) return cs.tripState;
  } catch (_) {}
  return 'pre-deploy';
}

// Plugin availability (canonical gate, mirrors atIsPluginEnabled in
// ActiveTripView + the rail's _deployedPluginEnabled): the Gear Pack /
// Route tabs are hidden when their owning plugin is disabled — same parity
// as the stepper skipping the step and the rail dropping the button
// (user request).
function _pluginEnabled(id) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
      return !!window.globalIsPluginEnabled(id);
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem('plugin_' + id) !== 'false';
    }
  } catch (_) {}
  return true;
}

// Item 24: Daylight & Departure Window status badge. When live solar data is
// missing the solar hero no longer falls back to a bare "no data" line — it
// shows the canonical gold "Demo data" badge (weather key missing → demo
// mode, deep-links to the API-key config, same strategy as atWeatherDemoBadge
// in ActiveTripView) or, when the data is genuinely unavailable (plugin off /
// no service), a gold "Strategy" badge conveying the standard daylight plan
// so the Departure Window stays informative.
function _solarStatusBadge() {
  // Delegate isDemo detection to WeatherDemoState (single source of truth).
  var _isDemo = false;
  try {
    if (typeof window !== 'undefined' && window.WeatherDemoState &&
        typeof window.WeatherDemoState.isWeatherDemo === 'function') {
      _isDemo = window.WeatherDemoState.isWeatherDemo();
    } else if (typeof window !== 'undefined' && window.PluginKeyAvailability &&
        typeof window.PluginKeyAvailability.computeStatus === 'function') {
      var st = window.PluginKeyAvailability.computeStatus('weather');
      _isDemo = !!(st && (st.available === false || st.demo === true));
    }
  } catch (_) {}
  if (_isDemo) {
    // Canonical demo badge (user request): NO inline onclick — role=button
    // + tabindex; the mount's delegated click/keydown handler opens the
    // shared DemoDataDialog explainer whose "Add API key" action deep-links
    // to the OpenWeather key config.
    return '<span class="plugin-demo-badge" data-gp-action="demo-api-keys" role="button" tabindex="0"' +
      ' aria-label="Demo data — add API key"' +
      ' title="Weather API key required for live data — showing demo data. Click to manage API keys">' +
      '<span class="plugin-demo-badge-icon" aria-hidden="true">&#9888;&#65039;</span> Demo data</span>';
  }
  return '<span class="plugin-demo-badge" role="status"' +
    ' title="No live solar data — plan for the standard daylight strategy: start ~1h after sunrise, target camp ~2h before sunset.">' +
    '<span class="plugin-demo-badge-icon" aria-hidden="true">&#128202;</span> Strategy</span>';
}

// ── Real-data helpers (user request: the panel must not show dummy data) ──
// All values are derived from the app's live sources: the trip draft, the
// applied route (draft.routeId → SavedRoutesPanel), the weather service
// (__tdWeatherService), the confirm state, and the gear pack (lastApiResult
// totalList + td_gear_checklist + td_gear_worn_state).

function _getWeather() {
  try {
    var draft = _getDraft() || {};
    var ws = typeof window !== 'undefined' ? (window.__tdWeatherService || window.WeatherInteractor || (typeof window.WeatherService === 'function' ? new window.WeatherService(new window.MockWeatherProvider()) : null)) : null;
    if (ws && typeof ws.getWeatherData === 'function') {
      return ws.getWeatherData(draft.origin || 'Mock City', false, draft.forecastSource || 'live');
    }
  } catch (_) {}
  return null;
}

function _getRoute() {
  try {
    var draft = _getDraft() || {};
    if (draft.routeId && typeof window !== 'undefined' && window.SavedRoutesPanel &&
        typeof window.SavedRoutesPanel.getRoutes === 'function') {
      var routes = window.SavedRoutesPanel.getRoutes() || [];
      for (var i = 0; i < routes.length; i++) {
        if (routes[i] && routes[i].id === draft.routeId) return routes[i];
      }
    }
  } catch (_) {}
  return null;
}

function _getConfirm() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem('td_active_trip_confirm_state');
      if (raw) { var p = JSON.parse(raw); if (p && typeof p === 'object') return p; }
    }
  } catch (_) {}
  return { weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' };
}

// Aggregate the real pack: lastApiResult.totalList + live checklist + worn
// state → packed counts, weights (base/worn/consumable), and category rows.
function _getGearPack() {
  var out = { items: [], total: 0, packedCount: 0, baseG: 0, wornG: 0, consG: 0, pct: 0, groups: {} };
  try {
    var all = (typeof window !== 'undefined' && window.lastApiResult &&
      Array.isArray(window.lastApiResult.totalList)) ? window.lastApiResult.totalList : [];
    var checklist = {};
    try { var rawC = window.localStorage.getItem('td_gear_checklist'); if (rawC) checklist = JSON.parse(rawC) || {}; } catch (_) {}
    var worn = {};
    try { var rawW = window.localStorage.getItem('td_gear_worn_state'); if (rawW) worn = JSON.parse(rawW) || {}; } catch (_) {}
    for (var i = 0; i < all.length; i++) {
      var it = all[i];
      if (!it) continue;
      var name = it.name || it.item || it._name || '';
      if (!name) continue;
      var wt = Number(it.weight || it.weightG) || 0;
      var isWorn = worn[name] === true || it.weightType === 'worn' || Number(it.weightType) === 1;
      var isCons = it.weightType === 'consumable' || Number(it.weightType) === 2;
      var packed = checklist[name] === true;
      out.items.push({ name: name, category: it.category || 'Essentials', wt: wt, type: isWorn ? 'worn' : (isCons ? 'cons' : 'base'), packed: packed, badge: it._badge || '' });
      out.total++;
      if (packed) {
        out.packedCount++;
        if (isWorn) out.wornG += wt;
        else if (isCons) out.consG += wt;
        else out.baseG += wt;
      }
    }
    if (out.total > 0) out.pct = Math.round((out.packedCount / out.total) * 100);
    for (var g = 0; g < out.items.length; g++) {
      var it2 = out.items[g];
      var cat = it2.category || 'Essentials';
      if (!out.groups[cat]) out.groups[cat] = [];
      out.groups[cat].push(it2);
    }
  } catch (_) {}
  return out;
}

// ── Gear checklist persistence (canonical contract) ────────────────────
// Toggles in this widget's gear tab are REAL pack mutations: they write
// through to td_gear_checklist (merge, preserving other items) and — when
// the gear step was already confirmed — invalidate packedComplete so the
// user must re-confirm (the "changing something → confirm again" rule).
// Mirrors GearPackWidget's _writeChecklist/_invalidateGearConfirmation.

function _readChecklist() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    var raw = window.localStorage.getItem('td_gear_checklist');
    if (raw) {
      var p = JSON.parse(raw);
      if (p && typeof p === 'object') return p;
    }
  } catch (_) {}
  return {};
}

function _readConfirmState() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    var raw = window.localStorage.getItem('td_active_trip_confirm_state');
    if (raw) { var p = JSON.parse(raw); if (p && typeof p === 'object') return p; }
  } catch (_) {}
  return null;
}

function _invalidateGearConfirmation() {
  try {
    var cs = _readConfirmState();
    if (!cs || !cs.packedComplete) return;
    cs.packedComplete = false;
    window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(cs));
    // Re-sync the Active Trip chrome (stepper badge, deploy-row confirm CTA)
    // so the invalidation is visible immediately. Guarded for non-AT
    // contexts where the canvas isn't mounted yet.
    if (typeof window.globalUpdateTripUI === 'function' &&
        typeof document !== 'undefined' && document.getElementById) {
      var c = document.getElementById('shell-canvas');
      if (c) { try { window.globalUpdateTripUI(c); } catch (_) {} }
    }
  } catch (_) {}
}

function _persistGearUpdate(update) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    var next = _readChecklist();
    for (var k in (update || {})) {
      if (Object.prototype.hasOwnProperty.call(update, k)) next[k] = update[k];
    }
    window.localStorage.setItem('td_gear_checklist', JSON.stringify(next));
    _invalidateGearConfirmation();
  } catch (_) {}
}

var GP_USED_STATE_KEY = 'td_gear_used_state';

function _readUsedState() {
  try {
    var raw = (typeof window !== 'undefined' && window.localStorage) ? window.localStorage.getItem(GP_USED_STATE_KEY) : null;
    var parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (_) { return {}; }
}

function _writeUsedState(state) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(GP_USED_STATE_KEY, JSON.stringify(state || {}));
    }
  } catch (_) {}
}

function _fmtTime(ts) {
  if (!ts || isNaN(ts)) return '';
  try {
    return new Date(ts * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch (_) { return ''; }
}

function _fmtHours(secs) {
  if (!secs || isNaN(secs) || secs <= 0) return '';
  var h = Math.floor(secs / 3600);
  var m = Math.round((secs % 3600) / 60);
  return h + 'h ' + m + 'm';
}

function _fmtWt(g) {
  if (g == null || isNaN(g)) return '--';
  if (g >= 1000) return (g / 1000).toFixed(2) + ' kg';
  return Math.round(g) + ' g';
}

// ── Trip-status helpers (user request: the widget shows real trip summary
// info before launch and while live) ───────────────────────────────────

// Human-friendly duration: "2d 4h 12m" / "4h 12m" / "12m".
function _fmtCountdown(secs) {
  if (!secs || isNaN(secs) || secs < 0) return '';
  secs = Math.round(secs);
  var d = Math.floor(secs / 86400);
  var h = Math.floor((secs % 86400) / 3600);
  var m = Math.floor((secs % 3600) / 60);
  if (d > 0) return d + 'd ' + h + 'h ' + m + 'm';
  if (h > 0) return h + 'h ' + m + 'm';
  return m + 'm';
}

// Seconds elapsed since the trip deployed (mirrors atElapsedSinceDeploy /
// TimerWidget: window mirror OR localStorage, epoch ms or date string).
function _getElapsedSecs() {
  try {
    if (typeof window === 'undefined') return null;
    var raw = (typeof window.mission_deployed_at !== 'undefined' && window.mission_deployed_at) ||
      (window.localStorage && window.localStorage.getItem('mission_deployed_at')) ||
      (window.lastApiResult && window.lastApiResult.deployedAt);
    if (!raw) return null;
    var deployed = new Date(isNaN(Number(raw)) ? raw : Number(raw));
    if (isNaN(deployed.getTime())) return null;
    return Math.max(0, Math.floor((Date.now() - deployed.getTime()) / 1000));
  } catch (_) { return null; }
}

// Seconds until the draft's startDate (null when unset or already past).
function _getStartsInSecs(draft) {
  try {
    if (!draft || !draft.startDate) return null;
    var startMs = new Date(draft.startDate).getTime();
    if (isNaN(startMs)) return null;
    return Math.max(0, Math.floor((startMs - Date.now()) / 1000));
  } catch (_) { return null; }
}

// Real hydration summary — single source of truth: the HydrationScenario
// module's tripDraftScenario + calculateScenario, exposed on the existing
// window.HydrationScenarioCalculator bridge (set by the HydrationTrackerFull
// widget). Returns null when the planner hasn't loaded yet, so the widget
// degrades gracefully instead of duplicating the scenario math.
function _getHydrationSummary(draft) {
  try {
    if (typeof window === 'undefined' || !window.HydrationScenarioCalculator) return null;
    var trip = (typeof window.HydrationScenarioCalculator.tripDraftScenario === 'function')
      ? window.HydrationScenarioCalculator.tripDraftScenario(draft || {})
      : null;
    if (!trip) return null;
    var r = window.HydrationScenarioCalculator.calculate(trip);
    if (!r || typeof r.totalWater !== 'number') return null;
    return {
      water: r.totalWater,
      pace: r.perPersonWaterRate,
      kcal: r.totalCalories,
      electrolytes: r.electrolytes,
      foodKg: r.foodKg
    };
  } catch (_) { return null; }
}

// Activity display label for the itinerary chip (the draft stores the
// activity key; the same four keys the HydrationScenario ACTIVITIES use).
function _activityLabel(key) {
  var labels = { walk: 'Walk', hike: 'Hike', run: 'Run', cycle: 'Cycle' };
  return (key && labels[key]) ? labels[key] : (key ? String(key) : '');
}

// ── Inject CSS ─────────────────────────────────────────────────────────────

var _cssInjected = false;

function _injectActiveTripStyles() {
  if (_cssInjected) return;
  _cssInjected = true;

  var css =
    // Reskinned surfaces (match conditions card .td-insp-card deep glass aesthetic):
    // Sleek dark glass with deep slate-900/950 gradient (rgba(15, 23, 42, 0.85) -> rgba(8, 14, 28, 0.92))
    // with 1px solid rgba(255, 255, 255, 0.1) and 20px blur.
    '.atf-widget { font-family:var(--font-sans, "Inter", sans-serif); color:var(--text-primary, #f8fafc); display:flex; flex-direction:column; background:rgba(15, 23, 42, 0.95); height:100%; }' +
    '.atf-head { display:flex; align-items:center; justify-content:space-between; padding:14px 18px; border-bottom:1px solid rgba(255, 255, 255, 0.08); background:rgba(15, 23, 42, 0.85); backdrop-filter:blur(16px); }' +
    '.atf-title { font-family:var(--font-display, "Sora", sans-serif); font-size:14px; font-weight:800; color:#fff; display:flex; align-items:center; gap:8px; }' +
    '.atf-badge { display:inline-flex; align-items:center; gap:6px; color:var(--success, #10b981); border:1px solid rgba(16, 185, 129, 0.35); background:rgba(16, 185, 129, 0.12); font-size:10.5px; font-weight:800; padding:3px 9px; border-radius:99px; }' +
    '.atf-badge .dot { width:6px; height:6px; border-radius:50%; background:var(--success, #10b981); box-shadow:0 0 8px var(--success, #10b981); animation:atfPulse 1.8s infinite ease-in-out; }' +
    '@keyframes atfPulse { 0%, 100% { opacity:1; transform:scale(1); } 50% { opacity:0.35; transform:scale(0.85); } }' +
    
    // Tabs Bar
    '.atf-tabs-bar { display:flex; padding:8px 12px; background:rgba(15, 23, 42, 0.75); border-bottom:1px solid rgba(255, 255, 255, 0.08); gap:4px; overflow-x:auto; }' +
    // margin:0 + width:auto neutralize the legacy unscoped `button {
    // margin-top:25px }` / `input,select,button { width:100% }` from
    // _forms.css — without it the tabs sit 25px below the bar's top edge
    // (AGENTS.md §4.6: don't expand the legacy global-state surface, scope
    // the override here). Same pattern as GearPackWidget.mjs opt-action-btn.
    '.atf-tab { flex:1; padding:7px 6px; border-radius:8px; font-size:10.5px; font-weight:700; color:var(--text-secondary, #94a3b8); background:transparent; border:1px solid transparent; display:flex; align-items:center; justify-content:center; gap:4px; cursor:pointer; white-space:nowrap; transition:all 0.15s ease; margin:0; width:auto; }' +
    '.atf-tab:hover { background:rgba(255, 255, 255, 0.05); color:#fff; }' +
    '.atf-tab.active { background:rgba(16, 185, 129, 0.15); color:#6ee7b7; border-color:rgba(16, 185, 129, 0.35); box-shadow:0 2px 8px rgba(16, 185, 129, 0.15); }' +
    
    // Body & Cards
    '.atf-body { flex:1; overflow-y:auto; padding:14px 16px; display:flex; flex-direction:column; gap:12px; }' +
    '.atf-tab-pane { display:none; flex-direction:column; gap:12px; animation:atfFade 0.2s ease; }' +
    '.atf-tab-pane.active { display:flex; }' +
    '@keyframes atfFade { from { opacity:0; transform:translateY(4px); } to { opacity:1; transform:translateY(0); } }' +
    
    // Cards (.td-insp-card deep glass styling)
    '.atf-card { position:relative; overflow:hidden; background:linear-gradient(165deg, rgba(15, 23, 42, 0.85) 0%, rgba(8, 14, 28, 0.92) 100%); border:1px solid rgba(255, 255, 255, 0.1); border-radius:16px; padding:14px 16px; box-shadow:0 12px 36px rgba(0, 0, 0, 0.4), inset 0 1px 1px rgba(255, 255, 255, 0.08); backdrop-filter:blur(20px); -webkit-backdrop-filter:blur(20px); transition:all 0.25s cubic-bezier(0.16, 1, 0.3, 1); }' +
    '.atf-card:hover { border-color:color-mix(in srgb, var(--atf-acc, #10b981) 35%, transparent); box-shadow:0 16px 40px rgba(0, 0, 0, 0.5), 0 0 20px color-mix(in srgb, var(--atf-acc, #10b981) 12%, transparent); }' +
    '.atf-card::before { content:""; position:absolute; top:0; left:14px; right:14px; height:2px; border-radius:0 0 4px 4px; background:linear-gradient(90deg, var(--atf-acc, #10b981) 0%, transparent 100%); opacity:0.8; }' +
    '.atf-card-head { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:10px; }' +
    '.atf-card-title { display:flex; align-items:center; gap:6px; font-size:10px; font-weight:800; color:var(--text-secondary, #94a3b8); text-transform:uppercase; letter-spacing:0.8px; }' +
    '.atf-card-action { font-size:10px; color:var(--atf-acc, #06b6d4); cursor:pointer; font-weight:700; white-space:nowrap; margin:0; width:auto; }' +
    '.atf-card-action:hover { text-decoration:underline; }' +
    '.atf-chip { display:inline-flex; align-items:center; justify-content:center; width:22px; height:22px; border-radius:7px; font-size:12px; background:rgba(255, 255, 255, 0.05); border:1px solid rgba(255, 255, 255, 0.1); }' +

    // Go/No-Go Pillars
    '.atf-gonogo-grid { display:grid; grid-template-columns:repeat(4, 1fr); gap:6px; }' +
    '.atf-pillar { background:rgba(8, 14, 28, 0.6); border:1px solid rgba(255, 255, 255, 0.08); border-radius:10px; padding:10px 4px; text-align:center; cursor:pointer; transition:all 0.2s ease; }' +
    '.atf-pillar:hover { border-color:rgba(16, 185, 129, 0.4); background:rgba(16, 185, 129, 0.12); transform:translateY(-2px); }' +
    '.atf-p-icon { font-size:14px; }' +
    '.atf-p-title { font-size:9px; font-weight:700; color:var(--text-secondary, #94a3b8); margin:2px 0 1px; }' +
    '.atf-p-val { font-size:10px; font-weight:800; color:#6ee7b7; font-family:var(--font-mono, monospace); }' +
    '.atf-info-box { background:rgba(8, 14, 28, 0.95); border:1px solid rgba(6, 182, 212, 0.35); border-radius:10px; padding:10px 12px; font-size:11px; color:#cbd5e1; line-height:1.5; display:none; margin-top:8px; }' +

    // Solar Horizon Hero & Timeline
    '.atf-solar-hero { background:linear-gradient(165deg, rgba(15, 23, 42, 0.85) 0%, rgba(8, 14, 28, 0.92) 100%); border:1px solid rgba(245, 158, 11, 0.3); border-radius:16px; padding:14px; display:flex; flex-direction:column; gap:12px; position:relative; overflow:hidden; box-shadow:0 12px 36px rgba(0, 0, 0, 0.4); backdrop-filter:blur(20px); -webkit-backdrop-filter:blur(20px); }' +
    '.atf-solar-hero::before { content:""; position:absolute; top:0; left:0; right:0; height:2px; background:linear-gradient(90deg, #f59e0b, #06b6d4, #10b981, #a855f7); }' +
    '.atf-solar-head { display:flex; align-items:center; justify-content:space-between; gap:8px; }' +
    '.atf-solar-toggle { display:inline-flex; align-items:center; justify-content:center; vertical-align:middle; line-height:1; font-size:10px; height:20px; padding:3px 7px; margin:0; border-radius:6px; border:1px solid rgba(255,255,255,0.10); background:rgba(255,255,255,0.04); color:var(--text-secondary,#94a3b8); cursor:pointer; flex-shrink:0; align-self:center; transition:background .15s, color .15s; }' +
    '.atf-solar-toggle:hover { background:rgba(255,255,255,0.08); color:var(--text-primary,#f8fafc); }' +
    '.atf-solar-toggle:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:2px; }' +
    '.atf-solar-body { display:flex; flex-direction:column; gap:12px; }' +
    '.atf-solar-hero.collapsed .atf-solar-body { display:none; }' +
    '.atf-solar-hero.collapsed .atf-solar-toggle::after { content:"▸"; }' +
    '.atf-solar-toggle::after { content:"▾"; }' +
    '.atf-solar-bar { position:relative; height:28px; background:rgba(8, 14, 28, 0.7); border:1px solid rgba(255, 255, 255, 0.08); border-radius:8px; overflow:hidden; display:flex; }' +
    '.atf-band-dawn { width:12%; background:linear-gradient(90deg, rgba(24, 33, 54, 0.9), rgba(245, 158, 11, 0.3)); border-right:1px dashed rgba(255, 255, 255, 0.2); }' +
    '.atf-band-depart { width:16%; background:linear-gradient(90deg, rgba(16, 185, 129, 0.35), rgba(16, 185, 129, 0.2)); border-right:1px solid #10b981; box-shadow:0 0 14px rgba(16, 185, 129, 0.25) inset; }' +
    '.atf-band-day { flex:1; background:linear-gradient(90deg, rgba(6, 182, 212, 0.2), rgba(245, 158, 11, 0.2) 60%, rgba(168, 85, 247, 0.25)); border-right:1px solid #f59e0b; }' +
    '.atf-band-dusk { width:14%; background:linear-gradient(90deg, rgba(168, 85, 247, 0.3), rgba(24, 33, 54, 0.9)); }' +
    '.atf-solar-markers { display:flex; justify-content:space-between; font-size:9px; font-family:var(--font-mono, monospace); color:var(--text-secondary, #94a3b8); font-weight:700; padding:0 2px; }' +
    
    // Split Action Cards
    '.atf-adv-grid { display:grid; grid-template-columns:1fr 1fr; gap:10px; }' +
    '.atf-adv-card { border-radius:10px; padding:12px 10px; display:flex; flex-direction:column; gap:6px; }' +
    '.atf-adv-card.depart { background:linear-gradient(145deg, rgba(16, 185, 129, 0.12) 0%, rgba(8, 14, 28, 0.6) 100%); border:1px solid rgba(16, 185, 129, 0.35); }' +
    '.atf-adv-card.camp { background:linear-gradient(145deg, rgba(245, 158, 11, 0.12) 0%, rgba(8, 14, 28, 0.6) 100%); border:1px solid rgba(245, 158, 11, 0.35); }' +
    '.atf-adv-badge { display:inline-flex; align-items:center; gap:4px; font-size:9px; font-weight:800; text-transform:uppercase; letter-spacing:0.5px; width:fit-content; padding:2px 6px; border-radius:4px; }' +
    '.atf-adv-card.depart .atf-adv-badge { background:rgba(16, 185, 129, 0.25); color:#6ee7b7; border:1px solid #10b981; }' +
    '.atf-adv-card.camp .atf-adv-badge { background:rgba(245, 158, 11, 0.25); color:#fde68a; border:1px solid #f59e0b; }' +
    '.atf-adv-time { font-family:var(--font-display, "Sora", sans-serif); font-weight:850; font-size:15px; letter-spacing:-0.02em; color:#fff; }' +
    '.atf-adv-pill { font-size:10px; color:var(--text-secondary, #94a3b8); display:flex; align-items:center; gap:5px; }' +
    '.atf-adv-pill strong { color:#f8fafc; }' +
    '.atf-solar-use-btn { margin-top:8px; font-size:10px; font-weight:800; text-transform:uppercase; letter-spacing:0.5px; padding:5px 10px; border-radius:6px; border:1px solid rgba(16,185,129,0.4); background:rgba(16,185,129,0.12); color:#6ee7b7; cursor:pointer; transition:background .15s, color .15s; }' +
    '.atf-solar-use-btn:hover { background:rgba(16,185,129,0.22); color:#f8fafc; }' +
    '.atf-solar-use-btn:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:2px; }' +

    // Route & Waypoints
    '.atf-map-wrap { position:relative; height:130px; border-radius:10px; overflow:hidden; border:1px solid rgba(255, 255, 255, 0.08); background:#080e1c; margin-bottom:8px; }' +
    '.atf-map-svg { width:100%; height:100%; }' +
    '.atf-map-badge { position:absolute; top:8px; right:8px; background:rgba(15, 23, 42, 0.72); border:1px solid rgba(255, 255, 255, 0.15); border-radius:6px; padding:2px 7px; font-size:9.5px; font-family:var(--font-mono, monospace); color:#6ee7b7; backdrop-filter:blur(8px); }' +
    '.atf-wp-row { display:flex; align-items:center; justify-content:space-between; padding:7px 9px; background:rgba(255, 255, 255, 0.04); border:1px solid rgba(255, 255, 255, 0.04); border-radius:8px; font-size:11px; margin-bottom:5px; }' +
    '.atf-wp-left { display:flex; align-items:center; gap:8px; }' +
    '.atf-wp-elev { font-family:var(--font-mono, monospace); font-size:10.5px; color:#06b6d4; font-weight:700; }' +

    // Gear Checklist
    '.atf-gear-metrics { display:grid; grid-template-columns:repeat(4, 1fr); gap:6px; }' +
    '.atf-gear-box { background:rgba(8, 14, 28, 0.6); border:1px solid rgba(255, 255, 255, 0.08); border-radius:8px; padding:8px 4px; text-align:center; }' +
    '.atf-gear-box .lbl { font-size:8.5px; color:var(--text-muted, #64748b); font-weight:700; text-transform:uppercase; }' +
    '.atf-gear-box .val { font-size:12.5px; font-weight:800; margin-top:2px; }' +
    '.atf-gear-progress-track { width:100%; height:6px; background:rgba(255, 255, 255, 0.08); border-radius:99px; overflow:hidden; }' +
    '.atf-gear-progress-fill { height:100%; background:linear-gradient(90deg, #06b6d4, #10b981); border-radius:99px; transition:width 0.25s ease; }' +
    '.atf-gear-group { background:rgba(15, 23, 42, 0.7); border:1px solid rgba(255, 255, 255, 0.08); border-radius:12px; overflow:hidden; }' +
    '.atf-gear-group-hd { padding:8px 12px; background:rgba(8, 14, 28, 0.6); display:flex; justify-content:space-between; align-items:center; font-size:11.5px; font-weight:800; }' +
    '.atf-gear-item { display:flex; align-items:center; justify-content:space-between; padding:8px 12px; border-top:1px solid rgba(255, 255, 255, 0.04); font-size:11px; cursor:pointer; }' +
    '.atf-gear-chk { width:16px; height:16px; border:1.5px solid rgba(255, 255, 255, 0.2); border-radius:4px; background:rgba(255, 255, 255, 0.08); display:grid; place-content:center; transition:all 0.15s ease; }' +
    '.atf-gear-chk.checked { background:#10b981; border-color:#10b981; }' +
    '.atf-gear-chk.checked::before { content:"✓"; color:#fff; font-size:10.5px; font-weight:800; }' +
    '.atf-dw-toggle { font-size:10px; font-weight:800; text-transform:uppercase; letter-spacing:0.4px; padding:3px 8px; border-radius:6px; cursor:pointer; border:1px solid transparent; transition:all 0.15s ease; margin:0; width:auto; }' +
    '.atf-dw-toggle.used { background:rgba(16, 185, 129, 0.15); border-color:rgba(16, 185, 129, 0.4); color:#6ee7b7; }' +
    '.atf-dw-toggle.unused { background:rgba(239, 68, 68, 0.15); border-color:rgba(239, 68, 68, 0.4); color:#fca5a5; }' +
    '.atf-dw-toggle:hover { filter:brightness(1.2); transform:translateY(-1px); }' +

    // Launch CTA Footer
    '.atf-footer { padding:14px 18px; background:rgba(15, 23, 42, 0.95); border-top:1px solid rgba(255, 255, 255, 0.08); display:flex; flex-direction:column; gap:8px; backdrop-filter:blur(16px); }' +
    // User request: #atf-launch-btn matches #at-deploy-btn chrome.
    // Pre-deploy = amber gradient (same as .btn-step-action.amber).
    // Active state (LOG MY TRIP / FINISH) = emerald.
    '.atf-launch-btn { width:100%; padding:12px 16px; border-radius:10px; font-family:var(--font-display, "Sora", sans-serif); font-size:13.5px; font-weight:800; letter-spacing:0.5px; text-transform:uppercase; color:#fff; background:linear-gradient(135deg, #f59e0b 0%, #d97706 100%); border:1px solid rgba(251, 191, 36, 0.6); box-shadow:0 0 20px rgba(245, 158, 11, 0.3); display:flex; align-items:center; justify-content:center; gap:8px; cursor:pointer; transition:all 0.2s cubic-bezier(0.16, 1, 0.3, 1); margin:0; }' +
    '.atf-launch-btn:hover { filter:brightness(1.12); transform:translateY(-1.5px); }' +
    // Active trip state: LOG MY TRIP / FINISH TRIP uses emerald.
    '.atf-launch-btn.atf-launch-btn--active { background:linear-gradient(135deg, #10b981 0%, #059669 100%); border:1px solid rgba(52, 211, 153, 0.6); box-shadow:0 0 20px rgba(16, 185, 129, 0.3); }' +
    // Review state (user request): START TRIP with outstanding pre-flight
    // warnings keeps amber but with a pulsing glow.
    '.atf-launch-btn.atf-launch-btn--review { background:linear-gradient(135deg, #f59e0b 0%, #d97706 100%); border:1px solid #fbbf24; box-shadow:0 0 20px rgba(245, 158, 11, 0.35); }' +
    '.atf-sub-btn { flex:1; padding:7px 10px; border-radius:6px; font-size:11px; font-weight:700; background:rgba(255, 255, 255, 0.05); border:1px solid rgba(255, 255, 255, 0.08); color:var(--text-secondary, #94a3b8); cursor:pointer; display:flex; align-items:center; justify-content:center; gap:4px; margin:0; width:auto; }' +
    '.atf-sub-btn:hover { background:rgba(255, 255, 255, 0.1); color:#fff; }' +
    // Emergency SOS (user request): the footer SOS button is RED — the
    // emergency affordance must read as danger at a glance, distinct from
    // the neutral secondary sub-buttons.
    '.atf-sub-btn#atf-sos-btn { background:rgba(239, 68, 68, 0.14); border:1px solid rgba(248, 113, 113, 0.45); color:#fecaca; }' +
    '.atf-sub-btn#atf-sos-btn:hover { background:rgba(239, 68, 68, 0.24); border-color:#f87171; color:#fee2e2; }' +

    // Emergency SOS dialog body (rendered inside the shared gconfirm card —
    // styles are global like the rest of the widget's injected CSS)
    '.atf-sos-body { display:flex; flex-direction:column; gap:8px; padding:2px 0; }' +
    '.atf-sos-line { display:flex; align-items:center; justify-content:space-between; gap:12px; background:rgba(255, 255, 255, 0.05); border:1px solid rgba(255, 255, 255, 0.1); border-radius:10px; padding:9px 12px; font-size:12px; }' +
    '.atf-sos-label { color:var(--text-secondary, #94a3b8); font-weight:600; white-space:nowrap; }' +
    '.atf-sos-value { color:#fff; font-weight:800; text-align:right; word-break:break-word; }' +
    '.atf-sos-call { color:#6ee7b7; font-weight:800; text-decoration:none; }' +
    '.atf-sos-call:hover { text-decoration:underline; }' +
    '.atf-sos-warn { display:flex; gap:8px; align-items:flex-start; font-size:12.5px; line-height:1.5; color:#fde68a; }' +
    // Emergency SOS raw-coordinates block (PR-TF.8): DD/DMS/UTM/MGRS grid,
    // altitude, get-location + copy controls, and the SOS protocol line.
    '.atf-sos-coords { margin-top:2px; border:1px solid rgba(255,255,255,0.1); border-radius:12px; padding:10px; background:rgba(255,255,255,0.02); }' +
    '.atf-sos-coords-hdr { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:8px; }' +
    '.atf-sos-coords-title { font-size:10px; font-weight:800; letter-spacing:0.5px; text-transform:uppercase; color:var(--text-secondary,#94a3b8); }' +
    '.atf-sos-cta-row { display:flex; gap:6px; }' +
    '.atf-sos-mini { font-size:10px; font-weight:700; padding:4px 8px; border-radius:8px; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.12); color:var(--text-secondary,#94a3b8); cursor:pointer; margin:0; width:auto; }' +
    '.atf-sos-mini:hover { background:rgba(255,255,255,0.12); color:#fff; }' +
    '.atf-sos-mini--primary { color:#a5f3fc; border-color:rgba(6,182,212,0.4); background:rgba(6,182,212,0.12); }' +
    '.atf-sos-grid { display:grid; grid-template-columns:1fr 1fr; gap:6px; }' +
    '.atf-sos-box { padding:7px 8px; border-radius:9px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08); min-width:0; }' +
    '.atf-sos-box-lbl { font-size:8.5px; font-weight:800; letter-spacing:0.4px; text-transform:uppercase; color:var(--text-secondary,#94a3b8); }' +
    '.atf-sos-box-val { font-family:ui-monospace, Menlo, monospace; font-size:11px; font-weight:700; color:#e2e8f0; margin-top:2px; word-break:break-all; line-height:1.3; }' +
    '.atf-sos-alt { margin-top:7px; font-size:11px; color:var(--text-secondary,#94a3b8); }' +
    '.atf-sos-alt b { color:#6ee7b7; font-weight:800; }' +
    '.atf-sos-protocol { margin-top:8px; padding:8px 10px; border-radius:10px; background:rgba(245,158,11,0.08); border:1px solid rgba(245,158,11,0.25); color:#fde68a; font-size:10.5px; line-height:1.5; }' +
    '.atf-sos-empty { font-size:11px; color:var(--text-secondary,#94a3b8); padding:8px 2px; }' +

    // Compact Focus-card variant — bordered card so it reads as a grid card
    // (the full widget is a borderless panel inside the inspector chrome).
    '.atf-compact { border:1px solid rgba(255, 255, 255, 0.1); border-radius:14px; overflow:hidden; box-shadow:0 8px 32px rgba(0, 0, 0, 0.3); }' +
    '.atf-compact .atf-body { padding:12px 14px; }' +
    '.atf-compact .atf-footer { padding:10px 14px; }' +

    // Trip Status summary (user request): pre-deploy shows the countdown +
    // itinerary meta; live shows elapsed time, next waypoint, route and
    // hydration summaries — the widget reads as a real mission status.
    '.atf-status-hero { display:flex; align-items:baseline; gap:10px; flex-wrap:wrap; }' +
    '.atf-status-big { font-family:var(--font-display, "Sora", sans-serif); font-size:19px; font-weight:850; letter-spacing:-0.02em; color:#fff; display:flex; align-items:center; gap:8px; }' +
    '.atf-status-sub { font-size:10.5px; color:var(--text-secondary, #94a3b8); font-weight:600; min-width:0; }' +
    '.atf-status-chips { display:flex; flex-wrap:wrap; gap:6px; margin-top:10px; }' +
    '.atf-status-chip { display:inline-flex; align-items:center; gap:5px; padding:4px 10px; border-radius:99px; background:rgba(6, 182, 212, 0.1); border:1px solid rgba(6, 182, 212, 0.28); color:#a5f3fc; font-size:10px; font-weight:750; }' +
    // Compact card status strip (one glanceable line under the head).
    '.atf-status--compact { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:8px 12px; border:1px solid rgba(6, 182, 212, 0.28); border-radius:10px; background:rgba(6, 182, 212, 0.08); margin-bottom:10px; }' +
    '.atf-status-hero-sm { font-family:var(--font-mono, monospace); font-weight:850; font-size:12px; color:#a5f3fc; display:flex; align-items:center; gap:6px; white-space:nowrap; }' +
    '.atf-status-sub-sm { font-size:10px; color:var(--text-secondary, #94a3b8); font-weight:700; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; }';

  var styleEl = document.createElement('style');
  styleEl.textContent = css;
  styleEl.setAttribute('data-atf-css', '');
  document.head.appendChild(styleEl);
}

// ── Mount Function ─────────────────────────────────────────────────────────

function mountActiveTripFull(slotEl, props) {
  if (!slotEl) return;
  props = props || {};
  _injectActiveTripStyles();
  // Clear any prior mount's live-status interval before re-rendering
  // (mirrors the HydrationTrackerFull __htfpCleanup pattern).
  if (typeof slotEl.__atfCleanup === 'function') { try { slotEl.__atfCleanup(); } catch (_) {} }

  var draft = props.draft || _getDraft();
  var state = props.state || _getTripState();
  // Plugin-gated tabs (user request): with the Gear Manager / Map /
  // Detailed Forecast plugin off the matching tab disappears so the panel
  // never links to a surface its plugin doesn't provide. Briefing is the
  // base tab and always stays.
  var tabGearOn = _pluginEnabled('gearManager');
  var tabRouteOn = _pluginEnabled('map');
  // User request: "don't show the log my trip if the journal is not
  // available". With the Trip Journal plugin off there is no journal surface
  // to open — the active-trip CTA becomes FINISH TRIP (summary), matching
  // the AT canvas deploy row (same atIsPluginEnabled('journal') gate).
  var journalOn = _pluginEnabled('journal');
  // Solar daylight/departure window is weather-data-owned surface — hidden
  // entirely when the weather plugin is disabled (same gate as the hero
  // weather block / AT triggers list).
  var weatherOn = _pluginEnabled('weather');
  // Hydration & Nutrition summary chips (💧 water · 🍎 kcal · 🧂 tabs) are
  // owned by the hydration plugin — hidden when it's disabled so the status
  // card never shows planner data for a surface the plugin doesn't provide
  // (user request).
  var hydrationOn = _pluginEnabled('hydration');
  var cs = _getConfirm();
  var wData = _getWeather();
  var route = _getRoute();
  var gear = _getGearPack();
  var lastResult = (typeof window !== 'undefined' && window.lastApiResult) ? window.lastApiResult : null;
  var score = (lastResult && typeof lastResult.score === 'number') ? lastResult.score : null;
  var alertCount = 0;
  try {
    var adv = (lastResult && (lastResult.advice || lastResult.forecastAlerts || lastResult.generalAlerts)) || [];
    if (Array.isArray(adv)) alertCount = adv.length;
  } catch (_) {}
  var tripName = (draft && (draft.name || draft.title || draft.destination)) ||
    (draft && draft.origin ? String(draft.origin) : 'My Trip');

  // Real Go/No-Go values (no fabricated telemetry):
  var cur = (wData && wData.current) ? wData.current : null;
  var weatherVal = cur
    ? ((cur.condition || '—') + (cur.rain != null ? ' (' + Math.round(cur.rain) + '%)' : ''))
    : 'Unavailable';
  var gearVal = gear.total > 0 ? gear.pct + '% Pkd' : 'Empty';
  var safetyVal = score != null ? score + '/100' : (alertCount > 0 ? alertCount + ' alert' + (alertCount !== 1 ? 's' : '') : '—');
  var prepDone = cs.weatherConfirmed && cs.packedComplete;
  var prepVal = prepDone ? '✓ Ready' : ((cs.weatherConfirmed ? 1 : 0) + (cs.packedComplete ? 1 : 0) + '/2 confirmed');
  var goAction = prepDone ? 'All Go ✓' : 'Pre-flight in progress';
  // START TRIP launch CTA mirrors the AT canvas deploy button (user
  // request): GREEN (emerald) when there are no warnings — AMBER review
  // tint while BOTH pre-flight confirms are outstanding. Same condition as
  // atHydrateDeployBtn's showWarning (incomplete steps + both unconfirmed);
  // once either confirm is done the CTA is ready-green. Never applied in
  // active/complete (those states use the green LOG/FINISH CTA).
  var launchReview = state !== 'active' && state !== 'complete' &&
    !cs.weatherConfirmed && !cs.packedComplete;

  // Real solar cycle (sunrise/sunset from the weather service):
  var hasSun = !!(wData && wData.sunriseRaw && wData.sunsetRaw);
  var sunriseT = hasSun ? (wData.sunrise || _fmtTime(wData.sunriseRaw)) : '';
  var sunsetT = hasSun ? (wData.sunset || _fmtTime(wData.sunsetRaw)) : '';
  var daylightTxt = hasSun ? _fmtHours((wData.sunsetRaw - wData.sunriseRaw)) : '';
  var startT = '';
  var campT = '';
  try {
    if (hasSun) {
      startT = window.TripTimeAdvisor.recommendedDepartFromRaw({ startDate: draft && draft.startDate }, wData.sunriseRaw);
      startT = startT.time || '';
      campT = window.TripTimeAdvisor.recommendedCampFromRaw(draft && draft.startDate, wData.sunsetRaw);
    }
  } catch (_) {}
  var day1 = (wData && wData.days && wData.days[0]) ? wData.days[0] : null;
  var highC = day1 && day1.peak && day1.peak.temp != null ? day1.peak.temp : (cur ? cur.temp : null);
  var lowC = day1 && day1.cold && day1.cold.temp != null ? day1.cold.temp : null;
  var windKmh = cur && cur.wind != null ? cur.wind : null;
  var rainPct = cur && cur.rain != null ? cur.rain : null;
  var daylightLeftTxt = '';
  if (hasSun && typeof wData.sunsetRaw === 'number') {
    var sunsetMs = wData.sunsetRaw > 1e11 ? wData.sunsetRaw : wData.sunsetRaw * 1000;
    var remSecs = Math.max(0, Math.floor((sunsetMs - Date.now()) / 1000));
    if (remSecs > 0) {
      var remH = Math.floor(remSecs / 3600);
      var remM = Math.floor((remSecs % 3600) / 60);
      daylightLeftTxt = (remH > 0 ? (remH + 'h ') : '') + remM + 'm left';
    } else {
      daylightLeftTxt = 'Dusk passed';
    }
  }

  // Real route data (draft.routeId → SavedRoutesPanel) or the draft distance.
  var routeWps = [];
  var routeDist = null;
  if (route && Array.isArray(route.waypoints)) {
    for (var rwi = 0; rwi < route.waypoints.length; rwi++) {
      var rwp = route.waypoints[rwi];
      if (!rwp) continue;
      routeWps.push({
        name: rwp.name || rwp.label || ('Waypoint ' + (rwi + 1)),
        dist: (typeof rwp.distance === 'number') ? rwp.distance : (typeof rwp.mile === 'number' ? rwp.mile : null),
        elev: (typeof rwp.elevation === 'number') ? rwp.elevation : null
      });
    }
    routeDist = (typeof route.distance === 'number') ? route.distance : null;
  } else if (draft && typeof draft.distance === 'number') {
    routeDist = draft.distance;
  }
  var routeBadge = routeDist != null
    ? '📍 ' + routeDist.toFixed(1) + ' km' + (routeWps.length ? ' · ' + routeWps.length + ' waypoints' : '')
    : (draft && draft.origin ? '📍 ' + String(draft.origin) : '📍 Route');

  // ── Trip-status summary (user request) ─────────────────────────────
  // Pre-deploy: countdown to startDate + itinerary meta chips. Active:
  // live elapsed time, next waypoint, route + hydration summaries — the
  // widget reads as a real mission status, not a static card.
  var startsInSecs = state === 'pre-deploy' ? _getStartsInSecs(draft) : null;
  var elapsedSecs = state === 'active' ? _getElapsedSecs() : null;
  var hydr = _getHydrationSummary(draft);
  var destLabel = '';
  var originLabel = '';
  try {
    if (typeof window !== 'undefined' && typeof window.tdFormatLocation === 'function') {
      destLabel = window.tdFormatLocation((draft && (draft.destination || draft.name || draft.title)) || '', '');
      originLabel = window.tdFormatLocation((draft && draft.origin) || '', '');
    }
  } catch (_) {}
  if (!destLabel && draft) destLabel = String(draft.destination || draft.name || draft.title || '').trim();
  if (!originLabel && draft) originLabel = String(draft.origin || '').trim();
  var actLabel = _activityLabel(draft && draft.activity);
  var durLabel = '';
  try {
    if (typeof window !== 'undefined' && typeof window.tdFormatDuration === 'function'
      && draft && typeof draft.durationDays === 'number') {
      durLabel = window.tdFormatDuration(draft.durationDays);
    }
  } catch (_) {}
  var distLabel = routeDist != null ? routeDist.toFixed(1) + ' km' : '';
  // "Next waypoint": the first real stop after the start (waypoint[0] is
  // the trailhead); single-waypoint routes fall back to that one stop.
  var nextWp = null;
  if (routeWps.length > 1) nextWp = routeWps[1];
  else if (routeWps.length === 1) nextWp = routeWps[0];

  var statusBig = '';
  var statusSub = '';
  var statusChips = [];
  if (state === 'active') {
    var liveTxt = elapsedSecs != null ? _fmtCountdown(elapsedSecs) : '';
    statusBig = '⏱ ' + (liveTxt || _t('widget.activeTrip.status.liveNow', 'Live'));
    statusSub = _t('widget.activeTrip.status.onTrail', 'On trail');
    if (nextWp) statusSub += ' · ' + _t('widget.activeTrip.status.next', 'Next') + ': ' + nextWp.name;
    if (distLabel) statusChips.push('📍 ' + distLabel + (routeWps.length ? ' · ' + routeWps.length + ' ' + _t('widget.activeTrip.status.stops', 'stops') : ''));
    if (hydrationOn && hydr && hydr.water) statusChips.push('💧 ' + hydr.water.toFixed(1) + 'L');
    if (hydrationOn && hydr && hydr.kcal) statusChips.push('🍎 ' + hydr.kcal.toLocaleString() + ' ' + _t('widget.activeTrip.status.kcal', 'kcal'));
    if (hydrationOn && hydr && hydr.electrolytes) statusChips.push('🧂 ' + hydr.electrolytes + ' ' + _t('widget.activeTrip.status.tabs', 'tabs'));
    if (!statusChips.length && (destLabel || originLabel)) statusChips.push('🏁 ' + (destLabel || originLabel));
  } else if (state === 'complete') {
    statusBig = '🏁 ' + _t('widget.activeTrip.status.tripComplete', 'Trip complete');
    statusSub = destLabel || originLabel;
    if (distLabel) statusChips.push('📍 ' + distLabel + (routeWps.length ? ' · ' + routeWps.length + ' ' + _t('widget.activeTrip.status.stops', 'stops') : ''));
    if (durLabel) statusChips.push('⏱ ' + durLabel);
    if (hydrationOn && hydr && hydr.water) statusChips.push('💧 ' + hydr.water.toFixed(1) + 'L');
  } else {
    var startTxt = startsInSecs != null ? _fmtCountdown(startsInSecs) : '';
    statusBig = '⏳ ' + (startTxt || _t('widget.activeTrip.status.readyToDepart', 'Ready to depart'));
    statusSub = _t('widget.activeTrip.status.startsIn', 'Until departure');
    if (destLabel) statusSub += ' · 🏁 ' + destLabel;
    else if (originLabel) statusSub += ' · 🏁 ' + originLabel;
    if (actLabel) statusChips.push('🥾 ' + actLabel);
    if (durLabel) statusChips.push('⏱ ' + durLabel);
    if (distLabel) statusChips.push('📍 ' + distLabel);
    if (gear.total > 0) statusChips.push('🎒 ' + gear.pct + '% ' + _t('widget.activeTrip.status.packed', 'packed'));
  }
  var statusChipsHtml = statusChips.map(function (c) {
    return '<span class="atf-status-chip">' + _esc(c) + '</span>';
  }).join('');
  var statusCardHtml =
    '<div class="atf-card" style="--atf-acc:#06b6d4;">' +
      '<div class="atf-card-head">' +
        '<span class="atf-card-title"><span class="atf-chip">🧭</span> ' + _t('widget.activeTrip.status.title', 'Trip Status') + '</span>' +
      '</div>' +
      '<div class="atf-status-hero">' +
        '<div class="atf-status-big" id="atf-status-big">' + _esc(statusBig) + '</div>' +
        (statusSub ? '<div class="atf-status-sub" id="atf-status-sub">' + _esc(statusSub) + '</div>' : '') +
      '</div>' +
      (statusChipsHtml ? '<div class="atf-status-chips" id="atf-status-chips">' + statusChipsHtml + '</div>' : '') +
    '</div>';

  // Gear tab → real item groups with weights + packed state. The wiring's
  // updateGearMath() re-computes the metrics on interaction, so the initial
  // markup must already carry the real numbers. Each row also carries the
  // item NAME (data-name) so toggles persist through the canonical
  // td_gear_checklist + packedComplete-invalidation contract (mirrors
  // GearPackWidget's _writeChecklist / _invalidateGearConfirmation).
  var gearGroupsHtml = '';
  var gearTotalWt = gear.baseG + gear.wornG + gear.consG;
  var groupKeys = Object.keys(gear.groups);
  if (groupKeys.length === 0) {
    gearGroupsHtml = '<div style="font-size:11px; color:#94a3b8; line-height:1.5; padding:6px 2px;">No gear items yet — plan your pack in the Gear Pack step.</div>';
  } else {
    for (var gki = 0; gki < groupKeys.length; gki++) {
      var gk = groupKeys[gki];
      var gItems = gear.groups[gk] || [];
      var gWt = 0;
      for (var gii = 0; gii < gItems.length; gii++) if (gItems[gii].packed) gWt += gItems[gii].wt;
      gearGroupsHtml += '<div class="atf-gear-group">' +
        '<div class="atf-gear-group-hd"><span>🎒 ' + _esc(gk) + '</span><span style="color:#64748b; font-size:10px;">' + _fmtWt(gWt) + ' packed</span></div>';
      for (var gij = 0; gij < gItems.length; gij++) {
        var gi = gItems[gij];
        var badgeTxt, badgeStyle;
        if (gi.badge === 'must') { badgeTxt = '⚠ REQUIRED'; badgeStyle = 'background:rgba(244,63,94,0.15); border:1px solid rgba(244,63,94,0.35); color:#fda4af; font-size:9px; font-weight:800; padding:1px 5px; border-radius:4px;'; }
        else if (gi.badge === 'auto') { badgeTxt = 'AUTO'; badgeStyle = 'background:rgba(245,158,11,0.15); border:1px solid rgba(245,158,11,0.35); color:#fde68a; font-size:9px; font-weight:800; padding:1px 5px; border-radius:4px;'; }
        else if (gi.type === 'worn') { badgeTxt = 'Worn'; badgeStyle = 'font-size:9.5px; color:#f59e0b; font-weight:700;'; }
        else if (gi.type === 'cons') { badgeTxt = 'Consumable'; badgeStyle = 'font-size:9.5px; color:#a855f7; font-weight:700;'; }
        else { badgeTxt = _fmtWt(gi.wt); badgeStyle = 'font-family:monospace; font-size:10px; color:#94a3b8;'; }
        gearGroupsHtml += '<div class="atf-gear-item" data-weight="' + gi.wt + '" data-type="' + gi.type + '" data-name="' + _esc(gi.name) + '">' +
          '<div style="display:flex; align-items:center; gap:8px;"><div class="atf-gear-chk' + (gi.packed ? ' checked' : '') + '"></div><span>' + _esc(gi.name) + '</span></div>' +
          '<span style="' + badgeStyle + '">' + _esc(badgeTxt) + '</span>' +
          '</div>';
      }
      gearGroupsHtml += '</div>';
    }
  }

  // Active state: Dead Weight view instead of pre-trip packing checklist
  var usedState = _readUsedState();
  var deadG = 0;
  var deadItemsCount = 0;
  var deadWeightRowsHtml = '';

  for (var pi = 0; pi < gear.items.length; pi++) {
    var pItem = gear.items[pi];
    if (!pItem.packed) continue;
    var isUnused = usedState[pItem.name] === false;
    if (isUnused) {
      deadG += pItem.wt;
      deadItemsCount++;
    }
    deadWeightRowsHtml += '<div class="atf-gear-item" data-atf-dw-item="' + _esc(pItem.name) + '" style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;border-top:1px solid rgba(255,255,255,0.04);font-size:11px;">' +
      '<div style="display:flex;align-items:center;gap:8px;">' +
        '<span style="font-size:13px;" aria-hidden="true">' + (isUnused ? '⚠️' : '🎒') + '</span>' +
        '<span style="font-weight:600;' + (isUnused ? 'color:#fda4af;' : '') + '">' + _esc(pItem.name) + '</span>' +
      '</div>' +
      '<div style="display:flex;align-items:center;gap:8px;">' +
        '<span style="font-family:monospace;font-size:10px;color:#94a3b8;">' + _fmtWt(pItem.wt) + '</span>' +
        '<button type="button" class="atf-dw-toggle ' + (isUnused ? 'unused' : 'used') + '" data-atf-dw-toggle="1" data-atf-dw-name="' + _esc(pItem.name) + '">' +
          (isUnused ? '✗ unused' : '✓ used') +
        '</button>' +
      '</div>' +
    '</div>';
  }

  var activeGearPaneHtml =
    '<div class="atf-gear-metrics">' +
      '<div class="atf-gear-box"><div class="lbl">Total Pack</div><div class="val" id="atf-g-tot" style="color:#06b6d4;">' + _fmtWt(gearTotalWt) + '</div></div>' +
      '<div class="atf-gear-box"><div class="lbl">Base Wt</div><div class="val" id="atf-g-base" style="color:#10b981;">' + _fmtWt(gear.baseG) + '</div></div>' +
      '<div class="atf-gear-box"><div class="lbl">Dead Wt</div><div class="val" id="atf-g-dead" style="color:' + (deadG > 0 ? '#ef4444' : '#10b981') + ';">' + (deadG > 0 ? _fmtWt(deadG) : '0 g') + '</div></div>' +
      '<div class="atf-gear-box"><div class="lbl">Consumables</div><div class="val" id="atf-g-cons" style="color:#a855f7;">' + _fmtWt(gear.consG) + '</div></div>' +
    '</div>' +

    '<div style="background:linear-gradient(165deg, rgba(15,23,42,0.85), rgba(8,14,28,0.92)); border:1px solid ' + (deadG > 0 ? 'rgba(239,68,68,0.35)' : 'rgba(255,255,255,0.08)') + '; border-radius:12px; padding:10px 12px; display:flex; flex-direction:column; gap:4px;">' +
      '<div style="display:flex; justify-content:space-between; align-items:center; font-size:11.5px;">' +
        '<span style="font-weight:800; color:#fff;">⚖️ Dead Weight Audit</span>' +
        '<span style="font-weight:800; color:' + (deadG > 0 ? '#fca5a5' : '#6ee7b7') + ';" id="atf-dw-status">' + (deadG > 0 ? _fmtWt(deadG) + ' (' + deadItemsCount + ' unused)' : '0 g · No dead weight') + '</span>' +
      '</div>' +
      '<div style="font-size:10px; color:#94a3b8; line-height:1.4;">Mark items you carried but did not need or use on trail to optimize your pack for next time.</div>' +
    '</div>' +

    '<div class="atf-gear-group">' +
      '<div class="atf-gear-group-hd"><span>🎒 Packed Items (' + gear.packedCount + ')</span><span style="color:#64748b; font-size:10px;">Tap to audit</span></div>' +
      (deadWeightRowsHtml || '<div style="font-size:11px;color:#94a3b8;padding:12px;text-align:center;">No packed items to audit.</div>') +
    '</div>';

  // Route pane → real waypoint rows (or a neutral empty state).
  var routeWpsHtml = '';
  if (routeWps.length === 0) {
    routeWpsHtml = '<div style="font-size:11px; color:#94a3b8; line-height:1.5; padding:6px 2px;">No route waypoints yet — create the trip from a saved route to see the full itinerary.</div>';
  } else {
    var wpIcons = ['🅰️', '💧', '🏞️', '⛺', '🏁', '📍'];
    var wpColors = ['#10b981', '#06b6d4', '#f59e0b', '#6ee7b7', '#a855f7', '#94a3b8'];
    for (var wpi = 0; wpi < routeWps.length; wpi++) {
      var rw = routeWps[wpi];
      var ic = wpIcons[wpi % wpIcons.length];
      var cl = wpColors[wpi % wpColors.length];
      routeWpsHtml += '<div class="atf-wp-row"><div class="atf-wp-left"><span style="color:' + cl + ';">' + ic + '</span>' +
        '<div><strong>' + _esc(rw.name) + '</strong>' +
        (rw.dist != null ? '<div style="font-size:9.5px; color:#94a3b8;">' + rw.dist.toFixed(1) + ' km</div>' : '') +
        '</div></div>' +
        (rw.elev != null ? '<div style="text-align:right;"><div class="atf-wp-elev">' + Math.round(rw.elev) + ' m</div></div>' : '') +
        '</div>';
    }
  }

  // Compact card mode (Focus-grid slot on the depart/start step, user
  // request): head + Go/No-Go pillars + launch CTA, reusing the full
  // widget's classes/styles. The full tabbed panel is reserved for the
  // right inspector (which mounts without props.compact).
  if (props.compact) {
    var compactHtml =
      '<div class="atf-widget atf-compact">' +
        '<div class="atf-head">' +
          '<div class="atf-title"><span class="emoji">🚀</span> ' + _esc(tripName) + '</div>' +
          '<span class="atf-badge"><span class="dot" aria-hidden="true"></span> ' + (state === 'active' ? 'Active Trail' : 'Step 2c Depart') + '</span>' +
        '</div>' +
        '<div class="atf-body">' +
          // Trip status strip (user request): countdown / live elapsed +
          // next waypoint at a glance on the Focus card.
          '<div class="atf-status atf-status--compact">' +
            '<span class="atf-status-hero-sm">' + _esc(statusBig) + '</span>' +
            (statusSub ? '<span class="atf-status-sub-sm">' + _esc(statusSub) + '</span>' : '') +
          '</div>' +
          (state !== 'active' ? '<div class="atf-card" style="--atf-acc:#10b981;">' +
            '<div class="atf-card-head">' +
              '<span class="atf-card-title"><span class="atf-chip">🟢</span> Pre-Trail Go / No-Go</span>' +
              '<span class="atf-card-action" style="color:#10b981;">' + _esc(goAction) + '</span>' +
            '</div>' +
            '<div class="atf-gonogo-grid">' +
              '<div class="atf-pillar" data-pillar="weather"><div class="atf-p-icon">🌤️</div><div class="atf-p-title">Weather</div><div class="atf-p-val">' + _esc(weatherVal) + '</div></div>' +
              '<div class="atf-pillar" data-pillar="gear"><div class="atf-p-icon">🎒</div><div class="atf-p-title">Gear</div><div class="atf-p-val">' + _esc(gearVal) + '</div></div>' +
              '<div class="atf-pillar" data-pillar="safety"><div class="atf-p-icon">👥</div><div class="atf-p-title">Safety</div><div class="atf-p-val">' + _esc(safetyVal) + '</div></div>' +
              '<div class="atf-pillar" data-pillar="prep"><div class="atf-p-icon">✅</div><div class="atf-p-title">Prep</div><div class="atf-p-val">' + _esc(prepVal) + '</div></div>' +
            '</div>' +
          '</div>' : '') +
        '</div>' +
        '<div class="atf-footer">' +
          '<button type="button" class="atf-launch-btn' + (launchReview ? ' atf-launch-btn--review' : '') + (state === 'active' ? ' atf-launch-btn--active' : '') + '"' + (state === 'complete' ? ' style="display:none;"' : '') + '>' +
            (state === 'active' ? (journalOn ? '📓 LOG MY TRIP' : '🏁 FINISH TRIP') : (launchReview ? '⚠️ START TRIP' : '🚀 START TRIP')) +
          '</button>' +
        '</div>' +
      '</div>';
    slotEl.innerHTML = compactHtml;
    var compactLaunch = slotEl.querySelector('.atf-launch-btn');
    if (compactLaunch) {
      compactLaunch.addEventListener('click', function () {
        if (state === 'active') {
          // User request: once the trip is live the trail-step CTA is
          // LOG MY TRIP — the tap moves the user to the Journal panel
          // (deploy already happened; we never re-launch). With the journal
          // plugin off there is no journal — the CTA reads FINISH TRIP and
          // routes to the summary, matching the AT canvas.
          if (typeof window.globalShowPanel === 'function') {
            window.globalShowPanel(journalOn ? 'journal' : 'summary');
          }
        } else if (typeof window.globalDeployMission === 'function') {
          window.globalDeployMission();
        }
      });
    }
    return;
  }

  var html =
    '<div class="atf-widget">' +
      
      // Header
      '<div class="atf-head">' +
        '<div class="atf-title"><span class="emoji">🚀</span> ' + _esc(tripName) + '</div>' +
        '<span class="atf-badge"><span class="dot" aria-hidden="true"></span> ' + (state === 'active' ? 'Active Trail' : 'Step 2c Depart') + '</span>' +
      '</div>' +

      // Tabs Bar — plugin-gated (user request): tabs whose owning plugin
      // is disabled are omitted entirely, mirroring the stepper skipping
      // the step and the rail dropping the button.
      '<div class="atf-tabs-bar">' +
        '<button type="button" class="atf-tab active" data-atf-tab="briefing">📋 Briefing</button>' +
        (tabGearOn ? '<button type="button" class="atf-tab" data-atf-tab="gear">' + (state === 'active' ? '⚖️ Dead Weight' : '🎒 Gear Pack') + '</button>' : '') +
        (tabRouteOn ? '<button type="button" class="atf-tab" data-atf-tab="route">🌍 Route &amp; Waypoints</button>' : '') +
      '</div>' +

      // Body Panes
      '<div class="atf-body">' +

        // TAB 1: BRIEFING COMPOSITE
        '<div class="atf-tab-pane active" id="atf-pane-briefing">' +

          // Trip Status summary (user request): the first thing the user
          // sees is the mission status — countdown + itinerary meta before
          // launch, live elapsed + next waypoint + route/hydration
          // summaries while on trail.
          statusCardHtml +

          // Go / No-Go Radar (real values)
          (state !== 'active' ? '<div class="atf-card" style="--atf-acc:#10b981;">' +
            '<div class="atf-card-head">' +
              '<span class="atf-card-title"><span class="atf-chip">🟢</span> Pre-Trail Go / No-Go</span>' +
              '<span class="atf-card-action" style="color:#10b981;">' + _esc(goAction) + '</span>' +
            '</div>' +
            '<div class="atf-gonogo-grid">' +
              '<div class="atf-pillar" data-pillar="weather"><div class="atf-p-icon">🌤️</div><div class="atf-p-title">Weather</div><div class="atf-p-val">' + _esc(weatherVal) + '</div></div>' +
              '<div class="atf-pillar" data-pillar="gear"><div class="atf-p-icon">🎒</div><div class="atf-p-title">Gear</div><div class="atf-p-val" id="atf-p-gear-val">' + _esc(gearVal) + '</div></div>' +
              '<div class="atf-pillar" data-pillar="safety"><div class="atf-p-icon">👥</div><div class="atf-p-title">Safety</div><div class="atf-p-val">' + _esc(safetyVal) + '</div></div>' +
              '<div class="atf-pillar" data-pillar="prep"><div class="atf-p-icon">✅</div><div class="atf-p-title">Prep</div><div class="atf-p-val">' + _esc(prepVal) + '</div></div>' +
            '</div>' +
            '<div class="atf-info-box" id="atf-pillar-info-box"></div>' +
          '</div>' : '') +

           // Solar Horizon & Departure Window Hero (real sunrise/sunset).
           // User request: hidden when the weather plugin is disabled — the
           // sunrise/sunset departure window is weather-data-owned surface.
           (weatherOn ? '<div class="atf-solar-hero">' +
             '<div class="atf-solar-head">' +
               '<span style="font-size:11px; font-weight:800; color:#fff; display:flex; align-items:center; gap:6px;"><span>☀️</span> Daylight &amp; Departure Window</span>' +
               '<span style="font-size:10px; font-family:var(--font-mono,monospace); color:#f59e0b; font-weight:700;">' + (daylightTxt ? _esc(daylightTxt) + ' Daylight' : '—') + '</span>' +
               '<button type="button" class="atf-solar-toggle" aria-label="Toggle Daylight &amp; Departure Window" aria-expanded="true" title="Toggle"></button>' +
             '</div>' +
             '<div class="atf-solar-body">' +
            (hasSun
              ? '<div class="solar-timeline-track-wrap">' +
                  '<div class="atf-solar-bar">' +
                    '<div class="atf-band-dawn" title="Dawn (' + _esc(sunriseT) + ')"></div>' +
                    '<div class="atf-band-depart" title="Suggested start (' + _esc(startT) + ')"></div>' +
                    '<div class="atf-band-day" title="Prime Daylight"></div>' +
                    '<div class="atf-band-dusk" title="Sunset (' + _esc(sunsetT) + ')"></div>' +
                  '</div>' +
                  '<div class="atf-solar-markers">' +
                    '<span>' + _esc(sunriseT) + ' Dawn</span>' +
                    '<span style="color:#6ee7b7; font-weight:800;">' + _esc(startT) + ' Start</span>' +
                    '<span>12:00 Noon</span>' +
                    '<span style="color:#fde68a; font-weight:800;">' + _esc(campT) + ' Camp</span>' +
                    '<span>' + _esc(sunsetT) + ' Sunset</span>' +
                  '</div>' +
                '</div>'
              : '<div class="atf-solar-unavail">' + _solarStatusBadge() + '</div>') +
            '<div class="atf-adv-grid">' +
              (state === 'active' ? (
                '<div class="atf-adv-card depart">' +
                  '<div class="atf-adv-badge" style="background:rgba(245,158,11,0.25);color:#fde68a;border:1px solid #f59e0b;">🌅 REMAINING DAYLIGHT</div>' +
                  '<div class="atf-adv-time">' + (daylightLeftTxt || 'Sun set') + '</div>' +
                  '<div class="adv-pills-list">' +
                    '<span class="atf-adv-pill">☀️ Sunset at <strong>' + (sunsetT ? _esc(sunsetT) : '—') + '</strong></span>' +
                    '<span class="atf-adv-pill">🌡️ <strong>' + (cur && cur.temp != null ? _esc(Math.round(cur.temp) + '°C') : (highC != null ? _esc(Math.round(highC) + '°C') : '—')) + '</strong> ' + (cur && cur.condition ? _esc(cur.condition) : 'Conditions') + '</span>' +
                    '<span class="atf-adv-pill">💨 <strong>' + (windKmh != null ? _esc(Math.round(windKmh) + ' km/h') : '—') + '</strong> Wind</span>' +
                  '</div>' +
                '</div>' +
                '<div class="atf-adv-card camp">' +
                  '<div class="atf-adv-badge">⛺ CAMP WINDOW</div>' +
                  '<div class="atf-adv-time">' + (campT ? 'Before ' + _esc(campT) : 'Before Dusk') + '</div>' +
                  '<div class="adv-pills-list">' +
                    '<span class="atf-adv-pill">🌡️ <strong>' + (lowC != null ? _esc(Math.round(lowC) + '°C') : '—') + '</strong> Night low</span>' +
                    '<span class="atf-adv-pill">🌧️ <strong>' + (rainPct != null ? _esc(Math.round(rainPct) + '%') : '—') + '</strong> Rain chance</span>' +
                    '<span class="atf-adv-pill">🌅 <strong>' + (sunsetT ? _esc(sunsetT) : '—') + '</strong> Sunset</span>' +
                  '</div>' +
                '</div>'
              ) : (
                '<div class="atf-adv-card depart">' +
                  '<div class="atf-adv-badge">🎯 SUGGESTED START</div>' +
                  '<div class="atf-adv-time">' + (startT ? _esc(startT) : '—') + '</div>' +
                  '<div class="adv-pills-list">' +
                    '<span class="atf-adv-pill">🌡️ <strong>' + (highC != null ? _esc(Math.round(highC) + '°C') : '—') + '</strong> ' + (cur && cur.condition ? _esc(cur.condition) : 'Conditions') + '</span>' +
                    '<span class="atf-adv-pill">💨 <strong>' + (windKmh != null ? _esc(Math.round(windKmh) + ' km/h') : '—') + '</strong> Wind</span>' +
                    '<span class="atf-adv-pill">🛡️ <strong>' + (daylightTxt ? _esc(daylightTxt) : '—') + '</strong> Daylight</span>' +
                  '</div>' +
                  (hasSun ? '<button type="button" class="atf-solar-use-btn" data-solar-use="start" aria-label="Use suggested start time">Use Start Time</button>' : '') +
                '</div>' +
                '<div class="atf-adv-card camp">' +
                  '<div class="atf-adv-badge">⏰ TARGET CAMP</div>' +
                  '<div class="atf-adv-time">' + (campT ? 'Before ' + _esc(campT) : 'Before Dusk') + '</div>' +
                  '<div class="adv-pills-list">' +
                    '<span class="atf-adv-pill">🌡️ <strong>' + (lowC != null ? _esc(Math.round(lowC) + '°C') : '—') + '</strong> Night low</span>' +
                    '<span class="atf-adv-pill">🌧️ <strong>' + (rainPct != null ? _esc(Math.round(rainPct) + '%') : '—') + '</strong> Rain chance</span>' +
                    '<span class="atf-adv-pill">🌅 <strong>' + (sunsetT ? _esc(sunsetT) : '—') + '</strong> Sunset</span>' +
                  '</div>' +
                '</div>'
              )) +
            '</div>' +
           '</div>' +
          '</div>' : '') +

          // Route Map Mini Preview Card (real route / neutral empty state).
          // Item 23: hidden entirely when the In-App Map plugin is disabled —
          // the static SVG preview is map-plugin-owned surface (same gate as
          // the Route & Waypoints tab + the ActiveTripView Trip Map card).
          (tabRouteOn ? (
          '<div class="atf-card" style="--atf-acc:#06b6d4;">' +
            '<div class="atf-card-head">' +
              '<span class="atf-card-title"><span class="atf-chip">🌍</span> Route Map &amp; Leg 1 Itinerary</span>' +
              (tabRouteOn ? '<span class="atf-card-action" data-jump-tab="route">' + (routeWps.length ? 'Waypoints (' + routeWps.length + ') →' : 'Details →') + '</span>' : '') +
            '</div>' +
            '<div class="atf-map-wrap">' +
              '<svg class="atf-map-svg" viewBox="0 0 400 130" preserveAspectRatio="none">' +
                '<defs>' +
                  '<linearGradient id="atfMapGrad" x1="0%" y1="100%" x2="100%" y2="0%">' +
                    '<stop offset="0%" stop-color="#10b981"/>' +
                    '<stop offset="50%" stop-color="#06b6d4"/>' +
                    '<stop offset="100%" stop-color="#a855f7"/>' +
                  '</linearGradient>' +
                '</defs>' +
                '<path d="M 30,105 C 90,90 130,40 190,50 S 290,105 370,30" fill="none" stroke="url(#atfMapGrad)" stroke-width="3.5" stroke-linecap="round"/>' +
                '<circle cx="30" cy="105" r="5" fill="#10b981" stroke="#fff" stroke-width="2"/>' +
                '<circle cx="150" cy="45" r="4.5" fill="#06b6d4" stroke="#fff" stroke-width="1.5"/>' +
                '<circle cx="230" cy="80" r="4.5" fill="#f59e0b" stroke="#fff" stroke-width="1.5"/>' +
                '<circle cx="370" cy="30" r="5" fill="#a855f7" stroke="#fff" stroke-width="2"/>' +
                '<text x="38" y="108" fill="#fff" font-size="9" font-weight="700">' + _esc(routeWps[0] ? routeWps[0].name : (draft && draft.origin ? String(draft.origin) : 'Start')) + '</text>' +
                (routeWps.length > 1 ? '<text x="150" y="42" fill="#06b6d4" font-size="9" font-weight="700">' + _esc(routeWps[1].name) + '</text>' : '') +
                (routeWps.length > 2 ? '<text x="230" y="88" fill="#6ee7b7" font-size="9" font-weight="700">' + _esc(routeWps[2].name) + '</text>' : '') +
              '</svg>' +
              '<div class="atf-map-badge">' + _esc(routeBadge) + '</div>' +
            '</div>' +
            (routeWps.length === 0
              ? '<div style="font-size:10.5px; color:#94a3b8; margin-top:6px; line-height:1.5;">No saved route applied — add waypoints in the Trip Designer to see the full itinerary here.</div>'
              : '') +
          '</div>'
          ) : '') +

        '</div>' +

        // TAB 2: INTERACTIVE GEAR PACK / DEAD WEIGHT AUDIT
        '<div class="atf-tab-pane" id="atf-pane-gear">' +
          (state === 'active'
            ? activeGearPaneHtml
            : (
              '<div class="atf-gear-metrics">' +
                '<div class="atf-gear-box"><div class="lbl">Total Pack</div><div class="val" id="atf-g-tot" style="color:#06b6d4;">' + _fmtWt(gearTotalWt) + '</div></div>' +
                '<div class="atf-gear-box"><div class="lbl">Base Wt</div><div class="val" id="atf-g-base" style="color:#10b981;">' + _fmtWt(gear.baseG) + '</div></div>' +
                '<div class="atf-gear-box"><div class="lbl">Worn</div><div class="val" id="atf-g-worn" style="color:#f59e0b;">' + _fmtWt(gear.wornG) + '</div></div>' +
                '<div class="atf-gear-box"><div class="lbl">Consumables</div><div class="val" id="atf-g-cons" style="color:#a855f7;">' + _fmtWt(gear.consG) + '</div></div>' +
              '</div>' +

              '<div style="background:rgba(0,0,0,0.4); border:1px solid rgba(255,255,255,0.08); border-radius:8px; padding:8px 12px; display:flex; flex-direction:column; gap:6px;">' +
                '<div style="display:flex; justify-content:space-between; align-items:center; font-size:11px;">' +
                  '<span style="font-weight:700; color:#fff;">Pack Verification</span>' +
                  '<span style="font-weight:800; color:#10b981;" id="atf-gear-pack-status">' + gear.pct + '% Packed (' + gear.packedCount + '/' + gear.total + ')</span>' +
                '</div>' +
                '<div class="atf-gear-progress-track"><div class="atf-gear-progress-fill" id="atf-gear-prog-fill" style="width:' + gear.pct + '%;"></div></div>' +
              '</div>' +
              gearGroupsHtml +
              '<div style="display:flex; gap:8px; margin-top:4px;">' +
                '<button type="button" class="atf-sub-btn" id="atf-pack-all">✓ Pack All Items</button>' +
                '<button type="button" class="atf-sub-btn" id="atf-reset-pack">⟳ Reset</button>' +
              '</div>'
            )) +
        '</div>' +

        // TAB 3: ROUTE & WAYPOINTS (real route waypoints)
        '<div class="atf-tab-pane" id="atf-pane-route">' +
          '<div class="atf-map-wrap">' +
            '<svg class="atf-map-svg" viewBox="0 0 400 130" preserveAspectRatio="none">' +
              '<path d="M 30,105 C 90,90 130,40 190,50 S 290,105 370,30" fill="none" stroke="url(#atfMapGrad)" stroke-width="3.5" stroke-linecap="round"/>' +
              '<circle cx="30" cy="105" r="5" fill="#10b981" stroke="#fff" stroke-width="2"/>' +
              '<circle cx="150" cy="45" r="4.5" fill="#06b6d4" stroke="#fff" stroke-width="1.5"/>' +
              '<circle cx="230" cy="80" r="4.5" fill="#f59e0b" stroke="#fff" stroke-width="1.5"/>' +
              '<circle cx="370" cy="30" r="5" fill="#a855f7" stroke="#fff" stroke-width="2"/>' +
            '</svg>' +
            '<div class="atf-map-badge">' + _esc(routeBadge) + '</div>' +
          '</div>' +

          '<div style="font-size:11.5px; font-weight:700; color:#fff; margin-bottom:2px;">📍 Route Waypoints</div>' +
          routeWpsHtml +
        '</div>' +

        // (TAB 4: WEATHER & SUN removed — the briefing pane still surfaces solar
      //  cycle via the dawn/dusk time strip + daylight counter so users keep
      //  sunrise/sunset visibility without the dedicated tab.)

      '</div>' +

      // Footer CTA (state-aware, user request): pre-deploy → START TRIP
      // (deploys); active → LOG MY TRIP (opens the Journal panel — the
      // trail step keeps the user in place after launching) or FINISH TRIP
      // when the journal plugin is off (no journal surface to open);
      // complete → hidden (the trip is over).
      '<div class="atf-footer">' +
        '<div style="display:flex; gap:8px;">' +
          '<button type="button" class="atf-sub-btn" id="atf-sos-btn">🚨 Emergency SOS</button>' +
        '</div>' +
        '<button type="button" class="atf-launch-btn' + (launchReview ? ' atf-launch-btn--review' : '') + (state === 'active' ? ' atf-launch-btn--active' : '') + '"' + (state === 'complete' ? ' style="display:none;"' : '') + '>' +
          '<span>' + (state === 'active' ? (journalOn ? '📓' : '🏁') : (launchReview ? '⚠️' : '🚀')) + '</span>' +
          '<span>' + (state === 'active' ? (journalOn ? 'LOG MY TRIP' : 'FINISH TRIP') : 'START TRIP · LAUNCH TIMER') + '</span>' +
        '</button>' +
      '</div>' +

    '</div>';

  slotEl.innerHTML = html;

  // ── Wiring Interactions ──────────────────────────────────────────────────

  // Canonical demo badge (user request): the solar "Demo data" pill opens
  // the shared demo-data dialog → API-key deep link. Delegated on the slot
  // so re-renders stay wired; Enter/Space honor the role=button contract.
  function _openDemoDialog() {
    if (typeof window === 'undefined') return;
    if (typeof window.DemoDataDialog === 'object' && typeof window.DemoDataDialog.open === 'function') {
      try {
        window.DemoDataDialog.open({
          providerKey: 'openweather',
          icon: '🌤️',
          accent: '#38bdf8',
          accent2: '#0e7490',
          accentSoft: 'rgba(56,189,248,0.14)',
          accentBorder: 'rgba(56,189,248,0.4)',
          titleKey: 'widget.demoData.dialog.title',
          titleFallback: 'Demo data',
          bodyKey: 'widget.demoData.dialog.body',
          bodyFallback: 'This is a preview, not live data, because an API key isn\u2019t connected yet. Add your free key to unlock real conditions at your destination.',
          actionKey: 'widget.demoData.dialog.action.apiKey',
          actionFallback: 'Add API key',
          dismissKey: 'widget.demoData.dialog.dismiss',
          dismissFallback: 'Maybe later'
        });
        return;
      } catch (_) { /* fall through */ }
    }
    if (typeof window !== 'undefined' && typeof window.globalOpenWeatherApiKeyConfig === 'function') {
      try { window.globalOpenWeatherApiKeyConfig(); return; } catch (_) {}
    }
    if (typeof window !== 'undefined' && window.DemoDataDialog &&
        typeof window.DemoDataDialog.openApiKeyConfig === 'function') {
      try { window.DemoDataDialog.openApiKeyConfig('openweather'); } catch (_) {}
    }
  }
  var demoBadgeEl = slotEl.querySelector('[data-gp-action="demo-api-keys"]');
  if (demoBadgeEl && demoBadgeEl.addEventListener) {
    demoBadgeEl.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      if (ev && ev.preventDefault) ev.preventDefault();
      _openDemoDialog();
    });
    demoBadgeEl.addEventListener('keydown', function (ev) {
      if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
      if (ev.preventDefault) ev.preventDefault();
      _openDemoDialog();
    });
  }

  // Tabs switching
  var tabs = slotEl.querySelectorAll('.atf-tab');
  var panes = slotEl.querySelectorAll('.atf-tab-pane');
  tabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      tabs.forEach(function (t) { t.classList.remove('active'); });
      panes.forEach(function (p) { p.classList.remove('active'); });

      tab.classList.add('active');
      var target = tab.getAttribute('data-atf-tab');
      var pane = slotEl.querySelector('#atf-pane-' + target);
      if (pane) pane.classList.add('active');
    });
  });

  // Jump tab link
  var jumpTab = slotEl.querySelector('[data-jump-tab]');
  if (jumpTab) {
    jumpTab.addEventListener('click', function () {
      var t = slotEl.querySelector('[data-atf-tab="route"]');
      if (t) t.click();
    });
  }

  // Go/No-Go Pillar Tooltips (real values — no fabricated telemetry)
  var pillarTexts = {
    weather: '🌤️ Weather: ' + weatherVal + (windKmh != null ? '. Wind ' + Math.round(windKmh) + ' km/h.' : ''),
    gear: '🎒 Gear: ' + gear.packedCount + '/' + gear.total + ' items packed (' + gear.pct + '%). Total pack ' + _fmtWt(gearTotalWt) + '.',
    safety: '👥 Safety: ' + (score != null ? 'Readiness score ' + score + '/100.' : (alertCount > 0 ? alertCount + ' trip ' + (alertCount === 1 ? 'alert' : 'alerts') + ' active.' : 'No trip alerts.')),
    prep: '✅ Prep: ' + (cs.weatherConfirmed ? 'Weather briefing confirmed.' : 'Weather briefing pending.') + ' ' + (cs.packedComplete ? 'Gear checklist confirmed.' : 'Gear checklist pending.')
  };

  var infoBox = slotEl.querySelector('#atf-pillar-info-box');
  var pillars = slotEl.querySelectorAll('.atf-pillar');
  pillars.forEach(function (pil) {
    pil.addEventListener('click', function () {
      var key = pil.getAttribute('data-pillar');
      if (infoBox && pillarTexts[key]) {
        infoBox.textContent = pillarTexts[key];
        infoBox.style.display = 'block';
      }
    });
  });

  // Solar hero collapse/expand toggle
  var solarHero = slotEl.querySelector('.atf-solar-hero');
  var solarToggle = slotEl.querySelector('.atf-solar-toggle');
  if (solarHero && solarToggle) {
    solarToggle.addEventListener('click', function () {
      var isCollapsed = solarHero.classList.toggle('collapsed');
      solarToggle.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
      solarToggle.setAttribute('title', isCollapsed ? 'Expand' : 'Collapse');
    });
  }

  // Solar hero USE suggested start time
  var solarUseBtn = slotEl.querySelector('[data-solar-use="start"]');
  if (solarUseBtn) {
    solarUseBtn.addEventListener('click', function () {
      try {
        if (!wData || !wData.sunriseRaw) return;
        var draft = _getDraft() || {};
        var startInfo = window.TripTimeAdvisor.recommendedDepartFromRaw({ startDate: draft.startDate }, wData.sunriseRaw);
        var startDate = draft.startDate ? new Date(draft.startDate) : new Date();
        var timeParts = (startInfo.iso || '07:00').split(':');
        var localStart = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate(),
          parseInt(timeParts[0], 10) || 0, parseInt(timeParts[1], 10) || 0, 0);
        draft.startDate = localStart.toISOString();
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
        }
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast('Start time updated', 'Trip start set to ' + (startInfo.time || _fmtTime(wData.sunriseRaw / 60 + 60)));
        }
        if (typeof window.globalUpdateTripUI === 'function') {
          var canvas = document.getElementById('shell-canvas');
          if (canvas) window.globalUpdateTripUI(canvas);
        }
      } catch (_) {}
    });
  }

  // Interactive Gear Checklist Math + PERSISTENCE (user request: toggles
  // here are real pack mutations — write through td_gear_checklist and
  // invalidate packedComplete, mirroring GearPackWidget so the two surfaces
  // never disagree).
  var gearItems = slotEl.querySelectorAll('.atf-gear-item');
  var packStatus = slotEl.querySelector('#atf-gear-pack-status');
  var progFill = slotEl.querySelector('#atf-gear-prog-fill');
  var pillarGearVal = slotEl.querySelector('#atf-p-gear-val');
  var gTot = slotEl.querySelector('#atf-g-tot');
  var gBase = slotEl.querySelector('#atf-g-base');
  var gWorn = slotEl.querySelector('#atf-g-worn');
  var gCons = slotEl.querySelector('#atf-g-cons');

  function gearRowName(row) {
    try { return String(row.getAttribute('data-name') || ''); } catch (_) { return ''; }
  }

  function updateGearMath() {
    var total = gearItems.length;
    var packed = 0;
    var baseG = 0;
    var wornG = 0;
    var consG = 0;

    gearItems.forEach(function (row) {
      var chk = row.querySelector('.atf-gear-chk');
      var wt = parseFloat(row.getAttribute('data-weight')) || 0;
      var type = row.getAttribute('data-type');
      var isChecked = chk && chk.classList.contains('checked');

      if (isChecked) {
        packed++;
        if (type === 'worn') wornG += wt;
        else if (type === 'cons') consG += wt;
        else baseG += wt;
      }
    });

    var totalG = baseG + wornG + consG;
    var pct = total > 0 ? Math.round((packed / total) * 100) : 0;

    if (packStatus) packStatus.textContent = pct + '% Packed (' + packed + '/' + total + ')';
    if (progFill) progFill.style.width = pct + '%';
    if (pillarGearVal) pillarGearVal.textContent = pct + '% Pkd';

    if (gTot) gTot.textContent = (totalG / 1000).toFixed(2) + ' kg';
    if (gBase) gBase.textContent = (baseG / 1000).toFixed(2) + ' kg';
    if (gWorn) gWorn.textContent = (wornG / 1000).toFixed(2) + ' kg';
    if (gCons) gCons.textContent = (consG / 1000).toFixed(2) + ' kg';
  }

  function setRowChecked(row, checked, persist) {
    var chk = row.querySelector('.atf-gear-chk');
    if (!chk) return;
    if (checked) chk.classList.add('checked');
    else chk.classList.remove('checked');
    if (persist) {
      var name = gearRowName(row);
      if (name) _persistGearUpdate((function () { var o = {}; o[name] = checked; return o; })());
    }
  }

  gearItems.forEach(function (row) {
    row.addEventListener('click', function () {
      var chk = row.querySelector('.atf-gear-chk');
      if (!chk) return;
      var nowChecked = !chk.classList.contains('checked');
      setRowChecked(row, nowChecked, true);
      updateGearMath();
    });
  });

  var packAllBtn = slotEl.querySelector('#atf-pack-all');
  if (packAllBtn) {
    packAllBtn.addEventListener('click', function () {
      var all = {};
      gearItems.forEach(function (row) {
        var name = gearRowName(row);
        setRowChecked(row, true, false);
        if (name) all[name] = true;
      });
      if (Object.keys(all).length) _persistGearUpdate(all);
      updateGearMath();
    });
  }

  var resetPackBtn = slotEl.querySelector('#atf-reset-pack');
  if (resetPackBtn) {
    resetPackBtn.addEventListener('click', function () {
      var all = {};
      gearItems.forEach(function (row) {
        var name = gearRowName(row);
        setRowChecked(row, false, false);
        if (name) all[name] = false;
      });
      if (Object.keys(all).length) _persistGearUpdate(all);
      updateGearMath();
    });
  }

  // Active state: dead weight toggles wiring
  if (state === 'active') {
    var dwBtns = slotEl.querySelectorAll('[data-atf-dw-toggle]');
    dwBtns.forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        var itemName = btn.getAttribute('data-atf-dw-name') || '';
        var curState = _readUsedState();
        var isNowUnused = curState[itemName] !== false;
        curState[itemName] = !isNowUnused;
        _writeUsedState(curState);

        btn.classList.toggle('unused', isNowUnused);
        btn.classList.toggle('used', !isNowUnused);
        btn.textContent = isNowUnused ? '✗ unused' : '✓ used';

        var rowItem = btn.closest ? btn.closest('.atf-gear-item') : null;
        if (rowItem) {
          var nameSpan = rowItem.querySelector('span:nth-child(2)');
          if (nameSpan) nameSpan.style.color = isNowUnused ? '#fda4af' : '';
          var iconSpan = rowItem.querySelector('span:first-child');
          if (iconSpan) iconSpan.textContent = isNowUnused ? '⚠️' : '🎒';
        }

        var dG = 0;
        var dCount = 0;
        for (var i = 0; i < gear.items.length; i++) {
          var itm = gear.items[i];
          if (itm.packed && curState[itm.name] === false) {
            dG += itm.wt;
            dCount++;
          }
        }
        var dwValEl = slotEl.querySelector('#atf-g-dead');
        if (dwValEl) {
          dwValEl.textContent = dG > 0 ? _fmtWt(dG) : '0 g';
          dwValEl.style.color = dG > 0 ? '#ef4444' : '#10b981';
        }
        var dwStatusEl = slotEl.querySelector('#atf-dw-status');
        if (dwStatusEl) {
          dwStatusEl.textContent = dG > 0 ? (_fmtWt(dG) + ' (' + dCount + ' unused)') : '0 g · No dead weight';
          dwStatusEl.style.color = dG > 0 ? '#fca5a5' : '#6ee7b7';
        }
        if (typeof window.atHydrateHeroTools === 'function') {
          try { window.atHydrateHeroTools(document.getElementById('shell-canvas')); } catch (_) {}
        }
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast(isNowUnused ? '⚖️ Marked unused (dead weight)' : '✓ Marked used', itemName);
        }
      });
    });
  }

  // Launch Trip CTA Action — state-aware (user request): pre-deploy taps
  // deploy the trip; ACTIVE taps LOG MY TRIP → open the Journal panel (or
  // FINISH TRIP → summary when the journal plugin is off — user request:
  // don't show LOG MY TRIP without a journal); complete stays hidden.
  var launchBtn = slotEl.querySelector('.atf-launch-btn');
  if (launchBtn) {
    launchBtn.addEventListener('click', function () {
      if (state === 'active') {
        if (typeof window.globalShowPanel === 'function') {
          window.globalShowPanel(journalOn ? 'journal' : 'summary');
        }
      } else if (typeof window.globalDeployMission === 'function') {
        window.globalDeployMission();
      }
    });
  }

  // ── Emergency SOS (user request) ────────────────────────────────────
  // The footer SOS button reads the profile's emergency contact (same
  // td_user_profile source as atHydrateHeroSos on the hero) and shows it —
  // or a warning + setup shortcut when unset. The shortcut opens the
  // Emergency Contact setup directly (the User Profile panel mounts with
  // section:'emergency', which auto-opens the name/phone subpanel).
  function _readEmergencyContact() {
    var name = '';
    var phone = '';
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem('td_user_profile');
        if (raw) {
          var parsed = JSON.parse(raw) || {};
          name = String(parsed.emergencyName || '').trim();
          phone = String(parsed.emergencyPhone || '').trim();
        }
      }
    } catch (_) {}
    return { name: name, phone: phone };
  }

  function _openEmergencySetup() {
    try {
      if (typeof window !== 'undefined' && window.globalRightInspector &&
          typeof window.globalRightInspector.mountPanel === 'function') {
        if (window.globalRightInspector.mountPanel('profile', { section: 'emergency' })) return;
      }
    } catch (_) {}
    if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
      window.globalShowToast(_t('widget.activeTrip.sos.setupUnavailable', '⚠️ Emergency setup unavailable — open User Profile → Emergency Contact.'), 'error');
    }
  }

  // PR-TF.8 raw-coordinates wiring for the SOS dialog. Called from the
  // gconfirm dialog's `onOpen(overlayEl)` hook once the card is in the DOM.
  // Attaches the "Get my coordinates" (geolocation → DD/DMS/UTM/MGRS/altitude)
  // and "Copy coordinates" handlers. All user-derived text is written via
  // textContent (an output boundary), never interpolated into markup.
  function _wireSosCoords(overlayEl) {
    if (!overlayEl || typeof overlayEl.querySelector !== 'function') return;
    var locateBtn = overlayEl.querySelector('#atf-sos-locate');
    var copyBtn = overlayEl.querySelector('#atf-sos-copy');
    var C = (typeof window !== 'undefined' && window.CoordFormatter) || null;
    if (!C) return;

    function showToast(msg, type) {
      if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
        window.globalShowToast(msg, type || 'error');
      }
    }

    if (locateBtn) {
      locateBtn.addEventListener('click', function () {
        if (typeof navigator === 'undefined' || !navigator.geolocation ||
            typeof navigator.geolocation.getCurrentPosition !== 'function') {
          showToast(_t('widget.activeTrip.sos.unavailable', '⚠️ Location unavailable — enable location access and try again.'), 'error');
          return;
        }
        locateBtn.textContent = '…';
        navigator.geolocation.getCurrentPosition(function (pos) {
          try {
            locateBtn.textContent = _t('widget.activeTrip.sos.locate', '📍 Get my coordinates');
            var coords = pos.coords || {};
            var b = C.bundle(coords.latitude, coords.longitude, {
              altitudeM: (typeof coords.altitude === 'number' && isFinite(coords.altitude)) ? coords.altitude : undefined
            });
            var dd = overlayEl.querySelector('[data-sos-dd]');
            var dms = overlayEl.querySelector('[data-sos-dms]');
            var utm = overlayEl.querySelector('[data-sos-utm]');
            var mgrs = overlayEl.querySelector('[data-sos-mgrs]');
            var alt = overlayEl.querySelector('[data-sos-alt]');
            if (dd) dd.textContent = b.dd;
            if (dms) dms.textContent = b.dms;
            if (utm) utm.textContent = (b.utm && b.utm.label) || '—';
            if (mgrs) mgrs.textContent = b.mgrs;
            if (alt) alt.textContent = b.altitude || '—';
          } catch (e) {
            locateBtn.textContent = _t('widget.activeTrip.sos.locate', '📍 Get my coordinates');
            showToast(_t('widget.activeTrip.sos.unavailable', '⚠️ Location unavailable — enable location access and try again.'), 'error');
          }
        }, function () {
          locateBtn.textContent = _t('widget.activeTrip.sos.locate', '📍 Get my coordinates');
          showToast(_t('widget.activeTrip.sos.unavailable', '⚠️ Location unavailable — enable location access and try again.'), 'error');
        }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
      });
    }

    if (copyBtn) {
      var altLabel = _t('widget.activeTrip.sos.altitude', 'Altitude');
      copyBtn.addEventListener('click', function () {
        function read(sel, label) {
          var el = overlayEl.querySelector(sel);
          var v = el ? el.textContent : '';
          return (v && v !== '—') ? (label + ': ' + v) : null;
        }
        var parts = [
          read('[data-sos-dd]', 'DD'),
          read('[data-sos-dms]', 'DMS'),
          read('[data-sos-utm]', 'UTM'),
          read('[data-sos-mgrs]', 'MGRS'),
          read('[data-sos-alt]', altLabel)
        ].filter(Boolean);
        if (!parts.length) {
          showToast(_t('widget.activeTrip.sos.noCoords', 'Get your location first, then copy.'), 'error');
          return;
        }
        var text = parts.join('\n');
        var onCopied = function () { showToast(_t('widget.activeTrip.sos.copied', 'Coordinates copied'), 'success'); };
        var fallback = function () {
          try {
            var ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
            onCopied();
          } catch (_) {
            showToast(_t('widget.activeTrip.sos.unavailable', '⚠️ Location unavailable — enable location access and try again.'), 'error');
          }
        };
        try {
          if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            navigator.clipboard.writeText(text).then(onCopied, fallback);
          } else {
            fallback();
          }
        } catch (_) { fallback(); }
      });
    }
    // PR-TF.18: safety beacon — opens the live-location share dialog from
    // the SOS card. i18n'd labels passed through; no-op when the module is
    // absent (partial shell degrade).
    var beaconBtn = overlayEl.querySelector('#atf-sos-beacon');
    if (beaconBtn && typeof window !== 'undefined' && window.SafetyBeacon &&
        typeof window.SafetyBeacon.openBeaconDialog === 'function') {
      beaconBtn.addEventListener('click', function () {
        window.SafetyBeacon.openBeaconDialog({
          labels: {
            title: _t('widget.activeTrip.sos.beaconTitle', 'Share live location'),
            start: _t('widget.activeTrip.sos.beaconStart', 'Start sharing'),
            stop: _t('widget.activeTrip.sos.beaconStop', 'Stop sharing'),
            copied: _t('widget.activeTrip.sos.beaconCopied', 'Share link copied'),
            stopped: _t('widget.activeTrip.sos.beaconStopped', 'Location sharing stopped'),
            privacyNote: _t('widget.activeTrip.sos.beaconNote', 'Anyone with the link can see your live location until you stop or it expires (72h). Share it only with people you trust.'),
            close: _t('widget.activeTrip.sos.beaconClose', 'Close')
          },
          onToast: function (msg, kind) { showToast(msg, kind); }
        });
      });
    }
  }

  // Emergency SOS action — shared with the Active Trip hero chip (user
    // request): the hero's `sos-chip` triggers the exact same dialog/flow as
    // this footer button. Exposed on window as runEmergencySosAction so the
    // classic include-pipeline hero (ActiveTripView.mjs) can trigger it.
    var _runSosAction = function () {
      var contact = _readEmergencyContact();
      var showDialog = (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function')
        ? window.globalShowConfirmDialogV2 : null;
      if (!showDialog) {
        if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
          if (contact.name || contact.phone) {
            window.globalShowToast('🚨 ' + (contact.name || '') + (contact.phone ? ' · ' + contact.phone : ''), 'success');
          } else {
            window.globalShowToast(_t('widget.activeTrip.sos.noContactToast', '🚨 No emergency contact set — add one in your profile.'), 'error');
          }
        }
        return;
      }
      if (contact.name || contact.phone) {
        // Phone → sanitized tel: href (digits + leading + only).
        var telHref = 'tel:' + String(contact.phone).replace(/[^+\d]/g, '');
        var hasCoords = (typeof window !== 'undefined' && typeof window.CoordFormatter === 'object' && window.CoordFormatter && typeof window.CoordFormatter.bundle === 'function');
        if (hasCoords) {
          // Raw coordinates section (PR-TF.8): populated once the user taps
          // "Get my coordinates" (geolocation) — shown with DD/DMS/UTM/MGRS
          // + altitude + copy + the SOS protocol. All labels/copy are static
          // i18n strings; no user-controlled value is interpolated unwrapped.
          var coordsHtml = '<div class="atf-sos-coords">'
            + '<div class="atf-sos-coords-hdr">'
            + '<span class="atf-sos-coords-title">' + _esc(_t('widget.activeTrip.sos.rawCoords', 'Raw coordinates')) + '</span>'
            + '<span class="atf-sos-cta-row">'
            + '<button type="button" class="atf-sos-mini" id="atf-sos-copy">📋 ' + _esc(_t('widget.activeTrip.sos.copy', 'Copy')) + '</button>'
            + '<button type="button" class="atf-sos-mini atf-sos-mini--primary" id="atf-sos-locate">' + _esc(_t('widget.activeTrip.sos.locate', '📍 Get my coordinates')) + '</button>'
            + '<button type="button" class="atf-sos-mini" id="atf-sos-beacon" style="color:#6ee7b7;border-color:rgba(110,231,183,0.4);">📡 ' + _esc(_t('widget.activeTrip.sos.shareLive', 'Share live location')) + '</button>'
            + '</span>'
            + '</div>'
            + '<div class="atf-sos-grid">'
            + '<div class="atf-sos-box"><div class="atf-sos-box-lbl">DD</div><div class="atf-sos-box-val" data-sos-dd>—</div></div>'
            + '<div class="atf-sos-box"><div class="atf-sos-box-lbl">DMS</div><div class="atf-sos-box-val" data-sos-dms>—</div></div>'
            + '<div class="atf-sos-box"><div class="atf-sos-box-lbl">UTM</div><div class="atf-sos-box-val" data-sos-utm>—</div></div>'
            + '<div class="atf-sos-box"><div class="atf-sos-box-lbl">MGRS</div><div class="atf-sos-box-val" data-sos-mgrs>—</div></div>'
            + '</div>'
            + '<div class="atf-sos-alt"><span>' + _esc(_t('widget.activeTrip.sos.altitude', 'Altitude')) + '</span> <b data-sos-alt>—</b></div>'
            + '<div class="atf-sos-protocol"><b>' + _esc(_t('widget.activeTrip.sos.protocol', 'SOS protocol')) + ':</b> ' + _esc(_t('widget.activeTrip.sos.protocolBody', 'Whistle: 3 blasts every 30 s. Flash: 6 flashes every 60 s. Stay put unless in immediate danger; conserve phone battery.')) + '</div>'
            + '</div>';
          var messageHtml2 = '<div class="atf-sos-body">'
            + '<div class="atf-sos-line"><span class="atf-sos-label">' + _t('widget.activeTrip.sos.contact', 'Contact') + '</span><span class="atf-sos-value">' + _esc(contact.name || '—') + '</span></div>'
            + '<div class="atf-sos-line"><span class="atf-sos-label">' + _t('widget.activeTrip.sos.phone', 'Phone') + '</span>'
            + (telHref
              ? '<a class="atf-sos-call" href="' + _esc(telHref) + '" rel="noopener noreferrer">' + _esc(contact.phone || '—') + '</a>'
              : '<span class="atf-sos-value">' + _esc(contact.phone || '—') + '</span>')
            + '</div>'
            + coordsHtml
            + '</div>';
          showDialog({
            title: _t('widget.activeTrip.sos.title', '🚨 Emergency SOS'),
            messageHtml: messageHtml2,
            confirmLabel: _t('widget.activeTrip.sos.edit', '✏️ Edit contact'),
            cancelLabel: _t('widget.activeTrip.sos.close', 'Close'),
            type: 'danger',
            onConfirm: _openEmergencySetup,
            onOpen: function (overlayEl) {
              _wireSosCoords(overlayEl);
            }
          });
        } else {
          showDialog({
            title: _t('widget.activeTrip.sos.title', '🚨 Emergency SOS'),
            messageHtml: '<div class="atf-sos-body">'
              + '<div class="atf-sos-line"><span class="atf-sos-label">' + _t('widget.activeTrip.sos.contact', 'Contact') + '</span><span class="atf-sos-value">' + _esc(contact.name || '—') + '</span></div>'
              + '<div class="atf-sos-line"><span class="atf-sos-label">' + _t('widget.activeTrip.sos.phone', 'Phone') + '</span>'
              + (telHref
                ? '<a class="atf-sos-call" href="' + _esc(telHref) + '" rel="noopener noreferrer">' + _esc(contact.phone || '—') + '</a>'
                : '<span class="atf-sos-value">' + _esc(contact.phone || '—') + '</span>')
              + '</div>'
              + '</div>',
            confirmLabel: _t('widget.activeTrip.sos.edit', '✏️ Edit contact'),
            cancelLabel: _t('widget.activeTrip.sos.close', 'Close'),
            type: 'danger',
            onConfirm: _openEmergencySetup
          });
        }
      } else {
        showDialog({
          title: _t('widget.activeTrip.sos.noContactTitle', '🚨 No emergency contact set'),
          messageHtml: '<div class="atf-sos-warn"><span aria-hidden="true">⚠️</span><span>' + _t('widget.activeTrip.sos.noContactBody', 'No emergency contact is configured yet — add a name and phone so your trip card can show who to call in an emergency.') + '</span></div>',
          confirmLabel: _t('widget.activeTrip.sos.setupNow', 'Set up now'),
          cancelLabel: _t('widget.activeTrip.sos.close', 'Close'),
          type: 'warning',
          onConfirm: _openEmergencySetup
        });
      }
    };
    if (typeof window !== 'undefined') {
      window.runEmergencySosAction = _runSosAction;
    }

  var sosBtn = slotEl.querySelector('#atf-sos-btn');
  if (sosBtn) {
    sosBtn.addEventListener('click', _runSosAction);
  }

  // Live status ticker (user request): the countdown (pre-deploy) / elapsed
  // (active) hero keeps ticking every 30s while the panel is open, so the
  // widget reads as a live mission status. Cleaned up on unmount / re-mount.
  var statusBigEl = slotEl.querySelector ? slotEl.querySelector('#atf-status-big') : null;
  if (statusBigEl && (state === 'active' || state === 'pre-deploy')) {
    var ticker = setInterval(function () {
      var nextSecs = state === 'active' ? _getElapsedSecs() : _getStartsInSecs(draft);
      var txt = nextSecs != null ? _fmtCountdown(nextSecs) : '';
      var nextBig = state === 'active'
        ? ('⏱ ' + (txt || _t('widget.activeTrip.status.liveNow', 'Live')))
        : ('⏳ ' + (txt || _t('widget.activeTrip.status.readyToDepart', 'Ready to depart')));
      statusBigEl.textContent = nextBig;
    }, 30000);
    slotEl.__atfCleanup = function () {
      clearInterval(ticker);
      slotEl.__atfCleanup = null;
    };
  }
}

function unmountActiveTripFull(slotEl) {
  if (!slotEl) return;
  if (typeof slotEl.__atfCleanup === 'function') { try { slotEl.__atfCleanup(); } catch (_) {} }
  slotEl.innerHTML = '';
}

var TEMPLATE = '<div id="at-insp-activetrip"></div>';

var ActiveTripPanel = {
  id: 'active',
  mount: function (slotEl, props) {
    return mountActiveTripFull(slotEl, Object.assign({}, props, { compact: false }));
  },
  unmount: function (slotEl) {
    return unmountActiveTripFull(slotEl);
  },
  refresh: function (slotEl, props) {
    return mountActiveTripFull(slotEl, Object.assign({}, props, { compact: false }));
  }
};

if (typeof window !== 'undefined') {
  window.ActiveTripFullTemplate = TEMPLATE;
  window.mountActiveTripFull = mountActiveTripFull;
  window.unmountActiveTripFull = unmountActiveTripFull;
  window.mountActiveTripFullWidget = mountActiveTripFull;
  window.unmountActiveTripFullWidget = unmountActiveTripFull;
  window.ActiveTripPanel = ActiveTripPanel;

  if (window.globalRightInspector && typeof window.globalRightInspector.registerPanel === 'function') {
    try { window.globalRightInspector.registerPanel('active', ActiveTripPanel); } catch (_) {}
  }

  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('ActiveTripFull', {
      name: 'Active Trip',
      category: 'trips',
      icon: '🚀',
      mount: mountActiveTripFull,
      unmount: unmountActiveTripFull
    });
  }
}

export { mountActiveTripFull, unmountActiveTripFull, ActiveTripPanel, TEMPLATE };
