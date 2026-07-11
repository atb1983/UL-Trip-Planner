/**
 * public/js/storage-keys.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 25 PR-B + Phase 6a §10.5 hard-rename — central key registry for
 * `Storage.mjs`. Every entry has its `fullName` written in the canonical
 * underscore_namespace convention (e.g. `agm_filter_brand`, `glm_active_tab`,
 * `last_api_result`) regardless of what hyphenated form some pre-Phase-6a
 * call sites still used.
 *
 * Each entry declares:
 *   - `fullName`: the literal localStorage key string. Phase 6a §10.5
 *     explicitly renamed every violator to underscore form (`agm_filter_*`
 *     instead of `agm-filter-*`, `mission_last_api_result` instead of
 *     `lastApiResult`, etc.). NO migration hooks are present because the
 *     user explicitly chose "hard rename, no migration" — browsers with
 *     hyphenated keys in cache will see their saved state vanish on first
 *     deploy, but the canonical namespacing is preserved 1:1.
 *   - `type`: 'boolean' | 'string' | 'json'. Drives the Storage.mjs
 *     read/write codecs.
 *   - `defaultValue`: returned when the key is missing or unparseable.
 *   - `migration` (intentionally NOT used in this PR): reserved for future
 *     versioning hooks (`agm-weight-unit_v2`, etc.). Adding a `migration`
 *     hook to a renamed key would defeat the hard-rename intent.
 *
 * Adding a new key: append an entry here, then route any caller through
 * `Storage.get('keyName')` or one of the namespace shorthands
 * (`Storage.agm.getFilter('brand')`). The `type` declaration is the only
 * thing that picks the codec — no caller-side branching needed.
 */
