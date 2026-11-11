'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const read = (relativePath) => fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
const absent = (source, marker, label) => {
  if (source.includes(marker)) throw new Error(label + ' still contains ' + marker);
};
const present = (source, marker, label) => {
  if (!source.includes(marker)) throw new Error(label + ' is missing ' + marker);
};
// Line-ending agnostic variant: plugin-surfaces.json5 is LF in the repo
// today (the marker used to pin the CRLF ending the test note below
// describes, and failed for everyone once the fixture was saved as LF).
const presentRe = (source, re, label) => {
  if (!re.test(source)) throw new Error(label + ' does not match ' + re);
};

const fixture = read('fixtures/plugin-surfaces.json5');
const generatedCatalog = read('src/components/PluginCatalog.generated.html');
const dashboard = read('src/views/DashboardView.mjs');
const shell = read('src/views/index-shell.html');
const widgetCatalogue = read('src/widgets/widget-catalogue.mjs');
const registryCatalogue = read('src/views/widgets/WidgetCatalogue.mjs');
const widgetsPanelSource = read('src/components/WidgetsPanel.html');
const widgetPersistenceSrc = read('src/widgets/widget-persistence.mjs');
const widgetRendererSrc = read('src/widgets/widget-renderer.mjs');
const activeTrip = read('src/views/ActiveTripView.mjs');
const i18nDict = read('js/i18n-dict.mjs');
const canonicalIds = read('src/widgets/ids.mjs');

for (const source of [fixture, generatedCatalog, dashboard, shell, widgetCatalogue, registryCatalogue]) {
  absent(source, 'slot-favourites-rotor', 'dashboard source');
  absent(source, 'slot-discovery-rotor', 'dashboard source');
  absent(source, 'FavouritesRotor', 'dashboard source');
  absent(source, 'DiscoveryRotor', 'dashboard source');
}

// User request (2026-09): Waypoint Check-In was RETIRED as a standalone
// widget — its waypoint list duplicated the Trip Route card's, so the
// check-in action moved onto that card's current-waypoint row. Nothing may
// reference the old slot or widget name any more: a leftover id would mount
// an unregistered widget (an empty card) on the Active Trip.
for (const source of [fixture, generatedCatalog, dashboard, widgetCatalogue, activeTrip]) {
  absent(source, 'slot-waypoint-at', 'retired Waypoint Check-In slot id');
  absent(source, 'WaypointCheckIn', 'retired Waypoint Check-In widget name');
}
// The dashboard slot id never existed either (it was AT-only) — keep that
// negative too, so the retirement cannot regress into a dashboard surface.
for (const source of [fixture, generatedCatalog, dashboard]) {
  absent(source, 'slot-waypoint\'', 'dashboard surface (Waypoint Check-In)');
}
// The map plugin's widget surfaces must not declare the removed slot.
if (/\{ slot: 'slot-waypoint-at'/.test(fixture)) {
  throw new Error('plugin-surfaces.json5 still declares the retired Waypoint Check-In widget surface');
}
// Trip Route is the surviving AT-only route/check-in surface: its gallery entry
// must be AT-only (dashboardSlot: null) and use the AT slot id.
present(widgetCatalogue, "id: 'slot-trip-route-at'", 'AT-only gallery entry uses the Active Trip slot id');
present(widgetCatalogue, "tripSlot: 'slot-trip-route-at'", 'AT-only gallery entry maps to the Active Trip slot');
present(activeTrip, 'id="slot-trip-route-at" data-widget="TripRoute"', 'Active Trip still mounts the Trip Route card (the one check-in surface)');
//
// Trip Route is MAP-OWNED (user request 2026-09: "Trip Route should be map
// owned"). Four sources record ownership and they used to disagree three
// ways, which is not a cosmetic problem:
//
//   registry meta  pluginId: 'map', tier: 'pro'   (WidgetCatalogue.mjs, keyed 'TripRoute')
//   full panel     pluginId: 'map', tier: 'pro'   (TripRouteFullWidget.mjs, 'TripRouteFull')
//   fixture        declared under the `system` plugin, comment said map
//   gallery entry  pluginId: 'system', NO tier    (widget-catalogue.mjs)
//
// Because _pluginEnabled('system') is always true, the gallery never locked
// the card and its Active Trip switch stayed live — while the registry's
// _pluginUnavailable gate cleared the same slot whenever Map was off. The
// gallery was offering a switch over a card that could never mount, and
// painting System Core's brand icon + credit badge for a Leaflet route map.
//
// audit:widget-plugins check 2 ties the GALLERY to the FIXTURE (which is the
// authority) and check 5 only proves a registry meta pluginId EXISTS. Neither
// compares the gallery against the REGISTRY, so the divergence had no gate.
// These pins close that. Values are read back out of the sources rather than
// restated, so a rename moves the pin with the code.
const _gTripRoute = widgetCatalogue.match(/\{ id: 'slot-trip-route-at'[^}]*\}/);
if (!_gTripRoute) throw new Error('Trip Route gallery entry not found in widget-catalogue.mjs');
if (_gTripRoute[0].indexOf("pluginId: 'map'") === -1) {
  throw new Error('Trip Route gallery entry is not map-owned: ' + _gTripRoute[0]);
}
if (_gTripRoute[0].indexOf("tier: 'pro'") === -1) {
  throw new Error('Trip Route gallery entry dropped the pro tier its registry meta carries: ' + _gTripRoute[0]);
}
// The registry meta is keyed by the WIDGET name, so assert it separately —
// this file covers the whole chain rather than trusting one source.
const _rTripRoute = registryCatalogue.match(/registerMeta\('TripRoute', \{[\s\S]*?\n  \}\);/);
if (!_rTripRoute) throw new Error('registerMeta(\'TripRoute\') not found in WidgetCatalogue.mjs');
if (_rTripRoute[0].indexOf("pluginId: 'map'") === -1) {
  throw new Error('Trip Route registry meta is not map-owned: ' + _rTripRoute[0]);
}
if (_rTripRoute[0].indexOf("tier: 'pro'") === -1) {
  throw new Error('Trip Route registry meta dropped its pro tier: ' + _rTripRoute[0]);
}
// The fixture is the surfaces authority, so the slot must be declared under
// the map plugin — NOT under system, and not left unsurfaced (check 4).
const _fxMap = fixture.match(/id: 'map',[\s\S]*?\n  \},\n/);
if (!_fxMap) throw new Error("the map plugin block is missing from plugin-surfaces.json5");
if (_fxMap[0].indexOf("slot: 'slot-trip-route-at'") === -1) {
  throw new Error('plugin-surfaces.json5 no longer declares slot-trip-route-at under the map plugin');
}
const _fxSystem = fixture.match(/id: 'system',[\s\S]*?\n  \},\n/);
if (_fxSystem && _fxSystem[0].indexOf("slot: 'slot-trip-route-at'") !== -1) {
  throw new Error("plugin-surfaces.json5 declares slot-trip-route-at under 'system' again — the fixture is the ownership authority, so this reinstates the lying-switch gate");
}
// The widget module itself is gone.
const removedWidgetFiles = ['src/views/widgets/WaypointCheckInWidget.mjs', 'src/views/widgets/WaypointCheckInWidget.tests.js'];
for (const rel of removedWidgetFiles) {
  if (fs.existsSync(path.join(ROOT, rel))) throw new Error(rel + ' still exists');
}
// …and the shell must not try to import it (a missing module import would
// break the whole ESM block, not just the widget).
absent(shell, 'WaypointCheckInWidget.mjs', 'index-shell module imports');

