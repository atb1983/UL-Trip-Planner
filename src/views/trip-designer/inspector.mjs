/**
 * TripDesignerView inspector rendering.
 * Extracted from TripDesignerView.mjs to separate inspector logic from UI.
 */

import { getState } from './state.mjs';
import { tdTryInitLeafletMap, tdMarkPreviewTappable } from './map.mjs';
import { tdRefreshEnvironmentPreview } from './weather.mjs';

/** Inspector debounce timer. */
let _tdInspectorTimer = null;

/** Inspector debounce delay. */
export const INSPECTOR_DEBOUNCE_MS = 250;

/**
 * Open the inspector.
 * @returns {void}
 */
export function tdInspectorOpen() {
  if (typeof window !== 'undefined' && window.globalRightInspector) {
    window.globalRightInspector.open();
  }
}

/**
 * Close the inspector.
 * @returns {void}
 */
export function tdInspectorClose() {
  if (typeof window !== 'undefined' && window.globalRightInspector) {
    window.globalRightInspector.close();
  }
}

/**
 * Schedule inspector refresh with debounce.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
export function tdScheduleInspectorRefresh(canvasEl) {
  if (!canvasEl) return;
  
  if (_tdInspectorTimer) {
    clearTimeout(_tdInspectorTimer);
  }
  
  _tdInspectorTimer = setTimeout(() => {
    _tdInspectorTimer = null;
    tdRefreshInspector(canvasEl);
  }, INSPECTOR_DEBOUNCE_MS);
}

/**
 * Refresh the inspector (main entry point).
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
export function tdRefreshInspector(canvasEl) {
  if (!canvasEl) return;
  
  const state = getState();
  if (!state) return;
  
  // Refresh inspector summary
  tdRefreshTripSummary(canvasEl, state);
  
  // Refresh map preview
  tdRefreshCanvasMapPreview(canvasEl, state);
  
  // Refresh environment preview (if mounted in inspector)
  // Note: environment preview is on canvas side, not inspector
  // tdRefreshEnvironmentPreview(canvasEl, state);
}

/**
 * Refresh canvas map preview.
 * @param {Element} canvasEl - Canvas element
 * @param {Object} state - Form state
 * @returns {void}
 */
export function tdRefreshCanvasMapPreview(canvasEl, state) {
  if (!canvasEl || !state) return;
  
  // Inspector map
  const inspMap = canvasEl.querySelector('#td-insp-map-card .td-insp-map');
  if (inspMap && !inspMap._leafletMap) {
    const api = tdTryInitLeafletMap(canvasEl, state);
    if (api) {
      inspMap._leafletMap = api.map;
      inspMap._leafletMarker = api.marker;
      inspMap._tdMapApi = api;
    }
  } else if (inspMap && inspMap._tdMapApi) {
    // Update existing map
    const loc = state.origin && tdLooksLikeCoords(state.origin)
      ? parseCoords(state.origin)
      : { lat: 40.416775, lon: -3.703790 };
    
    if (inspMap._tdMapApi.map && inspMap._tdMapApi.marker) {
      inspMap._tdMapApi.map.setView([loc.lat, loc.lon], 10);
      inspMap._tdMapApi.marker.setLatLng([loc.lat, loc.lon]);
      
      const coordsEl = inspMap.querySelector('[data-bind="insp-map-coords"]');
      const zoomEl = inspMap.querySelector('[data-bind="insp-map-zoom"]');
      if (coordsEl) coordsEl.textContent = (typeof loc.lat === 'number' && typeof loc.lon === 'number')
        ? `${loc.lat.toFixed(4)}, ${loc.lon.toFixed(4)}`
        : '';
      if (zoomEl) zoomEl.textContent = `Zoom ${inspMap._tdMapApi.map.getZoom()}`;
    }
  }
  
  // Update map pill
  const pill = canvasEl.querySelector('[data-bind="insp-map-pill"]');
  if (pill) {
    const label = state.origin ? state.origin : '📍 Pending';
    pill.textContent = label;
  }
}

