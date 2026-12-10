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
 * PR-R1.3: every schema below is a precise typed tuple or a bounded array
 * of typed values. There are NO `z.any()` or `permissive` shapes left.
 * Each schema was tightened against its audited call sites (grep-loggable
 * in `src/`); if you change a caller's argument shape, update the schema
 * AND its tests in lockstep.
 */
'use strict';

const { z } = require('zod');

// ─────────────────────────────────────────────────────────────────────────
// Precise (positional) schemas — call site shape is known.
// ─────────────────────────────────────────────────────────────────────────

// Logic rules (server/section/keys are short non-empty strings)
const stringKey = z.string().min(1).max(200);
const looseObj = z.object({}).passthrough();

const duplicateLogicRule = z.tuple([stringKey, stringKey]);
const copyLogicRule = z.tuple([stringKey, stringKey]);
const deleteLogicRule = z.tuple([stringKey, stringKey]);
// Phase 16 — addLogicRule takes TWO positional args (section string +
// looseObj rule), matching AppGlobals.js addLogicRule(section, newRule).
// Earlier this was z.tuple([looseObj]) which made Zod fail with
// "Too big: expected array to have at most 1 item" whenever the client
// sent API.rpc('addLogicRule', ruleSection, rpcPayload). Pin the shape
// here so a future regression that drops the string position would
// re-introduce the failure on every add.
const addLogicRule = z.tuple([z.string().min(1).max(200), looseObj]);
const importCSVRules = z.tuple([
  z.string().max(200),
  z.array(looseObj).max(100000)
]);
const exportLogicRules = z.tuple([z.string().max(200).optional()]);
const importDefaultRules = z.tuple([z.string().min(1).max(200)]);
const getUserLogicRules = z.tuple([]);

// Crew roster — all persistence is user-scoped by the RPC domain handler.
const crewMemberId = z.string().trim().min(1).max(120).regex(/^[A-Za-z0-9_.:-]+$/);
const crewMemberName = z.string().trim().min(1).max(160);
// The OPTIONAL personal stats behind the hydration planner's refined resting
// rate. Bounded like every other user value: they scale a trip's food and
// water, so a hand-crafted payload must not be able to hand the engine a
// 900 cm / 40 000 year-old member. Declared on the object (which stays
// `.passthrough()` for the legacy crew fields the editor also writes) so the
// values are validated rather than stored as sent.
// Empty strings / legacy stringified numbers are coerced so queued replay of
// older client payloads can succeed without relaxing the numeric bounds.
const crewOptionalBoundedNumber = (min, max) => z.preprocess((value) => {
  if (value === '' || value == null) return undefined;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : value;
  }
  return value;
}, z.number().min(min).max(max).optional());
const crewMemberStature = {
  height: crewOptionalBoundedNumber(50, 250),
  age: crewOptionalBoundedNumber(1, 120),
  // An empty sex field is "not stated", not an invalid option: the crew form
  // submits '' for an untouched select, and rejecting it failed the save with
  // "expected one of male|female" while the user had simply left it blank.
  sex: z.preprocess((v) => (v === '' || v == null ? undefined : v), z.enum(['male', 'female']).optional()),
  lifeStage: z.preprocess((v) => (v === '' || v == null ? undefined : v), z.enum(['puppy', 'adult', 'senior']).optional()),
};
const crewMemberProfile = z.object(Object.assign({
  memberId: crewMemberId,
  name: crewMemberName,
}, crewMemberStature)).passthrough();
const getCrewMembers = z.tuple([]);
const saveCrewMember = z.tuple([crewMemberProfile]);
const deleteCrewMember = z.tuple([crewMemberId]);
const reorderCrewMembers = z.tuple([z.array(crewMemberId).max(500)]);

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
const validateLocation = z.tuple([z.string().min(1, 'location value required').max(500)]);
const getIpLocation = z.tuple([]);
const getFavoritePlaces = z.tuple([
  z.number().nullable().optional(),
  z.number().nullable().optional(),
  z.string().optional()
]);
const deleteFavoritePlace = z.tuple([stringKey]);
const deleteRecentLocation = z.tuple([stringKey]);
const updateFavoriteNote = z.tuple([stringKey, z.string().max(10000)]);
const updateFavoritePlace = z.tuple([stringKey, looseObj]);
const addFavoritePlaceEnriched = z.tuple([looseObj]);
const saveMultipleFavoritePlaces = z.tuple([z.array(looseObj).max(500)]);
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

