/* weather.mjs — TripDesigner helper functions (decomposed from monolith).
 * Shared state lives in ./state.mjs (globalThis). Functions are attached to
 * globalThis so bare calls resolve in real ES modules.
 */
globalThis.tdMapWeatherToPreviewShape = function tdMapWeatherToPreviewShape(data, locName) {
  if (!data || typeof data !== 'object') return null;
  var cur = (data.current && typeof data.current === 'object') ? data.current : {};
  if (typeof cur.temp !== 'number') return null;
  var firstDay = (data.days && data.days[0] && typeof data.days[0] === 'object') ? data.days[0] : {};
  return {
    location: data.location || locName || 'Current Location',
    dt: cur.dt || data.dt,
    temp: cur.temp,
    feel: cur.feel,
    wind: cur.wind,
    windDeg: cur.windDeg,
    // Gusts and the precipitation AMOUNT travel with the reading they belong
    // to. Without them the Conditions card could only state the steady wind and
    // the chance of rain, so the two numbers a camper actually acts on (gusts,
    // mm per block) were in the payload and unreachable from the card.
    gust: cur.gust,
    humidity: cur.humidity,
    rain: cur.rain != null ? cur.rain : 0,
    precipMm: cur.precipMm,
    snowMm: cur.snowMm,
    uvi: cur.uvi,
    condition: cur.condition,
    clouds: cur.clouds,
    thermalIcon: cur.thermalIcon,
    // User request: the Conditions Preview card must know whether it holds
    // REAL or mock/demo data (the mock provider feeds this path when no
    // API key is configured — without the flag the card claimed "Live").
    // The WeatherService marks normalized demo payloads with isDemo.
    isDemo: !!(data.isDemo || data.demo || (cur.isDemo === true)),
    // Per-day window data (the multi-day Conditions tile ranges read the
    // days[] slots: actualLow/actualHigh/peak.wind + start/peak/cold
    // rain|wind|humidity). Carried through so the aggregate never falls
    // back to single values for 2+ day trips.
    days: (Array.isArray(data.days) && data.days.length) ? data.days : null,
    sunrise: data.sunrise || firstDay.sunrise,
    sunset: data.sunset || firstDay.sunset,
    moonrise: data.moonrise || firstDay.moonrise,
    moonset: data.moonset || firstDay.moonset,
    isNight: !!data.isNight,
    lastUpdatedRaw: data.lastUpdatedRaw || (cur.dt ? cur.dt * 1000 : Date.now()),
    lastUpdated: data.lastUpdated || 'N/A'
  };
};

/**
 * The DEVICE copy of the forecast for the SELECTED location — read
 * SYNCHRONOUSLY (AppCache, then the warm client WeatherService), or null.
 *
 * The forecast-location chips switch which place the Conditions card previews,
 * and a place the user already looked at is usually still on the device — so
 * the swap can paint that place's forecast in the same tick instead of
 * blanking the card and waiting for a round trip (user request: "if we already
 * have the data (it is cached) we should see the forecast when swapping
 * between days or locations without delay or flickering").
 *
 * A HOME start needs no special case: `tdResolveForecastLocation` already
 * resolves it to the home coordinates, so the same read serves every
 * location — the old home-only pre-fill was this function with the origin chain
 * hard-coded.
 *
 * The cache ARGS must be the object the fetch itself uses —
 * `tdResolveForecastLocation` ({ lat, lon, name }, in that key order) — because
 * the AppCache key is a hash of them: a payload rebuilt with its keys in
 * another order reads a different entry and misses (silently, as a cache miss).
 */
