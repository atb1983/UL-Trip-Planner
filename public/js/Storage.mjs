/**
 * public/js/Storage.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 25 PR-B foundation: central localStorage API for the app.
 *
 * Before: 993 raw `localStorage.{getItem,setItem,removeItem}` calls
 * scattered across 20+ HTML files. Key names like `trip_dialed_gear_*
 * and `agm-*` lived as bare strings in call sites — any key rename
 * meant a tedious grep-and-replace sweep with no type-checks.
 *
 * After:  one ESM module + one global `window.Storage` object that
 * every consumer routes through. Each key has a registration entry
 * in `storage-keys.mjs` declaring its full-name, type (boolean /
 * string / json), default value, and optional lazy-migration function.
 * Per-namespace shorthands (`Storage.gear`, `Storage.flags`,
 * `Storage.agm`) cover the call sites that already spoke in that
 * domain vocabulary.
 *
 * Design choices:
 * 1. **Sync, no Promise wrapping**: every existing inline-script caller
 *    reads sync, so the API stays sync. IndexedDB upgrades (if ever
 *    needed) are out of scope.
 * 2. **Per-key type declaration** in the registry — drives JSON.parse
 *    for `json` keys, forced `'true'`/`'false'` strings for `boolean`,
 *    and raw strings for `string`. Failed parse falls back to the
 *    declared default + console.warn (so corrupt caches never crash
 *    the app).
 * 3. **Lazy migration**: each key may declare a `migration(localStorage)`
 *    hook that fires once on first read of the new key, copying the
 *    legacy key's value forward (and optionally deleting the old one).
 *    Cold-cost on first read per session, then dormant.
 * 4. **No silent dropping**: every write goes through `Storage.set` so
 *    the key name + value pair is validated against the registry; raw
 *    `localStorage.setItem(key, val)` from a consumer is a code smell.
 *    PR-C (rollout) should add a lint rule banning bare
 *    `localStorage.{getItem,setItem,removeItem}` outside this file.
 *
 * Usage:
 *   import { Storage } from '/js/Storage.mjs';
 *   Storage.flags.markSeenWelcome();
 *   const overrides = Storage.gear.getLogicOverrides();
 *
 * Inline-script callers:
 *   window.Storage.gear.getLogicOverrides();
 *   window.Storage.agm.setNonStickyHeaders(true);
 */
import { KEYS } from './storage-keys.mjs';

function rawLs() {
  // Defensive: SSR contexts (e.g. when the same module is pulled into
  // a Node test harness) get a noop shim so writes don't throw.
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch (_) {}
  return null;
}

function safeParse(value, keyName, defaultValue) {
  if (value == null) return defaultValue;
  try {
    const parsed = JSON.parse(value);
    return parsed == null ? defaultValue : parsed;
  } catch (e) {
    // Don't let a half-written cache from a prior crash brick the app.
    // Falling back to the declared default matches what every call
    // site used to do ad-hoc with `|| fallback` patterns — we're
    // just centralising the practice.
    console.warn(`[Storage] parse failed for "${keyName}"; using default. (${e.message})`);
    return defaultValue;
  }
}

function get(keyName) {
  const entry = KEYS[keyName];
  if (!entry) {
    if (typeof console !== 'undefined') console.warn(`[Storage] unknown key "${keyName}" — refusing read.`);
    return undefined;
  }
  const ls = rawLs();
  if (!ls) return entry.defaultValue;

  // Migration runs once per session, lazily on first read. Writes the
  // new key + removes the old one (so the next page load sees a
  // clean post-migration cache).
  if (entry.migration && ls.getItem(entry.fullName) == null) {
    try {
      const migrated = entry.migration(ls);
      if (migrated !== undefined && migrated !== null) {
        const serialized = entry.type === 'string' ? String(migrated)
                         : entry.type === 'boolean' ? (migrated ? 'true' : 'false')
                         : JSON.stringify(migrated);
        ls.setItem(entry.fullName, serialized);
        if (entry.migration.removeAfter) {
          ls.removeItem(entry.migration.removeAfter);
        }
      }
    } catch (e) {
      // Migration crashed mid-write. Reading entry.fullName would return null
      // and silently DROP the legacy data — fall back to the legacy key
      // directly, since it's the actual source of truth on disk.
      if (typeof console !== 'undefined') {
        const legacyHint = entry.migration && entry.migration.removeAfter
          ? entry.migration.removeAfter
          : 'unknown';
        console.warn(`[Storage] migration for "${keyName}" threw; preserving legacy data (legacy="${legacyHint}"). (${e.message})`);
        if (typeof console.trace === 'function') console.trace();
      }
      if (entry.migration && entry.migration.removeAfter) {
        const legacyRaw = ls.getItem(entry.migration.removeAfter);
        if (legacyRaw != null) {
          return safeParse(legacyRaw, entry.migration.removeAfter, entry.defaultValue);
        }
      }
      // No legacy declared OR the legacy key is gone too — fall through to
      // the fresh read below which returns null/default.
    }
  }

  const raw = ls.getItem(entry.fullName);
  if (raw == null) return entry.defaultValue;

  if (entry.type === 'boolean') return raw === 'true';
  if (entry.type === 'string') return raw;
  return safeParse(raw, entry.fullName, entry.defaultValue);
}