if (fs.existsSync(path.join(__dirname, 'FavouritesRotorWidget.mjs'))) {
  throw new Error('FavouritesRotorWidget.mjs still exists');
}
if (fs.existsSync(path.join(__dirname, 'DiscoveryRotorWidget.mjs'))) {
  throw new Error('DiscoveryRotorWidget.mjs still exists');
}

// ── Widget tier + plugin gating (widgets gallery) ──────────────────
// Celestial / sky widgets are Pro-tier: the catalogue marks them, and the
// gallery renders them locked (badge + disabled toggle) for Basic users.
const celestialPro = widgetCatalogue.match(/id: 'slot-(lunar-phase|celestial-outlook|skyline)'[^\n]*tier: 'pro'/g) || [];
if (celestialPro.length < 3) {
  throw new Error('widget-catalogue.mjs: celestial widgets must be tier:\'pro\' (found ' + celestialPro.length + ' of 3)');
}

// Dashboard widgets must also be represented in the gallery catalogue;
// otherwise they can render on the dashboard but cannot be configured.
const requiredGalleryWidgets = [
  // Hydration & Nutrition is its OWN opt-in plugin (user request): it used to
  // ride the `weather` plugin's switch, so a user who turned weather on got a
  // hydration planner they never asked for, and turning hydration off meant
  // turning the forecast off. It requires `weather` (the plan is derived from
  // the forecast), which is a dependency, not an ownership.
  { id: 'slot-hydration', pluginId: 'hydrationNutrition', label: 'Hydration & Nutrition' },
  { id: 'slot-saved-routes', pluginId: 'map', label: 'Routes' },
];

// Trip Dialer is its own basic toggleable plugin (user request 2026-08):
// both its dashboard + Active-Trip surfaces gate on the `tripDialer` toggle.
// The fixture (authority), generated catalog, gallery catalogue, dashboard
// static maps, and WidgetRegistry meta must all agree — otherwise the audit
// (audit:widget-plugins) fails, but lock the intent down here too so a future
// "move it back to system" edit is caught at the catalogue level.
// NOTE: the marker is split into two single-line checks on purpose —
// plugin-surfaces.json5 is CRLF, so a marker containing a bare "\n" can
// never match on Windows (the original two-line form failed for everyone).
present(fixture, "id: 'tripDialer',", 'plugin-surfaces.json5: tripDialer is its own plugin');
presentRe(fixture, /id: 'tripDialer',\r?\n\s*tier: 'basic',/, 'plugin-surfaces.json5: tripDialer is its own basic plugin');
present(fixture, "{ slot: 'slot-trip-dialer',   span: 1, tint: 'slate-light', label: 'Trip Dialer (Dashboard)', focus: ['first-time', 'active', 'returning'] }", 'plugin-surfaces.json5: dashboard slot owned by tripDialer');
present(fixture, "{ slot: 'slot-trip-dialer-at', span: 1, tint: 'slate-light', label: 'Trip Dialer (Active Trip)', focus: ['active'] }", 'plugin-surfaces.json5: Active-Trip slot owned by tripDialer');
// User request: Trip Dialer registered ONCE in the gallery — ONE card for
// both real surfaces (same single-entry pattern as Forecast→slot-weather-at
// and Map→slot-map-at). The card id is the dashboard slot; tripSlot maps the
// Active Trip surface, so the per-surface switches persist BOTH
// td_widget_visibility keys (slot-trip-dialer dash + slot-trip-dialer-at trip).
present(widgetCatalogue, "id: 'slot-trip-dialer', label: 'Trip Dialer', icon: '🤖', accent: '#94a3b8', category: 'planning', type: 'grid', pluginId: 'tripDialer', tripSlot: 'slot-trip-dialer-at'", 'gallery catalogue: Trip Dialer is ONE entry (dashboard slot id + tripSlot for the AT surface) owned by tripDialer');
absent(widgetCatalogue, "id: 'slot-trip-dialer-at', label: 'Trip Dialer'", 'gallery catalogue: no duplicate Trip Dialer AT entry');
present(registryCatalogue, "pluginId: 'tripDialer'", 'WidgetRegistry meta: TripDialer gates on tripDialer plugin');
present(dashboard, "'slot-trip-dialer': 'tripDialer'", 'DashboardView static plugin map: slot-trip-dialer → tripDialer');
present(generatedCatalog, 'id: "tripDialer"', 'generated catalog carries the tripDialer plugin entry');
// The generated system entry must no longer own the Trip Dialer surfaces.
// Each plugin is a single line in the generated array, so isolate the system
// line (the tripDialer entry follows it on a later line) and assert it does
// not declare slot-trip-dialer / slot-trip-dialer-at.
const systemGenLine = generatedCatalog.split('\n').find((line) => line.includes('id: "system"'));
if (systemGenLine && /"slot":"slot-trip-dialer(-at)?"/.test(systemGenLine)) {
  throw new Error('generated system plugin still declares a Trip Dialer widget surface');
}
const tripDialerGenLine = generatedCatalog.split('\n').find((line) => line.includes('id: "tripDialer"'));
if (!tripDialerGenLine || !/"slot":"slot-trip-dialer"/.test(tripDialerGenLine) || !/"slot":"slot-trip-dialer-at"/.test(tripDialerGenLine)) {
  throw new Error('generated tripDialer plugin must declare both Trip Dialer widget surfaces');
}
for (const widget of requiredGalleryWidgets) {
  const entryLine = widgetCatalogue.split('\n').find((line) =>
    line.includes("id: '" + widget.id + "'") &&
    line.includes("pluginId: '" + widget.pluginId + "'") &&
    line.includes("label: '" + widget.label + "'")
  );
  if (!entryLine) {
    throw new Error('widget-catalogue.mjs: missing gallery entry for ' + widget.id + ' (' + widget.pluginId + ')');
  }
}
// Saved Routes is a Map sub-feature: its gallery entry is owned by the map
// plugin (no standalone savedRoutes plugin label).
present(widgetCatalogue, "id: 'slot-saved-routes'", 'Saved Routes gallery entry');
present(widgetCatalogue, "pluginId: 'map', tier: 'pro', galleryFeatured: true", 'Saved Routes owned by Map plugin');
present(widgetCatalogue, "'weather': 'Weather'", 'Weather plugin label');
// User request: Elevation Profile is an Active-Trip widget ONLY — its
// dashboard surface was removed, so the gallery catalogue, the dashboard
// grid, and the plugin widget surfaces must NOT declare a slot-elevation
// dashboard slot (the AT mounts it in slot-elevation-at via its own
// profiles). The canonical ESM metadata registry still carries the widget
// so the AT canvas can mount it with its Map ownership + Pro gate.
for (const source of [fixture, generatedCatalog, dashboard, widgetCatalogue]) {
  absent(source, "slot: 'slot-elevation'", 'elevation dashboard widget surface');
  absent(source, "id: 'slot-elevation'", 'elevation gallery/grid slot entry');
}
absent(dashboard, "'slot-elevation'", 'dashboard DW_ALL_SLOTS / plugin map / scenario lists');
absent(dashboard, "'ElevationProfile': 'slot-elevation'", 'dashboard name→slot map');
present(registryCatalogue, "WR.registerMeta('ElevationProfile'", 'canonical Elevation metadata (AT canvas mount)');
present(registryCatalogue, "pluginId: 'map', tier: 'pro', galleryFeatured: true", 'canonical Elevation Map dependency and gallery priority');