/**
 * Refresh trip summary in inspector.
 * @param {Element} canvasEl - Canvas element
 * @param {Object} state - Form state
 * @returns {void}
 */
export function tdRefreshTripSummary(canvasEl, state) {
  if (!canvasEl || !state) return;
  
  const summary = canvasEl.querySelector('#td-insp-summary');
  if (!summary) return;
  
  const rows = summary.querySelectorAll('.td-insp-summary-row[data-field]');
  rows.forEach(row => {
    const field = row.dataset.field;
    const statusEl = row.querySelector('[data-bind^="insp-sum-"]');
    if (!statusEl) return;
    
    let value = state[field];
    let display = 'Pending';
    let complete = false;
    
    switch (field) {
      case 'origin':
        display = value || 'Pending';
        complete = !!value;
        break;
      case 'destination':
        display = value || 'Optional';
        complete = !!value;
        break;
      case 'activity':
        display = value ? tdActivityChipLabel(value) : 'Pending';
        complete = !!value;
        break;
      case 'crew':
        display = value && value !== 'solo' ? value : 'Solo';
        complete = !!value;
        break;
      case 'start':
        display = value ? formatDate(value) : 'Pending';
        complete = !!value;
        break;
      case 'duration':
        display = value ? `${value}d` : 'Pending';
        complete = !!value;
        break;
      case 'distance':
        display = value ? `${value} km` : 'Pending';
        complete = !!value;
        break;
    }
    
    statusEl.textContent = display;
    row.classList.toggle('complete', complete);
    row.classList.toggle('incomplete', !complete);
  });
  
  // Update counter
  const counter = canvasEl.querySelector('[data-bind="insp-summary-counter"]');
  if (counter) {
    const required = ['origin', 'activity', 'crew', 'startDate', 'durationDays', 'forecastSource'];
    const complete = required.filter(f => state[f] && state[f] !== '').length;
    counter.textContent = `${complete}/${required.length} required`;
  }
}

/**
 * Refresh forecast for location (placeholder).
 * @param {Element} canvasEl - Canvas element
 * @param {Object} state - Form state
 * @returns {void}
 */
export function tdRefreshForecastForLocation(canvasEl, state) {
  // This would fetch forecast data and update the inspector
  // Placeholder for now
}

/**
 * Format date for display.
 * @param {string} iso - ISO date string
 * @returns {string} Formatted date
 */
function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/**
 * Get activity chip label.
 * @param {string} activity - Activity ID
 * @returns {string} Label
 */
function tdActivityChipLabel(activity) {
  const labels = {
    walk: 'Walk',
    hike: 'Hike',
    run: 'Run',
    cycle: 'Cycle',
    custom: 'Custom',
  };
  return labels[activity] || activity;
}

/**
 * Set text in inspector element.
 * @param {Element} inspRoot - Inspector root
 * @param {string} bindKey - Data-bind key
 * @param {string} text - Text to set
 * @returns {void}
 */
export function tdInspSetText(inspRoot, bindKey, text) {
  if (!inspRoot) return;
  const el = inspRoot.querySelector(`[data-bind="${bindKey}"]`);
  if (el) el.textContent = text;
}

/**
 * Clear inspector forecast.
 * @param {Element} inspRoot - Inspector root
 * @returns {void}
 */
export function tdInspClearForecast(inspRoot) {
  if (!inspRoot) return;
  inspRoot.querySelectorAll('[data-bind^="fc-"]').forEach(el => {
    el.textContent = '—';
  });
}

/**
 * Set fake forecast (demo).
 * @param {Element} inspRoot - Inspector root
 * @param {Object} state - Form state
 * @returns {void}
 */
export function tdInspSetFakeForecast(inspRoot, state) {
  if (!inspRoot) return;
  // Demo forecast
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  days.forEach((day, i) => {
    tdInspSetText(inspRoot, `fc-${day}-icon`, '☀️');
    tdInspSetText(inspRoot, `fc-${day}-temp`, `${15 + i}°/${22 + i}°`);
    tdInspSetText(inspRoot, `fc-${day}-cond`, 'Sunny');
    tdInspSetText(inspRoot, `fc-${day}-precip`, '0%');
  });
}

