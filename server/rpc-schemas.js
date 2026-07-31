/**
 * Allowlist + Zod input validation for the `/api/rpc` dispatcher.
 *
 * Every key in `rpcSchemas` is an EXPLICITLY REGISTERED method. The
 * dispatcher in `server.js` rejects any method that isn't a key in this
 * file with HTTP 404 / `METHOD_NOT_ALLOWED`. This prevents clients (or
 * `curl` bots) from invoking any of the ~150 functions that have been
 * attached to the GAS VM context by `loadScripts()`. Before this file
 * existed, the dispatcher was a wildcard: `context[method](...args)` ran
 * ANY global function the codebase had ever declared.
 *
 * Each entry validates the `args` array sent in the JSON body. We always
 * validate the array (the on-the-wire shape), even though some backend
 * functions expect a single object — those callers wrap the object in a
 * one-element array (`api.rpc('reverseGeocode', { lat, lon })` →
 * `args = [{ lat, lon }]`). See `server.js` `/api/rpc` handler.
 *
 * Permissive default: use `z.array(z.any())` for methods whose exact
 * signature isn't yet pinned down. Tighten as you audit each call site.
 * Phase 6+ of the migration plan should turn the permissive ones into
 * precise `z.tuple([...])` schemas once per-method typed wrappers exist.
 */
'use strict';

const { z } = require('zod');

// ─────────────────────────────────────────────────────────────────────────
// Precise (positional) schemas — call site shape is known.
// ─────────────────────────────────────────────────────────────────────────

// Logic rules (server/section/keys are short non-empty strings)
const stringKey = z.string().min(1);
const looseObj = z.object({}).passthrough();

const duplicateLogicRule = z.tuple([stringKey, stringKey]);
const copyLogicRule = z.tuple([stringKey, stringKey]);
const deleteLogicRule = z.tuple([stringKey, stringKey]);
// Phase 16 — addLogicRule takes TWO positional args (section string +
// looseObj rule), matching AppGlobals.js addLogicRule(section, newRule).
// Earlier this was z.tuple([looseObj]) which made Zod fail with
// "Too big: expected array to have <=1 items" whenever the client
// sent API.rpc('addLogicRule', ruleSection, rpcPayload). Pin the shape
// here so a future regression that drops the string position would
// re-introduce the failure on every add.
const addLogicRule = z.tuple([z.string().min(1), looseObj]);
const importCSVRules = z.tuple([z.array(looseObj)]);
const exportLogicRules = z.tuple([z.string().optional()]);
const importDefaultRules = z.tuple([z.string().min(1)]);
const getUserLogicRules = z.tuple([]);
const getSleepLogicData = z.tuple([looseObj.optional(), z.string().optional()]);
const getClothingLogicData = z.tuple([looseObj.optional()]);
const updateGearOverride = z.tuple([z.string(), z.string(), looseObj]);
const resetGearOverride = z.tuple([z.string(), z.string()]);

// Saved locations
const reverseGeocode = z.tuple([
  z.object({
    lat: z.number().optional(),
    lon: z.number().optional(),
    name: z.string().optional()
  }).passthrough()
]);
const validateLocation = z.tuple([z.string().min(1, 'location value required')]);
const getIpLocation = z.tuple([]);
const getFavoritePlaces = z.tuple([
  z.number().nullable().optional(),
  z.number().nullable().optional(),
  z.string().optional()
]);
const deleteFavoritePlace = z.tuple([stringKey]);
const deleteRecentLocation = z.tuple([stringKey]);
const updateFavoriteNote = z.tuple([stringKey, z.string()]);
const updateFavoritePlace = z.tuple([stringKey, looseObj]);
const addFavoritePlaceEnriched = z.tuple([looseObj]);
const saveMultipleFavoritePlaces = z.tuple([z.array(looseObj)]);
const getEnrichedRecentLocations = z.tuple([]);

// British-spelling aliases — FavouritesPanel.mjs and server.js handlers use
// 'Favourite' (British). The American-spelled schemas above were the only
// ones registered, so every RPC call from the panel was rejected at the
// allowlist layer with METHOD_NOT_ALLOWED, causing the
// '⚠️ Delete not synced to cloud' / '⚠️ Save not synced to cloud' warnings.
// These aliases point to the same Zod schemas so both spellings work.
const saveFavouritePlace = z.tuple([looseObj]);
const deleteFavouritePlace = deleteFavoritePlace;
const getFavouritePlaces = getFavoritePlaces;