globalThis.tdPrefillForecastForLocation = function tdPrefillForecastForLocation(state) {
  if (typeof window === 'undefined') return null;
  var locPayload = null;
  try {
    if (typeof tdResolveForecastLocation === 'function') {
      locPayload = tdResolveForecastLocation(state);
    }
  } catch (_) { locPayload = null; }
  var locName = '';
  var cacheArgs = null;
  if (locPayload && typeof locPayload === 'object'
      && typeof locPayload.lat === 'number' && typeof locPayload.lon === 'number') {
    locName = locPayload.name || (state && state.originName) || 'Home';
    cacheArgs = { lat: locPayload.lat, lon: locPayload.lon, name: locName };
  } else if (typeof locPayload === 'string' && locPayload.trim()) {
    // A name-only place is geocoded BEFORE it can be keyed by coordinates, so
    // the only entry that can already exist is a name-keyed payload from an
    // older fetch. Read it, but never invent coordinates for it here.
    locName = locPayload.trim();
    cacheArgs = locName;
  }
  if (!cacheArgs) return null;

  var selKey = (typeof tdEnvSelectedLocKey === 'function') ? tdEnvSelectedLocKey(state) : 'origin';
  // The cache key this read answers for. Stamped on the payload so the card's
  // coverage check can tell a device copy of THIS place from the session's
  // last-fetch marker, which still names the place fetched before the swap
  // (user report 2026-11-17: switching location always showed "No forecast for
  // this location yet" over a forecast the device held).
  var selLocKey = '';
  if (typeof locPayload === 'string') selLocKey = locPayload.trim().toLowerCase();
  else if (locPayload && typeof locPayload.lat === 'number' && typeof locPayload.lon === 'number') {
    selLocKey = (locPayload.lat + ',' + locPayload.lon).toLowerCase();
  }

  // 0) The shared place model FIRST (js/forecast-place.mjs). It owns the cache
  //    key, both payload shapes (`temp` and the modern `days`) and the 50 km
  //    reuse rule — so the chip swap and the full widget cannot disagree about
  //    whether the device holds a forecast for this place. A reader that only
  //    accepted the legacy `temp` shape reported "No forecast for this
  //    location yet" over a cached forecast (user report 2026-11-19:
  //    switching to the destination emptied the conditions card).
  try {
    if (window.ForecastPlace && typeof window.ForecastPlace.readCached === 'function') {
      var fpPlaces = [];
      try { fpPlaces = window.ForecastPlace.resolvePlaces(state) || []; } catch (_) { fpPlaces = []; }
      var fpPlace = {
        lat: (cacheArgs && typeof cacheArgs === 'object') ? cacheArgs.lat : null,
        lon: (cacheArgs && typeof cacheArgs === 'object') ? cacheArgs.lon : null,
        label: locName,
        name: locName,
        key: selLocKey || selKey,
      };
      var fpHit = window.ForecastPlace.readCached(fpPlace, fpPlaces);
      if (fpHit) {
        var fpPreview = (typeof fpHit.temp === 'number')
          ? fpHit
          : ((typeof tdMapWeatherToPreviewShape === 'function')
            ? tdMapWeatherToPreviewShape(fpHit, locName) : null);
        if (fpPreview && typeof fpPreview.temp === 'number') {
          if (selLocKey && !fpPreview._locKey) fpPreview._locKey = selLocKey;
          return fpPreview;
        }
      }
    }
  } catch (_) { /* fall through to the legacy ladder */ }

  // 1) Shared AppCache FIRST — a previous getCurrentWeather RPC for this exact
  //    place (earlier designer session, or a swap back to a place fetched
  //    today). Pure synchronous localStorage read: zero network, never blocks.
  //    Try the resolved args plus equivalent keyed forms (selected loc cache
  //    params, coord-only cell) so a forecast aliased from a nearby trip place
  //    (<50 km reuse) is found even when names/key shapes differ.
  try {
    if (window.AppCache && typeof window.AppCache.get === 'function') {
      var candidates = [];
      var pushCand = function (args) {
        if (!args) return;
        var sig = (typeof args === 'string') ? ('s:' + args) : ('o:' + JSON.stringify(args));
        for (var ci = 0; ci < candidates.length; ci++) {
          var c = candidates[ci];
          var csig = (typeof c === 'string') ? ('s:' + c) : ('o:' + JSON.stringify(c));
          if (csig === sig) return;
        }
        candidates.push(args);
      };
      pushCand(cacheArgs);
      try {
        if (typeof tdEnvLocCacheParams === 'function') {
          var selParams = tdEnvLocCacheParams(state, selKey);
          if (selParams) pushCand(selParams);
        }
      } catch (_) { /* best-effort */ }
      if (cacheArgs && typeof cacheArgs === 'object'
          && typeof cacheArgs.lat === 'number' && typeof cacheArgs.lon === 'number') {
        pushCand({ lat: cacheArgs.lat, lon: cacheArgs.lon });
      }
      for (var ai = 0; ai < candidates.length; ai++) {
        var args = candidates[ai];
        var cached = window.AppCache.get('getCurrentWeather', args);
        if (cached && typeof cached === 'object' && typeof cached.temp === 'number') {
          // Honest age: this payload is the DEVICE copy, so stamp when it was
          // stored. Without it the caller marked it fetched-now and a 5h-old
          // forecast read "Cached · updated just now" (the readiness card would
          // then contradict the Conditions card sitting right above it).
          try {
            var entry = window.AppCache.peek && window.AppCache.peek('getCurrentWeather', args);
            if (entry && typeof entry.ts === 'number' && entry.ts < Date.now() - 1000) {
              cached._storeTs = entry.ts;
            }
          } catch (_) { /* age enrichment is best-effort */ }
          if (selLocKey) cached._locKey = selLocKey;
          return cached;
        }
      }
    }
  } catch (_) { /* cache unavailable — continue */ }

  // 1b) A NEARBY trip place's copy — the 50 km reuse rule, for DISPLAY.
  //     Two places in one weather cell (the common 12 km start → destination
  //     case) need one forecast, not two. The selected place has no entry of
  //     its own until it is fetched, so the swap used to show "No forecast for
  //     this location yet" over data the device held (user report
  //     2026-11-17). The seam writes the shared copy under this place's key
  //     and answers it, so every caller of this reader — the chip tap's
  //     prefill and the card's own empty-state adoption — reuses it.
  try {
    if (typeof tdEnvReuseNearbyForecast === 'function') {
      var reused = tdEnvReuseNearbyForecast(state, selKey);
      if (reused && reused.payload && typeof reused.payload.temp === 'number') {
        // A copy, not the stored object: the caller stamps `_fetchedAt` on what
        // it receives, and that must never become a fact about the store entry
        // every other place shares.
        var sharedCopy = {};
        for (var sk in reused.payload) {
          if (Object.prototype.hasOwnProperty.call(reused.payload, sk)) sharedCopy[sk] = reused.payload[sk];
        }
        if (reused.entry && typeof reused.entry.ts === 'number'
            && reused.entry.ts < Date.now() - 1000) {
          sharedCopy._storeTs = reused.entry.ts;
        }
        if (selLocKey) sharedCopy._locKey = selLocKey;
        return sharedCopy;
      }
    }
  } catch (_) { /* reuse is best-effort — the fetch below still runs */ }

  // 2) Warm client WeatherService cache (sync; same service the dashboard
  //    widgets use). forceRefresh=false so it only reads cached data — on a
  //    cold cache the provider may not short-circuit, so this stays last.
  //    Unlike the AppCache read above (keyed by the exact RPC args, so an entry
  //    can only belong to the place we asked for), this service answers with
  //    WHATEVER it has — a warm cache can hand back the LAST place it fetched.
  //    Accepting that put another city's forecast on the card under the selected
  //    place's name (measured: a request for Yosemite came back as "Mock City",
  //    temp 9, in the served app). So the payload must name the place we asked
  //    for, or name nothing at all.
  try {
    if (window.__tdWeatherService && typeof window.__tdWeatherService.getWeatherData === 'function') {
      // 'auto' — the service asks the picked source (the AT bridge forwards
      // this to the RPC seam, which resolves it). Hardcoding 'live' here made
      // the warm-cache prefill answer from the real provider under a mock pick.
      var clientData = window.__tdWeatherService.getWeatherData(cacheArgs, false, 'auto');
      if (_tdPayloadIsForPlace(clientData, locName)) {
        var shaped = tdMapWeatherToPreviewShape(clientData, locName);
        if (shaped) return shaped;
      }
    }
  } catch (_) { /* provider unavailable in this env — fall through to RPC */ }
  return null;
};

