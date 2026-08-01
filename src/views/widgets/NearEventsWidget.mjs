/**
 * NearEventsWidget.mjs — dashboard "Near Events" widget.
 * ======================================================
 * Shows interesting things happening today or soon:
 *   - Sunset/sunrise times
 *   - Upcoming celestial events (eclipses, meteor showers, etc.)
 *   - Seasonal markers (solstice, equinox)
 *   - Golden hour windows
 *
 * Reskin (2026-07): design-token pass — night-sky hero banner with a
 * starfield medallion, per-event-type tinted icon tiles, hover-lift cards,
 * and prefers-reduced-motion respect. Public contract unchanged:
 *   window.mountNearEventsWidget(slotEl, props) → fills slot.innerHTML
 *   window.unmountNearEventsWidget(slotEl)     → clears slot
 *   data-binds: ne-count / ne-first-event / ne-list / ne-empty
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  // ── Self-contained widget CSS (declared BEFORE the template so the
  //    <style> tag never receives `undefined` — the original file had
  //    TEMPLATE reference NE_CSS before its var declaration) ──────────
  var NE_CSS = ''
    // ── Hero banner — night-sky gradient + rotating starfield ──
    + '.ne-hero{position:relative;display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:var(--radius,12px);border:1px solid rgba(167,139,250,0.22);background:linear-gradient(135deg,rgba(167,139,250,0.10) 0%,rgba(6,182,212,0.06) 55%,rgba(245,158,11,0.05) 100%),rgba(7,10,19,0.6);overflow:hidden;margin-bottom:10px}'
    // Faint scan-line grid (subtle texture, no extra DOM)
    + '.ne-hero::before{content:"";position:absolute;inset:0;background:repeating-linear-gradient(0deg,rgba(255,255,255,0.03) 0 1px,transparent 1px 26px),repeating-linear-gradient(90deg,rgba(255,255,255,0.03) 0 1px,transparent 1px 26px);pointer-events:none}'
    // Starfield — box-shadow dots on a rotating pseudo-element (same
    // technique as LunarPhaseWidget's .lunar-emoji-wrap star layers)
    + '.ne-hero::after{content:"";position:absolute;inset:-20px;background:transparent;border-radius:50%;box-shadow:'
      + '10px 14px 0 0 rgba(255,255,255,0.45),'
      + '48px 20px 0 0 rgba(255,255,255,0.32),'
      + '90px 12px 0 0 rgba(255,255,255,0.4),'
      + '140px 30px 0 0 rgba(255,255,255,0.3),'
      + '190px 16px 0 0 rgba(255,255,255,0.35),'
      + '58px 52px 0 0 rgba(255,255,255,0.28),'
      + '120px 64px 0 0 rgba(255,255,255,0.36),'
      + '170px 74px 0 0 rgba(255,255,255,0.3),'
      + '30px 78px 0 0 rgba(255,255,255,0.26),'
      + '212px 58px 0 0 rgba(255,255,255,0.33);'
      + 'animation:ne-stars-drift 16s linear infinite;pointer-events:none}'
    + '@keyframes ne-stars-drift{0%{transform:rotate(0)}100%{transform:rotate(360deg)}}'
    // Frosted 🔭 medallion
    + '.ne-medal{position:relative;z-index:1;display:flex;align-items:center;justify-content:center;width:44px;height:44px;flex-shrink:0;border-radius:50%;font-size:22px;background:linear-gradient(135deg,rgba(167,139,250,0.22),rgba(6,182,212,0.14));border:1px solid rgba(167,139,250,0.4);box-shadow:0 0 14px rgba(167,139,250,0.25),inset 0 1px 0 rgba(255,255,255,0.08)}'
    + '.ne-hero-body{position:relative;z-index:1;flex:1;min-width:0}'
    + '.ne-hero-tag{font-size:8.5px;font-weight:800;letter-spacing:1.2px;text-transform:uppercase;color:var(--accent-purple,#a78bfa);margin-bottom:2px}'
    + '.ne-hero-name{font-family:Outfit,sans-serif;font-weight:800;font-size:13.5px;color:var(--text-primary,#f8fafc);line-height:1.3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
    + '.ne-hero-count{position:relative;z-index:1;flex-shrink:0;font-family:Outfit,sans-serif;font-weight:800;font-size:11px;color:var(--warning,#f59e0b);background:rgba(245,158,11,0.14);border:1px solid rgba(245,158,11,0.3);padding:3px 9px;border-radius:999px}'
    // ── Event list + cards ──
    + '.ne-list{display:flex;flex-direction:column;gap:8px}'
    + '.ne-card{display:flex;align-items:center;gap:10px;padding:9px 11px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.07);border-radius:var(--radius-sm,8px);cursor:default;transition:background 0.18s ease,border-color 0.18s ease,transform 0.18s ease,box-shadow 0.18s ease}'
    + '.ne-card:hover{background:rgba(255,255,255,0.055);border-color:rgba(255,255,255,0.14);transform:translateY(-1px);box-shadow:0 8px 20px rgba(0,0,0,0.28)}'
    + '.ne-card.is-today{border-color:rgba(6,182,212,0.45);background:linear-gradient(90deg,rgba(6,182,212,0.12),rgba(255,255,255,0.03));animation:ne-today-glow 2.6s ease-in-out infinite}'
    + '@keyframes ne-today-glow{0%,100%{box-shadow:0 0 0 0 rgba(6,182,212,0)}50%{box-shadow:0 0 0 5px rgba(6,182,212,0.10)}}'
    // Per-type icon tiles (design-token tints)
    + '.ne-tile{display:flex;align-items:center;justify-content:center;width:34px;height:34px;flex-shrink:0;border-radius:10px;font-size:16px;border:1px solid rgba(255,255,255,0.09);background:rgba(255,255,255,0.04)}'
    + '.ne-tile-sun{background:rgba(245,158,11,0.16);border-color:rgba(245,158,11,0.3)}'
    + '.ne-tile-golden{background:rgba(251,146,60,0.16);border-color:rgba(251,146,60,0.3)}'
    + '.ne-tile-season{background:rgba(16,185,129,0.16);border-color:rgba(16,185,129,0.3)}'
    + '.ne-tile-meteor{background:rgba(167,139,250,0.18);border-color:rgba(167,139,250,0.32)}'
    + '.ne-tile-eclipse{background:rgba(148,163,184,0.16);border-color:rgba(148,163,184,0.28)}'
    + '.ne-tile-neo{background:rgba(239,68,68,0.14);border-color:rgba(239,68,68,0.28)}'
    + '.ne-tile-planet{background:rgba(59,130,246,0.16);border-color:rgba(59,130,246,0.3)}'
    + '.ne-tile-moon{background:rgba(6,182,212,0.16);border-color:rgba(6,182,212,0.3)}'
    + '.ne-tile-default{background:rgba(245,158,11,0.12);border-color:rgba(245,158,11,0.22)}'
    + '.ne-body{flex:1;min-width:0}'
    + '.ne-title{font-size:11.5px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:Outfit,sans-serif;line-height:1.3;margin-bottom:2px}'
    + '.ne-desc{font-size:10px;color:var(--text-secondary,#94a3b8);line-height:1.4}'
    // Urgency pills
    + '.ne-urgency{font-size:8.5px;font-weight:800;padding:3px 8px;border-radius:999px;flex-shrink:0;letter-spacing:0.3px;text-transform:uppercase}'
    + '.ne-urgency.today{color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.28)}'
    + '.ne-urgency.tomorrow{color:var(--warning,#f59e0b);background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.28)}'
    + '.ne-urgency.future{color:var(--text-secondary,#94a3b8);background:rgba(148,163,184,0.10);border:1px solid rgba(148,163,184,0.18)}'
    // Empty state
    + '.ne-empty{text-align:center;padding:14px 8px;font-size:10.5px;color:var(--text-tertiary,#64748b)}'
    // Mini (collapsed) preview
    + '.ne-mini{display:flex;align-items:center;gap:10px}'
    + '.ne-mini-ico{display:flex;align-items:center;justify-content:center;width:30px;height:30px;flex-shrink:0;border-radius:9px;font-size:15px;background:linear-gradient(135deg,rgba(167,139,250,0.2),rgba(6,182,212,0.12));border:1px solid rgba(167,139,250,0.3)}'
    + '.ne-mini-count{font-family:Outfit,sans-serif;font-weight:800;font-size:13px;color:var(--text-primary,#f8fafc)}'
    + '.ne-mini-first{font-size:10px;color:var(--text-secondary,#94a3b8);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;min-width:0}'
    // Reduced-motion: kill decorative animation + hover lift
    + '@media (prefers-reduced-motion:reduce){.ne-hero::after,.ne-card.is-today{animation:none!important}.ne-card{transition:none!important}}';

  var TEMPLATE = (function () {
    var h = window.BaseWidget.header('🔭', 'Near Events', null, {
      titleId: 'ne-widget-title',
      i18nKey: 'widget.title.nearEvents'
    });
    return '<style>' + NE_CSS + '</style>' + window.BaseWidget.container(
      h +
      '<div class="widget-mini-preview ne-mini">' +
        '<span class="ne-mini-ico" aria-hidden="true">🔭</span>' +
        '<span class="ne-mini-count" data-bind="ne-count">0</span>' +
        '<span class="ne-mini-first" data-bind="ne-first-event">--</span>' +
      '</div>' +
      '<div class="ne-hero">' +
        '<span class="ne-medal" aria-hidden="true">🔭</span>' +
        '<div class="ne-hero-body">' +
          '<div class="ne-hero-tag" data-i18n="dashboard.widget.nearEvents.hero">Sky Watch</div>' +
          '<div class="ne-hero-name" data-bind="ne-first-event">--</div>' +
        '</div>' +
        '<span class="ne-hero-count" data-bind="ne-count">0</span>' +
      '</div>' +
      '<div class="ne-list" data-bind="ne-list">' +
        '<div class="ne-empty" data-bind="ne-empty">Loading events…</div>' +
      '</div>',
      'near-events-widget',
      { labelledBy: 'ne-widget-title' }
    );
  })();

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

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/\"/g, '&quot;');
  }

  function getLocation() {
    try {
      if (typeof window !== 'undefined' && window.appDataStore && window.appDataStore.getHomeLocation) {
        var loc = window.appDataStore.getHomeLocation();
        if (loc && loc.lat != null && loc.lon != null) return loc;
      }
    } catch (_) {}
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem('user_location_coords');
        if (raw) {
          var parsed = JSON.parse(raw);
          if (parsed && typeof parsed.lat === 'number' && typeof parsed.lon === 'number') return parsed;
        }
      }
    } catch (_) {}
    return { lat: 40.41, lon: -3.70, name: 'Current Location' };
  }

  function getSeasonInfo(date) {
    var m = date.getMonth();
    var d = date.getDate();
    var y = date.getFullYear();

    var seasons = {
      spring: { name: 'Spring Equinox', date: new Date(y, 2, 20), emoji: '🌱' },
      summer: { name: 'Summer Solstice', date: new Date(y, 5, 20), emoji: '☀️' },
      autumn: { name: 'Autumn Equinox', date: new Date(y, 8, 22), emoji: '🍂' },
      winter: { name: 'Winter Solstice', date: new Date(y, 11, 21), emoji: '❄️' }
    };

    var current = null;
    var next = null;
    var seasonNames = Object.keys(seasons);
    for (var i = 0; i < seasonNames.length; i++) {
      var s = seasons[seasonNames[i]];
      if (s.date <= date) current = s;
      if (!next && s.date > date) next = s;
    }
    if (!next) next = seasons.spring;
    next.date = new Date(next.date.getFullYear() + 1, next.date.getMonth(), next.date.getDate());

    return { current: current, next: next };
  }

  function getGoldenHour(sunrise, sunset) {
    var events = [];
    if (sunrise) {
      events.push({
        name: 'Sunrise',
        time: sunrise,
        emoji: '🌅',
        type: 'sun',
        urgency: 'today'
      });
      events.push({
        name: 'Golden Hour (morning)',
        time: sunrise,
        emoji: '🌄',
        type: 'golden',
        urgency: 'today'
      });
    }
    if (sunset) {
      events.push({
        name: 'Golden Hour (evening)',
        time: sunset,
        emoji: '🌇',
        type: 'golden',
        urgency: 'today'
      });
      events.push({
        name: 'Sunset',
        time: sunset,
        emoji: '🌇',
        type: 'sun',
        urgency: 'today'
      });
    }
    return events;
  }

  function formatTime(isoStr) {
    if (!isoStr) return null;
    try {
      var d = new Date(isoStr);
      if (isNaN(d.getTime())) return null;
      var h = d.getHours();
      var m = d.getMinutes();
      var ampm = h >= 12 ? 'PM' : 'AM';
      h = h % 12 || 12;
      return h + ':' + (m < 10 ? '0' : '') + m + ' ' + ampm;
    } catch (_) { return null; }
  }

  function daysUntil(targetDate) {
    var now = new Date();
    now.setHours(0, 0, 0, 0);
    var target = new Date(targetDate);
    target.setHours(0, 0, 0, 0);
    var diff = Math.ceil((target - now) / (1000 * 60 * 60 * 24));
    return diff;
  }

  // Map an event type to its tinted tile modifier class.
  function _tileClass(type) {
    var t = String(type || '');
    if (t === 'sun') return 'ne-tile-sun';
    if (t === 'golden') return 'ne-tile-golden';
    if (t === 'season') return 'ne-tile-season';
    if (t === 'meteor') return 'ne-tile-meteor';
    if (t === 'eclipse') return 'ne-tile-eclipse';
    if (t === 'neo') return 'ne-tile-neo';
    if (t === 'planet') return 'ne-tile-planet';
    if (t === 'moon') return 'ne-tile-moon';
    return 'ne-tile-default';
  }

  function buildEventCard(event) {
    var urgencyLabel = '';
    if (event.urgency === 'today') urgencyLabel = 'Today';
    else if (event.urgency === 'tomorrow') urgencyLabel = 'Tomorrow';
    else if (event.daysUntil != null) urgencyLabel = event.daysUntil + 'd';

    var timeStr = event.time || '';
    var title = event.name;
    if (timeStr) title += ' · ' + timeStr;

    var isTodayClass = event.urgency === 'today' ? ' is-today' : '';
    return '<div class="ne-card' + isTodayClass + '">' +
      '<span class="ne-tile ' + _tileClass(event.type) + '" aria-hidden="true">' + event.emoji + '</span>' +
      '<div class="ne-body">' +
        '<div class="ne-title">' + _esc(title) + '</div>' +
        '<div class="ne-desc">' + _esc(event.desc || '') + '</div>' +
      '</div>' +
      (urgencyLabel ? '<span class="ne-urgency ' + _esc(event.urgency) + '">' + _esc(urgencyLabel) + '</span>' : '') +
    '</div>';
  }

  function mountNearEventsWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    slotEl.innerHTML = applyI18n(TEMPLATE, locale);

    var listEl = slotEl.querySelector('[data-bind="ne-list"]');
    var countEls = slotEl.querySelectorAll('[data-bind="ne-count"]');

    var events = [];
    var now = new Date();

    var season = getSeasonInfo(now);
    if (season.next) {
      var days = daysUntil(season.next.date);
      var urgency = days <= 0 ? 'today' : (days === 1 ? 'tomorrow' : 'future');
      events.push({
        name: season.next.name,
        emoji: season.next.emoji,
        type: 'season',
        urgency: urgency,
        daysUntil: days,
        desc: 'In ' + days + ' day' + (days !== 1 ? 's' : '')
      });
    }

    var weatherPromise = Promise.resolve(null);
    try {
      if (typeof window !== 'undefined' && window.API && typeof window.API.rpc === 'function') {
        var loc = getLocation();
        weatherPromise = Promise.resolve(
          window.cachedRpc('getCurrentWeather', { lat: loc.lat, lon: loc.lon, name: loc.name || '' }, 'live', false)
        ).then(function (res) {
          if (res === null || typeof res !== 'object' || res.error) return null;
          return res;
        }).catch(function () { return null; });
      }
    } catch (_) {}

    var astroPromise = Promise.resolve(null);
    try {
      if (typeof window !== 'undefined' && window.API && typeof window.API.rpc === 'function') {
        var loc2 = getLocation();
        astroPromise = Promise.resolve(
          window.cachedRpc('getAstroEventsData', { lat: loc2.lat, lon: loc2.lon, name: loc2.name || '' }, 'live', false)
        ).then(function (res) {
          if (res === null || typeof res !== 'object' || res.error) return null;
          return res;
        }).catch(function () { return null; });
      }
    } catch (_) {}

    Promise.all([weatherPromise, astroPromise]).then(function (results) {
      var weather = results[0];
      var astro = results[1];

      if (weather) {
        var goldenEvents = getGoldenHour(weather.sunrise, weather.sunset);
        events = events.concat(goldenEvents);
      }

      if (astro && astro.events && Array.isArray(astro.events)) {
        var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

        for (var i = 0; i < astro.events.length; i++) {
          var ev = astro.events[i];
          var evDate = new Date(ev.date);
          if (isNaN(evDate.getTime())) continue;

          var days2 = Math.ceil((evDate - today) / (1000 * 60 * 60 * 24));
          if (days2 < 0 || days2 > 7) continue;

          var urgency2 = days2 === 0 ? 'today' : (days2 === 1 ? 'tomorrow' : 'future');
          var typeEmoji = '✨';
          if (ev.type === 'meteor') typeEmoji = '🌠';
          else if (ev.type === 'eclipse') typeEmoji = '🌑';
          else if (ev.type === 'neo') typeEmoji = '☄️';
          else if (ev.type === 'planet') typeEmoji = '🪐';
          else if (ev.type === 'moon') typeEmoji = '🌙';

          events.push({
            name: ev.name,
            emoji: typeEmoji,
            type: ev.type,
            urgency: urgency2,
            daysUntil: days2,
            desc: days2 === 0 ? 'Today' : 'In ' + days2 + ' day' + (days2 !== 1 ? 's' : '')
          });
        }
      }

      events.sort(function (a, b) {
        var order = { today: 0, tomorrow: 1, future: 2 };
        var ua = order[a.urgency] || 3;
        var ub = order[b.urgency] || 3;
        if (ua !== ub) return ua - ub;
        return (a.daysUntil || 0) - (b.daysUntil || 0);
      });

      events = events.slice(0, 4);

      for (var ci = 0; ci < countEls.length; ci++) countEls[ci].textContent = String(events.length);
      var firstEls = slotEl.querySelectorAll('[data-bind="ne-first-event"]');
      for (var fe = 0; fe < firstEls.length; fe++) {
        firstEls[fe].textContent = (events.length > 0 && events[0].name) ? events[0].name : '--';
      }

      if (listEl) {
        if (events.length === 0) {
          listEl.innerHTML = '<div class="ne-empty">No upcoming events</div>';
        } else {
          var html = '';
          for (var j = 0; j < events.length; j++) {
            html += buildEventCard(events[j]);
          }
          listEl.innerHTML = html;
        }
      }
    });
  }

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

  function unmountNearEventsWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountNearEventsWidget = mountNearEventsWidget;
    window.unmountNearEventsWidget = unmountNearEventsWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('NearEvents', {
        mount: mountNearEventsWidget,
        unmount: unmountNearEventsWidget
      });
    }
  }
})();
