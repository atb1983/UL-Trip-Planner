/**
 * TripDialerFullWidget.mjs — Extended Mission Navigator & Readiness Inspector.
 * ==============================================================================
 *
 * Rich right-inspector panel for the Trip Guide widget (audited 2026-08-23).
 * Contract (spec §11 — the FULL panel is the READ-ONLY breakdown + drill-down
 * hub; the compact widget owns the interactive suggestion carousel/actions):
 *   1. Phase-aware readiness breakdown:
 *        prep   → 5-Pillar Go / No-Go radar, computed from the SAME data
 *                 seams as TripDialerWidget.buildReadiness (route + weather +
 *                 gear + pitch + crew) so the badge % can never disagree
 *                 with the compact widget's readiness pill.
 *        active → Live waypoint milestones from the real draft stops
 *                 (origin → destinations[] → destination).
 *        wrap   → Data-only debrief rows (packed gear + journal sync).
 *   2. Actionable pillar rows — every UNDONE pillar is a real <button> that
 *      drills into the surface that resolves it (Trip Designer / Forecast /
 *      GearPack / Pitch / Profile→Emergency / Map). No dead checkboxes:
 *      status is rendered as a static ✓/○/– marker, never a fake toggle.
 *   3. Proactive Advisor Controls — dismissed-suggestion count + Restore.
 *
 * Canonical rules:
 *   - Design tokens only; shared panel chrome owned by the shell.
 *   - No inline onclick — every control wires via addEventListener.
 *   - i18n via flat-key window.i18nDict / window.globalT (EN + ES), plain
 *     text values with {var} interpolation — no HTML in the dict.
 *   - Plugin gating via globalIsPluginEnabled; no fabricated facts or demo
 *     permit numbers (the old hardcoded JMT/inReach logistics are gone).
 */

'use strict';

