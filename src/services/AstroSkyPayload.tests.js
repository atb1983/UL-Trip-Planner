'use strict';

// Regression coverage for src/services/AstroSkyPayload.mjs — the single
// browser-side owner of the computed sky payload.
//
// Why this module exists: AstroEventsService builds a rich `enrichedSky`
// payload but is SERVER-ONLY (it imports Node `child_process` and the bare
// specifier `astronomy-engine`, neither resolvable in a browser). Several
// surfaces used to read `window.AstroEventsService`, which could therefore
// never be defined, so every one of those reads silently produced nothing.
// The payload now rides the `getAstroEventsData` RPC and this module owns the
// local copy.
//
// These tests lock: the storage contract, the never-throw guarantee, the
// camelCase field contract, and the non-zero durations that the old
// snake_case read silently zeroed out.

const assert = require('assert');
const path = require('path');

const modPath = path.join(__dirname, 'AstroSkyPayload.mjs');

function makeStorage(initial) {
  const data = Object.assign({}, initial || {});
  return {
    data,
    getItem: (k) => (Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    removeItem: (k) => { delete data[k]; }
  };
}

async function run() {
  const src = require('fs').readFileSync(modPath, 'utf8');
  // Strip comments: the module's own header explains WHY it avoids
  // td_astro_events_v3, and that prose must not read as a live access.
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');

  // ── Storage contract ─────────────────────────────────────────────────
  assert.ok(code.includes("const KEY = 'td_astro_enriched_sky_v1';"),
    'the payload has its own namespaced key');
  assert.ok(!/td_astro_events_v3/.test(code),
    'the payload never touches td_astro_events_v3 — that key holds a bare events array read as one by five other modules, so reshaping it would need a migration');
  assert.equal((code.match(/window\.[A-Za-z_$][\w$]*\s*=/g) || []).length, 1,
    'the module publishes exactly one bridge global and nothing else');

  // Import into a fake browser.
  function load(storage) {
    delete require.cache[require.resolve(modPath)];
    const win = { localStorage: storage };
    globalThis.window = win;
    // The module reads `window` at module-eval time for the bridge.
    const loaded = require(modPath);
    return { api: loaded.AstroSkyPayload, win };
  }

  // ── read() ───────────────────────────────────────────────────────────
  {
    const storage = makeStorage();
    const { api } = load(storage);
    assert.equal(api.read(), null, 'no payload yet → null');
    assert.equal(api.KEY, 'td_astro_enriched_sky_v1', 'the key is exposed for tests and callers');

    storage.setItem('td_astro_enriched_sky_v1', '{not json');
    assert.equal(api.read(), null, 'malformed JSON → null, never throws');

    storage.setItem('td_astro_enriched_sky_v1', JSON.stringify({ sunrise: '2026-06-15T05:12:00.000Z', __savedAt: Date.now() }));
    assert.equal(api.read().sunrise, '2026-06-15T05:12:00.000Z', 'a fresh stored payload round-trips');

    // Staleness: the payload describes ONE night at ONE place, so an old copy
    // must degrade to null rather than be served as tonight's sky.
    storage.setItem('td_astro_enriched_sky_v1', JSON.stringify({ sunrise: 'x', __savedAt: Date.now() - (api.MAX_AGE_MS + 1000) }));
    assert.equal(api.read(), null, 'a payload older than MAX_AGE_MS is treated as absent');
    storage.setItem('td_astro_enriched_sky_v1', JSON.stringify({ sunrise: 'x' }));
    assert.equal(api.read(), null, 'a payload with no savedAt stamp is treated as absent');
  }

  // ── write() / clear() ────────────────────────────────────────────────
  {
    const storage = makeStorage();
    const { api } = load(storage);
    assert.equal(api.write({ sunrise: 'x' }), true, 'write reports success');
    assert.equal(api.read().sunrise, 'x', 'write then read round-trips');
    assert.ok(api.read().__savedAt > 0, 'write stamps __savedAt for the staleness guard');
    assert.equal(api.write(null), false, 'write rejects a non-payload');
    api.clear();
    assert.equal(api.read(), null, 'clear removes the payload');
  }

  // ── Never throws when there is no storage at all ─────────────────────
  {
    const { api } = load(undefined);
    assert.equal(api.read(), null, 'no localStorage → null, no throw');
    assert.equal(api.write({ sunrise: 'x' }), false, 'no localStorage → write is a no-op');
    assert.doesNotThrow(() => api.clear(), 'clear without storage does not throw');
    const times = api.sunTimes();
    assert.equal(times.sunrise, null, 'sunTimes degrades to all-null without a payload');
    const dur = api.hourDurations();
    assert.deepEqual(dur.goldenHours, { morningMinutes: 0, eveningMinutes: 0 }, 'durations degrade to zeros');
  }

  // ── sunTimes() mirrors AstroEventsService.getSunTimes() "Source 1" ────
  {
    const storage = makeStorage();
    const { api } = load(storage);
    api.write({
      sunrise: '2026-06-15T05:12:00.000Z',
      sunset: '2026-06-15T20:48:00.000Z',
      dayLength: 15.6,
      sunDistance: 152100000,
      moonAngle: 0.49,
      moonParallacticAngle: 12.3,
      morning: { goldenHourBegin: '2026-06-15T05:12:00.000Z', goldenHourEnd: '2026-06-15T05:40:00.000Z' },
      moon: { phase: 128.4, illumination: 62.1 }
    });
    const t = api.sunTimes();
    // sunTimes() converts the ISO instants to LOCAL 'HH:MM' at the owner.
    // SkyDataService.parseTimeToHours and CelestialCatalogue.to24h both regex
    // for HH:MM, so handing them an ISO string silently yielded the UTC digits
    // — every sunrise was off by the viewer's UTC offset.
    assert.match(t.sunrise, /^\d{2}:\d{2}$/, 'sunrise is a local HH:MM string, not an ISO blob');
    assert.match(t.sunset, /^\d{2}:\d{2}$/, 'sunset is a local HH:MM string, not an ISO blob');
    assert.match(t.goldenHour, /^\d{2}:\d{2}$/, 'goldenHour is a local HH:MM string');
    // The instant must still be correct to the minute in the viewer's zone.
    const expectLocal = (iso) => {
      const d = new Date(iso);
      return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    };
    assert.equal(t.sunrise, expectLocal('2026-06-15T05:12:00.000Z'), 'sunrise is the LOCAL wall clock of that instant');
    assert.equal(t.sunset, expectLocal('2026-06-15T20:48:00.000Z'), 'sunset is the LOCAL wall clock of that instant');
    assert.equal(api.read().sunrise, '2026-06-15T05:12:00.000Z', 'read() still hands back the raw ISO instant');
    assert.equal(t.moonrise, null, 'no moonrise in this payload');
    assert.equal(t.moonset, null, 'no moonset in this payload');
    assert.equal(t.moonPhase, 128.4, 'moon phase surfaced');
    assert.equal(t.moonIllum, 62.1, 'moon illumination surfaced');
    assert.equal(t.dayLength, 15.6, 'day length surfaced');
    assert.equal(t.moonAngle, 0.49, 'moon angular size surfaced');
    assert.equal(t.moonParallacticAngle, 12.3, 'moon parallactic angle surfaced');
  }

  // ── fromRpcResult(): the ONE place the payload is persisted ───────────
  {
    const storage = makeStorage();
    const { api } = load(storage);
    const withSky = { events: [{ name: 'x' }], enrichedSky: { sunrise: '2026-06-15T05:12:00.000Z' } };
    assert.equal(api.fromRpcResult(withSky), withSky, 'fromRpcResult returns the result unchanged');
    assert.equal(api.read().sunrise, '2026-06-15T05:12:00.000Z', 'a result carrying enrichedSky is persisted');

    // A response cached before this field existed simply has none.
  api.clear();
    api.clear();
    const noSky = { events: [] };
    assert.equal(api.fromRpcResult(noSky), noSky, 'a result without enrichedSky passes through');
    assert.equal(api.read(), null, 'a result without enrichedSky persists nothing');
    assert.equal(api.fromRpcResult(null), null, 'a null result is tolerated');
    assert.equal(api.fromRpcResult({ error: 'boom' }).error, 'boom', 'an error result passes through');
  }

  // ── hourDurations(): the bug B-2 was about ───────────────────────────
  // The producer writes camelCase; the old consumer read snake_case and so
  // returned all zeros for every caller, permanently hiding the golden-hour
  // and blue-hour rows. These assertions FAIL if the casing ever drifts.
  {
    const storage = makeStorage();
    const { api } = load(storage);
    api.write({
      morning: {
        goldenHourBegin: '2026-06-15T05:12:00.000Z', goldenHourEnd: '2026-06-15T05:40:00.000Z',
        blueHourBegin: '2026-06-15T04:50:00.000Z', blueHourEnd: '2026-06-15T05:12:00.000Z'
      },
      evening: {
        goldenHourBegin: '2026-06-15T20:20:00.000Z', goldenHourEnd: '2026-06-15T20:48:00.000Z',
        blueHourBegin: '2026-06-15T20:48:00.000Z', blueHourEnd: '2026-06-15T21:10:00.000Z'
      }
    });
    const d = api.hourDurations();
    assert.equal(d.goldenHours.morningMinutes, 28, 'morning golden hour is 28 min, not 0');
    assert.equal(d.goldenHours.eveningMinutes, 28, 'evening golden hour is 28 min, not 0');
    assert.equal(d.blueHours.morningMinutes, 22, 'morning blue hour is 22 min, not 0');
    assert.equal(d.blueHours.eveningMinutes, 22, 'evening blue hour is 22 min, not 0');
  }

  // Degenerate inputs must produce zeros, never NaN or negatives.
  {
    const storage = makeStorage();
    const { api } = load(storage);
    api.write({ morning: { goldenHourBegin: '2026-06-15T05:40:00.000Z', goldenHourEnd: '2026-06-15T05:12:00.000Z' } });
    assert.equal(api.hourDurations().goldenHours.morningMinutes, 0, 'an inverted window clamps to 0');

    api.write({ morning: { goldenHourBegin: 'garbage', goldenHourEnd: 'garbage' } });
    assert.equal(api.hourDurations().goldenHours.morningMinutes, 0, 'unparseable stamps → 0');

    api.write({});
    assert.deepEqual(api.hourDurations().blueHours, { morningMinutes: 0, eveningMinutes: 0 },
      'a payload with no morning/evening block → zeros');
  }

  // ── The server must actually put the payload in the cache + projection ──
  {
    const fs = require('fs');
    const svc = fs.readFileSync(path.join(__dirname, 'AstroEventsService.mjs'), 'utf8');
    assert.ok(/const dataToCache = \{ events: combined, lastUpdated: Date\.now\(\), enrichedSky: enrichedSky \|\| null \}/.test(svc),
      'fetchEvents caches enrichedSky — without this getEnrichedSkyData() returned null for EVERY caller');
    assert.ok(/minutesBetween\(morning\.goldenHourBegin, morning\.goldenHourEnd\)/.test(svc),
      "AstroEventsService.computeHourDurations reads camelCase — reading snake_case returned all zeros (B-2)");
    assert.ok(!/golden_hour_begin|blue_hour_begin/.test(svc),
      'no snake_case golden/blue-hour read survives anywhere in the service');

    const presenter = fs.readFileSync(path.join(__dirname, '..', 'presenters', 'AstroEventsPresenter.mjs'), 'utf8');
    assert.ok(/enrichedSky,\s*\n\s*location: config\.location,/.test(presenter),
      'the presenter carries enrichedSky through instead of dropping it');

    const astroRpc = fs.readFileSync(path.join(__dirname, '..', '..', 'server', 'rpc', 'astro.js'), 'utf8');
    assert.ok(/enrichedSky: forecast\.enrichedSky \|\| null,/.test(astroRpc),
      'the getAstroEventsData projection includes enrichedSky — the only browser delivery path');
  }

  delete globalThis.window;
  console.log('AstroSkyPayload.tests.js: all assertions passed');
}

if (require.main === module) {
  run().catch((error) => {
    console.error('AstroSkyPayload.tests.js FAILED:', error);
    process.exitCode = 1;
  });
}

module.exports = { run };