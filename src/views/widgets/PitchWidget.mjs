/**
 * PitchWidget.mjs — dashboard "Pitch Guide" widget.
 * ================================================
 *
 * Visual pitch guide card with condition-based shelter recommendations,
 * wind/temp/humidity indicators, and expandable detailed advice.
 *
 * Mount contract (SRP, mirrors sibling widgets):
 *   window.mountPitchWidget(slotEl, props) → fills slot.innerHTML
 *     props.weather: override weather data (for tests + manual injection)
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *   window.unmountPitchWidget(slotEl) → clears slot
 *
 * Conventions (mirrors TipsWidget + ConditionsWidget + AGENTS.md):
 *   - NO `import` / `export` statements (GAS include-pipeline gotcha).
 *   - Window-attached; tests use vm.runInContext.
 */

(function () {
  'use strict';

  var T = {
    title: 'Pitch Guide',
    stable: 'Stable',
    moderate: 'Moderate',
    severe: 'Severe',
    extreme: 'Extreme',
    standard: 'Standard 3-Season',
    storm: 'Storm Tent',
    pyramid: 'Pyramid Tarp',
    net: 'Mesh Inner',
    solid: 'Solid Inner',
    bivy: 'Bivy / Flat Tarp',
    hdStakes: 'HD Groundhogs',
    yStakes: 'Y-Stakes',
    tiStakes: 'Ti-Stakes',
    tipTarp: 'Add drip lines',
    deepShade: 'Pitch in deep shade',
    invertBottles: 'Invert water bottles',
    secureRocks: 'Secure with extra rocks',
    digTrench: 'Dig a trench',
    meshProtection: 'Use mesh protection',
    checkGear: 'Check gear and body',
    avoidValley: 'Avoid valley bottoms',
    expectSoft: 'Expect soft ground',
    moonlight: 'Moon data',
    overnight: 'Overnight',
    setLocation: 'Set your home location to see pitch advice',
    weatherUnavailable: 'Weather data unavailable',
    tips: 'tips'
  };

  var PITCH_COLORS = {
    stable:    { bg: 'rgba(16,185,129,0.12)',  border: 'rgba(16,185,129,0.35)',  text: '#10b981', icon: '✅' },
    moderate:  { bg: 'rgba(245,158,11,0.12)',  border: 'rgba(245,158,11,0.35)',  text: '#f59e0b', icon: '⚠️' },
    severe:    { bg: 'rgba(239,68,68,0.12)',   border: 'rgba(239,68,68,0.35)',   text: '#ef4444', icon: '⛈️' },
    extreme:   { bg: 'rgba(168,85,247,0.12)',  border: 'rgba(168,85,247,0.35)',  text: '#a855f7', icon: '🚨' },
  };

  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    var dict = window.i18nDict;
    return rootHtml.replace(
      /<([a-z0-9]+)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
      function (_m, tag, b, key, a, inner) {
        var value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
        return '<' + tag + b + a + '>' + value + '</' + tag + '>';
      }
    );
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

  function getHomeLocation() {
    if (typeof window === 'undefined') return null;
    try {
      var coordsRaw = window.localStorage && window.localStorage.getItem('user_location_coords');
      var nameRaw = window.localStorage && window.localStorage.getItem('user_location_name');
      var coords = null;
      if (coordsRaw) {
        try { coords = JSON.parse(coordsRaw); } catch (_) { coords = null; }
      }
      if (coords && typeof coords.lat === 'number' && (typeof coords.lon === 'number' || typeof coords.lng === 'number')) {
        return { lat: coords.lat, lon: coords.lon || coords.lng, name: nameRaw || '' };
      }
      if (nameRaw) return { lat: null, lon: null, name: nameRaw };
    } catch (_) {}
    return null;
  }

  function fetchWeather(loc) {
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

  function getSeverity(wind, temp, rain) {
    if (wind >= 30 || temp >= 35 || rain >= 60) return 'extreme';
    if (wind >= 20 || temp <= 0 || rain >= 30) return 'severe';
    if (wind >= 12 || temp <= 8 || rain >= 10) return 'moderate';
    return 'stable';
  }

  function getPitchType(wind, temp, rain) {
    if (rain >= 40) return T.storm;
    if (wind >= 30) return T.pyramid;
    if (temp >= 28) return T.net;
    if (temp < 10 && wind >= 15) return T.solid;
    if (temp < 4) return T.bivy;
    return T.standard;
  }

  function getStakeRecommendation(wind) {
    if (wind >= 30) return { label: T.hdStakes, icon: '🪓' };
    if (wind >= 15) return { label: T.yStakes, icon: '📌' };
    return { label: T.tiStakes, icon: '🪶' };
  }

  function generateAdvice(w) {
    if (!w) return [];
    var items = [];
    var wind = typeof w.wind === 'number' ? w.wind : 0;
    var temp = typeof w.temp === 'number' ? w.temp : 20;
    var humidity = typeof w.humidity === 'number' ? w.humidity : 50;
    var rain = typeof w.rain === 'number' ? w.rain : 0;
    var isNight = !!w.isNight;

    var pitchType = getPitchType(wind, temp, rain);
    var stakes = getStakeRecommendation(wind);

    items.push({ type: 'pitch', icon: '⛺', label: pitchType, highlight: true });

    if (wind >= 15 || rain >= 40) {
      items.push({ type: 'stakes', icon: stakes.icon, label: stakes.label });
    }

    if (temp >= 28) {
      items.push({ type: 'shelter', icon: '🌬️', label: T.net, detail: 'Maximum airflow for hot conditions' });
    } else if (temp < 10 && wind >= 15) {
      items.push({ type: 'shelter', icon: '🧱', label: T.solid, detail: 'Draft protection for cold + wind' });
    } else if (temp < 4) {
      items.push({ type: 'shelter', icon: '🛏️', label: T.bivy, detail: 'Minimalist setup for extreme cold' });
    }

    if (humidity >= 85 && temp < 10) {
      items.push({ type: 'env', icon: '🏔️', label: T.avoidValley, detail: 'High condensation risk' });
    }

    if (rain >= 50 && isNight) {
      items.push({ type: 'env', icon: '🌧️', label: T.digTrench, detail: 'Divert water runoff' });
    }

    if (humidity >= 90 && isNight) {
      items.push({ type: 'env', icon: '🧶', label: T.tipTarp, detail: 'Add drip lines' });
    }

    if (isNight) {
      items.push({ type: 'night', icon: '🌙', label: T.moonlight, detail: (w.moonrise || '--') + ' / ' + (w.moonset || '--') });
    }

    if (items.length <= 1) {
      items.push({ type: 'status', icon: '✅', label: 'Conditions stable', detail: 'Standard 3-season tent recommended' });
    }

    return items;
  }

  function renderWeatherIcon(w) {
    if (!w) return { icon: '☀️', label: 'Clear' };
    var cond = String(w.desc || w.condition || w.text || '').toLowerCase();
    if (cond.indexOf('cloud') !== -1 || cond.indexOf('overcast') !== -1) return { icon: '☁️', label: 'Cloudy' };
    if (cond.indexOf('rain') !== -1 || cond.indexOf('drizzle') !== -1 || cond.indexOf('shower') !== -1) return { icon: '🌧️', label: 'Rain' };
    if (cond.indexOf('snow') !== -1 || cond.indexOf('sleet') !== -1 || cond.indexOf('ice') !== -1) return { icon: '❄️', label: 'Snow' };
    if (cond.indexOf('thunder') !== -1 || cond.indexOf('storm') !== -1) return { icon: '⛈️', label: 'Storm' };
    if (cond.indexOf('night') !== -1 || cond.indexOf('dark') !== -1) return { icon: '🌙', label: 'Night' };
    return { icon: '☀️', label: 'Clear' };
  }

  function mountPitchWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();

    var emptyTemplate =
      '<div class="pitch-widget-empty" role="region" aria-labelledby="pitch-widget-title" style="background:linear-gradient(135deg, rgba(15,23,42,0.7) 0%, rgba(30,41,59,0.5) 100%);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:14px;padding:18px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);text-align:center;">' +
        '<div style="font-size:32px;margin-bottom:8px;">🏕️</div>' +
        '<div id="pitch-widget-title" data-i18n="dashboard.widget.pitch.emptyTitle" style="font-size:13px;font-weight:700;color:var(--text-primary,#f8fafc);margin-bottom:4px;">Pitch Guide</div>' +
        '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);">' + T.setLocation + '</div>' +
      '</div>';

    var mainTemplate =
      '<details class="pitch-widget-main" role="region" aria-labelledby="pitch-widget-title" style="background:linear-gradient(135deg, rgba(15,23,42,0.7) 0%, rgba(30,41,59,0.5) 100%);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:14px;padding:0;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);overflow:hidden;">' +
        '<summary style="display:flex;align-items:center;justify-content:space-between;cursor:pointer;list-style:none;padding:14px 16px;user-select:none;">' +
          '<div style="display:flex;align-items:center;gap:10px;">' +
            '<div data-bind="pitch-hero-icon" style="width:36px;height:36px;border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:20px;background:rgba(245,158,11,0.15);border:1px solid rgba(245,158,11,0.25);">🏕️</div>' +
            '<div>' +
              '<div id="pitch-widget-title" data-i18n="dashboard.widget.pitch.title" style="font-size:13px;font-weight:700;color:var(--text-primary,#f8fafc);line-height:1.2;">Pitch Guide</div>' +
              '<div data-bind="pitch-pitch-type" style="font-size:10px;font-weight:600;color:var(--accent,#06b6d4);text-transform:uppercase;letter-spacing:0.5px;margin-top:1px;">--</div>' +
            '</div>' +
          '</div>' +
          '<div style="display:flex;align-items:center;gap:6px;">' +
            '<span data-bind="pitch-severity" class="pitch-severity-dot" style="width:8px;height:8px;border-radius:50%;background:var(--success,#10b981);box-shadow:0 0 8px rgba(16,185,129,0.5);"></span>' +
            '<svg width="12" height="12" viewBox="0 0 12 12" style="opacity:0.4;transition:transform 0.3s ease;"><path d="M3 2l3 4 3-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>' +
          '</div>' +
        '</summary>' +
        '<div class="pitch-body" style="border-top:1px solid rgba(255,255,255,0.06);">' +

          '<div style="padding:12px 16px;display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;">' +
            '<div data-bind="pitch-wind" class="pitch-stat-chip" style="flex:1;min-width:70px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:8px;text-align:center;">' +
              '<div style="font-size:16px;margin-bottom:2px;">💨</div>' +
              '<div data-bind="pitch-wind-val" style="font-family:\'Outfit\',sans-serif;font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);">--</div>' +
              '<div style="font-size:9px;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.5px;">Wind</div>' +
            '</div>' +
            '<div data-bind="pitch-temp" class="pitch-stat-chip" style="flex:1;min-width:70px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:8px;text-align:center;">' +
              '<div style="font-size:16px;margin-bottom:2px;">🌡️</div>' +
              '<div data-bind="pitch-temp-val" style="font-family:\'Outfit\',sans-serif;font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);">--</div>' +
              '<div style="font-size:9px;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.5px;">Temp</div>' +
            '</div>' +
            '<div data-bind="pitch-rain" class="pitch-stat-chip" style="flex:1;min-width:70px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:8px;text-align:center;">' +
              '<div style="font-size:16px;margin-bottom:2px;">💧</div>' +
              '<div data-bind="pitch-rain-val" style="font-family:\'Outfit\',sans-serif;font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);">--</div>' +
              '<div style="font-size:9px;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.5px;">Rain</div>' +
            '</div>' +
            '<div data-bind="pitch-humidity" class="pitch-stat-chip" style="flex:1;min-width:70px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:8px;text-align:center;">' +
              '<div style="font-size:16px;margin-bottom:2px;">💨</div>' +
              '<div data-bind="pitch-humidity-val" style="font-family:\'Outfit\',sans-serif;font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);">--</div>' +
              '<div style="font-size:9px;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.5px;">Humidity</div>' +
            '</div>' +
          '</div>' +

          '<div data-bind="pitch-advice" style="padding:0 16px 12px;display:flex;flex-direction:column;gap:6px;">' +
            '<div style="display:flex;align-items:center;gap:6px;padding:6px 0;border-top:1px dashed rgba(255,255,255,0.05);margin-top:2px;">' +
              '<span style="font-size:9px;font-weight:700;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.8px;">Advice</span>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</details>';

    slotEl.innerHTML = applyI18n(emptyTemplate, locale);

    var metaEl = slotEl.querySelector('[data-bind="pitch-meta"]');

    function render(w) {
      if (!w) {
        slotEl.innerHTML = applyI18n(emptyTemplate, locale);
        return;
      }

      var wind = typeof w.wind === 'number' ? w.wind : 0;
      var temp = typeof w.temp === 'number' ? w.temp : 20;
      var rain = typeof w.rain === 'number' ? w.rain : 0;
      var humidity = typeof w.humidity === 'number' ? w.humidity : 50;
      var severity = getSeverity(wind, temp, rain);
      var pitchType = getPitchType(wind, temp, rain);
      var severityColor = PITCH_COLORS[severity] || PITCH_COLORS.stable;
      var items = generateAdvice(w);
      var weatherIcon = renderWeatherIcon(w);

      var statChips = [
        { bind: 'pitch-wind', valBind: 'pitch-wind-val', val: Math.round(wind) + ' km/h', icon: '💨' },
        { bind: 'pitch-temp', valBind: 'pitch-temp-val', val: Math.round(temp) + '°', icon: '🌡️' },
        { bind: 'pitch-rain', valBind: 'pitch-rain-val', val: Math.round(rain) + '%', icon: '💧' },
        { bind: 'pitch-humidity', valBind: 'pitch-humidity-val', val: Math.round(humidity) + '%', icon: '💨' },
      ];

      var adviceHtml = items.map(function (item) {
        var isHighlight = item.type === 'pitch';
        return '<div style="display:flex;align-items:flex-start;gap:8px;padding:5px 0;' + (isHighlight ? '' : 'border-top:1px solid rgba(255,255,255,0.04);') + '">' +
               '<span aria-hidden="true" style="font-size:14px;flex-shrink:0;margin-top:1px;">' + item.icon + '</span>' +
               '<div style="flex:1;min-width:0;">' +
                 '<div style="font-size:11px;font-weight:600;color:var(--text-primary,#f8fafc);line-height:1.3;">' + item.label + '</div>' +
                 (item.detail ? '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:1px;">' + item.detail + '</div>' : '') +
               '</div>' +
             '</div>';
      }).join('');

      var html = applyI18n(mainTemplate, locale);

      var heroIcon = html.match(/data-bind="pitch-hero-icon"[^>]*>.*?<\/div>/s);
      if (heroIcon) {
        html = html.replace(heroIcon[0], '<div data-bind="pitch-hero-icon" style="width:36px;height:36px;border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:20px;background:' + severityColor.bg + ';border:1px solid ' + severityColor.border + ';">' + weatherIcon.icon + '</div>');
      }

      var pitchTypeEl = html.match(/data-bind="pitch-pitch-type"[^>]*>.*?<\/div>/);
      if (pitchTypeEl) {
        html = html.replace(pitchTypeEl[0], '<div data-bind="pitch-pitch-type" style="font-size:10px;font-weight:600;color:' + severityColor.text + ';text-transform:uppercase;letter-spacing:0.5px;margin-top:1px;">' + pitchType + '</div>');
      }

      var severityDot = html.match(/data-bind="pitch-severity"[^>]*>/);
      if (severityDot) {
        html = html.replace(severityDot[0], '<span data-bind="pitch-severity" class="pitch-severity-dot" style="width:8px;height:8px;border-radius:50%;background:' + severityColor.text + ';box-shadow:0 0 8px ' + severityColor.border + ';"></span>');
      }

      statChips.forEach(function (chip) {
        var re = new RegExp('data-bind="' + chip.valBind + '"[^>]*>.*?<\\/div>', 's');
        html = html.replace(re, '<div data-bind="' + chip.valBind + '" style="font-family:\'Outfit\',sans-serif;font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);">' + chip.val + '</div>');
      });

      var adviceRe = /data-bind="pitch-advice"[^>]*>.*?<\/div>/s;
      html = html.replace(adviceRe, 'data-bind="pitch-advice" style="padding:0 16px 12px;display:flex;flex-direction:column;gap:6px;">' + adviceHtml + '</div>');

      slotEl.innerHTML = html;
    }

    var weather = props.weather;
    if (weather) {
      render(weather);
    } else {
      var loc = getHomeLocation();
      if (!loc) {
        slotEl.innerHTML = applyI18n(emptyTemplate, locale);
        return;
      }
      fetchWeather(loc).then(function (w) {
        render(w);
      }).catch(function () {
        slotEl.innerHTML = applyI18n(emptyTemplate, locale);
      });
    }
  }

  function unmountPitchWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountPitchWidget = mountPitchWidget;
    window.unmountPitchWidget = unmountPitchWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('Pitch', {
        mount: mountPitchWidget,
        unmount: unmountPitchWidget
      });
    }
  }
})();