// Trip Journal is Pro-tier (user request 2026-08): the plugin surface
// carries the tier so the plugin gating stays Pro everywhere (rail, hero
// 📓 chip, AT canvas widget). The journal is an Active-Trip widget ONLY —
// its dashboard surface was removed, so the gallery catalogue, the
// dashboard grid, and the plugin widget surfaces must NOT declare a
// slot-journal dashboard slot (the AT's recap card is slot-summary-at, which is
// the system plugin's core Trip Summary — not the journal's surface).
presentRe(fixture, /id: 'journal',\r?\n\s*tier: 'pro',/, 'plugin-surfaces.json5: journal is Pro-tier');
present(generatedCatalog, 'tier: "pro"', 'generated catalog carries pro tier');
for (const source of [fixture, generatedCatalog, dashboard, widgetCatalogue]) {
  absent(source, "slot: 'slot-journal'", 'journal dashboard widget surface');
  absent(source, "id: 'slot-journal'", 'journal gallery/grid slot entry');
}
absent(dashboard, "'slot-journal'", 'dashboard DW_ALL_SLOTS / plugin map');
absent(dashboard, "'Journal': 'slot-journal'", 'dashboard name→slot map');

// Pitch Guide is an Active-Trip widget owned by its own Pro plugin
// (2026-08 restore: the standalone `pitch` plugin was folded under
// `weather` for a season, then restored as id 'pitch', tier pro). The
// gallery catalogue, dashboard grid, and plugin widget surfaces must NOT
// declare a slot-pitch dashboard slot (the AT mounts it in
// slot-pitch-at). The canonical ESM metadata registry still carries the
// widget so the AT canvas can mount it, gated on the pitch plugin.
for (const source of [fixture, generatedCatalog, dashboard, widgetCatalogue]) {
  absent(source, "slot: 'slot-pitch'", 'pitch dashboard widget surface');
  absent(source, "id: 'slot-pitch'", 'pitch gallery/grid slot entry');
}
absent(dashboard, "'Pitch': 'pitch'", 'dashboard name→plugin map no longer routes Pitch');
absent(widgetsPanelSource, "'slot-pitch': 'Pitch'", 'dashboard gallery has no pitch preview mount');
present(registryCatalogue, "WR.registerMeta('Pitch'", 'canonical Pitch metadata (AT canvas mount)');

const persistence = read('src/widgets/widget-persistence.mjs');
const renderer = read('src/widgets/widget-renderer.mjs');
present(renderer, 'id="wg-reset"', 'widget-renderer renders the Reset visibility action');
present(renderer, "S.t('widget.gallery.reset'", 'widget-renderer labels Reset via i18n');
absent(renderer, 'id="wg-show-all"', 'widget-renderer no longer renders Show all in the overflow menu');
absent(renderer, 'id="wg-hide-all"', 'widget-renderer no longer renders Hide all in the overflow menu');
absent(renderer, 'wg-vis-actions"', 'widget-renderer no longer renders the toolbar wg-vis-actions group');
{
  const resetIdx = renderer.indexOf('id="wg-reset"');
  const popoverIdx = renderer.indexOf('id="wg-overflow-popover"');
  if (resetIdx === -1 || popoverIdx === -1 || resetIdx < popoverIdx) {
    throw new Error('Reset visibility must live inside the ⋯ overflow popover (#wg-overflow-popover)');
  }
}
absent(renderer, 'wg-bulk-hide', 'widget-renderer');
absent(renderer, 'wg-bulk-clear', 'widget-renderer');
absent(renderer, 'wg-select-all-cb', 'widget-renderer');
absent(renderer, 'panel-card-chk', 'widget-renderer');
absent(renderer, 'wg-td-chk', 'widget-renderer');
absent(widgetsPanelSource, "container.querySelector('#wg-show-all')", 'WidgetsPanel no longer wires Show all');
absent(widgetsPanelSource, "container.querySelector('#wg-hide-all')", 'WidgetsPanel no longer wires Hide all');
present(widgetsPanelSource, "container.querySelector('#wg-reset')", 'WidgetsPanel wires the Reset visibility action');
present(widgetsPanelSource, 'function _setAllVisibility(container, opts, on)', 'WidgetsPanel defines the shared bulk-visibility helper');
present(widgetsPanelSource, 'window.__wg.isLocked', 'bulk visibility respects Pro-lock gates');

// PR-N: the preview modal's real-widget mount crashed with a ReferenceError
// because _SLOT_TO_WIDGET_NAME / _WIDGET_DUMMY_PROPS were deleted during the
// Phase 165 decomposition while _buildSlotElement still referenced them —
// every mount rejected and the modal always showed the static preview. The
// maps are restored (aligned to DashboardView data-widget names) and the
// slot-name resolution is centralized in _resolveWidgetName.
present(widgetsPanelSource, 'var _SLOT_TO_WIDGET_NAME = {', 'WidgetsPanel restores the slot→widget-name map');
present(widgetsPanelSource, "'slot-stats': 'LifetimeStats',", 'canonical map resolves stats→LifetimeStats (not naive Stats)');
present(widgetsPanelSource, "'slot-history': 'TripHistory',", 'canonical map resolves history→TripHistory');
present(widgetsPanelSource, "'slot-map': 'DashboardMap',", 'canonical map resolves map→DashboardMap');
// User requests: Gear Pack AND Pack Weight are Active-Trip widgets only —
// the dashboard gallery must NOT resolve them (no dashboard slot exists).
absent(widgetsPanelSource, "'slot-pack-weight': 'PackWeightSummary',", 'canonical map no longer resolves pack-weight (Active-Trip-only)');
absent(widgetsPanelSource, "'slot-gearpack'", 'dashboard gallery has no slot-gearpack preview mount');
// User request: Elevation Profile is Active-Trip-only — the gallery must
// NOT resolve a preview mount for it (no dashboard slot exists).
absent(widgetsPanelSource, "'slot-elevation': 'ElevationProfile',", 'canonical map no longer resolves elevation (Active-Trip-only)');
present(widgetsPanelSource, "'slot-hydration': 'HydrationTracker',", 'canonical map resolves hydration→HydrationTracker');
present(widgetsPanelSource, 'var _WIDGET_DUMMY_PROPS = {', 'WidgetsPanel restores the dummy-props seed map');
present(widgetsPanelSource, 'function _resolveWidgetName(id)', 'slot-name resolution is centralized in _resolveWidgetName');
present(widgetsPanelSource, 'var wName = _resolveWidgetName(widget.id);', 'preview open uses the canonical name resolver');

