/**
 * TripDialedBridge.mjs — PR-R3.2: window.TripDialed compatibility namespace.
 * =========================================================================
 *
 * ONE documented seam for every legacy `window.*` global the workspace
 * shell still exposes. PR-R3.2 ("Global namespace containment") replaces
 * the scattered `window.X = ...` write-sites in the shell modules with a
 * single fail-closed `register()` call so that:
 *
 *   1. every remaining global is LISTED (this module's manifest),
 *   2. every global is OWNED (manifest `owner` = the canonical source file),
 *   3. every global is JUSTIFIED (manifest `removal` = the target PR/phase
 *      that retires the bridge), and
 *   4. new feature code CANNOT create ad hoc globals — `register()` throws
 *      for any name that is not in the manifest.
 *
 * The audit `scripts/audit-window-namespace.mjs --gate` imports this same
 * manifest, so the audited allowlist and the runtime bridge cannot drift:
 * a `window.X =` write-site that bypasses the bridge is flagged, and a
 * `TripDialed.register(...)` call with an undocumented name throws at load.
 *
 * Include order: this module MUST be included first in the shell module
 * block (`src/views/index-shell.html`) because the GAS include pipeline
 * inlines every `.mjs` into ONE `<script type="module">` block — the
 * module-scope `const TripDialed` declared here is what subsequent inlined
 * shell modules reference (no `import` statements allowed; see
 * src/shell/README.md "Known Gotcha").
 *
 * Bridge contract (mirror of the source modules):
 *   - `register(name, value)` — assigns `window[name] = value` after
 *     verifying the name is in TRIP_DIALED_MANIFEST. Fail-closed.
 *   - `get(name)` — reads `window[name]`.
 *   - `has(name)` — manifest membership check (test/introspection).
 *   - `TRIP_DIALED_MANIFEST` — the exported allowlist consumed by the
 *     window-namespace audit + tests.
 *
 * Tests: src/shell/shell.tests.js (bridge group) + scripts/audit-window-namespace.tests.js.
 */

