/**
 * LastAdventureWidget.mjs — P2.1 PR-N — dashboard Last Adventure widget.
 * =====================================================================
 *
 * Single Responsibility: render the "Last Adventure" card showing the
 * user's most recent trip log. With an empty state when no trips exist
 * (drives a CTA back into the Trip Designer flow once P3.1 ships).
 *
 * Mount contract (SRP, mirrors DashboardView + sibling widgets):
 *   window.mountLastAdventureWidget(slotEl, props) → fills slot.innerHTML
 *     props.trip: override the trip log (for tests + manual injection)
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *   window.unmountLastAdventureWidget(slotEl)        → clears slot
 *   window.refreshLastAdventureWidget(slotEl, data)  → re-fetches + re-renders
 *
 * Service wiring (defensive):
 *   - Reads the real client-side trip cache localStorage
 *     'trip_dialed_pastLogs_cache' (latest entry = most recent trip).
 *
 * Empty state CTA: same gate as the hero + Quick Action — uses
 * window.__tripDesignerReady + window.globalShellMode.set('designing')
 * once P3.1 ships. Until then, the CTA click is a no-op with a
 * console.warn trace.
 *
 * Conventions (mirrors DashboardView.mjs + sibling widgets + AGENTS.md):
 *   - NO `import` statements (GAS include-pipeline gotcha).
 *   - NO `export` statements (window-attached; tests use vm.runInContext).
 *
 * Tests: src/views/widgets/LastAdventureWidget.tests.js
 */

