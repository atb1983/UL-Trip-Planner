'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relativePath) => fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
const present = (source, marker, label) => {
  if (!source.includes(marker)) throw new Error(label + ' is missing ' + marker);
};
const absent = (source, marker, label) => {
  if (source.includes(marker)) throw new Error(label + ' unexpectedly contains ' + marker);
};

const component = read('src/components/PreferencesPanel.html');
const shell = read('src/views/index-shell.html');
const unitsPanel = read('src/panels/UnitsPanel.mjs');
const unitsCss = read('src/panels/UnitsPanel.css');
const apiKeysPanel = read('src/panels/ApiKeysPanel.mjs');
const apiKeysCss = read('src/panels/ApiKeysPanel.css');
const rightConfigCss = read('src/panels/RightConfigPanel.css');
const dictionary = read('js/i18n-dict.mjs');
const englishDictionary = dictionary.slice(dictionary.indexOf('\n  en: {'), dictionary.indexOf('\n  es: {'));
const spanishDictionary = dictionary.slice(dictionary.indexOf('\n  es: {'));
let checks = 0;
const checkPresent = (source, marker, label) => {
  present(source, marker, label);
  checks += 1;
};
const checkAbsent = (source, marker, label) => {
  absent(source, marker, label);
  checks += 1;
};
const rendererStart = component.indexOf('function getCondensedMarkup()');
const rendererEnd = component.indexOf('window.getMarkup = getMarkup;', rendererStart);
if (rendererStart < 0 || rendererEnd < 0) {
  throw new Error('Could not isolate getCondensedMarkup()');
}
const renderer = component.slice(rendererStart, rendererEnd);
const apiOverviewRendererStart = component.indexOf('function renderApiKeysPanel(');
const apiOverviewRendererEnd = component.indexOf('\n  function ', apiOverviewRendererStart + 1);
if (apiOverviewRendererStart < 0 || apiOverviewRendererEnd < 0) {
  throw new Error('Could not isolate renderApiKeysPanel()');
}
const apiOverviewRenderer = component.slice(apiOverviewRendererStart, apiOverviewRendererEnd);

