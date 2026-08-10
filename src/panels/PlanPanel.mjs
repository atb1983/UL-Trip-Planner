/**
 * PlanPanel.mjs — inspector-slot panel for the 📅 Plan rail tab.
 * ==================================================================
 *
 * Shows a comprehensive trip planning overview in the right inspector slot:
 *   1. Route Map       — origin → destination with distance/duration
 *   2. Sun             — sunrise/sunset for trip start date
 *   3. Start Conditions— min/max temp, feels-like, wind, condition
 *   4. Lunar & Celestial— moon phase & illumination, best stargazing night
 *   5. Quick Risks     — severity-badged advisories (HIGH/MED/LOW)
 *
 * Mirrors BriefingPanel.mjs structure but branded as "Plan".
 *
 * Reads trip draft from localStorage (td_shell_designer_draft) and
 * enriches with live weather + lunar data when available.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Panel contract: { mount(slotEl, props), unmount(), refresh() }
 */

var PLAN_PANEL_ID = 'plan';

// ── Helpers ──────────────────────────────────────────────────────────────

function _plReadDraft() {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    var raw = window.localStorage.getItem('td_shell_designer_draft');
    if (!raw) return null;
    var d = JSON.parse(raw);
    if (d && typeof d === 'object' && d.origin) return d;
  } catch (_) {}
  return null;
}

function _plReadHomeCoords() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    var raw = window.localStorage.getItem('user_location_coords');
    if (!raw) return null;
    var c = JSON.parse(raw);
    if (c && typeof c.lat === 'number' && typeof c.lon === 'number') return c;
  } catch (_) {}
  return null;
}

// Format trip duration — delegate to the canonical tdFormatDuration (sub-24h
// durations render as hours, e.g. 0.1 days → "2h"). Self-contained fallback
// mirrors it so the panel works before the designer bridge loads (same
// pattern as _plFormatLocation / tdFormatLocation).
function _plFormatDuration(days) {
  if (typeof window !== 'undefined' && typeof window.tdFormatDuration === 'function') {
    return window.tdFormatDuration(days);
  }
  if (typeof days !== 'number' || days <= 0) return '';
  if (days < 1) return Math.round(days * 24) + 'h';
  return days + 'd';
}