// Gear library
const invalidateGearCache = z.tuple([z.string().optional()]);
const getAllGearHtml = z.tuple([z.string(), z.string()]);
const getGearLibraryFull = z.tuple([]);
const seedCategoryServer = z.tuple([stringKey, z.array(z.any())]);
const importGearBatch = z.tuple([z.string(), z.array(z.any())]);
const importFullPackWizardLibrary = z.tuple([z.array(z.any())]);
const setGearWeightTypeServer = z.tuple([z.string(), z.string().optional()]);
const bulkModifyGearLibraryCsvServer = z.tuple([z.array(z.any()), z.any().optional()]);
const deleteGearItemServer = z.tuple([stringKey]);
const editGearItemServer = z.tuple([stringKey, looseObj]);
const addGearItemServer = z.tuple([looseObj]);
const getGearItems = z.tuple([]);
const importGearItemsBulk = z.tuple([z.array(looseObj)]);
const saveTripDraft = z.tuple([z.string().optional(), looseObj]);
const getTripDraft = z.tuple([z.string().optional()]);
const saveMissionState = z.tuple([looseObj]);
const getMissionState = z.tuple([]);
// Phase 37 PR-N: accept either a per-item boolean array (every item has
// its own packed state) OR a single broadcast boolean (all items share the
// same target packed state). The legacy client-side batch-sync path sends
// `[keys[], true|false]` because the UI only knows the section-level
// intent ('pack all' / 'unpack all'), not per-item states — building a
// parallel array of identical booleans would be redundant. The previous
// strict tuple crashed with Zod "Invalid input: expected array, received
// boolean" on every Pack-All / Unpack-All click. Server-side handler
// (when one eventually lands) must read the boolean position 2 and either
// `args[1]` is the broadcast value or use it as length-N expansion source.
// Permissive alternate (allowlist fallback) accepts both shapes.
// Todo Phase 7 audit: tighten schema once every call site confirms which
// shape it sends; until then the union preserves the legacy behaviour.
const toggleMultipleItemsPacked = z.union([
  z.tuple([z.array(z.string()), z.array(z.boolean())]),
  z.tuple([z.array(z.string()), z.boolean()])
]);

// Mission state + user
const getUserProfileStats = z.tuple([]);
const setMissionLockState = z.tuple([z.any()]);
const getLastMissionState = z.tuple([]);

// Astro / calendar / weather / enrichments
// Astro / calendar / weather / enrichments
const getAstroEventsData = z.tuple([z.any(), z.any()]).rest(z.any());
// Phase 141 PR-N — floating weather widget RPC. Same permissive
// tuple shape as getAstroEventsData (positional: locationInfo, mode, forceRefresh).
const getCurrentWeather = z.tuple([z.any(), z.any()]).rest(z.any());
// ForecastWidget RPC — returns full normalized weather data including days array.
const getWeatherForecast = z.tuple([z.any(), z.any()]).rest(z.any());
const addAstroEventToCalendar = z.tuple([looseObj]);
const getLunarForecastData = z.tuple([z.any()]);


// ──────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────
// Permissive catch-all — used for methods whose exact signature isn't
// pinned yet. Optionally accept a single object OR an array for callers
// that wrote either shape at the time of migration.
// ─────────────────────────────────────────────────────────────────────────
const permissive = z.array(z.any());

// Phase 8 (post-Phase 6 hot-fix): server functions missed when the
// allowlist was first built. Card renderer uses a precise tuple (every
// observed call passes exactly 1 arg); the dialog openers + bucket-list
// modal stay permissive because their call sites pass 0/1/2 args
// inconsistently and the server-side defaults
// (location=null, mode=null, isSelectionDisabled=false) cover the gaps.
// Tighten per call site in a followup.
const globalRenderInspirationCard = z.tuple([z.any()]);
const showAstroEventsDialog = permissive;
const showLunarPhaseDialog = permissive;
const globalOpenBucketListModal = permissive;

// Phase 11 (Logic Tuner regression) — relocated here AFTER `const permissive`
// so JS doesn't hit a TDZ ReferenceError on module load. Widened from
// `z.tuple([])` after the runtime error
// `Validation failed for 'getGearLogicHtml': Too big: expected array to have
// <=0 items` showed up in the Logic Tuner when the client called
// `API.rpc('getGearLogicHtml', clientOverrides, currentActivity, dogComing)`.
// Server-side signature is `function getGearLogicHtml(clientOverrides,
// currentActivity = 'hiking')` (2 args with default on 2nd); the client
// passes 3 (third — `dogComing` — is currently unused by the server but
// lands in the args array). The previous strict schema produced a 400
// VALIDATION_ERROR the user couldn't recover from. Permissive accepts any
// shape; tighten to a precise tuple like
// `z.tuple([looseObj, z.string().optional(), z.boolean().optional()])`
// once the call sites are audited.
const getGearLogicHtml = permissive;

