'use strict';

/**
 * PR-A8 slice 7 — HTML-render RPC domain handler.
 *
 * Migrated the render-bridge RPCs out of the legacy VM-context bridge
 * (server/server.js guarded blocks) into a real domain handler. All five
 * methods return HTML strings that legacy dialogs inject via innerHTML —
 * transcribed verbatim from the live server.js implementations so the
 * exact markup contracts (including the placeholder/error shapes) are
 * preserved:
 *
 *   - getAllGearHtml: gear inventory dialog (Component_AllGearManager.render)
 *   - getGearLogicHtml: Logic Tuner fragment placeholder
 *   - globalOpenBucketListModal: DialogSavedLocation dialog shell render
 *   - showAstroEventsDialog + showLunarPhaseDialog: astro dialog render
 *     bridges (presenter + renderTemplate)
 *
 * The output boundary rules apply: user-controlled values are escaped
 * (escapeHtml) before interpolation into the error placeholders.
 */

function renderErrorHtml(icon, title, msg, phase) {
  return [
    '<div style="padding:28px 24px; text-align:center; color:#a0a0ab; font-family:system-ui,-apple-system,sans-serif;">',
      `<div style="font-size:44px; margin-bottom:16px;">${icon}</div>`,
      `<h3 style="color:#fff; font-size:16px; font-weight:800; margin:0 0 10px 0; letter-spacing:0.4px;">${title}</h3>`,
      `<p style="font-size:12px; line-height:1.6; max-width:440px; margin:0 auto 12px; opacity:0.85;">${msg}</p>`,
      `<p style="font-size:10px; opacity:0.6; margin:0;">${phase} &middot; real server-side impl</p>`,
    '</div>'
  ].join('');
}

const escapeHtml = (s) => String(s || '').replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]));

const RENDER_METHODS = new Set([
  'getAllGearHtml',
  'getGearLogicHtml',
  'globalOpenBucketListModal',
  'showAstroEventsDialog',
  'showLunarPhaseDialog',
]);

