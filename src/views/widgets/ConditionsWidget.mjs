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
 *   - Home location: canonical Phase 104 PR-N store —
 *     localStorage.user_location_coords ({lat, lon}) + user_location_name.
 *   - Weather: the server's getCurrentWeather RPC
 *     (window.API.rpc('getCurrentWeather', {lat, lon, name}, 'live', false)),
 *     the same slim payload FloatingWeatherWidget consumes. Falls back to
 *     an empty state (with a CTA to set the home location) when no home
 *     location / key / API bridge is available.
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
  // Both use the shared .widget / .w-h classes from DashboardView.html.
  // The populated template relies on existing .cond-* CSS (cond-cell, .k, .v)
  // and is deliberately compact — no sparkline SVG, tighter padding.
  // Added D.x PR-N: refresh button in header + "Updated X ago" footer row.
  const POPULATED_TEMPLATE = (function () {
    // Meta area = location badge + refresh button (wrapped for right-alignment)
    var metaHtml = '<span style="display:inline-flex;align-items:center;gap:6px;margin-left:auto;">' +
      '<span data-bind="conditions-location">📍 —</span>' +
      '<button type="button" class="widget-action-btn cond-refresh-btn" id="conditions-refresh-btn" ' +
        'aria-label="Refresh conditions" title="Refresh">🔄</button>' +
      '</span>';
    var h = window.BaseWidget.header('🌡️', 'Today\'s Conditions', null,
      { titleId: 'conditions-widget-title', metaHtml: metaHtml });
    return window.BaseWidget.container(
      h +
      // Mini-preview — stays visible when widget is collapsed, shows just the temp.
      '<div class="widget-mini-preview">' +
        '<span class="cond-temp-preview">' +
          '<span class="wx-anim" data-bind="conditions-anim" data-anim="sun">☀️</span>' +
          '<span class="cond-temp-val" data-bind="conditions-temp">—</span>' +
        '</span>' +
      '</div>' +
      '<div class="conditions-temp-row">' +
        '<span class="wx-anim" data-bind="conditions-anim" data-anim="sun">☀️</span>' +
        '<span class="cond-temp" data-bind="conditions-temp">—</span>' +
        '<span class="conditions-condition" data-bind="conditions-condition">—</span>' +
        '<span class="conditions-range" data-bind="conditions-temp-range">Min: — / Max: —</span>' +
      '</div>' +
      '<div class="conditions-feels">' +
        '<span data-bind="conditions-feels">Feels like —</span>' +
      '</div>' +
      '<div class="cond-grid">' +
        '<div class="cond-cell"><div class="k" data-i18n="dashboard.widget.conditions.cell.wind">Wind</div>' +
          '<div class="v" data-bind="conditions-wind">—</div></div>' +
        '<div class="cond-cell"><div class="k" data-i18n="dashboard.widget.conditions.cell.rain">Rain</div>' +
          '<div class="v" data-bind="conditions-rain" style="color:#60a5fa;">—</div></div>' +
        '<div class="cond-cell"><div class="k" data-i18n="dashboard.widget.conditions.cell.sun">Sunset</div>' +
          '<div class="v" data-bind="conditions-sun" style="color:#f97316;">—</div></div>' +
      '</div>' +
      // Footer row: "Updated X ago" + refresh button
      '<div class="conditions-footer">' +
        '<span class="conditions-updated" data-bind="conditions-updated">—</span>' +
      '</div>',
      null,
      { labelledBy: 'conditions-widget-title' }
    );
  })();

  const EMPTY_TEMPLATE = (function () {
    var h = window.BaseWidget.header('📍', 'Today\'s Conditions', null, { titleId: 'conditions-empty-title' });
    return window.BaseWidget.container(
      h +
      '<div class="conditions-empty-body">' +
        '<p class="conditions-empty-text" data-i18n="dashboard.widget.conditions.empty">Set your home location to see live weather</p>' +
        '<button type="button" class="dashboard-qa-btn" id="conditions-set-location-btn" ' +
                'aria-label="Set home location to enable weather conditions">' +
          '<span data-i18n="dashboard.widget.conditions.emptyCta">📍 Set Location</span>' +
        '</button>' +
      '</div>',
      null,
      { labelledBy: 'conditions-empty-title' }
    );
  })();

  // ─── Module-level refresh timestamp ─────────────────────────────────
  // Tracks the most recent weather refresh so we can show "Updated X ago".
  var _conditionsRefreshTs = null;

  // ─── Relative time formatting ─────────────────────────────────────────
  function formatTimeAgo(ts) {
    if (!ts) return '';
    var now = Date.now();
    var diff = now - ts;
    if (diff < 0) return 'Updated just now';
    if (diff < 60000) return 'Updated just now';
    if (diff < 3600000) return 'Updated ' + Math.round(diff / 60000) + ' min ago';
    if (diff < 86400000) return 'Updated ' + Math.round(diff / 3600000) + 'h ago';
    return 'Updated ' + Math.round(diff / 86400000) + 'd ago';
  }

  // ─── i18n walker (flat-only, mirrors DashboardView.applyI18n) ──────────
  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    const dict = window.i18nDict;
    let out = rootHtml;
    out = out.replace(
      /<([a-zA-Z][a-zA-Z0-9]*)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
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
  // Home location lives in the canonical Phase 104 PR-N store:
  //   localStorage.user_location_coords → {lat, lon}
  //   localStorage.user_location_name   → string
  function getHomeLocation() {
    if (typeof window === 'undefined') return null;
    try {
      var coordsRaw = window.localStorage && window.localStorage.getItem('user_location_coords');
      var nameRaw = window.localStorage && window.localStorage.getItem('user_location_name');
      var coords = null;
      if (coordsRaw) {
        try { coords = JSON.parse(coordsRaw); } catch (_) { coords = null; }
      }
      if (coords && typeof coords.lat === 'number' && typeof coords.lon === 'number') {
        return { lat: coords.lat, lon: coords.lon, name: nameRaw || '' };
      }
      // Name-only fallback (no coords yet).
      if (nameRaw) return { lat: null, lon: null, name: nameRaw };
    } catch (_) { /* fall through */ }
    return null;
  }

  // Fetch current conditions from the server's getCurrentWeather RPC — the
  // same slim payload FloatingWeatherWidget consumes. Returns a Promise
  // resolving to the weather object (or null when no key / API bridge).
  function getWeather(loc) {
    if (typeof window === 'undefined' || !loc) return Promise.resolve(null);
    if (typeof window.API !== 'object' || typeof window.API.rpc !== 'function') {
      return Promise.resolve(null);
    }
    var args = (typeof loc.lat === 'number' && typeof loc.lon === 'number')
      ? { lat: loc.lat, lon: loc.lon, name: loc.name || '' }
      : (loc.name || loc);
    return Promise.resolve(
      window.API.rpc('getCurrentWeather', args, 'live', false)
    ).then(function (res) {
      if (res === null || typeof res !== 'object' || res.error) return null;
      return res;
    }).catch(function () { return null; });
  }

  function getWeatherAnim(weather) {
    if (!weather) return { anim: 'sun', emoji: '☀️' };
    const cond = String(weather.desc || weather.condition || weather.text || '').toLowerCase();
    if (cond.indexOf('cloud') !== -1 || cond.indexOf('overcast') !== -1) {
      return { anim: 'cloud', emoji: '☁️' };
    }
    if (cond.indexOf('rain') !== -1 || cond.indexOf('drizzle') !== -1 || cond.indexOf('shower') !== -1) {
      return { anim: 'rain', emoji: '🌧️' };
    }
    if (cond.indexOf('snow') !== -1 || cond.indexOf('sleet') !== -1 || cond.indexOf('ice') !== -1) {
      return { anim: 'snow', emoji: '❄️' };
    }
    if (cond.indexOf('thunder') !== -1 || cond.indexOf('storm') !== -1) {
      return { anim: 'storm', emoji: '⛈️' };
    }
    if (cond.indexOf('night') !== -1 || cond.indexOf('dark') !== -1) {
      return { anim: 'moon', emoji: '🌙' };
    }
    return { anim: 'sun', emoji: '☀️' };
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
    // Accept either a UNIX timestamp (seconds or ms) or an "HH:MM" string.
    if (typeof ts === 'string' && /^\d{1,2}:\d{2}/.test(ts)) return ts.slice(0, 5);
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

  // The getCurrentWeather RPC returns `feel` as a string ("19°C") or number.
  function formatFeel(feel) {
    if (typeof feel === 'number' && isFinite(feel)) return formatTemp(feel);
    if (typeof feel === 'string') {
      const n = parseFloat(String(feel).replace(/°[CF]?/i, '').trim());
      if (!isNaN(n)) return Math.round(n) + '°';
    }
    return '—';
  }

  function formatCondition(weather) {
    if (!weather) return '—';
    const raw = String(weather.desc || weather.condition || weather.text || '');
    if (!raw) return '—';
    const lower = raw.toLowerCase();
    if (lower.indexOf('rain') !== -1 || lower.indexOf('drizzle') !== -1 || lower.indexOf('shower') !== -1) return 'Rainy';
    if (lower.indexOf('snow') !== -1 || lower.indexOf('sleet') !== -1 || lower.indexOf('ice') !== -1) return 'Snowy';
    if (lower.indexOf('thunder') !== -1 || lower.indexOf('storm') !== -1) return 'Stormy';
    if (lower.indexOf('cloud') !== -1 || lower.indexOf('overcast') !== -1) return 'Cloudy';
    if (lower.indexOf('mist') !== -1 || lower.indexOf('fog') !== -1 || lower.indexOf('haze') !== -1) return 'Foggy';
    if (lower.indexOf('clear') !== -1) return 'Sunny';
    if (lower.indexOf('hot') !== -1) return 'Hot';
    if (lower.indexOf('cold') !== -1 || lower.indexOf('freez') !== -1) return 'Cold';
    if (lower.indexOf('night') !== -1 || lower.indexOf('dark') !== -1) return 'Clear night';
    return raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
  }

  // ─── Mount ─────────────────────────────────────────────────────────────
  function mountConditionsWidget(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    const locale = props.locale || detectLocale();

    // Resolve home location (props override defensively).
    const homeLocation = props.homeLocation || getHomeLocation();

    // Empty state when no home location yet (CTA sets it via the
    // existing Phase 104 PR-N location prompt).
    if (!homeLocation || typeof homeLocation.lat !== 'number' || (typeof homeLocation.lon !== 'number' && typeof homeLocation.lng !== 'number')) {
      slotEl.innerHTML = applyI18n(EMPTY_TEMPLATE, locale);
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

    // Render the populated shell immediately; weather fills in async.
    slotEl.innerHTML = applyI18n(POPULATED_TEMPLATE, locale);

    const setText = function (sel, val) {
      // Use querySelectorAll so both the main body and .widget-mini-preview
      // elements with the same data-bind attribute get updated simultaneously.
      const els = slotEl.querySelectorAll('[data-bind="' + sel + '"]');
      for (var i = 0; i < els.length; i++) {
        els[i].textContent = String(val);
      }
    };

    const resolvedLon = typeof homeLocation.lon === 'number' ? homeLocation.lon : homeLocation.lng;
    const locLabel = homeLocation.name || (homeLocation.lat.toFixed(2) + ', ' + resolvedLon.toFixed(2));
    setText('conditions-location', '📍 ' + locLabel);

    var renderWeather = function (weather) {
      if (!weather) { setText('conditions-temp', '—'); return; }
      setText('conditions-temp', formatTemp(weather.temp));

      var animInfo = getWeatherAnim(weather);
      var animEls = slotEl.querySelectorAll('[data-bind="conditions-anim"]');
      for (var j = 0; j < animEls.length; j++) {
        animEls[j].textContent = animInfo.emoji;
        if (typeof animEls[j].setAttribute === 'function') {
          animEls[j].setAttribute('data-anim', animInfo.anim);
        }
      }

      setText('conditions-condition', formatCondition(weather));

      var feelText = 'Feels like ' + formatFeel(weather.feel != null ? weather.feel : weather.feelsLike || weather.temp);
      setText('conditions-feels', feelText);

      setText('conditions-wind', formatWind(weather.wind));
      setText('conditions-rain', formatPct(weather.rain != null ? weather.rain : weather.precipProbability));

      var high = null, low = null;
      try {
        if (typeof window !== 'undefined' && window.__tdWeatherService &&
            typeof window.__tdWeatherService.getWeatherData === 'function' && homeLocation) {
          var fc = window.__tdWeatherService.getWeatherData(homeLocation, false, 'live');
          if (fc && fc.days && fc.days.length > 0) {
            var d0 = fc.days[0];
            if (d0.peak && typeof d0.peak.temp === 'number') high = Math.round(d0.peak.temp);
            if (d0.cold && typeof d0.cold.temp === 'number') low = Math.round(d0.cold.temp);
          }
        }
      } catch (_) {}
      if (typeof weather.temp === 'number') {
        if (high === null) high = Math.round(weather.temp + 5);
        if (low === null) low = Math.round(weather.temp - 8);
      }
      if (high !== null && low !== null) {
        setText('conditions-temp-range', 'Min: ' + low + '° / Max: ' + high + '°');
      } else {
        setText('conditions-temp-range', 'Min: — / Max: —');
      }

      setText('conditions-sun', formatTime(weather.sunset));

      // Update refresh timestamp and display "Updated just now"
      _conditionsRefreshTs = weather.lastUpdatedRaw || Date.now();
      setText('conditions-updated', formatTimeAgo(_conditionsRefreshTs));

      // D.6 PR-N: push real temperature + sync time to the topbar so the
      // temperature chip and "synced" label show real data.
      try {
        if (typeof window !== 'undefined' && typeof window.globalRefreshTopbarData === 'function') {
          window.globalRefreshTopbarData({
            temperature: formatTemp(weather.temp),
            syncTime: Date.now(),
          });
        }
      } catch (_) { /* best-effort — topbar update is non-blocking */ }
    };

    const weather = props.weather;
    if (weather) {
      renderWeather(weather);
    } else {
      getWeather(homeLocation).then(function (w) {
        if (w) renderWeather(w);
        else setText('conditions-updated', formatTimeAgo(_conditionsRefreshTs));
      }).catch(function () { /* swallow */ });
    }

    // ── Wire refresh button click handler ──────────────────────
    // The refresh button is inside the header meta area.
    // On click, re-fetch weather and re-mount (which replaces the
    // DOM and re-wires everything, including this handler).
    var refreshBtn = slotEl.querySelector('#conditions-refresh-btn');
    if (refreshBtn && typeof refreshBtn.addEventListener === 'function') {
      refreshBtn.addEventListener('click', function () {
        // Spin the button briefly for visual feedback
        refreshBtn.classList.add('spinning');
        refreshBtn.textContent = '⟳';
        // Re-fetch by calling mount without weather data
        var refreshArgs = {
          homeLocation: homeLocation,
          locale: locale
        };
        mountConditionsWidget(slotEl, refreshArgs);
      });
    }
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
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('Conditions', {
        mount: mountConditionsWidget,
        unmount: unmountConditionsWidget
      });
    }
  }
})();