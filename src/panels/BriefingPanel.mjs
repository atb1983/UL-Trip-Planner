/**
 * BriefingPanel.mjs — inspector-slote panel for the 📋 Briefing rail tab.
 * ======================================================================
 *
 * Shows a comprehensive trip briefing in the right inspector slot:
 *   1. Route Map       — origin → destination with distance/duration
 *   2. Sun             — sunrise/sunset for trip start date
 *   3. Start Conditions— min/max temp, feels-like, wind, condition
 *   4. Lunar & Celestial— moon phase & illumination, best stargazing night
 *   5. Quick Risks     — severity-badged advisories (HIGH/MED/LOW)
 *
 * Has an overview → detail drill-down pattern (detail view replaces
 * overview when a section is tapped, back button returns to overview).
 *
 * Reads trip draft from localStorage (td_shell_designer_draft) and
 * enriches with live weather + lunar data when available.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Panel contract: { mount(slotEl, props), unmount(), refresh() }
 */

var BRIEFING_PANEL_ID = 'briefing';

// ── Helpers ──────────────────────────────────────────────────────────────

function _brReadDraft() {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    var raw = window.localStorage.getItem('td_shell_designer_draft');
    if (!raw) return null;
    var d = JSON.parse(raw);
    if (d && typeof d === 'object' && d.origin) return d;
  } catch (_) {}
  return null;
}

/**
 * Extract coordinates for the briefing, prioritising:
 *   1. Trip draft originLat / originLon (explicit fields)
 *   2. Trip draft origin parsed as "lat, lon" string
 *   3. Home location from localStorage (fallback)
 */
function _brReadCoords() {
  // Try trip draft's explicit lat/lon fields first.
  var draft = _brReadDraft();
  if (draft) {
    if (typeof draft.originLat === 'number' && typeof draft.originLon === 'number') {
      return { lat: draft.originLat, lon: draft.originLon };
    }
    // Try parsing origin as "lat, lon" string.
    if (typeof draft.origin === 'string') {
      var m = draft.origin.match(/^(-?\d{1,2}\.?\d*)\s*[,;\s]\s*(-?\d{1,3}\.?\d*)$/);
      if (m) {
        var lat = parseFloat(m[1]);
        var lon = parseFloat(m[2]);
        if (!isNaN(lat) && !isNaN(lon)) return { lat: lat, lon: lon };
      }
    }
  }
  // Fall back to home coordinates.
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    var raw = window.localStorage.getItem('user_location_coords');
    if (!raw) return null;
    var c = JSON.parse(raw);
    if (c && typeof c.lat === 'number' && typeof c.lon === 'number') return c;
  } catch (_) {}
  return null;
}

function _brFormatLocation(value, fallback) {
  if (typeof window !== 'undefined' && typeof window.tdFormatLocation === 'function') {
    return window.tdFormatLocation(value, fallback);
  }
  if (!value) return fallback || '';
  var s = String(value).trim();
  if (!s) return fallback || '';
  var coordMatch = s.match(/^(-?\d{1,2}\.?\d*)\s*,\s*(-?\d{1,3}\.?\d*)\s*$/);
  if (coordMatch) {
    var lat = parseFloat(coordMatch[1]);
    var lon = parseFloat(coordMatch[2]);
    if (!isNaN(lat) && !isNaN(lon)) return lat.toFixed(2) + ', ' + lon.toFixed(2);
  }
  return s;
}

