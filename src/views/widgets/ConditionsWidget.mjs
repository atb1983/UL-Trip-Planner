/**
 * ConditionsWidget.mjs — P2.1 PR-N — dashboard Conditions widget.
 * ===============================================================
 *
 * Single Responsibility: render the "Today's Conditions" card showing
 * temperature, feels-like, wind, rain, UV, and sunset time at the
 * user's home location. With an empty state when no home location
 * is set (per Phase 104 PR-N home-location prompt pattern).
 *
 * Mount contract (SRP, mirrors DashboardView + QuickActionWidget):
 *   window.mountConditionsWidget(slotEl, props) → fills slot.innerHTML
 *     props.weather: override weather data (for tests + manual injection)
 *     props.homeLocation: override {lat, lng} (for tests + manual injection)
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *   window.unmountConditionsWidget(slotEl)        → clears slot
 *   window.refreshConditionsWidget(slotEl, data)  → re-fetches + re-renders
 *
 * Service wiring (defensive):
 *   - window.Preferences.get('homeLocation') → {lat, lng} | null
 *   - window.WeatherService.getForecast(lat, lng) → weather object | null
 *
 * Empty state: when homeLocation is missing, the widget renders a friendly
 * CTA pointing at the existing globalHandleLocationBadgeClick (Phase 104
 * PR-N) so the user can establish their base without leaving the dashboard.
 *
 * Conventions (mirrors DashboardView.mjs + QuickActionWidget.mjs + AGENTS.md):
 *   - NO `import` statements (GAS include-pipeline gotcha).
 *   - NO `export` statements (window-attached; tests use vm.runInContext).
 *
 * Tests: src/views/widgets/ConditionsWidget.tests.js
 */

