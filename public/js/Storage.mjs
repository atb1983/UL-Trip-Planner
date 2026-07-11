/**
 * public/js/Storage.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 25 PR-B foundation + Phase 6a §10.5 hard-rename.
 *
 * Before PR-B: 993 raw `localStorage.{getItem,setItem,removeItem}` calls
 * scattered across 20+ HTML files. Key names like `agm-filter-brand` lived
 * as bare strings in call sites — any rename meant a tedious grep-and-
 * replace sweep with no type-checks.
 *
 * After PR-B (foundation): one ESM module + one global `window.Storage`
 * object that every consumer routes through. Each key has a registration
 * entry in `storage-keys.mjs` declaring its full-name, type, default.
 *
 * After Phase 6a §10.5 (this PR): every violator has been hard-renamed
 * to underscore form (`agm_filter_brand` not `agm-filter-brand`,
 * `last_adventure_dismissed` not `lastAdventureDismissed`,
 * `mission_last_api_result` not `lastApiResult`). The previously-dynamic
 * filter keys are now static entries. The `_dynamicFilterPrefixes` meta
 * entry is gone.
 *
 * Design choices:
 * 1. **Sync, no Promise wrapping**: every existing inline-script caller
 *    reads sync, so the API stays sync. IndexedDB upgrades (if ever
 *    needed) are out of scope.
 * 2. **Per-key type declaration** in the registry — drives JSON.parse
 *    for `json` keys, forced `'true'`/`'false'` strings for `boolean`,
 *    and raw strings for `string`. Failed parse falls back to the
 *    declared default + console.warn (so corrupt caches never crash).
 * 3. **No migration hooks in this PR**: per user choice, hard-rename
 *    with NO forward-copy. Browsers with hyphenated keys in cache will
 *    see those keys vanish on first deploy. Future TTL+versioning PRs
 *    will re-introduce `migration(ls)` + `removeAfter` patterns.
 * 4. **No silent dropping**: every write goes through `Storage.set`
 *    so the key name + value pair is validated against the registry.
 *    The ESLint rule added in §10.5 (no-restricted-globals) bans bare
 *    `localStorage.{get,set,remove}Item` outside Storage.mjs + Storage.mjs
 *    test files + the legacy `Global_Preferences.html` shim (which
 *    itself will be retired in PR-N+1).
 *
 * Usage:
 *   import { Storage } from '/js/Storage.mjs';
 *   Storage.agm.setFilter('brand', 'Rab');
 *   const tab = Storage.glm.getActiveTab();
 *
 * Inline-script callers:
 *   window.Storage.agm.getFilter('search');
 *   window.Storage.mission.getLastApiResult();
 *
 * Phase 6a §10.5 — defensive-call pattern (READ CONTRACT):
 *   Every consumer of `Storage.<ns>.<method>(...)` should use
 *   optional chaining + a `??` default so the call survives:
 *     - Script-order races where `window.Storage` is not yet
 *       assigned (the Storage.mjs ESM is async; an inline script
 *       can fire before module evaluation completes).
 *     - Stale caches that omit the canonical namespace key
 *       (`agmFilter_brand` etc. — Phase 6a §10.5 hard-rename
 *       explicitly accepted this trade-off).
 *     - A future code path that re-evaluates the Storage export
 *       mid-page (e.g. a hot-swap from a debug console).
 *   Canonical read pattern:
 *     const v = Storage?.<ns>?.<method>?.(args) ?? <default>;
 *   Canonical write pattern (setters throw if the namespace is
 *   missing — wrap in try/catch so a failed write doesn't break
 *   the calling dialog):
 *     try { Storage?.<ns>?.<setter>?.(value); } catch (e) {}
 *   Examples (mirrored at the call sites):
 *     Storage?.agm?.getWeightUnit?.() ?? 'g'
 *     Storage?.lastAdventure?.isDismissed?.() ?? false
 *     try { Storage?.agm?.setWeightUnit?.('g'); } catch (e) {}
 *   This pattern was adopted after the user-reported runtime
 *   TypeError ("Storage.lastAdventure is undefined" /
 *   "Storage.agm is undefined") that broke the app when the
 *   Storage module's namespace shorthands were unavailable.
 *   The Proxy-based fallback was rejected because it would
 *   silently mask `Symbol.iterator` / `Symbol.toPrimitive` /
 *   `JSON.stringify` / `Object.keys` enumeration in
 *   consumer code — a worse trade-off than the verbose but
 *   predictable optional-chain pattern at each call site.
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

// ─── Namespace shorthands ───────────────────────────────────────────
// One per component / surface area. Every accessor routes through
// `get()`/`set()` above so the lint rule (§10.5) catches typos at
// build time.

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
  // Each filter key has a dedicated static entry in storage-keys.mjs
  // (Phase 6a §10.5 hard-rename promoted the previous dynamic prefix
  // pattern to static). This explicit getter-builder style keeps the
  // namespace surface area small and grep-able.
  const FILTER_KEYS = [
    ['brand',      'agm_filter_brand'],
    ['category',   'agm_filter_category'],
    ['desc',       'agm_filter_desc'],
    ['name',       'agm_filter_name'],
    ['price_max',  'agm_filter_price_max'],
    ['price_min',  'agm_filter_price_min'],
    ['search',     'agm_filter_search'],
    ['weight_max', 'agm_filter_weight_max'],
    ['weight_min', 'agm_filter_weight_min'],
    ['wtype',      'agm_filter_wtype'],
  ];

  const filterModule = {};
  for (const [name, keyName] of FILTER_KEYS) {
    filterModule[`get${cap(name)}`] = () => get(keyName);
    filterModule[`set${cap(name)}`] = (v) => set(keyName, v);
  }

  return {
    // Settings
    getWeightUnit: () => get('agmWeightUnit'),
    setWeightUnit: (v) => set('agmWeightUnit', v),
    nonStickyHeaders: () => get('agmNonStickyHeaders'),
    setNonStickyHeaders: (v) => set('agmNonStickyHeaders', v),
    hasDismissedInfoBanner: () => get('agmHideInfoBanner'),
    dismissInfoBanner: () => set('agmHideInfoBanner', true),
    getSettingsPanelOpen: () => get('agmSettingsPanelOpen'),
    setSettingsPanelOpen: (v) => set('agmSettingsPanelOpen', v),
    getViewMode: () => get('agmViewMode'),
    setViewMode: (v) => set('agmViewMode', v),
    getSortCol: () => get('agmSortCol'),
    setSortCol: (v) => set('agmSortCol', v),
    getSortDir: () => get('agmSortDir'),
    setSortDir: (v) => set('agmSortDir', v),
    getTableFontSize: () => get('agmTableFontSize'),
    setTableFontSize: (v) => set('agmTableFontSize', v),

    // Filter (was dynamic, now per-key static)
    ...filterModule,
  };
}

function glmNs() {
  const FILTER_KEYS = [
    ['acc',           'glm_filter_acc'],
    ['active',        'glm_filter_active'],
    ['activity',      'glm_filter_activity'],
    ['bag',           'glm_filter_bag'],
    ['base',          'glm_filter_base'],
    ['bottom',        'glm_filter_bottom'],
    ['dog',           'glm_filter_dog'],
    ['gloves',        'glm_filter_gloves'],
    ['mode',          'glm_filter_mode'],
    ['modified_only', 'glm_filter_modified_only'],
    ['pad',           'glm_filter_pad'],
    ['search',        'glm_filter_search'],
    ['shell',         'glm_filter_shell'],
    ['shoes',         'glm_filter_shoes'],
    ['sleep_acc',     'glm_filter_sleep_acc'],
    ['sleep_dog',     'glm_filter_sleep_dog'],
    ['sleep_mode',    'glm_filter_sleep_mode'],
    ['sleep_temp',    'glm_filter_sleep_temp'],
    ['socks',         'glm_filter_socks'],
    ['static',        'glm_filter_static'],
    ['temp',          'glm_filter_temp'],
    ['tent',          'glm_filter_tent'],
  ];

  const filterModule = {};
  for (const [name, keyName] of FILTER_KEYS) {
    // For the 'modified_only' boolean key, expose a friendlier
    // is/set pair matching the inline-script usage at the call site.
    if (name === 'modified_only') {
      filterModule.isModifiedOnly = () => get(keyName) === true;
      filterModule.setModifiedOnly = (v) => set(keyName, !!v);
    } else {
      filterModule[`get${cap(name)}`] = () => get(keyName);
      filterModule[`set${cap(name)}`] = (v) => set(keyName, v);
    }
  }

  return {
    getTableFontSize: () => get('glmTableFontSize'),
    setTableFontSize: (v) => set('glmTableFontSize', v),
    getActiveTab: () => get('glmActiveTab'),
    setActiveTab: (v) => set('glmActiveTab', v),
    getSettingsPanelOpen: () => get('glmSettingsPanelOpen'),
    setSettingsPanelOpen: (v) => set('glmSettingsPanelOpen', v),
    getSortCol: () => get('glmSortCol'),
    setSortCol: (v) => set('glmSortCol', v),
    getSortDir: () => get('glmSortDir'),
    setSortDir: (v) => set('glmSortDir', v),
    getViewLayout: () => get('glmViewLayout'),
    setViewLayout: (v) => set('glmViewLayout', v),
    isNonStickyHeader: () => get('glmNonStickyHeader') === true,
    setNonStickyHeader: (v) => set('glmNonStickyHeader', !!v),

    // Filter (was dynamic, now per-key static)
    ...filterModule,
  };
}

function emcNs() {
  return {
    wasHintDismissed: () => get('emc_hint_dismissed') === true,
    dismissHint: () => set('emc_hint_dismissed', true),
  };
}

function lastAdventureNs() {
  return {
    isDismissed: () => get('lastAdventureDismissed') === true,
    dismiss: () => set('lastAdventureDismissed', true),
  };
}

function missionNs() {
  return {
    getLastApiResult: () => get('mission_last_api_result'),
    setLastApiResult: (v) => set('mission_last_api_result', v),
    clearLastApiResult: () => remove('mission_last_api_result'),
  };
}

function importStateNs() {
  return {
    isSampleLoaded: () => get('import_sample_loaded') === true,
    markSampleLoaded: () => set('import_sample_loaded', true),
    clearSampleLoaded: () => remove('import_sample_loaded'),
  };
}

// Tiny helper for camelCasing filter getters (e.g. 'brand' -> 'Brand').
function cap(s) {
  return s.split('_').map((p, i) => i === 0 ? p.charAt(0).toUpperCase() + p.slice(1) : p.charAt(0).toUpperCase() + p.slice(1)).join('');
}

export const Storage = {
  get, set, remove, has,
  keys: KEYS,
  // Namespaces re-evaluating on every access so a `Storage.set` of a
  // raw key shows up immediately to the namespace getter too.
  get gear() { return gearNs(); },
  get flags() { return flagsNs(); },
  get agm() { return agmNs(); },
  get glm() { return glmNs(); },
  get emc() { return emcNs(); },
  get lastAdventure() { return lastAdventureNs(); },
  get mission() { return missionNs(); },
  get importState() { return importStateNs(); },
};

if (typeof window !== 'undefined') {
  window.Storage = Storage;
}