function _plFormatLocation(value, fallback) {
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
function _plHaversineKm(lat1, lon1, lat2, lon2) {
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
function _plSunTimes(lat, lon, date) {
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
function _plMoonPhase(date) {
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
function _plGetWeather(lat, lon) {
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
function _plDeriveAdvisories(draft) {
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

function _plSeverityClass(s) {
  if (s === 'high') return 'color:var(--critical, #ef4444);background:rgba(239,68,68,0.06)';
  if (s === 'med')  return 'color:var(--warning, #f59e0b);background:rgba(245,158,11,0.06)';
  return 'color:var(--accent);background:rgba(6,182,212,0.06)';
}

function _plSeverityBadge(s) {
  if (s === 'high') return 'HIGH';
  if (s === 'med')  return 'MED';
  return 'LOW';
}
function _plSeverityColor(s) {
  if (s === 'high') return 'var(--critical, #ef4444)';
  if (s === 'med')  return 'var(--warning, #f59e0b)';
  return 'var(--accent)';
}

// ── Build HTML ──────────────────────────────────────────────────────────

function _plBuildOverview(draft) {
  if (!draft) draft = _plReadDraft();

  var originName = _plFormatLocation(draft ? draft.origin : null, 'Origin');
  var destName = _plFormatLocation(draft ? draft.destination : null, 'Destination');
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
    var durTxt = _plFormatDuration(draft.durationDays);
    if (durTxt && (draft.origin || draft.destination)) durStr = ' · ' + durTxt;
    else if (durTxt) durStr = durTxt;
  }

  // Sun times from origin coords
  var coords = _plReadHomeCoords();
  if (startDate && coords) {
    var sun = _plSunTimes(coords.lat, coords.lon, startDate);
    sunrise = sun.sunrise;
    sunset = sun.sunset;
    daylight = sun.daylight;
  }

  // Weather data
  if (draft && coords && typeof coords.lat === 'number') {
    var w = _plGetWeather(coords.lat, coords.lon);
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
    var moon = _plMoonPhase(startDate);
    moonName = moon.phaseName;
    moonIllum = moon.illumination + '%';
  }

  // Advisories
  if (draft) risks = _plDeriveAdvisories(draft);

  var routeFrom = originName;
  var routeTo = destName;

  return ''
    + '<div id="plan-overview">'

    // 1) Route Map
    + '<div class="pl-card">'
    +   '<div class="pl-card-head">'
    +     '<span class="pl-card-title">🌍 Route Map' + (durStr ? '<span class="pl-card-sub">' + durStr + '</span>' : '') + '</span>'
    +     '<span class="pl-card-action" onclick="if(window.globalRightInspector)window.globalRightInspector.mountPanel(\'map\')">Full map →</span>'
    +   '</div>'
    +   '<div class="pl-route-mini">'
    +     '<div class="pl-route-from"><span class="pl-route-dot start">🅰️</span>' + routeFrom + '</div>'
    +     '<div class="pl-route-line"><span class="pl-route-arrow">↓</span></div>'
    +     '<div class="pl-route-to"><span class="pl-route-dot end">🏁</span>' + routeTo + '</div>'
    +   '</div>'
    + '</div>'

    // 2) Sun
    + '<div class="pl-card">'
    +   '<div class="pl-card-head">'
    +     '<span class="pl-card-title">☀️ Sun' + (startDateStr ? '<span class="pl-card-sub"> · ' + startDateStr + '</span>' : '') + '</span>'
    +   '</div>'
    +   '<div class="pl-sun-grid">'
    +     '<div class="pl-sun-box sunrise">'
    +       '<div class="pl-sun-label">🌅 Sunrise</div>'
    +       '<div class="pl-sun-value amber">' + sunrise + '</div>'
    +     '</div>'
    +     '<div class="pl-sun-box sunset">'
    +       '<div class="pl-sun-label">🌇 Sunset</div>'
    +       '<div class="pl-sun-value purple">' + sunset + '</div>'
    +     '</div>'
    +   '</div>'
    +   '<div class="pl-sun-daylight">☀️ ' + daylight + ' of daylight</div>'
    + '</div>'

    // 3) Start Conditions
    + '<div class="pl-card pl-clickable" onclick="if(window.globalShowPanel)window.globalShowPanel(\'weather\')">'
    +   '<div class="pl-card-head">'
    +     '<span class="pl-card-title">⛅ Start Conditions' + (startDateStr ? '<span class="pl-card-sub"> · ' + startDateStr + '</span>' : '') + '</span>'
    +     '<span class="pl-card-action">Forecast →</span>'
    +   '</div>'
    +   '<div class="pl-cond-grid">'
    +     '<div class="pl-cond-box hot">'
    +       '<div class="pl-cond-label">Max</div>'
    +       '<div class="pl-cond-value hot">' + maxTemp + '</div>'
    +     '</div>'
    +     '<div class="pl-cond-box cool">'
    +       '<div class="pl-cond-label">Min</div>'
    +       '<div class="pl-cond-value cool">' + minTemp + '</div>'
    +     '</div>'
    +   '</div>'
    +   '<div class="pl-cond-desc">' + condition + ' · feels like ' + feelsLike + ' · wind ' + windSpd + '</div>'
    + '</div>'

    // 4) Lunar & Celestial
    + '<div class="pl-card pl-clickable" onclick="if(window.globalShowPanel)window.globalShowPanel(\'lunar\')">'
    +   '<div class="pl-card-head">'
    +     '<span class="pl-card-title">🌙 Lunar & Celestial</span>'
    +     '<span class="pl-card-action">View details →</span>'
    +   '</div>'
    +   '<div class="pl-lunar-row">'
    +     '<div class="pl-moon-icon" style="background:linear-gradient(135deg,var(--pl-moon1, #f5f3ce) 0%,var(--pl-moon2, #c9c5a0) 50%,var(--pl-moon3, #1a1a1a) 50%)"></div>'
    +     '<div class="pl-lunar-info">'
    +       '<div class="pl-lunar-name">' + moonName + '</div>'
    +       '<div class="pl-lunar-illum">' + moonIllum + ' illumination</div>'
    +     '</div>'
    +   '</div>'
    +   '<div class="pl-lunar-tip">'
    +     '<strong>Best night:</strong> Check lunar calendar for optimal stargazing conditions.'
    +   '</div>'
    + '</div>'

    // 5) Quick Risks
    + '<div class="pl-card pl-clickable" onclick="if(window.globalShowPanel)window.globalShowPanel(\'weather\')">'
    +   '<div class="pl-card-head">'
    +     '<span class="pl-card-title">🚩 Quick Risks</span>'
    +     '<span class="pl-card-action" style="color:var(--critical, #ef4444);">View details →</span>'
    +   '</div>'
    +   '<div class="pl-risks-list">'
    +     (risks.length > 0
        ? risks.map(function (r) {
            return '<div class="pl-risk-item" style="' + _plSeverityClass(r.severity) + '">'
              + '<span>' + r.icon + ' ' + r.label + '</span>'
              + '<span class="pl-risk-badge" style="color:' + _plSeverityColor(r.severity) + '">' + _plSeverityBadge(r.severity) + '</span>'
              + '</div>';
          }).join('')
        : '<div class="pl-risk-item" style="color:var(--text-secondary);background:rgba(255,255,255,0.02)"><span>ℹ️ No advisories for this trip</span></div>')
    +   '</div>'
    + '</div>'

    + '</div>';
}

// ── Mount ────────────────────────────────────────────────────────────────

function _plMount(slotEl) {
  if (!slotEl) return;

  slotEl.innerHTML = ''
    + '<div class="pl-panel">'
    +   '<style>'
    +     '.pl-panel { color: var(--text-primary,#f8fafc); }'
    +     '.pl-card { background: var(--glass-strong,rgba(7,10,19,0.75)); border: 1px solid var(--border-mockup,rgba(255,255,255,0.08)); border-radius: var(--radius-lg,16px); padding: 12px 14px; margin-bottom: 10px; box-shadow: var(--shadow-card,0 8px 32px rgba(0,0,0,0.3)); backdrop-filter: blur(12px); }'
    +     '.pl-card.pl-clickable { cursor: pointer; transition: all 0.15s ease; }'
    +     '.pl-card.pl-clickable:hover { border-color: rgba(6,182,212,0.2); }'
    +     '.pl-card-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }'
    +     '.pl-card-title { font-size: 9px; font-weight: 800; color: var(--text-tertiary,#64748b); text-transform: uppercase; letter-spacing: 0.8px; display: flex; align-items: center; gap: 6px; }'
    +     '.pl-card-sub { font-weight: 700; color: var(--text-secondary,#94a3b8); letter-spacing: 0.5px; }'
    +     '.pl-card-action { font-size: 10px; color: var(--accent,#06b6d4); cursor: pointer; font-weight: 600; }'
    +     '.pl-card-action:hover { text-decoration: underline; }'
    +     '.pl-route-mini { display: flex; flex-direction: column; gap: 4px; padding: 6px 8px; background: rgba(0,0,0,0.15); border-radius: 10px; }'
    +     '.pl-route-from, .pl-route-to { display: flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 700; }'
    +     '.pl-route-dot { font-size: 14px; }'
    +     '.pl-route-line { display: flex; align-items: center; padding-left: 0; }'
    +     '.pl-route-arrow { color: var(--accent,#06b6d4); font-size: 14px; margin-left: 1px; }'
    +     '.pl-sun-grid { display: flex; gap: 8px; }'
    +     '.pl-sun-box { flex: 1; text-align: center; padding: 10px 8px; border-radius: 8px; }'
    +     '.pl-sun-box.sunrise { background: rgba(245,158,11,0.08); border: 1px solid rgba(245,158,11,0.2); }'
    +     '.pl-sun-box.sunset { background: rgba(139,92,246,0.08); border: 1px solid rgba(139,92,246,0.2); }'
    +     '.pl-sun-label { font-size: 8px; font-weight: 800; color: var(--text-tertiary,#64748b); text-transform: uppercase; letter-spacing: 0.5px; }'
    +     '.pl-sun-value { font-family: \'Outfit\',sans-serif; font-weight: 850; font-size: 18px; }'
    +     '.pl-sun-value.amber { color: var(--warning, #f59e0b); }'
    +     '.pl-sun-value.purple { color: var(--accent-purple, #a78bfa); }'
    +     '.pl-sun-daylight { font-size: 10px; color: var(--text-secondary,#94a3b8); margin-top: 8px; text-align: center; }'
    +     '.pl-cond-grid { display: flex; gap: 8px; }'
    +     '.pl-cond-box { flex: 1; text-align: center; padding: 10px 8px; border-radius: 8px; }'
    +     '.pl-cond-box.hot { background: rgba(239,68,68,0.08); border: 1px solid rgba(239,68,68,0.2); }'
    +     '.pl-cond-box.cool { background: rgba(6,182,212,0.08); border: 1px solid rgba(6,182,212,0.2); }'
    +     '.pl-cond-label { font-size: 8px; font-weight: 800; color: var(--text-tertiary,#64748b); text-transform: uppercase; letter-spacing: 0.5px; }'
    +     '.pl-cond-value { font-family: \'Outfit\',sans-serif; font-weight: 850; font-size: 20px; }'
    +     '.pl-cond-value.hot { color: var(--critical, #ef4444); }'
    +     '.pl-cond-value.cool { color: var(--accent,#06b6d4); }'
    +     '.pl-cond-desc { font-size: 10px; color: var(--text-secondary,#94a3b8); margin-top: 8px; }'
    +     '.pl-lunar-row { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; }'
    +     '.pl-moon-icon { width: 40px; height: 40px; border-radius: 50%; border: 1px solid rgba(255,255,255,0.1); flex-shrink: 0; }'
    +     '.pl-lunar-name { font-size: 12px; font-weight: 800; color: var(--text-primary,#f8fafc); }'
    +     '.pl-lunar-illum { font-size: 10px; color: var(--text-secondary,#94a3b8); }'
    +     '.pl-lunar-tip { font-size: 10px; color: var(--text-secondary,#94a3b8); line-height: 1.5; padding: 6px 8px; background: rgba(6,182,212,0.06); border-radius: 6px; border-left: 2px solid var(--accent,#06b6d4); }'
    +     '.pl-lunar-tip strong { color: var(--text-primary,#f8fafc); }'
    +     '.pl-risks-list { display: flex; flex-direction: column; gap: 6px; }'
    +     '.pl-risk-item { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 6px; font-size: 12px; }'
    +     '.pl-risk-badge { font-size: 9px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; margin-left: auto; }'
    +   '</style>'
    +   _plBuildOverview()
    + '</div>';
}

function _plUnmount() { /* no-op */ }

function _plRefresh(slotEl) {
  if (slotEl) _plMount(slotEl);
}

// ── Panel object ─────────────────────────────────────────────────────────

var PlanPanel = {
  _isBridge: true,
  mount: _plMount,
  unmount: _plUnmount,
  refresh: _plRefresh,
  getContent: function () { return _plBuildOverview(); }
};

if (typeof window !== 'undefined') {
  window.PlanPanel = PlanPanel;
}