// ── Global POIs (map POI store) ─────────────────────────────────────
// A POI has a KNOWN shape (unlike a favourite place), so these are precise
// typed tuples rather than the favourites surface's deliberate passthrough:
// coordinates are bounded, text is length-capped, and unknown keys are
// stripped before the handler's own allowlist projection runs.
const poiId = z.string().min(1).max(64);
const poiFields = z.object({
  id: poiId.optional(),
  name: z.string().min(1).max(120),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  pointType: z.string().max(40).nullable().optional(),
  customPointType: z.string().max(80).nullable().optional(),
  note: z.string().max(500).nullable().optional(),
  elev: z.number().min(-500).max(9000).nullable().optional(),
});
const listPois = z.tuple([]);
const addPoi = z.tuple([poiFields]);
// Patch form: at least one known field, every field optional.
const updatePoi = z.tuple([poiId, poiFields.partial().refine(
  (patch) => Object.keys(patch || {}).length > 0,
  { message: 'updatePoi needs at least one field' },
)]);
const deletePoi = z.tuple([poiId]);

// Gear library
const invalidateGearCache = z.tuple([z.string().max(200).optional()]);
const getAllGearHtml = z.tuple([z.string(), z.string()]);
const getGearLibraryFull = z.tuple([]);
// PR-R1.3: 2D CSV rows (categoryName, rows2D). Cells are strings (CSV) or
// numbers (the Phase 96.3 multi-arg passthrough test uses numeric cells).
// An optional 3rd loose object is tolerated for legacy callers that
// forwarded an options object; real call sites (Onboarding_Welcome,
// ImportDialog, gearImporter, gearClosetData) send exactly 2 args.
// A CELL may be null. Both merge paths (ImportDialog, gearClosetData) copy the
// rows already in the store back into the payload, and JSON serialises a
// missing element as null — so a column the stored row never had (or a CSV row
// shorter than its header row) arrived here as null and the whole seed was
// rejected with "Invalid input" (user report, on "Load default data" in merge
// mode). null is an ABSENT value, not a hole in the bounds: the handler has
// always skipped it (`value !== null && value !== undefined` while building the
// document), so rejecting it here contradicted the contract it guards. Every
// length and type bound below still applies — this is tolerance for a missing
// value, not a passthrough.
const rows2D = z.array(
  z.array(z.union([z.string().max(5000), z.number(), z.null()])).max(500)
).max(100000);
const seedCategoryServer = z.union([
  z.tuple([stringKey, rows2D]),
  z.tuple([stringKey, rows2D, looseObj])
]);
// PR-R1.3: real caller (gearClosetDialogs.mjs uploadNextBatch) sends
// [targetHeaders, batch, isFirst] = (array of header names, array of rows
// where each row is an array of trimmed strings, boolean). The previous
// z.tuple([z.string(), z.array(z.any())]) rejected every real call with
// VALIDATION_ERROR — a live bug. Server-side handler (when one lands) must
// read (targetHeaders, batch, isFirst) positionally.
const importGearBatch = z.tuple([
  z.array(z.string().max(200)),
  z.array(z.array(z.string().max(5000))).max(100000),
  z.boolean()
]);
// PR-A8 slice 7: `importFullPackWizardLibrary` DE-ALLOWLISTED. It had no
// server-side implementation (inventory status 'missing' — the RPC always
// failed closed with METHOD_NOT_REGISTERED). The client
// (gearClosetDialogs.mjs) already .catch()es the failure and shows a
// toast + closes the import dialog, so removing the allowlist entry makes
// the failure explicit instead of pretending there is a bridge.
const setGearWeightTypeServer = z.tuple([z.string(), z.string().optional()]);
const bulkModifyGearLibraryCsvServer = z.tuple([
  z.array(z.string().max(500)).max(5000),
  z.string().optional()
]);
const deleteGearItemServer = z.tuple([stringKey]);
const editGearItemServer = z.tuple([stringKey, looseObj]);
const addGearItemServer = z.tuple([
  looseObj,
  z.object({ allowDuplicate: z.boolean().optional() }).optional().nullish()
]);
const getGearItems = z.tuple([]);
const importGearItemsBulk = z.tuple([z.array(looseObj).max(100000)]);
const saveTripDraft = z.tuple([z.string().optional(), looseObj]);
const getTripDraft = z.tuple([z.string().optional()]);