[
  ['<section class="pref-condensed-hero"', 'canonical condensed hero'],
  ['class="pref-condensed-stats"', 'condensed summary stats'],
  ['class="panel-btn panel-btn-primary panel-open-full-btn pref-condensed-expand"', 'canonical full-settings CTA'],
  ['data-pref-expand', 'full-settings interaction hook'],
  ['data-pref-chip', 'quick-jump interaction hook'],
  ['class="pref-chip', 'canonical quick-jump chip'],
  ['data-i18n="preferences.condensed.workspace"', 'workspace i18n hook'],
  ['data-i18n="preferences.condensed.apiKeysReady"', 'API-key stat i18n hook'],
  ['data-i18n="preferences.condensed.extensions"', 'extensions stat i18n hook'],
  ['class="pref-condensed-api-status"', 'API status summary'],
  ['class="pref-section-heading"', 'full-panel section heading layout'],
  ['class="pref-section-actions"', 'wrapping section actions'],
  ['class="pref-section-actions pref-section-actions--plugins"', 'compact Extensions action rail'],
  ['class="pref-api-overview-grid"', 'compact API overview grid'],
  ["'pref-api-overview-card'", 'compact API provider card (dynamic class concat)'],
  ['data-api-overview-card="', 'API provider card data hook'],
  ['data-api-overview-status="', 'API overview verification status'],
  ['data-api-overview-configure="', 'API overview Configure action'],
  // Disabled-plugin gating for API key cards: all-owning-plugins-disabled
  // cards render read-only (dashed .is-disabled, locked status, disabled
  // Configure) and pro-tier plugin keys get an amber Pro badge.
  ['pref-api-overview-card.is-disabled', 'disabled API card class contract'],
  ['pref-api-overview-card.is-pro', 'pro-tier API card class contract'],
  ['pref-api-overview-pro', 'pro-tier API key badge'],
  ['is-locked', 'locked API status glyph'],
  ['_apiKeyCardState', 'API card plugin-enablement gate'],
  ['_apiKeyPluginEnabled', 'API card plugin-enabled helper'],
  ['data-i18n="preferences.apiKey.configure"', 'API overview Configure i18n hook'],
  ['class="pref-dev-actions"', 'developer action stack'],
  ['data-dev-action="tools"', 'delegated developer tools action'],
  ['data-dev-action="factory"', 'delegated factory reset action'],
  ['data-dev-action="cache"', 'delegated cache action'],
  ['pref-sidenav-item locked', 'locked Pro navigation state'],
  ['data-pro-locked="true"', 'Pro navigation upgrade state'],
  ['.pref-sidenav-item.locked:hover', 'locked navigation hover state'],
  ['@media (max-width: 680px)', 'narrow full-panel layout'],
  ['class="pref-collapse-btn"', 'canonical collapse controls'],
  ['class="wg-sec-chevron"', 'canonical chevron icon'],
  ['/* ── Compact section header refinement', 'compact section-header refinement'],
  ['padding-bottom: 6px;', 'compact header bottom spacing'],
  ['min-width: 44px;', 'wide chevron hit area'],
  ['height: 44px;', 'accessible chevron hit area height'],
  ['.pref-section-actions {', 'centered action rail'],
  ['.pref-section.collapsed .pref-collapse-btn .wg-sec-chevron', 'inner chevron collapsed rotation'],
  ['align-items: center;', 'vertically centered header controls'],
  ['class="pref-identity-header"', 'identity header class'],
  ['class="pref-identity-avatar"', 'identity avatar class'],
  ['class="pref-identity-image"', 'identity image class'],
  ['pref-identity-pro-pill', 'identity Pro badge class'],
  ['pref-identity-dev-pill', 'identity developer badge class'],
  ['data-pref-identity-image', 'delegated avatar fallback hook'],
  ['data-open-inspector="units"', 'Unit Preferences inspector CTA'],
  ['data-i18n="preferences.units.open"', 'Unit Preferences CTA i18n hook'],
  ['data-pref-view-switcher', 'top-level Preferences view switcher'],
  ['data-pref-view-option="grid"', 'global Grid view option'],
  ['data-pref-view-option="table"', 'global Table view option'],
  ['data-view-mode="${__initialViewMode}"', 'persisted initial view mode'],
  ['.pref-global-actions > * { margin-top: 0; margin-bottom: 0; }', 'view rail direct-child margin reset'],
  ['.pref-global-actions {\n          flex-wrap: wrap;', 'view rail flex wrapping contract'],
  ['align-content: center;', 'view rail centered flex lines'],
  ['.pref-view-switcher > * { margin-top: 0; margin-bottom: 0; }', 'view switcher direct-child margin reset'],
  ['--pref-search-control-height: 52px;', 'search row shared control height contract'],
  ['.pref-search-row > .pref-search-input-wrap,\n        .pref-search-row > .pref-view-switcher {', 'search row direct control sizing'],
  ['height: var(--pref-search-control-height);', 'search row control explicit height'],
  ['.pref-search-row .search-input-canonical {', 'search input row-scoped sizing'],
  ['height: 100%;', 'search input fills shared control height'],
  ['.pref-search-row .pref-search-icon {\n          line-height: 1;', 'search icon baseline normalization'],
  ['height: 100%;\n          display: inline-flex;\n          align-items: center;', 'search icon fills and centers in wrapper'],
  ['width: 44px; height: 44px; display: none;', 'search clear control touch target'],
  ['.pref-view-switcher button {\n          width: auto;', 'view switcher button width reset'],
  ['height: 100%;\n          min-width: 44px;', 'view options fill shared switcher height'],
  ['min-height: 44px;', 'accessible view option touch target'],
  ['grid-template-columns: repeat(2, minmax(0, 1fr)) !important;', 'fixed desktop two-column Preferences grid'],
  ['grid-auto-rows: auto;', 'content-sized Preferences grid rows'],
  ['grid-template-rows: none;', 'mobile natural card rows'],
  ['.pref-card-grid--2col > .pref-tile {', 'compact Preferences grid cards'],
  ['min-height: 0;', 'no forced tile minimum height'],
  ['.pref-card-grid--2col > .pref-tile .pref-tile-open-btn {', 'compact Preferences actions'],
  ['margin-top: 8px !important;', 'compact CTA spacing'],
  ['width: auto;\n          min-height: 44px;', 'content-width accessible tile CTA'],
  ['.pref-root[data-view-mode="table"] .pref-tile-open-btn', 'Table mode action alignment'],
  ['.pref-root[data-view-mode="table"] .pref-tile-body {', 'Table mode stretched tile body'],
  ['align-self: flex-start;', 'consistent action alignment'],
  ['.pref-section-actions--plugins {', 'horizontal Extensions action rail'],
  ['flex-wrap: nowrap;', 'single-line Extensions action rail'],
  ['@media (max-width: 560px)', 'narrow Extensions rail fallback'],
  ['.pref-section-actions--plugins {\n            flex-basis: 100%;', 'controlled narrow rail wrapping'],
  ['.pref-plugin-category > .pref-card-grid {', 'extension-category grid sizing scope'],
  ['grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr));', 'single-plugin categories preserve empty desktop tracks'],
  ['grid-auto-rows: minmax(228px, auto);', 'extension cards use a consistent minimum desktop row height without clipping'],
  ['.pref-plugin-category > .pref-card-grid > .pref-tile {', 'extension cards stay inside one grid track'],
  ['min-height: 228px;', 'extension cards keep a consistent minimum height'],
  ['height: auto;', 'extension cards can grow for wrapped content'],
  ['@media (max-width: 800px)', 'extension grid tablet breakpoint'],
  ['grid-template-columns: 1fr;\n            grid-auto-rows: minmax(228px, auto);', 'extension grid collapses to one fixed-width track'],
  ['@media (max-width: 560px)', 'extension grid narrow breakpoint'],
  ['grid-auto-rows: auto;\n          }\n          .pref-plugin-category > .pref-card-grid > .pref-tile', 'narrow extension cards return to natural grid rows'],
  ['grid-auto-rows: auto;\n          }\n          .pref-plugin-category > .pref-card-grid > .pref-tile {\n            height: auto;\n            min-height: 0;', 'narrow extension cards have no artificial minimum height'],
].forEach(([marker, label]) => checkPresent(component, marker, label));

