/**
 * NearEventsWidget.mjs — dashboard "Near Events" widget.
 * ======================================================
 * Shows interesting things happening today or soon:
 *   - Sunset/sunrise times
 *   - Upcoming celestial events (eclipses, meteor showers, etc.)
 *   - Seasonal markers (solstice, equinox)
 *   - Golden hour windows
 *
 * Mount contract:
 *   window.mountNearEventsWidget(slotEl, props) → fills slot.innerHTML
 *   window.unmountNearEventsWidget(slotEl) → clears slot
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  var TEMPLATE =
    '<style>' + NE_CSS + '</style>' +
    window.BaseWidget.container(
      window.BaseWidget.header('🔭', 'Near Events', null, {
        titleId: 'ne-widget-title',
        metaHtml: '<span class="w-meta" data-bind="ne-count" style="background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.25);color:#fbbf24;padding:2px 8px;border-radius:999px;font-size:10px;font-weight:800;">0</span>',
        i18nKey: 'widget.title.nearEvents'
      }) +
      '<div class="widget-mini-preview" style="gap:10px;">' +
        '<span style="font-size:18px;" aria-hidden="true">🔭</span>' +
        '<span data-bind="ne-count" style="font-family:Outfit,sans-serif;font-weight:800;font-size:14px;color:var(--text-primary,#f8fafc);">0</span>' +
        '<span data-bind="ne-first-event" style="font-size:10px;color:var(--text-secondary,#94a3b8);">--</span>' +
      '</div>' +
      '<div class="ne-list" data-bind="ne-list" style="display:flex;flex-direction:column;gap:8px;">' +
        '<div class="ne-empty" data-bind="ne-empty" style="text-align:center;padding:12px 0;font-size:11px;color:var(--text-tertiary,#64748b);">Loading events...</div>' +
      '</div>',
      'near-events-widget',
      { labelledBy: 'ne-widget-title' }
    );

  var NE_CSS = ''
    + '.ne-card{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:10px;cursor:default;transition:background 0.2s ease,border-color 0.2s ease,box-shadow 0.2s ease}'
    + '.ne-card:hover{background:rgba(255,255,255,0.05);border-color:rgba(255,255,255,0.12)}'
    + '.ne-card.is-today{border-color:rgba(6,182,212,0.35);background:rgba(6,182,212,0.06);animation:ne-today-pulse 2.4s ease-in-out infinite}'
    + '@keyframes ne-today-pulse{0%,100%{box-shadow:0 0 0 0 rgba(6,182,212,0)}40%{box-shadow:0 0 0 6px rgba(6,182,212,0.12)}}'
    + '.ne-ico{font-size:20px;line-height:1;flex-shrink:0;margin-top:1px}'
    + '.ne-body{flex:1;min-width:0}'
    + '.ne-title{font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:Outfit,sans-serif;line-height:1.3;margin-bottom:2px}'
    + '.ne-desc{font-size:10px;color:var(--text-secondary,#94a3b8);line-height:1.4}'
    + '.ne-urgency{font-size:9px;font-weight:800;padding:3px 8px;border-radius:999px;flex-shrink:0;margin-top:1px;letter-spacing:0.2px;text-transform:uppercase}'
    + '.ne-urgency.today{color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.25)}'
    + '.ne-urgency.tomorrow{color:var(--warning,#f59e0b);background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.25)}'
    + '.ne-urgency.future{color:var(--text-secondary,#94a3b8);background:rgba(148,163,184,0.10);border:1px solid rgba(148,163,184,0.18)}'
    + '@media (prefers-reduced-motion:reduce){.ne-card.is-today{animation:none!important}}';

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
      '<span class="ne-ico" aria-hidden="true">' + event.emoji + '</span>' +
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
    var emptyEl = slotEl.querySelector('[data-bind="ne-empty"]');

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
        var tomorrow = new Date(today.getTime() + 86400000);
        var nextWeek = new Date(today.getTime() + 7 * 86400000);

        for (var i = 0; i < astro.events.length; i++) {
          var ev = astro.events[i];
          var evDate = new Date(ev.date);
          if (isNaN(evDate.getTime())) continue;

          var days = Math.ceil((evDate - today) / (1000 * 60 * 60 * 24));
          if (days < 0 || days > 7) continue;

          var urgency = days === 0 ? 'today' : (days === 1 ? 'tomorrow' : 'future');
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
            urgency: urgency,
            daysUntil: days,
            desc: days === 0 ? 'Today' : 'In ' + days + ' day' + (days !== 1 ? 's' : '')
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
      var firstEventEl = slotEl.querySelector('[data-bind="ne-first-event"]');
      if (firstEventEl && events.length > 0) firstEventEl.textContent = events[0].name || '';

      if (listEl) {
        if (events.length === 0) {
          listEl.innerHTML = '<div style="text-align:center;padding:10px 0;font-size:10px;color:var(--text-tertiary,#64748b);">No upcoming events</div>';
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
