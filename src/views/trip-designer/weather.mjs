/**
 * TripDesignerView weather/environment preview.
 * Extracted from TripDesignerView.mjs to separate weather logic from UI.
 */

import { tdComputeHaversineDistance } from './location.mjs';

/** Day names for forecast strip. */
export const TD_ENV_DAY_NAMES = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];

/**
 * Compute sunrise/sunset times for a given date and location.
 * Uses a simplified algorithm - for production, use a proper astronomy library.
 * @param {Date|string} date - Date
 * @param {Object} state - Form state with location
 * @returns {Object} {sunrise, sunset, daylight, daylightSub, daylightIcon}
 */
export function tdComputeSunTimes(date, state) {
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) {
    return { sunrise: '—', sunset: '—', daylight: '—', daylightSub: '', daylightIcon: '☀️' };
  }

  // Get location for sun calculation
  const loc = tdResolveForecastLocation(state);
  const lat = loc.lat;
  const lon = loc.lon;

  // Simplified sun calculation (NOAA algorithm approximation)
  const dayOfYear = Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 86400000);
  const declination = -23.44 * Math.cos(2 * Math.PI * (dayOfYear + 10) / 365) * Math.PI / 180;
  const latRad = lat * Math.PI / 180;
  const hourAngle = Math.acos(-Math.tan(latRad) * Math.tan(declination));
  const sunriseHour = 12 - hourAngle * 180 / Math.PI / 15;
  const sunsetHour = 12 + hourAngle * 180 / Math.PI / 15;

  const formatTime = (hour) => {
    const h = Math.floor(hour);
    const m = Math.round((hour - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  };

  const sunrise = formatTime(sunriseHour);
  const sunset = formatTime(sunsetHour);
  const daylightHours = sunsetHour - sunriseHour;
  const daylight = `${Math.floor(daylightHours)}h ${Math.round((daylightHours % 1) * 60)}m`;

  return {
    sunrise,
    sunset,
    daylight,
    daylightSub: `${Math.round(daylightHours * 60)} minutes of daylight`,
    daylightIcon: daylightHours > 12 ? '☀️' : '🌤️',
  };
}

/**
 * Check if weather data is available for a location.
 * @param {Object} state - Form state
 * @param {Object} wx - Weather data
 * @returns {boolean}
 */
export function tdEnvHasForecastFor(state, wx) {
  if (!wx) return false;
  return !!(wx.current || wx.days?.length);
}

/**
 * Render day strip for environment preview.
 * @param {Element} card - Card element
 * @param {Object} state - Form state
 * @returns {void}
 */
export function tdEnvRenderDayStrip(card, state) {
  if (!card || !state) return;
  const strip = card.querySelector('#td-env-day-strip');
  if (!strip) return;

  // Get forecast data
  const forecast = getForecastForState(state);
  if (!forecast || !forecast.days?.length) {
    strip.hidden = true;
    return;
  }

  strip.hidden = false;
  strip.innerHTML = forecast.days.slice(0, 7).map((day, i) => `
    <button type="button" class="td-env-day-chip ${i === 0 ? 'selected' : ''}" 
            data-date="${day.date}" 
            aria-label="${day.name} ${day.date}"
            aria-pressed="${i === 0 ? 'true' : 'false'}">
      <span class="td-env-day-name">${TD_ENV_DAY_NAMES[new Date(day.date).getDay()]}</span>
      <span class="td-env-day-num">${new Date(day.date).getDate()}</span>
    </button>
  `).join('');
}

/**
 * Get forecast data for state (placeholder - would call weather service).
 * @param {Object} state - Form state
 * @returns {Object|null} Forecast data
 */
function getForecastForState(state) {
  // This would call the weather service in production
  // For now, return null to indicate no data
  return null;
}

/**
 * Render best departure/arrival times.
 * @param {Element} card - Card element
 * @param {Object} state - Form state
 * @param {Object} sun - Sun times
 * @returns {void}
 */
export function tdEnvRenderBestTimes(card, state, sun) {
  if (!card) return;
  const actions = card.querySelector('#td-env-actions');
  const depart = card.querySelector('#td-env-pill-depart');
  const arrive = card.querySelector('#td-env-pill-arrive');
  if (!actions || !depart || !arrive) return;

  if (!sun || !sun.sunrise || !sun.sunset) {
    actions.hidden = true;
    return;
  }

  // Best depart: 1 hour after sunrise (golden hour)
  const departTime = addMinutes(sun.sunrise, 60);
  // Best arrive: 2 hours before sunset
  const arriveTime = subtractMinutes(sun.sunset, 120);

  depart.querySelector('[data-bind="env-best-depart"]').textContent = departTime;
  arrive.querySelector('[data-bind="env-best-arrive"]').textContent = arriveTime;
  actions.hidden = false;
}

/**
 * Render temperature with color grading.
 * @param {Element} card - Card element
 * @param {Object} wx - Weather data
 * @returns {void}
 */
export function tdEnvGradeValue(el, value, type) {
  if (!el || value == null) return;
  const num = parseFloat(value);
  if (isNaN(num)) return;

  let colorClass = '';
  if (type === 'temp') {
    if (num <= 0) colorClass = 'td-env-cold';
    else if (num <= 10) colorClass = 'td-env-cool';
    else if (num <= 20) colorClass = 'td-env-mild';
    else if (num <= 30) colorClass = 'td-env-warm';
    else colorClass = 'td-env-hot';
  } else if (type === 'wind') {
    if (num <= 5) colorClass = 'td-env-calm';
    else if (num <= 15) colorClass = 'td-env-breezy';
    else if (num <= 30) colorClass = 'td-env-windy';
    else colorClass = 'td-env-gusty';
  }
  el.classList.add(colorClass);
}

/**
 * Derive risks from state and weather.
 * @param {Object} state - Form state
 * @returns {Object[]} Array of risk objects
 */
export function tdEnvDeriveRisks(state) {
  const risks = [];
  if (!state) return risks;

  // Cold risk
  if (state.activity === 'hike' || state.activity === 'run') {
    // Would check forecast temps
    // risks.push({ id: 'cold', icon: '🥶', label: 'Cold temperatures expected', severity: 'warning' });
  }

  // High wind risk
  // Would check forecast winds

  // Precipitation risk
  // Would check forecast precip

  // Short daylight risk
  if (state.startDate) {
    const sun = tdComputeSunTimes(state.startDate, state);
    const daylightHours = parseDaylight(sun.daylight);
    if (daylightHours < 9) {
      risks.push({ id: 'daylight', icon: '🌅', label: 'Short daylight hours', severity: 'warning' });
    }
  }

  return risks;
}

/**
 * Render risks list.
 * @param {Element} card - Card element
 * @param {Object} state - Form state
 * @returns {void}
 */
export function tdEnvRenderRisks(card, state) {
  if (!card) return;
  const list = card.querySelector('#td-env-risks-list');
  if (!list) return;

  const risks = tdEnvDeriveRisks(state);
  if (!risks.length) {
    card.querySelector('#td-env-risks').hidden = true;
    return;
  }

  card.querySelector('#td-env-risks').hidden = false;
  // Visual severity chips (user request): icon roundel + label + tag,
  // escaped at the innerHTML boundary.
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const sev = (s) => s === 'high'
    ? { key: 'high', color: '#f87171', bg: 'rgba(239,68,68,0.14)', bd: 'rgba(239,68,68,0.38)', tag: 'HIGH' }
    : { key: 'med', color: '#fbbf24', bg: 'rgba(245,158,11,0.12)', bd: 'rgba(245,158,11,0.34)', tag: 'MED' };
  list.innerHTML = risks.map(risk => {
    const v = sev(risk.severity);
    return `<div class="td-risk-chip" data-sev="${v.key}" style="--rk-c:${v.color};--rk-bg:${v.bg};--rk-bd:${v.bd}">`
      + `<span class="td-risk-ico" aria-hidden="true">${esc(risk.icon || (v.key === 'high' ? '🚩' : '⚠️'))}</span>`
      + `<span class="td-risk-txt">${esc(risk.label)}</span>`
      + `<span class="td-risk-tag">${v.tag}</span>`
      + '</div>';
  }).join('');
}

/**
 * Render environment preview (main entry point).
 * @param {Element} canvasEl - Canvas element
 * @param {Object} state - Form state
 * @returns {void}
 */
export function tdRefreshEnvironmentPreview(canvasEl, state) {
  if (!canvasEl || !state) return;
  const card = canvasEl.querySelector('#td-canvas-env');
  if (!card) return;

  // Empty state
  const empty = card.querySelector('#td-env-empty');
  if (!state.startDate) {
    if (empty) empty.hidden = false;
    // Hide all data sections
    card.querySelectorAll('[data-bind]').forEach(el => el.textContent = '—');
    card.querySelector('#td-env-day-strip') && (card.querySelector('#td-env-day-strip').hidden = true);
    card.querySelector('#td-env-actions') && (card.querySelector('#td-env-actions').hidden = true);
    card.querySelector('#td-env-weather-grid') && (card.querySelector('#td-env-weather-grid').hidden = true);
    card.querySelector('#td-env-risks') && (card.querySelector('#td-env-risks').hidden = true);
    return;
  }

  if (empty) empty.hidden = true;

  // Sun times
  const sun = tdComputeSunTimes(state.startDate, state);
  card.querySelector('[data-bind="env-sunrise"]').textContent = sun.sunrise;
  card.querySelector('[data-bind="env-sunset"]').textContent = sun.sunset;
  card.querySelector('[data-bind="env-daylight"]').textContent = sun.daylight;
  card.querySelector('[data-bind="env-daylight-sub"]').textContent = sun.daylightSub;
  card.querySelector('[data-bind="env-daylight-icon"]').textContent = sun.daylightIcon;
  // Sun-path card is always rendered (sunrise/sunset + daylight left in one
  // visual row); night-start highlight toggles .td-env-night on the card.
  const sunCard = card.querySelector('#td-env-sun-card');
  if (sunCard) sunCard.classList.toggle('td-env-night', sun.daylightIcon === '🌙');

  // Date label
  card.querySelector('[data-bind="env-date-label"]').textContent = tdEnvPreviewDate(state);

  // Best times
  tdEnvRenderBestTimes(card, state, sun);

  // Forecast-dependent sections (temps, wind, risks)
  // These would be populated when forecast data is available
  tdEnvRenderDayStrip(card, state);
  tdEnvRenderRisks(card, state);
}

/**
 * Get preview date string for state.
 * @param {Object} state - Form state
 * @returns {string} Date label
 */
export function tdEnvPreviewDate(state) {
  if (!state || !state.startDate) return '—';
  const d = new Date(state.startDate);
  if (isNaN(d.getTime())) return '—';
  const options = { weekday: 'short', month: 'short', day: 'numeric' };
  return d.toLocaleDateString('en-US', options);
}

/**
 * Get selected location key for forecast.
 * @param {Object} state - Form state
 * @returns {string} Location key
 */
export function tdEnvSelectedLocKey(state) {
  if (!state) return 'home';
  if (state.destination && tdLooksLikeCoords(state.destination)) return 'destination';
  if (state.origin && tdLooksLikeCoords(state.origin)) return 'home';
  return 'home';
}

/**
 * Get selected location label for forecast.
 * @param {Object} state - Form state
 * @param {string} key - Location key
 * @returns {string} Location label
 */
export function tdEnvSelectedLocLabel(state, key) {
  if (key === 'destination' && state?.destination) return state.destination;
  if (key === 'home' && state?.origin) return state.origin;
  return 'Home';
}

/**
 * Get location payload for forecast request.
 * @param {Object} state - Form state
 * @param {string} key - Location key
 * @returns {Object} Location payload
 */
export function tdEnvLocPayload(state, key) {
  if (key === 'destination') return tdResolveForecastLocation(state);
  return tdResolveOriginCoords(state);
}

/**
 * Get location options for selector.
 * @param {Object} state - Form state
 * @returns {Object[]} Options
 */
export function tdEnvLocOptions(state) {
  return [
    { value: 'home', label: '🏠 Home' },
    { value: 'destination', label: '🏔️ Destination' },
  ];
}

/**
 * Toggle environment preview content — canonical chevron + .collapsed
 * pattern (same as the form sections; the native <details>/<summary>
 * collapsible was removed so only the shared .td-sec-chevron toggle exists).
 * @param {Element} card - Card element
 * @returns {void}
 */
export function tdWireEnvRefresh(card) {
  if (!card) return;
  const toggle = card.querySelector('#td-env-head-toggle');
  const content = card.querySelector('#td-env-content');
  if (!toggle || !content) return;

  toggle.addEventListener('click', (e) => {
    if (e && e.target && e.target.closest && e.target.closest('button')) return;
    const collapsed = card.classList.toggle('collapsed');
    toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  });
  toggle.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const collapsed = card.classList.toggle('collapsed');
      toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    }
  });
}

