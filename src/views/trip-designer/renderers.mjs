/**
 * TripDesignerView pure renderer functions.
 * These functions take data and return HTML/DOM strings.
 * Extracted from TripDesignerView.mjs to separate rendering from UI logic.
 */

import { TD_HERO_CHIPS_MARKUP, TD_HERO_RING_MARKUP } from './templates.mjs';

/**
 * Render the hero chips row from state.
 * @param {Object} state - Form state
 * @returns {string} HTML markup
 */
export function renderHeroChips(state) {
  if (!state) return TD_HERO_CHIPS_MARKUP;
  // This is a thin wrapper - the actual chip rendering is done by TripSummaryChips
  // which is a shared component. This just provides the fallback.
  return TD_HERO_CHIPS_MARKUP;
}

/**
 * Render the hero completion ring.
 * @param {number} value - Current completion value
 * @param {number} total - Total required fields
 * @returns {string} HTML markup
 */
export function renderHeroRing(value = 0, total = 5) {
  const percentage = total > 0 ? (value / total) * 251.32741228718345 : 0;
  const offset = 251.32741228718345 - percentage;
  return `<div class="hr-ring" id="td-hero-ring" role="img" aria-label="Completion progress" title="${value} of ${total} required fields complete" data-hr-ring="1">
    <svg viewBox="0 0 100 100" class="hr-svg" aria-hidden="true">
      <circle cx="50" cy="50" r="40" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="7" />
      <circle cx="50" cy="50" r="40" fill="none" stroke="var(--hr-color, var(--accent, #06b6d4))" stroke-width="7" stroke-linecap="round" stroke-dasharray="251.32741228718345" stroke-dashoffset="${offset}" class="hr-fill" id="td-hero-ring-fill" transform="rotate(-90 50 50)" />
    </svg>
    <div class="hr-num" id="td-hero-ring-num">${value}<span class="hr-total">/${total}</span></div>
    <div class="hr-label">required</div>
  </div>`;
}

/**
 * Render a single chip status for the summary card.
 * @param {string} field - Field name
 * @param {string} label - Display label
 * @param {string} status - Status text
 * @param {boolean} complete - Whether complete
 * @returns {string} HTML markup
 */
export function renderSummaryRow(field, label, status, complete = false) {
  return `<div class="td-insp-summary-row ${complete ? 'complete' : 'incomplete'}" data-field="${field}" tabindex="0" role="button" aria-label="Edit ${label}">
    <span class="sr-l"><span class="sr-ico">${getFieldIcon(field)}</span><span class="sr-name">${label}</span></span>
    <span class="sr-status">${status}</span>
    <span class="sr-edit-hint" aria-hidden="true">✎</span>
  </div>`;
}

/**
 * Get icon for a field.
 * @param {string} field - Field name
 * @returns {string} Emoji/icon
 */
export function getFieldIcon(field) {
  const icons = {
    origin: '📍',
    destination: '🏁',
    activity: '🏔️',
    crew: '👤',
    start: '📅',
    duration: '⏱',
    distance: '📏',
  };
  return icons[field] || '❓';
}

/**
 * Render the trip preview text.
 * @param {Object} state - Form state
 * @returns {string} Preview text
 */
export function renderTripPreview(state) {
  if (!state) return '';
  const parts = [];
  if (state.origin) parts.push(state.origin);
  if (state.destination) parts.push('→ ' + state.destination);
  if (state.activity) parts.push('· ' + state.activity);
  if (state.crew && state.crew !== 'solo') parts.push('· ' + state.crew);
  if (state.startDate) parts.push('· ' + state.startDate);
  if (state.durationDays) parts.push('· ' + state.durationDays + 'd');
  return parts.join(' ') || 'Tell us where, when, and how — we will dial in the rest.';
}

/**
 * Render the next step callout text.
 * @param {Object} state - Form state
 * @returns {string} Next step text
 */
export function renderNextStepText(state) {
  const missing = getMissingRequiredFields(state);
  if (!missing.length) return '';
  
  const fieldLabels = {
    origin: 'Start point',
    activity: 'Activity',
    crew: 'Crew',
    startDate: 'Start date',
    durationDays: 'Duration',
    forecastSource: 'Forecast source',
  };
  
  const nextField = missing[0];
  return `Next: set ${fieldLabels[nextField] || nextField}`;
}