// A sparse category must remain a normal one-track card. Keep this guard
// scoped to the extension-category grid rule so unrelated full-row layouts
// elsewhere in Preferences can still use grid-column spanning.
const extensionGridStart = component.indexOf('.pref-plugin-category > .pref-card-grid {');
const extensionGridEnd = component.indexOf('\n        .pref-card-grid--2col {', extensionGridStart);
if (extensionGridStart < 0 || extensionGridEnd < 0) throw new Error('Could not isolate extension-category grid CSS');
const extensionGridCss = component.slice(extensionGridStart, extensionGridEnd);
checkAbsent(extensionGridCss, 'grid-column:', 'single-plugin extension cards do not span the full category row');

// Plugin-card nesting regression: renderPrefTile owns the card/top/body
// closures, so plugin controls must be inserted before the top row closes.
const tileRendererStart = component.indexOf('function renderPrefTile(');
const tileRendererEnd = component.indexOf('\n  /**\n   * Resolve a plugin\'s icon', tileRendererStart);
if (tileRendererStart < 0 || tileRendererEnd < 0) throw new Error('Could not isolate renderPrefTile()');
const tileRenderer = component.slice(tileRendererStart, tileRendererEnd);
const tileTopStart = tileRenderer.indexOf('<div class="pref-tile-top">');
const controlSlot = tileRenderer.indexOf("${control || ''}");
const tileTopClose = tileRenderer.indexOf('</div>', controlSlot);
if (tileTopStart < 0 || controlSlot < tileTopStart || tileTopClose < controlSlot) {
  throw new Error('Plugin tile control slot is not inside the tile top row');
}
checks += 1;
checkPresent(tileRenderer, "${footer || ''}", 'plugin tile footer owned by tile renderer');
const pluginCardStart = component.indexOf('function renderPluginCard(');
const pluginCardEnd = component.indexOf('\n  function renderPluginsPanel(', pluginCardStart);
if (pluginCardStart < 0 || pluginCardEnd < 0) throw new Error('Could not isolate renderPluginCard()');
const pluginCardRenderer = component.slice(pluginCardStart, pluginCardEnd);
checkPresent(pluginCardRenderer, '<div class="pref-tile-actions">', 'plugin tile wraps status + Configure in a pinned bottom action row');
checkPresent(pluginCardRenderer, 'pref-tile-actions', 'plugin tile actions row carries the grid-view pin class');
checkPresent(component, '.pref-tile-actions .pref-plugin-configure {', 'Configure button aligns to the right inside the actions row');
checkPresent(component, '.pref-tile-top { display: flex; align-items: start; gap: 10px; flex-wrap: wrap; flex: 1 1 auto; }', 'tile top flexes to fill so the actions row pins to the bottom');
const keyStatusStart = component.indexOf('keyBadgeHtml = `');
const keyStatusEnd = component.indexOf('    const badgeText', keyStatusStart);
if (keyStatusStart < 0 || keyStatusEnd < 0) throw new Error('Could not isolate plugin key-status markup');
const keyStatusMarkup = component.slice(keyStatusStart, keyStatusEnd);
checkPresent(keyStatusMarkup, 'data-plugin-key-status=', 'plugin key-status container');
const keyStatusCloseCount = (keyStatusMarkup.match(/<\/div>/g) || []).length;
if (keyStatusCloseCount !== 2) {
  throw new Error('Expected key-status branches to close two local containers, found ' + keyStatusCloseCount);
}
checks += 1;
checkAbsent(keyStatusMarkup, '</div>\n        </div>\n        </div>\n      </div>', 'plugin key-status outer card closures');

