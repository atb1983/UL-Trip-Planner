/**
 * TripHistoryWidget.mjs — beautiful dashboard Trip History timeline widget.
 * =========================================================================
 *
 * Single Responsibility: render the user's past trips as a visual timeline
 * with activity emojis, names, dates, distances, and stats.
 *
 * Mount contract (SRP, mirrors DashboardView + sibling widgets):
 *   window.mountTripHistoryWidget(slotEl, props) → fills slot.innerHTML
 *     props.items: override items array (for tests + manual injection)
 *       shape: [{ activity, locationName, distance, elevation, baseWeight, completedAt, ... }, ...]
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *   window.unmountTripHistoryWidget(slotEl)        → clears slot
 *   window.refreshTripHistoryWidget(slotEl, data)  → re-mounts with new data
 *
 * Empty state: renders a friendly "No trips logged yet" card with a
 * "🚀 Plan a Trip →" CTA that opens the Trip Designer.
 *
 * Populated state: each trip row is a keyboard-accessible button that opens
 * the shared trip-detail right panel (window._sharedPanel.openTripDetail)
 * for that trip, instead of a generic "View all trips" footer.
 *
 * Service wiring (defensive, VERIFIED data sources only):
 *   - Reads 'trip_dialed_pastLogs_cache' (completed trip logs)
 *
 * Conventions (mirrors DashboardView.mjs + sibling widgets + AGENTS.md):
 *   - ESM module (PR-R4.5 Slice 1) — real exports, imported by index-shell
 *   - NO `export` statements (window-attached; tests use vm.runInContext).
 *   - Auto-attaches to window at module init.
 */

  'use strict';

