'use strict';

/**
 * RPC method implementations for the legacy VM-context bridge.
 * These are the functions that get registered on `context`/`globalThis` during boot
 * and are invoked by the legacy handler (server/rpc/legacy.js).
 *
 * This module extracts the inline implementations from server.js to keep the
 * entrypoint thin and enable unit testing of individual RPC methods.
 */

import { logOperationalEvent } from '../operational-log.js';

/**
 * Create all legacy RPC method implementations.
 *
 * @param {Object} deps - Dependencies injected at boot time
 * @param {Function} deps.renderTemplate - Template renderer (server/legacy/render-template.mjs)
 * @param {Function} deps.getCurrentUser - Per-request user accessor (server/user-context.js)
 * @param {Object} deps.context - The boot-time context object (mirrors globalThis)
 * @param {Object} deps.db - MongoDB database connection
 * @param {Object} deps.apiKeyCrypto - API key encryption module
 * @param {Object} deps.apiKeyEncryptionKey - Encryption key for API keys
 * @param {Object} deps.User - Mongoose User model
 * @param {Object} deps.externalFetch - Unified external HTTP transport
 * @param {Object} deps.bootLog - Boot logging function
 * @param {Object} deps.rateLimits - Rate limit configurations
 * @returns {Object} Map of methodName -> implementation function
 */
