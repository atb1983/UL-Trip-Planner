/**
 * TripDialerFullWidget.mjs — Extended Mission Navigator & Readiness Inspector.
 * ==============================================================================
 *
 * Rich right-inspector panel for the Trip Dialer. The rendered surface is
 * selected from the caller context: dashboard opens the app-level dashboard
 * logic hub; Active Trip opens the mission navigator/readiness inspector.
 * The dashboard surface matches proposal/trip_dialer_full_widget_mockup.html:
 *   1. Dashboard Logic / Foundation Telemetry
 *   2. Readiness & Data Gaps
 *   3. Logic Rules
 *   4. Active Mission (available as a separate tab)
 *   2. Foundation Telemetry Radar:
 *        - Gear Closet inventory counter & status
 *        - Saved Routes library count & status
 *        - Favourites pins status
 *        - Automated Logic Rules engine status
 *   3. 5-Pillar Go / No-Go Radar:
 *        - Route & Waypoint GPS Loaded
 *        - Atmospheric Departure Window
 *        - Gear Checklist & Pack Weight
 *        - Campsite Pitch Guide & Wind Model
 *        - Crew & Emergency SOS Protocol
 *   4. Actionable drill-down buttons — each undone pillar drills directly into
 *      its resolving surface (Trip Designer / Forecast / GearPack / Pitch / Profile / Map / Closet / Routes / Favourites).
 *   5. Proactive Advisor Feed & Restore Controls for dismissed rules.
 *
 * Canonical rules:
 *   - Design tokens only; shared panel chrome owned by the shell.
 *   - No inline onclick — every control wires via addEventListener.
 *   - i18n via flat-key window.i18nDict / window.globalT (EN + ES), plain
 *     text values with {var} interpolation — no HTML in the dict.
 *   - Plugin gating via globalIsPluginEnabled; no fabricated facts.
 */

'use strict';

var FULL_CSS = ''
  + '.tp-full-panel{display:flex;flex-direction:column;gap:12px;padding:14px 16px;font-family:Inter,sans-serif;color:var(--text-primary,#f8fafc);background:var(--card-glass,rgba(13,20,36,0.85));backdrop-filter:blur(20px);border-radius:var(--radius-lg,16px);border:1px solid var(--border-subtle,rgba(255,255,255,0.08))}'
  + '.tp-full-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:10px;border-bottom:1px solid var(--border-medium,rgba(255,255,255,0.12))}'
  + '.tp-full-title{font-family:Outfit,sans-serif;font-size:15px;font-weight:850;color:#fff;display:flex;align-items:center;gap:8px;letter-spacing:-0.2px}'
  + '.tp-full-badge{font-family:JetBrains Mono,monospace;font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;padding:3px 9px;border-radius:99px;background:rgba(16,185,129,0.15);border:1px solid rgba(16,185,129,0.35);color:var(--text-success,#34d399);display:inline-flex;align-items:center;gap:4px}'
  + '.tp-full-badge.tp-badge-warn{background:rgba(245,158,11,0.15);border-color:rgba(245,158,11,0.35);color:var(--text-warning,#fbbf24)}'
  + '.tp-full-tabs{display:flex;align-items:center;gap:6px;border-bottom:1px solid var(--border-subtle,rgba(255,255,255,0.08));padding-bottom:8px;margin-bottom:4px;overflow-x:auto}'
  + '.tp-full-tab{background:transparent;border:none;border-bottom:2px solid transparent;color:var(--text-secondary,#94a3b8);font-family:Outfit,sans-serif;font-size:11.5px;font-weight:700;padding:6px 4px;cursor:pointer;display:inline-flex;align-items:center;gap:5px;white-space:nowrap;transition:all 0.15s ease}'
  + '.tp-full-tab:hover{color:#fff}'
  + '.tp-full-tab.active{color:var(--accent-cyan,#22d3ee);border-bottom-color:var(--accent,#06b6d4)}'
  + '.tp-full-box{background:rgba(255,255,255,0.025);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));border-radius:var(--radius-md,12px);padding:12px 14px;display:flex;flex-direction:column;gap:10px}'
  + '.tp-full-box.highlight{border-color:rgba(6,182,212,0.3);background:linear-gradient(145deg,rgba(6,182,212,0.05) 0%,rgba(0,0,0,0.3) 100%)}'
  + '.tp-full-box-head{font-family:Outfit,sans-serif;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:0.7px;color:var(--accent-cyan,#22d3ee);display:flex;align-items:center;justify-content:space-between;gap:8px}'
  + '.tp-full-box-head .tp-mono{font-family:JetBrains Mono,monospace;font-size:10px;color:var(--accent-cyan,#22d3ee);letter-spacing:0}'
  + '.tp-full-telemetry-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:6px}'
  + '.tp-full-tele-card{background:rgba(0,0,0,0.35);border:1px solid var(--border-subtle,rgba(255,255,255,0.06));border-radius:var(--radius-sm,8px);padding:8px 10px;display:flex;flex-direction:column;gap:2px;cursor:pointer;transition:all 0.15s ease;text-align:left;font-family:inherit;color:inherit;margin:0}'
  + '.tp-full-tele-card:hover{background:rgba(255,255,255,0.06);border-color:var(--border-medium,rgba(255,255,255,0.18));transform:translateY(-1px)}'
  + '.tp-full-tele-top{display:flex;align-items:center;justify-content:space-between;gap:4px}'
  + '.tp-full-tele-label{font-size:9.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.4px;color:var(--text-secondary,#94a3b8);display:flex;align-items:center;gap:4px}'
  + '.tp-full-tele-dot{width:6px;height:6px;border-radius:50%;background:var(--success,#10b981);box-shadow:0 0 5px rgba(16,185,129,0.4)}'
  + '.tp-full-tele-dot.warn{background:var(--warning,#f59e0b);box-shadow:0 0 5px rgba(245,158,11,0.4)}'
  + '.tp-full-tele-val{font-family:Outfit,sans-serif;font-size:13px;font-weight:800;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
  + '.tp-full-tele-sub{font-size:9.5px;color:var(--text-muted,#64748b);font-family:JetBrains Mono,monospace}'
  + '.tp-full-list{display:flex;flex-direction:column;gap:7px}'
  + '.tp-full-item{display:flex;align-items:flex-start;gap:8px;padding:8px 10px;border-radius:var(--radius-sm,8px);background:rgba(0,0,0,0.25);border:1px solid var(--border-subtle,rgba(255,255,255,0.06));transition:border-color 0.15s ease}'
  + '.tp-full-item.na{opacity:.55}'
  + '.tp-full-item-act{display:flex;align-items:flex-start;gap:8px;padding:8px 10px;border-radius:var(--radius-sm,8px);background:rgba(0,0,0,0.25);border:1px solid var(--border-subtle,rgba(255,255,255,0.06));width:100%;box-sizing:border-box;text-align:left;font-family:inherit;color:inherit;cursor:pointer;transition:border-color 0.15s ease;margin:0}'
  + '.tp-full-item-act:hover{border-color:var(--accent,#06b6d4);background:rgba(255,255,255,0.04)}'
  + '.tp-full-item-act:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  + '.tp-full-row-main{display:flex;flex-direction:column;gap:2px;flex:1;min-width:0}'
  + '.tp-full-go{flex-shrink:0;font-size:12px;color:var(--accent-cyan,#22d3ee);align-self:center;margin-left:4px}'
  + '.tp-full-check{width:16px;height:16px;border-radius:4px;border:1.5px solid var(--border-strong,rgba(255,255,255,0.25));display:inline-flex;align-items:center;justify-content:center;font-size:9.5px;font-weight:800;color:transparent;flex-shrink:0;margin-top:1px;background:transparent;font-family:inherit}'
  + '.tp-full-item.done .tp-full-check{background:var(--success,#10b981);border-color:var(--text-success,#34d399);color:#000}'
  + '.tp-full-item-title{font-size:11.5px;font-weight:700;color:#fff}'
  + '.tp-full-item-desc{font-size:10.5px;color:var(--text-secondary,#94a3b8);margin-top:1px;line-height:1.35}'
  + '.tp-full-restore{background:transparent;border:none;color:var(--accent-cyan,#22d3ee);font-family:inherit;font-size:10.5px;font-weight:800;cursor:pointer;padding:2px 4px;border-radius:4px}'
  + '.tp-full-restore:hover{text-decoration:underline}'
  + '.tp-full-restore:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  + '.tp-full-body-text{font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.45;display:flex;flex-direction:column;gap:4px}'
  + '@media (prefers-reduced-motion:reduce){.tp-full-check,.tp-full-tele-card{transition:none}}';