// PR-N 2026-08: the preview modal's Compact toggle is the widget's REAL
// mini version, not a CSS crop of the full widget. Compact switches the
// mounted slot to data-widget-state="mini" via WidgetRegistry.setWidgetState
// (the same call the dashboard collapse action uses) so every widget's
// designed .widget-mini-preview renders. The old mask-based crop rule must
// not return, and the mounted slot must be tracked for state switching.
present(widgetsPanelSource, 'function _applyPreviewState(size)', 'WidgetsPanel defines the preview state applier');
present(widgetsPanelSource, "registry.setWidgetState(slot, size === 'compact' ? 'mini' : 'expanded');", 'compact preview switches the mounted widget to its real mini state');
present(widgetsPanelSource, '_previewOverlayEl._previewMountedSlot = slot;', 'preview tracks the mounted slot for state switching');
present(widgetsPanelSource, "_applyPreviewState('compact');", 'preview defaults a fresh mount to the mini state');
present(widgetsPanelSource, "_buildRealisticPreview(widget, 'compact')", 'static-fallback compact renders a designed mini variant (no cut-off)');
present(widgetsPanelSource, "_buildRealisticPreview(w, size)", 'fallback builder is size-aware');
absent(widgetsPanelSource, 'mask-image: linear-gradient(to bottom, black 50%, transparent 100%)', 'WidgetsPanel (no CSS-crop compact mode — mini is a real state)');

// User request: the preview dialog was too dark — the modal now carries a
// blue-violet gradient + a 2px accent top edge driven by the previewed
// widget's accent (--pv-accent set at open time).
present(widgetsPanelSource, 'linear-gradient(145deg, #1b2340 0%, #131a33 55%, #0d1226 100%)', 'preview modal has the blue-violet gradient (not flat near-black)');
present(widgetsPanelSource, 'border-top: 2px solid var(--pv-accent', 'preview modal top edge uses the widget accent');
present(widgetsPanelSource, "modal.style.setProperty('--pv-accent', widget.accent)", 'preview open stamps --pv-accent from the widget accent');

// User request: the preview modal closes via an X button at the top-right
// of the header — the footer "Close" button was removed. The X keeps the
// canonical header-button chrome (32x32, red-tinted hover) and the same
// #wg-pv-btn-close id so the existing click wiring still resolves.
present(widgetsPanelSource, 'class="wg-preview-modal-close" id="wg-pv-btn-close"', 'preview header has the X close button (top-right)');
present(widgetsPanelSource, "t('widget.gallery.close'", 'X close button labels via i18n (widget.gallery.close)');
absent(widgetsPanelSource, 'wg-preview-modal-footer', 'WidgetsPanel (footer Close button removed)');
absent(widgetsPanelSource, 'wg-preview-modal-btn-close', 'WidgetsPanel (old footer close-button class removed)');

absent(widgetsPanelSource, 'wg-bulk-hide', 'WidgetsPanel');
absent(widgetsPanelSource, 'wg-select-all-cb', 'WidgetsPanel');
absent(widgetsPanelSource, '_updateBulkBar', 'WidgetsPanel');
absent(widgetsPanelSource, 'wireSelectAll', 'WidgetsPanel');
present(persistence, 'enabledWidgets: _enabledWidgets,', 'widget-persistence exposes enabledWidgets');
present(persistence, 'galleryWidgets: _galleryWidgets,', 'widget-persistence exposes the full gallery catalogue');
present(persistence, 'isPluginUnavailable: _isPluginUnavailable,', 'widget-persistence exposes dependency availability');
present(persistence, 'if (_isLocked(w) || _isPluginUnavailable(w)) return;', 'widget-persistence blocks unavailable widget toggles');
present(persistence, 'window.globalRefreshSidebarBadges', 'widget-persistence refreshes the Widgets rail badge after toggles');
present(persistence, 'isLocked: _isLocked,', 'widget-persistence exposes isLocked');
present(renderer, 'window.__wg.enabledWidgets', 'widget-renderer filters the gallery to enabled-plugin widgets');
present(renderer, 'window.__wg.isPluginUnavailable', 'widget-renderer still gates unavailable-plugin widgets defensively');
present(renderer, 'var lockHint = dependencyLocked', 'widget-renderer labels unavailable widgets with their dependency');
present(renderer, "(dependencyLocked ? lockHint : S.t('widget.gallery.pro', 'Pro'))", 'widget-renderer renders dependency lock badge');
present(renderer, 'window.__wg.isLocked', 'widget-renderer gates Pro widgets via isLocked');
present(renderer, 'wg-pro-badge', 'widget-renderer renders Pro badge');
present(renderer, 'wg-card--locked', 'widget-renderer renders locked card state');
present(renderer, 'window.globalRefreshSidebarBadges', 'widget-renderer reconciles the Widgets rail badge on render');

// User request: the grid card's selection check moved from the right edge to
// the head's leading slot, and only appears on hover / keyboard focus /
// selection (always visible on touch). It keeps its 28px slot while hidden so
// revealing it cannot reflow the icon and title.
{
  const headIdx = renderer.indexOf('<div class="wg-card-head">');
  const checkIdx = renderer.indexOf('class="wg-select-check', headIdx);
  const iconIdx = renderer.indexOf('class="wg-card-icon"', headIdx);
  if (headIdx === -1 || checkIdx === -1 || iconIdx === -1 || !(checkIdx < iconIdx)) {
    throw new Error('the grid card selection check must lead the card head, before the icon');
  }
}
present(widgetsPanelSource, '.wg-card .wg-select-check {', 'WidgetsPanel hides the card check at rest');
present(widgetsPanelSource, '.wg-card:hover .wg-select-check,', 'WidgetsPanel reveals the card check on hover');
present(widgetsPanelSource, '.wg-card:focus-within .wg-select-check,', 'keyboard focus reveals the card check');
present(widgetsPanelSource, '.wg-card .wg-select-check[aria-pressed="true"],', 'selected cards keep their check visible');
present(widgetsPanelSource, '.wg-card .wg-select-check { opacity: 1; pointer-events: auto; }', 'touch devices always show the card check');

// User request: the 👁 inspect/preview button is redundant with the card
// tap (the whole card opens the preview) — removed from grid cards, its
// CSS, and its event bindings.
absent(renderer, 'wg-inspect-btn', 'widget-renderer');
absent(renderer, 'data-inspect', 'widget-renderer');
absent(widgetsPanelSource, 'wg-inspect-btn', 'WidgetsPanel');
absent(widgetsPanelSource, 'data-inspect', 'WidgetsPanel');
// Table view: every meaningful column sorts (Dash/Trip by visibility
// state) and the grouped headers span the full row width via an inner
// flex wrapper instead of collapsing into one column.
present(renderer, 'data-sort="dash"', 'widget-renderer table Dash column is sortable');
present(renderer, 'data-sort="trip"', 'widget-renderer table Trip column is sortable');
present(renderer, "_sortWidgets(filtered, sortField, sortDir, visState)", 'widget-renderer passes visibility state into table sorting');
present(renderer, 'wg-group-head-inner', 'widget-renderer table group head uses the full-width inner wrapper');
present(persistence, "_surfaceSortRank(a, field, visState)", 'widget-persistence sorts Dash/Trip columns by surface visibility');
// Preview dialog localization: the size toggle, hints, and full-view
// errors route through _s (were hardcoded English).
present(widgetsPanelSource, "_s('widget.gallery.size.compact'", 'WidgetsPanel preview size buttons are localized');
present(widgetsPanelSource, "_s('widget.gallery.pv.hintMini'", 'WidgetsPanel preview mini hint is localized');
present(widgetsPanelSource, "_s('widget.gallery.pv.hintFull'", 'WidgetsPanel preview full hint is localized');
present(widgetsPanelSource, "_s('widget.gallery.pv.fullFailed'", 'WidgetsPanel full-widget render error is localized');