// Trip distance in km — ONE resolver for the alias family (js/trip-distance.mjs).
// THIS FILE WAS THE PROOF: :229 read `km → distance → distanceKm` and :347 read
// `distance → km`, dropping `distanceKm` entirely — so one log carrying
// `{km: 12, distance: 40}` rendered 12 km in a row and 40 km in this widget's own
// mini-preview total, on the same mount. Two orders, one file, one widget.
// Reached through its frozen bridge because these files are INLINED includes /
// shell-loaded modules that cannot all import it (PR-SEP-91). The guard is a
// LOOKUP, not a second copy of the precedence rule.
function _thwTripKm(rec, fallback) {
  // Both, because the two repositories this replaces are dual-published (they
  // attach to `globalThis` AND `window` precisely so they run under Node in tests),
  // and a window-only lookup answers "no bridge" in every Node-hosted suite — which
  // reads as "every trip is 0 km" rather than as a missing module.
  var api = (typeof window !== 'undefined' && window.TripDistance) ? window.TripDistance
    : ((typeof globalThis !== 'undefined' && globalThis.TripDistance) ? globalThis.TripDistance : null);
  if (!api || typeof api.km !== 'function') return fallback;
  return api.km(rec, { fallback: fallback });
}

  // ─── Templates ────────────────────────────────────────────────────────
  var EMPTY_TEMPLATE = (
function () {
    var h = window.BaseWidget.header('<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"></circle><polyline points="12 7 12 12 15 14"></polyline></svg>', 'Trip History', '0 trips', { titleId: 'trip-history-widget-title', i18nKey: 'widget.title.tripHistory' });
    return window.BaseWidget.container(
      h +
      '<div class="widget-mini-preview">'+
        '<span style="display:inline-flex;align-items:center;justify-content:center;color:var(--accent,#06b6d4);" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><circle cx="12" cy="12" r="9"></circle><path d="m16.2 7.8-2.6 6-6 2.6 2.6-6z"></path></svg></span>'+
        '<span data-i18n="widget.trip.noTrips" style="font-size:11px;font-weight:700;color:var(--text-primary,#f8fafc);">No trips yet</span>'+
      '</div>'+
      '<div style="text-align:center;padding:12px 6px 6px;">'+
        '<div style="margin-bottom:8px;filter:drop-shadow(0 4px 10px rgba(0,0,0,0.5));color:var(--accent,#06b6d4);" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><circle cx="12" cy="12" r="9"></circle><path d="m16.2 7.8-2.6 6-6 2.6 2.6-6z"></path></svg></div>'+
        '<div style="font-family:\'Sora\',sans-serif;font-weight:800;font-size:14px;margin-bottom:4px;color:var(--text-primary,#f8fafc);" data-i18n="dashboard.widget.tripHistory.empty">No trips yet</div>'+
        '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.45;margin-bottom:12px;" data-i18n="dashboard.widget.tripHistory.emptyDesc">Your adventures will appear here as a timeline.</div>'+
        '<button id="trip-history-empty-cta" type="button" class="ul-cta ul-cta--primary" data-i18n="dashboard.widget.tripHistory.cta" style="font-weight:800;font-size:11.5px;padding:8px 16px;">🚀 Plan a Trip →</button>'+
      '</div>',
      'trip-history-widget empty',
      { labelledBy: 'trip-history-widget-title' }
    );
  })();

  var POPULATED_HEADER = (function () {
    var meta = '<span data-bind="trip-history-count" style="color:var(--accent,#06b6d4);background:rgba(6,182,212,0.14);border:1px solid rgba(6,182,212,0.3);font-size:10px;font-weight:800;padding:2px 8px;border-radius:999px;">0 trips</span>';
    // User request: the populated header fallback matches the gallery /
    // empty-state label ('Trip History') — it was 'Trip Timeline', which
    // disagreed with the widget gallery's 'Trip History' entry. The i18n
    // key already resolves to 'Trip History' at runtime; this only fixes
    // the no-dict fallback (early boot / tests).
    var h = window.BaseWidget.header('<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"></circle><polyline points="12 7 12 12 15 14"></polyline></svg>', 'Trip History', meta, { titleId: 'trip-history-widget-title', i18nKey: 'widget.title.tripHistory' });
    return window.BaseWidget.container(
      // The collapsed row is the canonical .widget-mini-preview: its box (30px
      // of the 84px card) is owned by src/styles/styles/_widgets.css, so this
      // row carries no padding and no bottom margin of its own. An inline
      // `margin-bottom:10px` here was silently shrinking the row inside the
      // fixed card and lifting its content 5px off every neighbour's centre
      // (user request: the mini versions must not offset). Contents only.
      h + '<div class="widget-mini-preview thw-mini-preview" style="display:flex;align-items:center;gap:6px;border-radius:8px;">'+
        '<span data-bind="thw-mini-count" style="font-size:13px;font-weight:900;color:var(--accent,#06b6d4);font-family:\'Sora\',sans-serif;">0</span>'+
        '<span data-bind="thw-mini-label" style="font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.4px;">trips</span>'+
        '<span data-bind="thw-mini-km" style="margin-left:auto;font-size:10.5px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Sora\',sans-serif;"></span>'+
      '</div>'+
      // The 6px breathing room under the last timeline entry used to be a
      // `padding-bottom:6px` on the CARD (an inline style, so it outranked the
      // shared box rule and gave this card a different interior in mini). It
      // belongs to the timeline — the pin's own content, not the card's box.
      '<div class="thw-timeline" style="position:relative;display:flex;flex-direction:column;gap:4px;padding-bottom:6px;">',
      'trip-history-widget',
      { labelledBy: 'trip-history-widget-title', style: 'cursor:pointer;' }
    );
  })();

  var TRIP_ITEM_TEMPLATE =
        '<div class="thw-item" style="display:flex;gap:10px;padding:6px 6px;border-radius:8px;position:relative;align-items:flex-start;transition:background 0.15s ease;cursor:pointer;" tabindex="0" role="button">'+
          '<div style="display:flex;flex-direction:column;align-items:center;width:20px;flex-shrink:0;padding-top:2px;">'+
            '<div class="thw-dot" style="width:10px;height:10px;border-radius:50%;background:var(--accent,#06b6d4);border:2px solid var(--bg,#0b0f19);box-shadow:0 0 8px rgba(6,182,212,0.4);flex-shrink:0;z-index:1;"></div>'+
          '</div>'+
          '<div style="flex:1;min-width:0;padding-bottom:1px;">'+
            '<div style="display:flex;align-items:center;gap:6px;">'+
              '<span class="thw-emoji" style="font-size:14px;line-height:1;filter:drop-shadow(0 2px 4px rgba(0,0,0,0.5));">EMOJI</span>'+
              '<span class="thw-name" data-bind="thw-name" style="font-family:\'Sora\',sans-serif;font-weight:750;font-size:12.5px;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">NAME</span>'+
            '</div>'+
            '<div style="display:flex;align-items:center;gap:8px;margin-top:2px;">'+
              '<span class="thw-when" style="font-size:10px;color:var(--text-tertiary,#64748b);font-weight:600;">__WHEN__</span>'+
              '<span class="thw-loc" style="font-size:10px;color:var(--text-tertiary,#64748b);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">__LOC__</span>'+
            '</div>'+
            '<div style="display:flex;align-items:center;gap:8px;margin-top:3px;">'+
              '<span class="thw-stats" style="font-size:10px;color:var(--accent,#06b6d4);font-weight:750;">__STATS__</span>'+
            '</div>'+
          '</div>'+
        '</div>';

  var POPULATED_FOOTER = '</div>';

  // ─── Activity emoji map ──────────────────────────────────────────────
  var ACTIVITY_EMOJI = {
    hike: '🥾', hiking: '🥾', hiker: '🥾',
    walk: '🚶', walking: '🚶',
    run: '🏃', running: '🏃', trail: '🏃',
    cycle: '🚴', cycling: '🚴', bike: '🚴', biking: '🚴',
    climb: '🧗', climbing: '🧗', mountaineer: '🧗',
    camp: '🏕️', camping: '🏕️', backpack: '🎒', backpacking: '🎒',
    paddle: '🚣', kayak: '🚣', canoe: '🛶',
    ski: '⛷️', snow: '❄️', winter: '❄️',
    fish: '🎣', fishing: '🎣',
    explore: '🧭', discovery: '🧭', adventure: '🏔️',
    road: '🚗', drive: '🚗', driving: '🚗',
  };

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

  // Localize via the shared globalT seam, else the flat i18nDict (mirrors
  // sibling widgets). Falls back to the literal English string.
  function _t(key, fallback) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
        var v = window.globalT(key);
        if (v && v !== key) return v;
      }
      var dict = typeof window !== 'undefined' && window.i18nDict;
      var entry = dict && dict[key];
      if (entry && typeof entry === 'object') {
        return entry[detectLocale()] || entry.en || fallback;
      }
    } catch (_) { /* pre-boot / tests — keep fallback */ }
    return fallback || key;
  }

  function _fmtMonthShort(d) {
    try {
      return d.toLocaleDateString(detectLocale() === 'es' ? 'es-ES' : 'en-US', { month: 'short' });
    } catch (_) {}
    var fallbackMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return fallbackMonths[d.getMonth()] || '';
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

  // User request: the trip-history widget shows trips newest-first WITH the
  // date and hour. Today/Yesterday stay friendly relative labels; anything
  // older shows the absolute date + hour (e.g. "Aug 21 · 08:53", with the
  // year appended for older years).
  function formatWhen(ts) {
    if (typeof ts !== 'number' && typeof ts !== 'string') return '';
    var d;
    try {
      d = new Date(ts);
      if (isNaN(d.getTime())) return '';
    } catch (_) { return ''; }
    try {
      var diff = Date.now() - d.getTime();
      var day = 24 * 60 * 60 * 1000;
      var pad3 = function (n) { return String(n).padStart(2, '0'); };
      var hm3 = pad3(d.getHours()) + ':' + pad3(d.getMinutes());
      if (diff >= 0 && diff < day) return _t('widget.trip.today', 'Today') + ' \u00B7 ' + hm3;
      if (diff >= 0 && diff < 2 * day) return _t('widget.trip.yesterday', 'Yesterday') + ' \u00B7 ' + hm3;
      var pad = function (n) { return String(n).padStart(2, '0'); };
      var hm = pad(d.getHours()) + ':' + pad(d.getMinutes());
      var base = _fmtMonthShort(d) + ' ' + d.getDate();
      if (d.getFullYear() !== new Date().getFullYear()) base += ' ' + d.getFullYear();
      return base + ' \u00B7 ' + hm;
    } catch (_) { return ''; }
  }

  function resolveEmoji(activity) {
    if (!activity) return '🏔️';
    var key = String(activity).toLowerCase().trim();
    // Check direct match
    if (ACTIVITY_EMOJI[key]) return ACTIVITY_EMOJI[key];
    // Check partial match
    for (var k in ACTIVITY_EMOJI) {
      if (key.indexOf(k) !== -1) return ACTIVITY_EMOJI[k];
    }
    return '🏔️';
  }

  // Stat summary mirrors _sharedPanel.tripStatSummary (buildTripDetailHtml's
  // stat cards) so the timeline row matches the full trip-detail panel 1:1.
  // Prefers the canonical helper when available; falls back to a local mirror.
  function formatStats(trip) {
    var parts = [];
    var km = _thwTripKm(trip, null);
    var elev = (typeof trip.elevationGain === 'number') ? trip.elevationGain : (typeof trip.elevation === 'number' ? trip.elevation : null);
    var hrs = (typeof trip.durationHrs === 'number') ? trip.durationHrs : (typeof trip.hours === 'number' ? trip.hours : null);
    if (hrs === null && typeof trip.durationDays === 'number') hrs = trip.durationDays * 24;
    var bw = (typeof trip.baseWeight === 'number') ? trip.baseWeight : (typeof trip.packWeight === 'number' ? trip.packWeight : null);
    if (bw === null && trip.missionParams && typeof trip.missionParams === 'object') {
      bw = (typeof trip.missionParams.baseWeight === 'number') ? trip.missionParams.baseWeight : (typeof trip.missionParams.packWeight === 'number' ? trip.missionParams.packWeight : null);
    }
    if (km !== null) parts.push(Math.round(km).toLocaleString() + ' ' + _t('widget.trip.km', 'km'));
    if (elev !== null) parts.push(Math.round(elev).toLocaleString() + ' ' + _t('widget.trip.m', 'm'));
    if (hrs !== null) parts.push(Math.round(hrs) + ' ' + _t('widget.trip.hrs', 'hrs'));
    if (bw !== null) parts.push(bw.toFixed(1) + ' ' + _t('widget.trip.kg', 'kg'));
    return parts;
  }

  function resolveStats(trip) {
    if (typeof window !== 'undefined' && window._sharedPanel && typeof window._sharedPanel.tripStatSummary === 'function') {
      return window._sharedPanel.tripStatSummary(trip);
    }
    return formatStats(trip);
  }

  // Format a raw "lat, lon" coordinate string to a 2-decimal display label
  // ('' when not coordinates) — local mirror of _sharedPanel.tripDisplayName
  // / tripLocationLabel for standalone use.
  function _coordLabel(value) {
    if (value == null || typeof value !== 'string') return '';
    var s = String(value).trim();
    var m = s.match(/^(-?\d{1,2}\.?\d*)\s*[,;]\s*(-?\d{1,3}\.?\d*)\s*$/);
    if (!m) return '';
    var lat = parseFloat(m[1]);
    var lon = parseFloat(m[2]);
    if (isNaN(lat) || isNaN(lon)) return '';
    return lat.toFixed(2) + ', ' + lon.toFixed(2);
  }

  function resolveName(trip) {
    if (typeof window !== 'undefined' && window._sharedPanel && typeof window._sharedPanel.tripDisplayName === 'function') {
      return window._sharedPanel.tripDisplayName(trip);
    }
    var raw = (trip && (trip.name || trip.title || trip.activity || trip.locationName)) || '';
    if (!raw) return _t('widget.trip.trip', 'Trip');
    // A raw coordinate pair is not a trip name — prefer the activity label
    // ("Hike"), else show the formatted 2-decimal coords.
    var c = _coordLabel(raw);
    if (c) return trip && trip.activity ? String(trip.activity) : c;
    return raw;
  }

  // Canonical location line — mirrors _sharedPanel.tripLocationLabel so a
  // coords-only trip (raw "lat,lon" stored as title/origin) shows the
  // formatted coordinates instead of an EMPTY location (user bug report:
  // "trip name is 38.9840,-3.9298 but the location is empty").
  function resolveLocation(trip) {
    if (typeof window !== 'undefined' && window._sharedPanel && typeof window._sharedPanel.tripLocationLabel === 'function') {
      return window._sharedPanel.tripLocationLabel(trip);
    }
    var loc = trip && (trip.locationName || trip.location || trip.region) || '';
    if (loc && String(loc).trim()) return String(loc).trim();
    var src = trip && (trip.title || trip.name || trip.origin || (trip.missionParams && trip.missionParams.origin)) || '';
    return _coordLabel(src);
  }

  function sortTrips(logs) {
    return logs.slice().sort(function (a, b) {
      var tsB = (b && (b.completedAt || b.endTs || b.startTs || b.date || b.timestamp)) || 0;
      var tsA = (a && (a.completedAt || a.endTs || a.startTs || a.date || a.timestamp)) || 0;
      return tsB - tsA;
    });
  }

  // ─── Mount ─────────────────────────────────────────────────────────────
  function mountTripHistoryWidget(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    // Boot hydration (Onboarding_Handler) fills the local mirror from the
    // server after sign-in. If this widget mounted first it showed the empty
    // state; re-mount once the hydration lands. `once` so no listener leaks.
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function' && !slotEl.__thHydrationWired) {
      slotEl.__thHydrationWired = true;
      window.addEventListener('trip-history:hydrated', function () {
        try { mountTripHistoryWidget(slotEl, props); } catch (_) { /* unmounted */ }
      }, { once: true });
    }
    var locale = props.locale || detectLocale();
    var items = (props && Array.isArray(props.items)) ? props.items : getTripLogs();

    if (!items || !items.length) {
      // No trips yet — render friendly empty state with CTA. The header's
      // '0 trips' meta badge has no data-i18n hook, so translate it here
      // (mirrors the populated branch's count-badge replacement).
      var emptyTripsLabel = _t('widget.trip.trips', 'trips');
      slotEl.innerHTML = applyI18n(EMPTY_TEMPLATE, locale).replace('0 trips', '0 ' + emptyTripsLabel);
      var ctaBtn = slotEl.querySelector('#trip-history-empty-cta');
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

    // Sort trips newest first, take the last 2 (user request: the timeline
    // widget stays compact — full history lives in the panel it opens).
    var sorted = sortTrips(items);
    var maxShow = 2;
    var trips = sorted.slice(0, maxShow);

    var html = applyI18n(POPULATED_HEADER, locale);
    // Replace count badge
    var tripsLabel = _t('widget.trip.trips', 'trips');
    var countBadge = '<span class="w-meta" style="font-size:10px;font-weight:700;color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);padding:2px 7px;border-radius:999px;">' + items.length + ' ' + tripsLabel + '</span>';
    html = html.replace('data-bind="trip-history-count"', '').replace('0 trips', items.length + ' ' + tripsLabel);

    // Mini-preview (collapsed state) — trips count + total distance. The values
    // are APPLIED after the render below: querying them here read the PREVIOUS
    // mount's DOM (the slot still holds the last session's markup) and the
    // fresh template's placeholders — literal "0" and an empty km — then
    // replaced those nodes, so the mini figures never updated. Read from the
    // new markup only.
    var totalKm = 0;
    for (var mi = 0; mi < items.length; mi++) {
      var mk = _thwTripKm(items[mi], 0);
      totalKm += (typeof mk === 'number' && isFinite(mk)) ? mk : 0;
    }
    var miniPreview = {
      count: String(items.length),
      label: items.length !== 1 ? _t('widget.trip.trips', 'trips') : _t('widget.trip.trip', 'trip'),
      km: totalKm > 0
        ? _t('widget.trip.kmTotal', '{n} km total').replace('{n}', Math.round(totalKm).toLocaleString())
        : ''
    };

    // Render each trip
    var rendered = 0;
    for (var i = 0; i < trips.length; i++) {
      var t = trips[i];
      var name = resolveName(t);
      var location = resolveLocation(t);
      var when = formatWhen(t.completedAt || t.endTs || t.startTs || t.date || t.timestamp);
      var emoji = resolveEmoji(t.activity);
      var stats = resolveStats(t).join(' · ');

      var itemHtml = TRIP_ITEM_TEMPLATE
        .replace('EMOJI', emoji)
        .replace('NAME', _esc(name))
        .replace('__WHEN__', _esc(when))
        .replace('__LOC__', _esc((location && location !== name) ? location : ''))
        .replace('__STATS__', stats || '');

      html += itemHtml;
      rendered++;
    }

    // If there are more trips than shown, add a "+N more" indicator that
    // READS as tappable (user request: colored footer so users know it
    // opens the full history). The whole widget container already opens
    // the trip-history panel on tap; the accent pill makes that obvious.
    if (items.length > maxShow) {
      html += '<div style="display:flex;gap:10px;padding:5px 6px;align-items:center;cursor:pointer;">' +
        '<div style="width:20px;display:flex;flex-direction:column;align-items:center;flex-shrink:0;">' +
          '<div style="width:6px;height:6px;border-radius:50%;background:var(--accent,#06b6d4);z-index:1;"></div>' +
        '</div>' +
        '<div style="flex:1;display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:10.5px;font-weight:800;color:var(--accent,#06b6d4);font-family:\'Sora\',sans-serif;background:rgba(6,182,212,0.1);border:1px solid rgba(6,182,212,0.3);border-radius:8px;padding:6px 10px;transition:background 0.15s ease;">' +
          '<span>' + _t('widget.trip.more', '+{n} more logged adventures').replace('{n}', items.length - maxShow) + '</span>' +
          '<span aria-hidden="true">→</span>' +
        '</div>' +
      '</div>';
    }

    html += POPULATED_FOOTER;
    slotEl.innerHTML = html;
    _fillMiniPreview(slotEl, miniPreview);

    // Open the Trip History full view on tap — wired here instead of an
    // inline onclick attribute (no inline handlers, AGENTS.md §3.6 / audit 4.1).
    //
    // The canonical seam, NOT globalShowPanel. 'trip-history' is a REGISTERED
    // inspector panel, so globalShowPanel takes its modal branch (getContent →
    // globalShowSharedModal) and dropped a full-screen overlay on top of the
    // right panel the dashboard's own card-tap delegate was already mounting —
    // two surfaces for one tap (user report). globalOpenWidgetFullPanel
    // resolves the widget NAME through the same PANEL_MAP the grid delegate
    // uses, so both routes land on the right panel and neither opens a modal.
    // The stopPropagation keeps one tap = one mount, matching every other
    // widget card's card-level handler.
    var thRoot = slotEl.querySelector('.trip-history-widget');
    if (thRoot) {
      thRoot.addEventListener('click', function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        if (typeof window.globalOpenWidgetFullPanel === 'function') {
          try { if (window.globalOpenWidgetFullPanel('TripHistory')) return; } catch (_) { /* fall through */ }
        }
        // No inspector seam (sandbox / pre-load): the old modal route.
        if (typeof window.globalShowPanel === 'function') window.globalShowPanel('trip-history');
      });
    }

    // Clicking a trip opens the SAME Trip Details as the history full pane
    // (user request): the journal summary subpanel (openSubPanel('journal')
    // with mode:summary + the trip — identical to HistoryPanel /
    // TripHistoryFullWidget). Falls back to mountPanel, then the legacy
    // shared trip-detail panel when the inspector is unavailable.
    var itemEls = slotEl.querySelectorAll('.thw-item');
    for (var ci = 0; ci < itemEls.length; ci++) {
      (function (trip) {
        var el = itemEls[ci];
        var label = resolveName(trip);
        el.setAttribute('aria-label', _t('widget.trip.viewDetails', 'View details for {name}').replace('{name}', label));
        function openDetails(ev) {
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          _openTripDetailSubpanel(trip);
        }
        el.addEventListener('click', openDetails);
        el.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetails(); }
        });
      })(trips[ci]);
    }
  }

  // Paint the collapsed-card mini figures on the markup that is in the slot
  // NOW (see mountTripHistoryWidget) — never on the previous render's nodes.
  function _fillMiniPreview(slotEl, preview) {
    if (!slotEl || !preview) return;
    var set = function (bind, text) {
      var el = slotEl.querySelector ? slotEl.querySelector('[data-bind="' + bind + '"]') : null;
      if (el) el.textContent = text;
    };
    set('thw-mini-count', preview.count);
    set('thw-mini-label', preview.label);
    set('thw-mini-km', preview.km);
  }

  // Canonical trip-details opener — identical resolution to HistoryPanel's
  // _openTripDetailSubpanel so the timeline item and the full pane show the
  // SAME Trip Details (journal summary view), never two different renderers.
  function _openTripDetailSubpanel(tripObj) {
    if (!tripObj || typeof window === 'undefined') return;
    var insp = window.globalRightInspector;
    if (insp && typeof insp.openSubPanel === 'function') {
      try {
        var opened = insp.openSubPanel('journal', {
          title: _t('widget.trip.detailsTitle', 'Trip Details'),
          icon: '📓',
          props: { mode: 'summary', readOnly: true, trip: tripObj }
        });
        if (opened) return;
      } catch (_) {}
    }
    if (insp && typeof insp.mountPanel === 'function') {
      try {
        insp.mountPanel('journal', { mode: 'summary', readOnly: true, trip: tripObj });
        return;
      } catch (_) {}
    }
    if (typeof window !== 'undefined' && window._sharedPanel &&
        typeof window._sharedPanel.openTripDetail === 'function') {
      try { window._sharedPanel.openTripDetail(tripObj); } catch (_) {}
    }
  }

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function unmountTripHistoryWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  function refreshTripHistoryWidget(slotEl, data) {
    if (!slotEl) return;
    var props = {};
    if (data && Array.isArray(data.items)) props.items = data.items;
    mountTripHistoryWidget(slotEl, props);
  }

  // ─── Window-attachment ─────────────────────────────────────────────────
  if (typeof window !== 'undefined') {
    window.mountTripHistoryWidget = mountTripHistoryWidget;
    window.unmountTripHistoryWidget = unmountTripHistoryWidget;
    window.refreshTripHistoryWidget = refreshTripHistoryWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('TripHistory', {
        mount: mountTripHistoryWidget,
        unmount: unmountTripHistoryWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountTripHistoryWidget, refreshTripHistoryWidget, unmountTripHistoryWidget };
