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
  const POPULATED_TEMPLATE =
    '<div class="widget" role="region" aria-labelledby="conditions-widget-title" style="background:var(--glass, rgba(15,23,42,0.55));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;padding:14px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">' +
      '<div class="w-h" style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">' +
        '<div style="display:flex;align-items:center;gap:8px;">' +
          '<span class="w-emoji" aria-hidden="true" style="font-size:18px;">🌡️</span>' +
          '<span class="w-title" id="conditions-widget-title" data-i18n="dashboard.widget.conditions.title" style="">Today\'s Conditions</span>' +
        '</div>' +
        '<span class="w-meta" data-bind="conditions-location" style="font-size:10px;font-weight:700;color:var(--accent,#06b6d4);background:rgba(6,182,212,0.1);padding:2px 7px;border-radius:999px;">📍 —</span>' +
      '</div>' +
      '<div class="conditions-temp-row" style="display:flex;align-items:baseline;gap:10px;margin:6px 0 4px;">' +
        '<span class="cond-temp" style="font-family:\'Outfit\',sans-serif;font-size:32px;font-weight:800;color:var(--text-primary,#f8fafc);"><span class="wx-anim" data-bind="conditions-anim" data-anim="sun">☀️</span><span data-bind="conditions-temp">—</span></span>' +
        '<span class="conditions-feels" style="font-size:12px;color:var(--text-secondary,#94a3b8);" data-bind="conditions-feels">Feels like —</span>' +
      '</div>' +
      '<div class="cond-spark" aria-hidden="true" style="margin:6px 0;">' +
        '<svg viewBox="0 0 100 44" preserveAspectRatio="none" style="width:100%;height:36px;display:block;">' +
          '<defs>' +
            '<linearGradient id="dbWxFill" x1="0" y1="0" x2="0" y2="1">' +
              '<stop offset="0%" stop-color="#06b6d4" stop-opacity="0.35"/>' +
              '<stop offset="100%" stop-color="#06b6d4" stop-opacity="0"/>' +
            '</linearGradient>' +
          '</defs>' +
          '<path d="M6,30 L37,22 L68,16 L99,8 L99,44 L6,44 Z" fill="url(#dbWxFill)"/>' +
          '<polyline stroke="#06b6d4" stroke-width="2" fill="none" points="6,30 37,22 68,16 99,8" />' +
          '<circle fill="#06b6d4" cx="99" cy="8" r="2.4" />' +
        '</svg>' +
      '</div>' +
      '<div class="cond-grid" style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:4px;">' +
        '<div class="cond-cell" style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:8px;padding:7px;"><div class="k" data-i18n="dashboard.widget.conditions.cell.wind" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Wind</div>' +
          '<div class="v" data-bind="conditions-wind" style="font-size:12px;font-weight:700;color:var(--text-primary,#f8fafc);">12 km/h SW</div></div>' +
        '<div class="cond-cell" style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:8px;padding:7px;"><div class="k" data-i18n="dashboard.widget.conditions.cell.rain" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Rain</div>' +
          '<div class="v" data-bind="conditions-rain" style="font-size:12px;font-weight:700;color:#60a5fa;">0%</div></div>' +
        '<div class="cond-cell" style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:8px;padding:7px;"><div class="k" data-i18n="dashboard.widget.conditions.cell.uv" style="font-size:10px;color:var(--text-secondary,#94a3b8);">UV Index</div>' +
          '<div class="v" data-bind="conditions-uv" style="font-size:12px;font-weight:700;color:#f59e0b;">8 High</div></div>' +
        '<div class="cond-cell" style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:8px;padding:7px;"><div class="k" data-i18n="dashboard.widget.conditions.cell.sun" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Sunset</div>' +
          '<div class="v mono" data-bind="conditions-sun" style="font-size:12px;font-weight:700;color:#f97316;">9:32 PM</div></div>' +
      '</div>' +
    '</div>';

  const EMPTY_TEMPLATE =
    '<div class="widget conditions-empty" role="region" aria-labelledby="conditions-empty-title" style="background:var(--glass, rgba(15,23,42,0.55));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;padding:14px;font-family:\'Inter\',sans-serif;">' +
      '<div class="w-h" style="display:flex;align-items:center;gap:8px;margin-bottom:10px;">' +
        '<span class="w-emoji" aria-hidden="true" style="font-size:18px;">📍</span>' +
        '<span class="w-title" id="conditions-empty-title" data-i18n="dashboard.widget.conditions.title" style="color:var(--text-primary,#f8fafc);">Today\'s Conditions</span>' +
      '</div>' +
      '<div class="conditions-empty-body" style="text-align:center;padding:16px 0;">' +
        '<div style="font-size:32px;margin-bottom:8px;">🌍</div>' +
        '<p class="conditions-empty-text" data-i18n="dashboard.widget.conditions.empty" style="font-size:12px;color:var(--text-secondary,#94a3b8);margin:0 0 12px;">Set your home location to see live weather</p>' +
        '<button type="button" class="dashboard-qa-btn" id="conditions-set-location-btn" ' +
                'aria-label="Set home location to enable weather conditions" style="padding:8px 16px;border-radius:8px;border:1px solid rgba(6,182,212,0.4);background:rgba(6,182,212,0.12);color:var(--accent,#06b6d4);font-size:12px;font-weight:700;cursor:pointer;">' +
          '<span data-i18n="dashboard.widget.conditions.emptyCta">📍 Set Location</span>' +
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
      const el = slotEl.querySelector('[data-bind="' + sel + '"]');
      if (el) el.textContent = String(val);
    };

    const resolvedLon = typeof homeLocation.lon === 'number' ? homeLocation.lon : homeLocation.lng;
    const locLabel = homeLocation.name || (homeLocation.lat.toFixed(2) + ', ' + resolvedLon.toFixed(2));
    setText('conditions-location', '📍 ' + locLabel);

    var renderWeather = function (weather) {
      if (!weather) { setText('conditions-temp', '—'); return; }
      setText('conditions-temp', formatTemp(weather.temp));

      var animInfo = getWeatherAnim(weather);
      var animEl = slotEl.querySelector('[data-bind="conditions-anim"]');
      if (animEl) {
        animEl.textContent = animInfo.emoji;
        if (typeof animEl.setAttribute === 'function') {
          animEl.setAttribute('data-anim', animInfo.anim);
        }
      }

      var feelText = 'feels ' + formatFeel(weather.feel != null ? weather.feel : weather.feelsLike || weather.temp);
      var desc = weather.desc || weather.condition || weather.text || '';
      if (desc) feelText += ' · ' + desc.toLowerCase();
      setText('conditions-feels', feelText);

      setText('conditions-wind', formatWind(weather.wind));
      setText('conditions-rain', formatPct(weather.rain != null ? weather.rain : weather.precipProbability));
      setText('conditions-uv', String(typeof weather.uv === 'number' ? weather.uv : '—'));
      setText('conditions-sun', formatTime(weather.sunset));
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
    if (weather) renderWeather(weather);
    else {
      getWeather(homeLocation).then(renderWeather).catch(function () { /* swallow */ });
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