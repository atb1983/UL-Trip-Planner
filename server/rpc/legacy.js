'use strict';

/**
 * PR-R2.4 — legacy RPC domain handler.
 *
 * This boundary owns every allowlisted RPC method that is NOT claimed by a
 * domain handler under server/rpc/. Those methods still bridge through the
 * legacy VM-context/globalThis mirror (`context[method](...args)`), which
 * server.js populates during boot via safety-net stubs, ESM-migrated
 * service exports, and classic-script shims.
 *
 * The inventory below is the EXPLICIT, documented list of that bridge
 * surface. The /api/rpc transport may reach `context[method]` for a
 * method if and only if it is listed here; anything else fails closed
 * with `METHOD_NOT_REGISTERED`. This satisfies the PR-R2.4 acceptance
 * criterion that legacy context bridging is limited to an explicitly
 * documented handler inventory.
 *
 * Each entry records:
 *   - `owner`          — the boot mechanism that populates the context fn.
 *   - `removalTarget`  — what must replace it to retire the bridge.
 *   - `status`         — `'bridged'` when a context fn exists at boot,
 *                        `'missing'` when it is allowlisted but has no
 *                        server-side implementation yet (dispatching
 *                        yields METHOD_NOT_REGISTERED, as before).
 *
 * Methods marked `missing` are documented, not silently dropped: the
 * completeness gate (server/rpc/legacy.tests.js) asserts every allowlisted
 * method is claimed by exactly one handler, so a `missing` entry is a
 * deliberate, auditable gap rather than an accident.
 */