// Planned (future) trips — the user's own trip records in `planned_trips`.
// A PRECISE object, not `looseObj`: the shape is known (the calendar's future-
// trip form is its only writer), so an unknown key is a caller that has not
// been reviewed rather than a legacy field to tolerate. Every bound is a real
// one — the id is the client-generated upsert key, the date must be the
// date-only ISO form the trip/CALENDAR event owner parses locally, and the
// optional fields are the real trip fields the detail view already renders
// (days → the event span, distance/elevation → its stat cards).
const plannedTripId = z.string().trim().min(1).max(120);
const plannedTripStartDate = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/);
const plannedTripEndDate = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/);
const plannedTripColor = z.preprocess((value) => {
  if (value === '' || value == null) return undefined;
  return value;
}, z.enum(['accent', 'success', 'warning', 'critical', 'indigo', 'purple']).optional());
const plannedTrip = z.strictObject({
  id: plannedTripId,
  name: z.string().trim().min(1).max(200),
  // Event type/category for calendar intent and default presentation.
  type: z.enum(['trip', 'business', 'race', 'training']).optional(),
  activity: z.string().trim().max(60).optional(),
  startDate: plannedTripStartDate,
  // End date (inclusive planning input). durationDays remains accepted for
  // backward compatibility and span consumers.
  endDate: plannedTripEndDate.optional(),
  // A trip that is months away may be one day or forty; 365 bounds the span
  // `planEvent` will paint across the grid.
  durationDays: z.number().finite().positive().max(365).optional(),
  distanceKm: z.number().finite().min(0).max(100000).optional(),
  elevationGain: z.number().finite().min(0).max(30000).optional(),
  location: z.string().trim().max(200).optional(),
  description: z.string().max(2000).optional(),
  notes: z.string().max(2000).optional(),
  // A fixed palette key, not a free colour — colour is never the only meaning.
  // Empty/absent values are tolerated for queued legacy payload replay.
  color: plannedTripColor,
  // Reminder lead time — stored and surfaced; delivery is the shell's business.
  // Empty/absent means no reminder (tolerate queued legacy payloads).
  remind: z.preprocess((value) => {
    if (value === '' || value == null) return undefined;
    return value;
  }, z.enum(['dayBefore', 'morningOf']).optional()),
  // Explicit status — overrides date classification. History sources never carry
  // it, so date classification stays the fallback.
  status: z.enum(['planned', 'inProgress', 'completed', 'cancelled', 'missed']).optional(),
  // Recurrence rule — stored on the record; occurrence expansion is read-time.
  // The calendar's whole-record save sends `recurrence: null` when the trip does
  // not repeat (the same shape `toPlannedTripDto` returns), so null is a stated
  // "no rule" rather than a malformed rule: accept it and let the handler drop it.
  recurrence: z.object({
    freq: z.enum(['daily', 'everyOtherDay', 'weekly', 'monthly']),
    until: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    count: z.number().int().min(1).max(365).optional(),
  }).nullable().optional(),
  // Linkage to started/completed logged trips (prevents planned-vs-log duplicates).
  linkedLogId: z.string().trim().max(120).optional(),
  sourceLogId: z.string().trim().max(120).optional(),
  startedAt: z.string().trim().max(40).optional(),
  completedAt: z.string().trim().max(40).optional(),
  occurrenceLinks: z.array(z.object({
    date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
    logId: z.string().trim().max(120).optional(),
    archiveId: z.string().trim().max(120).optional(),
    completedAt: z.string().trim().max(40).optional(),
    status: z.string().trim().max(40).optional(),
  })).max(400).optional(),
});
const savePlannedTrip = z.tuple([plannedTrip]);
const deletePlannedTrip = z.tuple([plannedTripId]);
// ── saved routes (account-backed library) ──────────────────────────
// A route can be large (1k waypoints, GPX text, GeoJSON line); `/api/rpc`
// carries a 5 MB body limit for that reason. Each field is bounded here, and
// the handler persists an explicit allowlist, so `.passthrough()` input does
// not become stored fields.
const savedRouteId = z.string().trim().min(1).max(160);
const savedRoutePayload = z.object({
  id: savedRouteId,
  name: z.string().trim().min(1).max(200),
  activity: z.string().max(80).optional(),
  customActivityName: z.string().max(120).nullable().optional(),
  difficulty: z.union([z.number(), z.string().max(40)]).nullable().optional(),
  distance: z.number().finite().min(0).max(100000).optional(),
  duration: z.number().finite().min(0).max(100000000).optional(),
  ascent: z.number().finite().min(0).max(100000).optional(),
  descent: z.number().finite().min(0).max(100000).nullable().optional(),
  transportMode: z.string().max(40).optional(),
  createdAt: z.number().finite().optional(),
  statsSource: z.string().max(40).nullable().optional(),
  waypoints: z.array(z.object({}).passthrough()).max(1000).optional(),
  routeFeature: z.object({}).passthrough().nullable().optional(),
  gpx: z.string().max(2000000).nullable().optional(),
}).passthrough();
const listSavedRoutes = z.tuple([]);
const saveSavedRoute = z.tuple([savedRoutePayload]);
const deleteSavedRoute = z.tuple([savedRouteId]);
// Per-domain revision read — the browser registry uses it to hydrate only the
// domains that changed since the last foreground pass.
const getSyncRevisions = z.tuple([]);