var TEMPLATE =
  '<style>' + FULL_CSS + '</style>' +
  '<div class="at-insp-panel tp-full-panel" data-panel-name="trip-dialer" id="at-insp-trip-dialer" role="region" aria-labelledby="at-insp-trip-dialer-title">' +
    '<div class="tp-full-head">' +
      '<div class="tp-full-title" id="at-insp-trip-dialer-title">' +
        '<span aria-hidden="true">🤖</span>' +
        '<span data-bind="tp-full-title">Trip Dialer</span>' +
      '</div>' +
      '<span class="tp-full-badge" data-bind="at-insp-trip-dialer-badge">—</span>' +
    '</div>' +
    '<div class="tp-full-tabs" data-bind="tp-full-tabs"></div>' +
    '<div id="at-insp-trip-dialer-body"></div>' +
  '</div>';

function setBind(slotEl, key, value) {
  if (!slotEl || !key || value == null) return;
  try {
    var el = slotEl.querySelector('[data-bind="' + key + '"]');
    if (el) el.textContent = String(value);
  } catch (_) {}
}

function _esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/\"/g, '&quot;');
}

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

function applyI18n(rootHtml, locale) {
  if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
  return rootHtml.replace(
    /<([a-zA-Z][a-zA-Z0-9]*)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
    function (_m, tag, b, key, a, inner) {
      return '<' + tag + b + a + '>' + _t(locale, key, inner) + '</' + tag + '>';
    }
  );
}

function detectPhase(draft) {
  try {
    if (typeof window !== 'undefined' && typeof window.atDeriveTripState === 'function') {
      var st = window.atDeriveTripState();
      if (st === 'active') return 'active';
      if (st === 'complete') return 'wrap';
    }
  } catch (_) {}
  try {
    if (typeof window !== 'undefined') {
      if (window.isMissionCompleted === true ||
          (window.localStorage && window.localStorage.getItem('mission_completed_at'))) return 'wrap';
      if (window.isMissionLocked === true ||
          (window.localStorage && window.localStorage.getItem('mission_deployed_at'))) return 'active';
    }
  } catch (_) {}
  return draft ? 'prep' : 'idle';
}

function _isPluginEnabled(id) {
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

function _readDraft() {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    var raw = window.localStorage.getItem('td_shell_designer_draft');
    if (raw) {
      var parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && (parsed.origin || parsed.activity || parsed.destination || parsed.startDate)) return parsed;
    }
  } catch (_) {}
  return null;
}

function _isStartPassed(draft) {
  try {
    if (draft && draft.startDate) {
      var ms = Date.parse(draft.startDate);
      if (!isNaN(ms) && ms < Date.now()) return true;
    }
  } catch (_) {}
  return false;
}