// Runtime regression: the full renderer HIDES widgets whose owning plugin
// is disabled (Map disabled → Saved Routes card is absent). Load the real
// catalogue source into the same VM before loading the renderer so this
// catches catalogue/load-order regressions as well as the filter behavior.
// Saved Routes is used as the Map-owned Pro probe — Elevation Profile is
// Active-Trip-only and no longer lives in the dashboard gallery.
{
  const catalogueExecutable = widgetCatalogue
    .replace(/^<!--[\s\S]*?-->/, '')
    .replace(/<script>|<\/script>/g, '');
  const rendererExecutable = renderer
    .replace(/^<!--[\s\S]*?-->/, '')
    .replace(/<script>|<\/script>/g, '');
  const rendererWindow = {
    _sharedPanel: { t: (_key, fallback) => fallback },
    __wg: {
      loadVis: () => ({ 'slot-saved-routes': false }),
      buildCategories: () => [{ id: 'all', label: 'All', count: 1 }],
      sortWidgets: (items) => items.slice(),
      galleryWidgets: () => rendererWindow.__WIDGETS_CATALOGUE.slice(),
      // Map is DISABLED → Saved Routes must be filtered out by the gallery.
      enabledWidgets: () => rendererWindow.__WIDGETS_CATALOGUE.filter((item) => item.pluginId !== 'map'),
      isLocked: () => true,
      isPluginUnavailable: (w) => !!w && w.pluginId === 'map',
      surfaceKeys: (w, surface) => {
        if (surface === 'dash') return w && w.dashboardSlot === null ? [] : [w.id];
        return w && w.tripSlot ? (Array.isArray(w.tripSlot) ? w.tripSlot : [w.tripSlot]) : [];
      },
      isVisibleOnSurface: (w, surface, vis) => {
        if (surface === 'dash') return w && w.dashboardSlot === null ? null : !!vis[w.id];
        return w && w.tripSlot ? vis[w.tripSlot] !== false : null;
      },
    },
    __wgSort: {
      field: 'name',
      dir: 'asc',
      persistedView: '',
      persistedCategory: '',
      collapsedGroups: {},
    },
  };
  const rendererSandbox = { window: rendererWindow, console };
  vm.createContext(rendererSandbox);
  vm.runInContext(catalogueExecutable, rendererSandbox);
  const savedRoutes = rendererWindow.__WIDGETS_CATALOGUE.find((item) => item.id === 'slot-saved-routes');
  if (!savedRoutes || savedRoutes.pluginId !== 'map' || savedRoutes.tier !== 'pro' || savedRoutes.galleryFeatured !== true) {
    throw new Error('real widget catalogue does not expose the expected Map-owned Saved Routes metadata');
  }
  vm.runInContext(rendererExecutable, rendererSandbox);
  const container = { innerHTML: '' };
  rendererSandbox.window.__wgRender.render(container, { view: 'grid', category: 'all' });
  if (container.innerHTML.includes('data-widget-id="slot-saved-routes"')) {
    throw new Error('full widget gallery still shows the Map-disabled Saved Routes card');
  }
}

// Runtime regression: with Map ENABLED the Saved Routes card renders
// (Pro-tier cards stay visible for basic users, marked locked rather than
// omitted).
{
  const catalogueExecutable = widgetCatalogue
    .replace(/^<!--[\s\S]*?-->/, '')
    .replace(/<script>|<\/script>/g, '');
  const rendererExecutable = renderer
    .replace(/^<!--[\s\S]*?-->/, '')
    .replace(/<script>|<\/script>/g, '');
  const rendererWindow = {
    _sharedPanel: { t: (_key, fallback) => fallback },
    __wg: {
      loadVis: () => ({ 'slot-saved-routes': false }),
      buildCategories: () => [{ id: 'all', label: 'All', count: 1 }],
      sortWidgets: (items) => items.slice(),
      galleryWidgets: () => rendererWindow.__WIDGETS_CATALOGUE.slice(),
      enabledWidgets: () => rendererWindow.__WIDGETS_CATALOGUE.slice(),
      isLocked: (w) => !!w && w.tier === 'pro',
      isPluginUnavailable: () => false,
      surfaceKeys: (w, surface) => {
        if (surface === 'dash') return w && w.dashboardSlot === null ? [] : [w.id];
        return w && w.tripSlot ? (Array.isArray(w.tripSlot) ? w.tripSlot : [w.tripSlot]) : [];
      },
      isVisibleOnSurface: (w, surface, vis) => {
        if (surface === 'dash') return w && w.dashboardSlot === null ? null : !!vis[w.id];
        return w && w.tripSlot ? vis[w.tripSlot] !== false : null;
      },
    },
    __wgSort: {
      field: 'name',
      dir: 'asc',
      persistedView: '',
      persistedCategory: '',
      collapsedGroups: {},
    },
  };
  const rendererSandbox = { window: rendererWindow, console };
  vm.createContext(rendererSandbox);
  vm.runInContext(catalogueExecutable, rendererSandbox);
  vm.runInContext(rendererExecutable, rendererSandbox);
  const container = { innerHTML: '' };
  rendererSandbox.window.__wgRender.render(container, { view: 'grid', category: 'all' });
  if (!container.innerHTML.includes('data-widget-id="slot-saved-routes"')) {
    throw new Error('full widget gallery omitted the Map-enabled Saved Routes card');
  }
  if (!container.innerHTML.includes('wg-card--locked')) {
    throw new Error('full widget gallery did not mark Pro-locked Saved Routes as locked');
  }
}

// Runtime regression: the selection-based bulk bar (Select-all checkbox,
// per-card checkboxes, Hide-selected / Clear) was REMOVED (PR-N 2026-08)
// in favour of selection/bulk controls in the gallery UI (and Show all / Hide all
// were later removed from the overflow menu). The gallery must render neither
// the old bulk bar IDs nor the removed overflow visibility actions.
{
  const catalogueExecutable = widgetCatalogue
    .replace(/^<!--[\s\S]*?-->/, '')
    .replace(/<script>|<\/script>/g, '');
  const rendererExecutable = renderer
    .replace(/^<!--[\s\S]*?-->/, '')
    .replace(/<script>|<\/script>/g, '');
  const rendererWindow = {
    _sharedPanel: { t: (_key, fallback) => fallback },
    __wg: {
      loadVis: () => ({}),
      buildCategories: () => [{ id: 'all', label: 'All', count: 1 }],
      sortWidgets: (items) => items.slice(),
      galleryWidgets: () => rendererWindow.__WIDGETS_CATALOGUE.slice(),
      enabledWidgets: () => rendererWindow.__WIDGETS_CATALOGUE.slice(),
      isLocked: () => false,
      isPluginUnavailable: () => false,
      surfaceKeys: (w, surface) => {
        if (surface === 'dash') return w && w.dashboardSlot === null ? [] : [w.id];
        return w && w.tripSlot ? (Array.isArray(w.tripSlot) ? w.tripSlot : [w.tripSlot]) : [];
      },
      isVisibleOnSurface: (w, surface, vis) => {
        if (surface === 'dash') return w && w.dashboardSlot === null ? null : !!vis[w.id];
        return w && w.tripSlot ? vis[w.tripSlot] !== false : null;
      },
    },
    __wgSort: {
      field: 'name',
      dir: 'asc',
      persistedView: '',
      persistedCategory: '',
      collapsedGroups: {},
    },
  };
  const rendererSandbox = { window: rendererWindow, console };
  vm.createContext(rendererSandbox);
  vm.runInContext(catalogueExecutable, rendererSandbox);
  vm.runInContext(rendererExecutable, rendererSandbox);
  const container = { innerHTML: '' };
  rendererSandbox.window.__wgRender.render(container, { view: 'grid', category: 'all' });
  if (container.innerHTML.includes('wg-bulk-hide') ||
      container.innerHTML.includes('wg-bulk-clear') ||
      container.innerHTML.includes('wg-select-all-cb')) {
    throw new Error('legacy selection-based bulk bar controls must NOT be rendered');
  }
  if (container.innerHTML.includes('panel-card-chk')) {
    throw new Error('legacy per-card selection checkboxes must NOT be rendered');
  }
  // Overflow menu no longer exposes bulk Show all / Hide all; Reset visibility remains.
  if (container.innerHTML.includes('id="wg-show-all"') ||
      container.innerHTML.includes('id="wg-hide-all"')) {
    throw new Error('⋯ overflow menu must NOT expose Show all / Hide all bulk visibility actions');
  }
  if (!container.innerHTML.includes('id="wg-reset"')) {
    throw new Error('⋯ overflow menu must expose Reset visibility action');
  }
}