/**
 * Does this fetched payload describe the place we asked for?
 *
 * A cache/store read keyed by our own args needs no check (the key IS the
 * place). A provider that answers from its own cache does, because its answer
 * can be another place's data. Nothing to contradict — an unnamed payload, or a
 * request with no name — counts as matching, so this only ever REJECTS a
 * demonstrable mismatch: a differing place name. Names arrive decorated ("Madrid,
 * ES" for "Madrid"), so containment either way counts as the same place; a
 * rejected payload simply means no instant paint and the fetch does the work.
 */
function _tdPayloadIsForPlace(data, locName) {
  if (!data || typeof data !== 'object') return false;
  var got = String(data.location || data.name || '').trim().toLowerCase();
  if (!got) return true;
  var want = String(locName == null ? '' : locName).trim().toLowerCase();
  if (!want) return true;
  return got.indexOf(want) !== -1 || want.indexOf(got) !== -1;
}

/**
 * Home-start pre-fill — the same read, kept under the narrower name its
 * callers use. A home start resolves to the home coordinates inside
 * `tdResolveForecastLocation`, so this is deliberately NOT a second reader: one
 * seam answers "what do we already have for the place being previewed".
 */
globalThis.tdPrefillHomeWeather = function tdPrefillHomeWeather(state) {
  return tdPrefillForecastForLocation(state);
};