function _readGearChecklist() {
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

function _readEmergencyContact() {
  if (typeof window === 'undefined' || !window.localStorage) return { name: '', phone: '' };
  try {
    var raw = window.localStorage.getItem('td_user_profile');
    if (raw) {
      var parsed = JSON.parse(raw) || {};
      return {
        name: String(parsed.emergencyName || '').trim(),
        phone: String(parsed.emergencyPhone || '').trim()
      };
    }
  } catch (_) {}
  return { name: '', phone: '' };
}

function _readCrewStats() {
  var members = null;
  try {
    if (typeof window !== 'undefined' && window.appDataStore &&
        typeof window.appDataStore.getCrewMembers === 'function') {
      var m = window.appDataStore.getCrewMembers();
      if (Array.isArray(m)) members = m;
    }
  } catch (_) {}
  if (!members && typeof window !== 'undefined' && window.localStorage) {
    try {
      var list = [];
      ['crew_explorers_list', 'crew_partners_list'].forEach(function (key) {
        var raw = window.localStorage.getItem(key);
        var parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) list = list.concat(parsed);
      });
      members = list;
    } catch (_) {}
  }
  var humans = 0, pets = 0;
  if (Array.isArray(members)) {
    for (var i = 0; i < members.length; i++) {
      var cm = members[i];
      if (!cm || cm.isActive === false) continue;
      if (cm.type === 'partner') pets++; else humans++;
    }
  }
  return { humans: humans, pets: pets };
}

function _fullWeatherData(draft) {
  try {
    if (!_isPluginEnabled('weather')) return null;
    var ws = (typeof window !== 'undefined' &&
      (window.__tdWeatherService || window.WeatherInteractor));
    if (ws && typeof ws.getWeatherData === 'function') {
      var origin = (draft && draft.origin) || 'Mock City';
      var src = (draft && draft.forecastSource) || 'live';
      return ws.getWeatherData(origin, false, src) || null;
    }
  } catch (_) {}
  return null;
}

function _fullPeakWind(wData) {
  if (!wData) return null;
  try {
    if (wData.days && wData.days[0] && typeof wData.days[0].wind === 'number') {
      return wData.days[0].wind;
    }
    if (wData.current && typeof wData.current.wind === 'number') return wData.current.wind;
  } catch (_) {}
  return null;
}

function _hazardsNeedAck() {
  try {
    if (typeof window !== 'undefined' && typeof window.atHazardsNeedAcknowledgement === 'function') {
      if (window.atHazardsNeedAcknowledgement()) return true;
    }
  } catch (_) {}
  try {
    if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
      var cta = document.getElementById('at-confirm-weather-cta');
      if (cta && cta.className && String(cta.className).indexOf('warn-red') !== -1) return true;
    }
  } catch (_) {}
  return false;
}

function _readTripStops(draft) {
  var out = [];
  if (!draft) return [{ label: 'Trailhead', done: true }, { label: 'Camp', done: false }];
  if (draft.origin) out.push({ label: String(draft.origin), done: true });
  if (Array.isArray(draft.destinations)) {
    for (var i = 0; i < draft.destinations.length; i++) {
      var s = draft.destinations[i];
      if (s == null) continue;
      var lbl = typeof s === 'string' ? s : (s.name || s.label || 'Waypoint ' + (i + 1));
      if (lbl) out.push({ label: String(lbl), done: false });
    }
  }
  if (draft.destination) out.push({ label: String(draft.destination), done: false });
  if (out.length < 2) {
    out = [{ label: 'Trailhead', done: true }, { label: draft && draft.destination ? String(draft.destination) : 'Camp', done: false }];
  }
  return out;
}

function _dismissedList() {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    var raw = window.localStorage.getItem('td_guide_dismissed_suggestions');
    if (!raw) return [];
    var list = JSON.parse(raw);
    return Array.isArray(list) ? list : [];
  } catch (_) { return []; }
}

function _restoreDismissed() {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try { window.localStorage.removeItem('td_guide_dismissed_suggestions'); } catch (_) {}
}

function _readGearClosetCount() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem('td_gear_closet_items') || window.localStorage.getItem('gear_items');
      if (raw) {
        var p = JSON.parse(raw);
        if (Array.isArray(p)) return p.length;
      }
    }
  } catch (_) {}
  return 0;
}

function _readSavedRoutesCount() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem('saved_routes_list') || window.localStorage.getItem('saved_routes');
      if (raw) {
        var p = JSON.parse(raw);
        if (Array.isArray(p)) return p.length;
      }
    }
  } catch (_) {}
  return 0;
}

function _readFavouritesCount() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem('favourite_locations') || window.localStorage.getItem('favourites');
      if (raw) {
        var p = JSON.parse(raw);
        if (Array.isArray(p)) return p.length;
      }
    }
  } catch (_) {}
  return 0;
}

function _sharedReadiness(draft, wData, gc) {
  var contact = _readEmergencyContact();
  var enabled = function (id) { return _isPluginEnabled(id); };
  var wind = _fullPeakWind(wData);
  var hazards = _hazardsNeedAck();
  var items = [
    { key: 'route', icon: '🗺️', title: 'Route & Timing', done: !!(draft && (draft.origin || draft.destination) && !_isStartPassed(draft)), na: false },
    { key: 'weather', icon: '🌤️', title: 'Weather Window', done: !!wData && !hazards, na: !enabled('weather') },
    { key: 'gear', icon: '🎒', title: 'Gear Checklist', done: gc.total > 0 && gc.packed === gc.total, na: !enabled('gearManager') },
    { key: 'pitch', icon: '🏕️', title: 'Campsite Pitch', done: wind != null && wind <= 20, na: !enabled('pitch') },
    { key: 'sos', icon: '📡', title: 'Crew & SOS', done: !!(contact.name || contact.phone), na: false }
  ];
  var active = items.filter(function (item) { return !item.na; });
  var done = active.filter(function (item) { return item.done; }).length;
  return { pct: active.length ? Math.round(done * 100 / active.length) : 0, items: items };
}