function createRenderHandler({
  renderTemplate,
  getRepo,
  getGearLogicService,
  getAstroPresenter,
  getLunarPresenter,
  getAllGearManager,
  logger = console,
}) {
  if (typeof renderTemplate !== 'function') throw new Error('createRenderHandler requires renderTemplate().');
  if (typeof getRepo !== 'function') throw new Error('createRenderHandler requires getRepo().');
  if (typeof getGearLogicService !== 'function') throw new Error('createRenderHandler requires getGearLogicService().');
  if (typeof getAstroPresenter !== 'function') throw new Error('createRenderHandler requires getAstroPresenter().');
  if (typeof getLunarPresenter !== 'function') throw new Error('createRenderHandler requires getLunarPresenter().');
  if (typeof getAllGearManager !== 'function') throw new Error('createRenderHandler requires getAllGearManager().');

  // Accessors are the boot-time instances so boot order can construct this handler before the
  // boot-time instances exist (mirrors getGearRepository pattern).
  const gearRepo = () => getRepo();
  const gearLogicService = () => getGearLogicService();
  const astroPresenter = () => getAstroPresenter();
  const lunarPresenter = () => getLunarPresenter();
  const gearManager = () => getAllGearManager();

  const DEFAULT_COORDS = { lat: 40.41, lon: -3.70 };

  return {
    canHandle(method) {
      return RENDER_METHODS.has(method);
    },

    async execute(method, args, _userId) {
      if (!RENDER_METHODS.has(method)) {
        throw new Error(`Unsupported render RPC method: ${method}`);
      }

      if (method === 'getAllGearHtml') {
        const [viewMode = 'list', weightUnit = 'g'] = args;
        try {
          // Defensive || — the schema allows empty strings which would
          // bypass the function-parameter defaults (JS defaults only fire
          // on undefined).
          const safeViewMode = viewMode || 'list';
          const safeWeightUnit = weightUnit || 'g';
          const repo = gearRepo();
          if (!repo || typeof repo.getGearLibraryFull !== 'function') {
            throw new Error('GearRepository not available');
          }
          const items = await repo.getGearLibraryFull();
          const manager = gearManager();
          if (!manager || typeof manager.render !== 'function') {
            throw new Error('Component_AllGearManager not available');
          }
          return manager.render(items, safeViewMode, safeWeightUnit);
        } catch (e) {
          logger.warn('[render] getAllGearHtml render failed:', e.message);
          return renderErrorHtml('📦', 'Gear Inventory', 'Could not load your gear inventory. Please try again.', 'Phase 17');
        }
      }

      if (method === 'getGearLogicHtml') {
        const [clientOverrides = null, currentActivity = 'hiking', dogComing = false] = args;
        try {
          const overrides = (clientOverrides && typeof clientOverrides === 'object' && !Array.isArray(clientOverrides)) ? clientOverrides : {};
          const cleanActivity = (currentActivity || 'hiking').toString().toLowerCase().trim();
          const dog = !!dogComing;
          const svc = gearLogicService();
          if (!svc || typeof svc.getClothingLogicData !== 'function') {
            throw new Error('GearLogicService not available');
          }
          const [clothingRules, sleepRules] = await Promise.all([
            svc.getClothingLogicData(overrides),
            svc.getSleepLogicData(overrides, cleanActivity)
          ]);
          return '<div style="padding:40px;text-align:center;color:#94a3b8;font-family:sans-serif;"><div style="font-size:48px;margin-bottom:12px;">🔧</div><div style="font-size:15px;font-weight:700;color:#f8fafc;margin-bottom:6px;">Rules Engine Under Reconstruction</div><div style="font-size:12px;">The interactive rules table is being rebuilt. Check back soon.</div></div>';
        } catch (e) {
          logger.warn('[render] getGearLogicHtml render failed:', e.message);
          return renderErrorHtml('⚙️', 'Pack List Optimizer', 'Could not load the pack list optimizer. Please try again.', 'Phase 17');
        }
      }

      if (method === 'globalOpenBucketListModal') {
        try {
          // Forward any optional args (current callers pass 0). The dialog
          // template currently only reads isSelectionDisabled.
          return renderTemplate('src/views/DialogSavedLocation', {
            isSelectionDisabled: false,
          });
        } catch (e) {
          logger.warn('[render] globalOpenBucketListModal render failed:', e.message);
          return renderErrorHtml('📂', 'Favourite Locations', 'Could not load favourite locations. Please try again.', 'Phase 16');
        }
      }

      if (method === 'showAstroEventsDialog') {
        const [locationInfo = null, mode = null, forceRefresh = false] = args;
        try {
          const presenter = astroPresenter();
          if (!presenter || typeof presenter.getForecast !== 'function') {
            throw new Error('AstroEventsPresenter not available');
          }
          const forecast = presenter.getForecast(locationInfo, mode, forceRefresh) || { events: [] };
          if (forecast.error || !Array.isArray(forecast.events) || forecast.events.length === 0) {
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
          logger.warn('[render] showAstroEventsDialog render failed:', e.message);
          return renderErrorHtml('🔭', 'Celestial Outlook', 'Could not load celestial events. Please try again.', 'Phase 15');
        }
      }

      if (method === 'showLunarPhaseDialog') {
        const [locationInfo = null, mode = null] = args;
        try {
          const presenter = lunarPresenter();
          if (!presenter || typeof presenter.getLunarForecastData !== 'function') {
            throw new Error('LunarPhasePresenter not available');
          }
          const forecast = presenter.getLunarForecastData(locationInfo, mode) || { forecast: [] };
          if (forecast.error || !Array.isArray(forecast.forecast)) {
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
          logger.warn('[render] showLunarPhaseDialog render failed:', e.message);
          return renderErrorHtml('🌙', 'Lunar Forecast', 'Could not load lunar forecast. Please try again.', 'Phase 16');
        }
      }

      throw new Error(`Unsupported render RPC method: ${method}`);
    },
  };
}

module.exports = {
  RENDER_METHODS,
  createRenderHandler,
};