globalThis.tdBuildSunTimes = function tdBuildSunTimes(isoDate) {
  var d = isoDate ? new Date(isoDate) : new Date();
  var sun = tdComputeSunTimes(isNaN(d.getTime()) ? new Date() : d);
  var fmt = function (mins) {
    var hh = Math.floor(mins / 60) % 24;
    var mm = mins % 60;
    return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
  };
  return { sunrise: fmt(sun.sunrise), sunset: fmt(sun.sunset) };
};

globalThis.tdSetWeatherService = function tdSetWeatherService(source) {
  if (typeof window === 'undefined') return;
  // 'live' must never stomp the AT live-weather bridge (user report: Pitch
  // widget showed dummy data while the Forecast widget showed live data).
  // Post-API-key-migration the browser holds no key, so a legacy
  // WeatherService(OpenWeatherMapProvider) installed here silently serves
  // MOCK data to every widget reading window.__tdWeatherService. The AT
  // bridge (installed via atWxService) serves the REAL server forecast and
  // only falls back to demo/mock when there is genuinely no key; it also
  // never stomps a custom test/preview stub. Fall back to the legacy
  // install only when the AT module isn't loaded (standalone sandboxes).
  if (source === 'live' && typeof window.atWxService === 'function') {
    try {
      var bridged = window.atWxService();
      if (bridged) {
        window.__tdWeatherService = bridged;
        return;
      }
    } catch (_) { /* fall through to legacy install */ }
  }
  var Provider = null;
  if (source === 'live') {
    Provider = window.OpenWeatherMapProvider;
  } else if (source === 'mock') {
    Provider = window.MockWeatherProvider;
  }
  if (Provider && window.WeatherService) {
    try {
      window.__tdWeatherService = new window.WeatherService(new Provider());
    } catch (_) {
      // Provider constructor threw (missing API key config, etc.) — fall
      // back to WeatherInteractor so dashboard widgets still get weather
      // data without requiring an OpenWeather API key.
      window.__tdWeatherService = window.WeatherInteractor || null;
    }
  } else {
    // Providers not on window yet (test sandbox, pre-load race).
    // Fall back to WeatherInteractor so dashboard widgets still work.
    window.__tdWeatherService = window.WeatherInteractor || null;
  }
};

