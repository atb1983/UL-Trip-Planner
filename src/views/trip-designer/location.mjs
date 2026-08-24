/**
 * TripDesignerView location/coordinate resolution.
 * Extracted from TripDesignerView.mjs to separate location logic from UI.
 */

import { GlobalLocationStore } from '../../utils/GlobalLocationStore.mjs';
import { getGearData } from '../../services/WeatherCoordinator.mjs';

/** Default home coordinates (Madrid fallback). */
export const DEFAULT_HOME_COORDS = { lat: 40.416775, lon: -3.703790 };

/**
 * Check if a string looks like coordinates.
 * @param {string} str - String to check
 * @returns {boolean}
 */
export function tdLooksLikeCoords(str) {
  if (!str || typeof str !== 'string') return false;
  const trimmed = str.trim();
  const coordRegex = /^-?\d+(\.\d+)?,\s*-?\d+(\.\d+)?$/;
  return coordRegex.test(trimmed);
}

/**
 * Parse coordinates string.
 * @param {string} str - Coordinate string "lat, lon"
 * @returns {Object|null} {lat, lon} or null
 */
export function parseCoords(str) {
  if (!str || typeof str !== 'string') return null;
  const parts = str.split(',').map(s => parseFloat(s.trim()));
  if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
    return { lat: parts[0], lon: parts[1] };
  }
  return null;
}

/**
 * Get home coordinates from storage or fallback.
 * @returns {Object} {lat, lon}
 */
export function tdHomeCoords() {
  try {
    const stored = GlobalLocationStore.getHomeLocation();
    if (stored && typeof stored.lat === 'number' && typeof stored.lon === 'number') {
      return { lat: stored.lat, lon: stored.lon };
    }
  } catch (_) {}
  return DEFAULT_HOME_COORDS;
}

/**
 * Check if coordinates match home location.
 * @param {number} lat - Latitude
 * @param {number} lon - Longitude
 * @returns {boolean}
 */
export function tdIsHomeCoords(lat, lon) {
  const home = tdHomeCoords();
  return Math.abs(lat - home.lat) < 0.001 && Math.abs(lon - home.lon) < 0.001;
}

/**
 * Get available user location (from GPS, manual, or home fallback).
 * @returns {Object|null} {lat, lon, name} or null
 */
export function tdGetAvailableUserLocation() {
  // Try GPS/current location first
  if (typeof navigator !== 'undefined' && navigator.geolocation) {
    // This is async - would need a callback/promise version
    // For now, return null to indicate async needed
    return null;
  }
  return tdHomeCoords();
}

/**
 * Compute haversine distance between two points.
 * @param {number} lat1 - Latitude 1
 * @param {number} lon1 - Longitude 1
 * @param {number} lat2 - Latitude 2
 * @param {number} lon2 - Longitude 2
 * @returns {number} Distance in km
 */
export function tdComputeHaversineDistance(lat1, lon1, lat2, lon2) {
  const R = 6371; // Earth radius in km
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function toRad(deg) {
  return deg * Math.PI / 180;
}

/**
 * Resolve home location (with reverse geocode if needed).
 * @returns {Promise<Object>} {lat, lon, name}
 */
export async function tdResolveHomeLocation() {
  const home = tdHomeCoords();
  return {
    lat: home.lat,
    lon: home.lon,
    name: 'Home',
  };
}

/**
 * Resolve origin coordinates from state.
 * @param {Object} state - Form state
 * @returns {Object} {lat, lon, name}
 */
export function tdResolveOriginCoords(state) {
  if (!state) return tdHomeCoords();
  
  // If origin is set and looks like coords, parse it
  if (state.origin && tdLooksLikeCoords(state.origin)) {
    const coords = parseCoords(state.origin);
    if (coords) return { ...coords, name: state.origin };
  }
  
  // Fallback to home
  return tdHomeCoords();
}

/**
 * Check if origin matches home coordinates.
 * @param {Object} state - Form state
 * @returns {boolean}
 */
export function tdResolveHomeMatch(state) {
  const originCoords = tdResolveOriginCoords(state);
  const homeCoords = tdHomeCoords();
  return tdIsHomeCoords(originCoords.lat, originCoords.lon);
}

/**
 * Resolve forecast location from state.
 * Prefers destination if set, otherwise origin, otherwise home.
 * @param {Object} state - Form state
 * @returns {Object} {lat, lon, name}
 */
export function tdResolveForecastLocation(state) {
  if (!state) return tdHomeCoords();
  
  // Try destination first
  if (state.destination && tdLooksLikeCoords(state.destination)) {
    const coords = parseCoords(state.destination);
    if (coords) return { ...coords, name: state.destination };
  }
  
  // Try origin
  if (state.origin && tdLooksLikeCoords(state.origin)) {
    const coords = parseCoords(state.origin);
    if (coords) return { ...coords, name: state.origin };
  }
  
  // Fallback to home
  return tdHomeCoords();
}

/**
 * Get origin label for display.
 * @param {Object} state - Form state
 * @returns {string} Display label
 */
export function tdOriginLabel(state) {
  if (!state || !state.origin) return 'Set start point';
  return state.origin;
}

/**
 * Resolve destination coordinates.
 * @param {Object} state - Form state
 * @returns {Object|null} {lat, lon} or null
 */
export function _resolveDestCoords(state) {
  if (!state || !state.destination) return null;
  if (tdLooksLikeCoords(state.destination)) {
    return parseCoords(state.destination);
  }
  return null;
}

/**
 * Get location label for a coordinate pair.
 * Uses reverse geocode via weather service if available.
 * @param {number} lat - Latitude
 * @param {number} lon - Longitude
 * @returns {Promise<string>} Location name
 */
export async function getLocationLabel(lat, lon) {
  try {
    // Try to use the weather service for reverse geocode
    if (typeof getGearData === 'function') {
      // This would need the weather service - simplified for now
      return `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
    }
  } catch (_) {}
  return `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
}

/**
 * Validate location input.
 * @param {string} input - User input
 * @returns {Object} Validation result
 */
export function validateLocationInput(input) {
  if (!input || typeof input !== 'string') {
    return { valid: false, reason: 'Empty input' };
  }
  
  const trimmed = input.trim();
  if (trimmed.length < 2) {
    return { valid: false, reason: 'Too short' };
  }
  
  if (tdLooksLikeCoords(trimmed)) {
    const coords = parseCoords(trimmed);
    if (coords) {
      return { valid: true, coords, isCoords: true };
    }
    return { valid: false, reason: 'Invalid coordinate format' };
  }
  
  return { valid: true, isCoords: false, name: trimmed };
}