/**
 * Refresh when summary (date hint).
 * @param {Object} state - Form state
 * @returns {string} Date hint
 */
export function tdRefreshWhenSummary(state) {
  if (!state || !state.startDate) return '—';
  return tdEnvPreviewDate(state);
}

/**
 * Fix past start date.
 * @param {Object} state - Form state
 * @returns {void}
 */
export function tdFixPastStart(state) {
  if (!state) return;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const start = new Date(state.startDate);
  if (start < today) {
    state.startDate = today.toISOString().split('T')[0];
  }
}

/**
 * Check if weather is live (not demo).
 * @returns {boolean}
 */
export function tdWeatherLive() {
  // Check if real API key is configured
  if (typeof window !== 'undefined' && window.localStorage) {
    return !!window.localStorage.getItem('openweather_key');
  }
  return false;
}

/**
 * Get demo weather reason.
 * @returns {string} Reason
 */
export function tdWeatherDemoReason() {
  return 'No OpenWeather API key configured — showing demo data';
}

/**
 * Resolve demo weather data.
 * @returns {Object} Demo weather
 */
export function tdResolveDemoWeather() {
  return {
    current: { temp: 18, condition: 'Partly Cloudy', humidity: 60, wind: 10 },
    days: Array(7).fill().map((_, i) => ({
      date: new Date(Date.now() + i * 86400000).toISOString().split('T')[0],
      tempMin: 10 + i,
      tempMax: 22 + i,
      condition: 'Partly Cloudy',
      precip: 10 * i,
      wind: 5 + i,
    })),
    sunrise: '06:30',
    sunset: '20:45',
    isDemo: true,
  };
}

