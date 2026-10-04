// src/services/AstroSkyPayload.mjs
//
// Single browser-side owner of the computed sky payload.
//
// WHY THIS EXISTS
// ---------------
// `src/services/AstroEventsService.mjs` builds a rich `enrichedSky` payload
// (sun/moon positions, day length, twilight crossings, golden + blue hour
// windows, moon phase/illumination, conditions). That module is SERVER-ONLY:
// it imports Node's `child_process` and the bare specifier `astronomy-engine`,
// neither of which a browser can resolve. It therefore cannot be published as
// `window.AstroEventsService`, and several surfaces used to read that global —
// which was permanently `undefined`, so every one of those reads was a silent
// no-op.
//
// The payload now travels to the browser over the `getAstroEventsData` RPC
// (see `server/rpc/astro.js`), and this module owns the local copy of it.
// STORAGE CONTRACT
//   key    : td_astro_enriched_sky_v1
//   owner  : this module, exclusively
//   shape  : the enrichedSky object as produced by AstroEventsService.
//            Timestamps are ISO strings (JSON round-trip). read() hands back
//            those instants verbatim — wrap them in `new Date(...)`. The
//            derived helpers (sunTimes) convert to LOCAL 'HH:MM' for display.
//   why a separate key: `td_astro_events_v3` holds a BARE EVENTS ARRAY and is
//            read as one by the panel, SkyDataService, CelestialCatalogue,
//            AstroEventsService.getSunTimes and inspirationWidget. Reshaping it
//            would need a migration across all five, so the sky payload gets
//            its own namespaced key instead.
//   staleness: read() returns null once the payload is older than MAX_AGE_MS,
//            so every reader degrades to its fallback rather than showing a
//  wrong night's sky.
//   removal: delete the key; every reader degrades to its fallback.

const KEY = 'td_astro_enriched_sky_v1';

// Max age before the payload is treated as absent. The payload describes ONE
// night at ONE place, so serving a week-old copy as tonight's sky is a wrong
// answer, not a slow one. The RPC caches for 12h, so 36h comfortably covers a
// cached round trip while still bounding the staleness.
const MAX_AGE_MS = 36 * 60 * 60 * 1000;

function _storage() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch (_) { return null; }
}

/**
 * The persisted sky payload, or null when absent, malformed, or STALE.
 * Never throws.
 *
 * The payload carries `date` (the night it describes). `savedAt` is stamped on
 * write. A payload whose savedAt is older than MAX_AGE_MS is treated as absent
 * so a stale cache degrades to the month-table fallback rather than asserting
 * a wrong sky.
 */
function read() {
  var store = _storage();
  if (!store) return null;
  try {
    var raw = store.getItem(KEY);
    if (!raw) return null;
    var parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    var savedAt = Number(parsed.__savedAt || 0);
    if (!savedAt || (Date.now() - savedAt) > MAX_AGE_MS) return null;
    return parsed;
  } catch (_) { return null; }
}

/** Persist a payload from the getAstroEventsData RPC. Never throws. */
function write(payload) {
  var store = _storage();
  if (!store || !payload || typeof payload !== 'object') return false;
  try {
    // __savedAt is our own bookkeeping field, not part of the service payload.
    var stamped = {};
    for (var k in payload) {
      if (Object.prototype.hasOwnProperty.call(payload, k) && k !== '__savedAt') stamped[k] = payload[k];
    }
    stamped.__savedAt = Date.now();
    store.setItem(KEY, JSON.stringify(stamped));
    return true;
  } catch (_) { return false; }
}

/**
 * Adopt a `getAstroEventsData` RPC result: persist its `enrichedSky` when
 * present, and return the result unchanged.
 *
 * `getAstroEventsData` has more than one caller (the Celestial Outlook panel
 * and the dashboard CelestialOutlookWidget), and both need the payload on
 * disk. Doing the write inside one consumer's private fetch helper meant the
 * widget path never persisted it, so the surfaces stayed empty unless the user
 * happened to open the panel and hit Refresh. Both callers go through here so
 * the write has exactly one owner.
 *
 * A cached response from before this field existed simply has no
 * `enrichedSky`; that is a no-op, not a failure.
 */
function fromRpcResult(result) {
  if (result && typeof result === 'object' && result.enrichedSky) {
    write(result.enrichedSky);
  }
  return result;
}

