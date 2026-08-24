'use strict';

/**
 * Legacy compatibility stubs for GAS namespace and global functions.
 * These are registered on `context`/`globalThis` during boot so that
 * classic scripts running in the VM context can access them as bare identifiers.
 *
 * Extracted from server.js to keep the entrypoint thin.
 */

import { logOperationalEvent } from '../operational-log.js';

/**
 * Create all legacy compatibility stubs.
 *
 * @param {Object} deps - Dependencies injected at boot time
 * @param {Function} deps.renderTemplate - Template renderer
 * @param {Object} deps.context - The boot-time context object
 * @param {Object} deps.bootLog - Boot logging function
 * @param {Object} deps.externalFetch - Unified external HTTP transport
 * @returns {Object} Map of stubName -> implementation
 */
export function createCompatStubs({ renderTemplate, context, bootLog, externalFetch }) {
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

  const PropertiesService = {
    getScriptProperties: () => ({
      getProperty: () => null,
      setProperty: () => {},
      deleteProperty: () => {}
    }),
    getUserProperties: () => ({
      getProperty: () => null,
      setProperty: () => {},
      deleteProperty: () => {}
    })
  };

  const CacheService = {
    getScriptCache: () => ({
      get: () => null,
      put: () => {},
      remove: () => {}
    })
  };

  const UrlFetchApp = {
    fetch: async (url, options = {}) => {
      const response = await externalFetch(url, options);
      return {
        getContentText: async () => response.text(),
        getResponseCode: () => response.status,
        getHeaders: () => Object.fromEntries(response.headers.entries()),
        getBlob: async () => ({ getBytes: async () => new Uint8Array(await response.arrayBuffer()) })
      };
    }
  };

  const Utilities = {
    base64Encode: (str) => Buffer.from(str, 'utf8').toString('base64'),
    base64Decode: (str) => Buffer.from(str, 'base64').toString('utf8'),
    computeHmacSha256Signature: (value, key) => {
      const crypto = require('crypto');
      return crypto.createHmac('sha256', key).update(value).digest('hex');
    },
    formatDate: (date, format, timezone) => {
      // Simplified - would need proper implementation for production
      return new Date(date).toISOString();
    },
    newBlob: (data, contentType, name) => ({
      getBytes: () => Buffer.from(data),
      getContentType: () => contentType,
      getName: () => name,
      setContentType: () => {},
      setName: () => {}
    })
  };

  // ── CommonUtils / ErrorHandler (used by classic scripts) ──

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

  // ── GLOBAL_* client-side helpers (used by server-side .mjs files) ──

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

  const globalEnrichLocationMetadata = (name) => ({ name: name || '' });

  const globalRenderWeatherIconForPlan = (weatherData, startDate = '0', size = '36px', extraStyles = '', extraClasses = '') => {
    const condition = (typeof weatherData === 'string')
      ? weatherData
      : (weatherData?.weather?.current?.condition || weatherData?.current?.condition || 'Clear');
    const isNight = (typeof weatherData === 'object' && weatherData)
      ? (weatherData?.weather?.isNight ?? weatherData?.isNight ?? false)
      : false;
    const emoji = globalGetWeatherEmoji(condition, !!isNight, null);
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

  // include() helper for template scriptlets
  const include = (name) => {
    if (typeof name !== 'string' || name.length === 0) return '';
    const fs = require('fs');
    const candidates = [
      'public/' + name + '.html',
      'public/' + name,
      name + '.html',
      name
    ];
    for (let i = 0; i < candidates.length; i++) {
      const p = candidates[i];
      try {
        if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8');
      } catch (_) { /* fall through */ }
    }
    return `<!-- include(${name}) -->`;
  };

  // ── ServiceRegistry stub (minimal, for classic scripts) ──

  const createServiceRegistry = (contextRef) => ({
    getGearRepository: () => contextRef.GearRepositoryInstance,
    getMissionPlanner: (_opts) => contextRef.MissionPlanner || { _getEstimatedWeight: (_name, _estimates) => ({ weight: 0 }) },
    getWeatherService: () => {
      if (!contextRef._weatherServiceInstance) {
        const Provider = contextRef.OpenWeatherMapProvider || contextRef.MockWeatherProvider;
        contextRef._weatherServiceInstance = new contextRef.WeatherService(new Provider());
      }
      return contextRef._weatherServiceInstance;
    },
    getAstroEventsService: () => contextRef.AstroEventsService || { fetchEvents: () => ({ events: [] }) }
  });

  return {
    // GAS namespace
    HtmlService,
    ScriptApp,
    PackingService,
    PropertiesService,
    CacheService,
    UrlFetchApp,
    Utilities,
    // Common utilities
    CommonUtils,
    ErrorHandler,
    // GLOBAL_* helpers
    globalGetWeatherEmoji,
    globalEnrichLocationMetadata,
    globalRenderWeatherIconForPlan,
    globalWeatherTooltip,
    // Template helper
    include,
    // ServiceRegistry factory
    createServiceRegistry,
  };
}

/**
 * Register all compatibility stubs on the given target object (context or globalThis).
 * This is a convenience function for boot-time registration.
 *
 * @param {Object} target - The object to register stubs on (context or globalThis)
 * @param {Object} stubs - The stubs object returned by createCompatStubs()
 */
export function registerCompatStubs(target, stubs) {
  for (const [key, value] of Object.entries(stubs)) {
    if (typeof target[key] === 'undefined') {
      target[key] = value;
    }
  }
}