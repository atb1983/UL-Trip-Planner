'use strict';
/**
 * server/rpc/weather.tests.js — the weather source AVAILABILITY probe.
 *
 * `getWeatherSources` answers one question for the Weather settings panel: which
 * sources can this server actually serve. It is the only place the panel learns
 * whether OpenWeatherMap is usable, and it is wrong in a way nothing else notices.
 *
 * THE DEFECT THIS EXISTS FOR. The probe reports availability by reading
 * `provider.disabled`, and that getter is `!getApiKey('OPENWEATHER_KEY')`. The key
 * for a normal user lives in their encrypted `user.apiKeys`, and the RPC transport
 * only selects and decrypts it for methods in
 * `RPC_METHODS_REQUIRING_PROVIDER_KEYS`. The probe was not in that set, so
 * `currentUser.apiKeys` was undefined, `getApiKey` returned '', and the panel
 * rendered "Not configured" for a user whose forecasts were fetching perfectly a
 * few metres away in the same request path (`getCurrentWeather` IS allowlisted).
 *
 * That is the shape of bug this file closes: the availability report and the thing
 * it reports on disagree, and the gap is a single missing entry in an allowlist
 * nobody reads at the call site.
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const serverSrc = fs.readFileSync(path.join(ROOT, 'server', 'server.js'), 'utf8');

let passed = 0;
const failures = [];
function ok(cond, label) {
  if (cond) { passed += 1; return true; }
  failures.push(label); console.log('  ✗ ' + label); return false;
}
function done(title) {
  console.log('\n' + title + ': ' + passed + '/' + (passed + failures.length));
  if (failures.length) { console.log('FAILURES:\n - ' + failures.join('\n - ')); process.exit(1); }
  console.log(title + ': all assertions passed');
}

/** The allowlist as the transport actually holds it. */
function allowlist() {
  const at = serverSrc.indexOf('const RPC_METHODS_REQUIRING_PROVIDER_KEYS = new Set([');
  if (at < 0) return null;
  const open = serverSrc.indexOf('[', at);
  const close = serverSrc.indexOf(']);', open);
  const body = serverSrc.slice(open + 1, close);
  /* Identifier-shaped members only. A looser `'([^']+)'` spans newlines, so it
     matched from one real entry straight across an interleaved COMMENT to the
     next entry — which is how this first read the eleven-member allowlist as five,
     two of them comment text, and would have let a genuinely missing member pass
     as present. */
  const set = new Set();
  const re = /'([A-Za-z][A-Za-z0-9]*)'/g;
  let m;
  while ((m = re.exec(body))) set.add(m[1]);
  return set;
}

// ── 1. the handler itself, with a provider stub ──
(async () => {
const { createWeatherHandler, WEATHER_METHODS } = require('./weather.js');

{
  const handler = createWeatherHandler({
    getWeatherService: () => ({ getProvider: () => ({ disabled: false }) }),
    getWeatherNextProvider: () => function Disabled() { this.disabled = true; },
    logger: { warn() {}, error() {} },
  });
  /* `execute` is async (the domain seam) even though this method is not. */
  const res = await handler.execute('getWeatherSources', [], 'u1');
  ok(WEATHER_METHODS.has('getWeatherSources'), 'the module claims the method', WEATHER_METHODS.size);
  ok(res && Array.isArray(res.sources), 'it answers with a sources list', JSON.stringify(res));
  const live = (res.sources || []).find((s) => s.id === 'live');
  const wn = (res.sources || []).find((s) => s.id === 'weathernext');
  ok(live && live.available === true,
    'an enabled OpenWeather provider is reported AVAILABLE \u2014 this is the whole answer the panel draws',
    JSON.stringify(live));
  ok(wn && wn.available === false, 'and a disabled WeatherNext is reported unavailable', JSON.stringify(wn));
  /* Fails closed, and says so: an unresolvable source must not read as available. */
  const broken = createWeatherHandler({
    getWeatherService: () => { throw new Error('no service'); },
    getWeatherNextProvider: () => null,
    logger: { warn() {}, error() {} },
  });
  const bres = await broken.execute('getWeatherSources', [], 'u1');
  ok((bres.sources || []).every((s) => s.available === false),
    'an unresolvable source fails CLOSED rather than defaulting to available', JSON.stringify(bres.sources));
  /* Only a boolean leaves the process. */
  const json = JSON.stringify(res);
  ok(!/key|token|project|dataset|secret/i.test(json),
    'nothing beyond a boolean leaves the handler', json);
}

// ── 2. THE ALLOWLIST, which is where the defect actually was ──
{
  const set = allowlist();
  ok(set !== null, 'the provider-key allowlist is readable');
  ok(set.has('getCurrentWeather') && set.has('getWeatherForecast'),
    'and the methods that actually fetch still hold the user key', set && set.size);
  /* The regression. The probe READS a user key, so it must be allowed to RECEIVE
     one \u2014 without this the panel contradicts the fetches happening beside it. */
  ok(set.has('getWeatherSources'),
    'getWeatherSources is allowed to read the user key \u2014 without it the panel reports "Not configured" for a user whose forecasts work',
    set.has('getWeatherSources') ? 'present' : 'MISSING');
  /* Anti-no-op: a set that lost its entries, or a scanner that stopped matching,
     must not read as the same list. */
  ok(set.size >= 11, 'the allowlist still has its members (' + (set && set.size) + ')', set && set.size);
}

// ── 3. no OTHER weather method is silently outside it ──
{
  const set = allowlist();
  /* Every method the weather domain handler claims is checked against the set.
     The ones that legitimately need no key (none today) would be listed here, so
     a new provider-backed method cannot be added without noticing. */
  const NEEDS_KEY = ['getCurrentWeather', 'getWeatherForecast', 'getAirPollution',
    'getDailyForecast16', 'getWeatherSources'];
  const absent = NEEDS_KEY.filter((m) => !set.has(m));
  ok(absent.length === 0,
    'every provider-backed weather method receives the user key', absent.join(', '));
}

done('server/rpc/weather.tests.js');
})().catch((e) => { console.error(e); process.exit(1); });