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
 *   - NO `import` statements (GAS include-pipeline gotcha).
 *   - NO `export` statements (window-attached; tests use vm.runInContext).
 *   - Auto-attaches to window at module init.
 *
 * Tests: src/views/widgets/LastAdventureWidget.tests.js
 */

(function () {
  'use strict';

  // ─── Templates ────────────────────────────────────────────────────────
  var EMPTY_TEMPLATE =
    '<div class="widget last-adventure-widget empty" role="region" aria-labelledby="last-adventure-widget-title" style="background:var(--glass, rgba(15,23,42,0.55));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;padding:14px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">'+
      '<div class="w-h" style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">'+
        '<div style="display:flex;align-items:center;gap:8px;">'+
          '<span class="w-emoji" aria-hidden="true" style="font-size:18px;">🤾</span>'+
          '<span class="w-title" id="last-adventure-widget-title" data-i18n="dashboard.widget.lastAdventure.title" style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:14px;">Last Adventure</span>'+
        '</div>'+
        '<span class="w-meta" style="font-size:10px;font-weight:700;color:var(--text-tertiary,#64748b);background:rgba(255,255,255,0.06);padding:2px 7px;border-radius:999px;">None</span>'+
      '</div>'+
      '<div style="text-align:center;padding:10px 4px 4px;">'+
        '<div style="font-size:28px;margin-bottom:8px;opacity:0.85;">🏔️</div>'+
        '<div style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:14px;margin-bottom:6px;color:var(--text-primary,#f8fafc);" data-i18n="dashboard.widget.lastAdventure.empty">Your first adventure awaits.</div>'+
        '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.45;margin-bottom:12px;" data-i18n="dashboard.widget.lastAdventure.emptyDesc">Plan your first trip and start exploring the outdoors.</div>'+
        '<button id="last-adventure-empty-cta" type="button" style="background:linear-gradient(135deg, var(--accent,#06b6d4), #3b82f6);color:#fff;border:none;padding:8px 16px;border-radius:8px;font-weight:700;font-size:12px;cursor:pointer;transition:all 0.15s;font-family:inherit;box-shadow:0 4px 12px rgba(6,182,212,0.25);">🚀 Plan Trip →</button>'+
      '</div>'+
    '</div>';

  var POPULATED_TEMPLATE =
    '<div class="widget last-adventure-widget" role="region" aria-labelledby="last-adventure-widget-title" style="background:var(--glass, rgba(15,23,42,0.55));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;padding:14px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);cursor:pointer;" onclick="window.globalShowPanel && window.globalShowPanel(\'journal\')">'+
      '<div class="w-h" style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">'+
        '<div style="display:flex;align-items:center;gap:8px;">'+
          '<span class="w-emoji" aria-hidden="true" style="font-size:18px;">🤾</span>'+
          '<span class="w-title" id="last-adventure-widget-title" data-i18n="dashboard.widget.lastAdventure.title" style="">Last Adventure</span>'+
        '</div>'+
        '<span class="w-meta" data-bind="last-adventure-meta" style="font-size:10px;font-weight:700;color:#10b981;background:rgba(16,185,129,0.12);padding:2px 7px;border-radius:999px;">Completed</span>'+
      '</div>'+
      '<div class="adv-card" style="display:flex;gap:12px;align-items:flex-start;">'+
        '<div class="adv-img" aria-hidden="true" style="width:40px;height:40px;flex-shrink:0;background:linear-gradient(135deg,rgba(6,182,212,0.2),rgba(59,130,246,0.1));border:1px solid rgba(6,182,212,0.2);border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:18px;">⛰️</div>'+
        '<div class="adv-body" style="flex:1;min-width:0;">'+
          '<h3 class="adv-name" data-bind="last-adventure-name" style="font-family:\'Outfit\',sans-serif;font-size:14px;font-weight:800;color:var(--text-primary,#f8fafc);margin:0 0 4px;"></h3>'+
          '<div class="adv-meta" data-bind="last-adventure-meta-body" style="font-size:11px;color:var(--text-secondary,#94a3b8);"></div>'+
          '<div class="adv-stats" data-bind="last-adventure-stats" style="font-size:11px;color:var(--accent,#06b6d4);font-weight:600;margin-top:4px;"></div>'+
        '</div>'+
      '</div>'+
    '</div>';

  // ─── i18n walker (flat-only, mirrors sibling widgets) ─────────────────
  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    var dict = window.i18nDict;
    var out = rootHtml;
    out = out.replace(
      /<([a-z0-9]+)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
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

    var name = trip.activity || trip.name || trip.locationName || 'Past trip';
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
})();