/**
 * Schedule forecast for location (with stability delay).
 * @param {Element} canvasEl - Canvas element
 * @param {Object} state - Form state
 * @returns {void}
 */
export function tdScheduleForecastForLocation(canvasEl, state) {
  if (!canvasEl || !state) return;
  
  // Check if location changed
  const locKey = tdEnvSelectedLocKey(state);
  if (_tdForecastPendingKey === locKey) return;
  
  _tdForecastPendingKey = locKey;
  
  if (_tdForecastStableTimer) {
    clearTimeout(_tdForecastStableTimer);
  }
  
  _tdForecastStableTimer = setTimeout(() => {
    _tdForecastStableTimer = null;
    tdFetchRealForecast(canvasEl, state);
  }, FORECAST_LOCATION_STABILITY_MS);
}

let _tdForecastStableTimer = null;
let _tdForecastPendingKey = null;
const FORECAST_LOCATION_STABILITY_MS = 900;

/**
 * Fetch real forecast (placeholder).
 * @param {Element} canvasEl - Canvas element
 * @param {Object} state - Form state
 * @returns {Promise<void>}
 */
export async function tdFetchRealForecast(canvasEl, state) {
  // Would call weather service in production
  // Placeholder
}

/**
 * Set real forecast cells.
 * @param {Element} inspRoot - Inspector root
 * @param {Object} data - Forecast data
 * @returns {void}
 */
export function tdSetRealForecastCells(inspRoot, data) {
  if (!inspRoot || !data) return;
  // Update forecast cells with real data
}

/**
 * Pseudo hash for deterministic demo data.
 * @param {string} s - String
 * @returns {number} Hash
 */
export function tdPseudoHash(s) {
  let hash = 0;
  for (let i = 0; i < s.length; i++) {
    hash = ((hash << 5) - hash) + s.charCodeAt(i);
    hash |= 0;
  }
  return hash;
}

/**
 * Pseudo time for demo forecast.
 * @param {number} hash - Hash
 * @param {number} sunIndex - Sun index
 * @returns {string} Time
 */
export function tdPseudoTime(hash, sunIndex) {
  return `${(hash + sunIndex) % 12 + 1}:${String((hash * 7 + sunIndex * 3) % 60).padStart(2, '0')}`;
}

/**
 * Format date.
 * @param {string} iso - ISO date
 * @returns {string} Formatted
 */
export function tdFormatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

/**
 * Format date smart.
 * @param {string} iso - ISO date
 * @returns {string} Formatted
 */
export function tdFormatDateSmart(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((d - today) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  return tdFormatDate(iso);
}

/**
 * Refresh date hint.
 * @param {Element} canvasEl - Canvas element
 * @param {string} iso - ISO date
 * @returns {void}
 */
export function tdRefreshDateHint(canvasEl, iso) {
  if (!canvasEl) return;
  const hint = canvasEl.querySelector('#td-when-rec-tip');
  if (!hint) return;
  hint.textContent = `Recommended: ${tdFormatDateSmart(iso)}`;
}

// Re-export needed functions
export { tdLooksLikeCoords } from './location.mjs';
export { tdEnvSelectedLocKey } from './weather.mjs';

/**
 * Get selected location key for forecast.
 * @param {Object} state - Form state
 * @returns {string} Location key
 */
function tdEnvSelectedLocKey(state) {
  if (!state) return 'home';
  if (state.destination && tdLooksLikeCoords(state.destination)) return 'destination';
  if (state.origin && tdLooksLikeCoords(state.origin)) return 'home';
  return 'home';
}

/**
 * Parse coordinates string.
 * @param {string} str - Coordinate string "lat, lon"
 * @returns {Object|null} {lat, lon} or null
 */
function parseCoords(str) {
  if (!str || typeof str !== 'string') return null;
  const parts = str.split(',').map(s => parseFloat(s.trim()));
  if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
    return { lat: parts[0], lon: parts[1] };
  }
  return null;
}