globalThis.tdWeatherLive = function tdWeatherLive() {
  if (typeof window === 'undefined') return false;
  if (!tdIsPluginEnabled('weather')) return false;
  if (tdHasOpenWeatherKey()) return true;
  try {
    if (window.PluginKeyAvailability && typeof window.PluginKeyAvailability.computeStatus === 'function') {
      return window.PluginKeyAvailability.computeStatus('weather').available !== false;
    }
  } catch (_) { /* fall through to false */ }
  return false;
};

/**
 * Can the Conditions card's ↻ Refresh actually DO something right now?
 *
 * ONE predicate for both halves of that control — the render pass hides the
 * button with it and the click handler re-checks it — because the two used to
 * answer the question separately and disagreed. Visibility asked only
 * `tdWeatherLive()`; the ACTION also required `state.forecastSource === 'live'`
 * and a usable place/RPC bridge (`tdRefreshForecastForLocation`,
 * `tdFetchRealForecast`). So a deck that had a key in one store and a
 * non-live source in the other offered a ↻ that every click silently returned
 * from: no fetch, no state change, no repaint (user report: "I click on refresh
 * and nothing happens"). A control that cannot act is not offered — the same
 * rule the header Stale chip follows when it DISABLES instead of hiding,
 * because there the chip is status copy rather than an affordance.
 *
 * A keyless install is NOT refreshable: `tdWeatherLive()` is satisfied by the
 * served key status, and the fetch needs the RPC bridge as well.
 */
globalThis.tdForecastRefreshAvailable = function tdForecastRefreshAvailable(state) {
  if (typeof window === 'undefined') return false;
  var st = state || (typeof tdGetState === 'function' ? tdGetState() : null);
  if (!st || !st.origin) return false;
  if (st.forecastSource !== 'live') return false;
  if (!tdWeatherLive()) return false;
  // The place must RESOLVE: a refresh of nothing cannot describe anything.
  try {
    if (typeof tdResolveForecastLocation === 'function' && !tdResolveForecastLocation(st)) return false;
  } catch (_) { return false; }
  // ...and the transport must exist. Without it the fetch chain settles
  // immediately on "no bridge", which is a click that changes nothing.
  if (!window.API || typeof window.API.rpc !== 'function') return false;
  if (typeof window.cachedRpc !== 'function') return false;
  return true;
};

