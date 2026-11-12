/**
 * userPreferencesStore.js — P7.4 PR-N
 * =====================================
 *
 * Pure preferences data layer extracted from Component_Preferences.html.
 * Zero DOM access. Zero window.* reads. All external dependencies are
 * injected at construction time so the store is fully testable.
 *
 * Conventions (per ARCHITECTURE.md §10.1 cardinal rule):
 *   - No DOM (no document.*, no querySelector, no getElementById)
 *   - No window.* reads (everything flows through injected refs)
 *   - No top-level mutation (returns a frozen API object)
 *   - Attaches to window via factory function (GAS include-pipeline)
 *
 * Injected refs:
 *   - storage     → localStorage-compatible backend (default: localStorage)
 *   - getUserTier → () => 'basic' | 'pro' (default: always 'basic')
 *   - agmStorage  → Storage.agm or null for weight-unit reads
 */

(function () {
  'use strict';

  /**
   * @param {Object} [opts]
   * @param {Object} [opts.storage]     — localStorage-compatible getItem/setItem/removeItem
   * @param {Function} [opts.getUserTier] — () => 'basic' | 'pro'
   * @param {Object} [opts.agmStorage]  — Storage.agm proxy (getWeightUnit/setWeightUnit)
   * @returns {Object} frozen preferences store API
   */
  var _root = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this);
  _root.createUserPreferencesStore = function (opts) {
    opts = opts || {};
    var storage = opts.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    var getUserTier = opts.getUserTier || function () { return 'basic'; };
    var agmStorage = opts.agmStorage || null;

    // ── helpers ──────────────────────────────────────────────────────────

    function _getItem(key) {
      if (!storage) return null;
      try { return storage.getItem(key); } catch (_) { return null; }
    }

    function _setItem(key, value) {
      if (!storage) return;
      try { storage.setItem(key, String(value)); } catch (_) { /* quota exceeded — no-op */ }
    }

    function _removeItem(key) {
      if (!storage) return;
      try { storage.removeItem(key); } catch (_) {}
    }

    function _getJSON(key, fallback) {
      var raw = _getItem(key);
      if (raw === null || raw === undefined) return fallback;
      try { return JSON.parse(raw); } catch (_) { return raw; }
    }

    function _setJSON(key, value) {
      if (!storage) return;
      try { storage.setItem(key, JSON.stringify(value)); } catch (_) {}
    }

    // ── server sync helper ───────────────────────────────────────────────
    var fetchFn = opts.fetch || (typeof fetch === 'function' ? fetch : null);
    function _syncServer(payload) {
      if (typeof fetchFn === 'function') {
        try {
          fetchFn('/api/auth/preferences', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ preferences: payload })
          }).catch(function () {});
        } catch (_) {}
      }
    }

    // ── unit (weight) ────────────────────────────────────────────────────

    /** @returns {'g' | 'oz'} */
    function getUnit() {
      if (agmStorage && typeof agmStorage.getWeightUnit === 'function') {
        var raw = agmStorage.getWeightUnit();
        if (raw) return raw;
      }
      var legacy = _getItem('pref_unit');
      return legacy === 'oz' ? 'oz' : 'g';
    }

    /** @param {'g' | 'oz'} unit */
    function setUnit(unit) {
      if (agmStorage && typeof agmStorage.setWeightUnit === 'function') {
        agmStorage.setWeightUnit(unit);
      }
      _setItem('pref_unit', unit);
      _syncServer({ pref_unit: unit });
    }

    // ── locale ───────────────────────────────────────────────────────────

    /** @returns {'en' | 'es'} */
    function getLocale() {
      var saved = _getItem('td_locale');
      return (saved === 'es') ? 'es' : 'en';
    }

    /** @param {'en' | 'es'} locale */
    function setLocale(locale) {
      var safeLocale = locale === 'es' ? 'es' : 'en';
      _setItem('td_locale', safeLocale);
      _syncServer({ td_locale: safeLocale });
    }

    // ── activities ───────────────────────────────────────────────────────

    /**
     * Returns the set of enabled activity labels.
     * @param {Array<{label: string}>} [allActivities] — the UNIFIED_ACTIVITIES catalog
     * @returns {Array<string>} enabled activity labels
     */
    function getEnabledActivities(allActivities) {
      var list = allActivities || [];
      var enabled = [];
      for (var i = 0; i < list.length; i++) {
        var label = list[i].label;
        if (_getItem('activity_' + label) !== 'false') enabled.push(label);
      }
      return enabled;
    }

    /**
     * @param {string} label — activity label
     * @param {boolean} enabled
     */
    function setActivity(label, enabled) {
      var val = enabled ? 'true' : 'false';
      _setItem('activity_' + label, val);
      var p = {};
      p['activity_' + label] = val;
      _syncServer(p);
    }

    /**
     * Activities are a core feature, not a tiered plugin: the activity panel is
     * always available. Kept as a named seam for callers that still ask.
     * @returns {boolean}
     */
    function isActivityPluginEnabled() {
      return true;
    }

    // ── notification prefs ───────────────────────────────────────────────

    /** @returns {{ notificationsEnabled: boolean, celestialNearby: boolean, weatherAdvisory: boolean, savedDayWindow: boolean }} */
    function getNotificationPrefs() {
      var defaults = {
        notificationsEnabled: true,
        celestialNearby: true,
        weatherAdvisory: true,
        savedDayWindow: true
      };
      return _getJSON('pref_notifications', defaults);
    }

    /** @param {string} key @param {boolean} value */
    function setNotificationPref(key, value) {
      var prefs = getNotificationPrefs();
      prefs[key] = !!value;
      _setJSON('pref_notifications', prefs);
      _syncServer({ pref_notifications: prefs });
    }

    // ── plugin state ─────────────────────────────────────────────────────

    /** @param {string} pluginId @returns {boolean} */
    function getPluginState(pluginId) {
      return _getItem('plugin_' + pluginId) !== 'false';
    }

    /** @param {string} pluginId @param {boolean} enabled */
    function setPluginState(pluginId, enabled) {
      var val = enabled ? 'true' : 'false';
      _setItem('plugin_' + pluginId, val);
      var p = {};
      p['plugin_' + pluginId] = val;
      _syncServer(p);
    }

    // ── inspiration sources ──────────────────────────────────────────────

    /** @param {string} key @returns {boolean} */
    function getInspirationSource(key) {
      return _getItem('insp_' + key) !== 'false';
    }

    /** @param {string} key @param {boolean} enabled */
    function setInspirationSource(key, enabled) {
      var val = enabled ? 'true' : 'false';
      _setItem('insp_' + key, val);
      var p = {};
      p['insp_' + key] = val;
      _syncServer(p);
    }

    // ── user tier ────────────────────────────────────────────────────────

    /** @returns {boolean} */
    function isUserPro() {
      try { return getUserTier() === 'pro'; } catch (_) { return false; }
    }

    // ── API key validation (pure) ────────────────────────────────────────

    /**
     * Validates an API key against vendor rules.
     * @param {{ keyName: string, validation: { minLength: number, pattern?: RegExp } }} info
     * @param {string} rawValue
     * @returns {{ ok: boolean, reason: 'empty' | 'tooShort' | 'invalidChars' | null }}
     */
    function validateApiKey(info, rawValue) {
      var trimmed = (rawValue || '').trim();
      if (!trimmed) return { ok: false, reason: 'empty' };
      var v = info.validation;
      if (!v) return { ok: true, reason: null };
      if (trimmed.length < v.minLength) return { ok: false, reason: 'tooShort' };
      if (v.pattern && !v.pattern.test(trimmed)) return { ok: false, reason: 'invalidChars' };
      return { ok: true, reason: null };
    }

    /**
     * Returns a user-facing validation message + tone.
     * @param {{ validation: { minLength: number, formatLabel?: string } }} info
     * @param {string} value
     * @returns {{ tone: 'neutral' | 'ok' | 'warn' | 'error', text: string }}
     */
    function validationMessage(info, value, hasKey) {
      var trimmed = (value || '').trim();
      if (!trimmed) return hasKey
        ? { tone: 'ok', text: '\u2713 Key saved' }
        : { tone: 'neutral', text: 'Awaiting key' };
      var result = validateApiKey(info, trimmed);
      if (result.ok) return { tone: 'ok', text: '\u2713 Looks good \u2014 ' + trimmed.length + ' chars' };
      if (result.reason === 'tooShort') {
        var v = info.validation;
        return { tone: 'warn', text: '\u26A0\uFE0F Too short (need at least ' + (v ? v.minLength : 1) + ' characters)' };
      }
      if (result.reason === 'invalidChars') {
        var fl = (info.validation && info.validation.formatLabel) || 'valid characters';
        return { tone: 'error', text: '\u26A0\uFE0F Invalid characters \u2014 ' + fl };
      }
      return { tone: 'neutral', text: '' };
    }

    // ── history / preferences defaults ───────────────────────────────────

    /** @returns {boolean} */
    function isHistoryEnabled() {
      return getPluginState('history');
    }

    // ── frozen API ───────────────────────────────────────────────────────

    return Object.freeze({
      // unit
      getUnit: getUnit,
      setUnit: setUnit,
      // locale
      getLocale: getLocale,
      setLocale: setLocale,
      // activities
      getEnabledActivities: getEnabledActivities,
      setActivity: setActivity,
      isActivityPluginEnabled: isActivityPluginEnabled,
      // notifications
      getNotificationPrefs: getNotificationPrefs,
      setNotificationPref: setNotificationPref,
      // plugins
      getPluginState: getPluginState,
      setPluginState: setPluginState,
      // inspiration
      getInspirationSource: getInspirationSource,
      setInspirationSource: setInspirationSource,
      // user tier
      isUserPro: isUserPro,
      // API key validation
      validateApiKey: validateApiKey,
      validationMessage: validationMessage,
      // history
      isHistoryEnabled: isHistoryEnabled
    });
  };

})();
