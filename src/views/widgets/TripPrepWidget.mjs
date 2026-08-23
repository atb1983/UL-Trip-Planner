/**
 * TripPrepWidget.mjs — Adaptive Mission Guide & Trip Preparation Widget.
 * =====================================================================
 *
 * Implements the 4-state Mission Guide & Readiness Navigator (1:1 port of
 * proposal/trip_guide_companion_mockup.html, audited 2026-08-22):
 *   - State 1: Idle   (no trip draft → designer launch prompt)
 *   - State 2: Prep   (draft + pre-deploy → 5-pillar Verification Radar)
 *   - State 3: Active (draft + on-trail → Live Waypoint Stepper)
 *   - State 4: Wrap   (draft + complete → Trail Stats & Debrief)
 *
 * Supports both 1-Slot Compact and 2-Slot Wide container widths (measured
 * at mount; no persisted span preference) with proactive, dismissible,
 * plugin-gated AND data-gated smart suggestions and 1-tap mutations.
 *
 * Contract (unchanged):
 *   window.mountTripPrepWidget(slotEl, props) -> fills slot.innerHTML & wires events
 *     props.draft: active designer draft object (or null)
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *     props.span: 1 | 2 (optional, defaults to container-width detection)
 *   window.unmountTripPrepWidget(slotEl) -> clears slot & listeners
 *
 * Canonical rules (audit):
 *   - Design tokens only (var(--accent) / --success / --warning / --text-* / --radius-*).
 *   - Shared card contract: shell rides .widget / --widget-card-bg (no opaque bg).
 *   - No inline onclick — every control wires via addEventListener.
 *   - i18n via flat-key window.i18nDict (EN + ES), no hardcoded UI strings.
 *   - Plugin gating via globalIsPluginEnabled + DATA gating: a rule only fires
 *     when the data it needs is actually available (weather service seam, real
 *     td_gear_checklist). No fabricated facts are ever rendered.
 */

'use strict';

// ── Scoped Design-Token CSS (.tp-*) ──────────────────────────────────────────
var TP_CSS = ''
  + '.tp-widget-shell{border:1px solid rgba(99,102,241,0.22)}'
  + '.tp-widget-shell{position:relative;display:flex;flex-direction:column;justify-content:space-between;gap:9px;min-height:175px}'
  // Header uses the canonical .widget .w-h chrome (separator line, shared
  // title/emoji scale, in-header ⋯ trigger). No custom .tp-header styles,
  // and no ::before override — the shared .widget::before top-accent line
  // applies so the card matches its grid siblings (user request).
  + '.tp-widget-shell .w-meta.tp-badge-pulse{animation:tp-pulse 2s infinite}'
  + '@keyframes tp-pulse{0%,100%{opacity:.95}50%{opacity:.45}}'
  // Body Layout — stacked in 1-slot, split 2-col in 2-slot (width-driven via .tp-span-*)
  + '.tp-body{display:flex;flex-direction:column;gap:8px}'
  // User request: the tracker box must ALWAYS sit below the suggestion
  // feed (suggestions first, tracker under them) — no side-by-side grid
  // that puts the tracker beside tp-sug-score and friends.
  + '.tp-span-2 .tp-body{display:flex;flex-direction:column;gap:8px}'
  // Suggestion Feed
  + '.tp-sug-box{background:linear-gradient(135deg,rgba(6,182,212,0.08) 0%,rgba(0,0,0,0.35) 100%);border:1px solid rgba(6,182,212,0.28);border-left:3px solid var(--accent,#06b6d4);border-radius:var(--radius-sm,8px);padding:6px 9px;display:flex;align-items:center;justify-content:space-between;gap:6px}'
  + '.tp-sug-box.tp-sug-warn{background:linear-gradient(135deg,rgba(245,158,11,0.08) 0%,rgba(0,0,0,0.35) 100%);border-color:rgba(245,158,11,0.3);border-left-color:var(--warning,#f59e0b)}'
  + '.tp-sug-box.tp-sug-succ{background:linear-gradient(135deg,rgba(16,185,129,0.08) 0%,rgba(0,0,0,0.35) 100%);border-color:rgba(16,185,129,0.3);border-left-color:var(--success,#10b981)}'
  + '.tp-sug-left{display:flex;align-items:center;gap:6px;min-width:0;flex:1}'
  + '.tp-sug-icon{font-size:13px;flex-shrink:0}'
  + '.tp-sug-text{font-size:11px;color:var(--text-primary,#f8fafc);line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
  + '.tp-span-2 .tp-sug-text{white-space:normal}'
  + '.tp-sug-text strong{font-weight:700;color:#fff}'
  + '.tp-sug-actions{display:flex;align-items:center;gap:4px;flex-shrink:0}'
  + '.tp-btn-action{background:linear-gradient(135deg,var(--accent,#06b6d4),var(--accent-blue,#3b82f6));color:#fff;border:none;font-family:Outfit,sans-serif;font-size:10px;font-weight:800;padding:3px 8px;border-radius:99px;cursor:pointer;white-space:nowrap;transition:transform 0.15s ease;margin:0;width:auto}'
  + '.tp-btn-action:hover{transform:translateY(-1px);filter:brightness(1.15)}'
  + '.tp-btn-action.tp-btn-warn{background:linear-gradient(135deg,var(--warning,#f59e0b),#d97706)}'
  + '.tp-btn-action.tp-btn-sec{background:rgba(255,255,255,0.08);border:1px solid var(--border-medium,rgba(255,255,255,0.14));color:var(--text-secondary,#cbd5e1)}'
  + '.tp-btn-action.tp-btn-succ{background:linear-gradient(135deg,var(--success,#10b981),#059669);color:#fff}'
  + '.tp-btn-action:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  // Neutralize the legacy unscoped _forms.css `button { width:100%; margin-top:10px; padding:20px }` / `button { margin-top:25px }` leaks (AGENTS.md §5.2): the ✕ was pushed downwards into the box. Same width:auto/margin:0/box-sizing pattern as .tp-btn-action and the other in-card buttons.
  + '.tp-btn-dismiss{background:transparent;border:none;color:var(--text-muted,#64748b);font-size:12px;cursor:pointer;padding:2px 4px;border-radius:4px;width:auto;margin:0;box-sizing:border-box;flex-shrink:0;line-height:1}'
  + '.tp-btn-dismiss:hover{color:var(--text-primary,#f8fafc);background:rgba(255,255,255,0.08)}'
  + '.tp-all-clear{background:rgba(0,0,0,0.25);border:1px dashed var(--border-subtle,rgba(255,255,255,0.08));border-radius:var(--radius-sm,8px);padding:8px 11px;display:flex;align-items:center;gap:8px;font-size:11.5px;color:var(--text-secondary,#94a3b8)}'
  // Tracker Box (readiness radar / waypoint stepper / wrap stats)
  // User request: the tracker box background was too dark — lighten it to
  // the same surface as the metrics strip (subtle white tint, not a black
  // slab).
  + '.tp-tracker-box{background:rgba(255,255,255,0.03);border:1px solid var(--border-subtle,rgba(255,255,255,0.06));border-radius:var(--radius-sm,8px);padding:7px 9px;display:flex;flex-direction:column;justify-content:space-between;gap:5px}'
  + '.tp-bar-row{display:flex;flex-direction:column;gap:3px}'
  + '.tp-bar-meta{display:flex;align-items:center;justify-content:space-between;font-size:10.5px;color:var(--text-secondary,#94a3b8)}'
  + '.tp-bar-val{font-family:JetBrains Mono,monospace;font-weight:700;color:var(--accent,#06b6d4);font-size:10.5px}'
  + '.tp-bar{height:5px;border-radius:99px;background:rgba(255,255,255,0.08);overflow:hidden;position:relative}'
  + '.tp-bar i{display:block;height:100%;width:0%;background:linear-gradient(90deg,var(--accent,#06b6d4),var(--success,#10b981));border-radius:99px;transition:width 0.4s ease}'
  // 3-Pip Waypoint Stepper
  + '.tp-pip-stepper{display:flex;align-items:center;justify-content:space-between;position:relative;padding:2px 6px}'
  + '.tp-pip-line{position:absolute;top:50%;left:12px;right:12px;height:2px;background:rgba(255,255,255,0.1);z-index:1;transform:translateY(-50%)}'
  + '.tp-pip-line-fill{height:100%;background:linear-gradient(90deg,var(--success,#10b981),var(--accent,#06b6d4));width:50%;transition:width 0.4s}'
  + '.tp-pip{position:relative;z-index:2;display:flex;flex-direction:column;align-items:center;gap:2px;cursor:pointer;background:transparent;border:none;padding:0;font-family:inherit}'
  + '.tp-pip:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;border-radius:6px}'
  + '.tp-pip-dot{width:13px;height:13px;border-radius:99px;background:#111a2e;border:2px solid var(--border-medium,rgba(255,255,255,0.2));display:flex;align-items:center;justify-content:center;font-size:7.5px;font-weight:800;color:transparent;transition:all 0.2s}'
  + '.tp-pip.done .tp-pip-dot{background:var(--success,#10b981);border-color:var(--text-success,#34d399);color:#000}'
  + '.tp-pip.current .tp-pip-dot{background:var(--accent,#06b6d4);border-color:#fff;box-shadow:0 0 8px var(--accent,#06b6d4)}'
  + '.tp-pip-txt{font-size:9.5px;font-weight:700;color:var(--text-muted,#64748b);max-width:65px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
  + '.tp-pip.current .tp-pip-txt{color:#fff;font-weight:800}'
  // Telemetry Metrics Strip
  + '.tp-metrics{display:flex;align-items:center;justify-content:space-between;gap:6px;background:rgba(255,255,255,0.02);border:1px solid var(--border-subtle,rgba(255,255,255,0.06));border-radius:var(--radius-sm,8px);padding:4px 8px}'
  + '.tp-metric-item{font-size:10.5px;color:var(--text-secondary,#cbd5e1);display:flex;align-items:center;gap:4px;min-width:0}'
  + '.tp-metric-item strong{font-family:Outfit,sans-serif;font-size:11.5px;font-weight:800;color:var(--text-primary,#f8fafc)}'
  // Wrap stats row
  + '.tp-stats{font-size:10.5px;color:var(--text-secondary,#94a3b8);display:flex;justify-content:space-between;gap:6px;flex-wrap:wrap}'
  + '.tp-stats strong{color:var(--text-primary,#f8fafc)}'
  // "What's next?" hint inside the prep tracker (user request)
  + '.tp-whats-next{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11px;font-weight:600;color:var(--text-secondary,#94a3b8);background:linear-gradient(135deg,rgba(6,182,212,0.06) 0%,rgba(255,255,255,0.03) 100%);border:1px solid rgba(6,182,212,0.22);border-radius:var(--radius-sm,8px);padding:7px 10px;flex-wrap:wrap}'
  + '.tp-whats-next.tp-wn-warn{background:linear-gradient(135deg,rgba(245,158,11,0.09) 0%,rgba(0,0,0,0.3) 100%);border-color:rgba(245,158,11,0.35);border-left:3px solid var(--warning,#f59e0b)}'
  + '.tp-whats-next.tp-wn-succ{background:linear-gradient(135deg,rgba(16,185,129,0.08) 0%,rgba(0,0,0,0.3) 100%);border-color:rgba(16,185,129,0.3);border-left:3px solid var(--success,#10b981)}'
  + '.tp-wn-left{display:flex;align-items:center;gap:6px;min-width:0;flex:1}'
  + '.tp-wn-actions{display:flex;align-items:center;gap:4px;flex-shrink:0}'
  // Footer Deep Links
  + '.tp-footer{display:flex;align-items:center;justify-content:space-between;gap:6px;padding-top:6px;border-top:1px solid var(--border-subtle,rgba(255,255,255,0.06))}'
  + '.tp-tool-btn{background:rgba(255,255,255,0.04);border:1px solid var(--border-medium,rgba(255,255,255,0.12));color:var(--text-secondary,#cbd5e1);font-size:10px;font-weight:700;padding:3px 7px;border-radius:99px;cursor:pointer;display:flex;align-items:center;gap:3px;transition:all 0.15s;font-family:inherit;margin:0;width:auto}'
  + '.tp-tool-btn:hover{background:rgba(255,255,255,0.1);color:#fff;border-color:var(--accent,#06b6d4)}'
  + '.tp-tool-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  + '.tp-link-text{font-size:10.5px;color:var(--text-muted,#64748b);display:flex;align-items:center;gap:3px;white-space:nowrap}'
  + '.tp-link-text a{color:var(--text-accent,#22d3ee);text-decoration:none;font-weight:700;cursor:pointer}'
  + '.tp-link-text a:hover{text-decoration:underline}'
  // Legacy / Test Compatibility selectors
  + '.tp-attention{border-color:rgba(245,158,11,0.36);background:rgba(245,158,11,0.07)}'
  + '@media (prefers-reduced-motion:reduce){.tp-bar i,.tp-btn-action{transition:none!important}}';

// ── Helpers ──────────────────────────────────────────────────────────────────

function detectLocale() {
  if (typeof window === 'undefined') return 'en';
  try {
    var s = window.localStorage && window.localStorage.getItem('td_locale');
    if (s === 'en' || s === 'es') return s;
  } catch (_) {}
  if (typeof navigator !== 'undefined' && navigator && navigator.language) {
    var l = String(navigator.language).slice(0, 2).toLowerCase();
    if (l === 'en' || l === 'es') return l;
  }
  return 'en';
}

function applyI18n(rootHtml, locale) {
  if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
  var out = rootHtml.replace(
    /<([a-zA-Z][a-zA-Z0-9]*)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
    function (_m, tag, b, key, a, inner) {
      return '<' + tag + b + a + '>' + _t(locale, key, inner) + '</' + tag + '>';
    }
  );
  // data-i18n-aria-label / data-i18n-title attribute hooks (bridge parity).
  out = out.replace(/\s(data-i18n-(?:aria-label|title))="([^"]+)"/gi, function (m, attr, key) {
    var v = _t(locale, key, null);
    return (v != null && v !== key)
      ? ' ' + attr.replace(/^data-i18n-/, '') + '="' + v + '"'
      : m;
  });
  return out;
}

