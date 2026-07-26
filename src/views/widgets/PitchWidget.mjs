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
      /<([a-zA-Z][a-zA-Z0-9]*)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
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
    // Canonical path: globalLocationStore (same pattern as ConditionsWidget).
    if (typeof window !== 'undefined' && window.globalLocationStore) {
      try {
        var flat = window.globalLocationStore.getHomeLocationFlat();
        if (flat && typeof flat.lat === 'number') return flat;
      } catch (_) {}
    }
    // Fallback: read directly from localStorage (matches ConditionsFullWidget).
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var coordRaw = window.localStorage.getItem('user_location_coords');
        if (coordRaw) {
          var c = JSON.parse(coordRaw);
          if (c && typeof c.lat === 'number' && typeof c.lon === 'number') {
            var name = window.localStorage.getItem('user_location_name') || '';
            return { lat: c.lat, lon: c.lon, name: name };
          }
        }
      }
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
      window.cachedRpc('getCurrentWeather', args, 'live', false)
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
      window.BaseWidget.container(
        window.BaseWidget.header('🏕️', 'Pitch Guide', null, { titleId: 'pitch-widget-title', i18nKey: 'widget.title.pitchGuide' }) +
        '<div style="text-align:center;padding:24px 16px;">' +
          '<div style="font-size:32px;margin-bottom:10px;opacity:0.6;">⛺</div>' +
          '<div style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:14px;color:var(--text-primary,#f8fafc);margin-bottom:4px;">No location set</div>' +
          '<p style="font-size:11px;color:var(--text-secondary,#94a3b8);margin:0;">' + T.setLocation + '</p>' +
        '</div>',
        'pitch-widget',
        { labelledBy: 'pitch-widget-title' }
      );

    slotEl.innerHTML = applyI18n(emptyTemplate, locale);

    function render(w) {
      if (!w) {
        slotEl.innerHTML = applyI18n(
          window.BaseWidget.container(
            window.BaseWidget.header('🏕️', 'Pitch Guide', null, { titleId: 'pitch-widget-title', i18nKey: 'widget.title.pitchGuide' }) +
            '<div style="text-align:center;padding:24px 16px;">' +
              '<div style="font-size:32px;margin-bottom:10px;opacity:0.6;">📡</div>' +
              '<div style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:14px;color:var(--text-primary,#f8fafc);margin-bottom:4px;">Weather data unavailable</div>' +
              '<p style="font-size:11px;color:var(--text-secondary,#94a3b8);margin:0;">' + T.weatherUnavailable + '</p>' +
            '</div>',
            'pitch-widget',
            { labelledBy: 'pitch-widget-title' }
          ),
          locale
        );
        return;
      }

      // Normalize: cachedRpc('getCurrentWeather') returns {current:{wind, temp, ...}}
      // Merge .current onto w so both flat (wind/temp) and top-level
      // (isNight/moonrise/moonset) properties work in generateAdvice.
      if (w && w.current) {
        for (var k in w.current) {
          if (w.current.hasOwnProperty(k) && !(k in w)) { w[k] = w.current[k]; }
        }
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

      var severityLabel = severity.charAt(0).toUpperCase() + severity.slice(1);

      // Gauge fill percentages (clamped 0-100)
      var windPct = Math.min(100, Math.round(wind / 40 * 100));
      var tempPct = Math.min(100, Math.round(temp / 40 * 100));
      var rainPct = Math.min(100, Math.round(rain / 80 * 100));
      var humPct = Math.min(100, Math.round(humidity));

      // Stat values
      var windVal = Math.round(wind) + ' km/h';
      var tempVal = Math.round(temp) + '°';
      var rainVal = Math.round(rain) + '%';
      var humVal = Math.round(humidity) + '%';

      // ── Build advice items with visual styling ──
      var adviceHtml = items.map(function (item) {
        var isPitch = item.type === 'pitch';
        var borderColor = isPitch ? severityColor.border : 'rgba(255,255,255,0.04)';
        var bgColor = isPitch ? severityColor.bg : 'transparent';
        var leftAccent = isPitch ? '3px solid ' + severityColor.text : 'none';
        var paddingLeft = isPitch ? '10px' : '0';
        return '<div style="display:flex;align-items:flex-start;gap:8px;padding:7px ' + paddingLeft + ';border-left:' + leftAccent + ';border-bottom:1px solid ' + borderColor + ';background:' + bgColor + ';border-radius:' + (isPitch ? '8px' : '0') + ';' + (isPitch ? 'margin:2px 0;' : '') + '">' +
               '<span aria-hidden="true" style="font-size:16px;flex-shrink:0;margin-top:0;">' + item.icon + '</span>' +
               '<div style="flex:1;min-width:0;">' +
                 '<div style="font-size:11px;font-weight:' + (isPitch ? '800' : '600') + ';color:var(--text-primary,#f8fafc);line-height:1.3;">' + item.label + '</div>' +
                 (item.detail ? '<div style="font-size:9.5px;color:var(--text-secondary,#94a3b8);margin-top:2px;line-height:1.35;">' + item.detail + '</div>' : '') +
               '</div>' +
             '</div>';
      }).join('');

      // ── Canonical BaseWidget header with severity badge as meta ──
      var severityMeta = '<span class="w-meta" style="background:' + severityColor.bg + ';color:' + severityColor.text + ';border:1px solid ' + severityColor.border + ';">' + severityColor.icon + ' ' + severityLabel + '</span>';
      var h = window.BaseWidget.header('🏕️', 'Pitch Guide', null, {
        titleId: 'pitch-widget-title',
        metaHtml: severityMeta,
        i18nKey: 'widget.title.pitchGuide'
      });

      // Mini-preview: weather icon + severity + pitch type
      var mp = '<div class="widget-mini-preview" style="gap:10px;">' +
        '<span style="font-size:18px;" aria-hidden="true">' + weatherIcon.icon + '</span>' +
        '<span style="font-family:Outfit,sans-serif;font-weight:800;font-size:12px;color:' + severityColor.text + ';">' + severityLabel + '</span>' +
        '<span style="font-family:Outfit,sans-serif;font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc);">' + pitchType + '</span>' +
      '</div>';

      // ── Summary row: weather icon + pitch recommendation ──
      var summaryRow = '<div id="pitch-toggle" role="button" tabindex="0" aria-expanded="true" style="display:flex;align-items:center;gap:8px;cursor:pointer;user-select:none;padding:4px 0;margin-top:-2px;margin-bottom:2px;">' +
        '<span aria-hidden="true" style="font-size:20px;width:28px;text-align:center;flex-shrink:0;">' + weatherIcon.icon + '</span>' +
        '<span style="flex:1;font-size:11px;font-weight:600;color:' + severityColor.text + ';">' + pitchType + '</span>' +
      '</div>';

      // Stats row with gauge fills
      var stats =
        '<div style="display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;padding:2px 0 6px;">' +
          '<div class="pitch-gauge" style="flex:1;min-width:64px;background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:8px 6px;text-align:center;">' +
            '<div style="font-size:18px;margin-bottom:1px;line-height:1;">💨</div>' +
            '<div style="font-family:\'Outfit\',sans-serif;font-size:14px;font-weight:800;color:var(--text-primary,#f8fafc);">' + windVal + '</div>' +
            '<div class="pitch-gauge-track" style="width:100%;height:3px;background:rgba(255,255,255,0.08);border-radius:99px;margin:3px 0 1px;overflow:hidden;">' +
              '<div style="width:' + windPct + '%;height:100%;border-radius:99px;background:var(--accent,#06b6d4);transition:width 0.4s ease;"></div>' +
            '</div>' +
            '<div style="font-size:8px;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.4px;font-weight:700;">Wind</div>' +
          '</div>' +
          '<div class="pitch-gauge" style="flex:1;min-width:64px;background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:8px 6px;text-align:center;">' +
            '<div style="font-size:18px;margin-bottom:1px;line-height:1;">🌡️</div>' +
            '<div style="font-family:\'Outfit\',sans-serif;font-size:14px;font-weight:800;color:var(--text-primary,#f8fafc);">' + tempVal + '</div>' +
            '<div class="pitch-gauge-track" style="width:100%;height:3px;background:rgba(255,255,255,0.08);border-radius:99px;margin:3px 0 1px;overflow:hidden;">' +
              '<div style="width:' + tempPct + '%;height:100%;border-radius:99px;background:var(--warning,#f59e0b);transition:width 0.4s ease;"></div>' +
            '</div>' +
            '<div style="font-size:8px;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.4px;font-weight:700;">Temp</div>' +
          '</div>' +
          '<div class="pitch-gauge" style="flex:1;min-width:64px;background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:8px 6px;text-align:center;">' +
            '<div style="font-size:18px;margin-bottom:1px;line-height:1;">💧</div>' +
            '<div style="font-family:\'Outfit\',sans-serif;font-size:14px;font-weight:800;color:var(--text-primary,#f8fafc);">' + rainVal + '</div>' +
            '<div class="pitch-gauge-track" style="width:100%;height:3px;background:rgba(255,255,255,0.08);border-radius:99px;margin:3px 0 1px;overflow:hidden;">' +
              '<div style="width:' + rainPct + '%;height:100%;border-radius:99px;background:#3b82f6;transition:width 0.4s ease;"></div>' +
            '</div>' +
            '<div style="font-size:8px;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.4px;font-weight:700;">Rain</div>' +
          '</div>' +
          '<div class="pitch-gauge" style="flex:1;min-width:64px;background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:8px 6px;text-align:center;">' +
            '<div style="font-size:18px;margin-bottom:1px;line-height:1;">💨</div>' +
            '<div style="font-family:\'Outfit\',sans-serif;font-size:14px;font-weight:800;color:var(--text-primary,#f8fafc);">' + humVal + '</div>' +
            '<div class="pitch-gauge-track" style="width:100%;height:3px;background:rgba(255,255,255,0.08);border-radius:99px;margin:3px 0 1px;overflow:hidden;">' +
              '<div style="width:' + humPct + '%;height:100%;border-radius:99px;background:#a78bfa;transition:width 0.4s ease;"></div>' +
            '</div>' +
            '<div style="font-size:8px;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.4px;font-weight:700;">Humidity</div>' +
          '</div>' +
        '</div>';

      // Advice container with items
      var adviceSection = '<div style="display:flex;flex-direction:column;gap:4px;padding:6px 0 0;">' +
        '<div style="display:flex;align-items:center;gap:6px;padding:4px 0 2px;">' +
          '<span style="font-size:8px;font-weight:700;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.8px;">Recommendations</span>' +
          '<span style="flex:1;height:1px;background:rgba(255,255,255,0.05);"></span>' +
        '</div>' +
        adviceHtml +
      '</div>';

      // Body wrapper (collapsible)
      var body = '<div id="pitch-body" style="overflow:hidden;transition:max-height 0.3s ease,opacity 0.25s ease;max-height:600px;opacity:1;">' +
        stats + adviceSection +
      '</div>';

      var html = applyI18n(window.BaseWidget.container(h + mp + summaryRow + body, 'pitch-widget', { labelledBy: 'pitch-widget-title' }), locale);

      slotEl.innerHTML = html;

      // ── Wire toggle ──
      var toggle = slotEl.querySelector('#pitch-toggle');
      var bodyEl = slotEl.querySelector('#pitch-body');
      var _bodyVisible = true;

      function toggleBody() {
        _bodyVisible = !_bodyVisible;
        if (_bodyVisible) {
          bodyEl.style.maxHeight = '600px';
          bodyEl.style.opacity = '1';
        } else {
          bodyEl.style.maxHeight = '0';
          bodyEl.style.opacity = '0';
        }
        toggle.setAttribute('aria-expanded', String(_bodyVisible));
      }

      if (toggle) {
        toggle.addEventListener('click', toggleBody);
        toggle.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            toggleBody();
          }
        });
      }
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
