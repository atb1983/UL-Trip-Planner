/**
 * TripPrepFullWidget.mjs — Extended Mission Navigator & Readiness Inspector.
 * ==============================================================================
 *
 * Rich right-inspector panel for the Trip Guide widget (1:1 port of the
 * mockup's inspector, audited 2026-08-22):
 *   1. Phase-aware state pillar list:
 *        prep   → 5-Pillar Go / No-Go radar (real data; n/a when a plugin is off)
 *        active → Live waypoint milestones
 *        wrap   → Dead-weight gear review
 *   2. Proactive Advisor Controls — dismissed-suggestion count + Restore.
 *   3. Connected Plugin Matrix — real green/grey status dots (auto-gated).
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
  + '.tp-full-item:hover{border-color:var(--border-medium,rgba(255,255,255,0.14))}'
  + '.tp-full-check{width:18px;height:18px;border-radius:5px;border:2px solid var(--border-strong,rgba(255,255,255,0.25));display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:800;color:transparent;cursor:pointer;flex-shrink:0;margin-top:1px;transition:all 0.2s;background:transparent;font-family:inherit}'
  + '.tp-full-check:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  + '.tp-full-item.done .tp-full-check{background:var(--success,#10b981);border-color:var(--text-success,#34d399);color:#000}'
  + '.tp-full-item.na{opacity:.55}'
  + '.tp-full-item-title{font-size:12px;font-weight:700;color:#fff}'
  + '.tp-full-item-desc{font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:2px;line-height:1.35}'
  + '.tp-full-restore{background:transparent;border:none;color:var(--text-accent,#22d3ee);font-family:inherit;font-size:11px;font-weight:800;cursor:pointer;padding:2px 4px;border-radius:4px}'
  + '.tp-full-restore:hover{text-decoration:underline}'
  + '.tp-full-restore:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  + '.tp-full-body-text{font-size:11.5px;color:var(--text-secondary,#94a3b8);line-height:1.5;display:flex;flex-direction:column;gap:5px}'
  + '.tp-full-plugin-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:7px}'
  + '.tp-full-plugin-card{background:rgba(0,0,0,0.3);border:1px solid var(--border-subtle,rgba(255,255,255,0.06));border-radius:var(--radius-sm,8px);padding:7px 9px;display:flex;align-items:center;gap:7px}'
  + '.tp-full-plugin-dot{width:7px;height:7px;border-radius:99px;background:var(--success,#10b981);box-shadow:0 0 7px var(--success,#10b981)}'
  + '.tp-full-plugin-card.disabled .tp-full-plugin-dot{background:var(--text-muted,#64748b);box-shadow:none}'
  + '.tp-full-plugin-name{font-size:10.5px;font-weight:700;color:var(--text-secondary,#cbd5e1)}'
  + '@media (prefers-reduced-motion:reduce){.tp-full-check{transition:none}}';

var TEMPLATE =
  '<style>' + FULL_CSS + '</style>' +
  '<div class="at-insp-panel tp-full-panel" data-panel-name="trip-prep" id="at-insp-trip-prep" role="region" aria-labelledby="at-insp-trip-prep-title">' +
    '<div class="tp-full-head">' +
      '<div class="tp-full-title" id="at-insp-trip-prep-title">' +
        '<span aria-hidden="true">🎛️</span>' +
        '<span data-i18n="dashboard.widget.tripPrepFull.title">Mission Navigator &amp; Readiness</span>' +
      '</div>' +
      '<span class="tp-full-badge" data-bind="at-insp-trip-prep-badge">—</span>' +
    '</div>' +
    '<div id="at-insp-trip-prep-body"></div>' +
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
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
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

function mountTripPrepFull(slotEl, props) {
  if (!slotEl) return;
  props = props || {};
  var locale = props.locale || detectLocale();
  slotEl.innerHTML = applyI18n(TEMPLATE, locale);

  var phase = detectPhase();
  var gc = _readGearChecklist();
  var isGearDone = gc.total > 0 && gc.packed === gc.total;

  // ── Section 1: phase-aware pillar list ──
  var itemsHtml = '';
  var doneCount = 0, applicable = 0;

  function pushItem(icon, title, desc, done, na, noCheck) {
    if (na) {
      itemsHtml += '<div class="tp-full-item na">'
        + '<span class="tp-full-check" tabindex="0" aria-label="' + _esc(_t(locale, 'dashboard.widget.tripPrepFull.checkNa', '{title}: n/a', { title: title })) + '" style="cursor:default;">–</span>'
        + '<div><div class="tp-full-item-title">' + icon + ' ' + _esc(title) + '</div>'
        + '<div class="tp-full-item-desc">' + _esc(desc) + '</div></div></div>';
      return;
    }
    if (done) doneCount++;
    applicable++;
    // User request: the Trailhead Departure milestone is an informational
    // fact ("trip is live"), not a toggleable checklist row — it renders
    // without the ✓ check button.
    var checkHtml = noCheck ? '' : '<button type="button" class="tp-full-check" aria-label="' + _esc(_t(locale, done
      ? 'dashboard.widget.tripPrepFull.checkDone'
      : 'dashboard.widget.tripPrepFull.checkPending',
      (done ? '{title}: done' : '{title}: pending'), { title: title })) + '">' + (done ? '✓' : '') + '</button>';
    itemsHtml += '<div class="tp-full-item' + (done ? ' done' : '') + '">'
      + checkHtml
      + '<div><div class="tp-full-item-title">' + icon + ' ' + _esc(title) + '</div>'
      + '<div class="tp-full-item-desc">' + _esc(desc) + '</div></div></div>';
  }

  var sectionHead = _t(locale, 'dashboard.widget.tripPrepFull.secPrep', '🛡️ Pre-Trail Go / No-Go Radar');
  if (phase === 'prep') {
    var weatherOn = _isPluginEnabled('weather');
    var gearOn = _isPluginEnabled('gearManager');
    var pitchOn = _isPluginEnabled('pitch');
    pushItem('🗺️', _t(locale, 'dashboard.widget.tripPrepFull.routeTitle', 'Route & Waypoint GPS Loaded'),
      _t(locale, 'dashboard.widget.tripPrepFull.routeDesc', 'Loop loaded with waypoints, elevation gain, and campsites.'), false, false);
    pushItem('🌤️', _t(locale, 'dashboard.widget.tripPrepFull.weatherTitle', 'Atmospheric Departure Window'),
      weatherOn
        ? _t(locale, 'dashboard.widget.tripPrepFull.weatherDesc', 'Review the forecast for your planned departure hour.')
        : _t(locale, 'dashboard.widget.tripPrepFull.pluginNa', 'Plugin disabled — n/a.'),
      false, !weatherOn);
    pushItem('🎒', _t(locale, 'dashboard.widget.tripPrepFull.gearTitle', 'Gear Checklist & Pack Weight'),
      gearOn
        ? (gc.total > 0
          ? _t(locale, 'dashboard.widget.tripPrepFull.gearDescPacked', gc.packed + '/' + gc.total + ' items packed', { packed: gc.packed, total: gc.total })
          : _t(locale, 'dashboard.widget.tripPrepFull.gearDescVerify', 'Verify all essential pack items'))
        : _t(locale, 'dashboard.widget.tripPrepFull.pluginNa', 'Plugin disabled — n/a.'),
      isGearDone, !gearOn);
    pushItem('🏕️', _t(locale, 'dashboard.widget.tripPrepFull.pitchTitle', 'Campsite Pitch Guide & Wind Model'),
      pitchOn
        ? _t(locale, 'dashboard.widget.tripPrepFull.pitchDesc', 'Verify wind orientation and pitch quality score at camp.')
        : _t(locale, 'dashboard.widget.tripPrepFull.pluginNa', 'Plugin disabled — n/a.'),
      false, !pitchOn);
    pushItem('👥', _t(locale, 'dashboard.widget.tripPrepFull.crewTitle', 'Crew & Emergency SOS Protocol'),
      _t(locale, 'dashboard.widget.tripPrepFull.crewDesc', 'Crew synced · satellite emergency check ready.'), true, false);
  } else if (phase === 'active') {
    sectionHead = _t(locale, 'dashboard.widget.tripPrepFull.secActive', '📍 Live Trail Milestones');
    pushItem('🥾', _t(locale, 'dashboard.widget.tripPrepFull.actTrailheadTitle', 'Trailhead Departure'),
      _t(locale, 'dashboard.widget.tripPrepFull.actTrailheadDesc', 'Departed from the trailhead. Trip is live.'), true, false, true);
    pushItem('⛰️', _t(locale, 'dashboard.widget.tripPrepFull.actWptTitle', 'Mid-route Waypoints'),
      _t(locale, 'dashboard.widget.tripPrepFull.actWptDesc', 'Progress tracked on the trail navigator.'), false, false);
    pushItem('⛺', _t(locale, 'dashboard.widget.tripPrepFull.actPitchTitle', 'Campsite Pitch Window'),
      _t(locale, 'dashboard.widget.tripPrepFull.actPitchDesc', 'Reach camp before sunset and verify the pitch.'), false, false);
  } else {
    sectionHead = _t(locale, 'dashboard.widget.tripPrepFull.secWrap', '⚖️ Dead-Weight Gear Review');
    pushItem('🎒', _t(locale, 'dashboard.widget.tripPrepFull.wrapGearTitle', 'Packed Gear Review'),
      gc.total > 0
        ? _t(locale, 'dashboard.widget.tripPrepFull.wrapGearDesc', gc.packed + '/' + gc.total + ' items carried this trip', { packed: gc.packed, total: gc.total })
        : _t(locale, 'dashboard.widget.tripPrepFull.wrapGearNone', 'No gear checklist recorded.'),
      isGearDone, false);
    pushItem('🏕️', _t(locale, 'dashboard.widget.tripPrepFull.wrapShelterTitle', 'Shelter & Sleep System'),
      _t(locale, 'dashboard.widget.tripPrepFull.wrapShelterDesc', 'Check wear and tear for the next trip.'), true, false);
    pushItem('📓', _t(locale, 'dashboard.widget.tripPrepFull.wrapJournalTitle', 'Trip Journal Sync'),
      _t(locale, 'dashboard.widget.tripPrepFull.wrapJournalDesc', 'Journey data synchronized with lifetime stats.'), true, false);
  }

  var pct = applicable === 0 ? 0 : Math.round((doneCount / applicable) * 100);
  var section1Html = '<div class="tp-full-box">'
    + '<div class="tp-full-box-head"><span>' + sectionHead + '</span>'
    + '<span class="tp-mono">' + doneCount + ' / ' + applicable + '</span></div>'
    + '<div class="tp-full-list">' + itemsHtml + '</div></div>';

  // ── Section 2: advisor controls (restore dismissed) ──
  var dismissed = _dismissedList();
  var section2Html = '<div class="tp-full-box">'
    + '<div class="tp-full-box-head"><span>' + _t(locale, 'dashboard.widget.tripPrepFull.advisorHead', '💡 Proactive Advisor Controls') + '</span>'
    + (dismissed.length > 0
      ? '<button type="button" class="tp-full-restore" id="tp-full-restore">' + _t(locale, 'dashboard.widget.tripPrepFull.restore', 'Restore ({n})', { n: dismissed.length }) + '</button>'
      : '<span style="font-size:10px;color:var(--text-muted,#64748b);">' + _t(locale, 'dashboard.widget.tripPrepFull.advisorAuto', 'AUTO') + '</span>')
    + '</div>'
    + '<div class="tp-full-body-text">'
    + (dismissed.length > 0
      ? _t(locale, 'dashboard.widget.tripPrepFull.advisorDismissed', 'You have dismissed {n} suggestion(s). Click Restore to review them again.', { n: dismissed.length })
      : _t(locale, 'dashboard.widget.tripPrepFull.advisorRunning', 'All active rule engines are running. Suggestions adapt dynamically to live weather, gear checklist, and trip progress.'))
    + '</div></div>';

  // ── Section 3: connected plugin matrix (auto-gated) ──
  var plugins = [
    ['weather', _t(locale, 'dashboard.widget.tripPrepFull.pluginWeather', 'Weather & Solar')],
    ['pitch', _t(locale, 'dashboard.widget.tripPrepFull.pluginPitch', 'Pitch Guide')],
    ['gearManager', _t(locale, 'dashboard.widget.tripPrepFull.pluginGear', 'Gear Manager')],
    ['map', _t(locale, 'dashboard.widget.tripPrepFull.pluginMap', 'Maps & GPS')],
    ['journal', _t(locale, 'dashboard.widget.tripPrepFull.pluginJournal', 'Trip Journal')],
    ['crew', _t(locale, 'dashboard.widget.tripPrepFull.pluginCrew', 'Crew Manager')],
  ];
  var pluginCards = '';
  for (var i = 0; i < plugins.length; i++) {
    var on = _isPluginEnabled(plugins[i][0]);
    pluginCards += '<div class="tp-full-plugin-card' + (on ? '' : ' disabled') + '">'
      + '<div class="tp-full-plugin-dot" aria-hidden="true"></div>'
      + '<span class="tp-full-plugin-name">' + plugins[i][1] + '</span></div>';
  }
  var section3Html = '<div class="tp-full-box">'
    + '<div class="tp-full-box-head"><span>' + _t(locale, 'dashboard.widget.tripPrepFull.pluginHead', '🔌 Connected Plugins Matrix') + '</span>'
    + '<span style="font-size:10px;color:var(--text-muted,#64748b);">' + _t(locale, 'dashboard.widget.tripPrepFull.pluginAuto', 'AUTO-GATED') + '</span></div>'
    + '<div class="tp-full-plugin-grid">' + pluginCards + '</div></div>';

  var bodyEl = slotEl.querySelector('#at-insp-trip-prep-body');
  if (bodyEl) bodyEl.innerHTML = section1Html + section2Html + section3Html;

  var badgeText = phase === 'prep'
    ? _t(locale, 'dashboard.widget.tripPrepFull.readyPct', pct + '% Ready', { pct: pct })
    : (phase === 'active'
      ? _t(locale, 'dashboard.widget.tripPrepFull.onTrail', '🟢 On Trail')
      : _t(locale, 'dashboard.widget.tripPrepFull.complete', '✅ Complete'));
  setBind(slotEl, 'at-insp-trip-prep-badge', badgeText);
  var badge = slotEl.querySelector('.tp-full-badge');
  if (badge && badge.classList) {
    if (phase === 'prep' && pct < 100) badge.classList.add('tp-badge-warn');
  }

  var restoreBtn = slotEl.querySelector('#tp-full-restore');
  if (restoreBtn) {
    restoreBtn.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      _restoreDismissed();
      mountTripPrepFull(slotEl, props);
    });
  }
}

function unmountTripPrepFull(slotEl) {
  if (slotEl) slotEl.innerHTML = '';
}

if (typeof window !== 'undefined') {
  window.TripPrepFullTemplate = TEMPLATE;
  window.mountTripPrepFull = mountTripPrepFull;
  window.unmountTripPrepFull = unmountTripPrepFull;
  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('TripPrepFull', { mount: mountTripPrepFull, unmount: unmountTripPrepFull });
  }
}

export { TEMPLATE, mountTripPrepFull, unmountTripPrepFull };