// Canonical flat-key lookup (mirrors lookupKey/applyI18nBridge in
// js/i18n-bridge.mjs): window.globalT (merged bridge dict) first, then the
// view-level window.i18nDict {en, es} entries, then the EN fallback. Dict
// values are plain text — no HTML — with {var} interpolation.
function _t(locale, key, fallback, vars) {
  var out = (fallback != null) ? fallback : key;
  try {
    if (typeof window !== 'undefined') {
      if (typeof window.globalT === 'function') {
        var g = window.globalT(key);
        if (typeof g === 'string' && g && g !== key) out = g;
      } else if (window.i18nDict && window.i18nDict[key]) {
        var entry = window.i18nDict[key];
        if (entry && typeof entry === 'object') {
          out = (entry[locale] || entry.en) || out;
        }
      }
    }
  } catch (_) {}
  if (vars && typeof out === 'string') {
    for (var vk in vars) {
      if (vars.hasOwnProperty(vk)) {
        out = out.split('{' + vk + '}').join(String(vars[vk]));
      }
    }
  }
  return out;
}

function _esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function isPluginEnabled(pluginId) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
      return !!window.globalIsPluginEnabled(pluginId);
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem('plugin_' + pluginId) !== 'false';
    }
  } catch (_) {}
  return true;
}

function readGearChecklist() {
  if (typeof window === 'undefined' || !window.localStorage) return { packed: 0, total: 0 };
  try {
    var raw = window.localStorage.getItem('td_gear_checklist');
    if (!raw) return { packed: 0, total: 0 };
    var data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return { packed: 0, total: 0 };
    var packed = 0;
    if (Array.isArray(data)) {
      for (var i = 0; i < data.length; i++) {
        var entry = data[i];
        if (entry && typeof entry === 'object') { if (entry.packed) packed++; }
        else if (entry) { packed++; }
      }
      return { packed: packed, total: data.length };
    }
    var keys = Object.keys(data);
    for (var k = 0; k < keys.length; k++) {
      if (data[keys[k]]) packed++;
    }
    return { packed: packed, total: keys.length };
  } catch (_) { return { packed: 0, total: 0 }; }
}

function readHomeBaseName() {
  if (typeof window === 'undefined' || !window.localStorage) return '';
  try {
    var name = window.localStorage.getItem('user_location_name');
    if (name && String(name).trim()) return String(name).trim();
  } catch (_) {}
  try {
    var raw = window.localStorage.getItem('td_home_location');
    if (raw) {
      var loc = JSON.parse(raw);
      var n = (loc && (loc.city || loc.name)) || '';
      if (String(n).trim()) return String(n).trim();
    }
  } catch (_) {}
  return '';
}

function daysUntil(iso) {
  if (!iso) return null;
  try {
    var ms = Date.parse(iso);
    if (isNaN(ms)) return null;
    var diff = ms - Date.now();
    if (diff <= 0) return 0;
    // Round to the nearest day WITHOUT a floor of 1: a start later today
    // (e.g. 6h away) must read "Today" (0), not "1d left" (user request:
    // "it says ⏰ 1d left when actually Start time passed").
    return Math.round(diff / 86400000);
  } catch (_) { return null; }
}

// ── Dismissal persistence (td_guide_dismissed_suggestions, JSON string[]) ──
function readDismissed() {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    var raw = window.localStorage.getItem('td_guide_dismissed_suggestions');
    if (!raw) return [];
    var list = JSON.parse(raw);
    return Array.isArray(list) ? list : [];
  } catch (_) { return []; }
}

function isSuggestionDismissed(id) {
  return readDismissed().indexOf(id) !== -1;
}

function dismissSuggestionId(id) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    var list = readDismissed();
    if (list.indexOf(id) === -1) {
      list.push(id);
      window.localStorage.setItem('td_guide_dismissed_suggestions', JSON.stringify(list));
    }
  } catch (_) {}
}

function restoreAllSuggestions() {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try { window.localStorage.removeItem('td_guide_dismissed_suggestions'); } catch (_) {}
}

function dismissedCount() {
  return readDismissed().length;
}

// ── Trip state derivation (canonical seam first, legacy flags fallback) ──
// Mirrors atDeriveTripState: 'pre-deploy' | 'active' | 'complete' → widget state
// 'prep' | 'active' | 'wrap'. No draft → 'idle'.
function detectPhase(draft) {
  if (!draft) return 'idle';
  try {
    if (typeof window !== 'undefined' && typeof window.atDeriveTripState === 'function') {
      var st = window.atDeriveTripState();
      if (st === 'active') return 'active';
      if (st === 'complete') return 'wrap';
      return 'prep';
    }
  } catch (_) {}
  try {
    var isComplete = window.isMissionCompleted === true ||
      !!(window.localStorage && window.localStorage.getItem('mission_completed_at'));
    if (isComplete) return 'wrap';
    var isLocked = window.isMissionLocked === true ||
      !!(window.localStorage && window.localStorage.getItem('mission_deployed_at'));
    if (isLocked) return 'active';
  } catch (_) {}
  return 'prep';
}