checkAbsent(renderer, 'style="', 'condensed renderer inline styles');
checkAbsent(component, 'grid-template-rows: repeat(2, minmax(220px, 1fr));', 'forced desktop empty Preferences row');
const compactGridStart = component.indexOf('/* Core Preferences tiles stay equal within each occupied grid row');
const compactGridEnd = component.indexOf('\n        .pref-tile,', compactGridStart);
if (compactGridStart < 0 || compactGridEnd < 0) throw new Error('Could not isolate compact Preferences tile CSS');
const compactGridCss = component.slice(compactGridStart, compactGridEnd);
checkAbsent(compactGridCss, 'min-height: 220px;', 'forced Preferences tile minimum height');
checkAbsent(compactGridCss, 'margin-top: auto !important;', 'auto-pushed Preferences tile CTA');
checkAbsent(component, 'onclick=', 'full-panel inline click attributes');
checkAbsent(component, 'onerror=', 'inline avatar error handlers');
checkAbsent(component, 'style="', 'static Preferences inline style attributes');
[
  ['pref-plugin-key-status', 'extracted plugin key status class'],
  ['pref-tile-badge--basic', 'semantic Basic tier badge class'],
  ['pref-tile-badge--pro', 'semantic Pro tier badge class'],
  ['data-pref-card-state="pro-locked"', 'semantic Pro-locked card state'],
  ['data-pref-card-state="key-missing"', 'semantic missing-key card state'],
  ['tile.removeAttribute(' + "'data-pref-card-state'" + ')', 'verified key clears semantic card state'],
  ['pref-basic-mode-banner', 'extracted Basic mode banner class'],
  ['pref-support-copy', 'extracted Support copy class'],
  ['pref-tier-segmented', 'extracted tier switcher class'],
  ['pref-search-input-wrap', 'extracted search input wrapper class'],
  ['pref-surface-row', 'extracted detail surface row class'],
  ['data-surface-vis="', 'surface item visibility toggle hooks'],
  ['pref-surface-chip is-toggle', 'toggleable surface chip class'],
  ['is-hidden', 'surface chip hidden state class'],
  ['pref-surface-eye', 'surface chip eye glyph'],
  ["localStorage.setItem('sidebar_hide_' + key", 'sidebar toggle persists sidebar_hide_<tab>'],
  ["localStorage.setItem('td_widget_visibility'", 'widget toggle persists td_widget_visibility'],
  ["localStorage.setItem('badge_hide_' + key", 'badge toggle persists badge_hide_<id>'],
  ['globalSetSidebarItemVisibility', 'sidebar toggle refreshes the rail'],
  ['globalArrangeDashboardWidgets', 'widget toggle refreshes the dashboard grid'],
  ['globalUpdateStatusBadges', 'badge toggle refreshes status badges'],
  ['.pref-root [hidden] { display: none !important; }', 'scoped hidden-state rule'],
  ['window.__prefEnabledProExtensions', 'downgrade guard — enabled Pro extension counter'],
  ['window.__prefConfirmDowngrade', 'downgrade guard — confirm dialog helper'],
  ["window.__prefConfirmDowngrade(enabledPro, _runTierSwitch)", 'downgrade guard — switch deferred to confirm callback'],
  ["t('preferences.tier.downgrade.title'", 'downgrade dialog title i18n hook'],
  ["t('preferences.tier.downgrade.confirm'", 'downgrade dialog confirm label hook'],
  ["localStorage.getItem('plugin_' + p.id) === 'true'", 'downgrade counter reads plugin enable flags'],
  ['display: inline-flex;\n          align-items: center;\n          justify-content: center;\n          width: fit-content;', 'base .pref-btn inline-flex centered fit-content rule (legacy button stretch override)'],
  ["renderSubsection('preferences.plugins.basicTitle'", 'basic Extensions subsection reuses renderSubsection with count badge'],
  ["renderSubsection('preferences.plugins.proTitle'", 'pro Extensions subsection renders via renderSubsection'],
  ['gridId ? \'id="\' + gridId + \'"\' : \'\'', 'renderSubsection preserves optional grid id (ext-grid view toggle)']
].forEach(([marker, label]) => checkPresent(component, marker, label));
checkPresent(component, 'pref-plugin-table-row pref-plugin-table-row--in', 'Basic extension table rows render in the visible animation state (optional pro-locked suffix)');
checkPresent(component, '.pref-plugin-table-row { opacity: 0;', 'table-row initial animation state remains explicit');
checkPresent(component, '.pref-plugin-table-row--in { opacity: 1;', 'table-row visible animation state remains explicit');