export const KEYS = {
  // ─── Onboarding / first-run flags ────────────────────────────────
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

  // ─── AllGearManager UI state ─────────────────────────────────────
  agmWeightUnit: {
    fullName: 'agm_weight_unit',        // was 'agm-weight-unit'
    type: 'string',
    defaultValue: 'g',
  },
  agmNonStickyHeaders: {
    fullName: 'agm_non_sticky_headers', // was 'agm-non-sticky-headers'
    type: 'boolean',
    defaultValue: false,
  },
  agmHideInfoBanner: {
    fullName: 'hide_agm_info_banner',   // kept lowercase for back-compat with prior PR-B
    type: 'boolean',
    defaultValue: false,
  },
  agmSettingsPanelOpen: {
    fullName: 'agm_settings_panel_open', // was 'agm-settings-panel-open'
    type: 'boolean',
    defaultValue: false,
  },
  agmViewMode: {
    fullName: 'agm_view_mode',         // was 'agm-view-mode'
    type: 'string',
    defaultValue: 'list',
  },
  agmSortCol: {
    fullName: 'agm_sort_col',          // was 'agm-sort-col'
    type: 'string',
    defaultValue: '',
  },
  agmSortDir: {
    fullName: 'agm_sort_dir',          // was 'agm-sort-dir'
    type: 'string',
    defaultValue: 'asc',
  },
  agmTableFontSize: {
    fullName: 'agm_table_font_size',   // was 'agm-table-font-size' (added)
    type: 'string',
    defaultValue: '12',
  },

  // ─── agm filter (10 static entries, was dynamic) ─────────────────
  // Previously these rode the dynamic `${'_dynamicFilterPrefixes'}-${name}`
  // pattern via `Storage.agm.getFilter('brand')`. Phase 6a §10.5 promotes
  // them to static entries so the registry validator catches typos +
  // the lint rule (§10.5 Linting) catches raw `localStorage.setItem(...)` calls.
  agm_filter_brand:     { fullName: 'agm_filter_brand',     type: 'string', defaultValue: '' },
  agm_filter_category:  { fullName: 'agm_filter_category',  type: 'string', defaultValue: '' },
  agm_filter_desc:      { fullName: 'agm_filter_desc',      type: 'string', defaultValue: '' },
  agm_filter_name:      { fullName: 'agm_filter_name',      type: 'string', defaultValue: '' },
  agm_filter_price_max: { fullName: 'agm_filter_price_max', type: 'string', defaultValue: '' },
  agm_filter_price_min: { fullName: 'agm_filter_price_min', type: 'string', defaultValue: '' },
  agm_filter_search:    { fullName: 'agm_filter_search',    type: 'string', defaultValue: '' },
  agm_filter_weight_max:{ fullName: 'agm_filter_weight_max',type: 'string', defaultValue: '' },
  agm_filter_weight_min:{ fullName: 'agm_filter_weight_min',type: 'string', defaultValue: '' },
  agm_filter_wtype:     { fullName: 'agm_filter_wtype',     type: 'string', defaultValue: '' },

  // ─── emc hints (Component_GearEditDialog.html) ───────────────────
  emc_hint_dismissed: {
    fullName: 'emc_hint_dismissed',
    type: 'boolean',
    defaultValue: false,
  },

  // ─── Last Adventure plugin (Component_LastAdventure.html) ────────
  lastAdventureDismissed: {
    fullName: 'last_adventure_dismissed', // was 'lastAdventureDismissed' (camelCase)
    type: 'boolean',
    defaultValue: false,
  },

  // ─── GLM (Component_LogicTuner/Component_LogicTuner.html + GearLogicManagerComponent.mjs) ──
  glmTableFontSize: {
    fullName: 'glm_table_font_size',     // was 'glm-table-font-size'
    type: 'string',
    defaultValue: '15',
  },
  glmActiveTab: {
    fullName: 'glm_active_tab',           // was 'glm-active-tab'
    type: 'string',
    defaultValue: 'clothing',
  },
  glmSettingsPanelOpen: {
    fullName: 'glm_settings_panel_open',  // was 'glm-settings-panel-open'
    type: 'boolean',
    defaultValue: false,
  },
  glmSortCol: {
    fullName: 'glm_sort_col',             // was 'glm-sort-col' (added)
    type: 'string',
    defaultValue: '',
  },
  glmSortDir: {
    fullName: 'glm_sort_dir',             // was 'glm-sort-dir' (added)
    type: 'string',
    defaultValue: 'asc',
  },
  glmViewLayout: {
    fullName: 'glm_view_layout',          // was 'glm-view-layout' (added)
    type: 'string',
    defaultValue: 'grouped',
  },
  glmNonStickyHeader: {
    // NOTE: this was 'glm-non-sticky-header' (singular) in GearLogicManagerComponent.mjs
    //   while the AGM variant used 'agm-non-sticky-headers' (plural). The singular
    //   spelling is preserved here for backward visual-clarity with the existing
    //   GLM call sites — the registry uses ONE shape per component, not verbose.
    fullName: 'glm_non_sticky_header',
    type: 'boolean',
    defaultValue: false,
  },

  // ─── glm filter (22 static entries, was dynamic) ─────────────────
  glm_filter_acc:           { fullName: 'glm_filter_acc',           type: 'string', defaultValue: '' },
  glm_filter_active:        { fullName: 'glm_filter_active',        type: 'string', defaultValue: '' },
  glm_filter_activity:      { fullName: 'glm_filter_activity',      type: 'string', defaultValue: '' },
  glm_filter_bag:           { fullName: 'glm_filter_bag',           type: 'string', defaultValue: '' },
  glm_filter_base:          { fullName: 'glm_filter_base',          type: 'string', defaultValue: '' },
  glm_filter_bottom:        { fullName: 'glm_filter_bottom',        type: 'string', defaultValue: '' },
  glm_filter_dog:           { fullName: 'glm_filter_dog',           type: 'string', defaultValue: '' },
  glm_filter_gloves:        { fullName: 'glm_filter_gloves',        type: 'string', defaultValue: '' },
  glm_filter_mode:          { fullName: 'glm_filter_mode',          type: 'string', defaultValue: '' },
  glm_filter_modified_only: { fullName: 'glm_filter_modified_only', type: 'boolean', defaultValue: false },
  glm_filter_pad:           { fullName: 'glm_filter_pad',           type: 'string', defaultValue: '' },
  glm_filter_search:        { fullName: 'glm_filter_search',        type: 'string', defaultValue: '' },
  glm_filter_shell:         { fullName: 'glm_filter_shell',         type: 'string', defaultValue: '' },
  glm_filter_shoes:         { fullName: 'glm_filter_shoes',         type: 'string', defaultValue: '' },
  glm_filter_sleep_acc:     { fullName: 'glm_filter_sleep_acc',     type: 'string', defaultValue: '' },
  glm_filter_sleep_dog:     { fullName: 'glm_filter_sleep_dog',     type: 'string', defaultValue: '' },
  glm_filter_sleep_mode:    { fullName: 'glm_filter_sleep_mode',    type: 'string', defaultValue: '' },
  glm_filter_sleep_temp:    { fullName: 'glm_filter_sleep_temp',    type: 'string', defaultValue: '' },
  glm_filter_socks:         { fullName: 'glm_filter_socks',         type: 'string', defaultValue: '' },
  glm_filter_static:        { fullName: 'glm_filter_static',        type: 'string', defaultValue: '' },
  glm_filter_temp:          { fullName: 'glm_filter_temp',          type: 'string', defaultValue: '' },
  glm_filter_tent:          { fullName: 'glm_filter_tent',          type: 'string', defaultValue: '' },

  // ─── Mission state (Client_MissionSetup, Client_ResultDisplay) ────
  mission_last_api_result: {
    // was `lastApiResult` (camelCase). Renamed to underscore + the
    // `mission_` prefix follows the §10.5 type-prefix convention —
    // every keys starts with the component that owns it.
    fullName: 'mission_last_api_result',
    type: 'json',
    defaultValue: null,
  },

  // ─── Onboarding / import state (Onboarding/Onboarding_Welcome.html) ──
  import_sample_loaded: {
    // was `sampleDataImported` (camelCase). The `import_` prefix
    // denotes the onboarding import flow. The boolean value semantics
    // are unchanged — `true` once the user has run the sample-data
    // import at least once.
    fullName: 'import_sample_loaded',
    type: 'boolean',
    defaultValue: false,
  },
};