const listPlannedTrips = z.tuple([]);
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
const toggleMultipleItemsPacked = z.union([
  z.tuple([z.array(z.string().max(500)), z.array(z.boolean()).max(100000)]),
  z.tuple([z.array(z.string().max(500)), z.boolean()])
]);

// Mission state + user
const getUserProfileStats = z.tuple([]);
const getTripLogs = z.tuple([]);
// The archive entry a finished trip writes. Deliberately loose: the entry is
// the trip's whole record (missionParams, days, notes, review, advisories) and
// every new field it gains is a legitimate addition, not a caller to review.
// The handler is where it is made safe — reserved/operator keys stripped and
// the serialized document bounded — because that is where it meets the DB.
const saveTripLog = z.tuple([looseObj]);
const syncRecentLocations = z.tuple([z.array(z.object({ name: z.string(), lat: z.number().nullable(), lon: z.number().nullable() }).passthrough()).max(20)]);
const setMissionLockState = z.tuple([z.boolean()]);
const getLastMissionState = z.tuple([]);

// Astro / calendar / weather / enrichments
// PR-R1.3: all four are called as (locationInfo, mode, forceRefresh) with
// locationInfo an object (or null per the server defaults) and mode a
// string like 'live'/'detail'. Real call sites (CelestialOutlookPanel,
// LunarPhaseDialog, LunarForecastPanel, ForecastWidget, ForecastFullWidget,
// ChromeMounts topbar) send 1-3 positional args; cachedRpc strips the trailing opts
// object so it never reaches the wire. Tuple elements are
// optional so 1/2/3-arg calls all validate and 4+ args are rejected.
const locationModeArgs = z.tuple([
  looseObj.nullable().optional(),
  z.string().optional(),
  z.boolean().optional()
]);
const getAstroEventsData = locationModeArgs;
// Phase 141 PR-N — floating weather widget RPC. Same positional shape as
// getAstroEventsData (locationInfo, mode, forceRefresh).
const getCurrentWeather = locationModeArgs;
// ForecastWidget RPC — returns full normalized weather data including days array.
const getWeatherForecast = locationModeArgs;
// OpenWeather capability expansion: air pollution + 16-day daily forecast.
// Both take a (lat, lon) coordinate pair; the server resolves the user's
// key through the WeatherService seam. Numbers are bounded to real-world
// coordinate ranges so garbage tuples fail fast.
const latLonArgs = z.tuple([
  z.number().finite().min(-90).max(90),
  z.number().finite().min(-180).max(180),
]);
const getAirPollution = latLonArgs;
const getDailyForecast16 = latLonArgs;
// Weather-source capability probe — takes no arguments and returns
// `{ sources: [{ id, available }] }`. Read-only server-config report.
const getWeatherSources = z.tuple([]);
// StarlinkDataService RPC — (lat, lon) coordinate pair; the server
// resolves fleet stats + re-entry candidates + SGP4 pass predictions.
const getStarlinkData = latLonArgs;
// Tracked-satellites RPC — (lat, lon) for pass predictions of selected objects.
const getTrackedSatellites = latLonArgs;
// PR-A1: `addAstroEventToCalendar` de-allowlisted — its only client was
// src/views/TripMainView.html (removed as a dormant result-view chain) and
// the method had no server-side implementation (status: missing).
// PR-R1.3: real callers (LunarPhaseDialog, LunarForecastPanel ×2) send
// (locationInfo, mode) — the previous z.tuple([z.any()]) rejected the
// 2-arg wire shape with VALIDATION_ERROR, a live bug.
const getLunarForecastData = z.tuple([
  looseObj.nullable().optional(),
  z.string().optional()
]);


