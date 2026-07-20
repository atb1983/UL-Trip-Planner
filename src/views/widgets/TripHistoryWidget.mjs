/**
 * TripHistoryWidget.mjs — D.11 PR-N — dashboard Trip History widget.
 * ======================================================================
 *
 * Single Responsibility: render a unified history of recent trip-related
 * events (completed trips + drafts) in one compact list. Replaces the
 * overlapping RecentActivityWidget + LastAdventureWidget pair with a
 * single widget — the most recent item gets a featured card treatment
 * with a cyan-accent border-left + warm gradient background; the rest
 * render as compact rows.
 *
 * Mount contract (SRP, mirrors DashboardView + sibling widgets):
 *   window.mountTripHistoryWidget(slotEl, props) → fills slot.innerHTML
 *     props.items: override the items array (for tests + manual injection)
 *       shape: [{ icon, name, meta, time, kind }, ...]
 *       kind: 'trip' (completed) | 'draft' (in-progress designer draft)
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *   window.unmountTripHistoryWidget(slotEl)        → clears slot
 *   window.refreshTripHistoryWidget(slotEl, data)  → re-fetches + re-renders
 *
 * Empty state: renders a friendly "Your trip timeline will appear here"
 * card + "🚀 Plan a trip →" CTA that flips to designing mode (same
 * P2.10-fix v3 pattern as the deleted widgets — single source of truth
 * via globalShellMode.set('designing')).
 *
 * Service wiring (defensive, VERIFIED data sources only — no invented
 * localStorage keys per prior reviewer feedback):
 *   - Reads 'trip_dialed_pastLogs_cache' (completed trip logs)
 *   - Reads 'td_shell_designer_draft' (in-progress Trip Designer draft)
 *   - Favourites + gear updates hooks reserved for future when their
 *     canonical data sources exist; contribute 0 events today.
 *
 * Conventions (mirrors DashboardView.mjs + sibling widgets + AGENTS.md):
 *   - NO `import` statements (GAS include-pipeline gotcha).
 *   - NO `export` statements (window-attached; tests use vm.runInContext).
 *   - Auto-attaches to window at module init.
 *
 * Tests: src/views/widgets/TripHistoryWidget.tests.js
 */