globalThis.tdResolveDemoWeather = function tdResolveDemoWeather() {
  try {
    if (typeof window === 'undefined') return null;
    var ws = window.__tdWeatherService || window.WeatherInteractor || null;
    if (!ws || typeof ws.getWeatherData !== 'function') return null;
    var origin = '';
    try {
      var st = (typeof tdGetState === 'function') ? tdGetState() : null;
      if (st && st.origin) origin = st.origin;
      // Honor the forecast-location dropdown: demo weather resolves for the
      // SELECTED location (origin / destination / waypoint) so switching the
      // loc-row dropdown changes the preview in demo mode too (mockup v2:
      // '🏠 Home — Lisbon' / '🏔️ Destination — Yosemite' / waypoints).
      if (st && typeof tdEnvSelectedLocKey === 'function' && typeof tdResolveForecastLocation === 'function') {
        var selKey = tdEnvSelectedLocKey(st);
        if (selKey !== 'origin') {
          var payload = tdEnvLocPayload(st, selKey);
          if (typeof payload === 'string' && payload.trim()) origin = payload.trim();
          else if (payload && typeof payload.lat === 'number' && typeof payload.lon === 'number') {
            origin = payload.lat + ',' + payload.lon;
          }
        }
      }
    } catch (_) { /* state store unavailable */ }
    var locKey = origin || 'Mock City';
    // The _locKey coverage tag must match what the coverage check
    // (tdEnvPayloadCoversSelected) computes for the SELECTED location —
    // which resolves the origin to its HOME COORDS when the start point is
    // "My Location" / a named home. Tag with the resolved forecast-location
    // key so a home-matched origin never falls into the "No forecast for
    // this location yet" strip even though demo data for that exact place
    // is present. The raw locKey stays for the per-location demo scenario
    // lookup below (scenarios persist under the user's label).
    var tagKey = locKey;
    try {
      if (st && typeof tdResolveForecastLocation === 'function' && selKey === 'origin') {
        var resolved = tdResolveForecastLocation(st);
        if (resolved && typeof resolved === 'object' && typeof resolved.lat === 'number') {
          tagKey = resolved.lat + ',' + resolved.lon;
        } else if (typeof resolved === 'string' && String(resolved).trim()) {
          tagKey = String(resolved).trim();
        }
      }
    } catch (_) { /* keep the raw origin tag */ }
    var scenario = 'clear';
    try {
      if (window.WeatherDemoState && typeof window.WeatherDemoState.getDemoScenario === 'function') {
        scenario = window.WeatherDemoState.getDemoScenario(locKey);
      }
    } catch (_) { /* scenario seam unavailable — clear default */ }
    var w = ws.getWeatherData(locKey, true, 'mock', 'day', 0, 'gt18', scenario);
    var cur = (w && w.current) ? w.current : null;
    if (!cur) return null;
    // The mock provider's normalized slot carries the full demo field set
    // (temp/feel/wind/deg/humidity/rain/uvi/clouds/condition/thermalIcon) —
    // surface it all so the Conditions Preview grid shows the complete
    // scenario data, exactly like the live payload.
    var temp = (typeof cur.temp === 'number') ? cur.temp
      : (cur.main && typeof cur.main.temp === 'number' ? cur.main.temp : null);
    if (temp === null) return null;
    return {
      temp: temp,
      feel: (typeof cur.feel === 'number') ? cur.feel
        : (cur.main && typeof cur.main.feels_like === 'number' ? cur.main.feels_like : null),
      wind: (typeof cur.wind === 'number') ? cur.wind
        : (cur.wind && typeof cur.wind.speed === 'number' ? cur.wind.speed : null),
      windDeg: (typeof cur.windDeg === 'number') ? cur.windDeg
        : (cur.wind && typeof cur.wind.deg === 'number' ? cur.wind.deg : null),
      humidity: (typeof cur.humidity === 'number') ? cur.humidity
        : (cur.main && typeof cur.main.humidity === 'number' ? cur.main.humidity : null),
      rain: (typeof cur.rain === 'number') ? cur.rain
        : (cur.main && typeof cur.main.pop === 'number' ? cur.main.pop * 100 : null),
      uvi: (typeof cur.uvi === 'number') ? cur.uvi : null,
      clouds: (typeof cur.clouds === 'number') ? cur.clouds
        : (cur.clouds && typeof cur.clouds.all === 'number' ? cur.clouds.all : null),
      condition: cur.condition || (cur.weather && cur.weather[0] && cur.weather[0].main) || '',
      icon: cur.thermalIcon || (cur.weather && cur.weather[0] && cur.weather[0].icon) || '',
      // Per-day window data (same shape the live payload carries) so the
      // multi-day Conditions tile ranges work in demo mode too.
      days: (w && Array.isArray(w.days) && w.days.length) ? w.days : null,
      isDemo: true,
      // Which forecast location this demo payload covers (the loc-row
      // dropdown key) — lets the no-forecast empty state tell a demo
      // payload for the selected location apart from one for another place.
      _locKey: tagKey
    };
  } catch (_) { /* weather seam unavailable — fall through to seasonal */ }
  return null;
};