const LEGACY_RPC_INVENTORY = {
  // ── Journal / PDF / narrative bridges ──────────────────────────────
  generateSocialShareHtml: {
    owner: 'server.js JournalService delegate (Phase 32 bridge)',
    removalTarget: 'server/rpc/journal.js domain handler',
    status: 'bridged',
  },
  getAdventureNarrative: {
    owner: 'server.js JournalService delegate (Phase 32 bridge)',
    removalTarget: 'server/rpc/journal.js domain handler',
    status: 'bridged',
  },
  getShortAdventureNarrative: {
    owner: 'server.js JournalService delegate (Phase 32 bridge)',
    removalTarget: 'server/rpc/journal.js domain handler',
    status: 'bridged',
  },
  exportJournalOnlyPdf: {
    owner: 'server.js Phase 32 no-op stub',
    removalTarget: 'server/rpc/pdf.js domain handler or de-allowlist',
    status: 'bridged',
  },
  exportMissionPdf: {
    owner: 'server.js Phase 32 no-op stub',
    removalTarget: 'server/rpc/pdf.js domain handler or de-allowlist',
    status: 'bridged',
  },

  // ── Render/HTML bridges ────────────────────────────────────────────
  getAllGearHtml: {
    owner: 'server.js AllGearManager render bridge',
    removalTarget: 'server/rpc/gear-render.js domain handler',
    status: 'bridged',
  },
  getGearLogicHtml: {
    owner: 'server.js GearLogic render bridge',
    removalTarget: 'server/rpc/gear-logic.js render slice or de-allowlist',
    status: 'bridged',
  },
  globalRenderInspirationCard: {
    owner: 'server.js Phase 32 HTML fallback stub',
    removalTarget: 'server/rpc/inspiration.js domain handler or de-allowlist',
    status: 'bridged',
  },
  getInspirationData: {
    owner: 'server.js Phase 32 stub (Component_Inspiration-backed)',
    removalTarget: 'server/rpc/inspiration.js domain handler or de-allowlist',
    status: 'bridged',
  },

  // ── Gear library / repository bridges ──────────────────────────────
  getGearLibraryFull: {
    owner: 'server.js GearRepository bridge',
    removalTarget: 'server/rpc/gear-items.js read slice',
    status: 'bridged',
  },
  hasUserGearData: {
    owner: 'server.js GearRepository bridge',
    removalTarget: 'server/rpc/gear-items.js read slice',
    status: 'bridged',
  },
  getGearData: {
    owner: 'server.js MissionPlanner bridge',
    removalTarget: 'server/rpc/planning.js domain handler',
    status: 'bridged',
  },
  getCategoryValuesServer: {
    owner: 'server.js Phase 32 stub (returns [])',
    removalTarget: 'server/rpc/gear-items.js read slice or de-allowlist',
    status: 'bridged',
  },
  toggleMultipleItemsPacked: {
    owner: 'server.js Mongo-backed packed-state bridge',
    removalTarget: 'server/rpc/gear-items.js write slice',
    status: 'bridged',
  },
  importGearBatch: {
    owner: 'allowlisted, no server-side impl (client: gearClosetDialogs.mjs)',
    removalTarget: 'server/rpc/gear-items.js import slice or de-allowlist',
    status: 'missing',
  },
  importFullPackWizardLibrary: {
    owner: 'allowlisted, no server-side impl (client: gearClosetDialogs.mjs)',
    removalTarget: 'server/rpc/gear-items.js import slice or de-allowlist',
    status: 'missing',
  },

  // ── Favourite places (American spelling, repository-backed) ────────
  getFavoritePlaces: {
    owner: 'server.js FavoritePlacesRepository bridge',
    removalTarget: 'consolidate with server/rpc/favourites.js (favourite_places/favorite_places data migration)',
    status: 'bridged',
  },
  addFavoritePlaceEnriched: {
    owner: 'server.js FavoritePlacesRepository bridge',
    removalTarget: 'consolidate with server/rpc/favourites.js',
    status: 'bridged',
  },
  deleteFavoritePlace: {
    owner: 'server.js FavoritePlacesRepository bridge',
    removalTarget: 'consolidate with server/rpc/favourites.js',
    status: 'bridged',
  },
  updateFavoritePlace: {
    owner: 'server.js FavoritePlacesRepository bridge',
    removalTarget: 'consolidate with server/rpc/favourites.js',
    status: 'bridged',
  },
  updateFavoriteNote: {
    owner: 'allowlisted, no server-side impl found',
    removalTarget: 'server/rpc/favourites.js or de-allowlist',
    status: 'missing',
  },
  saveMultipleFavoritePlaces: {
    owner: 'server.js FavoritePlacesRepository bridge',
    removalTarget: 'consolidate with server/rpc/favourites.js',
    status: 'bridged',
  },

  // ── Mission state ──────────────────────────────────────────────────
  getLastMissionState: {
    owner: 'server.js MissionPlanner mission-state bridge',
    removalTarget: 'server/rpc/trip-state.js read slice',
    status: 'bridged',
  },
  setMissionLockState: {
    owner: 'server.js Phase 40 no-op stub',
    removalTarget: 'server/rpc/trip-state.js write slice or de-allowlist',
    status: 'bridged',
  },

  // ── Weather / astro bridges ────────────────────────────────────────
  getCurrentWeather: {
    owner: 'server.js WeatherService bridge',
    removalTarget: 'server/rpc/weather.js domain handler',
    status: 'bridged',
  },
  getWeatherForecast: {
    owner: 'server.js WeatherService bridge',
    removalTarget: 'server/rpc/weather.js domain handler',
    status: 'bridged',
  },
  getAstroEventsData: {
    owner: 'server.js AstroEventsService bridge',
    removalTarget: 'server/rpc/astro.js domain handler',
    status: 'bridged',
  },
  getLunarForecastData: {
    owner: 'allowlisted, no direct server impl (LunarPhasePresenter service exists)',
    removalTarget: 'server/rpc/astro.js domain handler or de-allowlist',
    status: 'missing',
  },
  showAstroEventsDialog: {
    owner: 'server.js render bridge (dialog HTML)',
    removalTarget: 'client-side modal or server/rpc/astro.js',
    status: 'bridged',
  },
  showLunarPhaseDialog: {
    owner: 'server.js render bridge (dialog HTML)',
    removalTarget: 'client-side modal or server/rpc/astro.js',
    status: 'bridged',
  },
  addAstroEventToCalendar: {
    owner: 'allowlisted, no server-side impl (client: TripMainView.html)',
    removalTarget: 'server/rpc/astro.js or de-allowlist',
    status: 'missing',
  },

  // ── Location / geo bridges ─────────────────────────────────────────
  reverseGeocode: {
    owner: 'server.js external-geocoder bridge',
    removalTarget: 'server/rpc/location.js domain handler',
    status: 'bridged',
  },
  validateLocation: {
    owner: 'server.js location-validation bridge',
    removalTarget: 'server/rpc/location.js domain handler',
    status: 'bridged',
  },
  fetchNearbyLocations: {
    owner: 'server.js Overpass bridge (overpass-discovery.mjs eager load)',
    removalTarget: 'server/rpc/location.js domain handler',
    status: 'bridged',
  },
  getIpLocation: {
    owner: 'allowlisted, no server-side impl (client: LocationCoordinator)',
    removalTarget: 'server/rpc/location.js or de-allowlist',
    status: 'missing',
  },
  getEnrichedRecentLocations: {
    owner: 'allowlisted, no server-side impl (client: RecentLocations.html)',
    removalTarget: 'server/rpc/location.js or de-allowlist',
    status: 'missing',
  },
  deleteRecentLocation: {
    owner: 'allowlisted, no server-side impl (client: RecentLocations.html)',
    removalTarget: 'server/rpc/location.js or de-allowlist',
    status: 'missing',
  },

  // ── Misc stubs / exports ───────────────────────────────────────────
  getPluginTiers: {
    owner: 'server.js Config.mjs export mirror',
    removalTarget: 'server/rpc/config.js domain handler or de-allowlist',
    status: 'bridged',
  },
  getSheetUrl: {
    owner: 'server.js Phase 32 stub (returns \'\')',
    removalTarget: 'de-allowlist or server/rpc/config.js',
    status: 'bridged',
  },
  getUserProfileStats: {
    owner: 'server.js user-stats bridge (UserStatsRepository)',
    removalTarget: 'server/rpc/user.js domain handler',
    status: 'bridged',
  },
  globalOpenBucketListModal: {
    owner: 'server.js render bridge (bucket-list dialog)',
    removalTarget: 'client-side modal or server/rpc/favourites.js',
    status: 'bridged',
  },
  getImportProgress: {
    owner: 'server.js Phase 32 no-op stub',
    removalTarget: 'server/rpc/import.js or de-allowlist',
    status: 'bridged',
  },
  importFromExcelFallback: {
    owner: 'server.js Phase 32 no-op stub',
    removalTarget: 'server/rpc/import.js or de-allowlist',
    status: 'bridged',
  },
  invalidateGearCache: {
    owner: 'server.js GearRepository cache-invalidation bridge',
    removalTarget: 'server/rpc/gear-items.js slice',
    status: 'bridged',
  },
  searchUnsplash: {
    owner: 'server.js Phase 32 stub (returns \'\')',
    removalTarget: 'server/rpc/unsplash.js or de-allowlist',
    status: 'bridged',
  },
};