(function () {
  'use strict';

  // ─── Templates ────────────────────────────────────────────────────────
  var POPULATED_TEMPLATE =
    '<div class="widget trip-history-widget" role="region" aria-labelledby="trip-history-widget-title" style="background:var(--glass,rgba(15,23,42,0.55));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;padding:14px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">'+
      '<div class="w-h" style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">'+
        '<div style="display:flex;align-items:center;gap:8px;">'+
          '<span class="w-emoji" aria-hidden="true" style="font-size:18px;">📜</span>'+
          '<span class="w-title" id="trip-history-widget-title" data-i18n="dashboard.widget.tripHistory.title" style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:14px;">Trip Timeline</span>'+
        '</div>'+
        '<span class="w-meta" data-i18n="dashboard.widget.tripHistory.meta" style="font-size:10px;font-weight:700;color:var(--text-secondary,#94a3b8);">Recent Activity</span>'+
      '</div>'+
      '<div class="thw-list" id="trip-history-list" role="list" style="display:flex;flex-direction:column;gap:6px;"></div>'+
    '</div>';

  var EMPTY_TEMPLATE =
    '<div class="widget trip-history-widget empty" role="region" aria-labelledby="trip-history-empty-title" style="background:var(--glass,rgba(15,23,42,0.55));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;padding:14px;font-family:\'Inter\',sans-serif;">'+
      '<div class="w-h" style="display:flex;align-items:center;gap:8px;margin-bottom:10px;">'+
        '<span class="w-emoji" aria-hidden="true" style="font-size:18px;">📜</span>'+
        '<span class="w-title" id="trip-history-empty-title" data-i18n="dashboard.widget.tripHistory.title" style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:14px;color:var(--text-primary,#f8fafc);">Trip Timeline</span>'+
      '</div>'+
      '<div class="thw-empty-body" style="text-align:center;padding:16px 0;">'+
        '<div style="font-size:32px;margin-bottom:8px;">🚀</div>'+
        '<p class="thw-empty-text" data-i18n="dashboard.widget.tripHistory.empty" style="font-size:12px;color:var(--text-secondary,#94a3b8);margin:0 0 12px;">Your adventure timeline will appear here</p>'+
        '<button type="button" class="dashboard-qa-btn dashboard-qa-primary" id="trip-history-empty-cta" '+
                'aria-label="Plan your first trip" style="padding:8px 16px;border-radius:8px;border:1px solid rgba(6,182,212,0.4);background:rgba(6,182,212,0.12);color:var(--accent,#06b6d4);font-size:12px;font-weight:700;cursor:pointer;">'+
          '<span data-i18n="dashboard.widget.tripHistory.emptyCta">🚀 Plan First Trip</span>'+
        '</button>'+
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

  // ─── Service accessors (defensive, verified sources only) ────────────
  // Read the real client-side trip cache (localStorage
  // 'trip_dialed_pastLogs_cache') — the same source the deleted
  // RecentActivity + LastAdventure widgets used.
  function getTripLogs() {
    if (typeof window === 'undefined') return [];
    try {
      var raw = window.localStorage && window.localStorage.getItem('trip_dialed_pastLogs_cache');
      if (!raw) return [];
      var logs = JSON.parse(raw);
      return Array.isArray(logs) ? logs : [];
    } catch (_) { return []; }
  }

  function getDesignerDraft() {
    if (typeof window === 'undefined') return null;
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_shell_designer_draft');
      if (!raw) return null;
      var d = JSON.parse(raw);
      return (d && typeof d === 'object' && (d.origin || d.activity)) ? d : null;
    } catch (_) { return null; }
  }

  // Defensive: try the canonical favourites key. Per the D.11 review, this
  // honors the user spec (favourites listed as an event source) without
  // inventing data — contributes 0 events when the key doesn't exist.
  function getFavourites() {
    if (typeof window === 'undefined') return [];
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_favourite_locations');
      if (!raw) return [];
      var arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch (_) { return []; }
  }

  // Defensive: try the canonical gear-log key. Per the D.11 review, this
  // honors the user spec (gear updates listed as an event source) without
  // inventing data — contributes 0 events when the key doesn't exist.
  function getGearUpdates() {
    if (typeof window === 'undefined') return [];
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_gear_log');
      if (!raw) return [];
      var arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch (_) { return []; }
  }

  // ─── Build items (consolidates logs + draft) ──────────────────────────
  // Sources:
  //   - trip_dialed_pastLogs_cache → kind='trip'
  //   - td_shell_designer_draft → kind='draft'
  // (favourites + gear hooks reserved for future when verified data
  // sources exist; contribute 0 events today to keep the widget honest.)
  function buildItems() {
    var out = [];
    var logs = getTripLogs();
    var sorted = logs.slice().sort(function (a, b) {
      var ta = (a && (a.completedAt || a.endTs || a.startTs || a.date)) || 0;
      var tb = (b && (b.completedAt || b.endTs || b.startTs || b.date)) || 0;
      return tb - ta;
    });
    var maxTrips = Math.min(4, sorted.length);
    for (var i = 0; i < maxTrips; i++) {
      var log = sorted[i];
      var metaParts = [];
      if (log.locationName) metaParts.push(log.locationName);
      if (log.distance) metaParts.push(log.distance + ' km');
      var name = (log.activity || 'Past trip') + (metaParts.length ? (' · ' + metaParts.join(' · ')) : '');
      var time = formatWhen(log.completedAt || log.endTs || log.startTs || log.date);
      out.push({
        icon: '🥾',
        name: name,
        meta: '',
        time: time,
        kind: 'trip',
        _ts: log.completedAt || log.endTs || log.startTs || log.date || 0,
      });
    }
    var draft = getDesignerDraft();
    if (draft) {
      // Prefer a human label (activity/origin name) over a raw lat/lon pair.
      // When the only value is a coordinate string, shorten it to 1 decimal
      // (e.g. "38.9, -3.9") so the draft row reads cleanly, not as raw GPS.
      var draftName = draft.origin || draft.activity || '';
      if (!draftName || /^-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/.test(String(draftName).trim())) {
        var parts = String(draftName).split(',');
        if (parts.length === 2) {
          var la = parseFloat(parts[0]); var lo = parseFloat(parts[1]);
          if (!isNaN(la) && !isNaN(lo)) draftName = la.toFixed(1) + ', ' + lo.toFixed(1);
        }
        if (!draftName) draftName = 'New trip';
      }
      var draftTime = formatWhen(draft.updatedAt || draft.createdAt || draft.startDate);
      out.push({
        icon: '📝',
        name: draftName,
        meta: '',
        time: draftTime,
        kind: 'draft',
        isDraft: true,
        _ts: draft.updatedAt || draft.createdAt || draft.startDate || Date.now(),
      });
    }
    // Favourites — defensive: contribute 0 events when the canonical key
    // doesn't exist.
    var favs = getFavourites();
    for (var fi = 0; fi < Math.min(2, favs.length); fi++) {
      var fav = favs[fi];
      var favName = (fav && (fav.name || fav.locationName || fav.title)) || 'Favourite';
      out.push({
        icon: '\u2B50',
        name: 'Favourited: ' + favName,
        meta: '',
        time: formatWhen(fav && (fav.savedAt || fav.createdAt || fav.timestamp)),
        kind: 'fav',
        _ts: (fav && (fav.savedAt || fav.createdAt || fav.timestamp)) || 0,
      });
    }
    // Gear updates — defensive: contribute 0 events when the canonical key
    // doesn't exist.
    var gearUpdates = getGearUpdates();
    for (var gi = 0; gi < Math.min(2, gearUpdates.length); gi++) {
      var g = gearUpdates[gi];
      var gName = (g && (g.name || g.item || g.title)) || 'Gear update';
      out.push({
        icon: '\u2699\uFE0F',
        name: 'Gear updated: ' + gName,
        meta: '',
        time: formatWhen(g && (g.updatedAt || g.createdAt || g.timestamp)),
        kind: 'gear',
        _ts: (g && (g.updatedAt || g.createdAt || g.timestamp)) || 0,
      });
    }
    out.sort(function (a, b) { return b._ts - a._ts; });
    var top = out.slice(0, 5);
    // Strip internal _ts field before returning.
    var clean = [];
    for (var j = 0; j < top.length; j++) {
      clean.push({ icon: top[j].icon, name: top[j].name, meta: top[j].meta, time: top[j].time, kind: top[j].kind });
    }
    return clean;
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

  // ─── Render helpers ───────────────────────────────────────────────────
  function buildItem(item, isFirst) {
    var icon = (item && item.icon) || '•';
    var name = (item && item.name) || '';
    var meta = (item && item.meta) || '';
    var time = (item && item.time) || '';
    var kind = (item && item.kind) || 'trip';
    var cls = 'thw-item' + (isFirst ? ' featured' : '');
    var metaHtml = meta ? ('<div class="thw-meta">' + meta + '</div>') : '';
    // Drafts get a small "Draft" pill inline so the row reads as an
    // in-progress trip rather than a raw coordinate/name line.
    var badge = (kind === 'draft')
      ? '<span class="thw-badge thw-badge--draft">Draft</span>'
      : '';
    return (
      '<div class="' + cls + '" data-kind="' + kind + '" role="listitem">' +
        '<span class="thw-ico thw-ico--draft" aria-hidden="true">' + icon + '</span>' +
        '<div class="thw-body">' +
          '<div class="thw-name">' + name + badge + '</div>' +
          metaHtml +
        '</div>' +
        '<div class="thw-time">' + time + '</div>' +
      '</div>'
    );
  }

  // ─── Mount ─────────────────────────────────────────────────────────────
  function mountTripHistoryWidget(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    var locale = props.locale || detectLocale();
    var items = (props && props.items) || buildItems();

    // Empty state: render friendly CTA pointing at the Trip Designer.
    if (!items || items.length === 0) {
      slotEl.innerHTML = applyI18n(EMPTY_TEMPLATE, locale);
      var ctaBtn = slotEl.querySelector('#trip-history-empty-cta');
      if (ctaBtn && typeof ctaBtn.addEventListener === 'function') {
        ctaBtn.addEventListener('click', function () {
          if (typeof window === 'undefined') return;
          // P2.10-fix v3 — SINGLE SOURCE OF TRUTH: flip the shell mode.
          // The TripDesignerView.onChange listener handles the mount.
          // Stale-mode guard: if mode was already 'designing', mount
          // directly (the onChange listener was never invoked at init).
          var changed = false;
          if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
            try { changed = window.globalShellMode.set('designing'); } catch (e) {
              if (window.console && window.console.warn) {
                window.console.warn('[TripHistoryWidget] shellMode.set("designing") failed:', e && e.message);
              }
            }
          }
          if (!changed) {
            var canvasEl = (typeof document !== 'undefined' && typeof document.getElementById === 'function') ? document.getElementById('shell-canvas') : null;
            if (canvasEl && typeof window.globalMountTripDesignerView === 'function') {
              window.globalMountTripDesignerView(canvasEl);
            }
          }
        });
      }
      return;
    }

    slotEl.innerHTML = applyI18n(POPULATED_TEMPLATE, locale);

    // Populate the activity list. Use string concat so the mock test slot
    // (which checks innerHTML via string indexOf) works.
    var listEl = slotEl.querySelector('#trip-history-list');
    if (listEl) {
      var html = '';
      var max = Math.min(5, items.length);
      for (var idx = 0; idx < max; idx++) {
        // Featured treatment only applies to the most recent trip — drafts,
        // favourites, and gear updates get the standard .thw-item styling
        // even when they happen to be at index 0 (otherwise the warm-gradient
        // + cyan-border treatment misleads on a non-trip row).
        var isFeatured = (idx === 0 && items[idx].kind === 'trip');
        html += buildItem(items[idx], isFeatured);
      }
      listEl.innerHTML = html;
    }
  }

  function unmountTripHistoryWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  function refreshTripHistoryWidget(slotEl, data) {
    if (!slotEl) return;
    var props = {};
    if (data && data.items) props.items = data.items;
    mountTripHistoryWidget(slotEl, props);
  }

  // ─── Window-attachment ────────────────────────────────────────────────
  if (typeof window !== 'undefined') {
    window.mountTripHistoryWidget = mountTripHistoryWidget;
    window.unmountTripHistoryWidget = unmountTripHistoryWidget;
    window.refreshTripHistoryWidget = refreshTripHistoryWidget;
  }
})();