// Table view revision: the Status column duplicated the on/off switch, so
// it was dropped. Rows now use a compact 4-column template (icon, name,
// tier, On) and single-line descriptions for uniform row height.
checkAbsent(component, 'pref-plugin-table-status', 'extension table rows no longer ship the duplicate Status column');
checkAbsent(component, 'pref-plugin-table-status-heading', 'table header no longer ships a Status heading');
checkPresent(component, 'grid-template-columns: 32px minmax(0, 1fr) 96px auto;', 'extension table uses the compact 4-column layout');
checkPresent(component, 'padding: 6px 10px;', 'extension table rows use tighter vertical padding');
checkPresent(component, 'white-space: nowrap; overflow: hidden; text-overflow: ellipsis;', 'extension table descriptions stay single-line with ellipsis');
checkPresent(englishDictionary, "preferences.tier.downgrade.title", 'downgrade title i18n key (en)');
checkPresent(englishDictionary, "preferences.tier.downgrade.confirm", 'downgrade confirm label i18n key (en)');
checkPresent(spanishDictionary, "preferences.tier.downgrade.title", 'downgrade title i18n key (es)');
checkPresent(spanishDictionary, "preferences.tier.downgrade.confirm", 'downgrade confirm label i18n key (es)');
checkAbsent(component, 'data-open-inspector="font-size" style="margin-top: 8px;"', 'inline Font Size action spacing');
checkAbsent(component, 'data-open-inspector="language" style="margin-top: 8px;"', 'inline Language action spacing');
checkAbsent(component, 'data-open-inspector="color-tint" style="margin-top: 8px;"', 'inline Color Tint action spacing');
checkAbsent(component, 'VALIDATION_TONE_CSS', 'obsolete inline validation tone constants');
checkAbsent(component, 'VALIDATION_INPUT_BORDER', 'obsolete inline validation border constants');
checkAbsent(component, 'currentSettingsUnit', 'obsolete inline unit state read');
checkAbsent(component, 'id="ext-view-toggle"', 'Extensions-only view toggle');
checkAbsent(component, 'id="ext-view-toggle"', 'duplicate local view toggle');
checkPresent(component, "localStorage.getItem('pref_view_mode')", 'shared view mode persistence read');
checkPresent(component, "localStorage.setItem('pref_view_mode', viewMode)", 'shared view mode persistence write');
checkPresent(component, 'window.wirePreferencesViewToggle', 'shared view mode handler');
checkPresent(component, 'grid-template-columns: minmax(0, 1fr) auto auto;', 'table-mode API/plugin record columns');
checkPresent(component, 'grid-template-columns: 36px minmax(0, 1fr);', 'narrow table-mode record columns');
checkPresent(component, '.pref-switch::before {', 'compact switch visual track');
checkPresent(component, 'width: 44px; height: 44px;', '44px switch hit area');
checkPresent(component, 'top: 10px; left: 0;', 'centered compact switch track');
checkPresent(component, '.pref-root[data-view-mode="table"] .pref-dev-actions {', 'distinct Developer table action list');
checkPresent(component, 'overflow: hidden;', 'Developer table row grouping');
checkPresent(component, 'border-bottom: 1px solid var(--border-mockup', 'Developer table row separators');
checkPresent(component, '.pref-root[data-view-mode="table"] .pref-dev-btn:last-child', 'Developer final row separator reset');
checkPresent(component, 'window.wireExtensionsViewToggle = window.wirePreferencesViewToggle', 'legacy view handler alias');
checkPresent(shell, "include('src/panels/UnitsPanel.css')", 'Units inspector stylesheet include');
checkPresent(shell, "include('src/panels/UnitsPanel.mjs')", 'Units inspector script include');
checkPresent(shell, "registerPanel('units', window.UnitsPanel)", 'Units inspector registration');
checkPresent(shell, "include('src/panels/ApiKeysPanel.css')", 'API inspector stylesheet include');
checkPresent(shell, "include('src/panels/ApiKeysPanel.mjs')", 'API inspector script include');
checkPresent(shell, "registerPanel('api-keys', window.ApiKeysPanel)", 'API inspector registration');
checkPresent(apiKeysPanel, 'data-api-config-input=', 'API inspector input hook');
checkPresent(apiKeysPanel, 'data-api-config-visibility=', 'API inspector visibility hook');
checkPresent(apiKeysPanel, 'data-api-config-copy=', 'API inspector copy hook');
checkPresent(apiKeysPanel, 'data-api-config-verify=', 'API inspector verification hook');
checkPresent(apiKeysPanel, 'focusKey', 'API inspector focused-provider support');
checkPresent(apiKeysPanel, 'window.__preferencesApiKeys', 'API inspector bridge usage');
checkPresent(apiKeysCss, '.api-cfg-card', 'API inspector card styling');
checkPresent(apiKeysCss, 'min-height: 44px;', 'API inspector input/toggle touch target');
checkPresent(apiKeysCss, 'border-left: 1px solid var(--border-mockup', 'API visibility control divider');
checkPresent(apiKeysCss, '.api-cfg-visibility {', 'API visibility control styling');
checkPresent(apiKeysCss, '.api-cfg-input:focus-visible {', 'API key input focus ring');
checkPresent(apiKeysCss, 'justify-content: center;', 'API visibility control centering');
checkPresent(apiKeysCss, 'grid-template-columns: repeat(3, minmax(0, 1fr));', 'uniform API action group');
checkPresent(apiKeysCss, '.api-cfg-btn:hover,', 'uniform API action hover state');
checkPresent(apiKeysCss, '@media (max-width: 520px)', 'API action group mobile fallback');
checkPresent(apiKeysCss, 'padding: 2px 0 16px;', 'API mobile panel spacing');
checkPresent(apiKeysCss, 'padding: 12px 10px;', 'API mobile card spacing');
checkPresent(apiKeysCss, 'text-overflow: ellipsis;', 'API mobile key overflow protection');
checkPresent(apiKeysCss, 'grid-template-columns: repeat(2, minmax(0, 1fr));', 'API mobile two-column actions');
checkPresent(apiKeysCss, 'grid-column: 1 / -1;', 'API mobile primary action span');
checkPresent(apiKeysCss, 'min-height: 44px;', 'API mobile action touch target');
checkPresent(apiKeysCss, '@media (max-width: 380px)', 'extra narrow API fallback');
checkPresent(apiKeysCss, 'padding-inline: 8px;', 'extra narrow API card spacing');
checkPresent(apiKeysCss, '.api-cfg-status.is-configured', 'API inspector verification styling');
checkPresent(apiKeysCss, 'animation: api-cfg-verify-success 0.28s ease-out both;', 'API verification success animation');
checkPresent(apiKeysCss, '@keyframes api-cfg-verify-success', 'API verification animation keyframes');
checkPresent(apiKeysCss, '.api-cfg-feedback.ok { animation: none; }', 'reduced-motion verification override');
checkPresent(shell, "include('src/panels/RightConfigPanel.css')", 'shared right config stylesheet include');
checkPresent(rightConfigCss, '.act-cfg-custom-row {', 'compact Activities form row');
checkPresent(rightConfigCss, 'grid-template-columns: minmax(0, 1fr) minmax(126px, 0.55fr);', 'compact Activities form columns');
checkPresent(rightConfigCss, '.net-cfg-actions {', 'compact Network action group');
checkPresent(rightConfigCss, 'grid-template-columns: repeat(2, minmax(0, 1fr));', 'equal Network action buttons');
checkAbsent(rightConfigCss, '.notif-cfg-feed-link', 'Notifications feed button removed from shared right config CSS');
checkPresent(rightConfigCss, 'color: var(--accent, #06b6d4);', 'tokenized shared action color');
checkAbsent(rightConfigCss, '.insp-cfg-row', 'shared CSS does not restyle Inspiration rows');
checkAbsent(rightConfigCss, '.necfg-row', 'shared CSS does not restyle Near Events rows');
checkAbsent(rightConfigCss, '.notif-cfg-row', 'shared CSS does not restyle notification toggle rows');
checkPresent(unitsPanel, "window.UnitsPanel = UnitsPanel", 'Units panel global registration');
checkPresent(unitsPanel, "Storage.agm.getWeightUnit", 'Units panel canonical state read');
checkPresent(unitsPanel, "window.globalSetWeightUnit(value)", 'Units panel global state bridge');
checkPresent(unitsPanel, 'aria-pressed="', 'Units panel accessible selection state');
checkPresent(unitsCss, '.units-option[aria-pressed="true"]', 'Units panel selected state styling');
checkPresent(component, 'window.__preferencesApiKeys = {', 'API provider bridge');
checkPresent(component, 'window.globalRefreshApiKeyOverview = function', 'API overview refresh bridge');
checkAbsent(apiOverviewRenderer, 'data-api-key-input=', 'inline API key input removed from API overview');
checkAbsent(apiOverviewRenderer, 'data-test-key=', 'inline API verification controls removed from API overview');
checkAbsent(apiOverviewRenderer, 'data-copy-key=', 'inline API copy controls removed from API overview');
[
  '.pref-root[data-view-mode="table"] .pref-card-grid',
  '.pref-root[data-view-mode="table"] .pref-api-key-grid',
  '.pref-root[data-view-mode="table"] .pref-tile-top',
  '.pref-root[data-view-mode="table"] .pref-api-card',
  '.pref-root[data-view-mode="table"] .pref-support-row',
  '.pref-root[data-view-mode="table"] .pref-dev-actions',
  '.pref-root[data-view-mode="table"] #ext-table',
  '.pref-root[data-view-mode="table"] .pref-api-overview-grid',
  '.pref-root[data-view-mode="table"] .pref-api-overview-card',
  '.pref-root[data-view-mode="table"] [data-plugin-card]',
  '.pref-root[data-view-mode="table"] [data-plugin-card] > .pref-tile-top',
  '.pref-root[data-view-mode="table"] [data-plugin-card] > .pref-tile-actions',
  '.pref-root[data-view-mode="table"] [data-plugin-card] .pref-tile-actions .pref-tile-footer'
].forEach((marker) => checkPresent(component, marker, 'global Table mode section layout'));