/**
 * Render a suggested preset card.
 * @param {Object} preset - Preset object
 * @returns {string} HTML markup
 */
export function renderSuggestedPreset(preset) {
  return `<button type="button" class="td-preset suggested-preset" data-preset="${preset.id}" aria-pressed="false" data-preset-info="${preset.info}">
    <span class="pi" aria-hidden="true">${preset.icon || '✨'}</span>
    <span class="pn">${preset.name}</span>
    <span class="pd">${preset.description}</span>
  </button>`;
}

/**
 * Render crew member avatar.
 * @param {Object} member - Crew member object
 * @param {boolean} selected - Whether selected
 * @returns {string} HTML markup
 */
export function renderCrewMember(member, selected = false) {
  return `<button type="button" class="crew-member ${selected ? 'selected' : ''}" 
    data-member-id="${member.id}" 
    data-member-type="${member.type || 'person'}"
    aria-pressed="${selected}"
    aria-label="${member.name || 'Crew member'}">
    <span class="cm-avatar" aria-hidden="true">${member.emoji || '👤'}</span>
    <span class="cm-name">${member.name || ''}</span>
  </button>`;
}

/**
 * Render extra destination (stop) pill.
 * @param {Object} stop - Stop object
 * @param {number} index - Stop index
 * @returns {string} HTML markup
 */
export function renderExtraDestPill(stop, index) {
  return `<div class="td-location-pill td-stop-pill" data-stop-index="${index}" data-field="stops[${index}]" tabindex="0" role="button" aria-label="Stop ${index + 1}: ${stop.name || 'Unnamed'}">
    <span class="td-pill-ico" aria-hidden="true">📍</span>
    <span class="td-pill-text">${stop.name || 'Unnamed stop'}</span>
    <button type="button" class="td-pill-edit td-stop-edit" aria-hidden="true" tabindex="-1" aria-label="Edit stop ${index + 1}">✏️</button>
    <button type="button" class="td-pill-remove td-stop-remove" aria-hidden="true" tabindex="-1" aria-label="Remove stop ${index + 1}">✕</button>
    <span class="td-pill-chevron" aria-hidden="true">▸</span>
  </div>`;
}

/**
 * Render route applied chip.
 * @param {Object} route - Route object
 * @returns {string} HTML markup
 */
export function renderRouteApplied(route) {
  if (!route) return '';
  return `<div class="td-route-applied-row">
    <button type="button" class="td-route-applied-btn" id="td-route-applied-btn" data-i18n-aria-label="designer.where.routeSwap" aria-label="Change route">
      <span class="td-route-ico" aria-hidden="true">🗺️</span>
      <span class="td-route-name">${route.name || 'Unnamed Route'}</span>
      <span class="td-route-meta">${formatRouteMeta(route)}</span>
      <span class="td-route-check">✓ Route</span>
    </button>
    <button type="button" class="td-route-clear" id="td-route-clear" data-i18n-aria-label="designer.where.routeClear" aria-label="Clear route">✕</button>
  </div>
  <div class="td-route-applied-detail">
    <span class="td-route-stat" id="td-route-detail-act">${route.activity || ''}</span>
    <span class="td-route-stat" id="td-route-detail-stops">${route.stops ? route.stops.length + ' stops' : ''}</span>
    <span class="td-route-stat" id="td-route-detail-ascent">${route.ascent ? route.ascent + 'm' : ''}</span>
  </div>`;
}

/**
 * Format route metadata string.
 * @param {Object} route - Route object
 * @returns {string} Formatted meta
 */
export function formatRouteMeta(route) {
  const parts = [];
  if (route.distance) parts.push(route.distance + ' km');
  if (route.duration) parts.push(route.duration);
  return parts.join(' · ');
}

/**
 * Render custom activity option label.
 * @param {string} name - Custom activity name
 * @param {string} intensity - Intensity level
 * @returns {string} HTML markup
 */