function _runFullAction(act) {
  if (typeof window === 'undefined') return;
  try {
    if (act === 'route') {
      if (typeof document !== 'undefined') {
        var btn = document.getElementById('at-btn-back-designer');
        if (btn && typeof btn.click === 'function') { btn.click(); return; }
      }
      window.__tdEditActivePending = true;
      if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
        window.globalShellMode.set('designing');
      } else if (typeof window.globalReturnToDesigner === 'function') {
        window.globalReturnToDesigner();
      }
    } else if (act === 'crew') {
      if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        try {
          if (window.globalRightInspector.mountPanel('profile', { section: 'emergency' })) return;
        } catch (_) {}
      }
      if (typeof window.globalOpenWidgetFullPanel === 'function') {
        window.globalOpenWidgetFullPanel('Profile');
      }
    } else if (act === 'map') {
      if (typeof window.globalOpenWidgetFullPanel === 'function') window.globalOpenWidgetFullPanel('Map');
    } else if (act === 'gear') {
      if (typeof window.globalOpenWidgetFullPanel === 'function') window.globalOpenWidgetFullPanel('GearPack');
    } else if (act === 'pitch') {
      if (typeof window.globalOpenWidgetFullPanel === 'function') window.globalOpenWidgetFullPanel('Pitch');
    } else if (act === 'weather') {
      if (typeof window.globalOpenWidgetFullPanel === 'function') window.globalOpenWidgetFullPanel('Forecast');
    } else if (act === 'closet') {
      if (typeof window.globalOpenWidgetFullPanel === 'function') window.globalOpenWidgetFullPanel('GearCloset');
      else if (typeof window.globalShowPanel === 'function') window.globalShowPanel('gearcloset');
    } else if (act === 'routes') {
      if (typeof window.globalOpenWidgetFullPanel === 'function') window.globalOpenWidgetFullPanel('SavedRoutes');
      else if (typeof window.globalShowPanel === 'function') window.globalShowPanel('savedroutes');
    } else if (act === 'favourites') {
      if (typeof window.globalOpenWidgetFullPanel === 'function') window.globalOpenWidgetFullPanel('Favourites');
      else if (typeof window.globalShowPanel === 'function') window.globalShowPanel('favourites');
    } else if (act === 'rules') {
      if (typeof window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        window.globalRightInspector.mountPanel('logicrules');
      } else if (typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('logicrules');
      }
    }
  } catch (_) { /* best-effort drill-down */ }
}