const supportRendererStart = component.indexOf('function renderSupportPanel()');
const supportRendererEnd = component.indexOf('\n  function renderSectionPanels(', supportRendererStart);
if (supportRendererStart < 0 || supportRendererEnd < 0) throw new Error('Could not isolate Support renderer');
const supportRenderer = component.slice(supportRendererStart, supportRendererEnd);
checkPresent(supportRenderer, 'id="sec-support"', 'Support section root');
checkPresent(supportRenderer, 'id="sec-support" data-section="support">', 'Support section data contract');
checkPresent(supportRenderer, '\n      </div>\n      </div>\n    `;', 'Support section closes body and root containers');
checkPresent(component, 'id="sec-developer" data-section="developer"', 'Developer section sibling root');
const supportRootClose = supportRenderer.lastIndexOf('\n      </div>\n      </div>\n    `;');
if (supportRootClose < 0) throw new Error('Support renderer root is not closed before Developer renderer assembly');
checkAbsent(component, 'class="pref-collapse-btn" aria-label="Collapse section" aria-expanded="true">▼</button>', 'legacy collapse glyph markup');
const collapseMarkupCount = (component.match(/class="pref-collapse-btn"/g) || []).length;
if (collapseMarkupCount !== 5) throw new Error('Expected 5 Preferences collapse controls, found ' + collapseMarkupCount);
checks += 1;
// Recently-changed chip: hidden by default (idle = invisible), revealed
// per-section after a change lands via flashSaved(). All 3 section chips
// must start hidden, the [hidden] override must beat the inline-flex
// base rule, and the reveal wiring must exist in the save choke point.
const recentChipMarkupCount = (component.match(/class="pref-recent-chip" title="Changed in this session" hidden>/g) || []).length;
if (recentChipMarkupCount !== 3) throw new Error('Expected 3 hidden Recently-changed chips, found ' + recentChipMarkupCount);
checks += 1;
checkPresent(component, '.pref-recent-chip[hidden] { display: none !important; }', 'Recently-changed chip hidden-state rule');
checkPresent(component, 'sectionEl.querySelector(\'.pref-recent-chip\')', 'Recently-changed chip reveal wiring');
checkPresent(component, "flashSaved(newRoot, null, '#sec-preferences')", 'Restore-defaults reveals Preferences chip');
checkPresent(component, "flashSaved(newRoot, null, '#sec-plugins')", 'Bulk actions reveal Extensions chip');
checkPresent(component, "flashSaved(root, matchingInput, '#sec-apikeys')", 'API-key save reveals API Keys chip');
// Bulk extension actions relocated from the header rail into a dedicated
// row in the section body so Enable All / Disable All always sit side by
// side instead of stacking vertically in the compact rail.
checkPresent(component, 'class="pref-plugin-bulk-row"', 'relocated bulk extension action row');
checkPresent(component, '.pref-plugin-bulk-row {', 'bulk action row layout rule');
checkPresent(component, 'data-pref-bulk="enable-all"', 'bulk enable hook in body row');
checkPresent(component, 'data-pref-bulk="disable-all"', 'bulk disable hook in body row');
// Restore-defaults action relocated from the Preferences header rail into
// its own row in the section body (same rationale as the bulk row), and
// given the data-pref-restore-defaults hook so the existing handler binds.
checkPresent(component, 'class="pref-restore-row"', 'relocated restore-defaults action row');
checkPresent(component, '.pref-restore-row {', 'restore-defaults row layout rule');
checkPresent(component, 'data-pref-restore-defaults', 'restore-defaults action hook');
const compactHeaderStart = component.indexOf('/* ── Compact section header refinement');
const compactHeaderEnd = component.indexOf('/* ── API key card refinement', compactHeaderStart);
if (compactHeaderStart < 0 || compactHeaderEnd < 0) throw new Error('Could not isolate compact header CSS');
const compactHeaderCss = component.slice(compactHeaderStart, compactHeaderEnd);
checkPresent(compactHeaderCss, 'align-items: center;', 'compact header vertical alignment');
checkPresent(compactHeaderCss, 'justify-content: flex-end;', 'right-aligned header actions');
checkPresent(compactHeaderCss, 'width: 44px;', '44px chevron control width');
[
  "'preferences.condensed.workspace':",
  "'preferences.condensed.apiKeysReady':",
  "'preferences.condensed.extensions':",
  "'preferences.condensed.ready':",
  "'preferences.condensed.partial':",
  "'preferences.condensed.add':",
  "'preferences.units.open':",
  "'preferences.apiKey.configure':",
  "'preferences.view.grid':",
  "'preferences.view.table':"
].forEach((marker) => {
  checkPresent(englishDictionary, marker, 'English compact Preferences translations');
  checkPresent(spanishDictionary, marker, 'Spanish compact Preferences translations');
});

console.log('PreferencesCondensed.tests.js: ' + checks + ' passed, 0 failed');