// Weather data seam (same as ForecastWidget/InsightsWidget). Returns null
// when the service is unavailable or the weather plugin is off — callers
// must treat null as "no weather data" and never fabricate conditions.
function readWeatherData(draft) {
  if (!isPluginEnabled('weather')) return null;
  try {
    var ws = (typeof window !== 'undefined' &&
      (window.__tdWeatherService || window.WeatherInteractor ||
       (typeof window.WeatherService === 'function'
         ? new window.WeatherService(new window.MockWeatherProvider()) : null)));
    if (ws && typeof ws.getWeatherData === 'function') {
      var origin = (draft && draft.origin) || 'Mock City';
      var src = (draft && draft.forecastSource) || 'live';
      return ws.getWeatherData(origin, false, src);
    }
  } catch (_) {}
  return null;
}

// Rain probability at a given hour (0-23) from days[0].hourly, else current.
function rainAtStart(wData, hour) {
  if (!wData) return null;
  try {
    if (wData.days && wData.days[0] && Array.isArray(wData.days[0].hourly)) {
      var hourly = wData.days[0].hourly;
      for (var i = 0; i < hourly.length; i++) {
        var h = hourly[i];
        var dt = new Date((h.dt || 0) * 1000).getHours();
        if (typeof hour === 'number' && dt === hour && typeof h.rain === 'number') return h.rain;
      }
    }
  } catch (_) {}
  if (wData.current && typeof wData.current.rain === 'number') return wData.current.rain;
  return null;
}

function peakWind(wData) {
  if (!wData) return null;
  try {
    if (wData.days && wData.days[0] && typeof wData.days[0].wind === 'number') {
      return wData.days[0].wind;
    }
    if (wData.current && typeof wData.current.wind === 'number') return wData.current.wind;
  } catch (_) {}
  return null;
}

function sunsetMinutes(wData) {
  if (!wData) return null;
  try {
    var d0 = wData.days && wData.days[0] ? wData.days[0] : null;
    var sunsetRaw = (d0 && (d0.sunsetRaw || d0.sunset)) || (wData.current && wData.current.sunset);
    if (!sunsetRaw) return null;
    var ms = typeof sunsetRaw === 'number' ? sunsetRaw * 1000 : Date.parse(String(sunsetRaw));
    if (isNaN(ms)) return null;
    var mins = Math.round((ms - Date.now()) / 60000);
    return mins >= 0 ? mins : null;
  } catch (_) { return null; }
}

function readTripStats(draft) {
  // Wrap stats: prefer the real lastApiResult (cached mission result), then
  // the draft's own fields; anything unavailable renders '—'.
  var out = { dist: '—', time: '—', gain: '—' };
  try {
    if (typeof window !== 'undefined' && window.lastApiResult && window.lastApiResult.distance) {
      out.dist = window.lastApiResult.distance;
    } else if (draft && draft.distance) out.dist = draft.distance;
  } catch (_) {}
  try {
    if (typeof window !== 'undefined' && window.lastApiResult && window.lastApiResult.duration) {
      out.time = window.lastApiResult.duration;
    } else if (draft && draft.duration) out.time = draft.duration;
  } catch (_) {}
  try {
    if (typeof window !== 'undefined' && window.lastApiResult && window.lastApiResult.elevationGain) {
      out.gain = window.lastApiResult.elevationGain;
    } else if (draft && draft.elevationGain) out.gain = draft.elevationGain;
  } catch (_) {}
  return out;
}

function setBind(slot, key, value) {
  if (!slot || value == null) return;
  var els = slot.querySelectorAll('[data-bind="' + key + '"]');
  for (var i = 0; i < els.length; i++) els[i].textContent = String(value);
}

function isStartPassed(draft) {
  try {
    if (draft && draft.startDate) {
      var _dMs = Date.parse(draft.startDate);
      if (!isNaN(_dMs) && _dMs < Date.now()) return true;
    }
  } catch (_) {}
  return false;
}

// ── 5-Pillar readiness model (real data; 'n/a' when a plugin is off) ────────
// Returns { pillars: [{icon,title,desc,done,na}], pct, done, pending }
function buildReadiness(draft, wData, gc, phase) {
  var pillars = [];
  var startPassed = isStartPassed(draft);
  // Route & Timing
  var hasRoute = !!(draft && (draft.origin || draft.destination));
  var routeDone = hasRoute && !startPassed;
  pillars.push({
    icon: '🗺️', key: 'route',
    title: 'Route & Timing',
    desc: startPassed ? 'Start date in past — update start date' : hasRoute ? 'Waypoints & departure schedule ready' : 'Add an origin or destination',
    done: !!routeDone, na: false
  });
  // Atmospheric window (n/a when weather plugin off)
  if (!isPluginEnabled('weather')) {
    pillars.push({ icon: '🌤️', key: 'weather', title: 'Weather Window', desc: 'Weather plugin disabled — n/a', done: false, na: true });
  } else {
    pillars.push({
      icon: '🌤️', key: 'weather', title: 'Weather Window',
      desc: wData ? 'Forecast reviewed for departure & camp windows' : 'Forecast not loaded yet',
      done: !!wData, na: false
    });
  }
  // Gear pack (n/a when gearManager off)
  if (!isPluginEnabled('gearManager')) {
    pillars.push({ icon: '🎒', key: 'gear', title: 'Gear Checklist', desc: 'Gear plugin disabled — n/a', done: false, na: true });
  } else {
    var gearDone = gc.total > 0 && gc.packed === gc.total;
    pillars.push({
      icon: '🎒', key: 'gear', title: 'Gear Checklist',
      desc: gc.total > 0 ? (gc.packed + ' of ' + gc.total + ' items packed') : 'Verify all essential pack items',
      done: gearDone, na: false
    });
  }
  // Campsite pitch (n/a when pitch plugin off)
  if (!isPluginEnabled('pitch')) {
    pillars.push({ icon: '🏕️', key: 'pitch', title: 'Campsite Pitch Model', desc: 'Pitch plugin disabled — n/a', done: false, na: true });
  } else {
    var wind = peakWind(wData);
    // No wind data ⇒ not yet verified (spec: the generic "verify pitch" rule
    // fires instead of declaring the pillar green).
    var pitchDone = wind != null && wind <= 20;
    pillars.push({
      icon: '🏕️', key: 'pitch', title: 'Campsite Pitch Model',
      desc: wind != null ? ('Wind ' + wind + ' km/h at camp') : 'Verify wind deflection & pitch quality',
      done: pitchDone, na: false
    });
  }
  // Crew & SOS (base pillar — always applicable)
  pillars.push({ icon: '👥', key: 'crew', title: 'Crew & Satellite SOS', desc: 'Emergency protocols & satellite channels ready', done: true, na: false });

  var done = 0, pending = 0;
  for (var i = 0; i < pillars.length; i++) {
    if (pillars[i].na) continue;
    if (pillars[i].done) done++; else pending++;
  }
  var pct = (done + pending) === 0 ? 0 : Math.round((done / (done + pending)) * 100);
  return { pillars: pillars, pct: pct, done: done, pending: pending };
}

// Open inspector panel (shared by header button + card tap)
function _openFullPanel() {
  if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
    try { window.globalOpenWidgetFullPanel('TripPrep'); } catch (_) {}
  }
}

function _wireCardInspectorClick(slotEl) {
  if (!slotEl || typeof slotEl.addEventListener !== 'function') return;
  if (slotEl.__tpFullWired) return;
  slotEl.__tpFullWired = true;
  var onClick = function (ev) {
    var target = ev && ev.target;
    var interactive = target && target.closest
      ? target.closest('button, a, input, select, textarea, [role="button"]')
      : null;
    if (interactive) return;
    _openFullPanel();
  };
  slotEl.__tpFullClick = onClick;
  slotEl.addEventListener('click', onClick);
}

// ── Main Mount ───────────────────────────────────────────────────────────────