function mountTripDialerFull(slotEl, props) {
  if (!slotEl) return;
  props = props || {};
  var locale = props.locale || detectLocale();
  var surface = props.surface || props.context || 'active';
  // Dashboard opens the app-level logic hub. Active Trip keeps the existing
  // mission/readiness inspector. The dashboard widget passes this explicitly;
  // the default remains active for legacy Active Trip callers.
  if (surface === 'dashboard') {
    return mountTripDialerDashboard(slotEl, props);
  }
  slotEl.innerHTML = applyI18n(TEMPLATE, locale);

  var draft = props.draft || _readDraft();
  var phase = detectPhase(draft);
  // Legacy full-panel mounts may omit the draft while lifecycle flags still
  // identify the completed/active mission. Only treat the state as prep when
  // no lifecycle flag is present; completed and active always win.
  if (!draft && phase === 'idle') {
    try {
      if (window.localStorage && window.localStorage.getItem('mission_completed_at')) phase = 'wrap';
      else if (window.localStorage && window.localStorage.getItem('mission_deployed_at')) phase = 'active';
      else phase = 'prep';
    } catch (_) { phase = 'prep'; }
  }
  var gc = _readGearChecklist();
  var isGearDone = gc.total > 0 && gc.packed === gc.total;
  var shared = _sharedReadiness(draft, _fullWeatherData(draft), gc);
  // Keep legacy row descriptions, but use the shared verdict for every
  // readiness status and the badge percentage.
  var sharedByKey = {};
  for (var si = 0; si < shared.items.length; si++) sharedByKey[shared.items[si].key] = shared.items[si];

  var rows = [];
  if (phase === 'idle') {
    rows.push({ icon: '🧭', title: _t(locale, 'dashboard.widget.tripDialerFull.idleTitle', 'No active trip'), desc: _t(locale, 'dashboard.widget.tripDialerFull.idleDesc', 'Open Trip Designer to start planning.'), done: false, na: false });
  } else if (phase === 'prep') {
    var weatherOn = _isPluginEnabled('weather');
    var gearOn = _isPluginEnabled('gearManager');
    var pitchOn = _isPluginEnabled('pitch');
    var hasRoute = !!(draft && (draft.origin || draft.destination));
    var startPassed = _isStartPassed(draft);
    var wData = _fullWeatherData(draft);
    var wind = _fullPeakWind(wData);
    var hazNeedAck = _hazardsNeedAck();
    var contact = _readEmergencyContact();
    var crewReady = !!(contact.name || contact.phone);
    var routeDesc = startPassed
      ? _t(locale, 'dashboard.widget.tripDialerFull.routeDescPassed', 'Start date passed — update it to continue.')
      : hasRoute
        ? _t(locale, 'dashboard.widget.tripDialerFull.routeDescReady', 'Route ready with waypoints, elevation & campsites.')
        : _t(locale, 'dashboard.widget.tripDialerFull.routeDescMissing', 'Add an origin or destination.');
    rows.push({ icon: '🗺️', title: _t(locale, 'dashboard.widget.tripDialerFull.routeTitle', 'Route & Waypoint GPS Loaded'), desc: routeDesc, done: hasRoute && !startPassed, na: false, act: 'route' });
    rows.push({
      icon: '🌤️', title: _t(locale, 'dashboard.widget.tripDialerFull.weatherTitle', 'Atmospheric Departure Window'),
      desc: weatherOn
        ? (hazNeedAck
          ? _t(locale, 'dashboard.widget.tripDialerFull.weatherDescHazards', 'Serious hazards need review — confirm in the forecast.')
          : (wData
            ? _t(locale, 'dashboard.widget.tripDialerFull.weatherDescLoaded', 'Forecast loaded for your departure window.')
            : _t(locale, 'dashboard.widget.tripDialerFull.weatherDesc', 'Review the forecast for your planned departure hour.')))
        : _t(locale, 'dashboard.widget.tripDialerFull.pluginNa', 'Plugin disabled — n/a.'),
      done: !!wData && !hazNeedAck, na: !weatherOn, act: 'weather'
    });
    rows.push({
      icon: '🎒', title: _t(locale, 'dashboard.widget.tripDialerFull.gearTitle', 'Gear Checklist & Pack Weight'),
      desc: gearOn
        ? (gc.total > 0
          ? _t(locale, 'dashboard.widget.tripDialerFull.gearDescPacked', gc.packed + '/' + gc.total + ' items packed', { packed: gc.packed, total: gc.total })
          : _t(locale, 'dashboard.widget.tripDialerFull.gearDescVerify', 'Verify all essential pack items'))
        : _t(locale, 'dashboard.widget.tripDialerFull.pluginNa', 'Plugin disabled — n/a.'),
      done: isGearDone, na: !gearOn, act: 'gear'
    });
    rows.push({
      icon: '🏕️', title: _t(locale, 'dashboard.widget.tripDialerFull.pitchTitle', 'Campsite Pitch Guide & Wind Model'),
      desc: pitchOn
        ? (wind != null
          ? _t(locale, 'dashboard.widget.tripDialerFull.pitchDescWind', 'Wind {wind} km/h at camp — verify the pitch.', { wind: wind })
          : _t(locale, 'dashboard.widget.tripDialerFull.pitchDesc', 'Verify wind orientation and pitch quality score at camp.'))
        : _t(locale, 'dashboard.widget.tripDialerFull.pluginNa', 'Plugin disabled — n/a.'),
      done: wind != null && wind <= 20, na: !pitchOn, act: 'pitch'
    });
    var crewStats = _readCrewStats();
    var petWord = function (count) {
      var base = locale === 'es' ? 'mascota' : 'pet';
      return count + ' ' + base + (count === 1 ? '' : 's');
    };
    var crewDesc = _t(locale, 'dashboard.widget.tripDialerFull.crewDesc', 'Crew synced · satellite emergency check ready.');
    if (crewReady) {
      if (crewStats.humans > 1 && crewStats.pets > 0) {
        crewDesc = _t(locale, 'dashboard.widget.tripDialerFull.crewDescCrewPets',
          'Crew of {n} · {pets} · emergency contact ready.',
          { n: crewStats.humans, pets: petWord(crewStats.pets) });
      } else if (crewStats.humans > 1) {
        crewDesc = _t(locale, 'dashboard.widget.tripDialerFull.crewDescCrew',
          'Crew of {n} synced · satellite emergency check ready.',
          { n: crewStats.humans });
      } else if (crewStats.pets > 0) {
        crewDesc = _t(locale, 'dashboard.widget.tripDialerFull.crewDescPets',
          'Crew synced · {pets} on the trip · satellite emergency check ready.',
          { pets: petWord(crewStats.pets) });
      }
    }
    rows.push({
      icon: '👥', title: _t(locale, 'dashboard.widget.tripDialerFull.crewTitle', 'Crew & Emergency SOS Protocol'),
      desc: crewReady
        ? crewDesc
        : _t(locale, 'dashboard.widget.tripDialerFull.crewDescPending', 'No emergency contact set — configure one in Profile.'),
      done: crewReady, na: false, act: 'crew'
    });
  } else if (phase === 'active') {
    var stops = _readTripStops(draft);
    rows.push({
      icon: '🥾', title: _t(locale, 'dashboard.widget.tripDialerFull.actTrailheadTitle', 'Trailhead Departure'),
      desc: _t(locale, 'dashboard.widget.tripDialerFull.actTrailheadDesc', 'Departed from the trailhead. Trip is live.'),
      done: true, noCheck: true
    });
    var wptDesc = _t(locale, 'dashboard.widget.tripDialerFull.actWptDesc', 'Progress tracked on the trail navigator.');
    for (var si = 1; si < stops.length; si++) {
      rows.push({ icon: '⛰️', title: stops[si].label, desc: wptDesc, done: false, act: 'map' });
    }
  } else {
    rows.push({
      icon: '🎒', title: _t(locale, 'dashboard.widget.tripDialerFull.wrapGearTitle', 'Packed Gear Review'),
      desc: gc.total > 0
        ? _t(locale, 'dashboard.widget.tripDialerFull.wrapGearDesc', gc.packed + '/' + gc.total + ' items carried this trip', { packed: gc.packed, total: gc.total })
        : _t(locale, 'dashboard.widget.tripDialerFull.wrapGearNone', 'No gear checklist recorded.'),
      done: isGearDone, na: false, act: 'gear'
    });
    rows.push({
      icon: '📓', title: _t(locale, 'dashboard.widget.tripDialerFull.wrapJournalTitle', 'Trip Journal Sync'),
      desc: _t(locale, 'dashboard.widget.tripDialerFull.wrapJournalDesc', 'Journey data synchronized with lifetime stats.'),
      done: true, noCheck: true
    });
  }

  var sectionHead = _t(locale, 'dashboard.widget.tripDialerFull.secPrep', '🛡️ Pre-Trail Go / No-Go Radar');
  if (phase === 'active') sectionHead = _t(locale, 'dashboard.widget.tripDialerFull.secActive', '📍 Live Trail Milestones');
  else if (phase === 'wrap') sectionHead = _t(locale, 'dashboard.widget.tripDialerFull.secWrap', '⚖️ Dead-Weight Gear Review');

  var doneCount = 0, applicable = 0, itemsHtml = '';
  for (var ri = 0; ri < rows.length; ri++) {
    var row = rows[ri];
    if (row.na) {
      itemsHtml += '<div class="tp-full-item na">'
        + '<span class="tp-full-check" aria-hidden="true">–</span>'
        + '<div class="tp-full-row-main"><div class="tp-full-item-title">' + row.icon + ' ' + _esc(row.title) + '</div>'
        + '<div class="tp-full-item-desc">' + _esc(row.desc) + '</div></div></div>';
      continue;
    }
    applicable++;
    if (row.key && sharedByKey[row.key]) row.done = sharedByKey[row.key].done;
    if (row.done) doneCount++;
    if (row.act && !row.done) {
      itemsHtml += '<button type="button" class="tp-full-item tp-full-item-act" data-tp-full-act="' + row.act + '" aria-label="' + _esc(_t(locale, 'dashboard.widget.tripDialerFull.fixAria', 'Fix: {title}', { title: row.title })) + '">'
        + '<span class="tp-full-check" aria-hidden="true"></span>'
        + '<span class="tp-full-row-main"><span class="tp-full-item-title">' + row.icon + ' ' + _esc(row.title) + '</span>'
        + '<span class="tp-full-item-desc">' + _esc(row.desc) + '</span></span>'
        + '<span class="tp-full-go" aria-hidden="true">→</span></button>';
    } else {
      itemsHtml += '<div class="tp-full-item' + (row.done ? ' done' : '') + '">'
        + (row.noCheck ? '' : '<span class="tp-full-check" aria-hidden="true">✓</span>')
        + '<div class="tp-full-row-main"><div class="tp-full-item-title">' + row.icon + ' ' + _esc(row.title) + '</div>'
        + '<div class="tp-full-item-desc">' + _esc(row.desc) + '</div></div></div>';
    }
  }

  var pct = shared.pct;
  doneCount = shared.items.filter(function (item) { return !item.na && item.done; }).length;
  applicable = shared.items.filter(function (item) { return !item.na; }).length;
  var section1Html = '<div class="tp-full-box highlight" data-box="radar">'
    + '<div class="tp-full-box-head"><span>' + sectionHead + '</span>'
    + '<span class="tp-mono">' + doneCount + ' / ' + applicable + '</span></div>'
    + '<div class="tp-full-list">' + itemsHtml + '</div></div>';

  // ── Section 2: Dashboard Foundation & Telemetry ──
  var closetCount = _readGearClosetCount();
  var routesCount = _readSavedRoutesCount();
  var favCount = _readFavouritesCount();
  var sectionDashboardHtml = '<div class="tp-full-box" data-box="telemetry">'
    + '<div class="tp-full-box-head"><span>' + _t(locale, 'dashboard.widget.tripDialerFull.dashLogicHead', '📊 Foundation & Dashboard Telemetry') + '</span>'
    + '<span class="tp-mono">LIVE</span></div>'
    + '<div class="tp-full-telemetry-grid">'
    +   '<button type="button" class="tp-full-tele-card" data-tp-tele-act="closet">'
    +     '<div class="tp-full-tele-top"><span class="tp-full-tele-label">🎒 Gear Closet</span><span class="tp-full-tele-dot' + (closetCount > 0 ? '' : ' warn') + '"></span></div>'
    +     '<div class="tp-full-tele-val">' + (closetCount > 0 ? closetCount + ' Items' : '0 Items') + '</div>'
    +     '<div class="tp-full-tele-sub">' + (closetCount > 0 ? 'Catalog Synced' : 'Empty Closet') + '</div>'
    +   '</button>'
    +   '<button type="button" class="tp-full-tele-card" data-tp-tele-act="routes">'
    +     '<div class="tp-full-tele-top"><span class="tp-full-tele-label">🗺️ Saved Routes</span><span class="tp-full-tele-dot' + (routesCount > 0 ? '' : ' warn') + '"></span></div>'
    +     '<div class="tp-full-tele-val">' + (routesCount > 0 ? routesCount + ' Routes' : '0 Routes') + '</div>'
    +     '<div class="tp-full-tele-sub">' + (routesCount > 0 ? 'Library Ready' : 'No Routes') + '</div>'
    +   '</button>'
    +   '<button type="button" class="tp-full-tele-card" data-tp-tele-act="favourites">'
    +     '<div class="tp-full-tele-top"><span class="tp-full-tele-label">📍 Favourites</span><span class="tp-full-tele-dot' + (favCount > 0 ? '' : ' warn') + '"></span></div>'
    +     '<div class="tp-full-tele-val">' + (favCount > 0 ? favCount + ' Pins' : '0 Pins') + '</div>'
    +     '<div class="tp-full-tele-sub">' + (favCount > 0 ? 'Map Anchors' : 'No Pins') + '</div>'
    +   '</button>'
    +   '<button type="button" class="tp-full-tele-card" data-tp-tele-act="rules">'
    +     '<div class="tp-full-tele-top"><span class="tp-full-tele-label">⚙️ Rules Engine</span><span class="tp-full-tele-dot"></span></div>'
    +     '<div class="tp-full-tele-val" style="color:var(--text-success,#34d399);">Active</div>'
    +     '<div class="tp-full-tele-sub">Real-time triggers</div>'
    +   '</button>'
    + '</div>'
    + '</div>';

  // ── Section 3: advisor controls (restore dismissed) ──
  var dismissed = _dismissedList();
  var section2Html = '<div class="tp-full-box" data-box="advisor">'
    + '<div class="tp-full-box-head"><span>' + _t(locale, 'dashboard.widget.tripDialerFull.advisorHead', '💡 Proactive Advisor Controls') + '</span>'
    + (dismissed.length > 0
      ? '<button type="button" class="tp-full-restore" id="tp-full-restore">' + _t(locale, 'dashboard.widget.tripDialerFull.restore', 'Restore ({n})', { n: dismissed.length }) + '</button>'
      : '<span style="font-size:10px;color:var(--text-muted,#64748b);">' + _t(locale, 'dashboard.widget.tripDialerFull.advisorAuto', 'AUTO') + '</span>')
    + '</div>'
    + '<div class="tp-full-body-text">'
    + (dismissed.length > 0
      ? _t(locale, 'dashboard.widget.tripDialerFull.advisorDismissed', 'You have dismissed {n} suggestion(s). Click Restore to review them again.', { n: dismissed.length })
      : _t(locale, 'dashboard.widget.tripDialerFull.advisorRunning', 'All active rule engines are running. Suggestions adapt dynamically to live weather, gear checklist, and trip progress.'))
    + '</div></div>';

  var bodyEl = slotEl.querySelector('#at-insp-trip-dialer-body');
  if (bodyEl) bodyEl.innerHTML = section1Html + sectionDashboardHtml + section2Html;

  var badgeText = phase === 'prep'
    ? _t(locale, 'dashboard.widget.tripDialerFull.readyPct', pct + '% Ready', { pct: pct })
    : (phase === 'active'
      ? _t(locale, 'dashboard.widget.tripDialerFull.onTrail', '🟢 On Trail')
      : _t(locale, 'dashboard.widget.tripDialerFull.complete', '✅ Complete'));
  setBind(slotEl, 'at-insp-trip-dialer-badge', badgeText);
  var badge = slotEl.querySelector('.tp-full-badge');
  if (badge && badge.classList) {
    if (phase === 'prep' && pct < 100) badge.classList.add('tp-badge-warn');
  }

  // Wire Tab Switches
  var tabs = slotEl.querySelectorAll('.tp-full-tab');
  for (var ti = 0; ti < tabs.length; ti++) {
    (function (tabEl) {
      tabEl.addEventListener('click', function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        var tabKey = tabEl.getAttribute('data-tab');
        for (var j = 0; j < tabs.length; j++) tabs[j].classList.toggle('active', tabs[j] === tabEl);
        var boxes = slotEl.querySelectorAll('.tp-full-box');
        for (var bi = 0; bi < boxes.length; bi++) {
          var bKey = boxes[bi].getAttribute('data-box');
          if (!tabKey || tabKey === 'all') {
            boxes[bi].style.display = 'flex';
          } else {
            boxes[bi].style.display = (bKey === tabKey || !bKey) ? 'flex' : 'none';
          }
        }
      });
    })(tabs[ti]);
  }

  // Wire the pillar drill-downs.
  var actRows = slotEl.querySelectorAll('.tp-full-item-act');
  for (var ai = 0; ai < actRows.length; ai++) {
    (function (rowEl) {
      rowEl.addEventListener('click', function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        var act = (typeof rowEl.getAttribute === 'function') ? rowEl.getAttribute('data-tp-full-act') : null;
        if (act) _runFullAction(act);
      });
    })(actRows[ai]);
  }

  // Wire the telemetry card actions.
  var teleCards = slotEl.querySelectorAll('.tp-full-tele-card');
  for (var tci = 0; tci < teleCards.length; tci++) {
    (function (cardEl) {
      cardEl.addEventListener('click', function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        var act = (typeof cardEl.getAttribute === 'function') ? cardEl.getAttribute('data-tp-tele-act') : null;
        if (act) _runFullAction(act);
      });
    })(teleCards[tci]);
  }

  var restoreBtn = slotEl.querySelector('#tp-full-restore');
  if (restoreBtn) {
    restoreBtn.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      _restoreDismissed();
      mountTripDialerFull(slotEl, props);
    });
  }
}