(function () {
  'use strict';

  // ─── Templates ────────────────────────────────────────────────────────
  const POPULATED_TEMPLATE =
    '<div class="widget" role="region" aria-labelledby="last-adventure-title">' +
      '<div class="w-h">' +
        '<span class="w-emoji" aria-hidden="true">🥾</span>' +
        '<span class="w-title" id="last-adventure-title" data-i18n="dashboard.widget.lastAdventure.title"></span>' +
        '<span class="w-meta" data-bind="last-adventure-when">—</span>' +
      '</div>' +
      '<div class="adv-card">' +
        '<div class="adv-img" aria-hidden="true">⛰️</div>' +
        '<div class="adv-body">' +
          '<h3 class="adv-name" data-bind="last-adventure-name">—</h3>' +
          '<div class="adv-meta" data-bind="last-adventure-meta">—</div>' +
          '<div class="adv-stats">' +
            '<span><strong data-bind="last-adventure-km">—</strong> ' +
              '<span data-i18n="dashboard.widget.lastAdventure.km"></span></span>' +
            '<span><strong data-bind="last-adventure-elev">—</strong> ' +
              '<span data-i18n="dashboard.widget.lastAdventure.elev"></span></span>' +
            '<span><strong data-bind="last-adventure-weight">—</strong> ' +
              '<span data-i18n="dashboard.widget.lastAdventure.weight"></span></span>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';

  const EMPTY_TEMPLATE =
    '<div class="widget last-adventure-empty" role="region" aria-labelledby="last-adventure-empty-title">' +
      '<div class="w-h">' +
        '<span class="w-emoji" aria-hidden="true">🥾</span>' +
        '<span class="w-title" id="last-adventure-empty-title" data-i18n="dashboard.widget.lastAdventure.title"></span>' +
      '</div>' +
      '<div class="last-adventure-empty-body">' +
        '<p class="last-adventure-empty-text" data-i18n="dashboard.widget.lastAdventure.empty"></p>' +
        '<button type="button" class="dashboard-qa-btn dashboard-qa-primary" id="last-adventure-empty-cta" ' +
                'aria-label="Plan your first adventure">' +
          '<span data-i18n="dashboard.widget.lastAdventure.emptyCta"></span>' +
        '</button>' +
      '</div>' +
    '</div>';

  // ─── i18n walker (flat-only) ──────────────────────────────────────────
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

  // ─── Service accessors (defensive) ────────────────────────────────────
  // D.7 PR-N: Try TripLogsRepository.getAll() first (canonical source from
  // MongoDB), then fall back to the localStorage cache.
  function getRecentLog() {
    if (typeof window === 'undefined') return null;
    // Priority 1: TripLogsRepository (canonical, MongoDB-backed)
    try {
      var repo = window.TripLogsRepository;
      if (repo && typeof repo.getAll === 'function') {
        var all = repo.getAll().slice();
        if (Array.isArray(all) && all.length > 0) {
          // Sort by endTs/startTs/date descending, return most recent.
          all.sort(function (a, b) {
            var ta = a.endTs || a.startTs || a.date || 0;
            var tb = b.endTs || b.startTs || b.date || 0;
            return tb - ta;
          });
          return all[0];
        }
      }
    } catch (_) { /* fall through to localStorage */ }
    // Priority 2: localStorage cache (legacy path)
    try {
      var raw = window.localStorage && window.localStorage.getItem('trip_dialed_pastLogs_cache');
      if (!raw) return null;
      var logs = JSON.parse(raw);
      if (Array.isArray(logs) && logs.length > 0) return logs[0];
    } catch (_) { /* fall through */ }
    return null;
  }

  // ─── Render helpers ───────────────────────────────────────────────────
  function formatWhen(ts) {
    if (typeof ts !== 'number' || !isFinite(ts)) return '—';
    try {
      const d = new Date(ts * (ts > 1e11 ? 1 : 1000));
      const now = new Date();
      const diffMs = now.getTime() - d.getTime();
      const days = Math.floor(diffMs / (1000 * 60 * 60 * 24));
      if (days < 1) return 'today';
      if (days < 2) return 'yesterday';
      if (days < 7) return days + ' days ago';
      if (days < 30) return Math.floor(days / 7) + ' weeks ago';
      return Math.floor(days / 30) + ' months ago';
    } catch (_) {
      return '—';
    }
  }

  function formatKm(km) {
    if (typeof km !== 'number' || !isFinite(km)) return '—';
    return Math.round(km) + ' km';
  }

  function formatElev(m) {
    if (typeof m !== 'number' || !isFinite(m)) return '—';
    return Math.round(m).toLocaleString() + ' m';
  }

  function formatKg(kg) {
    if (typeof kg !== 'number' || !isFinite(kg)) return '—';
    return kg.toFixed(1) + ' kg';
  }

  // ─── Mount ─────────────────────────────────────────────────────────────
  function mountLastAdventureWidget(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    const locale = props.locale || detectLocale();

    // Resolve the trip (props override defensively).
    const trip = props.trip || getRecentLog();

    if (!trip) {
      slotEl.innerHTML = applyI18n(EMPTY_TEMPLATE, locale);
      // Wire the empty-state CTA — same gate as hero + Quick Action.
      const ctaBtn = slotEl.querySelector('#last-adventure-empty-cta');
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
                window.console.warn('[LastAdventureWidget] shellMode.set("designing") failed:', e && e.message);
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

    const setText = function (sel, val) {
      const el = slotEl.querySelector('[data-bind="' + sel + '"]');
      if (el) el.textContent = String(val);
    };

    setText('last-adventure-when', formatWhen(trip.endTs || trip.startTs || trip.date));
    setText('last-adventure-name', trip.name || trip.locationName || 'Adventure');
    const metaParts = [];
    if (trip.date || trip.startTs) {
      try {
        const d = new Date((trip.date || trip.startTs) * (trip.date > 1e11 ? 1 : 1000));
        const monthNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
        metaParts.push('📅 ' + monthNames[d.getMonth()] + ' ' + d.getDate());
      } catch (_) {}
    }
    if (trip.locationName || trip.region) metaParts.push(trip.locationName || trip.region);
    setText('last-adventure-meta', metaParts.length ? metaParts.join(' · ') : '—');
    setText('last-adventure-km', formatKm(trip.km || trip.distanceKm || trip.distance));
    setText('last-adventure-elev', formatElev(trip.elevationGain || trip.elev || trip.elevation));
    setText('last-adventure-weight', formatKg(trip.baseWeight || trip.packWeight));
  }

  function unmountLastAdventureWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  function refreshLastAdventureWidget(slotEl, data) {
    if (!slotEl) return;
    const props = {};
    if (data && data.trip) props.trip = data.trip;
    mountLastAdventureWidget(slotEl, props);
  }

  // ─── Window-attachment ────────────────────────────────────────────────
  if (typeof window !== 'undefined') {
    window.mountLastAdventureWidget = mountLastAdventureWidget;
    window.unmountLastAdventureWidget = unmountLastAdventureWidget;
    window.refreshLastAdventureWidget = refreshLastAdventureWidget;
  }
})();