var FULL_CSS = ''
  + '.tp-full-panel{display:flex;flex-direction:column;gap:14px;padding:16px 18px;font-family:Inter,sans-serif;color:var(--text-primary,#f8fafc)}'
  + '.tp-full-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:12px;border-bottom:1px solid var(--border-medium,rgba(255,255,255,0.14))}'
  + '.tp-full-title{font-family:Outfit,sans-serif;font-size:16px;font-weight:850;color:#fff;display:flex;align-items:center;gap:8px}'
  + '.tp-full-badge{font-family:Outfit,sans-serif;font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;padding:3px 9px;border-radius:99px;background:rgba(16,185,129,0.14);border:1px solid rgba(16,185,129,0.35);color:var(--text-success,#34d399)}'
  + '.tp-full-badge.tp-badge-warn{background:rgba(245,158,11,0.14);border-color:rgba(245,158,11,0.35);color:var(--text-warning,#fbbf24)}'
  + '.tp-full-box{background:rgba(255,255,255,0.025);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));border-radius:var(--radius-md,14px);padding:13px 15px}'
  + '.tp-full-box-head{font-family:Outfit,sans-serif;font-size:11.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.8px;color:var(--text-accent,#22d3ee);margin-bottom:10px;display:flex;align-items:center;justify-content:space-between;gap:8px}'
  + '.tp-full-box-head .tp-mono{font-family:JetBrains Mono,monospace;font-size:10px;color:var(--text-accent,#22d3ee);letter-spacing:0}'
  + '.tp-full-list{display:flex;flex-direction:column;gap:8px}'
  + '.tp-full-item{display:flex;align-items:flex-start;gap:9px;padding:9px 11px;border-radius:var(--radius-sm,8px);background:rgba(0,0,0,0.25);border:1px solid var(--border-subtle,rgba(255,255,255,0.06));transition:border-color 0.15s ease}'
  + '.tp-full-item.na{opacity:.55}'
  // Actionable pillar rows (spec §11): real buttons that drill into the
  // surface resolving the pillar — never a dead checkbox.
  + '.tp-full-item-act{display:flex;align-items:flex-start;gap:9px;padding:9px 11px;border-radius:var(--radius-sm,8px);background:rgba(0,0,0,0.25);border:1px solid var(--border-subtle,rgba(255,255,255,0.06));width:100%;box-sizing:border-box;text-align:left;font-family:inherit;color:inherit;cursor:pointer;transition:border-color 0.15s ease;margin:0}'
  + '.tp-full-item-act:hover{border-color:var(--accent,#06b6d4)}'
  + '.tp-full-item-act:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  + '.tp-full-row-main{display:flex;flex-direction:column;gap:2px;flex:1;min-width:0}'
  + '.tp-full-go{flex-shrink:0;font-size:13px;color:var(--text-accent,#22d3ee);align-self:center;margin-left:4px}'
  + '.tp-full-check{width:18px;height:18px;border-radius:5px;border:2px solid var(--border-strong,rgba(255,255,255,0.25));display:inline-flex;align-items:center;justify-content:center;font-size:10px;font-weight:800;color:transparent;flex-shrink:0;margin-top:1px;background:transparent;font-family:inherit}'
  + '.tp-full-item.done .tp-full-check{background:var(--success,#10b981);border-color:var(--text-success,#34d399);color:#000}'
  + '.tp-full-item-title{font-size:12px;font-weight:700;color:#fff}'
  + '.tp-full-item-desc{font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:2px;line-height:1.35}'
  + '.tp-full-restore{background:transparent;border:none;color:var(--text-accent,#22d3ee);font-family:inherit;font-size:11px;font-weight:800;cursor:pointer;padding:2px 4px;border-radius:4px}'
  + '.tp-full-restore:hover{text-decoration:underline}'
  + '.tp-full-restore:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  + '.tp-full-body-text{font-size:11.5px;color:var(--text-secondary,#94a3b8);line-height:1.5;display:flex;flex-direction:column;gap:5px}'
  + '@media (prefers-reduced-motion:reduce){.tp-full-check{transition:none}}';

var TEMPLATE =
  '<style>' + FULL_CSS + '</style>' +
  '<div class="at-insp-panel tp-full-panel" data-panel-name="trip-dialer" id="at-insp-trip-dialer" role="region" aria-labelledby="at-insp-trip-dialer-title">' +
    '<div class="tp-full-head">' +
      '<div class="tp-full-title" id="at-insp-trip-dialer-title">' +
        '<span aria-hidden="true">🎛️</span>' +
        '<span data-i18n="dashboard.widget.tripDialerFull.title">Mission Navigator &amp; Readiness</span>' +
      '</div>' +
      '<span class="tp-full-badge" data-bind="at-insp-trip-dialer-badge">—</span>' +
    '</div>' +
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

function applyI18n(rootHtml, locale) {
  if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
  return rootHtml.replace(
    /<([a-zA-Z][a-zA-Z0-9]*)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
    function (_m, tag, b, key, a, inner) {
      return '<' + tag + b + a + '>' + _t(locale, key, inner) + '</' + tag + '>';
    }
  );
}

function detectPhase() {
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
  return 'prep';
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

// Emergency contact (td_user_profile → emergencyName/emergencyPhone) — the
// same canonical SOS channel the hero SOS chip + AT widget read. The Crew &
// SOS pillar is green only when a contact is actually configured.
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

// Active crew composition (humans + pets) — the same crew lists and
// `type:'partner'` convention as TripDialerWidget.readCrewMembers (appDataStore
// preferred, localStorage fallback; `isActive === false` excluded). The Crew
// pillar desc reflects the actual trip crew, never a fabricated composition.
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

// Trip weather data — mirrors TripDialerWidget.readWeatherData (same service
// seam + plugin gate) so the weather pillar verdict matches the widget's.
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

// Serious (RED) hazards still awaiting acknowledgement — the SAME seam as
// the AT hero CTA (window.atHazardsNeedAcknowledgement, DOM warn-red parity)
// that the compact widget's readCtaHazardMode uses. The Weather pillar is
// not green while this is true, so the panel can never show 100% with the
// review gate open.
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

// Real active-phase stops from the draft chain (origin → destinations[] →
// destination) — the same data the compact widget's waypoint stepper uses.
// Degenerate drafts fall back to a readable Trailhead → Camp pair.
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

// Drill-down dispatch (spec §11): each undone pillar opens the surface that
// resolves it — the SAME seams as the compact widget's suggestion actions.
function _runFullAction(act) {
  if (typeof window === 'undefined') return;
  try {
    if (act === 'route') {
      // Mirror TripDialerWidget's openTripDesigner: prefer the AT view's
      // designer back-button, then the shell-mode seam.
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
    }
  } catch (_) { /* best-effort drill-down */ }
}

function mountTripDialerFull(slotEl, props) {
  if (!slotEl) return;
  props = props || {};
  var locale = props.locale || detectLocale();
  slotEl.innerHTML = applyI18n(TEMPLATE, locale);

  var draft = props.draft || _readDraft();
  var phase = detectPhase();
  var gc = _readGearChecklist();
  var isGearDone = gc.total > 0 && gc.packed === gc.total;

  // ── Section 1: phase-aware readiness breakdown ──
  // Row model: { icon, title, desc, done, na, act } — `act` makes the row a
  // real <button> drilling into the resolving surface; done/na rows render
  // as static status markers (no dead interactive affordances).
  var rows = [];
  if (phase === 'prep') {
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
    // Locale-aware pet word ('1 pet' / '2 pets' / '1 mascota' / '2 mascotas')
    // so the {pets} var interpolates grammatically in both locales.
    var petWord = function (count) {
      var base = locale === 'es' ? 'mascota' : 'pet';
      return count + ' ' + base + (count === 1 ? '' : 's');
    };
    var crewDesc = _t(locale, 'dashboard.widget.tripDialerFull.crewDesc', 'Crew synced · satellite emergency check ready.');
    if (crewReady) {
      // Crew-aware desc (spec §11.5 — same seams as the compact widget):
      // name the real composition when humans and/or pets are configured.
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
    // Trailhead = informational "trip is live" fact (no action, no check).
    rows.push({
      icon: '🥾', title: _t(locale, 'dashboard.widget.tripDialerFull.actTrailheadTitle', 'Trailhead Departure'),
      desc: _t(locale, 'dashboard.widget.tripDialerFull.actTrailheadDesc', 'Departed from the trailhead. Trip is live.'),
      done: true, noCheck: true
    });
    // Remaining real stops → actionable "navigate there" rows.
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
    if (row.done) doneCount++;
    // Only UNDONE pillars are drill-down buttons (spec §11); a done pillar
    // with an act maps to the static ✓ row so there is no dead affordance.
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

  var pct = applicable === 0 ? 0 : Math.round((doneCount / applicable) * 100);
  var section1Html = '<div class="tp-full-box">'
    + '<div class="tp-full-box-head"><span>' + sectionHead + '</span>'
    + '<span class="tp-mono">' + doneCount + ' / ' + applicable + '</span></div>'
    + '<div class="tp-full-list">' + itemsHtml + '</div></div>';

  // ── Section 2: advisor controls (restore dismissed) ──
  var dismissed = _dismissedList();
  var section2Html = '<div class="tp-full-box">'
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
  if (bodyEl) bodyEl.innerHTML = section1Html + section2Html;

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

  // Wire the pillar drill-downs (spec §11).
  var actRows = slotEl.querySelectorAll('.tp-full-item-act');
  for (var ai = 0; ai < actRows.length; ai++) {
    (function (rowEl) {
      rowEl.addEventListener('click', function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        var act = (typeof rowEl.getAttribute === 'function') ? rowEl.getAttribute('data-tp-full-act') : null;
        _runFullAction(act);
      });
    })(actRows[ai]);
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

function unmountTripDialerFull(slotEl) {
  if (slotEl) slotEl.innerHTML = '';
}

if (typeof window !== 'undefined') {
  window.TripDialerFullTemplate = TEMPLATE;
  window.mountTripDialerFull = mountTripDialerFull;
  window.unmountTripDialerFull = unmountTripDialerFull;
  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('TripDialerFull', { mount: mountTripDialerFull, unmount: unmountTripDialerFull });
  }
}

export { TEMPLATE, mountTripDialerFull, unmountTripDialerFull };
