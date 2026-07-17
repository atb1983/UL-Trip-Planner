/**
 * RecentActivityWidget.mjs — P2.2 PR-N — dashboard Recent Activity widget.
 * ======================================================================
 *
 * Single Responsibility: render the recent-activity feed (4 most recent
 * activity items: completed trips, drafts, favourites, gear updates).
 * Per the mockup, items have: icon (emoji) + name + time.
 *
 * Mount contract (SRP, mirrors DashboardView + sibling widgets):
 *   window.mountRecentActivityWidget(slotEl, props) → fills slot.innerHTML
 *     props.data: override the activity array (for tests + manual injection)
 *       shape: [{ icon, name, time, kind }, ...] (kind: 'trip'|'draft'|'fav'|'gear')
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *   window.unmountRecentActivityWidget(slotEl)        → clears slot
 *   window.refreshRecentActivityWidget(slotEl, data)  → re-mounts with new data
 *
 * Empty state: Renders an empty-state template with "Your activity will
 * appear here" copy + "Plan a trip" CTA when the activity array is empty
 * (drives the user back to the Trip Designer — same gate as P2.1 widgets).
 *
 * Service wiring (defensive):
 *   - Reads the real client-side trip cache localStorage
 *     'trip_dialed_pastLogs_cache' (the same source FloatingRecentActivities
 *     + Onboarding_Home use). Builds the feed from each log's activity /
 *     location / distance / completedAt. Falls back to an empty array so
 *     the friendly empty-state CTA renders when the user has no trips yet.
 *
 * Conventions (mirrors DashboardView.mjs + sibling widgets + AGENTS.md):
 *   - NO `import` statements (GAS include-pipeline gotcha).
 *   - NO `export` statements (window-attached; tests use vm.runInContext).
 *   - Auto-attaches to window at module init.
 *
 * Tests: src/views/widgets/RecentActivityWidget.tests.js
 */