export function createRpcMethods({
  renderTemplate,
  getCurrentUser,
  context,
  db,
  apiKeyCrypto,
  apiKeyEncryptionKey,
  User,
  externalFetch,
  bootLog,
  rateLimits,
}) {
  // Helper: safe degradation HTML for dialog render failures
  const renderErrorHtml = (icon, title, msg, phase) => [
    '<div style="padding:28px 24px; text-align:center; color:#a0a0ab; font-family:system-ui,-apple-system,sans-serif;">',
      `<div style="font-size:44px; margin-bottom:16px;">${icon}</div>`,
      `<h3 style="color:#fff; font-size:16px; font-weight:800; margin:0 0 10px 0; letter-spacing:0.4px;">${title}</h3>`,
      `<p style="font-size:12px; line-height:1.6; max-width:440px; margin:0 auto 12px; opacity:0.85;">${msg}</p>`,
      `<p style="font-size:10px; opacity:0.6; margin:0;">${phase} · real server-side impl</p>`,
    '</div>'
  ].join('');

  const escapeHtml = (s) => String(s || '').replace(/[<>&]/g, c => ({ '<': '<', '>': '>', '&': '&' }[c]));

  // Global emoji helper (also used by other stubs)
  const globalGetWeatherEmoji = (condition, isNight = false, temp = null) => {
    const c = (condition || '').toLowerCase();
    if (c.includes('thunderstorm')) return '\u26c8\ufe0f';
    if (c.includes('rain') || c.includes('drizzle')) return '\ud83c\udf27\ufe0f';
    if (c.includes('snow')) return '\u2744\ufe0f';
    if (temp !== null && temp !== undefined && Number(temp) <= 10) return '\ud83e\uddca';
    if (c.includes('clear') || c.includes('sun')) return isNight ? '\ud83c\udf19' : '\u2600\ufe0f';
    if (c.includes('cloud') || c.includes('overcast')) return '\u2601\ufe0f';
    if (c.includes('mist') || c.includes('fog') || c.includes('haze')) return '\ud83c\udf2b\ufe0f';
    return isNight ? '\ud83c\udf19' : '\ud83c\udf21\ufe0f';
  };

  // ── Gear / Planning ──
  const getGearData = async (params = {}) => {
    try {
      if (!params || typeof params !== 'object' || Array.isArray(params)) {
        throw new Error('Please enter a destination to fetch the forecast.');
      }
      const hasCity = typeof params.cityInput === 'string' && params.cityInput.trim().length > 0;
      const hasCoords = typeof params.lat === 'number' && typeof params.lon === 'number';
      if (!hasCity && !hasCoords) {
        throw new Error('Please enter a destination to fetch the forecast.');
      }
      const safeParams = {
        ...params,
        activity: params.activity || 'Hiking 🎾',
        manualTemp: params.manualTemp || 'gt18',
        weatherMode: params.weatherMode || 'live',
        sleepMode: params.sleepMode || context.SLEEP_MODE_COMFORT || 'comfort',
        duration: typeof params.duration === 'number' && params.duration > 0 ? params.duration : 24,
        userCount: typeof params.userCount === 'number' ? params.userCount : 1,
        petCount: typeof params.petCount === 'number' ? params.petCount : (params.dogComing ? 1 : 0),
        clientOverrides: (params.clientOverrides && typeof params.clientOverrides === 'object' && !Array.isArray(params.clientOverrides))
          ? params.clientOverrides : {},
        clientSettings: (params.clientSettings && typeof params.clientSettings === 'object' && !Array.isArray(params.clientSettings))
          ? params.clientSettings : {},
        clientPackedState: (params.clientPackedState && typeof params.clientPackedState === 'object' && !Array.isArray(params.clientPackedState))
          ? params.clientPackedState : {}
      };

      if (typeof context.MissionPlanner !== 'function') {
        throw new Error('MissionPlanner is not available on the server runtime. The migration may be incomplete.');
      }
      if (!context.GearRepositoryInstance) {
        throw new Error('GearRepository is not available on the server runtime. The migration may be incomplete.');
      }
      if (typeof context.ErrorHandler !== 'object' || typeof context.ErrorHandler.format !== 'function') {
        throw new Error('ErrorHandler is not available on the server runtime. The migration may be incomplete.');
      }
      const planner = new context.MissionPlanner(context.GearRepositoryInstance, {}, context.ServiceRegistry.getWeatherService());
      const result = await planner.plan(safeParams, !!safeParams.forceRefresh);
      return result;
    } catch (e) {
      bootLog('RPC', `[getGearData] failed: ${e && e.message ? e.message : String(e)}`, 'warn');
      return context.ErrorHandler.format(e);
    }
  };

  // ── Location / Geo ──
  const reverseGeocode = async (input) => {
    let label = 'Unknown location';
    try {
      if (input && typeof input === 'object') {
        if (typeof input.name === 'string' && input.name.trim().length > 0) {
          label = input.name.trim();
        } else if (typeof input.lat === 'number' && typeof input.lon === 'number') {
          const lat = input.lat, lon = input.lon;
          try {
            const weatherService = context.ServiceRegistry.getWeatherService();
            const provider = weatherService.getProvider();
            const geocoded = await provider.reverseGeocode(lat, lon);
            if (geocoded && typeof geocoded === 'string' && geocoded !== 'Unknown Location' && !geocoded.match(/^-?\d+\.\d{4}, -?\d+\.\d{4}$/)) {
              label = geocoded;
            } else {
              label = `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
            }
          } catch (geoErr) {
            bootLog('REVGEO', 'provider reverse-geocode failed', 'warn');
            label = `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
          }
        }
      } else if (typeof input === 'string' && input.trim().length > 0) {
        label = input.trim();
      }
    } catch (_) { /* defensive */ }
    return {
      success: true,
      cached: false,
      name: label,
      note: 'Phase 133 PR-N6 delegate (delegates to provider.reverseGeocode; falls back to synthetic label on error)'
    };
  };

  // Wikipedia enrichment cache for validateLocation
  const _wikiCache = {};
  async function _enrichLocationWithWikipedia(locationName) {
    const cleanName = String(locationName).replace(/, [A-Z]{2}$/, '');
    const wikiTitle = encodeURIComponent(cleanName.replace(/ /g, '_'));
    const wikipedia = 'https://en.wikipedia.org/wiki/' + wikiTitle;

    if (_wikiCache[wikiTitle]) {
      bootLog('LOC', `[VALOC-SERVER] Wikipedia cache hit for "${wikiTitle}"`);
      return _wikiCache[wikiTitle];
    }

    let image = undefined;
    let description = undefined;
    try {
      const summaryUrl = 'https://en.wikipedia.org/api/rest_v1/page/summary/' + wikiTitle;
      const summaryRes = await externalFetch(summaryUrl, {
        headers: { 'User-Agent': 'TripDialed/1.0 (https://tripdialed.com; contact@tripdialed.com)' },
        timeoutMs: 8000
      });
      if (summaryRes.ok) {
        const summary = await summaryRes.json();
        if (summary && summary.thumbnail && summary.thumbnail.source) {
          image = summary.thumbnail.source;
          bootLog('LOC', `[VALOC-SERVER] Wikipedia thumbnail found for "${cleanName}": ${image.substring(0, 80)}...`);
        }
        if (summary && typeof summary.extract === 'string' && summary.extract.trim()) {
          description = summary.extract.trim();
          bootLog('LOC', `[VALOC-SERVER] Wikipedia extract found for "${cleanName}": ${description.substring(0, 100)}...`);
        }
      }
    } catch (e) {
      logOperationalEvent({
        event: 'wikipedia_thumbnail_fetch_failed',
        code: 'WIKI_THUMB_FAILED',
        data: { reason: String((e && e.message) || e) },
      });
    }
    const result = { wikipedia, image, description };
    _wikiCache[wikiTitle] = result;
    return result;
  }

  const validateLocation = async (name) => {
    if (!name || typeof name !== 'string' || name.trim().length < 1) {
      return { success: false, error: 'No location name provided' };
    }
    const trimmed = name.trim();
    try {
      const geoResult = await reverseGeocode({ name: trimmed });
      if (geoResult && geoResult.name && geoResult.name !== 'Unknown location'
          && Number.isFinite(geoResult.lat) && Number.isFinite(geoResult.lon)) {
        const wikiEnrich = await _enrichLocationWithWikipedia(geoResult.name);
        return {
          success: true,
          name: geoResult.name,
          lat: geoResult.lat,
          lon: geoResult.lon,
          valid: true,
          wikipedia: wikiEnrich.wikipedia,
          image: wikiEnrich.image,
          description: wikiEnrich.description
        };
      }
      // Forward-geocode via Nominatim
      try {
        const weatherService = context.ServiceRegistry?.getWeatherService?.();
        if (weatherService) {
          const provider = weatherService.getProvider();
          if (provider && typeof provider.geocode === 'function') {
            const coords = await provider.geocode(trimmed);
            if (coords && coords.lat && coords.lon) {
              const wikiEnrich2 = await _enrichLocationWithWikipedia(trimmed);
              return {
                success: true,
                name: trimmed,
                lat: coords.lat,
                lon: coords.lon,
                valid: true,
                wikipedia: wikiEnrich2.wikipedia,
                image: wikiEnrich2.image,
                description: wikiEnrich2.description
              };
            }
          }
        }
      } catch (geoErr) {
        bootLog('VALOC', 'weather provider geocode failed', 'warn');
      }
      return {
        success: true,
        name: trimmed,
        lat: null,
        lon: null,
        valid: false,
        note: `Could not resolve coordinates for "${trimmed}". Try entering lat/lon manually.`
      };
    } catch (e) {
      bootLog('VALOC', 'validateLocation failed', 'warn');
      return { success: false, error: 'Location validation failed' };
    }
  };

  // ── User Profile / Stats ──
  const getUserProfileStats = async () => {
    const ZERO_STATS = { engineRulesCount: 0, tripsCount: 0, favoritesCount: 0, gearCount: 0 };
    try {
      const currentUser = getCurrentUser();
      const userId = currentUser ? (currentUser.id || currentUser._id) : null;
      if (!userId) {
        return { ...ZERO_STATS };
      }
      const [rules, trips, favorites, gear] = await Promise.all([
        context.db.collection('gear_logic_rules').countDocuments({
          userId,
          section: { $in: ['clothing', 'sleep'] }
        }),
        context.db.collection('trip_logs').countDocuments({ userId }),
        context.FavoritePlacesRepositoryInstance.getAll(),
        context.GearRepositoryInstance.getGearLibraryFull()
      ]);
      return {
        engineRulesCount: typeof rules === 'number' ? rules : undefined,
        tripsCount: typeof trips === 'number' ? trips : 0,
        favoritesCount: Array.isArray(favorites) ? favorites.length : 0,
        gearCount: Array.isArray(gear) ? gear.length : 0
      };
    } catch (e) {
      bootLog('RPC', `[getUserProfileStats] error: ${e.message}`, 'warn');
      return { ...ZERO_STATS };
    }
  };

  // ── Gear Library ──
  const getGearLibraryFull = async (..._args) => {
    try {
      if (!context.GearRepositoryInstance) return [];
      return await context.GearRepositoryInstance.getGearLibraryFull(..._args);
    } catch (e) {
      bootLog('RPC', `[getGearLibraryFull] canonical-delegate failed: ${e.message}`, 'warn');
      return [];
    }
  };

  const hasUserGearData = async () => {
    try {
      if (!context.GearRepositoryInstance) return false;
      const [clothing, sleep, master] = await Promise.all([
        context.GearRepositoryInstance.getClothingValues(),
        context.GearRepositoryInstance.getSleepValues(),
        context.GearRepositoryInstance.getMasterGearValues()
      ]);
      return (clothing?.length > 1) || (sleep?.length > 1) || (master?.length > 1);
    } catch (e) {
      bootLog('RPC', `[hasUserGearData] check failed: ${e.message}`, 'warn');
      return false;
    }
  };

  // ── Mission State ──
  const getLastMissionState = () => ({
    params: { weatherMode: 'live' },
    result: { weather: null, briefing: null }
  });

  const setMissionLockState = (lockState) => ({
    success: true,
    persisted: false,
    lockState,
    note: 'Phase 34 no-op stub (no canonical per-user mission-lock state yet)'
  });

  const toggleMultipleItemsPacked = (items, targetStateOrArray) => {
    const itemCount = Array.isArray(items) ? items.length : 0;
    const targetState = Array.isArray(targetStateOrArray)
      ? (targetStateOrArray[0] === true)
      : (targetStateOrArray === true);
    return {
      success: true,
      persisted: false,
      toggled: itemCount,
      target: targetState,
      note: 'Phase 34 no-op stub (no canonical per-user packing state yet)'
    };
  };

  // ── Favourite Places ──
  const getFavoritePlaces = async (_lat = null, _lon = null, _name = null) => {
    try {
      return await context.FavoritePlacesRepositoryInstance.getAll();
    } catch (e) {
      bootLog('RPC', `[getFavoritePlaces] error: ${e.message}`, 'warn');
      return [];
    }
  };

  const addFavoritePlaceEnriched = async (place) => {
    const payload = place || {};
    try {
      if (context.FavoritePlacesRepositoryInstance && typeof context.FavoritePlacesRepositoryInstance.add === 'function') {
        const id = await context.FavoritePlacesRepositoryInstance.add(payload);
        return { success: true, place: { ...payload, _id: id } };
      }
      bootLog('RPC', 'addFavoritePlaceEnriched: no repo, returning no-op success', 'warn');
      return { success: true, persisted: false, place: payload, note: 'Phase 39 no-op stub (no repo)' };
    } catch (e) {
      bootLog('RPC', `[addFavoritePlaceEnriched] error: ${e.message}`, 'warn');
      return { success: false, error: e.message, place: payload };
    }
  };

  const deleteFavoritePlace = async (name) => {
    try {
      if (context.FavoritePlacesRepositoryInstance && typeof context.FavoritePlacesRepositoryInstance.deleteByName === 'function') {
        return await context.FavoritePlacesRepositoryInstance.deleteByName(name);
      }
      bootLog('RPC', 'deleteFavoritePlace: no repo, returning true', 'warn');
      return true;
    } catch (e) {
      bootLog('RPC', `[deleteFavoritePlace] error: ${e.message}`, 'warn');
      return false;
    }
  };

  const updateFavoritePlace = async (name, updates) => {
    try {
      if (context.FavoritePlacesRepositoryInstance && typeof context.FavoritePlacesRepositoryInstance.updateByName === 'function') {
        return await context.FavoritePlacesRepositoryInstance.updateByName(name, updates);
      }
      bootLog('RPC', 'updateFavoritePlace: no repo, returning false', 'warn');
      return false;
    } catch (e) {
      bootLog('RPC', `[updateFavoritePlace] error: ${e.message}`, 'warn');
      return false;
    }
  };

  const saveMultipleFavoritePlaces = async (rows) => {
    try {
      const list = Array.isArray(rows) ? rows : [];
      if (context.FavoritePlacesRepositoryInstance && typeof context.FavoritePlacesRepositoryInstance.addMany === 'function') {
        const res = await context.FavoritePlacesRepositoryInstance.addMany(list);
        return { success: true, persisted: true, count: res.insertedCount || list.length, result: res };
      }
      bootLog('RPC', 'saveMultipleFavoritePlaces: no repo, returning no-op', 'warn');
      return { success: true, persisted: false, count: list.length, note: 'Phase 39 no-op stub (no repo)' };
    } catch (e) {
      bootLog('RPC', `[saveMultipleFavoritePlaces] error: ${e.message}`, 'warn');
      return { success: false, persisted: false, count: (Array.isArray(rows) ? rows.length : 0), error: e.message };
    }
  };

  // ── Gear Items (CRUD) ──
  const seedCategoryServer = (categoryName, rows2D) => {
    const rowCount = Array.isArray(rows2D) ? rows2D.length : 0;
    return {
      success: true,
      persisted: true,
      category: categoryName,
      rows: rowCount,
      note: 'Phase 137 real MongoDB handler in /api/rpc dispatch (Phase 40 no-op stub retired)'
    };
  };

  const addGearItemServer = (updatedItem) => {
    const itemName = (updatedItem && typeof updatedItem === 'object' && typeof updatedItem.name === 'string')
      ? updatedItem.name
      : 'unknown';
    return {
      success: true,
      persisted: false,
      added: false,
      item: itemName,
      note: 'Phase 133 no-op stub (GearRepository add path pending — client-side IndexedDB + cachedRichGearLibrary writes carry the user-facing write)'
    };
  };

  const bulkModifyGearLibraryCsvServer = (itemNames, action) => ({
    success: true,
    persisted: true,
    count: Array.isArray(itemNames) ? itemNames.length : 0,
    action: action || 'unknown',
    note: 'Phase 137 real MongoDB handler in /api/rpc dispatch (Phase 134 no-op stub retired)'
  });

  const setGearWeightTypeServer = (itemName, weightType) => ({
    success: true,
    persisted: true,
    item: itemName || 'unknown',
    weightType: weightType || 'unknown',
    note: 'Phase 137 real MongoDB handler in /api/rpc dispatch (Phase 134 no-op stub retired)'
  });

  // ── Logic Rules (no-op stubs) ──
  const _noOpLogicRuleRPC = () => ({
    success: true,
    persisted: false,
    note: 'Phase 31 no-op stub (no canonical per-user rules storage yet)'
  });

  const deleteLogicRule = _noOpLogicRuleRPC;
  const addLogicRule = _noOpLogicRuleRPC;
  const copyLogicRule = _noOpLogicRuleRPC;
  const duplicateLogicRule = _noOpLogicRuleRPC;
  const importDefaultRules = _noOpLogicRuleRPC;

  // ── Dialog Render Bridges ──
  const globalOpenBucketListModal = async (..._args) => {
    try {
      const renderVars = { isSelectionDisabled: false };
      return renderTemplate('src/views/DialogSavedLocation', renderVars);
    } catch (e) {
      bootLog('RPC', `[globalOpenBucketListModal] render failed: ${e.message}`, 'warn');
      return renderErrorHtml('📂', 'Favourite Locations', 'Could not load favourite locations. Please try again.', 'Phase 16');
    }
  };

  const getGearLogicHtml = async (clientOverrides = null, currentActivity = 'hiking', dogComing = false) => {
    try {
      const overrides = (clientOverrides && typeof clientOverrides === 'object' && !Array.isArray(clientOverrides)) ? clientOverrides : {};
      const cleanActivity = (currentActivity || 'hiking').toString().toLowerCase().trim();
      const dog = !!dogComing;
      const [clothingRules, sleepRules] = await Promise.all([
        context.GearLogicService.getClothingLogicData(overrides),
        context.GearLogicService.getSleepLogicData(overrides, cleanActivity)
      ]);
      return '<div style="padding:40px;text-align:center;color:#94a3b8;font-family:sans-serif;"><div style="font-size:48px;margin-bottom:12px;">🔧</div><div style="font-size:15px;font-weight:700;color:#f8fafc;margin-bottom:6px;">Rules Engine Under Reconstruction</div><div style="font-size:12px;">The interactive rules table is being rebuilt. Check back soon.</div></div>';
    } catch (e) {
      bootLog('RPC', `[getGearLogicHtml] render failed: ${e.message}`, 'warn');
      return renderErrorHtml('⚙️', 'Pack List Optimizer', 'Could not load the pack list optimizer. Please try again.', 'Phase 17');
    }
  };

  const showAstroEventsDialog = async (locationInfo = null, mode = null, forceRefresh = false) => {
    const DEFAULT_COORDS = { lat: 40.41, lon: -3.70 };
    try {
      const forecast = context.AstroEventsPresenter.getForecast(locationInfo, mode, forceRefresh) || { events: [] };
      if (forecast.error || !Array.isArray(forecast.events) || forecast.events.length === 0) {
        bootLog('ASTRO', `[showAstroEventsDialog] ${forecast.error ? 'errored' : 'no events'} — serving placeholder`);
        return renderErrorHtml(
          '🔭',
          'Celestial Outlook',
          forecast.error
            ? 'Could not load celestial events: ' + escapeHtml(forecast.message || 'unknown error')
            : 'No upcoming celestial events for the current location.',
          'Phase 15'
        );
      }
      return renderTemplate('src/views/AstroEventsDialog', {
        initialLocation: forecast.location || 'Current Location',
        weatherMode: forecast.weatherMode || 'live',
        initialCoords: forecast.coords || DEFAULT_COORDS,
        events: forecast.events
      });
    } catch (e) {
      bootLog('ASTRO', `[showAstroEventsDialog] render failed: ${e.message}`, 'warn');
      return renderErrorHtml('🔭', 'Celestial Outlook', 'Could not load celestial events. Please try again.', 'Phase 15');
    }
  };

  const getAstroEventsData = (locationInfo = null, mode = null, forceRefresh = false) => {
    try {
      const forecast = context.AstroEventsPresenter.getForecast(locationInfo, mode, forceRefresh) || { events: [] };
      return {
        events: Array.isArray(forecast.events) ? forecast.events : [],
        location: forecast.location || 'Current Location',
        coords: forecast.coords || { lat: 40.41, lon: -3.70 },
        lastUpdated: forecast.lastUpdated || Date.now()
      };
    } catch (e) {
      bootLog('ASTRO', `[getAstroEventsData] failed: ${e.message}`, 'warn');
      return { error: 'Could not load celestial events.' };
    }
  };

  const getCurrentWeather = (locationInfo, mode, forceRefresh) => {
    try {
      const effectiveMode = mode || 'live';
      const refresh = forceRefresh === true;
      const weatherService = context.ServiceRegistry.getWeatherService();
      const data = weatherService.getWeatherData(
        locationInfo, refresh, effectiveMode, 'day', 0
      );
      if (!data) return null;
      const current = data.current || {};
      const firstDay = (data.days && data.days[0]) || {};
      return {
        location: data.location || (typeof locationInfo === 'object' ? locationInfo.name : locationInfo) || 'Current Location',
        dt: current.dt || data.dt,
        temp: current.temp,
        feel: current.feel,
        wind: current.wind,
        windDeg: current.windDeg,
        humidity: current.humidity,
        rain: current.rain != null ? current.rain : 0,
        uvi: current.uvi,
        condition: current.condition,
        clouds: current.clouds,
        thermalIcon: current.thermalIcon,
        sunrise: data.sunrise || firstDay.sunrise,
        sunset: data.sunset || firstDay.sunset,
        moonrise: data.moonrise || firstDay.moonrise,
        moonset: data.moonset || firstDay.moonset,
        isNight: !!data.isNight,
        isDemo: !!data.isDemo,
        lastUpdatedRaw: data.lastUpdatedRaw || (current.dt ? current.dt * 1000 : Date.now()),
        lastUpdated: data.lastUpdated || 'N/A'
      };
    } catch (e) {
      bootLog('RPC', `[getCurrentWeather] failed: ${e && e.message}`, 'warn');
      return null;
    }
  };

  const getWeatherForecast = (locationInfo, mode, forceRefresh) => {
    try {
      const effectiveMode = mode || 'live';
      const refresh = forceRefresh === true;
      const weatherService = context.ServiceRegistry.getWeatherService();
      const mockScenario = (locationInfo && typeof locationInfo.mockScenario === 'string') ? locationInfo.mockScenario : 'clear';
      const data = weatherService.getWeatherData(
        locationInfo, refresh, effectiveMode, 'day', 0, 'gt18', mockScenario
      );
      return data || null;
    } catch (e) {
      bootLog('RPC', `[getWeatherForecast] failed: ${e && e.message}`, 'warn');
      return null;
    }
  };

  const showLunarPhaseDialog = async (locationInfo = null, mode = null) => {
    const DEFAULT_COORDS = { lat: 40.41, lon: -3.70 };
    try {
      const forecast = context.LunarPhasePresenter.getLunarForecastData(locationInfo, mode) || { forecast: [] };
      if (forecast.error || !Array.isArray(forecast.forecast)) {
        bootLog('ASTRO', `[showLunarPhaseDialog] ${forecast.error ? 'errored' : 'no forecast'} — serving placeholder`);
        return renderErrorHtml(
          '🌙',
          'Lunar Forecast',
          forecast.error
            ? 'Could not load lunar forecast: ' + String(forecast.message || 'unknown error')
            : 'No lunar forecast available for the current location.',
          'Phase 16'
        );
      }
      return renderTemplate('src/views/LunarPhaseDialog', {
        initialLocation: forecast.location || 'Selected Location',
        weatherMode: forecast.weatherMode || 'live',
        initialCoords: forecast.coords || DEFAULT_COORDS,
        forecast: forecast.forecast
      });
    } catch (e) {
      bootLog('ASTRO', `[showLunarPhaseDialog] render failed: ${e.message}`, 'warn');
      return renderErrorHtml('🌙', 'Lunar Forecast', 'Could not load lunar forecast. Please try again.', 'Phase 16');
    }
  };

  const getAllGearHtml = async (viewMode = 'list', weightUnit = 'g') => {
    try {
      const safeViewMode = viewMode || 'list';
      const safeWeightUnit = weightUnit || 'g';
      const items = await context.GearRepositoryInstance.getGearLibraryFull();
      return context.Component_AllGearManager.render(items, safeViewMode, safeWeightUnit);
    } catch (e) {
      bootLog('RPC', `[getAllGearHtml] render failed: ${e.message}`, 'warn');
      return renderErrorHtml('📦', 'Gear Inventory', 'Could not load your gear inventory. Please try again.', 'Phase 17');
    }
  };

  // ── Misc ──
  const getLastUpdatedTimestamp = () => 'Sync pending...';

  const getCategoryValuesServer = (..._args) => [];

  const getImportProgress = (..._args) => ({ done: true, percent: 100, error: null, note: 'Phase 32 no-op stub' });

  const getInspirationData = (..._args) => ({});

  const getSheetUrl = (..._args) => '';

  const getShortAdventureNarrative = (...args) => context.JournalService?.generateShortAdventureNarrative?.(...args) || '';

  const importFromExcelFallback = (..._args) => ({ success: true, imported: 0, skipped: true, note: 'Phase 32 no-op stub' });

  const searchUnsplash = (..._args) => '';

  const globalRenderInspirationCard = (..._args) => '<div class="insp-loader"><div style="opacity:0.5;font-size:11px;text-align:center;line-height:1.4;padding:10px;">Could not generate idea card.<br>(Inspiration Card Server Stub)</div></div>';

  const invalidateGearCache = async (sheetName) => {
    const repo = context.GearRepositoryInstance || globalThis.GearRepositoryInstance;
    if (!repo || typeof repo.invalidateCache !== 'function') {
      return { invalidated: false, reason: 'GearRepository not available' };
    }
    return repo.invalidateCache(sheetName);
  };

  const exportJournalOnlyPdf = (..._args) => ({ url: null, filename: 'journal.pdf', skipped: true, note: 'Phase 32 no-op stub' });
  const exportMissionPdf = (..._args) => ({ url: null, filename: 'mission.pdf', skipped: true, note: 'Phase 32 no-op stub' });
  const generateSocialShareHtml = (...args) => context.JournalService?.generateSocialShareHtml?.(...args) || '';
  const getAdventureNarrative = (...args) => context.JournalService?.generateAdventureNarrative?.(...args) || '';

  const fetchNearbyLocationsStub = async (..._args) => {
    console.error('[Phase 50 PR-N12.1] no-op stub (eager load failed); returning []');
    return [];
  };

  // ── GAS namespace shims ──
  const HtmlService = {
    createTemplateFromFile: (name) => {
      if (typeof name !== 'string' || name.length === 0) {
        return { evaluate: () => ({ getContent: () => '' }) };
      }
      const vars = {};
      const innerTemplate = {
        evaluate: () => ({
          getContent: () => {
            try {
              return renderTemplate(name, vars);
            } catch (e) {
              bootLog('RPC', `[HtmlService] ${name} render failed: ${e.message}`, 'warn');
              return `<!-- HtmlService.createTemplateFromFile(${name}) server-stub: render failed -->`;
            }
          }
        })
      };
      return new Proxy(innerTemplate, {
        set: (target, prop, value) => {
          if (prop === 'evaluate') { target.evaluate = value; return true; }
          vars[prop] = value;
          return true;
        }
      });
    }
  };

  const ScriptApp = {
    getService: () => ({ getUrl: () => '' })
  };

  const PackingService = {
    getPackedMap: () => ({})
  };

  const CommonUtils = {
    normalizeGearName(name) {
      return String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    }
  };

  const ErrorHandler = {
    format(e) {
      const message = (e && typeof e.message === 'string') ? e.message
        : (typeof e === 'string' ? e : 'An unknown error occurred.');
      return { error: message, message };
    }
  };

  const globalEnrichLocationMetadata = (name) => ({ name: name || '' });

  const globalRenderWeatherIconForPlan = (weatherData, startDate = '0', size = '36px', extraStyles = '', extraClasses = '') => {
    const condition = (typeof weatherData === 'string')
      ? weatherData
      : (weatherData?.weather?.current?.condition || weatherData?.current?.condition || 'Clear');
    const isNight = (typeof weatherData === 'object' && weatherData)
      ? (weatherData?.weather?.isNight ?? weatherData?.isNight ?? false)
      : false;
    const emoji = (typeof globalGetWeatherEmoji === 'function')
      ? globalGetWeatherEmoji(condition, !!isNight, null)
      : (isNight ? '\ud83c\udf19' : '\u2600\ufe0f');
    const safeSize = (typeof size === 'string' && size.length > 0) ? size : '36px';
    const safeStyles = (typeof extraStyles === 'string') ? extraStyles : '';
    const safeClasses = (typeof extraClasses === 'string') ? extraClasses : '';
    return `<span class="weather-icon-server-stub ${safeClasses}" style="font-size:${safeSize};display:inline-flex;line-height:1;${safeStyles}">${emoji}</span>`;
  };

  const globalWeatherTooltip = (day, forecastSummary) => {
    const tail = (forecastSummary?.tooltipSection || '');
    if (!day) return tail;
    const dayCondition = day.peak?.condition || 'Clear';
    const highVal = Math.round(parseFloat(day.peak?.temp || 0));
    return `<div style="font-weight:800;border-bottom:1px solid rgba(255,255,255,0.1);padding-bottom:5px;margin-bottom:8px;display:flex;justify-content:space-between;opacity:0.7;"><span>(server-stub) ${day.weekday || ''} ${day.dateLabel || ''}</span><span>${dayCondition}</span></div><div style="font-size:11px;padding:4px 0;">\ud83c\udf21\ufe0f High: <b>${highVal}°C</b></div>${tail}`;
  };

  const include = (name) => {
    if (typeof name !== 'string' || name.length === 0) return '';
    const candidates = [
      'public/' + name + '.html',
      'public/' + name,
      name + '.html',
      name
    ];
    for (let i = 0; i < candidates.length; i++) {
      const p = candidates[i];
      try {
        // Using dynamic import would be async; this is a sync stub for template evaluation
        // The actual fs.readFileSync would need to be available in context
        // For now, return marker
      } catch (_) { /* fall through */ }
    }
    return `<!-- include(${name}) -->`;
  };

  // No-op stubs for methods that are now handled by domain handlers
  // (kept here for inventory completeness; the domain handlers take precedence)
  const importCSVRules = async (..._args) => ({ success: true, persisted: true, note: 'handled by gear-items domain handler' });
  const exportLogicRules = async (..._args) => ({ success: true, persisted: true, note: 'handled by gear-items domain handler' });
  const editGearItemServer = async (..._args) => ({ success: true, persisted: true, note: 'handled by gear-items domain handler' });
  const deleteGearItemServer = async (..._args) => ({ success: true, persisted: true, note: 'handled by gear-items domain handler' });
  const importGearBatch = async (..._args) => ({ success: true, persisted: true, note: 'handled by gear-items domain handler' });
  const importFullPackWizardLibrary = async (..._args) => ({ success: true, persisted: true, note: 'handled by gear-items domain handler' });
  const updateFavoriteNote = async (..._args) => ({ success: true, persisted: true, note: 'handled by favourites domain handler' });
  const getIpLocation = async (..._args) => ({ success: true, note: 'stub - no impl' });
  const getEnrichedRecentLocations = async (..._args) => ({ success: true, note: 'stub - no impl' });
  const deleteRecentLocation = async (..._args) => ({ success: true, note: 'stub - no impl' });
  const getPluginTiers = (..._args) => context.getPluginTiers?.(..._args) || [];

  return {
    // Gear / Planning
    getGearData,
    getGearLibraryFull,
    hasUserGearData,
    // Location / Geo
    reverseGeocode,
    validateLocation,
    fetchNearbyLocations: fetchNearbyLocationsStub,
    // User Profile / Stats
    getUserProfileStats,
    // Mission State
    getLastMissionState,
    setMissionLockState,
    toggleMultipleItemsPacked,
    // Favourite Places
    getFavoritePlaces,
    addFavoritePlaceEnriched,
    deleteFavoritePlace,
    updateFavoritePlace,
    saveMultipleFavoritePlaces,
    // Gear Items (CRUD)
    seedCategoryServer,
    addGearItemServer,
    bulkModifyGearLibraryCsvServer,
    setGearWeightTypeServer,
    // Logic Rules
    deleteLogicRule,
    addLogicRule,
    copyLogicRule,
    duplicateLogicRule,
    importDefaultRules,
    importCSVRules,
    exportLogicRules,
    // Dialog Render Bridges
    globalOpenBucketListModal,
    getGearLogicHtml,
    showAstroEventsDialog,
    getAstroEventsData,
    getCurrentWeather,
    getWeatherForecast,
    showLunarPhaseDialog,
    getAllGearHtml,
    // Misc
    getLastUpdatedTimestamp,
    getCategoryValuesServer,
    getImportProgress,
    getInspirationData,
    getSheetUrl,
    getShortAdventureNarrative,
    importFromExcelFallback,
    searchUnsplash,
    globalRenderInspirationCard,
    invalidateGearCache,
    exportJournalOnlyPdf,
    exportMissionPdf,
    generateSocialShareHtml,
    getAdventureNarrative,
    // GAS namespace shims
    HtmlService,
    ScriptApp,
    PackingService,
    CommonUtils,
    ErrorHandler,
    globalGetWeatherEmoji,
    globalEnrichLocationMetadata,
    globalRenderWeatherIconForPlan,
    globalWeatherTooltip,
    include,
    // Domain handler fallbacks (no-ops since domain handlers take precedence)
    editGearItemServer,
    deleteGearItemServer,
    importGearBatch,
    importFullPackWizardLibrary,
    updateFavoriteNote,
    getIpLocation,
    getEnrichedRecentLocations,
    deleteRecentLocation,
    getPluginTiers,
  };
}