function set(keyName, value) {
  const entry = KEYS[keyName];
  if (!entry) {
    if (typeof console !== 'undefined') console.warn(`[Storage] unknown key "${keyName}" — refusing write.`);
    return false;
  }
  const ls = rawLs();
  if (!ls) return false;

  let serialized;
  if (entry.type === 'boolean') serialized = String(!!value);
  else if (entry.type === 'string') serialized = value == null ? '' : String(value);
  else serialized = JSON.stringify(value == null ? entry.defaultValue : value);

  try {
    ls.setItem(entry.fullName, serialized);
    return true;
  } catch (e) {
    console.warn(`[Storage] write failed for "${entry.fullName}": ${e.message}`);
    return false;
  }
}

function remove(keyName) {
  const entry = KEYS[keyName];
  if (!entry) return false;
  const ls = rawLs();
  if (!ls) return false;
  ls.removeItem(entry.fullName);
  return true;
}

function has(keyName) {
  const entry = KEYS[keyName];
  if (!entry) return false;
  const ls = rawLs();
  if (!ls) return false;
  return ls.getItem(entry.fullName) != null;
}

// Force-run migration for a key (useful at boot for one-shot rename
// migrations where you want the migration to fire even on cache hits —
// match the Storage.gear.refreshLibraryVersion() use case from
// Component_LogicTuner.html).
function migrate(keyName) {
  const entry = KEYS[keyName];
  if (!entry || !entry.migration) return;
  const ls = rawLs();
  if (!ls) return;
  try {
    const migrated = entry.migration(ls);
    if (migrated !== undefined && migrated !== null) {
      const serialized = entry.type === 'string' ? String(migrated)
                       : entry.type === 'boolean' ? (migrated ? 'true' : 'false')
                       : JSON.stringify(migrated);
      ls.setItem(entry.fullName, serialized);
      if (entry.migration.removeAfter) ls.removeItem(entry.migration.removeAfter);
    }
  } catch (e) {
    console.warn(`[Storage] migrate("${keyName}") threw: ${e.message}`);
  }
}

// Namespaces — the README-of-this-module for the most-frequently-migrated
// call sites. Names NOT listed here are still addressable via
// `Storage.get/set('fullKeyName')` — the namespaces are pure sugar.
function gearNs() {
  return {
    getLibraryVersion: () => get('gearLibraryVersion'),
    setLibraryVersion: (v) => set('gearLibraryVersion', v),
    getLogicOverrides: () => get('gearLogicOverrides'),
    setLogicOverrides: (v) => set('gearLogicOverrides', v),
    deleteLogicOverride: (key) => {
      const ov = get('gearLogicOverrides') || {};
      if (Object.prototype.hasOwnProperty.call(ov, key)) {
        delete ov[key];
        set('gearLogicOverrides', ov);
      }
    },
    
    // Returns the raw storage entry by full key for migration shims
    // that need to inspect the incoming value before normalising
    // (e.g. <vg|r3> JSON shape variants). Use with care.
    rawGet: (fullName) => { const ls = rawLs(); return ls ? ls.getItem(fullName) : null; },
  };
}

function flagsNs() {
  return {
    hasSeenWelcome: () => get('welcome'),
    markSeenWelcome: () => set('welcome', true),
  };
}

function agmNs() {
  return {
    getWeightUnit: () => get('agmWeightUnit'),
    setWeightUnit: (v) => set('agmWeightUnit', v),
    nonStickyHeaders: () => get('agmNonStickyHeaders'),
    setNonStickyHeaders: (v) => set('agmNonStickyHeaders', v),
    hasDismissedInfoBanner: () => get('agmHideInfoBanner'),
    dismissInfoBanner: () => set('agmHideInfoBanner', true),
    getFilter: (name) => get(`agmFilter_${name}`),
    setFilter: (name, v) => set(`agmFilter_${name}`, v),
    getSettingsPanelOpen: () => get('agmSettingsPanelOpen'),
    setSettingsPanelOpen: (v) => set('agmSettingsPanelOpen', v),
  };
}

function glmNs() {
  return {
    getFilter: (name) => get(`glmFilter_${name}`),
    setFilter: (name, v) => set(`glmFilter_${name}`, v),
    getTableFontSize: () => get('glmTableFontSize'),
    setTableFontSize: (v) => set('glmTableFontSize', v),
    getActiveTab: () => get('glmActiveTab'),
    setActiveTab: (v) => set('glmActiveTab', v),
  };
}

export const Storage = {
  get, set, remove, has, migrate,
  keys: KEYS,
  // Namespaces re-evaluating on every access so a `Storage.set` of a
  // raw key shows up immediately to the namespace getter too.
  get gear() { return gearNs(); },
  get flags() { return flagsNs(); },
  get agm() { return agmNs(); },
  get glm() { return glmNs(); },
};

if (typeof window !== 'undefined') {
  window.Storage = Storage;
}