function clear() {
  var store = _storage();
  if (!store) return;
  try { store.removeItem(KEY); } catch (_) {}
}

function _pick(payload) {
  return (payload && typeof payload === 'object') ? payload : null;
}

/**
 * ISO instant → local 'HH:MM' wall-clock string.
 *
 * The payload stores absolute instants (JSON round-trip turns the Dates into
 * ISO strings), but every consumer wants a DISPLAY time:
 * SkyDataService.parseTimeToHours and CelestialCatalogue.to24h both regex for
 * `HH:MM`, so an ISO string handed to them yields the UTC digits silently —
 * every sunrise was off by the viewer's UTC offset. The Celestial panel pushes
 * the value straight into a text row.
 *
 * Converting once here, at the single owner, keeps all three correct and stops
 * the next consumer re-deriving it.
 */
function _localHM(value) {
  if (!value) return null;
  var d = (value instanceof Date) ? value : new Date(value);
  if (isNaN(d.getTime())) return null;
  var h = String(d.getHours()).padStart(2, '0');
  var m = String(d.getMinutes()).padStart(2, '0');
  return h + ':' + m;
}

/**
 * Sun/moon times derived from the persisted payload.
 * Mirrors AstroEventsService.getSunTimes() "Source 1" so both agree.
 * Returns an all-null object (never null) when there is no payload.
 */
function sunTimes() {
  var p = _pick(read());
  var out = {
    sunrise: null, sunset: null, goldenHour: null, moonrise: null, moonset: null,
    moonPhase: null, moonIllum: null,
    dayLength: null, sunDistance: null, moonAngle: null, moonParallacticAngle: null
  };
  if (!p) return out;
  if (p.sunrise) out.sunrise = _localHM(p.sunrise);
  if (p.sunset) out.sunset = _localHM(p.sunset);
  if (p.morning && p.morning.goldenHourBegin) out.goldenHour = _localHM(p.morning.goldenHourBegin);
  if (p.moon) {
    if (p.moon.phase != null) out.moonPhase = p.moon.phase;
    if (p.moon.illumination != null) out.moonIllum = p.moon.illumination;
  }
  if (p.dayLength != null) out.dayLength = p.dayLength;
  if (p.sunDistance != null) out.sunDistance = p.sunDistance;
  if (p.moonAngle != null) out.moonAngle = p.moonAngle;
  if (p.moonParallacticAngle != null) out.moonParallacticAngle = p.moonParallacticAngle;
  return out;
}

function _minutesBetween(begin, end) {
  if (!begin || !end) return 0;
  var b = new Date(begin);
  var e = new Date(end);
  if (isNaN(b.getTime()) || isNaN(e.getTime())) return 0;
  return Math.max(0, Math.round((e - b) / 60000));
}

/**
 * Golden-hour and blue-hour durations in minutes, from the persisted payload.
 * Field casing is camelCase (see AstroEventsService._computeEnrichedSky).
 * Returns zeros rather than null so callers never guard.
 */
function hourDurations() {
  var p = _pick(read());
  if (!p) return { goldenHours: { morningMinutes: 0, eveningMinutes: 0 }, blueHours: { morningMinutes: 0, eveningMinutes: 0 } };
  var m = p.morning || {};
  var e = p.evening || {};
  return {
    goldenHours: {
      morningMinutes: _minutesBetween(m.goldenHourBegin, m.goldenHourEnd),
      eveningMinutes: _minutesBetween(e.goldenHourBegin, e.goldenHourEnd)
    },
    blueHours: {
      morningMinutes: _minutesBetween(m.blueHourBegin, m.blueHourEnd),
      eveningMinutes: _minutesBetween(e.blueHourBegin, e.blueHourEnd)
    }
  };
}

var AstroSkyPayload = {
  KEY: KEY,
  MAX_AGE_MS: MAX_AGE_MS,
  read: read,
  write: write,
  fromRpcResult: fromRpcResult,
  clear: clear,
  sunTimes: sunTimes,
  hourDurations: hourDurations
};

// Bridge: the panel and several widgets are include-pipeline consumers that
// cannot import an ES module. One documented global, one owner.
if (typeof window !== 'undefined') {
  window.AstroSkyPayload = AstroSkyPayload;
}

export { AstroSkyPayload, KEY as ASTRO_SKY_PAYLOAD_KEY };
export default AstroSkyPayload;