globalThis.tdOpenWeatherApiKeyConfig = function tdOpenWeatherApiKeyConfig() {
  if (typeof window === 'undefined') return;
  try {
    if (typeof window.globalOpenWeatherApiKeyConfig === 'function') {
      window.globalOpenWeatherApiKeyConfig();
      return;
    }
    if (window.DemoDataDialog && typeof window.DemoDataDialog.openApiKeyConfig === 'function') {
      window.DemoDataDialog.openApiKeyConfig('openweather');
      return;
    }
    if (typeof window.globalOpenPreferencesModal === 'function') {
      window.globalOpenPreferencesModal('apikeys');
    }
  } catch (_) { /* best-effort — badge stays informational */ }
};

globalThis.tdRefreshRecommendedWithWeather = function tdRefreshRecommendedWithWeather(state) {
  if (!state || state.startSource !== 'recommended') return;
  var iso = tdRecommendedStartInfo(state).iso;
  if (iso && iso !== state.startDate) {
    state.startDate = iso;
  }
};

globalThis.tdComputeSunTimes = function tdComputeSunTimes(date) {
  // ONE calculator: TripTimeAdvisor.sunTimesFor holds the place-aware math
  // (declination + hour angle, then the longitude and zone-offset corrections
  // that turn the solar answer into a clock reading). SkyDataService delegates
  // to it too, so the designer's Environment card and the dashboard's Skyline
  // widget can never disagree.
  //
  // The HOME LOCATION — both numbers, not just the latitude — is what makes the
  // result a clock reading: without the longitude the meridian correction is
  // missing, and the card reported a solar-time day (user report: 05:55/18:05
  // where the topbar pill said 08:10/20:20 for the same place).
  var home = null;
  try {
    if (typeof window !== 'undefined' && window.SkyDataService && typeof window.SkyDataService.readHomeLocation === 'function') {
      home = window.SkyDataService.readHomeLocation();
    }
  } catch (_) { home = null; }
  var lat = (home && home.lat != null) ? home.lat : 40.0;
  var lon = (home && home.lon != null) ? home.lon : null;
  try {
    if (typeof window !== 'undefined' && window.SkyDataService && typeof window.SkyDataService.computeSunTimesForDate === 'function') {
      return window.SkyDataService.computeSunTimesForDate(lat, date, lon);
    }
  } catch (_) {}
  // Advisor-direct fallback: the same canonical math, resolved here because
  // SkyDataService has not loaded yet.
  try {
    if (typeof window !== 'undefined' && window.TripTimeAdvisor
        && typeof window.TripTimeAdvisor.sunTimesFor === 'function') {
      return window.TripTimeAdvisor.sunTimesFor(lat, lon, date);
    }
  } catch (_) {}
  // Neither canonical seam is reachable (a partial boot): the date-only sine
  // model is an approximation, but it is still a LOCAL clock reading, which is
  // strictly better than a fabricated pair.
  try {
    if (typeof window !== 'undefined' && window.TripTimeAdvisor && typeof window.TripTimeAdvisor.computeSunTimes === 'function') {
      return window.TripTimeAdvisor.computeSunTimes(date);
    }
  } catch (_) {}
  return { sunrise: 6 * 60 + 20, sunset: 19 * 60 + 46 };
};

// Moon phase + illumination for a date (night-time sun-path card): used to
// render the "illumination moon" — the moon-phase glyph marker + phase/
// illumination tooltip when the trip starts at/after sunset. Delegates to
// SkyDataService.computeMoonPhaseForDate() (single source of truth via
// LunarUtils). Returns null on failure so callers can fall back to 🌙.
globalThis.tdComputeMoonPhase = function tdComputeMoonPhase(date) {
  try {
    if (typeof window !== 'undefined' && window.SkyDataService && typeof window.SkyDataService.computeMoonPhaseForDate === 'function') {
      return window.SkyDataService.computeMoonPhaseForDate(date instanceof Date ? date : new Date(date));
    }
  } catch (_) {}
  try {
    if (typeof window !== 'undefined' && window.TripTimeAdvisor && typeof window.TripTimeAdvisor.computeLunarPhase === 'function') {
      var res = window.TripTimeAdvisor.computeLunarPhase(date);
      if (res && res.phaseName && typeof res.illumination === 'number') {
        return { phaseName: res.phaseName, illumination: res.illumination, fraction: res.fraction };
      }
    }
  } catch (_) {}
  return null;
};

