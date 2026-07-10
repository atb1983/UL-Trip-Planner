/**
 * public/js/storage-keys.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 25 PR-B: central key registry for `Storage.mjs`.
 *
 * Each entry declares:
 *   - `fullName`: the literal localStorage key string consumers used
 *     before PR-B (preserved verbatim so existing browser caches keep
 *     working without an explicit migration).
 *   - `type`: 'boolean' | 'string' | 'json'. Drives the Storage.mjs
 *     read/write codecs.
 *   - `defaultValue`: returned when the key is missing or unparseable.
 *   - `migration` (optional): `function(localStorage) -> any | undefined`
 *     that runs once per session on first read of `fullName`, copies
 *     the legacy key's value forward (and removes it if
 *     `migration.removeAfter` is set).
 *
 * Adding a new key: append an entry here, then route any caller through
 * `Storage.get('keyName')`. The `type` declaration is the only thing
 * that picks the codec — no caller-side branching needed.
 *
 * Open entry convention: names ARE descriptive, NOT full key strings.
 * The actual `localStorage` key string lives in `fullName` so it can
 * be safely versioned (`agm-weight-unit_v2` etc.) in future migrations
 * without breaking every call site.
 */
export const KEYS = {
  // ─── Onboarding / first-run flags ─────────────────────────────────
  welcome: {
    fullName: 'has_seen_welcome_message',
    type: 'boolean',
    defaultValue: false,
  },

  // ─── Gear library (Component_LogicTuner, Component_AllGearManager) ──
  gearLibraryVersion: {
    fullName: 'gear_library_version',
    type: 'string',
    defaultValue: '',
  },
  gearLogicOverrides: {
    fullName: 'gear_logic_overrides',
    type: 'json',
    defaultValue: {},
  },

  // ─── AllGearManager UI state ──────────────────────────────────────
  agmWeightUnit: {
    fullName: 'agm-weight-unit',
    type: 'string',
    defaultValue: 'g',
  },
  agmNonStickyHeaders: {
    fullName: 'agm-non-sticky-headers',
    type: 'boolean',
    defaultValue: false,
  },
  agmHideInfoBanner: {
    fullName: 'hide_agm_info_banner',
    type: 'boolean',
    defaultValue: false,
  },
  agmSettingsPanelOpen: {
    fullName: 'agm-settings-panel-open',
    type: 'boolean',
    defaultValue: false,
  },
  agmViewMode: {
    fullName: 'agm-view-mode',
    type: 'string',
    defaultValue: 'list',
  },
  agmSortCol: {
    fullName: 'agm-sort-col',
    type: 'string',
    defaultValue: '',
  },
  agmSortDir: {
    fullName: 'agm-sort-dir',
    type: 'string',
    defaultValue: 'asc',
  },
  // Column visibility flags are generated on demand (`agmFilter_<name>`)
  // and stored in the dynamic namespace below — see storage-keys.mjs
  // helper `agmFilter(name)` rather than individual entries.

  // ─── Gear Logic Manager (GLM) UI state ────────────────────────────
  glmTableFontSize: {
    fullName: 'glm-table-font-size',
    type: 'string',
    defaultValue: '15',
  },
  glmActiveTab: {
    fullName: 'glm-active-tab',
    type: 'string',
    defaultValue: 'clothing',
  },
  glmSettingsPanelOpen: {
    fullName: 'glm-settings-panel-open',
    type: 'boolean',
    defaultValue: false,
  },

  // ─── Generic filter / dynamic-key generators ──────────────────────
  // These don't have a static KEYS entry — they're built on demand
  // through Storage.agm.getFilter(name) / Storage.glm.getFilter(name).
  // Listed here so future migrations know which patterns are no-static.
  _dynamicFilterPrefixes: ['agmFilter_', 'glmFilter_'],
};

/**
 * Build the fullName + entry shape for a dynamic key (one of the
 * `*Filter_*` names listed above). The result mirrors a static entry
 * so `Storage.get` / `Storage.set` accept it via `Storage.get('agmFilter_brand')`
 * only IF the caller also supplies the entry — callers should use
 * `Storage.agm.getFilter('brand')` instead, which is the friendly
 * surface.
 *
 * Kept here as documentation only — the namespaces in Storage.mjs own
 * the actual read/write paths for dynamic keys.
 */