const LEGACY_RPC_METHODS = new Set(Object.keys(LEGACY_RPC_INVENTORY));

function createLegacyHandler({ getContext }) {
  if (typeof getContext !== 'function') throw new Error('createLegacyHandler requires getContext().');

  return {
    canHandle(method) {
      return LEGACY_RPC_METHODS.has(method);
    },

    /**
     * Dispatch a documented legacy method through the VM-context bridge.
     *
     * `userId` is accepted for interface parity with the domain handlers
     * but intentionally unused: legacy methods resolve the current user
     * through the per-request context bridge (globalThis.currentUser /
     * the AsyncLocalStorage store) that the /api/rpc transport installs.
     */
    async execute(method, args, _userId) {
      if (!LEGACY_RPC_METHODS.has(method)) {
        throw Object.assign(
          new Error(`Legacy RPC method '${method}' is not in the documented inventory`),
          { code: 'METHOD_NOT_REGISTERED' }
        );
      }
      const fn = getContext()[method];
      if (typeof fn !== 'function') {
        throw Object.assign(
          new Error(`RPC Method '${method}' not available on the server runtime`),
          { code: 'METHOD_NOT_REGISTERED' }
        );
      }
      return fn(...args);
    },
  };
}

module.exports = {
  LEGACY_RPC_INVENTORY,
  LEGACY_RPC_METHODS,
  createLegacyHandler,
};