// ─── Allowlisted legacy-global manifest ──────────────────────────────────
// NOTE: exported via declaration form (`export const`) — the include
// pipeline strips `export`/`import` keywords when inlining into the module
// block, and a trailing `export { a, b }` re-export list would become an
// invalid `{ a, b }` statement. Declaration-form exports strip cleanly to
// module-scope consts (same pattern as registry.mjs / shellMode.mjs).
// Every shell-owned `window.*` global, keyed by its window name. Values
// document the owner (canonical source file) and the removal target (the
// phase/PR that retires the bridge for that symbol). Symbols with
// `status: 'internal-state'` are transient runtime state (diagnostics,
// sync timestamps, registration queues) — they are listed + owned but are
// NOT part of the compat API surface; they may keep direct window writes
// inside their owning module.
export const TRIP_DIALED_MANIFEST = {
  // The namespace root itself.
  TripDialed: {
    owner: 'src/shell/TripDialedBridge.mjs',
    removal: 'n/a — the containment seam itself; grows until all bridges are retired',
  },
  // Night-mode single-writer seam (src/shell/chrome/ChromeMounts.mjs):
  // the footer cycle button and the Preferences Off/On/Auto control both
  // route through these — no other surface may touch td_night_mode.
  globalGetNightMode: {
    owner: 'src/shell/chrome/ChromeMounts.mjs',
    removal: 'R4.x — migrate the shell module block to real ESM imports',
  },
  globalSetNightMode: {
    owner: 'src/shell/chrome/ChromeMounts.mjs',
    removal: 'R4.x — migrate the shell module block to real ESM imports',
  },
  // Shell registry (src/shell/registry.mjs)
  globalShellRegistry: {
    owner: 'src/shell/registry.mjs',
    removal: 'R4.x — migrate the shell module block to real ESM imports',
  },
  // Event bus (src/shell/AppEventBus.mjs)
  globalAppEventBus: {
    owner: 'src/shell/AppEventBus.mjs',
    removal: 'R4.x — migrate the shell module block to real ESM imports',
  },
  // Shell mode (src/shell/shellMode.mjs)
  ShellMode: {
    owner: 'src/shell/shellMode.mjs',
    removal: 'R4.x — migrate the shell module block to real ESM imports',
  },
  globalShellMode: {
    owner: 'src/shell/shellMode.mjs',
    removal: 'R4.x — migrate the shell module block to real ESM imports',
  },
  // Inspector slot (src/shell/InspectorSlot.mjs)
  globalRightInspector: {
    owner: 'src/shell/InspectorSlot.mjs',
    removal: 'R4.x — migrate the shell module block to real ESM imports',
  },
  InspectorSlot: {
    owner: 'src/shell/InspectorSlot.mjs',
    removal: 'R4.x — migrate the shell module block to real ESM imports',
  },
  globalOpenGearClosetInline: {
    owner: 'src/shell/InspectorSlot.mjs',
    removal: 'R4.x — fold into a single panel-open API',
  },
  globalShowPanel: {
    owner: 'src/shell/InspectorSlot.mjs',
    removal: 'R4.x — fold into a single panel-open API',
  },
  // InspectorSlot internal diagnostics/state (listed + owned, not compat API)
  __pendingRegistrations: {
    owner: 'src/shell/InspectorSlot.mjs',
    removal: 'R5 — replace the pre-load registration queue with include-order guarantee',
    status: 'internal-state',
  },
  __tdDiagDumpPanel: {
    owner: 'src/shell/InspectorSlot.mjs',
    removal: 'R5 — move devtools diagnostics behind a build flag',
    status: 'internal-state',
  },
  __tdDiagPanel: {
    owner: 'src/shell/InspectorSlot.mjs',
    removal: 'R5 — move devtools diagnostics behind a build flag',
    status: 'internal-state',
  },
  // Shell mount entry (src/shell/globalMountShell.mjs)
  globalMountShell: {
    owner: 'src/shell/globalMountShell.mjs',
    removal: 'R4.x — migrate the shell module block to real ESM imports',
  },
  // Offline-blocked modal (src/shell/chrome/OfflineBlockedModal.mjs)
  // Shown when the app has no connection at boot; classic-script consumers
  // (footer / connection chrome) call it directly.
  showOfflineBlockedModal: {
    owner: 'src/shell/chrome/OfflineBlockedModal.mjs',
    removal: 'R4.x — migrate the shell module block to real ESM imports',
  },
  hideOfflineBlockedModal: {
    owner: 'src/shell/chrome/OfflineBlockedModal.mjs',
    removal: 'R4.x — migrate the shell module block to real ESM imports',
  },
  __obmBoot: {
    owner: 'src/shell/chrome/OfflineBlockedModal.mjs',
    removal: 'R5 — boot from the module body instead of a window shim',
    status: 'internal-state',
  },
  // Chrome mounts (src/shell/chrome/ChromeMounts.mjs)
  // Dev-only offline simulator: overrides global fetch while the 📵
  // scenario is active (never in production flows; restored on Live).
  fetch: {
    owner: 'src/shell/chrome/ChromeMounts.mjs (offline sim, dev-only)',
    removal: 'drop with the dev mock selector',
  },
  // The GPS seam: the footer dot, the popover, the recorder and the widgets all
  // read one snapshot from here instead of starting a second watch.
  TripDialedGps: {
    owner: 'src/shell/chrome/ChromeMounts.mjs',
    removal: 'R4.x — migrate the shell module block to real ESM imports',
  },
  // The seam's live state (fix, mock, watchers). Runtime state, never API.
  __tdGpsState: {
    owner: 'src/shell/chrome/ChromeMounts.mjs',
    removal: 'R5 — keep the state in module scope once the shell is real ESM',
    status: 'internal-state',
  },
  globalApplyTierClasses: {
    owner: 'src/shell/chrome/ChromeMounts.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  globalRenderScenarioBanners: {
    owner: 'src/shell/chrome/ChromeMounts.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  globalMountTopbar: {
    owner: 'src/shell/chrome/ChromeMounts.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  globalMountFooter: {
    owner: 'src/shell/chrome/ChromeMounts.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  globalRefreshTopbarData: {
    owner: 'src/shell/chrome/ChromeMounts.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  globalRefreshTopbarWeatherState: {
    owner: 'src/shell/chrome/ChromeMounts.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  globalRefreshTopbarWeather: {
    owner: 'src/shell/chrome/ChromeMounts.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  globalRefreshWeatherSurfaces: {
    owner: 'src/shell/chrome/ChromeMounts.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  globalAnimateCanvasEnter: {
    owner: 'src/shell/chrome/ChromeMounts.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  globalUpdateNotificationBadge: {
    owner: 'src/shell/chrome/ChromeMounts.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  globalRefreshTopbarNotificationArrival: {
    owner: 'src/shell/chrome/ChromeMounts.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  // Rail locale helper (src/shell/chrome/RailMounts.mjs)
  _railT: {
    owner: 'src/shell/chrome/RailMounts.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  globalRefreshFooterNetworkState: {
    owner: 'src/shell/chrome/ChromeMounts.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  _computeSunTimes: {
    owner: 'src/shell/chrome/ChromeMounts.mjs',
    removal: 'R4.x — keep module-local; no external consumer remains',
  },
  globalOpenWeatherApiKeyConfig: {
    owner: 'src/shell/chrome/ChromeMounts.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  _isWeatherPluginEnabled: {
    owner: 'src/shell/chrome/ChromeMounts.mjs',
    removal: 'R4.x — keep module-local; no external consumer remains',
  },
  __topbarLastSync: {
    owner: 'src/shell/chrome/ChromeMounts.mjs',
    removal: 'R5 — replace with a module-scope timestamp (no window mirror)',
    status: 'internal-state',
  },
  // Rail mounts (src/shell/chrome/RailMounts.mjs)
  globalRefreshSidebar: {
    owner: 'src/shell/chrome/RailMounts.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  globalSetSidebarItemVisibility: {
    owner: 'src/shell/chrome/RailMounts.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  globalSetSidebarItemPriority: {
    owner: 'src/shell/chrome/RailMounts.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  globalMountRail: {
    owner: 'src/shell/chrome/RailMounts.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  globalUpdateSidebarBadge: {
    owner: 'src/shell/chrome/RailMounts.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  globalRefreshSidebarBadges: {
    owner: 'src/shell/chrome/RailMounts.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  syncDeployedRailState: {
    owner: 'src/shell/chrome/RailMounts.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  deployedRailTabForStep: {
    owner: 'src/shell/chrome/RailMounts.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  RAIL_TABS: {
    owner: 'src/shell/chrome/RailMounts.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  _ICON_FOR_TAB: {
    owner: 'src/shell/chrome/RailMounts.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  buildDashboardTabs: {
    owner: 'src/shell/chrome/RailMounts.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  buildDeployedTabs: {
    owner: 'src/shell/chrome/RailMounts.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  // Rail context menu (src/shell/chrome/RailContextMenu.mjs)
  globalWireRailContextMenu: {
    owner: 'src/shell/chrome/RailContextMenu.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  globalOpenRailContextMenu: {
    owner: 'src/shell/chrome/RailContextMenu.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  // Configurable sidebar (src/shell/chrome/SidebarState.mjs)
  globalIsSidebarEnabled: {
    owner: 'src/shell/chrome/SidebarState.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  globalGetSidebarBehavior: {
    owner: 'src/shell/chrome/SidebarState.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  globalGetSidebarLabels: {
    owner: 'src/shell/chrome/SidebarState.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  globalApplySidebarState: {
    owner: 'src/shell/chrome/SidebarState.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  globalSetSidebarEnabled: {
    owner: 'src/shell/chrome/SidebarState.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  globalSetSidebarBehavior: {
    owner: 'src/shell/chrome/SidebarState.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  globalSetSidebarLabels: {
    owner: 'src/shell/chrome/SidebarState.mjs',
    removal: 'R4.x — migrate to module exports',
  },
  globalWireRailResizeGuard: {
    owner: 'src/shell/chrome/SidebarState.mjs',
    removal: 'R4.x — migrate to module exports',
  },
};

/**
 * The containment bridge. `register` is the ONLY sanctioned way for shell
 * modules to expose a window global — anything not in TRIP_DIALED_MANIFEST
 * throws at load (fail-closed, so a new global is impossible without first
 * documenting its owner + removal target here).
 */
export const TripDialed = {
  register(name, value) {
    if (!Object.prototype.hasOwnProperty.call(TRIP_DIALED_MANIFEST, name)) {
      throw new Error(
        `TripDialed.register('${name}'): not in TRIP_DIALED_MANIFEST. ` +
        'Add the symbol with an owner + removal target before exposing a new global.'
      );
    }
    if (typeof window !== 'undefined') {
      window[name] = value;
    }
    return value;
  },
  get(name) {
    return (typeof window !== 'undefined') ? window[name] : undefined;
  },
  has(name) {
    return Object.prototype.hasOwnProperty.call(TRIP_DIALED_MANIFEST, name);
  },
  manifest: TRIP_DIALED_MANIFEST,
};

if (typeof window !== 'undefined') {
  window.TripDialed = TripDialed;
}
