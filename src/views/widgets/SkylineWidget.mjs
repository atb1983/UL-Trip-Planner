/**
 * SkylineWidget — Dashboard inner widget component for solar & lunar skyline.
 * ==============================================================================
 * Renders live sun + moon position arcs, elevation curves, and rise/set times.
 * Attaches window.mountSkylineWidget and window.unmountSkylineWidget.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // ── Client-side sun-times approximation (matches inspirationWidget.js) ──
  function _approxSunTimes(lat, date) {
    var safeLat = (typeof lat === 'number' && !isNaN(lat)) ? lat : 40;
    var start = Date.UTC(date.getFullYear(), 0, 0);
    var diff = date.getTime() - start;
    var d = Math.floor(diff / 86400000);
    var deltaDeg = 23.45 * Math.sin((2 * Math.PI / 365) * (284 + d));
    var phi = safeLat * Math.PI / 180;
    var delta = deltaDeg * Math.PI / 180;
    var cosH = -Math.tan(phi) * Math.tan(delta);
    if (cosH > 1) return { sunriseMinutes: 12 * 60, sunsetMinutes: 12 * 60 + 1 };
    if (cosH < -1) return { sunriseMinutes: 0, sunsetMinutes: 24 * 60 - 1 };
    var H = (Math.acos(cosH) * 180 / Math.PI) / 15;
    var noonMinutes = 12 * 60;
    return {
      sunriseMinutes: Math.max(0, Math.min(24 * 60, Math.round(noonMinutes - H * 60))),
      sunsetMinutes: Math.max(0, Math.min(24 * 60, Math.round(noonMinutes + H * 60)))
    };
  }

  function _fmtMinutes(totalMins) {
    var h = Math.floor(totalMins / 60);
    var m = Math.floor(totalMins % 60);
    var ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return h + ':' + (m < 10 ? '0' : '') + m + ' ' + ampm;
  }

  // ── Simple moon-phase approximation (0=new, 0.5=full) ──
  function _approxMoonPhase(date) {
    // Known new moon: Jan 6, 2000 (JD 2451549.5)
    var knownNewMoon = new Date(Date.UTC(2000, 0, 6, 18, 14)).getTime();
    var synMonth = 29.53058867 * 86400000;
    var diff = date.getTime() - knownNewMoon;
    var age = ((diff % synMonth) + synMonth) % synMonth;
    var frac = age / synMonth;
    var illum = Math.round((1 - Math.cos(2 * Math.PI * frac)) / 2 * 100);
    var name = 'New Moon';
    if (frac < 0.125) name = 'New Moon';
    else if (frac < 0.25) name = 'Waxing Crescent';
    else if (frac < 0.375) name = 'First Quarter';
    else if (frac < 0.5) name = 'Waxing Gibbous';
    else if (frac < 0.625) name = 'Full Moon';
    else if (frac < 0.75) name = 'Waning Gibbous';
    else if (frac < 0.875) name = 'Last Quarter';
    else name = 'Waning Crescent';
    return { name: name, illum: illum, frac: frac };
  }

  function _readSkyData() {
    var out = {
      sunrise: '—',
      sunset: '—',
      solarNoon: '—',
      daylightHrs: '—',
      moonPhase: '—',
      moonEmoji: '🌙',
      moonIllum: 0,
      moonrise: '—',
      moonset: '—'
    };

    try {
      if (typeof window !== 'undefined') {
        var svc = window.AstroEventsService;
        if (svc && typeof svc.getSunTimes === 'function') {
          var times = svc.getSunTimes();
          if (times) {
            if (times.sunrise) out.sunrise = times.sunrise;
            if (times.sunset) out.sunset = times.sunset;
            if (times.solarNoon) out.solarNoon = times.solarNoon;
            if (times.moonPhase) out.moonPhase = times.moonPhase;
            if (typeof times.moonIllum === 'number') out.moonIllum = times.moonIllum;
            if (times.moonrise) out.moonrise = times.moonrise;
            if (times.moonset) out.moonset = times.moonset;
          }
        }
      }
    } catch (_) {}

    try {
      var raw = window.localStorage && window.localStorage.getItem('td_astro_events');
      if (raw) {
        var data = JSON.parse(raw);
        if (data) {
          if (data.sunrise) out.sunrise = data.sunrise;
          if (data.sunset) out.sunset = data.sunset;
          if (data.moonPhase) out.moonPhase = data.moonPhase;
          if (typeof data.moonIllum === 'number') out.moonIllum = data.moonIllum;
          if (data.moonrise) out.moonrise = data.moonrise;
          if (data.moonset) out.moonset = data.moonset;
        }
      }
    } catch (_) {}

    // ── Fallback: compute sun times from home location (no API needed) ──
    if (out.sunrise === '—' && typeof window !== 'undefined' && window.globalLocationStore) {
      try {
        var home = window.globalLocationStore.getHomeLocationFlat();
        if (home && typeof home.lat === 'number') {
          var st = _approxSunTimes(home.lat, new Date());
          if (st.sunriseMinutes != null && st.sunsetMinutes != null) {
            out.sunrise = _fmtMinutes(st.sunriseMinutes);
            out.sunset = _fmtMinutes(st.sunsetMinutes);
            var noonMins = Math.round((st.sunriseMinutes + st.sunsetMinutes) / 2);
            out.solarNoon = _fmtMinutes(noonMins);
            var diffMins = st.sunsetMinutes - st.sunriseMinutes;
            if (diffMins < 0) diffMins += 24 * 60;
            var hrs = Math.floor(diffMins / 60);
            var mins = Math.round(diffMins % 60);
            out.daylightHrs = hrs + 'h ' + (mins < 10 ? '0' : '') + mins + 'm';
          }
          // Moon phase from simple sine approximation
          var phase = _approxMoonPhase(new Date());
          out.moonPhase = phase.name;
          out.moonIllum = phase.illum;
          // Rough moonrise/moonset: new moon rises ~sunrise, full moon rises ~sunset
          var moonLag = (phase.frac * 24 * 60); // minutes after sunrise the moon rises (0 at new, 720 at full)
          var riseMins = st.sunriseMinutes + moonLag;
          var setMins = riseMins + 12 * 60; // moon is up ~12 hours
          if (riseMins >= 24 * 60) riseMins -= 24 * 60;
          if (setMins >= 24 * 60) setMins -= 24 * 60;
          out.moonrise = _fmtMinutes(riseMins);
          out.moonset = _fmtMinutes(setMins);
        }
      } catch (_) {}
    }

    // Moon emoji from phase name
    var phaseLower = (out.moonPhase || '').toLowerCase();
    if (phaseLower.indexOf('new') !== -1) out.moonEmoji = '🌑';
    else if (phaseLower.indexOf('waxing crescent') !== -1) out.moonEmoji = '🌒';
    else if (phaseLower.indexOf('first quarter') !== -1) out.moonEmoji = '🌓';
    else if (phaseLower.indexOf('waxing gibbous') !== -1) out.moonEmoji = '🌔';
    else if (phaseLower.indexOf('full') !== -1) out.moonEmoji = '🌕';
    else if (phaseLower.indexOf('waning gibbous') !== -1) out.moonEmoji = '🌖';
    else if (phaseLower.indexOf('last quarter') !== -1 || phaseLower.indexOf('third quarter') !== -1) out.moonEmoji = '🌗';
    else if (phaseLower.indexOf('waning crescent') !== -1) out.moonEmoji = '🌘';
    else out.moonEmoji = '🌙';

    return out;
  }

  function mountSkylineWidget(slotEl, props) {
    if (!slotEl) return;
    var sky = _readSkyData();
    var h = window.BaseWidget.header('🌇', 'Skyline & Sun Curve', null, { i18nKey: 'widget.title.skyline' });
    var miniPreview = '<div class="widget-mini-preview" style="gap:10px;">' +
      '<span style="font-size:18px;" aria-hidden="true">🌅</span>' +
      '<span style="font-family:Outfit,sans-serif;font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc);">' + _esc(sky.sunrise) + '</span>' +
      '<span style="color:var(--text-tertiary,#64748b);">→</span>' +
      '<span style="font-family:Outfit,sans-serif;font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc);">' + _esc(sky.sunset) + '</span>' +
      '<span style="margin-left:auto;font-size:10px;color:var(--text-secondary,#94a3b8);">' + _esc(sky.daylightHrs) + '</span>' +
    '</div>';
    var body = h + miniPreview +
      '<span style="font-size:10px;font-weight:700;color:#f59e0b;background:rgba(245,158,11,0.12);padding:2px 7px;border-radius:999px;">☀️ ' + _esc(sky.daylightHrs) + ' Daylight</span>' +

      // Sun path SVG
      '<div style="position:relative;height:54px;margin:6px 0 2px;">' +
      '<svg viewBox="0 0 100 40" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%;">' +
      '<path d="M2,38 Q50,-8 98,38" fill="none" stroke="rgba(251,191,36,0.5)" stroke-width="1.8"/>' +
      '</svg>' +
      '<div style="position:absolute;left:0;right:0;bottom:5%;height:1px;background:rgba(255,255,255,0.15);"></div>' +
      '<div style="position:absolute;left:55%;top:12%;width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;background:radial-gradient(circle,#fde68a,#f59e0b);box-shadow:0 0 10px rgba(251,191,36,0.8);border:2px solid #fff;"></div>' +
      '</div>' +

      '<div style="display:flex;justify-content:space-between;font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:2px;">' +
      '<span>🌅 ' + _esc(sky.sunrise) + '</span><span>☀️ ' + _esc(sky.solarNoon) + '</span><span>🌆 ' + _esc(sky.sunset) + '</span>' +
      '</div>' +

      // ── Moon section ──
      '<div style="margin-top:10px;padding-top:8px;border-top:1px solid rgba(255,255,255,0.06);">' +
        '<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">' +
          '<span style="font-size:22px;line-height:1;">' + _esc(sky.moonEmoji) + '</span>' +
          '<div>' +
            '<div style="font-size:11px;font-weight:700;color:var(--text-primary,#f8fafc);">' + _esc(sky.moonPhase) + '</div>' +
            '<div style="font-size:9px;color:var(--text-tertiary,#64748b);">' + _esc(String(sky.moonIllum)) + '% illuminated</div>' +
          '</div>' +
        '</div>' +

        // Moon arc (smaller, purple-tinted)
        '<div style="position:relative;height:36px;margin:2px 0;">' +
          '<svg viewBox="0 0 100 30" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%;">' +
          '<path d="M8,28 Q50,-4 92,28" fill="none" stroke="rgba(167,139,250,0.35)" stroke-width="1.2" stroke-dasharray="3,3"/>' +
          '</svg>' +
          '<div style="position:absolute;left:0;right:0;bottom:8%;height:1px;background:rgba(255,255,255,0.08);"></div>' +
          '<div style="position:absolute;left:38%;top:18%;width:8px;height:8px;margin:-4px 0 0 -4px;border-radius:50%;background:#e2e8f0;box-shadow:0 0 6px rgba(167,139,250,0.4);border:1px solid rgba(167,139,250,0.5);"></div>' +
        '</div>' +

        '<div style="display:flex;justify-content:space-between;font-size:10px;color:var(--text-secondary,#94a3b8);">' +
          '<span>🌙 Rise ' + _esc(sky.moonrise) + '</span><span>🌙 Set ' + _esc(sky.moonset) + '</span>' +
        '</div>' +
      '</div>';

    var html = window.BaseWidget.container(body, 'dw-card widget-skyline', { id: 'dw-skyline-card', style: 'cursor:pointer;' });

    slotEl.innerHTML = html;

    var card = slotEl.querySelector('#dw-skyline-card');
    if (card) {
      card.addEventListener('click', function () {
        if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
          window.globalShowPanel('skytime');
        }
      });
    }
  }

  function unmountSkylineWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  function refreshSkylineWidget(slotEl, props) {
    mountSkylineWidget(slotEl, props);
  }

  if (typeof window !== 'undefined') {
    window.mountSkylineWidget = mountSkylineWidget;
    window.unmountSkylineWidget = unmountSkylineWidget;
    window.refreshSkylineWidget = refreshSkylineWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('Skyline', {
        mount: mountSkylineWidget,
        unmount: unmountSkylineWidget
      });
    }
  }
})();