// ──────────────────────────────────────────────────────────────────────
// Phase 8 legacy card/dialog openers + permissive leftovers — PR-R1.3
// tightened every one of these to typed, bounded shapes. The old
// `permissive = z.array(z.any())` catch-all is gone.
// ──────────────────────────────────────────────────────────────────────
// Card renderer: exactly 1 arg (the chosen card). Server handler ignores
// args and returns a static stub; we accept string/number/object so the
// legacy `rpc('globalRenderInspirationCard', choice)` contract works
// without accepting arbitrary payloads.
const globalRenderInspirationCard = z.tuple([
  z.union([z.string(), z.number(), looseObj])
]);
// Dialog openers: 0-3 args. Real call sites (ModalsController) send 0;
// the Phase 8 comment documents 0/1/2-arg legacy callers with server-side
// defaults (location=null, mode=null, isSelectionDisabled=false) covering
// missing values. Bounded to 3 typed args — 4+ is rejected.
const dialogOpenerArgs = z.array(
  z.union([z.string(), z.number(), z.boolean(), looseObj])
).max(3);
const showLunarPhaseDialog = dialogOpenerArgs;
const globalOpenBucketListModal = dialogOpenerArgs;

// searchUnsplash(query) — all call sites (JournalView, EventImageHelper,
// MapWidget) pass exactly 1 string.
const searchUnsplash = z.tuple([z.string().max(500)]);
// getInspirationData(name, lat?, lon?, mode, force, fetchAstro,
// fetchNearby) — inspirationWidget.js sends all 7 positions; lat/lon are
// numbers or null when the user has no saved coords.
const getInspirationData = z.tuple([
  z.string().max(500),
  z.number().nullable().optional(),
  z.number().nullable().optional(),
  z.string().optional(),
  z.boolean().optional(),
  z.boolean().optional(),
  z.boolean().optional()
]);
// Narrative + social-share renderers: (draft, lastApiResult) — draft is an
// object, lastApiResult starts as null then becomes an object.
const narrativeArgs = z.tuple([
  looseObj.nullable().optional(),
  looseObj.nullable().optional()
]);
const getAdventureNarrative = narrativeArgs;
const getShortAdventureNarrative = narrativeArgs;

// ── pdf / exports / sharing ─────────────────────────────────────────
// J10: `exportJournalOnlyPdf` / `exportMissionPdf` schemas were removed with
// their handler branches — the methods were allowlisted no-op stubs with no
// caller (the PDF export is built client-side by js/print-export.mjs).
const generateSocialShareHtml = narrativeArgs;

// ── imports sidecar (verified loose-shape methods) ───────────────────
// Phase 12: removed `getExcelSyncStatus`. The legacy read-only
// status display in the System Options menu (the
// "excel-status-display" span in src/components/SystemOptions.html)
// was removed alongside its RPC method. The import flow itself
// (importFromExcelFallback + getImportProgress) is RETAINED — the
// user-facing "Sync from Excel" flow is unrelated to the read-only
// status display.
const importFromExcelFallback = z.tuple([]);
const getImportProgress = z.tuple([]);
const getSheetUrl = z.tuple([]);
const hasUserGearData = z.tuple([]);
const getCategoryValuesServer = z.tuple([z.string().max(200)]);

// ── plugins ────────────────────────────────────────────────────────
const getPluginTiers = z.tuple([]);

// ── widely-used legacy endpoints — now audited and precise ─────────
// getGearData(params) — both call sites (index-shell.html,
// DashboardController.html) pass exactly 1 object. The dispatcher's
// `argsArray` coercion turns a missing body into [] so a 0-arg call still
// validates against the server default `params = {}`.
const getGearData = z.tuple([looseObj.optional()]);