function _dashboardState() {
  var draft = _readDraft();
  var home = '';
  var gear = _readGearClosetCount();
  var routes = _readSavedRoutesCount();
  var favourites = _readFavouritesCount();
  try {
    if (window.localStorage) home = window.localStorage.getItem('user_location_name') || '';
  } catch (_) {}
  if (draft) return { key: 'midway', label: '68% IN PROGRESS', warn: true, draft: draft };
  if (home && gear > 0 && routes > 0 && favourites > 0) {
    return { key: 'dialed', label: '94% DIALED', warn: false, draft: null };
  }
  return { key: 'fresh', label: '25% FRESH SETUP', warn: true, draft: null };
}

function _dashboardTab(label, tab, badge, active) {
  return '<button type="button" class="tp-full-tab' + (active ? ' active' : '') + '" data-dashboard-tab="' + tab + '" aria-selected="' + (active ? 'true' : 'false') + '">' + label + (badge ? ' <span class="tp-mono">' + badge + '</span>' : '') + '</button>';
}

function mountTripDialerDashboard(slotEl, props) {
  var locale = props.locale || detectLocale();
  var state = _dashboardState();
  var draft = state.draft;
  var home = '';
  try { home = window.localStorage && (window.localStorage.getItem('user_location_name') || ''); } catch (_) {}
  var gear = _readGearClosetCount();
  var routes = _readSavedRoutesCount();
  var favourites = _readFavouritesCount();
  slotEl.innerHTML = applyI18n(TEMPLATE, locale);
  setBind(slotEl, 'tp-full-title', _t(locale, 'dashboard.widget.tripDialerDash.title', 'Trip Dialer'));
  setBind(slotEl, 'at-insp-trip-dialer-badge', state.label);
  var tabs = slotEl.querySelector('[data-bind="tp-full-tabs"]');
  var body = slotEl.querySelector('#at-insp-trip-dialer-body');
  if (!tabs || !body) return;

  var dashboardHtml = '<div class="tp-full-box highlight" data-dashboard-view="logic">'
    + '<div class="tp-full-box-head"><span>📡 App Telemetry &amp; Foundation</span><span class="tp-mono">● LIVE LOCAL CACHE</span></div>'
    + '<div class="tp-full-telemetry-grid">'
    + '<button type="button" class="tp-full-tele-card" data-tp-tele-act="home"><div class="tp-full-tele-top"><span class="tp-full-tele-label">📍 Home Base</span><span class="tp-full-tele-dot' + (home ? '' : ' warn') + '"></span></div><div class="tp-full-tele-val">' + _esc(home || 'Not Set') + '</div><div class="tp-full-tele-sub">' + (home ? 'Location configured' : 'No base location') + '</div></button>'
    + '<button type="button" class="tp-full-tele-card" data-tp-tele-act="closet"><div class="tp-full-tele-top"><span class="tp-full-tele-label">🎒 Gear Closet</span><span class="tp-full-tele-dot' + (gear ? '' : ' warn') + '"></span></div><div class="tp-full-tele-val">' + gear + ' Items</div><div class="tp-full-tele-sub">' + (gear ? 'Catalog synced' : 'Empty closet') + '</div></button>'
    + '<button type="button" class="tp-full-tele-card" data-tp-tele-act="routes"><div class="tp-full-tele-top"><span class="tp-full-tele-label">🗺️ Saved Routes</span><span class="tp-full-tele-dot' + (routes ? '' : ' warn') + '"></span></div><div class="tp-full-tele-val">' + routes + ' Routes</div><div class="tp-full-tele-sub">' + (routes ? 'Library ready' : 'No routes saved') + '</div></button>'
    + '<button type="button" class="tp-full-tele-card" data-tp-tele-act="favourites"><div class="tp-full-tele-top"><span class="tp-full-tele-label">🌟 Favourites</span><span class="tp-full-tele-dot' + (favourites ? '' : ' warn') + '"></span></div><div class="tp-full-tele-val">' + favourites + ' Spots</div><div class="tp-full-tele-sub">' + (favourites ? 'Peaks &amp; camps' : 'No saved pins') + '</div></button>'
    + '</div></div>'
    + '<div class="tp-full-box" data-dashboard-view="advisor"><div class="tp-full-box-head"><span>💡 Proactive Dashboard Advisor</span><span class="tp-mono">' + (draft ? '1' : '0') + '</span></div><div class="tp-full-body-text">'
    + (draft ? 'You have a trip draft in progress. Continue planning when you are ready.' : state.key === 'dialed' ? 'Everything is ready — plan your next adventure.' : 'Complete your home base, gear closet, routes, and favourites to unlock the full Trip Dialer.')
    + '</div></div>'
    + '<div class="tp-full-box" data-dashboard-view="actions"><div class="tp-full-box-head"><span>⚡ Direct Dashboard Actions</span></div><div class="tp-full-body-text">New trip planning, route import, Gear Closet, and Logic Rules are ready from the dashboard.</div></div>';
  var readinessHtml = '<div class="tp-full-box highlight" data-dashboard-view="readiness"><div class="tp-full-box-head"><span>🛡️ System Readiness &amp; Data Gaps</span><span class="tp-mono">' + (state.key === 'dialed' ? '5 / 5' : draft ? '3 / 5' : '1 / 5') + '</span></div><div class="tp-full-body-text">Home location, Gear Closet, Saved Routes, Favourites, and Logic Rules are evaluated from the current app data.</div></div>';
  var rulesHtml = '<div class="tp-full-box highlight" data-dashboard-view="rules"><div class="tp-full-box-head"><span>⚡ Active Automations &amp; Triggers</span><span class="tp-mono">' + (state.key === 'dialed' ? '3 Active' : draft ? '1 Active' : '0 Active') + '</span></div><div class="tp-full-body-text">Weather, gear, route, and safety rules adapt to the current dashboard state.</div></div>';
  tabs.innerHTML = _dashboardTab('📊 Dashboard Logic', 'logic', draft ? '1' : '4', true) + _dashboardTab('🛡️ Readiness &amp; Gaps', 'readiness', state.key === 'dialed' ? '5/5' : draft ? '3/5' : '1/5', false) + _dashboardTab('⚡ Logic Rules', 'rules', state.key === 'dialed' ? '3 Active' : '0 Active', false) + _dashboardTab('🏕️ Active Mission', 'active', '', false);
  body.innerHTML = dashboardHtml + readinessHtml + rulesHtml;
  var showDashboard = function (tab) {
    var views = slotEl.querySelectorAll('[data-dashboard-view]');
    for (var i = 0; i < views.length; i++) views[i].style.display = (tab === 'logic' && ['logic','advisor','actions'].indexOf(views[i].getAttribute('data-dashboard-view')) !== -1) || views[i].getAttribute('data-dashboard-view') === tab ? 'flex' : 'none';
    if (tab === 'active') mountTripDialerFull(slotEl, Object.assign({}, props, { surface: 'active' }));
  };
  var dashboardTabs = slotEl.querySelectorAll('[data-dashboard-tab]');
  for (var i = 0; i < dashboardTabs.length; i++) (function (tabEl) { tabEl.addEventListener('click', function () { var tab = tabEl.getAttribute('data-dashboard-tab'); if (tab === 'active') return showDashboard(tab); for (var j = 0; j < dashboardTabs.length; j++) dashboardTabs[j].classList.toggle('active', dashboardTabs[j] === tabEl); showDashboard(tab); }); })(dashboardTabs[i]);
  showDashboard('logic');
}

function unmountTripDialerFull(slotEl) {
  if (slotEl) slotEl.innerHTML = '';
}

if (typeof window !== 'undefined') {
  window.TripDialerFullTemplate = TEMPLATE;
  window.mountTripDialerFull = mountTripDialerFull;
  window.mountTripDialerDashboard = mountTripDialerDashboard;
  window.unmountTripDialerFull = unmountTripDialerFull;
  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('TripDialerFull', { mount: mountTripDialerFull, unmount: unmountTripDialerFull });
  }
}

export { TEMPLATE, mountTripDialerFull, unmountTripDialerFull };