// ─────────────────────────────────────────────────────────────────────────
// Master registry. The keys of this object ARE the allowlist — the
// dispatcher in server.js consults this map directly. Adding a method
// here is the only thing required to make it callable.
// ─────────────────────────────────────────────────────────────────────────
const rpcSchemas = {
  // ── user ───────────────────────────────────────────────────────────
  getUserProfileStats,

  // ── saved locations ────────────────────────────────────────────────
  getFavoritePlaces,
  // British-spelling aliases (FavouritesPanel.mjs + server.js use 'Favourite')
  getFavouritePlaces,
  saveFavouritePlace,
  deleteFavouritePlace,
  getIpLocation,
  validateLocation,
  reverseGeocode,
  deleteFavoritePlace,
  deleteRecentLocation,
  updateFavoriteNote,
  updateFavoritePlace,
  addFavoritePlaceEnriched,
  saveMultipleFavoritePlaces,
  getEnrichedRecentLocations,

  // ── gear library ────────────────────────────────────────────────────
  invalidateGearCache,
  getAllGearHtml,
  getGearLibraryFull,
  seedCategoryServer,
  importGearBatch,
  importFullPackWizardLibrary,
  setGearWeightTypeServer,
  bulkModifyGearLibraryCsvServer,
  deleteGearItemServer,
  editGearItemServer,
  addGearItemServer,
  getGearItems,
  importGearItemsBulk,
  saveTripDraft,
  getTripDraft,
  saveMissionState,
  getMissionState,
  toggleMultipleItemsPacked,

  // ── gear logic rules ────────────────────────────────────────────────
  getGearLogicHtml,
  getSleepLogicData,
  getClothingLogicData,
  deleteLogicRule,
  addLogicRule,
  copyLogicRule,
  duplicateLogicRule,
  importCSVRules,
  exportLogicRules,
  importDefaultRules,
  updateGearOverride,
  resetGearOverride,
  getUserLogicRules,

  // ── mission state ───────────────────────────────────────────────────
  setMissionLockState,
  getLastMissionState,

  // ── astro / calendar / enrichments / sidecars ───────────────────────
  getAstroEventsData,
  getCurrentWeather,
  getWeatherForecast,
  addAstroEventToCalendar,
  getLunarForecastData,

  // ── inspiration card + dialog openers (Phase 8) ────────────────────
  globalRenderInspirationCard,
  showAstroEventsDialog,
  showLunarPhaseDialog,
  globalOpenBucketListModal,

  searchUnsplash: permissive,
  getInspirationData: permissive,
  getAdventureNarrative: permissive,
  getShortAdventureNarrative: permissive,

  // ── pdf / exports / sharing ─────────────────────────────────────────
  exportJournalOnlyPdf: permissive,
  exportMissionPdf: permissive,
  generateSocialShareHtml: permissive,

  // ── imports sidecar (verified loose-shape methods + permissive) ─────
  // Phase 12: removed `getExcelSyncStatus`. The legacy read-only
  // status display in the System Options menu (the
  // "excel-status-display" span in src/components/SystemOptions.html)
  // was removed alongside its RPC method. The import flow itself
  // (importFromExcelFallback + getImportProgress) is RETAINED — the
  // user-facing "Sync from Excel" flow is unrelated to the read-only
  // status display.
  importFromExcelFallback: permissive,
  getImportProgress: permissive,
  getSheetUrl: permissive,
  hasUserGearData: permissive,
  getCategoryValuesServer: permissive,

  // ── plugins ────────────────────────────────────────────────────────
  getPluginTiers: permissive,

  // ── widely-used legacy endpoints — keep permissive until audited ────
  // TODO(phase-7): getGearData is the single most-called legacy endpoint.
  // Tighten to a precise tuple once call sites are catalogued —
  // until then we rely on the dispatcher's contents-of-context guard.
  getGearData: permissive,

  // Phase 25 PR-N — fetchNearbyLocations (OSM Overpass backend). Called by
  // src/views/DialogSavedLocation.html:1658 → `srv.rpc('fetchNearbyLocations', lat,
  // lon, false, radius, categoryFilter)` (the Discovery scan, a.k.a.
  // "Explore Nearby"). Signature: (lat:number, lon:number,
  // forceRefresh:boolean, radius:number, categoryFilter?: 'all'|'nature'|
  // 'tourist'|'historic'). Server-side impl lives at
  // server/overpass-discovery.mjs and is bound to context + globalThis in
  // server.js's Phase 12 safety-net block (the slot the Phase 6 stub #12
  // used to occupy).
  //
  // Schema decision (Phase 7 audit pre-emptive): keep `permissive` rather
  // than `z.tuple([num, num, bool, num, enum.optional()])` for the
  // immediate ship. Rationale:
  //   - The helper module does its own defensive validation (lat in
  //     [-90,90]; lon in [-180,180]; radius in (0,200_000]; category in
  //     the allowlist). Bad inputs return [] cleanly.
  //   - `permissive` survives a future caller tweak (e.g. adding a 6th
  //     opts arg) without a Zod 400 on the dev path.
  //   - Tightening to a 5-tuple when the dialog's `categoryFilter`
  //     threading is the ONLY 5-arg caller is forward-only: once a second
  //     5-arg caller appears (or a legacy 4-arg caller is deprecated),
  //     the schema either splits into a union or the legacy path gets
  //     Zod-rejected. Both are bigger PRs than this one.
  // Audit-sweep target for Phase 7: tighten when N callers reaches 2+
  // and every call site is grep-loggable.
  fetchNearbyLocations: permissive
};

const ALLOWLIST = Object.keys(rpcSchemas);

module.exports = { rpcSchemas, ALLOWLIST };