// Runtime regression: a valid visibility toggle refreshes the sidebar badge,
// while a locked widget cannot change visibility or trigger a refresh.
const persistenceExecutable = persistence
  .replace(/^<!--[\s\S]*?-->/, '')
  .replace(/<script>|<\/script>/g, '');
const visibilityStore = {};
let sidebarRefreshes = 0;
const persistenceWindow = {
  __WIDGETS_CATALOGUE: [
    { id: 'slot-basic', pluginId: 'weather', type: 'grid', hideDefault: true },
    { id: 'slot-hydration', pluginId: 'nutrition', tier: 'pro', type: 'grid', hideDefault: true },
  ],
  __WIDGET_CAT_LABELS: {},
  __WIDGET_PLUGIN_LABELS: {},
  _sharedPanel: { t: (_key, fallback) => fallback },
  globalIsPluginEnabled: (pluginId) => pluginId !== 'nutrition',
  globalGetUserTier: () => 'basic',
  globalRefreshSidebarBadges: () => { sidebarRefreshes++; },
  globalArrangeDashboardWidgets: () => {},
};
persistenceWindow.localStorage = {
  getItem: (key) => Object.prototype.hasOwnProperty.call(visibilityStore, key) ? visibilityStore[key] : null,
  setItem: (key, value) => { visibilityStore[key] = String(value); },
  removeItem: (key) => { delete visibilityStore[key]; },
};
const persistenceSandbox = {
  window: persistenceWindow,
  localStorage: persistenceWindow.localStorage,
  document: { getElementById: () => null },
  setTimeout,
  clearTimeout,
  console,
};
vm.createContext(persistenceSandbox);
vm.runInContext(persistenceExecutable, persistenceSandbox);
persistenceSandbox.window.__wg.softToggle(null, 'slot-basic');
if (sidebarRefreshes !== 1 || !JSON.parse(visibilityStore.td_widget_visibility)['slot-basic']) {
  throw new Error('widget-persistence runtime toggle did not refresh the sidebar badge exactly once');
}
persistenceSandbox.window.__wg.softToggle(null, 'slot-hydration');
if (sidebarRefreshes !== 1 || Object.prototype.hasOwnProperty.call(JSON.parse(visibilityStore.td_widget_visibility), 'slot-hydration')) {
  throw new Error('locked Hydration widget changed visibility or refreshed the sidebar badge');
}

// ── Widget Gallery ⋯ overflow persistence + default group-by ─────────
// User request: the gallery's ⋯ menu selections must persist, and group-by
// Plugin is the default. The persistence module owns the canonical keys
// (td_widget_view / td_widget_category / td_widget_groupby) and the save
// helpers; WidgetsPanel.html must route every write through them instead of
// referencing undefined local VIEW_KEY/CATEGORY_KEY (which silently threw
// in the try/catch and never persisted).
present(persistence, "var GROUPBY_KEY = 'td_widget_groupby';", 'widget-persistence defines the td_widget_groupby key');
present(persistence, 'saveViewPref: _saveViewPref,', 'widget-persistence exposes saveViewPref');
present(persistence, 'saveCategoryPref: _saveCategoryPref,', 'widget-persistence exposes saveCategoryPref');
present(persistence, 'saveGroupByPref: _saveGroupByPref,', 'widget-persistence exposes saveGroupByPref');
present(persistence, 'persistedGroupBy: _persistedGroupBy,', 'widget-persistence mirrors persistedGroupBy on __wgSort');
present(widgetsPanelSource, '_saveViewPref(val);', 'WidgetsPanel persists the view choice via __wg.saveViewPref');
present(widgetsPanelSource, '_saveGroupByPref(val);', 'WidgetsPanel persists the group-by choice via __wg.saveGroupByPref');
present(widgetsPanelSource, '_saveCategoryPref(opts.category);', 'WidgetsPanel persists the category chip via __wg.saveCategoryPref');
present(widgetsPanelSource, "window._wgGroupBy = window.__wgSort.persistedGroupBy || 'plugin';", 'WidgetsPanel fresh-open default group-by reads persisted value, falls back to plugin');
present(widgetsPanelSource, "window.globalRenderWidgetGallery(container, {});", 'WidgetsPanel legacy inline init no longer hard-defaults view/category');
present(renderer, "var groupBy = opts.groupBy || window._wgGroupBy || persistedGroupBy || 'plugin';", 'renderer default group-by is plugin (falls back through persisted value)');

// Runtime: the persistence module's save helpers write the canonical keys
// and update the live __wgSort mirror (so the renderer's next read sees the
// persisted group-by immediately).
{
  const subWindow = {
    __WIDGETS_CATALOGUE: [],
    __WIDGET_CAT_LABELS: {},
    __WIDGET_PLUGIN_LABELS: {},
    _sharedPanel: { t: (_key, fallback) => fallback },
    globalIsPluginEnabled: () => true,
    globalGetUserTier: () => 'basic',
  };
  const subStore = {};
  subWindow.localStorage = {
    getItem: (key) => Object.prototype.hasOwnProperty.call(subStore, key) ? subStore[key] : null,
    setItem: (key, value) => { subStore[key] = String(value); },
    removeItem: (key) => { delete subStore[key]; },
  };
  const subSandbox = {
    window: subWindow,
    localStorage: subWindow.localStorage,
    document: { getElementById: () => null },
    setTimeout,
    clearTimeout,
    console,
  };
  vm.createContext(subSandbox);
  vm.runInContext(persistenceExecutable, subSandbox);
  subSandbox.window.__wgSort.saveGroupBy('plugin');
  subSandbox.window.__wgSort.saveView('table');
  subSandbox.window.__wgSort.saveCategory('gear');
  const readBack = subSandbox.window.__wgSort;
  if (subStore.td_widget_groupby !== 'plugin' || subStore.td_widget_view !== 'table' || subStore.td_widget_category !== 'gear') {
    throw new Error('widget-persistence save helpers did not write the canonical td_widget_* keys');
  }
  if (readBack.persistedGroupBy !== 'plugin' || readBack.persistedView !== 'table' || readBack.persistedCategory !== 'gear') {
    throw new Error('widget-persistence __wgSort mirror did not refresh after save helpers');
  }
}