export function renderCustomActivityLabel(name, intensity = 'mod') {
  const intensityLabels = { low: 'Low', mod: 'Moderate', high: 'High' };
  const intensityEmoji = { low: '🐢', mod: '🚶', high: '🏃' };
  return `${name || 'Custom'} · ${intensityEmoji[intensity] || '🚶'} ${intensityLabels[intensity] || 'Moderate'}`;
}

/**
 * Render distance pill value.
 * @param {number|string} distance - Distance value
 * @param {string} unit - Unit (km, mi)
 * @returns {string} Formatted value
 */
export function renderDistancePill(distance, unit = 'km') {
  if (!distance) return 'No distance set';
  const d = parseFloat(distance);
  if (isNaN(d)) return 'No distance set';
  return `${d.toFixed(1)} ${unit}`;
}

/**
 * Render environment preview sun times.
 * @param {Object} sunTimes - Sun times object {sunrise, sunset, daylight}
 * @returns {Object} HTML strings for each element
 */
export function renderEnvSunTimes(sunTimes) {
  return {
    sunrise: sunTimes.sunrise || '—',
    sunset: sunTimes.sunset || '—',
    daylight: sunTimes.daylight || '—',
    daylightSub: sunTimes.daylightSub || '',
    daylightIcon: sunTimes.daylightIcon || '☀️',
  };
}

/**
 * Render environment preview temperature.
 * @param {Object} temp - Temperature object {min, max}
 * @returns {string} Formatted temperature
 */
export function renderEnvTemp(temp) {
  if (!temp || temp.min == null || temp.max == null) return '—';
  return `${Math.round(temp.min)}° / ${Math.round(temp.max)}°`;
}

/**
 * Render environment preview wind.
 * @param {Object} wind - Wind object {speed, direction}
 * @returns {string} Formatted wind
 */
export function renderEnvWind(wind) {
  if (!wind || wind.speed == null) return '—';
  return `${Math.round(wind.speed)} km/h ${wind.direction || ''}`;
}

/**
 * Render risk item.
 * @param {Object} risk - Risk object {icon, label, severity}
 * @returns {string} HTML markup
 */
export function renderRiskItem(risk) {
  const severityClass = risk.severity ? `br-severity-${risk.severity}` : '';
  return `<div class="br-risk ${severityClass}" data-risk="${risk.id}">
    <span class="br-risk-ico" aria-hidden="true">${risk.icon || '⚠️'}</span>
    <span class="br-risk-label">${risk.label}</span>
  </div>`;
}

/**
 * Render recommended tip content.
 * @param {string} kind - 'start' or 'duration'
 * @param {Object} info - Recommendation info
 * @returns {string} HTML markup
 */
export function renderRecommendedTip(kind, info) {
  const titles = {
    start: 'Best Departure Time',
    duration: 'Recommended Duration',
  };
  return `<div class="td-rec-tip">
    <div class="td-rec-tip-title">${titles[kind]}</div>
    <div class="td-rec-tip-body">${info.reason || ''}</div>
    <div class="td-rec-tip-action">
      <button type="button" class="td-rec-apply" data-kind="${kind}">Apply</button>
    </div>
  </div>`;
}

/**
 * Render forecast day strip.
 * @param {Object[]} days - Array of day forecasts
 * @returns {string} HTML markup
 */
export function renderForecastDayStrip(days) {
  if (!days || !days.length) return '';
  return days.map(day => `
    <button type="button" class="td-env-day-chip ${day.selected ? 'selected' : ''}" 
            data-date="${day.date}" 
            aria-label="${day.label}"
            aria-pressed="${day.selected ? 'true' : 'false'}">
      <span class="td-env-day-name">${day.name}</span>
      <span class="td-env-day-num">${day.num}</span>
    </button>
  `).join('');
}

/**
 * Render forecast cell for a day.
 * @param {Object} day - Day forecast
 * @returns {string} HTML markup
 */