/**
 * Get i18n text.
 * @param {string} key - i18n key
 * @returns {string} Translated text
 */
export function tdI18nText(key) {
  if (typeof window !== 'undefined' && window.i18nDict && window.i18nDict[key]) {
    return window.i18nDict[key];
  }
  return key;
}

/**
 * Add minutes to time string.
 * @param {string} time - Time string "HH:MM"
 * @param {number} minutes - Minutes to add
 * @returns {string} New time string
 */
function addMinutes(time, minutes) {
  const [h, m] = time.split(':').map(Number);
  const total = h * 60 + m + minutes;
  const nh = Math.floor(total / 60) % 24;
  const nm = total % 60;
  return `${String(nh).padStart(2, '0')}:${String(nm).padStart(2, '0')}`;
}

/**
 * Subtract minutes from time string.
 * @param {string} time - Time string "HH:MM"
 * @param {number} minutes - Minutes to subtract
 * @returns {string} New time string
 */
function subtractMinutes(time, minutes) {
  const [h, m] = time.split(':').map(Number);
  let total = h * 60 + m - minutes;
  if (total < 0) total += 24 * 60;
  const nh = Math.floor(total / 60) % 24;
  const nm = total % 60;
  return `${String(nh).padStart(2, '0')}:${String(nm).padStart(2, '0')}`;
}

/**
 * Parse daylight string to hours.
 * @param {string} daylight - Daylight string "Xh Ym"
 * @returns {number} Hours
 */
function parseDaylight(daylight) {
  const match = daylight.match(/(\d+)h\s*(\d+)m/);
  if (match) return parseInt(match[1]) + parseInt(match[2]) / 60;
  return 0;
}

// Re-export location functions needed by weather
export { tdResolveForecastLocation, tdResolveOriginCoords, tdLooksLikeCoords } from './location.mjs';