// Moon-phase glyph for the night sun-path marker (illumination moon): reads
// "how lit the moon is" at a glance along the arc. Falls back to the generic
// 🌙 when no moon data is present.
globalThis.tdMoonPhaseGlyph = function tdMoonPhaseGlyph(moon) {
  if (!moon || typeof moon.fraction !== 'number') return '🌙';
  var glyphs = ['🌑', '🌒', '🌓', '🌔', '🌕', '🌖', '🌗', '🌘'];
  return glyphs[Math.min(7, Math.round(moon.fraction * 8) % 8)];
};

// Accurate moon-disc SVG for the lunar preview card (user request: "a moon
// with the right phase" instead of a flat emoji). Builds the illuminated
// region as the lit-side semicircle + the terminator half-ellipse:
//   - crescent  (illum < 50%): terminator bows toward the lit edge → thin sliver
//   - gibbous   (illum > 50%): terminator bows into the dark half → lit > half
// Waxing (light grows on the RIGHT for northern observers) vs waning flips
// the lit side. Returns '' when the phase data is unusable so callers can
// keep the generic 🌙.
globalThis.tdMoonDiscSvg = function tdMoonDiscSvg(moon) {
  if (!moon || typeof moon.illumination !== 'number') return '';
  try {
    var f = Math.max(0, Math.min(1, moon.illumination / 100));
    var name = String(moon.phaseName || '');
    var litRight = /waxing|new moon|first quarter/i.test(name);
    var r = 48;
    var semi = Math.abs(Math.cos(Math.PI * f)) * r;
    var isCrescent = f < 0.5;
    // Lit-side semicircle: right half (top→bottom via right) = sweep 1,
    // left half (top→bottom via left) = sweep 0.
    var sideSweep = litRight ? 1 : 0;
    // Terminator back-arc: crescent bows toward the lit edge, gibbous bows
    // into the dark half. From (50,98)→(50,2): right bow = sweep 0 (CCW),
    // left bow = sweep 1 (CW).
    var termSweep = litRight ? (isCrescent ? 0 : 1) : (isCrescent ? 1 : 0);
    var d = 'M 50 2 A ' + r + ' ' + r + ' 0 0 ' + sideSweep + ' 50 98 A ' + semi + ' 48 0 0 ' + termSweep + ' 50 2 Z';
    return '<svg class="td-lunar-disc" viewBox="0 0 100 100" role="img" aria-hidden="true">'
      + '<circle cx="50" cy="50" r="48" fill="var(--td-lunar-dark, #232338)"/>'
      + '<path d="' + d + '" fill="var(--td-lunar-light, #f1eefb)"/>'
      + '</svg>';
  } catch (_) { return ''; }
};

globalThis.tdHasOpenWeatherKey = function tdHasOpenWeatherKey() {
  if (typeof window === 'undefined') return false;
  try {
    const keys = window.localStorage && window.localStorage.getItem('td_api_keys');
    if (keys) {
      try {
        const parsed = JSON.parse(keys);
        if (parsed && typeof parsed === 'object' && parsed.openweather && String(parsed.openweather).trim()) return true;
      } catch (_) { /* fall through */ }
    }
    const legacy = window.localStorage && window.localStorage.getItem('openweather_key');
    if (legacy && String(legacy).trim()) return true;
  } catch (_) { /* swallow */ }
  return false;
};