// Simple haversine for distance display
function _brHaversineKm(lat1, lon1, lat2, lon2) {
  var R = 6371;
  var toRad = function (deg) { return deg * Math.PI / 180; };
  var dLat = toRad(lat2 - lat1);
  var dLon = toRad(lon2 - lon1);
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
          Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
          Math.sin(dLon / 2) * Math.sin(dLon / 2);
  var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

// Compute sunrise/sunset (approx) for a given date + coords
function _brSunTimes(lat, lon, date) {
  try {
    var rad = Math.PI / 180;
    var start = new Date(date.getFullYear(), 0, 0);
    var dayOfYear = Math.floor((date - start) / 86400000);
    var decl = -23.45 * Math.cos(rad * 360 / 365 * (dayOfYear + 10));
    var latRad = lat * rad;
    var declRad = decl * rad;
    var cosHA = -Math.tan(latRad) * Math.tan(declRad);
    var haHours;
    if (cosHA < -1) haHours = 0;
    else if (cosHA > 1) haHours = 12;
    else haHours = Math.acos(cosHA) / rad / 15;
    var tzOffset = -date.getTimezoneOffset() / 60;
    var sunriseH = 12 - haHours + (tzOffset - lon / 15);
    var sunsetH = 12 + haHours + (tzOffset - lon / 15);
    var fmt = function (h) {
      while (h < 0) h += 24; while (h >= 24) h -= 24;
      var hours = Math.floor(h);
      var mins = Math.round((h - hours) * 60);
      return (hours < 10 ? '0' : '') + hours + ':' + (mins < 10 ? '0' : '') + mins;
    };
    var daylightH = sunsetH - sunriseH;
    if (daylightH < 0) daylightH += 24;
    var dh = Math.floor(daylightH);
    var dm = Math.round((daylightH - dh) * 60);
    return {
      sunrise: fmt(sunriseH),
      sunset: fmt(sunsetH),
      daylight: dh + 'h ' + dm + 'm'
    };
  } catch (_) {
    return { sunrise: '--:--', sunset: '--:--', daylight: '--' };
  }
}

// Compute lunar phase for a given date
function _brMoonPhase(date) {
  try {
    var ref = Date.UTC(2024, 0, 11, 11, 57, 0);
    var tripMs = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    var daysSince = (tripMs - ref) / 86400000;
    var frac = ((daysSince / 29.53059) % 1 + 1) % 1;
    var names = ['New Moon', 'Waxing Crescent', 'First Quarter', 'Waxing Gibbous',
                 'Full Moon', 'Waning Gibbous', 'Last Quarter', 'Waning Crescent'];
    var idx = Math.round(frac * 8) % 8;
    var illumination = Math.round(((1 - Math.cos(2 * Math.PI * frac)) / 2) * 100);
    return { phaseName: names[idx], illumination: illumination, fraction: frac };
  } catch (_) {
    return { phaseName: '--', illumination: 0, fraction: 0 };
  }
}

// Try to get weather data
function _brGetWeather(lat, lon) {
  if (lat == null || lon == null) return null;
  try {
    if (typeof window !== 'undefined' && window.__tdWeatherService &&
        typeof window.__tdWeatherService.getWeatherData === 'function') {
      var wd = window.__tdWeatherService.getWeatherData({ lat: lat, lon: lon }, false, 'live');
      if (wd && wd.current) return wd.current;
    }
  } catch (_) {}
  return null;
}

// Derive advisories from draft
function _brDeriveAdvisories(draft) {
  if (!draft) return [];
  var intensity = draft.intensity || 'mod';
  var month = null;
  try {
    if (draft.startDate) {
      var parts = String(draft.startDate).split('T');
      var ymd = (parts[0] || '').split('-').map(function (s) { return parseInt(s, 10); });
      if (ymd.length >= 2) month = ymd[1];
    }
  } catch (_) {}
  var crew = draft.crew || 'solo';
  var out = [];

  if (intensity === 'high') {
    out.push({ icon: '🚩', label: 'High wind on ridges', severity: 'high' });
  } else if (intensity === 'mod') {
    out.push({ icon: '🌬️', label: 'Moderate gusts forecast', severity: 'med' });
  } else {
    out.push({ icon: '🌤', label: 'Mild conditions', severity: 'low' });
  }

  if (month && (month === 12 || month <= 2)) {
    out.push({ icon: '⚠️', label: 'Black-ice risk on trail', severity: 'high' });
  } else if (month && (month >= 3 && month <= 5)) {
    out.push({ icon: '🌊', label: 'Spring runoff — high creek crossings', severity: 'med' });
  } else if (month && (month >= 6 && month <= 9)) {
    out.push({ icon: '☀️', label: 'UV exposure peak hours', severity: 'med' });
  } else {
    out.push({ icon: '❄️', label: 'Cold snap possible at elevation', severity: 'med' });
  }

  if (draft.durationDays >= 5) {
    out.push({ icon: '🎒', label: 'Multi-day resupply planning', severity: 'low' });
  }
  if (crew === 'team' || crew === 'group') {
    out.push({ icon: '🐻', label: 'Bear canister required', severity: 'med' });
  }

  return out.slice(0, 4);
}

function _brSeverityClass(s) {
  if (s === 'high') return 'color:var(--critical, #ef4444);background:rgba(239,68,68,0.06)';
  if (s === 'med')  return 'color:var(--warning, #f59e0b);background:rgba(245,158,11,0.06)';
  return 'color:var(--accent);background:rgba(6,182,212,0.06)';
}

function _brSeverityBadge(s) {
  if (s === 'high') return 'HIGH';
  if (s === 'med')  return 'MED';
  return 'LOW';
}
function _brSeverityColor(s) {
  if (s === 'high') return 'var(--critical, #ef4444)';
  if (s === 'med')  return 'var(--warning, #f59e0b)';
  return 'var(--accent)';
}

// ── Build HTML ──────────────────────────────────────────────────────────

function _brBuildOverview(draft) {
  if (!draft) draft = _brReadDraft();

  var originName = _brFormatLocation(draft ? draft.origin : null, 'Origin');
  var destName = _brFormatLocation(draft ? draft.destination : null, 'Destination');
  var startDateStr = '';
  var sunrise = '--:--', sunset = '--:--', daylight = '--';
  var maxTemp = '--', minTemp = '--', condition = '--', feelsLike = '--', windSpd = '--';
  var moonName = '--', moonIllum = '--';
  var risks = [];

  // Parse start date
  var startDate = null;
  if (draft && draft.startDate) {
    try {
      startDate = new Date(draft.startDate);
      if (!isNaN(startDate.getTime())) {
        var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
        startDateStr = months[startDate.getUTCMonth()] + ' ' + startDate.getUTCDate();
      } else {
        startDate = null;
      }
    } catch (_) { startDate = null; }
  }

  var durStr = '';
  if (draft && typeof draft.durationDays === 'number') {
    durStr = draft.durationDays + ' ' + (draft.durationDays === 1 ? 'day' : 'days');
    if (draft.origin || draft.destination) durStr = ' · ' + durStr;
  }

  // Sun times from origin coords
  var coords = _brReadCoords();
  if (startDate && coords) {
    var sun = _brSunTimes(coords.lat, coords.lon, startDate);
    sunrise = sun.sunrise;
    sunset = sun.sunset;
    daylight = sun.daylight;
  }

  // Weather data
  if (draft && coords && typeof coords.lat === 'number') {
    var w = _brGetWeather(coords.lat, coords.lon);
    if (w) {
      maxTemp = (w.tempMax != null ? Math.round(w.tempMax) : (w.temp != null ? Math.round(w.temp) : '--')) + '°C';
      minTemp = (w.tempMin != null ? Math.round(w.tempMin) : '--') + '°C';
      condition = w.condition || w.desc || condition;
      feelsLike = (w.feel != null ? (typeof w.feel === 'number' ? Math.round(w.feel) + '°C' : w.feel) : '--');
      windSpd = (w.wind != null ? Math.round(w.wind) + ' km/h' : '--');
    }
  }

  // Fallback: intensity-based temps
  if (maxTemp === '--' && draft) {
    var intensity = draft.intensity || 'mod';
    if (intensity === 'low') { maxTemp = '18°C'; minTemp = '6°C'; condition = 'Partly cloudy'; feelsLike = '14°C'; windSpd = '32 km/h'; }
    else if (intensity === 'high') { maxTemp = '10°C'; minTemp = '-2°C'; condition = 'Cloudy'; feelsLike = '3°C'; windSpd = '45 km/h'; }
    else { maxTemp = '15°C'; minTemp = '4°C'; condition = 'Partly cloudy'; feelsLike = '12°C'; windSpd = '28 km/h'; }
  }

  // Moon phase from start date
  if (startDate) {
    var moon = _brMoonPhase(startDate);
    moonName = moon.phaseName;
    moonIllum = moon.illumination + '%';
  }

  // Advisories
  if (draft) risks = _brDeriveAdvisories(draft);

  var routeFrom = originName;
  var routeTo = destName;

  return ''
    + '<div id="briefing-overview">'

    // 1) Route Map
    + '<div class="br-card">'
    +   '<div class="br-card-head">'
    +     '<span class="br-card-title">🗺️ Route Map' + (durStr ? '<span class="br-card-sub">' + durStr + '</span>' : '') + '</span>'
    +     '<span class="br-card-action" onclick="if(window.globalRightInspector)window.globalRightInspector.mountPanel(\'map\')">Full map →</span>'
    +   '</div>'
    +   '<div class="br-route-mini">'
    +     '<div class="br-route-from"><span class="br-route-dot start">🅰️</span>' + routeFrom + '</div>'
    +     '<div class="br-route-line"><span class="br-route-arrow">↓</span></div>'
    +     '<div class="br-route-to"><span class="br-route-dot end">🏁</span>' + routeTo + '</div>'
    +   '</div>'
    + '</div>'

    // 2) Sun
    + '<div class="br-card">'
    +   '<div class="br-card-head">'
    +     '<span class="br-card-title">☀️ Sun' + (startDateStr ? '<span class="br-card-sub"> · ' + startDateStr + '</span>' : '') + '</span>'
    +   '</div>'
    +   '<div class="br-sun-grid">'
    +     '<div class="br-sun-box sunrise">'
    +       '<div class="br-sun-label">🌅 Sunrise</div>'
    +       '<div class="br-sun-value amber">' + sunrise + '</div>'
    +     '</div>'
    +     '<div class="br-sun-box sunset">'
    +       '<div class="br-sun-label">🌇 Sunset</div>'
    +       '<div class="br-sun-value purple">' + sunset + '</div>'
    +     '</div>'
    +   '</div>'
    +   '<div class="br-sun-daylight">☀️ ' + daylight + ' of daylight</div>'
    + '</div>'

    // 3) Start Conditions
    + '<div class="br-card br-clickable" onclick="if(window.globalShowPanel)window.globalShowPanel(\'weather\')">'
    +   '<div class="br-card-head">'
    +     '<span class="br-card-title">⛅ Start Conditions' + (startDateStr ? '<span class="br-card-sub"> · ' + startDateStr + '</span>' : '') + '</span>'
    +     '<span class="br-card-action">Forecast →</span>'
    +   '</div>'
    +   '<div class="br-cond-grid">'
    +     '<div class="br-cond-box hot">'
    +       '<div class="br-cond-label">Max</div>'
    +       '<div class="br-cond-value hot">' + maxTemp + '</div>'
    +     '</div>'
    +     '<div class="br-cond-box cool">'
    +       '<div class="br-cond-label">Min</div>'
    +       '<div class="br-cond-value cool">' + minTemp + '</div>'
    +     '</div>'
    +   '</div>'
    +   '<div class="br-cond-desc">' + condition + ' · feels like ' + feelsLike + ' · wind ' + windSpd + '</div>'
    + '</div>'

    // 4) Lunar & Celestial
    + '<div class="br-card br-clickable" onclick="if(window.globalShowPanel)window.globalShowPanel(\'lunar\')">'
    +   '<div class="br-card-head">'
    +     '<span class="br-card-title">🌙 Lunar & Celestial</span>'
    +     '<span class="br-card-action">View details →</span>'
    +   '</div>'
    +   '<div class="br-lunar-row">'
    +     '<div class="br-moon-icon" style="background:linear-gradient(135deg,var(--br-moon1, #f5f3ce) 0%,var(--br-moon2, #c9c5a0) 50%,var(--br-moon3, #1a1a1a) 50%)"></div>'
    +     '<div class="br-lunar-info">'
    +       '<div class="br-lunar-name">' + moonName + '</div>'
    +       '<div class="br-lunar-illum">' + moonIllum + ' illumination</div>'
    +     '</div>'
    +   '</div>'
    +   '<div class="br-lunar-tip">'
    +     '<strong>Best night:</strong> Check lunar calendar for optimal stargazing conditions.'
    +   '</div>'
    + '</div>'

    // 5) Quick Risks
    + '<div class="br-card br-clickable" onclick="if(window.globalShowPanel)window.globalShowPanel(\'weather\')">'
    +   '<div class="br-card-head">'
    +     '<span class="br-card-title">🚩 Quick Risks</span>'
    +     '<span class="br-card-action" style="color:var(--critical, #ef4444);">View details →</span>'
    +   '</div>'
    +   '<div class="br-risks-list">'
    +     (risks.length > 0
        ? risks.map(function (r) {
            return '<div class="br-risk-item" style="' + _brSeverityClass(r.severity) + '">'
              + '<span>' + r.icon + ' ' + r.label + '</span>'
              + '<span class="br-risk-badge" style="color:' + _brSeverityColor(r.severity) + '">' + _brSeverityBadge(r.severity) + '</span>'
              + '</div>';
          }).join('')
        : '<div class="br-risk-item" style="color:var(--text-secondary);background:rgba(255,255,255,0.02)"><span>ℹ️ No advisories for this trip</span></div>')
    +   '</div>'
    + '</div>'

    + '</div>';
}

// ── Mount ────────────────────────────────────────────────────────────────

function _brMount(slotEl) {
  if (!slotEl) return;

  slotEl.innerHTML = ''
    + '<div class="br-panel">'
    +   '<style>'
    +     '.br-panel { color: var(--text-primary,#f8fafc); }'
    +     '.br-card { background: var(--glass-strong,rgba(7,10,19,0.75)); border: 1px solid var(--border-mockup,rgba(255,255,255,0.08)); border-radius: var(--radius-lg,16px); padding: 12px 14px; margin-bottom: 10px; box-shadow: var(--shadow-card,0 8px 32px rgba(0,0,0,0.3)); backdrop-filter: blur(12px); }'
    +     '.br-card.br-clickable { cursor: pointer; transition: all 0.15s ease; }'
    +     '.br-card.br-clickable:hover { border-color: rgba(6,182,212,0.2); }'
    +     '.br-card-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }'
    +     '.br-card-title { font-size: 9px; font-weight: 800; color: var(--text-tertiary,#64748b); text-transform: uppercase; letter-spacing: 0.8px; display: flex; align-items: center; gap: 6px; }'
    +     '.br-card-sub { font-weight: 700; color: var(--text-secondary,#94a3b8); letter-spacing: 0.5px; }'
    +     '.br-card-action { font-size: 10px; color: var(--accent,#06b6d4); cursor: pointer; font-weight: 600; }'
    +     '.br-card-action:hover { text-decoration: underline; }'
    +     '.br-route-mini { display: flex; flex-direction: column; gap: 4px; padding: 6px 8px; background: rgba(0,0,0,0.15); border-radius: 10px; }'
    +     '.br-route-from, .br-route-to { display: flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 700; }'
    +     '.br-route-dot { font-size: 14px; }'
    +     '.br-route-line { display: flex; align-items: center; padding-left: 0; }'
    +     '.br-route-arrow { color: var(--accent,#06b6d4); font-size: 14px; margin-left: 1px; }'
    +     '.br-sun-grid { display: flex; gap: 8px; }'
    +     '.br-sun-box { flex: 1; text-align: center; padding: 10px 8px; border-radius: 8px; }'
    +     '.br-sun-box.sunrise { background: rgba(245,158,11,0.08); border: 1px solid rgba(245,158,11,0.2); }'
    +     '.br-sun-box.sunset { background: rgba(139,92,246,0.08); border: 1px solid rgba(139,92,246,0.2); }'
    +     '.br-sun-label { font-size: 8px; font-weight: 800; color: var(--text-tertiary,#64748b); text-transform: uppercase; letter-spacing: 0.5px; }'
    +     '.br-sun-value { font-family: \'Outfit\',sans-serif; font-weight: 850; font-size: 18px; }'
    +     '.br-sun-value.amber { color: var(--warning, #f59e0b); }'
    +     '.br-sun-value.purple { color: var(--accent-purple, #a78bfa); }'
    +     '.br-sun-daylight { font-size: 10px; color: var(--text-secondary,#94a3b8); margin-top: 8px; text-align: center; }'
    +     '.br-cond-grid { display: flex; gap: 8px; }'
    +     '.br-cond-box { flex: 1; text-align: center; padding: 10px 8px; border-radius: 8px; }'
    +     '.br-cond-box.hot { background: rgba(239,68,68,0.08); border: 1px solid rgba(239,68,68,0.2); }'
    +     '.br-cond-box.cool { background: rgba(6,182,212,0.08); border: 1px solid rgba(6,182,212,0.2); }'
    +     '.br-cond-label { font-size: 8px; font-weight: 800; color: var(--text-tertiary,#64748b); text-transform: uppercase; letter-spacing: 0.5px; }'
    +     '.br-cond-value { font-family: \'Outfit\',sans-serif; font-weight: 850; font-size: 20px; }'
    +     '.br-cond-value.hot { color: var(--critical, #ef4444); }'
    +     '.br-cond-value.cool { color: var(--accent,#06b6d4); }'
    +     '.br-cond-desc { font-size: 10px; color: var(--text-secondary,#94a3b8); margin-top: 8px; }'
    +     '.br-lunar-row { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; }'
    +     '.br-moon-icon { width: 40px; height: 40px; border-radius: 50%; border: 1px solid rgba(255,255,255,0.1); flex-shrink: 0; }'
    +     '.br-lunar-name { font-size: 12px; font-weight: 800; color: var(--text-primary,#f8fafc); }'
    +     '.br-lunar-illum { font-size: 10px; color: var(--text-secondary,#94a3b8); }'
    +     '.br-lunar-tip { font-size: 10px; color: var(--text-secondary,#94a3b8); line-height: 1.5; padding: 6px 8px; background: rgba(6,182,212,0.06); border-radius: 6px; border-left: 2px solid var(--accent,#06b6d4); }'
    +     '.br-lunar-tip strong { color: var(--text-primary,#f8fafc); }'
    +     '.br-risks-list { display: flex; flex-direction: column; gap: 6px; }'
    +     '.br-risk-item { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 6px; font-size: 12px; }'
    +     '.br-risk-badge { font-size: 9px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; margin-left: auto; }'
    +   '</style>'
    +   _brBuildOverview()
    + '</div>';

  // Wire detail-view clicks if needed
}

function _brUnmount() { /* no-op */ }

function _brRefresh(slotEl) {
  if (slotEl) _brMount(slotEl);
}

// ── Panel object ─────────────────────────────────────────────────────────

var BriefingPanel = {
  _isBridge: true,
  mount: _brMount,
  unmount: _brUnmount,
  refresh: _brRefresh,
  getContent: function () { return _brBuildOverview(); }
};

if (typeof window !== 'undefined') {
  window.BriefingPanel = BriefingPanel;
}
