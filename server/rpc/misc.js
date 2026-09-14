'use strict';

/**
 * PR-A8 slice 7 — misc RPC domain handler.
 *
 * Consolidates the remaining small stubs + real bridges that previously
 * lived in server/server.js guarded blocks and the legacy VM-context
 * inventory. Every contract is transcribed verbatim:
 *
 *   - getGearData: MissionPlanner orchestration (real).
 *   - getLastMissionState / setMissionLockState / toggleMultipleItemsPacked:
 *     Phase 32/34 no-op success stubs (persisted:false — no canonical
 *     per-user mission-lock/packing state yet).
 *   - getInspirationData: Phase 32 no-op ({}) — the client's own fallback
 *     renders the card.
 *   - globalRenderInspirationCard: defensive HTML fallback.
 *   - getSheetUrl / searchUnsplash: no-op '' (URL-string consumers).
 *   - getImportProgress / importFromExcelFallback: Phase 32 no-op stubs.
 *   - getPluginTiers: mirrors the boot-time CONFIG export (Config.mjs).
 */

const MISC_METHODS = new Set([
  'getGearData',
  'getLastMissionState',
  'setMissionLockState',
  'toggleMultipleItemsPacked',
  'getInspirationData',
  'globalRenderInspirationCard',
  'getSheetUrl',
  'searchUnsplash',
  'getImportProgress',
  'importFromExcelFallback',
  'getPluginTiers',
]);

function createMiscHandler({ getContext, getDb, logger = console }) {
  if (typeof getContext !== 'function') {
    throw new Error('createMiscHandler requires getContext().');
  }

  const ctx = () => getContext() || {};

  // MissionPlanner orchestration — real.
  async function getGearData(params = {}) {
    try {
      const context = ctx();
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
      logger.warn('[misc] getGearData failed:', (e && e.message) || String(e));
      const context = ctx();
      return context.ErrorHandler && typeof context.ErrorHandler.format === 'function'
        ? context.ErrorHandler.format(e)
        : { error: (e && e.message) || 'Unknown error' };
    }
  }

  return {
    canHandle(method) {
      return MISC_METHODS.has(method);
    },

    async execute(method, args, _userId) {
      if (!MISC_METHODS.has(method)) {
        throw new Error(`Unsupported misc RPC method: ${method}`);
      }

      if (method === 'getGearData') {
        return getGearData(args[0]);
      }
      if (method === 'getLastMissionState') {
        if (!_userId) {
          return { params: { weatherMode: 'live' }, result: { weather: null, briefing: null } };
        }
        try {
          const db = getDb && getDb();
          if (!db) {
            return { params: { weatherMode: 'live' }, result: { weather: null, briefing: null } };
          }
          const doc = await db.collection('mission_states').findOne({ userId: _userId });
          if (doc && doc.state && typeof doc.state === 'object') {
            return doc.state;
          }
        } catch (e) {
          logger.warn('[misc] getLastMissionState read failed:', (e && e.message) || String(e));
        }
        return { params: { weatherMode: 'live' }, result: { weather: null, briefing: null } };
      }
      if (method === 'setMissionLockState') {
        const lockState = args[0];
        return {
          success: true,
          persisted: false,
          lockState,
          note: 'Phase 34 no-op stub (no canonical per-user mission-lock state yet)'
        };
      }
      if (method === 'toggleMultipleItemsPacked') {
        const [items, targetStateOrArray] = args;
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
      }
      if (method === 'getInspirationData') {
        return {};
      }
      if (method === 'globalRenderInspirationCard') {
        return '<div class="insp-loader"><div style="opacity:0.5;font-size:11px;text-align:center;line-height:1.4;padding:10px;">Could not generate idea card.<br>(Inspiration Card Server Stub)</div></div>';
      }
      if (method === 'getSheetUrl') {
        return '';
      }
      if (method === 'searchUnsplash') {
        return '';
      }
      if (method === 'getImportProgress') {
        return { done: true, percent: 100, error: null, note: 'Phase 32 no-op stub' };
      }
      if (method === 'importFromExcelFallback') {
        return { success: true, imported: 0, skipped: true, note: 'Phase 32 no-op stub' };
      }
      if (method === 'getPluginTiers') {
        const context = ctx();
        return (typeof context.getPluginTiers === 'function') ? context.getPluginTiers(...args) : [];
      }

      throw new Error(`Unsupported misc RPC method: ${method}`);
    },
  };
}

module.exports = {
  MISC_METHODS,
  createMiscHandler,
};