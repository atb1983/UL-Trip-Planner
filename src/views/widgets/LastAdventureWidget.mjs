/**
 * LastAdventureWidget.mjs — D.11 restore — dashboard Last Adventure widget.
 * ======================================================================
 *
 * Single Responsibility: render the most recent completed trip as a featured
 * card with image placeholder, name, meta, and stats.
 *
 * Mount contract (SRP, mirrors DashboardView + sibling widgets):
 *   window.mountLastAdventureWidget(slotEl, props) → fills slot.innerHTML
 *     props.items: override items array (for tests + manual injection)
 *       shape: [{ activity, locationName, distance, elevation, baseWeight, completedAt }, ...]
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *   window.unmountLastAdventureWidget(slotEl)        → clears slot
 *   window.refreshLastAdventureWidget(slotEl, data)  → re-fetches + re-renders
 *
 * Empty state: renders a friendly "Your first adventure awaits."
 * card + "🚀 Plan Trip →" CTA that flips to designing mode.
 *
 * Service wiring (defensive, VERIFIED data sources only):
 *   - Reads 'trip_dialed_pastLogs_cache' (completed trip logs)
 *
 * Conventions (mirrors DashboardView.mjs + sibling widgets + AGENTS.md):
 *   - ESM module (PR-R4.5 Slice 1) — real exports, imported by index-shell
 *   - NO `export` statements (window-attached; tests use vm.runInContext).
 *   - Auto-attaches to window at module init.
 *
 * Tests: src/views/widgets/LastAdventureWidget.tests.js
 */

  'use strict';

  // ─── Self-contained widget CSS ─────────────────────────────────────
  var LASTADV_CSS = ''
    + '.adv-card{display:flex;gap:10px;align-items:stretch;min-height:130px}'
    + '.adv-img{width:92px;flex-shrink:0;border-radius:10px;background:linear-gradient(135deg,rgba(16,185,129,0.12) 0%,rgba(59,130,246,0.12) 100%),repeating-linear-gradient(0deg,rgba(255,255,255,0.03) 0px,rgba(255,255,255,0.03) 1px,transparent 1px,transparent 14px),repeating-linear-gradient(90deg,rgba(255,255,255,0.03) 0px,rgba(255,255,255,0.03) 1px,transparent 1px,transparent 14px),#1a2236;display:flex;align-items:flex-end;justify-content:center;padding-bottom:6px;font-size:22px}'
    + '.adv-body{flex:1;display:flex;flex-direction:column;gap:4px;min-width:0}'
    + '.adv-name{font-family:Sora,sans-serif;font-weight:800;font-size:14px;color:var(--text-primary,#f8fafc);margin:0;line-height:1.2}'
    + '.adv-meta{font-size:10.5px;color:var(--text-secondary,#94a3b8);font-weight:600}'
    + '.adv-stats{display:flex;gap:10px;margin-top:auto;padding-top:8px;font-size:10px;color:var(--text-tertiary,#64748b);font-weight:700}'
    + '.adv-stats span strong{color:var(--text-primary,#f8fafc);font-family:Sora,sans-serif;font-weight:850;margin-right:2px}'
    + '.last-adventure-empty-body{padding:6px 0 4px}'
    + '.last-adventure-empty-text{font-size:12px;color:var(--text-secondary,#94a3b8);line-height:1.45;margin:0 0 14px}'
    + '.la-mini-name{flex:1;font-size:11px;font-weight:700;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}'
    + '.la-mini-stats{font-size:10px;color:var(--text-secondary,#94a3b8);font-weight:700;margin-left:auto;white-space:nowrap}';

  // ─── Templates ────────────────────────────────────────────────────────
  var EMPTY_TEMPLATE = (function () {
    var h = window.BaseWidget.header('🤾', 'Last Adventure', 'None', { titleId: 'last-adventure-widget-title', i18nKey: 'widget.title.lastAdventure' });
    return '<style>' + LASTADV_CSS + '</style>' + window.BaseWidget.container(
      h + '<div class="widget-mini-preview" style="gap:8px;">'+
        '<span style="font-size:15px;" aria-hidden="true">🏔️</span>'+
        '<span style="font-size:11px;font-weight:700;color:var(--text-primary,#f8fafc);" data-i18n="dashboard.widget.lastAdventure.empty">Your first adventure awaits.</span>'+
      '</div>'+
      '<div class="widget-body" style="text-align:center;padding:10px 4px 4px;">'+
        '<div style="font-size:28px;margin-bottom:8px;opacity:0.85;">🏔️</div>'+
        '<div style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:14px;margin-bottom:6px;color:var(--text-primary,#f8fafc);" data-i18n="dashboard.widget.lastAdventure.empty">Your first adventure awaits.</div>'+
        '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.45;margin-bottom:12px;" data-i18n="dashboard.widget.lastAdventure.emptyDesc">Plan your first trip and start exploring the outdoors.</div>'+
        '<button id="last-adventure-empty-cta" type="button" class="ul-cta ul-cta--primary">🚀 Plan Trip →</button>'+
      '</div>',
      'last-adventure-widget empty',
      { labelledBy: 'last-adventure-widget-title' }
    );
  })();

  var POPULATED_TEMPLATE = (function () {var h = window.BaseWidget.header('🤾', 'Last Adventure', null,
      { titleId: 'last-adventure-widget-title', metaHtml: '<span class="w-meta" data-bind="last-adventure-meta" style="color:#10b981;background:rgba(16,185,129,0.12);">Completed</span>', i18nKey: 'widget.title.lastAdventure' });
    return '<style>' + LASTADV_CSS + '</style>' + window.BaseWidget.container(
      h + '<div class="widget-mini-preview" style="gap:8px;">'+
        '<span style="font-size:15px;" aria-hidden="true">⛰️</span>'+
        '<span class="la-mini-name" data-bind="last-adventure-mini-name">Last trip</span>'+
        '<span class="la-mini-stats" data-bind="last-adventure-mini-stats"></span>'+
      '</div>'+
      '<div class="adv-card" style="display:flex;gap:12px;align-items:flex-start;">'+
        '<div class="adv-img" aria-hidden="true">⛰️</div>'+
        '<div class="adv-body">'+
          '<h3 class="adv-name" data-bind="last-adventure-name"></h3>'+
          '<div class="adv-meta" data-bind="last-adventure-meta-body"></div>'+
          '<div class="adv-stats" data-bind="last-adventure-stats"></div>'+
        '</div>'+
      '</div>',
      'last-adventure-widget',
      { labelledBy: 'last-adventure-widget-title', style: 'cursor:pointer;' }
    );
  })();

  // ─── i18n walker (flat-only, mirrors sibling widgets) ─────────────────
  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    var dict = window.i18nDict;
    var out = rootHtml;
    out = out.replace(
      /<([a-zA-Z][a-zA-Z0-9]*)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
      function (_match, tag, attrsBefore, key, attrsAfter, inner) {
        var value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
        return '<' + tag + attrsBefore + attrsAfter + '>' + value + '</' + tag + '>';
      }
    );
    return out;
  }

  function detectLocale() {
    if (typeof window === 'undefined') return 'en';
    try {
      var stored = window.localStorage && window.localStorage.getItem('td_locale');
      if (stored === 'en' || stored === 'es') return stored;
    } catch (_) {}
    if (typeof navigator !== 'undefined' && navigator && navigator.language) {
      var lang = String(navigator.language).slice(0, 2).toLowerCase();
      if (lang === 'en' || lang === 'es') return lang;
    }
    return 'en';
  }

  // ─── Service accessors (defensive, verified sources only) ─────────────
  function getTripLogs() {
    if (typeof window === 'undefined') return [];
    try {
      var raw = window.localStorage && window.localStorage.getItem('trip_dialed_pastLogs_cache');
      if (!raw) return [];
      var logs = JSON.parse(raw);
      return Array.isArray(logs) ? logs : [];
    } catch (_) { return []; }
  }

  function getMostRecentTrip() {
    var logs = getTripLogs();
    if (!logs.length) return null;
    var sorted = logs.slice().sort(function (a, b) {
      var ta = (b && (b.completedAt || b.endTs || b.startTs || b.date || b.timestamp)) || 0;
      var tb = (a && (a.completedAt || a.endTs || a.startTs || a.date || a.timestamp)) || 0;
      return ta - tb;
    });
    return sorted[0] || null;
  }

  function formatWhen(ts) {
    if (typeof ts !== 'number' && typeof ts !== 'string') return '';
    var ms;
    try {
      var d = new Date(ts);
      if (isNaN(d.getTime())) return '';
      ms = d.getTime();
    } catch (_) { return ''; }
    try {
      var diff = Date.now() - ms;
      var day = 24 * 60 * 60 * 1000;
      if (diff < day) return 'Today';
      if (diff < 2 * day) return 'Yesterday';
      if (diff < 7 * day) return Math.floor(diff / day) + ' days ago';
      if (diff < 30 * day) return Math.floor(diff / (7 * day)) + ' weeks ago';
      return Math.floor(diff / (30 * day)) + ' months ago';
    } catch (_) { return ''; }
  }

  // ─── Mount ─────────────────────────────────────────────────────────────
  function mountLastAdventureWidget(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    var locale = props.locale || detectLocale();
    var trip = (props && props.items && props.items.length) ? props.items[0] : getMostRecentTrip();

    if (!trip) {
      // No trips yet — render a friendly empty-state card with a CTA to
      // plan the user's first trip. Keeps the grid visually balanced
      // instead of leaving an empty slot.
      slotEl.innerHTML = applyI18n(EMPTY_TEMPLATE, locale);
      var ctaBtn = slotEl.querySelector('#last-adventure-empty-cta');
      if (ctaBtn) {
        ctaBtn.addEventListener('click', function () {
          try {
            if (typeof window !== 'undefined' && window.globalShellMode &&
                typeof window.globalShellMode.set === 'function') {
              window.globalShellMode.set('designing');
            }
          } catch (_) { /* best-effort */ }
        });
      }
      return;
    }

    slotEl.innerHTML = applyI18n(POPULATED_TEMPLATE, locale);

    var name = trip.name || trip.title || trip.activity || trip.locationName || 'Past trip';
    var location = trip.locationName || '';
    var when = formatWhen(trip.completedAt || trip.endTs || trip.startTs || trip.date || trip.timestamp);
    var km = (typeof trip.distance === 'number') ? trip.distance : (typeof trip.km === 'number' ? trip.km : (typeof trip.distanceKm === 'number' ? trip.distanceKm : null));
    var elev = (typeof trip.elevation === 'number') ? trip.elevation : (typeof trip.elevationGain === 'number' ? trip.elevationGain : null);
    var bw = (typeof trip.baseWeight === 'number') ? trip.baseWeight : (typeof trip.packWeight === 'number' ? trip.packWeight : (typeof trip.missionParams === 'object' && trip.missionParams ? (typeof trip.missionParams.baseWeight === 'number' ? trip.missionParams.baseWeight : (typeof trip.missionParams.packWeight === 'number' ? trip.missionParams.packWeight : null)) : null));

    var nameEl = slotEl.querySelector('[data-bind="last-adventure-name"]');
    if (nameEl) nameEl.textContent = name;

    var metaParts = [];
    if (when) metaParts.push(when);
    if (location) metaParts.push(location);
    var metaBodyEl = slotEl.querySelector('[data-bind="last-adventure-meta-body"]');
    if (metaBodyEl) metaBodyEl.textContent = metaParts.join(' · ');

    var metaEl = slotEl.querySelector('[data-bind="last-adventure-meta"]');
    if (metaEl) metaEl.textContent = when || '';

    var statsParts = [];
    if (km !== null) statsParts.push('<span><strong>' + Math.round(km) + ' km</strong></span>');
    if (elev !== null) statsParts.push('<span><strong>' + Math.round(elev).toLocaleString() + 'm</strong>↑</span>');
    if (bw !== null) statsParts.push('<span><strong>' + bw.toFixed(1) + ' kg</strong></span>');
    var statsEl = slotEl.querySelector('[data-bind="last-adventure-stats"]');
    if (statsEl) statsEl.innerHTML = statsParts.join('');

    // Clicking the Last Adventure card opens the SHARED trip-detail right
    // panel (same single source of truth as the Trip History panel).
    var card = slotEl.querySelector('.last-adventure-widget');
    if (card) {
      card.setAttribute('tabindex', '0');
      card.setAttribute('role', 'button');
      card.setAttribute('aria-label', 'View details for ' + name);
      function openDetails() {
        try {
          if (typeof window !== 'undefined' && window.globalRightInspector &&
              typeof window.globalRightInspector.mountPanel === 'function') {
            window.globalRightInspector.mountPanel('journal', { mode: 'summary', readOnly: true, trip: trip });
          } else if (typeof window !== 'undefined' && window._sharedPanel &&
              typeof window._sharedPanel.openTripDetail === 'function') {
            window._sharedPanel.openTripDetail(trip);
          }
        } catch (_) { /* best-effort */ }
      }
      card.addEventListener('click', openDetails);
      card.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetails(); }
      });
    }

    // Mini-preview (collapsed state) — emoji + name + compact stat line
    var miniNameEl = slotEl.querySelector('[data-bind="last-adventure-mini-name"]');
    if (miniNameEl) miniNameEl.textContent = name;
    var miniStatsEl = slotEl.querySelector('[data-bind="last-adventure-mini-stats"]');
    if (miniStatsEl) {
      var mParts = [];
      if (km !== null) mParts.push(Math.round(km) + ' km');
      if (elev !== null) mParts.push(Math.round(elev).toLocaleString() + 'm');
      if (when) mParts.push(when);
      miniStatsEl.textContent = mParts.join(' · ');
    }
  }

  function unmountLastAdventureWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  function refreshLastAdventureWidget(slotEl, data) {
    if (!slotEl) return;
    var props = {};
    if (data && data.items) props.items = data.items;
    mountLastAdventureWidget(slotEl, props);
  }

  // ─── Window-attachment ─────────────────────────────────────────────────
  if (typeof window !== 'undefined') {
    window.mountLastAdventureWidget = mountLastAdventureWidget;
    window.unmountLastAdventureWidget = unmountLastAdventureWidget;
    window.refreshLastAdventureWidget = refreshLastAdventureWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('LastAdventure', {
        mount: mountLastAdventureWidget,
        unmount: unmountLastAdventureWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountLastAdventureWidget, refreshLastAdventureWidget, unmountLastAdventureWidget };