(function () {
  'use strict';

  // ─── Templates ────────────────────────────────────────────────────────
  // Two states: populated (with weather data) and empty (no home location).
  const POPULATED_TEMPLATE =
    '<div class="widget" role="region" aria-labelledby="conditions-widget-title">' +
      '<div class="w-h">' +
        '<span class="w-emoji" aria-hidden="true">🌡</span>' +
        '<span class="w-title" id="conditions-widget-title" data-i18n="dashboard.widget.conditions.title"></span>' +
        '<span class="w-meta" data-bind="conditions-location">📍 —</span>' +
      '</div>' +
      '<div class="conditions-temp-row">' +
        '<span class="cond-temp" data-bind="conditions-temp">—</span>' +
        '<span class="conditions-feels" data-bind="conditions-feels">—</span>' +
      '</div>' +
      '<div class="cond-grid">' +
        '<div class="cond-cell"><div class="k" data-i18n="dashboard.widget.conditions.cell.wind"></div>' +
          '<div class="v" data-bind="conditions-wind">—</div></div>' +
        '<div class="cond-cell"><div class="k" data-i18n="dashboard.widget.conditions.cell.rain"></div>' +
          '<div class="v" data-bind="conditions-rain">—</div></div>' +
        '<div class="cond-cell"><div class="k" data-i18n="dashboard.widget.conditions.cell.uv"></div>' +
          '<div class="v" data-bind="conditions-uv">—</div></div>' +
        '<div class="cond-cell"><div class="k" data-i18n="dashboard.widget.conditions.cell.sun"></div>' +
          '<div class="v mono" data-bind="conditions-sun">—</div></div>' +
      '</div>' +
    '</div>';

  const EMPTY_TEMPLATE =
    '<div class="widget conditions-empty" role="region" aria-labelledby="conditions-empty-title">' +
      '<div class="w-h">' +
        '<span class="w-emoji" aria-hidden="true">📍</span>' +
        '<span class="w-title" id="conditions-empty-title" data-i18n="dashboard.widget.conditions.title"></span>' +
      '</div>' +
      '<div class="conditions-empty-body">' +
        '<p class="conditions-empty-text" data-i18n="dashboard.widget.conditions.empty"></p>' +
        '<button type="button" class="dashboard-qa-btn" id="conditions-set-location-btn" ' +
                'aria-label="Set home location to enable weather conditions">' +
          '<span data-i18n="dashboard.widget.conditions.emptyCta"></span>' +
        '</button>' +
      '</div>' +
    '</div>';

  // ─── i18n walker (flat-only, mirrors DashboardView.applyI18n) ──────────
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
  function getHomeLocation() {
    if (typeof window === 'undefined') return null;
    try {
      const prefs = window.Preferences;
      if (prefs && typeof prefs.get === 'function') {
        const loc = prefs.get('homeLocation');
        if (loc && typeof loc.lat === 'number' && typeof loc.lng === 'number') return loc;
        if (loc && typeof loc.latitude === 'number' && typeof loc.longitude === 'number') {
          return { lat: loc.latitude, lng: loc.longitude, name: loc.name };
        }
      }
    } catch (_) { /* fall through */ }
    return null;
  }

  function getWeather(lat, lng) {
    if (typeof window === 'undefined') return null;
    try {
      const svc = window.WeatherService;
      if (svc && typeof svc.getForecast === 'function') return svc.getForecast(lat, lng);
    } catch (_) { /* fall through */ }
    return null;
  }

  // ─── Render helpers ───────────────────────────────────────────────────
  function formatTemp(t) {
    if (typeof t !== 'number' || !isFinite(t)) return '—';
    return Math.round(t) + '°';
  }

  function formatPct(p) {
    if (typeof p !== 'number' || !isFinite(p)) return '—';
    return Math.round(p) + '%';
  }

  // Wind is a scalar km/h value (NOT a percentage). Using formatPct here
  // would render "18% km/h" — kept separate so the two never collide.
  function formatWind(w) {
    if (typeof w !== 'number' || !isFinite(w)) return '—';
    return Math.round(w) + ' km/h';
  }

  function formatTime(ts) {
    if (typeof ts !== 'number' || !isFinite(ts) || ts <= 0) return '—';
    try {
      const d = new Date(ts * (ts > 1e11 ? 1 : 1000));
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      return hh + ':' + mm;
    } catch (_) {
      return '—';
    }
  }

  // ─── Mount ─────────────────────────────────────────────────────────────
  function mountConditionsWidget(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    const locale = props.locale || detectLocale();

    // Resolve home location + weather (props override defensively).
    const homeLocation = props.homeLocation || getHomeLocation();
    const weather = props.weather || (homeLocation ? getWeather(homeLocation.lat, homeLocation.lng) : null);

    // Render: empty state OR populated state.
    if (!homeLocation || !weather) {
      slotEl.innerHTML = applyI18n(EMPTY_TEMPLATE, locale);
      // Wire the empty-state CTA → existing Phase 104 PR-N location prompt.
      const ctaBtn = slotEl.querySelector('#conditions-set-location-btn');
      if (ctaBtn && typeof ctaBtn.addEventListener === 'function') {
        ctaBtn.addEventListener('click', function () {
          if (typeof window === 'undefined') return;
          if (typeof window.globalHandleLocationBadgeClick === 'function') {
            try { window.globalHandleLocationBadgeClick(); } catch (_) { /* swallow */ }
          }
        });
      }
      return;
    }

    slotEl.innerHTML = applyI18n(POPULATED_TEMPLATE, locale);

    // Post-render mutation: populate the data-bind spans.
    const setText = function (sel, val) {
      const el = slotEl.querySelector('[data-bind="' + sel + '"]');
      if (el) el.textContent = String(val);
    };

    const locLabel = homeLocation.name || (homeLocation.lat.toFixed(2) + ', ' + homeLocation.lng.toFixed(2));
    setText('conditions-location', '📍 ' + locLabel);
    setText('conditions-temp', formatTemp(weather.temp));
    setText('conditions-feels', 'feels ' + formatTemp(weather.feelsLike || weather.temp));
    setText('conditions-wind', formatWind(weather.wind));
    setText('conditions-rain', formatPct(weather.rain || weather.precipProbability));
    setText('conditions-uv', String(typeof weather.uv === 'number' ? weather.uv : '—'));
    setText('conditions-sun', formatTime(weather.sunset));
  }

  function unmountConditionsWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  function refreshConditionsWidget(slotEl, data) {
    // Live-update: re-fetch weather from the service (or use the passed data).
    if (!slotEl) return;
    const props = {};
    if (data && data.weather) props.weather = data.weather;
    if (data && data.homeLocation) props.homeLocation = data.homeLocation;
    mountConditionsWidget(slotEl, props);
  }

  // ─── Window-attachment ────────────────────────────────────────────────
  if (typeof window !== 'undefined') {
    window.mountConditionsWidget = mountConditionsWidget;
    window.unmountConditionsWidget = unmountConditionsWidget;
    window.refreshConditionsWidget = refreshConditionsWidget;
  }
})();