// Phase 25 PR-N — fetchNearbyLocations (OSM Overpass backend). Called by
// src/views/DialogSavedLocation.html:1658 → `srv.rpc('fetchNearbyLocations', lat,
// lon, false, radius, categoryFilter)` (the Discovery scan, a.k.a.
// "Explore Nearby") and src/panels/DiscoveryPanel.mjs (same 5-arg shape).
// Signature: (lat:number, lon:number, forceRefresh:boolean, radius:number,
// categoryFilter?: string). Server-side impl lives at
// server/overpass-discovery.mjs and is bound to context + globalThis in
// server.js's Phase 12 safety-net block.
//
// PR-R1.3: tightened from permissive to a precise 5-tuple. All three
// known call sites are grep-loggable and send (number, number, boolean,
// number, string). The 5th element is optional so a legacy 4-arg caller
// (radius without categoryFilter) still validates. lat/lon/radius use
// `z.coerce.number()` (not `z.number()`) deliberately: legacy persisted
// home locations (`td_home_location`) can carry string coords, and the
// overpass handler already degrades gracefully to [] via
// Number.isFinite checks. Coercion preserves that graceful behavior for
// legacy clients while still rejecting non-coercible garbage (objects,
// arrays) and enforcing arity/type discipline for forceRefresh and
// categoryFilter. Numeric ranges are intentionally NOT duplicated here
// (the helper module validates them).
const fetchNearbyLocations = z.tuple([
  z.coerce.number(),
  z.coerce.number(),
  z.boolean(),
  z.coerce.number(),
  z.string().max(100).optional()
]);

// ─────────────────────────────────────────────────────────────────────────
// Master registry. The keys of this object ARE the allowlist — the
// dispatcher in server.js consults this map directly. Adding a method
// here is the only thing required to make it callable.
// ─────────────────────────────────────────────────────────────────────────
const rpcSchemas = {
  // ── user ───────────────────────────────────────────────────────────
  getUserProfileStats,
  getTripLogs,
  saveTripLog,
  syncRecentLocations,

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

  // ── global POIs (independent of any route) ──────────────────────────
  listPois,
  addPoi,
  updatePoi,
  deletePoi,

  // ── gear library ────────────────────────────────────────────────────
  invalidateGearCache,
  getAllGearHtml,
  getGearLibraryFull,
  seedCategoryServer,
  importGearBatch,
  setGearWeightTypeServer,
  bulkModifyGearLibraryCsvServer,
  deleteGearItemServer,
  editGearItemServer,
  addGearItemServer,
  getGearItems,
  importGearItemsBulk,
  saveTripDraft,
  getTripDraft,
  // ── planned (future) trips ─────────────────────────────────────────
  listPlannedTrips,
  savePlannedTrip,
  deletePlannedTrip,

  // ── saved routes (account-backed device library) ────────────────────
  listSavedRoutes,
  saveSavedRoute,
  deleteSavedRoute,
  getSyncRevisions,
  saveMissionState,
  getMissionState,
  toggleMultipleItemsPacked,

  // ── gear logic rules ────────────────────────────────────────────────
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

  // ── crew roster ─────────────────────────────────────────────────────
  getCrewMembers,
  saveCrewMember,
  deleteCrewMember,
  reorderCrewMembers,

  // ── mission state ───────────────────────────────────────────────────
  setMissionLockState,
  getLastMissionState,

  // ── astro / calendar / enrichments / sidecars ───────────────────────
  getAstroEventsData,
  getStarlinkData,
  getTrackedSatellites,
  getCurrentWeather,
  getWeatherForecast,
  getAirPollution,
  getDailyForecast16,
  getWeatherSources,
  getLunarForecastData,

  // ── inspiration card + dialog openers (Phase 8) ────────────────────
  globalRenderInspirationCard,
  showLunarPhaseDialog,
  globalOpenBucketListModal,

  searchUnsplash,
  getInspirationData,
  getAdventureNarrative,
  getShortAdventureNarrative,

  // ── pdf / exports / sharing ─────────────────────────────────────────
  generateSocialShareHtml,

  // ── imports sidecar (verified loose-shape methods + permissive) ─────
  // Phase 12: removed `getExcelSyncStatus`. The legacy read-only
  // status display in the System Options menu (the
  // "excel-status-display" span in src/components/SystemOptions.html)
  // was removed alongside its RPC method. The import flow itself
  // (importFromExcelFallback + getImportProgress) is RETAINED — the
  // user-facing "Sync from Excel" flow is unrelated to the read-only
  // status display.
  importFromExcelFallback,
  getImportProgress,
  getSheetUrl,
  hasUserGearData,
  getCategoryValuesServer,

  // ── plugins ────────────────────────────────────────────────────────
  getPluginTiers,

  // ── widely-used legacy endpoints — audited in PR-R1.3 ───────────────
  getGearData,

  // Phase 25 PR-N — fetchNearbyLocations (OSM Overpass backend). Tightened
  // to a precise 5-tuple in PR-R1.3 (see schema above).
  fetchNearbyLocations
};

const ALLOWLIST = Object.keys(rpcSchemas);

module.exports = { rpcSchemas, ALLOWLIST };