// PR-N 2026-08: every registered active-trip widget must ship a designed
// mini version (.widget-mini-preview block inside a .widget wrapper with a
// .w-h header) so the ⋯ collapse menu / mini state shows a real mini card
// instead of a cut-off full render. WidgetRegistry.setWidgetState preserves
// exactly .w-h + .widget-mini-preview when collapsing.
// PR-N 2026-08 note: HydrationWidget was retired (2026-08) — the legacy
// Hydration full panel is gone; HydrationTracker is the canonical surface.
for (const atWidget of ['CelestialWidget', 'TimerWidget', 'DebriefWidget', 'GearPackWidget']) {
  const src = read('src/views/widgets/' + atWidget + '.mjs');
  present(src, 'widget-mini-preview', atWidget + ' ships a .widget-mini-preview mini version');
  // BaseWidget-based widgets generate the .w-h header dynamically via
  // BaseWidget.header(); the ov-card/at-card ones declare it inline.
  const isBaseWidget = atWidget === 'CelestialWidget';
  if (isBaseWidget) {
    present(src, 'BaseWidget.header(', atWidget + ' uses the BaseWidget .w-h header helper');
  } else {
    present(src, 'w-h', atWidget + ' declares a .w-h header (registry-preserved in mini state)');
  }
  // The card ROOT must carry the STANDALONE `widget` class — the shared
  // wrapper the registry and the mini contract key off. This used to be a
  // `class="widget` PREFIX match, which is not that: it is satisfied by
  // `class="widget-actions"` (Timer, Debrief) and by the
  // `class="widget-mini-preview"` block (Gear Pack), so the Gear Pack passed
  // this pin on its own preview row while its root was never checked. Tokens
  // are compared as a set instead. A BaseWidget-based widget is exempt for a
  // real reason, not for convenience: BaseWidget's own mount adds the wrapper,
  // and the `BaseWidget.header(` assertion above is its opt-in.
  const classTokens = (s) => (s.match(/class="[^"]*"/g) || [])
    .map((a) => a.slice('class="'.length, -1).split(/\s+/));
  if (!isBaseWidget && !classTokens(src).some((tokens) => tokens.indexOf('widget') !== -1)) {
    throw new Error(atWidget + ' opts into the shared .widget wrapper contract');
  }
}
// The registry must keep preserving .w-h + .widget-mini-preview when collapsing.
present(read('src/views/widgets/WidgetRegistry.mjs'), "!child.classList.contains('w-h')", 'WidgetRegistry preserves .w-h headers in mini state');
present(read('src/views/widgets/WidgetRegistry.mjs'), "!child.classList.contains('widget-mini-preview')", 'WidgetRegistry preserves .widget-mini-preview blocks in mini state');

// ── Dashboard-grid collapse contract (blank-mini regression) ─────────
// WidgetRegistry.setWidgetState('mini') hides every DIRECT child of the
// .widget wrapper except .w-h and .widget-mini-preview. Widgets that wrap
// header + mini preview + body inside a single root div (e.g. .pw-root)
// had their whole card hidden when collapsed. Every BaseWidget.container()
// body must start with the header and the collapsed preview must be the
// NEXT sibling (h + miniPreview, or h + an inline widget-mini-preview div).
const GRID_MINI_CONTRACT = {
  'MapWidget.mjs': /BaseWidget\.container\(\s*h\s*\+\s*miniPreview/g,
  'SavedRoutesWidget.mjs': /BaseWidget\.container\(\s*h\s*\+\s*miniPreview/g,
  'PackWeightSummaryWidget.mjs': /BaseWidget\.container\(\s*h\s*\+\s*miniPreview/g,
  'HydrationTrackerWidget.mjs': /BaseWidget\.container\(\s*h\s*\+\s*miniPreview/g,
  'ElevationProfileWidget.mjs': /BaseWidget\.container\(\s*h\s*\+\s*(miniPreview|'<div class="widget-mini-preview)/g,
};
for (const widgetFile of Object.keys(GRID_MINI_CONTRACT)) {
  const src = read('src/views/widgets/' + widgetFile);
  const containerCalls = (src.split('BaseWidget.container(').length - 1);
  const compliant = (src.match(GRID_MINI_CONTRACT[widgetFile]) || []).length;
  if (containerCalls !== compliant) {
    throw new Error(widgetFile + ': every BaseWidget.container() body must start with the header followed by the collapsed preview (h + miniPreview) so the mini row stays a direct .widget child — ' + containerCalls + ' container calls, ' + compliant + ' compliant');
  }
  present(src, 'class="widget-mini-preview', widgetFile + ' ships a .widget-mini-preview block (collapsed cards render blank without it)');
}

present(fixture, "tab: 'favourites'", 'locations plugin sidebar surfaces');
present(fixture, "tab: 'discovery'", 'locations plugin sidebar surfaces');
present(fixture, "panelId: 'favourites'", 'locations plugin inspector surfaces');
present(fixture, "panelId: 'discovery'", 'locations plugin inspector surfaces');
present(generatedCatalog, '"panelId":"favourites"', 'generated Favourites inspector surface');
present(generatedCatalog, '"panelId":"discovery"', 'generated Discovery inspector surface');
const locationsEntry = generatedCatalog.match(/\{ id: "locations"[\s\S]*?\n/);
if (!locationsEntry || !/surfaces:\s*\{[\s\S]*?"widget":\[\]/.test(locationsEntry[0])) {
  throw new Error('generated locations plugin does not have an empty widget surface');
}



// -- The Gear Checklist widget never existed, and its card said otherwise --
// The gallery offered a Gear Checklist card whose DASHBOARD scope switch read
// "on", while the Active Trip scope correctly read n/a. There was no
// GearChecklist widget implementation anywhere, and the dashboard template
// never emitted a #slot-gear-checklist element -- so the switch persisted
// td_widget_visibility for a key nothing read, for a slot that could never
// render, and toggling it did nothing at all (user report: "I do not think
// this is true. we do not have this widget shown in the dashboard").
//
// The gear checklist DATA is untouched: TripDialer, the Hydration widget and
// the Active Trip gear panel all still read td_gear_checklist. Only the
// standalone widget -- which was never built -- is gone.
for (const source of [fixture, generatedCatalog, dashboard, widgetsPanelSource, i18nDict]) {
  absent(source, 'slot-gear-checklist', 'retired Gear Checklist slot id');
}
// The catalogue carries an explanatory comment naming the removed slot on
// purpose (so the next reader knows why it is gone), so this check runs against
// the source with WHOLE-LINE comments blanked. Checking the commented source
// with two code-form markers was tried first and let a bare stray string
// through; this one form catches every shape at once - a re-added entry, a
// leftover map key, or a dangling literal.
//
// Only a // that BEGINS a line is stripped (this file has no block comments,
// and its string values carry no URLs), so a comment marker inside a quoted
// value can never be mistaken for a comment.
const catalogueCode = widgetCatalogue
  .split('\n')
  .map((line) => (/^\s*\/\//.test(line) ? '' : line))
  .join('\n');
absent(catalogueCode, 'slot-gear-checklist', 'Gear Checklist id anywhere in the catalogue code');
// …while the GENERIC guard below still covers the catalogue wholesale, in the
// same code-form way, so a phantom entry cannot return under another spelling.
absent(dashboard, "'GearChecklist'", 'dashboard slot->widget name map');
if (/\{ slot: 'slot-gear-checklist'/.test(fixture)) {
  throw new Error('plugin-surfaces.json5 still declares the Gear Checklist widget surface');
}
// No module was ever written for it, and none may appear: a catalogue entry
// with no implementation is exactly what produced the lying switch.
for (const rel of ['src/views/widgets/GearChecklistWidget.mjs', 'src/widgets/GearChecklistWidget.mjs']) {
  if (fs.existsSync(path.join(ROOT, rel))) throw new Error(rel + ' exists -- the catalogue entry must come back with it');
}
// ...but the ACTIVE TRIP gear surface is a different, real thing and stays:
// the gearManager plugin deployed sidebar tab is the AT gear panel.
present(generatedCatalog, '"mode":"deployed","tab":"gear","label":"Gear Checklist"', 'the real Active Trip gear tab is untouched');
// CANONICAL_IDS decides whether WidgetPersistence.save() PRESERVES a stale
// key. An id left in the list is a widget the app still believes in, so the
// retirement is incomplete while it is there.
absent(canonicalIds, 'slot-gear-checklist', 'canonical widget id list');


// -- The class-level guard: a catalogue entry may only claim a dashboard
//    slot the dashboard can actually render --
// This is the bug SHAPE, not this instance. A catalogue entry without an
// explicit "dashboardSlot: null" makes the gallery offer a Dashboard switch,
// and _surfaceKeys() in widget-persistence.mjs treats that as "available".
// With no matching <div id="slot-..."> in the dashboard template the switch
// is a control over a slot that will never mount, so it can only lie.
//
// Zero mismatches today. Any future entry added to the catalogue without
// adding its slot element to DashboardView.mjs fails here, naming the id.
const catalogueEntries = [...widgetCatalogue.matchAll(/\{ id: '(slot-[a-z0-9-]+)'([^}]*)\}/g)]
  .map((m) => ({ id: m[1], rest: m[2] }));
const dashboardSlotEls = new Set([...dashboard.matchAll(/<div id="(slot-[a-z0-9-]+)"/g)].map((m) => m[1]));
const phantomSlots = catalogueEntries
  .filter((e) => e.rest.indexOf('dashboardSlot: null') === -1)
  .filter((e) => !dashboardSlotEls.has(e.id))
  .map((e) => e.id);
if (phantomSlots.length) {
  throw new Error(
    'widget-catalogue.mjs declares a DASHBOARD scope for ' + phantomSlots.length
    + ' slot(s) the dashboard template never renders: ' + phantomSlots.join(', ')
    + '. The gallery would offer a switch that persists a visibility key for a slot that can never mount.'
    + ' Either add the <div id="..."> to DashboardView.mjs, or declare the entry Active-Trip-only with dashboardSlot: null.'
  );
}

console.log('retired-dashboard-widgets.tests.js: catalogue and retirement checks passed');

// ── Widget gallery group collapse persistence ─────────────────────
// Regression: when the user manually collapses a widget gallery group
// (table group head / grid section head), that choice is persisted and
// re-applied after a re-render. The previous bug was that the click handler
// only toggled the head/section class and hid rows as a side effect, so any
// full re-render (search, category change, view toggle, group-by change,
// Reset) rebuilt the DOM from the renderer and the collapse state was lost
// unless _applyCollapsedState had already been called for that group.
//
// The fix makes _applyCollapsedState the single authoritative applier
// (idempotent toggle('class', bool) for every known group) and has each
// click handler mutate the store and re-run _applyCollapsedState instead of
// touching the DOM directly.
{
  const SRC = widgetsPanelSource;

  // The authoritative applier must exist and must be idempotent (it must
  // toggle classes on a boolean, not only add them).
  present(SRC, 'function _applyCollapsedState(container)', 'WidgetsPanel defines the authoritative collapse applier');
  present(SRC, "row.classList.toggle('hidden', collapsed)", 'applier toggles row hidden class on a boolean');
  present(SRC, "head.classList.toggle('collapsed', collapsed)", 'applier toggles table group head collapsed class on a boolean');
  present(SRC, "section.classList.toggle('collapsed', collapsed)", 'applier toggles grid section collapsed class on a boolean');

  // Each click handler must mutate the single source of truth and re-run the
  // applier, rather than touching the DOM itself. Because the two handlers
  // now use identical three-line bodies, assert the unique handler-wiring
  // context (querySelectorAll + forEach) plus the store flip + save +
  // re-apply, and assert it appears twice (table + grid).
  {
    // The wiring context for EACH handler (querySelectorAll + forEach +
    // groupCat extraction). We assert each context once; the body assertion
    // below is counted twice by the occurrences check.
    present(
      SRC,
      "container.querySelectorAll('.wg-group-head').forEach(function (head) {\n        var groupCat = _groupKeyForTableHead(head);",
      'table group head wiring uses the key helper'
    );
    present(
      SRC,
      "container.querySelectorAll('.wg-grid-section-head').forEach(function (head) {\n        var groupCat = _groupKeyForGridHead(head);",
      'grid section head wiring uses the key helper'
    );
    // Count occurrences of the shared three-line body (should be 2: table +
    // grid). Using occurrences rather than a single present() keeps this
    // robust to whitespace differences between the two sites.
    {
      const bodyMarker = "_collapsedGroups[groupCat] = !_collapsedGroups[groupCat];\n          _saveCollapsePref();\n          _applyCollapsedState(container);";
      let count = 0, idx = -1;
      while ((idx = SRC.indexOf(bodyMarker, idx + 1)) !== -1) count++;
      if (count !== 2) throw new Error(
        'expected 2 click-handler bodies (table + grid), found ' + count
      );
    }
  }

  // The applier must run after the group handlers are wired, so a freshly
  // built DOM picks up any persisted collapse. Assert the placement relative
  // to the sortable-header wiring so the ordering is stable.
  {
    const applierMarker = '      _applyCollapsedState(container);\n\n      // ── Sortable column headers';
    if (SRC.indexOf(applierMarker) === -1) throw new Error(
      'applier runs after group handlers are bound (before sortable headers)'
    );
  }

  // The renderer must emit collapsed markup from the store so the initial
  // build (not only the post-render applier) reflects persisted collapse.
  // The grid/table builders live in widget-renderer.mjs and read
  // window.__wgSort.collapsedGroups. Both builders use the same expression.
  {
    const RENDERER_SRC = widgetRendererSrc;
    present(
      RENDERER_SRC,
      "var collapsed = !!collapsedGroups[grp.cat];",
      'grid builder computes collapsed from the store per group (grid)'
    );
    present(
      RENDERER_SRC,
      "var collapsed = !!collapsedGroups[grp.cat];",
      'table builder computes collapsed from the store per group (table)'
    );
  }

  // Load path: collapsed groups are restored from localStorage on init.
  // widget-persistence.mjs owns the load (it defines _collapsedGroups and
  // COLLAPSE_KEY). WidgetsPanel.html reads back via window.__wgSort.
  // Assert the owning module so the pin tracks the right source.
  {
    const PERSIST_SRC = widgetPersistenceSrc;
    present(
      PERSIST_SRC,
      "var collapseRaw = localStorage.getItem(COLLAPSE_KEY);\n        if (collapseRaw) _collapsedGroups = JSON.parse(collapseRaw) || {};",
      'widget-persistence loads persisted collapsed groups on init'
    );
  }
}