(function () {
  'use strict';

  // ─── Templates ────────────────────────────────────────────────────────
  const POPULATED_TEMPLATE =
    '<div class="widget recent-activity-widget" role="region" aria-labelledby="recent-activity-widget-title">' +
      '<div class="w-h">' +
        '<span class="w-emoji" aria-hidden="true">⚡</span>' +
        '<span class="w-title" id="recent-activity-widget-title" data-i18n="dashboard.widget.activity.title"></span>' +
        '<span class="w-meta" data-i18n="dashboard.widget.activity.meta"></span>' +
      '</div>' +
      '<div class="activity-list" id="recent-activity-list"></div>' +
    '</div>';

  const EMPTY_TEMPLATE =
    '<div class="widget recent-activity-widget empty" role="region" aria-labelledby="recent-activity-empty-title">' +
      '<div class="w-h">' +
        '<span class="w-emoji" aria-hidden="true">⚡</span>' +
        '<span class="w-title" id="recent-activity-empty-title" data-i18n="dashboard.widget.activity.title"></span>' +
      '</div>' +
      '<div class="recent-activity-empty-body">' +
        '<p class="recent-activity-empty-text" data-i18n="dashboard.widget.activity.empty"></p>' +
        '<button type="button" class="dashboard-qa-btn dashboard-qa-primary" id="recent-activity-empty-cta" ' +
                'aria-label="Plan your first activity">' +
          '<span data-i18n="dashboard.widget.activity.emptyCta"></span>' +
        '</button>' +
      '</div>' +
    '</div>';

  // ─── i18n walker (flat-only, mirrors sibling widgets) ────────────────
  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    const dict = window.i18nDict;
    let out = rootHtml;
    out = out.replace(
      /<([a-z0-9]+)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
      function (_match, tag, attrsBefore, key, attrsAfter, inner) {
        const value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
        return '<' + tag + attrsBefore + attrsAfter + '>' + value + '</' + tag + '>';
      }
    );
    return out;
  }

  function detectLocale() {
    if (typeof window === 'undefined') return 'en';
    try {
      const stored = window.localStorage && window.localStorage.getItem('td_locale');
      if (stored === 'en' || stored === 'es') return stored;
    } catch (_) {}
    if (typeof navigator !== 'undefined' && navigator && navigator.language) {
      const lang = String(navigator.language).slice(0, 2).toLowerCase();
      if (lang === 'en' || lang === 'es') return lang;
    }
    return 'en';
  }

  // ─── Service accessors (defensive — fall back to empty array) ────────
  // Read the real client-side trip cache (localStorage
  // 'trip_dialed_pastLogs_cache') — the same source FloatingRecentActivities
  // + Onboarding_Home use. Each entry maps to one activity row.
  function getActivity() {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage && window.localStorage.getItem('trip_dialed_pastLogs_cache');
      if (!raw) return [];
      const logs = JSON.parse(raw);
      if (!Array.isArray(logs)) return [];
      return logs.slice(0, 4).map(function (log) {
        const metaParts = [];
        if (log.locationName) metaParts.push(log.locationName);
        if (log.distance) metaParts.push(log.distance + ' km');
        const name = (log.activity || 'Past trip') + (metaParts.length ? (' · ' + metaParts.join(' · ')) : '');
        const time = formatWhen(log.completedAt || log.endTs || log.startTs || log.date);
        return { icon: '🏕️', name: name, time: time, kind: 'trip' };
      });
    } catch (_) { /* fall through */ }
    return [];
  }

  function formatWhen(ts) {
    if (typeof ts !== 'number' && typeof ts !== 'string') return '';
    let ms;
    try {
      const d = new Date(ts);
      if (isNaN(d.getTime())) return '';
      ms = d.getTime();
    } catch (_) { return ''; }
    try {
      const diff = Date.now() - ms;
      const day = 24 * 60 * 60 * 1000;
      if (diff < day) return 'Today';
      if (diff < 2 * day) return 'Yesterday';
      if (diff < 7 * day) return Math.floor(diff / day) + ' days ago';
      if (diff < 30 * day) return Math.floor(diff / (7 * day)) + ' weeks ago';
      return Math.floor(diff / (30 * day)) + ' months ago';
    } catch (_) { return ''; }
  }

  // ─── Render helpers ──────────────────────────────────────────────────
  function buildActivityItem(item) {
    // Returns HTML for one .activity-item row. Uses string concat instead
    // of createElement because the test sandbox mocks innerHTML via string.
    const icon = (item && item.icon) || '•';
    const name = (item && item.name) || '';
    const time = (item && item.time) || '';
    return (
      '<div class="activity-item">' +
        '<span class="ai-ico" aria-hidden="true">' + icon + '</span>' +
        '<div class="ai-body">' +
          '<div class="ai-name">' + name + '</div>' +
          '<div class="ai-time">' + time + '</div>' +
        '</div>' +
      '</div>'
    );
  }

  // ─── Mount ─────────────────────────────────────────────────────────────
  function mountRecentActivityWidget(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    const locale = props.locale || detectLocale();
    const activities = (props && props.data) || getActivity();

    // Empty state: render friendly CTA pointing at the Trip Designer
    // (same gate pattern as P2.1 widgets — window.__tripDesignerReady).
    if (!activities || activities.length === 0) {
      slotEl.innerHTML = applyI18n(EMPTY_TEMPLATE, locale);
      const ctaBtn = slotEl.querySelector('#recent-activity-empty-cta');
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
                window.console.warn('[RecentActivityWidget] shellMode.set("designing") failed:', e && e.message);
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
    const listEl = slotEl.querySelector('#recent-activity-list');
    if (listEl) {
      const html = activities.slice(0, 4).map(buildActivityItem).join('');
      listEl.innerHTML = html;
    }
  }

  function unmountRecentActivityWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  function refreshRecentActivityWidget(slotEl, data) {
    if (!slotEl) return;
    const props = {};
    if (data) props.data = data;
    mountRecentActivityWidget(slotEl, props);
  }

  // ─── Window-attachment ────────────────────────────────────────────────
  if (typeof window !== 'undefined') {
    window.mountRecentActivityWidget = mountRecentActivityWidget;
    window.unmountRecentActivityWidget = unmountRecentActivityWidget;
    window.refreshRecentActivityWidget = refreshRecentActivityWidget;
  }
})();