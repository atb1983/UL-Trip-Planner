/**
 * SafetyCard.mjs — the OFFLINE artefact behind abort help (tier 0).
 * ============================================================================
 *
 * docs/active-trip-on-trail-timeline-audit.md §3.14: the one part of "need
 * help?" that must work on one bar, with no account and no permission prompt.
 * It is a pure formatter — no storage, no network, no side effects — so the
 * surface can render it from memory and a test can pin every line.
 *
 * It does NOT send anything. The card is text a human copies, texts or reads
 * aloud; the surface that offers `sms:`/`tel:` links owns that action, and the
 * caller supplies translated labels.
 */

'use strict';

function _num(v) {
  return (typeof v === 'number' && isFinite(v)) ? v : null;
}

/** "38.9123, -3.9876" — decimal degrees, 4 dp (~11 m). */
export function formatDd(lat, lon) {
  const a = _num(lat);
  const b = _num(lon);
  if (a === null || b === null) return '';
  return a.toFixed(4) + ', ' + b.toFixed(4);
}

/** "38°54'44\"N 3°59'15\"W" — what a voice can read to a dispatcher. */
export function formatDms(lat, lon) {
  const a = _num(lat);
  const b = _num(lon);
  if (a === null || b === null) return '';
  const one = (value, pos, neg) => {
    const abs = Math.abs(value);
    const deg = Math.floor(abs);
    const minFloat = (abs - deg) * 60;
    const min = Math.floor(minFloat);
    const sec = Math.round((minFloat - min) * 60);
    const safeSec = sec === 60 ? 0 : sec;
    const safeMin = sec === 60 ? min + 1 : min;
    return deg + '°' + safeMin + "'" + safeSec + '"' + (value >= 0 ? pos : neg);
  };
  return one(a, 'N', 'S') + ' ' + one(b, 'E', 'W');
}

const DEFAULT_LABELS = {
  trip: 'Trip',
  lastCheckIn: 'Last check-in',
  coordinates: 'Coordinates',
  coordinatesDms: 'Coordinates (DMS)',
  plannedReturn: 'Planned return',
  contact: 'Emergency contact',
  progress: 'Progress'
};

/**
 * @param {Object} input
 * @param {string} [input.tripName]
 * @param {{name?:string,time?:string}} [input.lastArrival]
 * @param {{lat:number,lon:number}} [input.coords]
 * @param {string} [input.plannedReturn] already formatted
 * @param {{name?:string,phone?:string}} [input.contact]
 * @param {string} [input.progress] e.g. "2 / 4 stops"
 * @param {Object} [input.labels] translated labels (EN defaults otherwise)
 */
export function buildSafetyCard(input) {
  const src = input || {};
  const labels = Object.assign({}, DEFAULT_LABELS, src.labels || {});
  const lines = [];

  const trip = src.tripName == null ? '' : String(src.tripName).trim();
  if (trip) lines.push({ key: 'trip', label: labels.trip, value: trip });

  if (src.lastArrival && (src.lastArrival.name || src.lastArrival.time)) {
    const name = src.lastArrival.name ? String(src.lastArrival.name) : '';
    const time = src.lastArrival.time ? String(src.lastArrival.time) : '';
    const value = [name, time].filter(Boolean).join(' · ');
    if (value) lines.push({ key: 'lastCheckIn', label: labels.lastCheckIn, value: value });
  }

  const dd = formatDd(src.coords && src.coords.lat, src.coords && src.coords.lon);
  const dms = formatDms(src.coords && src.coords.lat, src.coords && src.coords.lon);
  if (dd) lines.push({ key: 'coordinates', label: labels.coordinates, value: dd });
  if (dms) lines.push({ key: 'coordinatesDms', label: labels.coordinatesDms, value: dms });

  if (src.progress) lines.push({ key: 'progress', label: labels.progress, value: String(src.progress) });
  if (src.plannedReturn) {
    lines.push({ key: 'plannedReturn', label: labels.plannedReturn, value: String(src.plannedReturn) });
  }

  const contactName = src.contact && src.contact.name ? String(src.contact.name) : '';
  const contactPhone = src.contact && src.contact.phone ? String(src.contact.phone) : '';
  const hasContact = !!(contactName || contactPhone);
  if (hasContact) {
    const value = [contactName, contactPhone].filter(Boolean).join(' · ');
    lines.push({ key: 'contact', label: labels.contact, value: value });
  }

  // DMS is for reading aloud; the SMS carries the decimal pair only, because a
  // message with two coordinate formats is harder to paste into a map.
  const smsText = lines
    .filter((l) => l.key !== 'coordinatesDms')
    .map((l) => l.label + ': ' + l.value)
    .join('\n');

  return {
    ok: lines.length > 0,
    lines: lines,
    smsText: smsText,
    hasContact: hasContact,
    hasCoords: !!dd
  };
}

export default { formatDd, formatDms, buildSafetyCard };