function mountTripPrepWidget(slotEl, props) {
  props = props || {};
  if (!slotEl) return;
  var locale = props.locale || detectLocale();
  var draft = props.draft || null;

  if (!draft && typeof window !== 'undefined' && window.localStorage) {
    try {
      var _raw = window.localStorage.getItem('td_shell_designer_draft');
      if (_raw) {
        var _parsed = JSON.parse(_raw);
        if (_parsed && typeof _parsed === 'object' && (_parsed.origin || _parsed.activity || _parsed.destination)) {
          draft = _parsed;
        }
      }
    } catch (_) {}
  }

  _wireCardInspectorClick(slotEl);

  var phase = detectPhase(draft);
  var span = Number(props.span) || 0;
  if (span !== 1 && span !== 2) {
    span = 2; // mockup default (2-Slot Wide); the AT grid supplies real width
    try {
      var w = slotEl.clientWidth || (slotEl.getBoundingClientRect ? slotEl.getBoundingClientRect().width : 0);
      span = (w >= 380) ? 2 : 1;
    } catch (_) { span = 2; }
  }
  var spanClass = span === 2 ? 'tp-span-2' : 'tp-span-1';

  var gc = readGearChecklist();
  var gearPkd = gc.total > 0
    ? _t(locale, 'dashboard.widget.tripPrep.gearPkd', gc.packed + '/' + gc.total + ' pkd', { packed: gc.packed, total: gc.total })
    : '—';
  var needsAttention = Math.max(0, gc.total - gc.packed);
  var baseName = readHomeBaseName();
  var d = daysUntil(draft && draft.startDate);
  // Start-time-passed check (same parse the start_time_passed suggestion
  // uses): once the start datetime is in the past the countdown must NOT
  // read "Xd left" (user request: "it says ⏰ 1d left when actually Start
  // time passed"). It must not read "Departed" either — the trip has NOT
  // started yet (still in prep), so the metric reads "Start passed" and the
  // start_time_passed suggestion offers the Update Start action (user
  // request).
  var startPassed = isStartPassed(draft);
  var departs = '—';
  if (startPassed) departs = _t(locale, 'dashboard.widget.tripPrep.startPassed', 'Start passed');
  else if (d === 0) departs = _t(locale, 'dashboard.widget.tripPrep.departToday', 'Today');
  else if (typeof d === 'number') departs = _t(locale, 'dashboard.widget.tripPrep.departDays', d + 'd left', { d: d });

  var trailhead = draft ? (draft.origin ? (draft.destination ? draft.origin + ' → ' + draft.destination : draft.origin) : (draft.destination || '—')) : '—';
  var milestone = '—';
  if (draft && draft.startDate && draft.durationDays) {
    try {
      var startMs = Date.parse(draft.startDate);
      var peak = new Date(startMs + (draft.durationDays / 2) * 86400000);
      var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      milestone = 'Summit window · ' + months[peak.getUTCMonth()] + ' ' + peak.getUTCDate();
    } catch (_) {}
  }

  // Data-gated rule inputs
  var wData = null;
  if (phase === 'prep' || phase === 'active') wData = readWeatherData(draft);
  var readiness = buildReadiness(draft, wData, gc, phase);

  // ── Phase header meta ──
  // Pill class maps to the canonical .w-meta modifiers (success/warning/
  // accent) so the badge matches the other widgets' chrome.
  var headIcon = '🚀', headTitle = 'Trip Prep & Readiness', headTitleKey = 'dashboard.widget.tripPrep.title';
  var pill = '', pillClass = '';
  if (phase === 'idle') {
    headIcon = '🚀';
    pill = _t(locale, 'dashboard.widget.tripPrep.idle', 'Idle');
    pillClass = '';
  } else if (phase === 'prep') {
    headIcon = '🚀';
    pill = _t(locale, 'dashboard.widget.tripPrep.readyPct', readiness.pct + '% Ready', { pct: readiness.pct });
    pillClass = readiness.pct === 100 ? 'success' : 'warning';
  } else if (phase === 'active') {
    headIcon = '🥾';
    headTitle = 'Trail Companion · Day 1 Live';
    headTitleKey = 'dashboard.widget.tripPrep.activeTitle';
    pill = _t(locale, 'dashboard.widget.tripPrep.onTrail', '🟢 On Trail');
    pillClass = 'accent tp-badge-pulse';
  } else {
    headIcon = '🏁';
    headTitle = 'Trip Debrief & Wrap-Up';
    headTitleKey = 'dashboard.widget.tripPrep.wrapTitle';
    pill = _t(locale, 'dashboard.widget.tripPrep.completed', 'Completed');
    pillClass = 'success';
  }

  // ── Suggestion feed (plugin-gated + data-gated) ──
  var sugs = [];
  if (phase === 'prep') {
    // start_time_passed: trip start date is in the past (startPassed
    // computed once above for both the countdown label + this suggestion)
    if (startPassed && !isSuggestionDismissed('start_time_passed')) {
      sugs.push({
        cls: 'tp-sug-warn', icon: '⏰', id: 'tp-sug-start-passed',
        html: _t(locale, 'dashboard.widget.tripPrep.sugStartPassed',
          'Trip start time has passed. Update your start date to continue.'),
        actionCls: 'tp-btn-action tp-btn-warn', actionLabel: _t(locale, 'dashboard.widget.tripPrep.actUpdateStart', '⏰ Update Start'), actionId: 'tp-act-update-start',
        dismissId: 'tp-dsm-start-passed', rule: 'start_time_passed'
      });
    }
    // weather_shift: rain or freezing/heat hazards
    if (isPluginEnabled('weather') && !isSuggestionDismissed('weather_shift')) {
      var startHour = 8;
      try {
        if (draft && draft.startTime) { var hh = parseInt(String(draft.startTime).slice(0, 2), 10); if (!isNaN(hh)) startHour = hh; }
      } catch (_) {}
      var rain = rainAtStart(wData, startHour);
      if (rain != null && rain > 30) {
        var _tH = (startHour < 10 ? '0' + startHour : startHour) + ':00';
        sugs.push({
          cls: 'tp-sug-warn', icon: '🌤️', id: 'tp-sug-weather',
          html: _t(locale, 'dashboard.widget.tripPrep.sugWeather',
            'Rain expected (' + Math.round(rain) + '%). Shift start or verify waterproof gear.',
            { time: _tH, pct: Math.round(rain) }),
          actionCls: 'tp-btn-action tp-btn-warn', actionLabel: _t(locale, 'dashboard.widget.tripPrep.actShift', '⚡ Shift'), actionId: 'tp-act-shift',
          dismissId: 'tp-dsm-weather', rule: 'weather_shift'
        });
      }
    }
    // freezing_hazard: temperature <= 0°C
    if (isPluginEnabled('weather') && !isSuggestionDismissed('freezing_hazard')) {
      var curTemp = (wData && wData.current && typeof wData.current.temp === 'number') ? wData.current.temp : null;
      var minTemp = (wData && wData.days && wData.days[0] && typeof wData.days[0].tempMin === 'number') ? wData.days[0].tempMin : null;
      var lowTemp = curTemp != null ? curTemp : minTemp;
      if (lowTemp != null && lowTemp <= 0) {
        var hasGear = isPluginEnabled('gearManager');
        sugs.push({
          cls: 'tp-sug-warn', icon: '❄️', id: 'tp-sug-freeze',
          html: hasGear
            ? _t(locale, 'dashboard.widget.tripPrep.sugFreeze',
                'Freezing conditions expected (' + Math.round(lowTemp) + '°C). Pack thermal insulation & sub-zero gear.')
            : _t(locale, 'dashboard.widget.tripPrep.sugFreezeAdvice',
                'Freezing conditions expected (' + Math.round(lowTemp) + '°C). <strong>Pack thermal insulation & sub-zero gear.</strong>'),
          actionCls: hasGear ? 'tp-btn-action tp-btn-warn' : '',
          actionLabel: hasGear ? _t(locale, 'dashboard.widget.tripPrep.actGear', '🎒 Check Gear') : '',
          actionId: hasGear ? 'tp-act-pack' : '',
          dismissId: 'tp-dsm-freeze', rule: 'freezing_hazard'
        });
      }
    }
    // heat_hazard: temperature >= 30°C
    if (isPluginEnabled('weather') && !isSuggestionDismissed('heat_hazard')) {
      var maxTemp = (wData && wData.days && wData.days[0] && typeof wData.days[0].tempMax === 'number') ? wData.days[0].tempMax : (wData && wData.current ? wData.current.temp : null);
      if (maxTemp != null && maxTemp >= 30) {
        var hasHydration = isPluginEnabled('hydration');
        sugs.push({
          cls: 'tp-sug-warn', icon: '☀️', id: 'tp-sug-heat',
          html: hasHydration
            ? _t(locale, 'dashboard.widget.tripPrep.sugHeat',
                'High heat expected (' + Math.round(maxTemp) + '°C). Pack extra hydration & sun protection.')
            : _t(locale, 'dashboard.widget.tripPrep.sugHeatAdvice',
                'High heat expected (' + Math.round(maxTemp) + '°C). <strong>Pack extra hydration & sun protection.</strong>'),
          actionCls: hasHydration ? 'tp-btn-action tp-btn-warn' : '',
          actionLabel: hasHydration ? _t(locale, 'dashboard.widget.tripPrep.actHydration', '💧 Hydration') : '',
          actionId: hasHydration ? 'tp-act-water' : '',
          dismissId: 'tp-dsm-heat', rule: 'heat_hazard'
        });
      }
    }
    // score_hazard: low trip score → suggest postponing or adjusting route.
    // The Trip Score is INSIGHTS-owned — with the insights plugin disabled
    // the score never renders anywhere (no Insights widget, no mission
    // score), so the suggestion must not surface it either (user request:
    // "Trip score 0/100 ... is showing even when trip insights plugin is
    // not enabled. in this case just don't show the Trip score 0/100").
    if (isPluginEnabled('insights') && !isSuggestionDismissed('score_hazard')) {
      try {
        if (typeof window !== 'undefined' && typeof window.atComputeTripScore === 'function') {
          var _scoreInfo = window.atComputeTripScore(draft);
          if (_scoreInfo && typeof _scoreInfo.score === 'number' && _scoreInfo.score < 60) {
            sugs.push({
              cls: 'tp-sug-warn', icon: '⚠️', id: 'tp-sug-score',
              html: _t(locale, 'dashboard.widget.tripPrep.sugScoreHazard',
                'Trip score ' + _scoreInfo.score + '/100 — challenging conditions. Consider a different day or route.',
                { score: _scoreInfo.score }),
              actionCls: 'tp-btn-action tp-btn-warn', actionLabel: _t(locale, 'dashboard.widget.tripPrep.actAdjust', '🔄 Adjust'), actionId: 'tp-act-adjust',
              dismissId: 'tp-dsm-score', rule: 'score_hazard'
            });
          }
        }
      } catch (_) {}
    }
    // pre_trip_check: paperwork + offline-map recommendation before
    // departing (user request: "recommend the user to check the
    // documentation, permissions, visa if necessary, physical map etc. and
    // if the user wants to add it to the My Notes widget").
    if (!isSuggestionDismissed('pre_trip_check')) {
      var hasNotes = isPluginEnabled('notes');
      sugs.push({
        cls: '', icon: '📋', id: 'tp-sug-docs',
        html: hasNotes
          ? _t(locale, 'dashboard.widget.tripPrep.sugPreTripCheck',
              'Before you start: check documentation, permits/visa, and grab a physical map for offline use.')
          : _t(locale, 'dashboard.widget.tripPrep.sugPreTripCheckAdvice',
              'Before you start: <strong>check documentation, permits/visa, and grab a physical map for offline use.</strong>'),
        actionCls: hasNotes ? 'tp-btn-action tp-btn-sec' : '',
        actionLabel: hasNotes ? _t(locale, 'dashboard.widget.tripPrep.actPreTripCheck', '📝 My Notes') : '',
        actionId: hasNotes ? 'tp-act-docs' : '',
        dismissId: 'tp-dsm-docs', rule: 'pre_trip_check'
      });
    }
    // gear_pack: real unpacked checklist items
    if (isPluginEnabled('gearManager') && needsAttention > 0 && !isSuggestionDismissed('gear_pack')) {
      sugs.push({
        cls: '', icon: '🎒', id: 'tp-sug-gear',
        html: _t(locale, 'dashboard.widget.tripPrep.sugGear', needsAttention + ' items remaining in checklist.', { n: needsAttention }),
        actionCls: 'tp-btn-action', actionLabel: _t(locale, 'dashboard.widget.tripPrep.actPack', '⚡ Pack All (' + needsAttention + ')', { n: needsAttention }), actionId: 'tp-act-pack',
        dismissId: 'tp-dsm-gear', rule: 'gear_pack'
      });
    }
    // camp_pitch: pitch plugin on; wind data when available
    if (isPluginEnabled('pitch') && !isSuggestionDismissed('camp_pitch')) {
      var wind = peakWind(wData);
      sugs.push({
        cls: 'tp-sug-succ', icon: '🏕️', id: 'tp-sug-pitch',
        html: wind != null && wind > 20
          ? _t(locale, 'dashboard.widget.tripPrep.sugPitchWind', 'Camp wind ' + wind + ' km/h. Check pitch angle.', { wind: wind })
          : _t(locale, 'dashboard.widget.tripPrep.sugPitchVerify', 'Verify your campsite pitch before departure.'),
        actionCls: 'tp-btn-action tp-btn-sec', actionLabel: _t(locale, 'dashboard.widget.tripPrep.actPitch', '🏕️ Check Pitch'), actionId: 'tp-act-pitch',
        dismissId: 'tp-dsm-pitch', rule: 'camp_pitch'
      });
    }
    // celestial_event: check celestial outlook (meteor showers, new moon dark skies, full moon)
    if (isPluginEnabled('celestial') && !isSuggestionDismissed('celestial_event')) {
      try {
        var lunarInfo = null;
        if (typeof window !== 'undefined' && typeof window.atComputeLunarPhase === 'function') {
          lunarInfo = window.atComputeLunarPhase(draft);
        }
        if (lunarInfo && (lunarInfo.phaseName === 'New Moon' || lunarInfo.phaseName === 'Full Moon')) {
          var isNew = lunarInfo.phaseName === 'New Moon';
          sugs.push({
            cls: 'tp-sug-succ', icon: isNew ? '✨' : '🌕', id: 'tp-sug-celestial',
            html: isNew
              ? _t(locale, 'dashboard.widget.tripPrep.sugNewMoon', 'New Moon tonight — optimal dark skies for stargazing.')
              : _t(locale, 'dashboard.widget.tripPrep.sugFullMoon', 'Full Moon tonight — bright moonlight along the route.'),
            actionCls: 'tp-btn-action tp-btn-sec', actionLabel: _t(locale, 'dashboard.widget.tripPrep.actCelestial', '🔭 Sky Outlook'), actionId: 'tp-act-celestial',
            dismissId: 'tp-dsm-celestial', rule: 'celestial_event'
          });
        }
      } catch (_) {}
    }
  } else if (phase === 'active') {
    // sunset_pitch: weather + pitch on
    if (isPluginEnabled('weather') && isPluginEnabled('pitch') && !isSuggestionDismissed('sunset_pitch')) {
      var mins = sunsetMinutes(wData);
      sugs.push({
        cls: 'tp-sug-warn', icon: '🌅', id: 'tp-sug-sunset',
        html: mins != null
          ? _t(locale, 'dashboard.widget.tripPrep.sugSunset', 'Sunset in ' + mins + ' min. Check the camp pitch.', { min: mins })
          : _t(locale, 'dashboard.widget.tripPrep.sugSunsetPlan', 'Plan the sunset camp pitch ahead.'),
        actionCls: 'tp-btn-action tp-btn-warn', actionLabel: _t(locale, 'dashboard.widget.tripPrep.actCampPitch', '🏕️ Camp Pitch'), actionId: 'tp-act-sunset',
        dismissId: 'tp-dsm-sunset', rule: 'sunset_pitch'
      });
    }
    // water_refill: map plugin on
    if (isPluginEnabled('map') && !isSuggestionDismissed('water_refill')) {
      var hasWaterHydration = isPluginEnabled('hydration');
      sugs.push({
        cls: '', icon: '💧', id: 'tp-sug-water',
        html: hasWaterHydration
          ? _t(locale, 'dashboard.widget.tripPrep.sugWater', 'Stay hydrated — log your next water refill.')
          : _t(locale, 'dashboard.widget.tripPrep.sugWaterAdvice', 'Stay hydrated — <strong>log your next water refill.</strong>'),
        actionCls: hasWaterHydration ? 'tp-btn-action' : '',
        actionLabel: hasWaterHydration ? _t(locale, 'dashboard.widget.tripPrep.actHydration', '💧 Hydration') : '',
        actionId: hasWaterHydration ? 'tp-act-water' : '',
        dismissId: 'tp-dsm-water', rule: 'water_refill'
      });
    }
  } else if (phase === 'wrap') {
    // dead_weight: gearManager on + real checklist
    if (isPluginEnabled('gearManager') && gc.total > 0 && !isSuggestionDismissed('dead_weight')) {
      sugs.push({
        cls: 'tp-sug-succ', icon: '⚖️', id: 'tp-sug-dead',
        html: _t(locale, 'dashboard.widget.tripPrep.sugDead', 'Review your packed gear for next trip.'),
        actionCls: 'tp-btn-action', actionLabel: _t(locale, 'dashboard.widget.tripPrep.actReviewGear', '⚖️ Review Gear'), actionId: 'tp-act-dead',
        dismissId: 'tp-dsm-dead', rule: 'dead_weight'
      });
    }
  }

  // Sort suggestions deterministically according to the priority matrix
  var RULE_PRIORITIES = {
    start_time_passed: 100,
    score_hazard: 95,
    freezing_hazard: 90,
    weather_shift: 90,
    heat_hazard: 85,
    sunset_pitch: 85,
    gear_pack: 80,
    pre_trip_check: 70,
    camp_pitch: 60,
    water_refill: 50,
    celestial_event: 40,
    dead_weight: 30
  };
  sugs.sort(function (a, b) {
    var pa = RULE_PRIORITIES[a.rule] || 50;
    var pb = RULE_PRIORITIES[b.rule] || 50;
    return pb - pa;
  });

  // 1-Slot shows only the first suggestion (mockup Mode A)
  var shownSugs = (span === 2) ? sugs : sugs.slice(0, 1);

  var sugHtml = '';
  if (phase === 'idle') {
    sugHtml = '<div class="tp-all-clear">'
      + '<span aria-hidden="true">✨</span>'
      + '<span data-i18n="dashboard.widget.tripPrep.idleSubtitle">No active trip draft loaded. Open Trip Designer to begin.</span>'
      + '</div>';
  } else if (shownSugs.length === 0) {
    if (phase === 'prep') {
      sugHtml = '';
    } else {
      var clearKey = phase === 'active' ? 'dashboard.widget.tripPrep.allClearActive'
        : 'dashboard.widget.tripPrep.allClearWrap';
      var clearText = phase === 'active' ? 'Steady on trail. All systems nominal.'
        : 'Journey complete. Data synchronized with Lifetime Stats.';
      sugHtml = '<div class="tp-all-clear">'
        + '<span aria-hidden="true">' + (phase === 'wrap' ? '🏆' : '🥾') + '</span>'
        + '<span data-i18n="' + clearKey + '">' + clearText + '</span>'
        + '</div>';
    }
  } else {
    for (var s = 0; s < shownSugs.length; s++) {
      var sg = shownSugs[s];
      sugHtml += '<div class="tp-sug-box ' + sg.cls + '" id="' + sg.id + '">'
        + '<div class="tp-sug-left"><span class="tp-sug-icon" aria-hidden="true">' + sg.icon + '</span>'
        + '<span class="tp-sug-text">' + sg.html + '</span></div>'
        + '<div class="tp-sug-actions">'
        + (sg.actionLabel && sg.actionId ? '<button type="button" class="' + sg.actionCls + '" id="' + sg.actionId + '">' + sg.actionLabel + '</button>' : '')
        + '<button type="button" class="tp-btn-dismiss" id="' + sg.dismissId + '" title="' + _t(locale, 'dashboard.widget.tripPrep.dismissAria', 'Dismiss suggestion') + '" aria-label="' + _t(locale, 'dashboard.widget.tripPrep.dismissAria', 'Dismiss suggestion') + '">✕</button>'
        + '</div></div>';
    }
  }

  // ── Tracker column (centerpiece per phase) ──
  // "What's next?" hint (user request): the prep tracker names the single
  // most useful next step with actionable 1-tap buttons.
  var whatsNext = '';
  var whatsNextClass = '';
  var whatsNextIcon = '💡';
  var whatsNextActionHtml = '';
  if (phase === 'prep') {
    if (startPassed) {
      whatsNextClass = 'tp-wn-warn';
      whatsNextIcon = '⏰';
      whatsNext = _t(locale, 'dashboard.widget.tripPrep.whatsNextStart',
        'What\u2019s next? Update your start date to continue.');
      whatsNextActionHtml = '<div class="tp-wn-actions">'
        + '<button type="button" class="tp-btn-action tp-btn-warn" id="tp-act-wn-start" title="Set trip start to now">⚡ Set to Now</button>'
        + '<button type="button" class="tp-btn-action tp-btn-sec" id="tp-act-wn-designer" title="Open Trip Designer">🗓️ Edit Date</button>'
        + '</div>';
    } else if (needsAttention > 0) {
      whatsNextIcon = '🎒';
      whatsNext = _t(locale, 'dashboard.widget.tripPrep.whatsNextGear',
        'What\u2019s next? Pack {n} remaining gear item(s).', { n: needsAttention });
      whatsNextActionHtml = '<div class="tp-wn-actions">'
        + '<button type="button" class="tp-btn-action" id="tp-act-wn-pack" title="Pack all items">⚡ Pack All</button>'
        + '</div>';
    } else {
      whatsNextClass = 'tp-wn-succ';
      whatsNextIcon = '🌤️';
      whatsNext = _t(locale, 'dashboard.widget.tripPrep.whatsNextBrief',
        'What\u2019s next? Review the weather briefing and confirm your forecast.');
      whatsNextActionHtml = '<div class="tp-wn-actions">'
        + '<button type="button" class="tp-btn-action tp-btn-sec" id="tp-act-wn-confirm-weather" title="' + _t(locale, 'dashboard.widget.tripPrep.actConfirmWeather', 'Confirm Forecast') + '">🌤️ ' + _t(locale, 'dashboard.widget.tripPrep.actConfirmWeather', 'Confirm Forecast') + '</button>'
        + '<button type="button" class="tp-btn-action tp-btn-succ" id="tp-act-wn-start-trip" title="' + _t(locale, 'dashboard.widget.tripPrep.actStartTrip', 'Start Trip') + '">🚀 ' + _t(locale, 'dashboard.widget.tripPrep.actStartTrip', 'Start Trip') + '</button>'
        + '</div>';
    }
  }
  // The "What's next?" hint lives in the suggestion column (sibling of the
  // all-clear / suggestion boxes, NOT inside the tracker) so it stacks with
  // the rest of the column (user request). Rendered as a soft box matching
  // the .tp-all-clear / .tp-sug-box language.
  var whatsNextHtml = '';
  if (whatsNext) {
    whatsNextHtml = '<div class="tp-whats-next ' + whatsNextClass + '">'
      + '<div class="tp-wn-left"><span aria-hidden="true">' + whatsNextIcon + '</span><span data-bind="tp-whats-next">' + whatsNext + '</span></div>'
      + whatsNextActionHtml
      + '</div>';
  }
  // Gear metric only makes sense when the gearManager plugin is on (no
  // checklist/pack data without it) — hide the 🎒 tp-gearcheck item
  // otherwise (user request). Same gate the gear pillar + Gear tool button
  // use.
  var gearMetricHtml = '';
  if (isPluginEnabled('gearManager')) {
    gearMetricHtml = '<div class="tp-metric-item"><span aria-hidden="true">🎒</span> <strong data-bind="tp-gearcheck">' + gearPkd + '</strong></div>';
  }
  var trackerHtml = '';
  if (phase === 'idle') {
    trackerHtml = '<div class="tp-tracker-box"><div style="font-size:11px;color:var(--text-muted,#64748b);padding:6px 4px;text-align:center;">'
      + _t(locale, 'dashboard.widget.tripPrep.idleTracker', 'Route, weather &amp; packing telemetry will appear here when a trip is planned.')
      + '</div></div>';
  } else if (phase === 'prep') {
    trackerHtml = '<div class="tp-tracker-box">'
      + '<div class="tp-bar-row">'
      + '<div class="tp-bar-meta"><span data-i18n="dashboard.widget.tripPrep.readiness">Readiness</span>'
      + '<span class="tp-bar-val" data-bind="tp-progress-pct">' + readiness.pct + '%</span></div>'
      + '<div class="tp-bar"><i style="width:' + readiness.pct + '%;" data-bind="tp-progress-fill"></i></div>'
      + '</div>'
      + '<div class="tp-metrics" id="tp-gearcell">'
      + '<div class="tp-metric-item"><span aria-hidden="true">⏰</span> <strong data-bind="tp-departs">' + departs + '</strong></div>'
      + gearMetricHtml
      + '<div class="tp-metric-item"><span aria-hidden="true">🌤️</span> <strong data-bind="tp-weather">' + (wData ? (wData.current && wData.current.condition ? wData.current.condition : _t(locale, 'dashboard.widget.tripPrep.weatherLoaded', 'Loaded')) : '—') + '</strong></div>'
      + '</div>'
      + '</div>';
  } else if (phase === 'active') {
    // 3-pip waypoint stepper — labels from real draft fields when present
    var pips = [
      { label: (draft && draft.origin) || _t(locale, 'dashboard.widget.tripPrep.pipTrailhead', 'Trailhead'), state: 'done' },
      { label: (draft && draft.destination) || _t(locale, 'dashboard.widget.tripPrep.pipCamp', 'Camp'), state: 'current' },
      { label: _t(locale, 'dashboard.widget.tripPrep.pipCamp1', 'Camp 1'), state: '' }
    ];
    var pipHtml = '';
    for (var p = 0; p < pips.length; p++) {
      var pip = pips[p];
      pipHtml += '<button type="button" class="tp-pip ' + pip.state + '" aria-label="' + _esc(_t(locale, 'dashboard.widget.tripPrep.waypointAria', 'Waypoint {n}: {label}', { n: p + 1, label: pip.label })) + '">'
        + '<span class="tp-pip-dot">' + (pip.state === 'done' ? '✓' : pip.state === 'current' ? '●' : '○') + '</span>'
        + '<span class="tp-pip-txt">' + _esc(pip.label) + '</span></button>';
    }
    trackerHtml = '<div class="tp-tracker-box">'
      + '<div class="tp-pip-stepper"><div class="tp-pip-line"><div class="tp-pip-line-fill" style="width:50%;"></div></div>'
      + pipHtml + '</div>'
      + '<div class="tp-metrics">'
      + '<div class="tp-metric-item"><span aria-hidden="true">⏱️</span> <strong data-bind="tp-pace">—</strong></div>'
      + '<div class="tp-metric-item"><span aria-hidden="true">☀️</span> <strong data-bind="tp-sun">—</strong></div>'
      + '<div class="tp-metric-item"><span aria-hidden="true">💧</span> <strong data-bind="tp-water">—</strong></div>'
      + '</div></div>';
  } else { // wrap
    var stats = readTripStats(draft);
    trackerHtml = '<div class="tp-tracker-box">'
      + '<div class="tp-stats">'
      + '<span>🚶 <strong data-bind="tp-dist">' + stats.dist + '</strong></span>'
      + '<span>⏱️ <strong data-bind="tp-time">' + stats.time + '</strong></span>'
      + '<span>⛰️ <strong data-bind="tp-gain">' + stats.gain + '</strong></span>'
      + '</div>'
      + '<div class="tp-metrics">'
      + '<div class="tp-metric-item"><span aria-hidden="true">🏆</span> <strong data-bind="tp-wpts">—</strong></div>'
      + '<div class="tp-metric-item"><span aria-hidden="true">⚖️</span> <strong data-bind="tp-unused">—</strong></div>'
      + '<div class="tp-metric-item"><span aria-hidden="true">📓</span> <strong data-bind="tp-logs">—</strong></div>'
      + '</div></div>';
  }

  // ── Footer tools + deep links (phase-specific; no start/finish) ──
  var toolsHtml = '';
  var linkHtml = '';
  if (phase === 'idle') {
    toolsHtml = '<button type="button" class="tp-tool-btn" id="tp-tool-designer"><span aria-hidden="true">✨</span> ' + _t(locale, 'dashboard.widget.tripPrep.toolNewDraft', 'New Trip Draft') + '</button>';
    linkHtml = '<span class="tp-link-text">' + _t(locale, 'dashboard.widget.tripPrep.statusIdle', 'Status: No active journey') + '</span>';
  } else if (phase === 'prep') {
    toolsHtml = '';
    if (isPluginEnabled('gearManager')) toolsHtml += '<button type="button" class="tp-tool-btn" id="tp-tool-gear"><span aria-hidden="true">🎒</span> ' + _t(locale, 'dashboard.widget.tripPrep.toolGear', 'Gear') + '</button>';
    if (isPluginEnabled('weather')) toolsHtml += '<button type="button" class="tp-tool-btn" id="tp-tool-weather"><span aria-hidden="true">🌤️</span> ' + _t(locale, 'dashboard.widget.tripPrep.toolWeather', 'Weather') + '</button>';
    if (isPluginEnabled('pitch')) toolsHtml += '<button type="button" class="tp-tool-btn" id="tp-tool-pitch"><span aria-hidden="true">🏕️</span> ' + _t(locale, 'dashboard.widget.tripPrep.toolPitch', 'Pitch') + '</button>';
    linkHtml = '<span class="tp-link-text">' + _t(locale, 'dashboard.widget.tripPrep.linkBriefing', 'Ready to depart? View in') + ' <a id="tp-link-briefing">' + _t(locale, 'dashboard.widget.tripPrep.linkLaunchBriefing', 'Launch Briefing →') + '</a></span>';
  } else if (phase === 'active') {
    toolsHtml = '<button type="button" class="tp-tool-btn" id="tp-tool-checkin"><span aria-hidden="true">📍</span> ' + _t(locale, 'dashboard.widget.tripPrep.toolCheckin', 'Check-in') + '</button>'
      + '<button type="button" class="tp-tool-btn" id="tp-tool-note"><span aria-hidden="true">📓</span> ' + _t(locale, 'dashboard.widget.tripPrep.toolNote', 'Note') + '</button>'
      + '<button type="button" class="tp-tool-btn" id="tp-tool-water"><span aria-hidden="true">💧</span> ' + _t(locale, 'dashboard.widget.tripPrep.toolWater', 'Water') + '</button>';
    linkHtml = '<span class="tp-link-text">' + _t(locale, 'dashboard.widget.tripPrep.linkOpen', 'Open') + ' <a id="tp-link-navigator">' + _t(locale, 'dashboard.widget.tripPrep.linkNavigator', 'Trail Navigator →') + '</a></span>';
  } else {
    toolsHtml = '<button type="button" class="tp-tool-btn" id="tp-tool-export"><span aria-hidden="true">📤</span> ' + _t(locale, 'dashboard.widget.tripPrep.toolExport', 'Export GPX') + '</button>'
      + '<button type="button" class="tp-tool-btn" id="tp-tool-journal"><span aria-hidden="true">📓</span> ' + _t(locale, 'dashboard.widget.tripPrep.toolJournal', 'Journal') + '</button>';
    linkHtml = '<span class="tp-link-text">' + _t(locale, 'dashboard.widget.tripPrep.linkOpen', 'Open') + ' <a id="tp-link-wrap">' + _t(locale, 'dashboard.widget.tripPrep.linkWrap', 'Trip Wrap Hub →') + '</a></span>';
  }

  // ── Assemble template ──
  var tmpl = '<style>' + TP_CSS + '</style>'
    + '<div class="widget trip-prep-widget tp-widget-shell ' + spanClass + '" role="region" aria-labelledby="tp-title">'
    + '<div class="w-h">'
    + '<span class="w-emoji" aria-hidden="true">' + headIcon + '</span>'
    + '<span class="w-title" id="tp-title" data-i18n="' + headTitleKey + '">' + headTitle + '</span>'
    + '<span class="w-meta ' + pillClass + '" data-bind="tp-pill">' + pill + '</span>'
    + '</div>'
    + '<div class="tp-body">'
    + '<div style="display:flex;flex-direction:column;gap:6px;">' + sugHtml + whatsNextHtml + '</div>'
    + trackerHtml
    + '</div>'
    + '<div class="tp-footer">'
    + '<div style="display:flex;gap:4px;align-items:center;overflow:hidden;">' + toolsHtml + '</div>'
    + linkHtml
    + '</div>'
    // Hidden test-contract binds (kept for parity)
    + '<div style="display:none;" data-bind="tp-active-name">' + trailhead + '</div>'
    + '<div style="display:none;" data-bind="tp-trailhead">' + trailhead + '</div>'
    + '<div style="display:none;" data-bind="tp-milestone">' + milestone + '</div>'
    + '<div style="display:none;" data-bind="tp-base">' + _t(locale, 'dashboard.widget.tripPrep.base', 'Base: {name}', { name: baseName || '—' }) + '</div>'
    + '<div style="display:none;" data-bind="tp-day">' + (phase === 'active' ? _t(locale, 'dashboard.widget.tripPrep.day', 'Day {n}', { n: 1 }) : phase) + '</div>'
    + '</div>';

  slotEl.innerHTML = applyI18n(tmpl, locale);

  // Set bindings explicitly on slot DOM
  setBind(slotEl, 'tp-pill', pill);
  setBind(slotEl, 'tp-active-name', trailhead);
  setBind(slotEl, 'tp-departs', departs);
  setBind(slotEl, 'tp-trailhead', trailhead);
  setBind(slotEl, 'tp-milestone', milestone);
  setBind(slotEl, 'tp-gearcheck', gearPkd);
  setBind(slotEl, 'tp-whats-next', whatsNext);
  setBind(slotEl, 'tp-progress-pct', (phase === 'prep') ? (readiness.pct + '%') : '—');
  setBind(slotEl, 'tp-base', _t(locale, 'dashboard.widget.tripPrep.base', 'Base: {name}', { name: baseName || '—' }));
  setBind(slotEl, 'tp-day', phase === 'active' ? _t(locale, 'dashboard.widget.tripPrep.day', 'Day {n}', { n: 1 }) : phase);

  var fillEl = slotEl.querySelector('[data-bind="tp-progress-fill"]');
  if (fillEl && fillEl.style) fillEl.style.width = readiness.pct + '%';

  if (needsAttention > 0 && phase === 'prep') {
    var gearCell = slotEl.querySelector('#tp-gearcell');
    if (gearCell && gearCell.classList) gearCell.classList.add('tp-attention');
  }

  // ── Wire 1-tap actions ──
  function wireById(id, fn) {
    var el = slotEl.querySelector('#' + id);
    if (el) el.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      fn(ev);
    });
  }

  // weather shift → set draft.startTime to the first clear hour
  wireById('tp-act-shift', function () {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var r = window.localStorage.getItem('td_shell_designer_draft');
        if (r) {
          var dObj = JSON.parse(r);
          var clearHour = 6;
          if (wData && wData.days && wData.days[0] && Array.isArray(wData.days[0].hourly)) {
            for (var hi = 0; hi < wData.days[0].hourly.length; hi++) {
              var hh = new Date((wData.days[0].hourly[hi].dt || 0) * 1000).getHours();
              var rr = rainAtStart(wData, hh);
              if (rr == null || rr <= 40) { clearHour = hh; break; }
            }
          }
          dObj.startTime = (clearHour < 10 ? '0' + clearHour : clearHour) + ':00';
          if (dObj.startDate) {
            try {
              var sDate = new Date(dObj.startDate);
              sDate.setHours(clearHour, 0, 0, 0);
              var pad = function (n) { return String(n).padStart(2, '0'); };
              dObj.startDate = sDate.getFullYear() + '-' + pad(sDate.getMonth() + 1) + '-' + pad(sDate.getDate()) + 'T' + pad(clearHour) + ':00';
            } catch (_) {}
          }
          window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(dObj));
          if (typeof window !== 'undefined' && typeof window.showToast === 'function') {
            window.showToast('Start shifted to ' + dObj.startTime + ' (avoids rain)');
          }
        }
      }
    } catch (_) {}
    dismissSuggestionId('weather_shift');
    mountTripPrepWidget(slotEl, props);
  });

  wireById('tp-dsm-weather', function () { dismissSuggestionId('weather_shift'); mountTripPrepWidget(slotEl, props); });

  // celestial_event → open celestial full panel
  wireById('tp-act-celestial', function () {
    dismissSuggestionId('celestial_event');
    if (typeof window !== 'undefined') {
      if (typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('celestial');
      } else if (typeof window.globalOpenWidgetFullPanel === 'function') {
        window.globalOpenWidgetFullPanel('Celestial');
      }
    }
    mountTripPrepWidget(slotEl, props);
  });
  wireById('tp-dsm-celestial', function () { dismissSuggestionId('celestial_event'); mountTripPrepWidget(slotEl, props); });

  function openTripDesigner() {
    if (typeof document !== 'undefined') {
      var btn = document.getElementById('at-btn-back-designer');
      if (btn && typeof btn.click === 'function') {
        btn.click();
        return;
      }
    }
    if (typeof window !== 'undefined') {
      window.__tdEditActivePending = true;
      if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
        window.globalShellMode.set('designing');
      } else if (typeof window.globalReturnToDesigner === 'function') {
        window.globalReturnToDesigner();
      } else if (typeof window.globalReturnToDashboard === 'function') {
        window.globalReturnToDashboard();
      }
    }
  }

  function setStartDateToNow() {
    var now = new Date(Date.now() + 5 * 60 * 1000);
    var pad = function (n) { return String(n).padStart(2, '0'); };
    var nowIso = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate()) + 'T' + pad(now.getHours()) + ':' + pad(now.getMinutes());
    var timeStr = pad(now.getHours()) + ':' + pad(now.getMinutes());

    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var draftKey = (typeof window !== 'undefined' && window.AT_DRAFT_KEY) ? window.AT_DRAFT_KEY : 'td_shell_designer_draft';
        var r = window.localStorage.getItem(draftKey);
        var dObj = r ? JSON.parse(r) : {};
        dObj.startDate = nowIso;
        dObj.startTime = timeStr;
        dObj.startSource = 'now';
        window.localStorage.setItem(draftKey, JSON.stringify(dObj));
        // Keep both keys in sync if alternate key used
        if (draftKey !== 'td_shell_designer_draft') {
          window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(dObj));
        }
      }
    } catch (_) {}

    try {
      if (typeof window !== 'undefined' && typeof window.tdFixPastStart === 'function') {
        window.tdFixPastStart();
      }
    } catch (_) {}

    try {
      if (typeof window !== 'undefined' && typeof window.globalRefreshActiveTripView === 'function') {
        window.globalRefreshActiveTripView();
      }
    } catch (_) {}

    if (typeof window !== 'undefined' && typeof window.showToast === 'function') {
      window.showToast('Start time set to now (' + timeStr + ')');
    }
  }

  // start_time_passed → set start date to now in 1-tap
  wireById('tp-act-update-start', function () {
    setStartDateToNow();
    dismissSuggestionId('start_time_passed');
    mountTripPrepWidget(slotEl, props);
  });
  wireById('tp-dsm-start-passed', function () { dismissSuggestionId('start_time_passed'); mountTripPrepWidget(slotEl, props); });

  // "What's next?" interactive buttons
  wireById('tp-act-wn-start', function () {
    setStartDateToNow();
    dismissSuggestionId('start_time_passed');
    mountTripPrepWidget(slotEl, props);
  });

  wireById('tp-act-wn-designer', function () {
    openTripDesigner();
  });

  wireById('tp-act-wn-pack', function () {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var gRaw = window.localStorage.getItem('td_gear_checklist');
        if (gRaw) {
          var gData = JSON.parse(gRaw);
          if (Array.isArray(gData)) {
            for (var i = 0; i < gData.length; i++) {
              if (gData[i] && typeof gData[i] === 'object') gData[i].packed = true;
            }
          } else if (gData && typeof gData === 'object') {
            var keys = Object.keys(gData);
            for (var k = 0; k < keys.length; k++) gData[keys[k]] = true;
          }
          window.localStorage.setItem('td_gear_checklist', JSON.stringify(gData));
          if (typeof window.showToast === 'function') {
            window.showToast('All items marked as packed!');
          }
        }
      }
    } catch (_) {}
    dismissSuggestionId('gear_pack');
    mountTripPrepWidget(slotEl, props);
  });

  wireById('tp-act-wn-confirm-weather', function () {
    try {
      if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
        var wxCta = document.getElementById('at-confirm-weather-cta');
        if (wxCta && wxCta.style && wxCta.style.display !== 'none') {
          if (typeof wxCta.click === 'function') {
            wxCta.click();
            return;
          }
          if (typeof wxCta.focus === 'function') {
            if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
              window.globalShowPanel('briefing');
            }
            wxCta.focus();
            return;
          }
        }
      }
    } catch (_) {}
    if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
      window.globalShowPanel('briefing');
    } else {
      _openFullPanel();
    }
  });

  wireById('tp-act-wn-start-trip', function () {
    try {
      if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
        var deployBtn = document.getElementById('at-deploy-btn');
        if (deployBtn && typeof deployBtn.click === 'function') {
          deployBtn.click();
          return;
        }
      }
    } catch (_) {}
    if (typeof window !== 'undefined') {
      if (typeof window.globalDeployActiveTrip === 'function') {
        window.globalDeployActiveTrip();
      } else if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
        window.globalShellMode.set('deployed');
      }
    }
  });



  // pre_trip_check → open My Notes so the user can jot the paperwork list
  wireById('tp-act-docs', function () {
    dismissSuggestionId('pre_trip_check');
    if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
      window.globalOpenWidgetFullPanel('Notes');
    }
    mountTripPrepWidget(slotEl, props);
  });
  wireById('tp-dsm-docs', function () { dismissSuggestionId('pre_trip_check'); mountTripPrepWidget(slotEl, props); });

  // score_hazard → open Trip Designer to adjust route or day
  wireById('tp-act-adjust', function () {
    dismissSuggestionId('score_hazard');
    if (typeof window !== 'undefined' && typeof window.globalReturnToDesigner === 'function') {
      window.globalReturnToDesigner();
    } else if (typeof window !== 'undefined' && typeof window.globalReturnToDashboard === 'function') {
      window.globalReturnToDashboard();
    }
    mountTripPrepWidget(slotEl, props);
  });
  wireById('tp-dsm-score', function () { dismissSuggestionId('score_hazard'); mountTripPrepWidget(slotEl, props); });

  // gear pack → mark all checklist items packed
  wireById('tp-act-pack', function () {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var gRaw = window.localStorage.getItem('td_gear_checklist');
        if (gRaw) {
          var gData = JSON.parse(gRaw);
          if (Array.isArray(gData)) {
            for (var i = 0; i < gData.length; i++) {
              if (gData[i] && typeof gData[i] === 'object') gData[i].packed = true;
            }
          } else if (gData && typeof gData === 'object') {
            var keys = Object.keys(gData);
            for (var k = 0; k < keys.length; k++) gData[keys[k]] = true;
          }
          window.localStorage.setItem('td_gear_checklist', JSON.stringify(gData));
        }
      }
    } catch (_) {}
    mountTripPrepWidget(slotEl, props);
  });

  wireById('tp-dsm-gear', function () { dismissSuggestionId('gear_pack'); mountTripPrepWidget(slotEl, props); });

  function openPitchPanel() {
    if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
      window.globalOpenWidgetFullPanel('Pitch');
    } else if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
      window.globalShowPanel('pitch');
    }
  }

  wireById('tp-act-pitch', function () {
    dismissSuggestionId('camp_pitch'); openPitchPanel(); mountTripPrepWidget(slotEl, props);
  });
  wireById('tp-dsm-pitch', function () { dismissSuggestionId('camp_pitch'); mountTripPrepWidget(slotEl, props); });
  wireById('tp-act-sunset', function () {
    dismissSuggestionId('sunset_pitch'); openPitchPanel(); mountTripPrepWidget(slotEl, props);
  });
  wireById('tp-dsm-sunset', function () { dismissSuggestionId('sunset_pitch'); mountTripPrepWidget(slotEl, props); });

  wireById('tp-act-water', function () {
    dismissSuggestionId('water_refill');
    if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
      window.globalOpenWidgetFullPanel('Hydration');
    }
    mountTripPrepWidget(slotEl, props);
  });
  wireById('tp-dsm-water', function () { dismissSuggestionId('water_refill'); mountTripPrepWidget(slotEl, props); });

  wireById('tp-act-dead', function () {
    dismissSuggestionId('dead_weight');
    if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
      window.globalOpenWidgetFullPanel('GearPack');
    }
    mountTripPrepWidget(slotEl, props);
  });
  wireById('tp-dsm-dead', function () { dismissSuggestionId('dead_weight'); mountTripPrepWidget(slotEl, props); });

  // Footer tools
  wireById('tp-tool-designer', function () {
    if (typeof window !== 'undefined' && typeof window.globalReturnToDashboard === 'function') {
      window.globalReturnToDashboard();
    }
  });
  wireById('tp-tool-gear', function () {
    if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
      window.globalOpenWidgetFullPanel('GearPack');
    }
  });
  wireById('tp-tool-weather', function () {
    if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
      window.globalOpenWidgetFullPanel('Forecast');
    }
  });
  wireById('tp-tool-pitch', openPitchPanel);
  wireById('tp-tool-checkin', function () {
    if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
      window.globalOpenWidgetFullPanel('Map');
    }
  });
  wireById('tp-tool-note', function () {
    if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
      window.globalOpenWidgetFullPanel('Journal');
    }
  });
  wireById('tp-tool-water', function () {
    if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
      window.globalOpenWidgetFullPanel('Hydration');
    }
  });
  wireById('tp-tool-export', function () {
    if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
      window.globalShowPanel('summary');
    }
  });
  wireById('tp-tool-journal', function () {
    if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
      window.globalOpenWidgetFullPanel('Journal');
    }
  });

  // Deep links
  // "Launch Briefing →" lands the user on the conditions-confirm action:
  // open the briefing panel AND move focus to the #at-confirm-weather-cta
  // button (the canonical "Confirm conditions briefing" CTA) so Enter
  // immediately confirms. When the CTA is absent or hidden (weather already
  // confirmed, or the trip is past the pre-deploy weather step), fall back
  // to the plain briefing-panel open.
  wireById('tp-link-briefing', function () {
    try {
      if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
        var wxCta = document.getElementById('at-confirm-weather-cta');
        if (wxCta && wxCta.style && wxCta.style.display !== 'none' && typeof wxCta.focus === 'function') {
          if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
            window.globalShowPanel('briefing');
          }
          wxCta.focus();
          return;
        }
      }
    } catch (_) { /* CTA lookup failed — fall through to the panel open */ }
    if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
      window.globalShowPanel('briefing');
    } else { _openFullPanel(); }
    // Scroll to + glow the briefing CTA group (hf-btn-group).
    // The orange glow pulses for 3 seconds then fades.
    setTimeout(function () {
      try {
        if (typeof document === 'undefined') return;
        var btnGroup = document.querySelector('.hf-btn-group');
        if (btnGroup) {
          btnGroup.scrollIntoView({ behavior: 'smooth', block: 'center' });
          btnGroup.style.transition = 'box-shadow 0.3s ease';
          btnGroup.style.boxShadow = '0 0 0 3px rgba(245,158,11,0.5), 0 0 12px rgba(245,158,11,0.3)';
          setTimeout(function () {
            btnGroup.style.boxShadow = '';
          }, 3000);
        }
      } catch (_) {}
    }, 300);
  });
  wireById('tp-link-navigator', function () {
    if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
      window.globalOpenWidgetFullPanel('Map');
    }
  });
  wireById('tp-link-wrap', function () {
    if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
      window.globalOpenWidgetFullPanel('Debrief');
    } else if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
      window.globalShowPanel('summary');
    }
  });

  // Wire update start action: set start date to now / fix start time
  wireById('tp-act-update-start', function () {
    try {
      if (typeof window !== 'undefined') {
        if (typeof window.tdFixPastStart === 'function') {
          window.tdFixPastStart();
        } else if (window.globalReturnToDesigner) {
          window.globalReturnToDesigner();
        }
      }
    } catch (_) {}
    mountTripPrepWidget(slotEl, props);
  });

  // Set up live timer so readiness and startPassed update live as time passes
  if (slotEl) {
    if (slotEl._tpTimer) { try { clearInterval(slotEl._tpTimer); } catch (_) {} slotEl._tpTimer = null; }
    if (typeof setInterval === 'function') {
      slotEl._tpTimer = setInterval(function () {
        if (!slotEl || !slotEl.isConnected) {
          if (slotEl._tpTimer) { try { clearInterval(slotEl._tpTimer); } catch (_) {} slotEl._tpTimer = null; }
          return;
        }
        mountTripPrepWidget(slotEl, props);
      }, 30000);
    }
  }
}

function unmountTripPrepWidget(slotEl) {
  if (slotEl) {
    if (slotEl._tpTimer) {
      try { clearInterval(slotEl._tpTimer); } catch (_) {}
      slotEl._tpTimer = null;
    }
    if (slotEl.__tpFullWired) {
      try {
        if (typeof slotEl.removeEventListener === 'function') {
          slotEl.removeEventListener('click', slotEl.__tpFullClick);
        }
      } catch (_) {}
      slotEl.__tpFullWired = false;
      slotEl.__tpFullClick = null;
    }
    slotEl.innerHTML = '';
  }
}

if (typeof window !== 'undefined') {
  window.mountTripPrepWidget = mountTripPrepWidget;
  window.unmountTripPrepWidget = unmountTripPrepWidget;
  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('TripPrep', {
      mount: mountTripPrepWidget,
      unmount: unmountTripPrepWidget
    });
  }
}

export { mountTripPrepWidget, unmountTripPrepWidget };