export function renderForecastCell(day) {
  if (!day) return '<div class="td-fc-cell">—</div>';
  return `<div class="td-fc-cell">
    <span class="td-fc-icon">${day.icon || '☀️'}</span>
    <span class="td-fc-temp">${day.tempMin != null && day.tempMax != null ? `${Math.round(day.tempMin)}°/${Math.round(day.tempMax)}°` : '—'}</span>
    <span class="td-fc-cond">${day.condition || ''}</span>
    <span class="td-fc-precip">${day.precip != null ? day.precip + '%' : ''}</span>
    <span class="td-fc-wind">${day.wind != null ? day.wind + ' km/h' : ''}</span>
  </div>`;
}

/**
 * Render preset info popover content.
 * @param {string} info - Info string (newline-separated)
 * @returns {string} HTML markup
 */
export function renderPresetInfo(info) {
  if (!info) return '';
  const lines = info.split('\n');
  return lines.map(line => {
    const [key, value] = line.split(':').map(s => s.trim());
    return `<div class="td-preset-info-row"><span class="td-preset-info-key">${key}</span><span class="td-preset-info-val">${value}</span></div>`;
  }).join('');
}

/**
 * Standardized active-state toggle for interactive elements.
 * Toggles the `.td-active` CSS class AND the appropriate ARIA attribute
 * (`aria-pressed` for buttons, `aria-checked` for radio/checkbox roles).
 * @param {Element} el - The DOM element to toggle.
 * @param {boolean} active - Whether to activate or deactivate.
 * @param {string} [attr='pressed'] - Optional: 'pressed' (default) or 'checked'.
 */
export function tdSetActive(el, active, attr = 'pressed') {
  if (!el) return;
  el.classList.toggle('td-active', !!active);
  el.setAttribute('aria-' + attr, active ? 'true' : 'false');
}

/**
 * Map a lowercase designer activity id to the canonical CAPITALIZED
 * localStorage label key the Activities plugin writes.
 * @param {string} activityId - Activity id
 * @returns {string|null} Storage label
 */
export function tdActivityStorageLabel(activityId) {
  switch (activityId) {
    case 'walk': return 'Walk';
    case 'hike': return 'Hike';
    case 'run': return 'Run';
    case 'cycle': return 'Cycle';
    default: return null;
  }
}

/**
 * Check if a plugin is enabled.
 * @param {string} pluginId - Plugin id
 * @returns {boolean}
 */
export function tdIsPluginEnabled(pluginId) {
  if (typeof window === 'undefined' || !window.localStorage) return true;
  try {
    return window.localStorage.getItem('plugin_' + pluginId) !== 'false';
  } catch (_) { return true; }
}

/**
 * Check if user has a custom activity defined.
 * @returns {boolean}
 */
export function tdHasCustomActivity() {
  var custom = tdLoadCustomActivity();
  if (custom && (custom.name || '').trim()) return true;
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    return !!(window.localStorage.getItem('customActivityName') || '').trim();
  } catch (_) { return false; }
}

/**
 * Load custom activity from storage.
 * @returns {Object|null} Custom activity object
 */
export function tdLoadCustomActivity() {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    var raw = window.localStorage.getItem('td_custom_activity');
    return raw ? JSON.parse(raw) : null;
  } catch (_) { return null; }
}

/**
 * Quick-preset activity availability.
 * @param {string} activityId - Activity id
 * @returns {boolean}
 */
export function tdActivityAvailable(activityId) {
  if (activityId === 'custom') return tdIsPluginEnabled('activities') && tdHasCustomActivity();
  // For built-in activities, check if enabled
  return tdActivityAvailableBuiltIn(activityId);
}

/**
 * Check if built-in activity is available.
 * @param {string} activityId - Activity id
 * @returns {boolean}
 */
export function tdActivityAvailableBuiltIn(activityId) {
  const label = tdActivityStorageLabel(activityId);
  if (!label) return true;
  return tdIsPluginEnabled('activities') ? tdIsPluginEnabled('activity_' + label) : true;
}

/**
 * Get first available activity.
 * @returns {string|null} Activity id
 */
export function tdFirstAvailableActivity() {
  const activities = ['walk', 'hike', 'run', 'cycle'];
  for (const act of activities) {
    if (tdActivityAvailable(act)) return act;
  }
  return tdHasCustomActivity() && tdIsPluginEnabled('activities') ? 'custom' : null;
}