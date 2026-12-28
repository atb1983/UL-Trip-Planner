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
const activitiesPanel = read('src/panels/ActivitiesConfigPanel.mjs');
const indexShell = shell;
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

// Developer-only Garmin key must not pad the "API keys ready" denominator:
// a normal user can configure only OpenWeather/NASA/OpenRouteService, so the
// old 4-provider total read as a permanently missing key. ONE usable list now
// feeds the condensed stat, the quick-jump chip, the side-nav badge, the
// overview cards, and the right-inspector panel.
checkPresent(component, 'function usableApiKeyInfos()', 'one user-scoped API provider list');
checkPresent(component, "if (info && info.keyName === 'garmin') return isDev;", 'garmin key is dev-gated in the usable list');
checkPresent(renderer, 'var totalKeys = usableKeyInfos.length;', 'condensed API-key total counts usable providers');
checkPresent(renderer, 'var setKeys = usableKeyInfos.filter(', 'condensed API-key numerator counts usable providers');
checkPresent(component, 'var configured = usableKeyInfos.filter(', 'side-nav API-key count counts usable providers');
checkPresent(apiOverviewRenderer, '${usableApiKeyInfos().map(function (info) {', 'API overview renders the usable provider list');
checkPresent(component, 'getInfo: function () { return usableApiKeyInfos(); },', 'right-inspector API panel reads the usable provider list');

[
  ['<section class="pref-condensed-hero"', 'canonical condensed hero'],
  ['class="pref-condensed-stats"', 'condensed summary stats'],
  ['class="panel-btn panel-btn-primary panel-open-full-btn pref-condensed-expand"', 'canonical full-settings CTA'],
  ['data-pref-expand', 'full-settings interaction hook'],
  ['data-pref-chip', 'quick-jump interaction hook'],
  ['class="pref-chip', 'canonical quick-jump chip'],
  // Legacy `_forms.css` `button { margin-top: 25px }` leak (AGENTS.md §5.2):
  // the unscoped rule in Styles.html beats the global margin reset, so every
  // button chip must carry its own margin: 0 or the content gets pushed down.
  ['.pref-chip { margin: 0;', 'quick-jump chip neutralizes the legacy button margin-top leak'],
  // Same legacy `button { margin-top: 25px }` leak neutralization: the BMC
  // CTA and Developer Tools buttons were being pushed 25px down within
  // their tiles. They must each carry margin-top: 0.
  ['.pref-cta--bmc {\n          flex: 0 0 auto;\n          margin-top: 0;', 'BMC CTA button neutralizes the legacy button margin-top leak'],
  ['.pref-dev-btn {\n          width: 100%; display: flex; align-items: center; gap: 10px;\n          margin-top: 0;', 'Developer Tools buttons neutralize the legacy button margin-top leak'],
  ['data-i18n="preferences.condensed.apiKeysReady"', 'API-key stat i18n hook'],
  ['data-i18n="preferences.condensed.extensions"', 'extensions stat i18n hook'],
  ['pref-chip--warn', 'amber attention chip when API keys are missing'],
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
  ['class="pref-chevron"', 'iOS-style chevron on config rows'],
  ['class="pref-dev-actions"', 'developer action stack'],
  ['data-dev-action="tools"', 'delegated developer tools action'],
  ['data-dev-action="factory"', 'delegated factory reset action'],
  ['data-dev-action="cache"', 'delegated cache action'],
  ['pref-sidenav-item locked', 'locked Pro navigation state'],
  ['data-pro-locked="true"', 'Pro navigation upgrade state'],
  ["item.section === 'sec-plugins' && pluginCount > 0", 'Extensions nav count badge'],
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
  ['data-open-inspector="units" role="button" tabindex="0"', 'Unit Preferences whole-tile nav row'],
  ['.pref-global-actions > * { margin-top: 0; margin-bottom: 0; }', 'view rail direct-child margin reset'],
  ['.pref-global-actions {\n          flex-wrap: wrap;', 'view rail flex wrapping contract'],
  ['align-content: center;', 'view rail centered flex lines'],
  ['--pref-search-control-height: 52px;', 'search row shared control height contract'],
  ['.pref-search-row > .pref-search-input-wrap,', 'search row direct control sizing'],
  ['height: var(--pref-search-control-height);', 'search row control explicit height'],
  ['.pref-search-row .search-input-canonical {', 'search input row-scoped sizing'],
  ['height: 100%;', 'search input fills shared control height'],
  ['.pref-search-row .pref-search-icon {\n          line-height: 1;', 'search icon baseline normalization'],
  ['height: 100%;\n          display: inline-flex;\n          align-items: center;', 'search icon fills and centers in wrapper'],
  ['width: 44px; height: 44px; display: none;', 'search clear control touch target'],
  ['min-height: 44px;', 'accessible control touch target'],
  ['grid-template-columns: repeat(2, minmax(0, 1fr)) !important;', 'fixed desktop two-column Preferences grid'],
  ['grid-auto-rows: auto;', 'content-sized Preferences grid rows'],
  ['grid-template-rows: none;', 'mobile natural card rows'],
  ['.pref-card-grid--2col > .pref-tile {', 'compact Preferences grid cards'],
  ['min-height: 0;', 'no forced tile minimum height'],
  ['.pref-card-grid--2col > .pref-tile .pref-chevron {', 'compact Preferences chevron nav'],
  ['align-self: center;', 'vertically centered chevron'],
  ['flex-shrink: 0;', 'chevron keeps its size'],
  ['.pref-section-actions--plugins {', 'horizontal Extensions action rail'],
  ['flex-wrap: nowrap;', 'single-line Extensions action rail'],
  ['@media (max-width: 560px)', 'narrow Extensions rail fallback'],
  ['.pref-section-actions--plugins {\n            flex-basis: 100%;', 'controlled narrow rail wrapping'],
  ['.pref-plugin-category > .pref-card-grid {', 'extension-category grid sizing scope'],
  ['grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr));', 'single-plugin categories preserve empty desktop tracks'],
  ['grid-auto-rows: minmax(132px, auto);', 'extension cards use a compact consistent minimum row height without clipping'],
  ['.pref-plugin-category > .pref-card-grid > .pref-tile {', 'extension cards stay inside one grid track'],
  ['min-height: 132px;', 'extension cards keep a compact consistent minimum height'],
  ['height: auto;', 'extension cards can grow for wrapped content'],
  ['@media (max-width: 800px)', 'extension grid tablet breakpoint'],
  ['grid-template-columns: 1fr;\n            grid-auto-rows: minmax(132px, auto);', 'extension grid collapses to one fixed-width track'],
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

// The tier badge was the card's only interpolation that reached for `_esc(...)`,
// and `renderPluginCard` never defines that helper — the other renderers each
// carry their own function-scoped shim. Every plugin card therefore threw
// `ReferenceError: _esc is not defined`, which took the whole Preferences render
// down with "[PREFS] render failed". Behavioural: evaluate the real renderer
// with its collaborators stubbed and read the markup it hands the tile.
// Bound the check to the card's OWN body: the table-row renderer below it does
// define a local `_esc`, and sharing one slice would make this unfalsifiable.
const cardBodyEnd = component.indexOf('\n  function ', pluginCardStart + 1);
if (cardBodyEnd < 0) throw new Error('Could not bound renderPluginCard()');
const cardBody = component.slice(pluginCardStart, cardBodyEnd);
checkAbsent(cardBody, '_esc(', 'the plugin card never reaches for an undefined _esc helper');
{
  const escStart = component.indexOf('function _offlineCapabilityEscape(');
  const escEnd = component.indexOf('\n  }\n', escStart) + 4;
  if (escStart < 0 || escEnd < 4) throw new Error('Could not isolate _offlineCapabilityEscape()');
  const escSrc = component.slice(escStart, escEnd);
  const cardFactory = new Function(
    'window', 'resolvePluginState', '_sidebarModeItems', '_pluginName', '_pluginDesc',
    'resolvePrefPluginIcon', 'prefConfigureTarget', 'renderPrefTile', 'OFFLINE_CAPABILITY_LABELS',
    '_offlineCapabilityText', 'resolveOfflineCapability', 'offlineCapabilityBadge',
    // `_prefIcon` is the shared icon helper the card legitimately calls; it
    // lives in the panel closure, so the isolated card body must be handed a
    // stub or every render throws ReferenceError before its markup is read.
    '_prefIcon',
    escSrc + '\n' + pluginCardRenderer + '\nreturn renderPluginCard;'
  );
  const tiles = [];
  const renderCard = cardFactory(
    { globalT: (key, fallback) => (key === 'preferences.plugins.tier.pro' ? '<Pro & "co">' : (fallback || key)) },
    () => ({
      userPro: true, stored: 'true', dependencyState: { blocked: false }, isProLocked: false,
      keyInfo: null, hasKey: false, keyOptional: false
    }),
    () => [],
    () => 'Weather',
    () => 'Live conditions',
    () => '⛅',
    () => 'plugin-detail',
    (props) => { tiles.push(props); return '<tile>'; },
    { 'cached-readonly': { key: 'preferences.plugins.offlineCached', label: 'Cached read-only' } },
    (key, fallback) => fallback,
    () => 'cached-readonly',
    () => '<badge>',
    (name, fallback) => fallback || name
  );
  const plugin = { id: 'weather', label: 'Weather', category: 'Weather', tier: 'pro', surfaces: { widget: [1, 2] } };
  let markup = '';
  try { markup = renderCard(plugin, 'pro', {}); }
  catch (err) { throw new Error('plugin card render threw: ' + err.message); }
  if (markup !== '<tile>' || tiles.length !== 1) throw new Error('the plugin card did not hand exactly one tile to renderPrefTile');
  const badgeHtml = String(tiles[0].badgeHtml || '');
  if (!badgeHtml.includes('pref-tile-badge--pro')) throw new Error('tier badge lost its semantic class: ' + badgeHtml);
  if (!badgeHtml.includes('&lt;Pro &amp; &quot;co&quot;&gt;')) {
    throw new Error('tier badge text is not escaped: ' + badgeHtml);
  }
  checks += 1;
}

// The tile renderer renders ITS OWN title parameter and nothing else. A
// source-i18n pass copied the plugin card's title line into it
// (`_esc(_pluginName(p) || p.label)`), and neither name exists in the tile's
// scope: every Preferences tile threw `ReferenceError: _esc is not defined`,
// which took the whole panel down ("[PREFS] render failed" in the console).
// Behavioural, not textual: the real function is called and its markup read.
// Scope the assertions to the FUNCTION, not to everything up to the next JSDoc:
// the sub-panel renderers that follow it (night mode, sidebar) do read plugins,
// and their use of `_pluginName(` is legitimate.
const tileBodyEnd = component.indexOf('window.renderNightModeSubpanel', tileRendererStart);
if (tileBodyEnd < 0) throw new Error('Could not bound renderPrefTile()');
const tileBody = component.slice(tileRendererStart, tileBodyEnd);
checkAbsent(tileBody, '_pluginName(', 'the tile renderer never reaches for a plugin (it renders any tile)');
checkPresent(tileBody, '${title', 'the tile renderer prints the title its caller passes');
{
  const tileFor = new Function(tileBody + '\nreturn renderPrefTile;')();
  const tileHtml = tileFor({
    icon: '⚙️',
    title: '<span data-i18n="preferences.unitPreferences">Unit Preferences</span>',
    desc: 'Choose the default measurement system.',
    chevron: true,
    wrapAttrs: 'data-open-inspector="units" role="button" tabindex="0"'
  });
  checkPresent(tileHtml, 'Unit Preferences</span>', 'the tile shows its caller\u2019s title (was a ReferenceError)');
  checkPresent(tileHtml, 'data-open-inspector="units"', 'and keeps the nav-row attributes its caller passed');
  checkPresent(tileHtml, 'pref-tile--nav', 'a chevron tile still renders as a nav row');
  checkAbsent(tileHtml, 'undefined', 'no interpolation leaked an undefined value into the tile');
}  // The badge MARKUP lives in the shared builder both renderers call, so the
// string is asserted on the component rather than on the tile's own slice.
checkPresent(component, 'pref-offline-capability', 'plugin tile exposes offline capability');
checkPresent(component, 'pref-detail-offline-status', 'plugin detail exposes offline capability');
checkPresent(component, 'detailOfflineCapability', 'plugin detail computes offline capability locally');
// ONE resolver for the capability badge, shared by the tile and the detail card
// (user report: "some plugins as cached read only, others need connection and
// others show offline ready"). It reads the DECLARED field, which the catalogue
// builder now ships; the id allowlist that used to guess it from a hardcoded
// list of four plugins is gone, so an extension whose data is local cannot be
// labelled "Cached read-only" just because nobody added it to that list.
// The slice starts at the label map: the resolver reads it, and evaluating the
// pair together is what makes the behavioural check below meaningful.
const capabilityResolverStart = component.indexOf('  var OFFLINE_CAPABILITY_LABELS = {');
const capabilityResolverEnd = component.indexOf('  function renderPluginCard(', capabilityResolverStart);
if (capabilityResolverStart < 0 || capabilityResolverEnd < 0) {
  throw new Error('Could not isolate resolveOfflineCapability()');
}
const capabilityResolver = component.slice(capabilityResolverStart, capabilityResolverEnd);
checkPresent(capabilityResolver, 'p.offlineCapability', 'the capability resolver reads the declared metadata');
checkPresent(pluginCardRenderer, 'resolveOfflineCapability(p)', 'plugin tiles ask the one resolver');
checkPresent(component, 'resolveOfflineCapability(p)', 'the plugin detail card asks the same resolver');
checkAbsent(component, "p.id === 'map' || p.id === 'journal'", 'the hardcoded offline-ready id allowlist');
checkPresent(pluginCardRenderer, 'offlineCapabilityBadge(', 'plugin tiles paint the badge through the shared builder');
// Behaviour, not just the string: the resolver is evaluated and asked the
// questions the badge answers. An extension that DECLARES a capability gets it
// (which is how a local-store extension finally stops reading "Cached
// read-only"); an undeclared one still falls back rather than rendering
// nothing; an unknown declaration cannot leak a raw value into the badge.
{
  const capabilityFactory = new Function(capabilityResolver
    + '\nreturn { resolveOfflineCapability, offlineCapabilityBadge };');
  const capApi = capabilityFactory();
  const cases = [
    ['a declared local extension', { id: 'hydrationNutrition', offlineCapability: 'offline-ready', surfaces: { widget: [1] } }, 'offline-ready'],
    ['a declared provider extension', { id: 'weather', offlineCapability: 'cached-readonly', surfaces: { widget: [1] } }, 'cached-readonly'],
    ['a declared connection-only extension', { id: 'network', offlineCapability: 'connection-required', surfaces: {} }, 'connection-required'],
    ['an undeclared extension with surfaces', { id: 'legacy', surfaces: { widget: [1] } }, 'cached-readonly'],
    ['an undeclared extension with none', { id: 'legacy2', surfaces: {} }, 'connection-required'],
    ['an unknown declaration', { id: 'odd', offlineCapability: 'nonsense', surfaces: { widget: [1] } }, 'cached-readonly']
  ];
  cases.forEach(([label, plugin, want]) => {
    const got = capApi.resolveOfflineCapability(plugin);
    if (got !== want) throw new Error(label + ' resolved to ' + got + ', expected ' + want);
    const badge = capApi.offlineCapabilityBadge(got);
    if (!badge.includes('pref-offline-capability--' + want) || /undefined/.test(badge)) {
      throw new Error(label + ' badge is not renderable: ' + badge);
    }
  });
  // The chip is user-facing text, so it must follow the locale like every
  // other Preferences string: through `window.globalT`, with the English
  // fallback only when no translator is up.
  const beforeGlobal = globalThis.window;
  globalThis.window = { globalT: (key, fallback) => (key === 'preferences.plugins.offlineReady'
    ? 'Listo sin conexión' : (key === 'preferences.plugins.offlineCapability'
      ? 'Capacidad sin conexión' : fallback)) };
  let esBadge = '';
  try { esBadge = capApi.offlineCapabilityBadge('offline-ready'); }
  finally { globalThis.window = beforeGlobal; }
  if (!esBadge.includes('Listo sin conexión') || !esBadge.includes('Capacidad sin conexión')) {
    throw new Error('the capability chip does not follow the locale: ' + esBadge);
  }
  checks += 1;
}
checkPresent(component, 'Offline ready', 'offline-ready capability label');
checkPresent(component, 'Cached read-only', 'cached read-only capability label');
checkPresent(component, 'Needs connection', 'connection-required capability label');
// …and each label has its EN + ES entries, like every other Preferences string.
{
  const dict = read('js/i18n-dict.mjs');
  ['offlineReady', 'offlineCached', 'offlineQueued', 'offlineConnection', 'offlineDemo', 'offlineCapability']
    .forEach((name) => {
      const key = 'preferences.plugins.' + name;
      const hits = dict.split("'" + key + "'").length - 1;
      if (hits !== 2) {
        throw new Error('\'' + key + '\' must have one EN and one ES entry (found ' + hits + ')');
      }
    });
  checks += 1;
}
// Every plugin declares its capability, and the catalogue ships it: a declared
// field the builder drops is how the panel ended up guessing in the first place.
{
  const fixtures = read('fixtures/plugin-surfaces.json5');
  const catalog = read('src/components/PluginCatalog.generated.html');
  const ids = [...fixtures.matchAll(/^    id: '([^']+)',$/gm)].map((m) => m[1]);
  const vocabulary = ['offline-ready', 'cached-readonly', 'queued-edits', 'connection-required', 'demo'];
  const declared = [...fixtures.matchAll(/offlineCapability: '([^']+)'/g)].map((m) => m[1]);
  if (!ids.length) throw new Error('Could not read any plugin ids from fixtures/plugin-surfaces.json5');
  if (declared.length !== ids.length) {
    throw new Error('Every plugin must declare offlineCapability (' + declared.length
      + ' declared for ' + ids.length + ' plugins)');
  }
  declared.forEach((cap) => {
    if (!vocabulary.includes(cap)) throw new Error('Unknown offlineCapability "' + cap + '"');
  });
  const shipped = [...catalog.matchAll(/offlineCapability: "([^"]+)"/g)].map((m) => m[1]);
  if (shipped.length !== ids.length) {
    throw new Error('The generated catalogue must ship every declared capability (' + shipped.length
      + ' shipped for ' + ids.length + ' plugins) — run `npm run build:plugins`');
  }
  checks += 1;
}
checkPresent(component, '.pref-tile--nav:hover .pref-chevron,', 'whole-tile chevron nav hover accent');
checkPresent(component, '.pref-tile-top { display: flex; align-items: start; gap: 10px; flex-wrap: wrap; flex: 1 1 auto; }', 'tile top flexes to fill so the actions row pins to the bottom');
const keyStatusStart = component.indexOf('keyBadgeHtml = `');
const keyStatusEnd = component.indexOf('    const badgeText', keyStatusStart);
if (keyStatusStart < 0 || keyStatusEnd < 0) throw new Error('Could not isolate plugin key-status markup');
const keyStatusMarkup = component.slice(keyStatusStart, keyStatusEnd);
checkPresent(keyStatusMarkup, 'data-plugin-key-status=', 'plugin key-status container');
const keyStatusCloseCount = (keyStatusMarkup.match(/<\/div>/g) || []).length;
// Every branch closes exactly its OWN container — never the card's. The
// branch count is derived (verified / optional / warning) instead of pinned
// so adding a fourth status cannot silently over- or under-close.
const keyStatusOpenCount = (keyStatusMarkup.match(/<div\b/g) || []).length;
const keyStatusBranches = (keyStatusMarkup.match(/keyBadgeHtml = /g) || []).length;
if (keyStatusCloseCount !== keyStatusOpenCount || keyStatusCloseCount !== keyStatusBranches) {
  throw new Error('Expected key-status branches to close their own containers '
    + `(opens ${keyStatusOpenCount}, closes ${keyStatusCloseCount}, branches ${keyStatusBranches})`);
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
  ['preferences.surface.inspirationSettings', 'human-readable Inspiration settings label'],
  ['preferences.surface.celestialOutlookSettings', 'human-readable Celestial Outlook settings label'],
  ['pref-detail-config-card', 'extension configuration CTA block'],
  ['data-pref-config="', 'config CTA carries the target config panel id'],
  ['celestial-outlook-config', 'celestial config card targets the Celestial Outlook config panel'],
  ['networkConfigDesc', 'Network config card description i18n hook'],
  ['openNetworkSettings', 'Network config card CTA i18n hook'],
  ['network-config', 'Network config card targets the Network settings panel'],
  ['discoveryConfigDesc', 'Discovery/Inspiration relationship explanation'],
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
  ['display: inline-flex;\n          align-items: center;\n          justify-content: center;\n          gap: 6px;\n          width: fit-content;', 'base .pref-btn inline-flex centered fit-content rule (legacy button stretch override)'],
  ["renderSubsection('preferences.plugins.basicTitle'", 'basic Extensions subsection reuses renderSubsection with count badge'],
  ["renderSubsection('preferences.plugins.proTitle'", 'pro Extensions subsection renders via renderSubsection'],
  ['gridId ? \'id="\' + gridId + \'"\' : \'\'', 'renderSubsection preserves optional grid id (ext-grid)']
].forEach(([marker, label]) => checkPresent(component, marker, label));
// Grid/Table view switcher (rebuilt from scratch): a segmented control in
// the search bar drives data-view-mode on .pref-root; table view renders
// per-tier extension tables (icon | extension | category | tier | key | on)
// and flattens the other sections into record rows. Pin the whole surface
// (markup, renderer, CSS, persistence, and wiring).
checkPresent(component, 'data-pref-view-switcher', 'top-level Preferences view switcher');
checkPresent(component, 'data-pref-view-option="grid"', 'grid view option');
checkPresent(component, 'data-pref-view-option="table"', 'table view option');
checkPresent(component, 'data-view-mode="${__initialViewMode}"', 'persisted initial view mode');
checkPresent(component, 'pref-view-switcher', 'view switcher chrome + CSS');
checkPresent(component, 'pref_view_mode', 'view-mode localStorage persistence');
checkPresent(component, 'wirePreferencesViewToggle', 'view toggle wiring');
checkPresent(component, 'wireExtensionsViewToggle', 'legacy view handler alias');
checkPresent(component, 'renderPluginTableRow', 'extension table-row renderer');
checkPresent(component, 'function _sidebarModeItems', 'sidebar surface chips filtered to the current shell mode (no deployed-mode duplicates like celestial → Celestial & Sky)');
checkPresent(component, 'pref-plugin-table-head', 'extension table header row');
checkPresent(component, 'pref-plugin-table-row', 'extension table data rows');
checkPresent(component, 'ext-table-pro', 'per-tier extension table id (Pro)');
checkPresent(component, 'pref-plugin-table-configure', 'table-row Configure action');
// User request: the missing-key warning ⚠️ must be clickable — it carries
// the same data-plugin-configure="api-keys" + plugin id hook the tile CTA
// uses, so tapping it opens THAT plugin's API-key config (the row click
// handler excludes [data-plugin-configure], so plugin-detail doesn't fire).
checkPresent(component, 'data-plugin-configure="api-keys" data-plugin-configure-id="\' + p.id + \'"',
  'table ⚠️ key cell is clickable → api-keys sub-panel focused on the plugin');
checkPresent(component, 'is-missing is-clickable', 'table ⚠️ cell carries the clickable affordance class');
checkPresent(component, '.pref-plugin-table-key.is-missing.is-clickable:hover', 'clickable ⚠️ cell hover affordance');
checkPresent(component, 'role="button" tabindex="0"', 'clickable ⚠️ cell is keyboard-operable');
checkPresent(component, '.pref-root[data-view-mode="table"] .pref-plugin-category', 'table mode replaces category cards');
checkPresent(component, 'role="columnheader"', 'table headers use columnheader semantics');
checkPresent(englishDictionary, "preferences.tier.downgrade.title", 'downgrade title i18n key (en)');
checkPresent(englishDictionary, "preferences.tier.downgrade.confirm", 'downgrade confirm label i18n key (en)');
checkPresent(spanishDictionary, "preferences.tier.downgrade.title", 'downgrade title i18n key (es)');
checkPresent(spanishDictionary, "preferences.tier.downgrade.confirm", 'downgrade confirm label i18n key (es)');
checkPresent(englishDictionary, "preferences.surface.celestialOutlookSettings", 'Celestial Outlook settings i18n key (en)');
checkPresent(englishDictionary, "preferences.surface.suffix.widget", 'surface widget noun suffix i18n key (en)');
checkPresent(englishDictionary, "preferences.surface.suffix.button", 'surface button noun suffix i18n key (en)');
checkPresent(spanishDictionary, "preferences.surface.celestialOutlookSettings", 'Celestial Outlook settings i18n key (es)');
checkPresent(spanishDictionary, "preferences.surface.suffix.widget", 'surface widget noun suffix i18n key (es)');
checkPresent(spanishDictionary, "preferences.surface.suffix.button", 'surface button noun suffix i18n key (es)');
checkAbsent(component, 'data-open-inspector="font-size" style="margin-top: 8px;"', 'inline Font Size action spacing');
checkAbsent(component, 'data-open-inspector="language" style="margin-top: 8px;"', 'inline Language action spacing');
checkAbsent(component, 'data-open-inspector="color-tint" style="margin-top: 8px;"', 'inline Color Tint action spacing');
checkAbsent(component, 'VALIDATION_TONE_CSS', 'obsolete inline validation tone constants');
checkAbsent(component, 'VALIDATION_INPUT_BORDER', 'obsolete inline validation border constants');
checkAbsent(component, 'currentSettingsUnit', 'obsolete inline unit state read');
checkAbsent(component, 'id="ext-view-toggle"', 'Extensions-only view toggle');
checkAbsent(component, 'id="ext-view-toggle"', 'duplicate local view toggle');
checkPresent(component, '.pref-switch::before {', 'compact switch visual track');
checkAbsent(component, 'Status badges show where this extension appears', 'ownership versus visibility legend copy');
checkPresent(component, '.pref-surface-chips { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-start; }', 'sidebar surface chips are left aligned');
checkPresent(component, 'window.__prefDiscoveryConfigInit', 'delegated Discovery configuration CTA wiring');
// Gear Manager's configuration section: the extension detail shows the one
// canonical temperature-range table with its enabled state, and the switches
// write the display preference through that table.
checkPresent(component, 'function _renderGearBandsCard', 'Gear Manager configuration card');
checkPresent(component, 'data-pref-band="', 'per-range configuration switches');
checkPresent(component, 'data-pref-bands-reset', 'reset-all-ranges action');
checkPresent(component, 'window.__prefGearBandsInit', 'delegated range-switch wiring');
checkPresent(component, "api.setEnabled(key, on)", 'range switch writes through the band table');
checkPresent(englishDictionary, 'preferences.surface.gearBandsTitle', 'Gear ranges title i18n key (en)');
checkPresent(spanishDictionary, 'preferences.surface.gearBandsTitle', 'Gear ranges title i18n key (es)');
checkPresent(component, "insp.openSubPanel(panelId, {", 'config CTA wiring opens the target config panel id');
checkPresent(component, "'activities-config':", 'Activities Customisation config panel metadata');
checkPresent(component, 'preferences.surface.activitiesConfigDesc', 'Activities Customisation config description');
checkPresent(component, 'preferences.surface.openActivitiesSettings', 'Activities Customisation config CTA');
checkAbsent(activitiesPanel, 'actcfg-open-pack', 'Activities panel custom pack CTA removed');
checkPresent(indexShell, "registerPanel('custom-activity-pack'", 'shared custom activity pack panel registration');
checkPresent(component, 'data-pref-config="\' + cfgPanel + \'"', 'config cards expose delegated right-panel navigation');
checkPresent(englishDictionary, 'preferences.surface.activitiesSettings', 'Activities Customisation title i18n key (en)');
checkPresent(englishDictionary, 'preferences.surface.openActivitiesSettings', 'Activities Customisation CTA i18n key (en)');
checkPresent(spanishDictionary, 'preferences.surface.activitiesSettings', 'Activities Customisation title i18n key (es)');
checkPresent(spanishDictionary, 'preferences.surface.openActivitiesSettings', 'Activities Customisation CTA i18n key (es)');
// The extension detail no longer lists per-surface status cards or their
// legend (user request: remove the block for every plugin). The detail body is
// the tier, the description, the offline status and the config cards.
checkAbsent(component, 'pref-surface-card', 'extension detail surface cards removed');
checkAbsent(component, 'pref-surface-legend', 'extension detail surface legend removed');
checkAbsent(component, 'function _surfRow', 'surface card builder removed with the block');
checkPresent(component, 'width: 44px; height: 44px;', '44px switch hit area');
checkPresent(component, 'top: 10px; left: 0;', 'centered compact switch track');
checkPresent(shell, "include('src/panels/UnitsPanel.css')", 'Units inspector stylesheet include');
checkPresent(shell, "include('src/panels/UnitsPanel.mjs')", 'Units inspector script include');
checkPresent(shell, "registerPanel('units', window.UnitsPanel)", 'Units inspector registration');
checkPresent(shell, "include('src/panels/ApiKeysPanel.css')", 'API inspector stylesheet include');
checkPresent(shell, "include('src/panels/ApiKeysPanel.mjs')", 'API inspector script include');
checkPresent(shell, "registerPanel('api-keys', window.ApiKeysPanel)", 'API inspector registration');
checkPresent(apiKeysPanel, 'data-api-config-input=', 'API inspector input hook');
checkPresent(apiKeysPanel, 'data-api-config-visibility=', 'API inspector visibility hook');
checkAbsent(apiKeysPanel, 'data-api-config-copy=', 'API inspector copy button removed (raw keys never hydrate into the field)');
checkPresent(apiKeysPanel, 'data-api-config-verify=', 'API inspector verification hook');
checkPresent(apiKeysPanel, 'focusKey', 'API inspector focused-provider support');
checkPresent(apiKeysPanel, 'window.__preferencesApiKeys', 'API inspector bridge usage');
checkPresent(apiKeysPanel, '_apiKeysGroupByCategory', 'API inspector category grouping');
checkPresent(apiKeysCss, '.api-cfg-card', 'API inspector card styling');
checkPresent(apiKeysCss, 'min-height: 44px;', 'API inspector input/toggle touch target');
checkPresent(apiKeysCss, 'border-left: 1px solid var(--border-mockup', 'API visibility control divider');
checkPresent(apiKeysCss, '.api-cfg-visibility {', 'API visibility control styling');
checkPresent(apiKeysCss, '.api-cfg-input:focus-visible {', 'API key input focus ring');
checkPresent(apiKeysCss, 'justify-content: center;', 'API visibility control centering');
checkPresent(apiKeysCss, '.api-cfg-btn-verify', 'API verify button styling');
checkPresent(apiKeysCss, 'display: flex;', 'API action row uses flex');
checkPresent(apiKeysCss, '@media (max-width: 520px)', 'API action group mobile fallback');
checkPresent(apiKeysCss, 'padding: 2px 0 16px;', 'API mobile panel spacing');
checkPresent(apiKeysCss, 'padding: 10px;', 'API mobile card spacing');
checkPresent(apiKeysCss, 'text-overflow: ellipsis;', 'API mobile key overflow protection');
checkPresent(apiKeysCss, 'flex-wrap: wrap;', 'API mobile actions wrap');
checkPresent(apiKeysCss, 'min-height: 40px;', 'API mobile action touch target');
checkPresent(apiKeysCss, '@media (max-width: 380px)', 'extra narrow API fallback');
checkPresent(apiKeysCss, 'padding-inline: 8px;', 'extra narrow API card spacing');
checkPresent(apiKeysCss, '.api-cfg-status-badge.is-configured', 'API inspector verification badge');
checkPresent(apiKeysCss, '.api-cfg-summary-bar', 'API inspector summary bar');
checkPresent(apiKeysCss, '.api-cfg-group-label', 'API inspector category group label');
checkPresent(apiKeysCss, '.api-cfg-security-notice', 'API inspector security notice');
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
checkAbsent(rightConfigCss, '.necfg-row', 'shared CSS does not restyle Celestial Outlook rows');
checkAbsent(rightConfigCss, '.notif-cfg-row', 'shared CSS does not restyle notification toggle rows');
checkPresent(unitsPanel, "window.UnitsPanel = UnitsPanel", 'Units panel global registration');
checkPresent(unitsPanel, "Storage.agm.getWeightUnit", 'Units panel canonical state read');
checkPresent(unitsPanel, "window.globalSetWeightUnit(value)", 'Units panel global state bridge');
checkPresent(unitsPanel, 'aria-pressed="', 'Units panel accessible selection state');
checkPresent(unitsCss, '.units-option[aria-pressed="true"]', 'Units panel selected state styling');
checkPresent(component, 'window.__preferencesApiKeys = {', 'API provider bridge');
checkPresent(component, 'window.globalRefreshApiKeyOverview = function', 'API overview refresh bridge');
// Fail-closed persistence gate (user report: "key saved, but the config is
// empty again"): the server's error responses (401/403/400/500) carry no
// `success` field, so the old `success === false` guard treated them as
// SUCCESS — flashing "Saved" for a write that never persisted. The save
// handler must require an explicit `success: true` (plus HTTP ok) before it
// updates the status cache or flashes the saved chip.
checkPresent(component, 'data.success !== true', 'API key save fails closed unless the server body says success:true');
checkAbsent(component, 'data.success === false', 'old error-guard (success === false) removed — it masked server errors as saves');
checkAbsent(apiOverviewRenderer, 'data-api-key-input=', 'inline API key input removed from API overview');
checkAbsent(apiOverviewRenderer, 'data-test-key=', 'inline API verification controls removed from API overview');
checkAbsent(apiOverviewRenderer, 'data-copy-key=', 'inline API copy controls removed from API overview');
[
  '.pref-root[data-view-mode="table"] .pref-card-grid',
  '.pref-root[data-view-mode="table"] .pref-api-key-grid',
  '.pref-root[data-view-mode="table"] .pref-tile-top',
  '.pref-root[data-view-mode="table"] .pref-api-overview-grid',
  '.pref-root[data-view-mode="table"] .pref-api-overview-card',
  '.pref-root[data-view-mode="table"] .pref-support-row',
  '.pref-root[data-view-mode="table"] .pref-dev-actions',
  '.pref-root[data-view-mode="table"] .pref-dev-btn'
].forEach((marker) => checkPresent(component, marker, 'global Table mode record-row layout'));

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
// The chip carries the localized title/text hooks (data-i18n-title +
// inner data-i18n span) while keeping the hidden-by-default contract.
const recentChipMarkupCount = (component.match(/class="pref-recent-chip" data-i18n-title="preferences.changedInSession" title="Changed in this session" hidden>/g) || []).length;
if (recentChipMarkupCount !== 3) throw new Error('Expected 3 hidden Recently-changed chips, found ' + recentChipMarkupCount);
checkPresent(component, 'data-i18n="preferences.recentlyChanged">Recently changed</span>', 'Recently-changed chip text is localized via data-i18n');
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
  "'preferences.condensed.apiKeysReady':",
  "'preferences.condensed.extensions':",
  "'preferences.view.grid':",
  "'preferences.view.table':"
].forEach((marker) => {
  checkPresent(englishDictionary, marker, 'English compact Preferences translations');
  checkPresent(spanishDictionary, marker, 'Spanish compact Preferences translations');
});

// The condensed quick-jump row + tier line must be LOCALIZED, not merely
// keyed. It read strings through a `window.i18n` probe that does not exist in
// this app, so every chip label, the nav's accessible name, the counter
// badge's aria-label, the Pro-only suffix and the plan pill silently rendered
// English — and because that resolver's fallback helper was `fallback || key`,
// the tier microcopy (empty fallback) printed "preferences.upsell.tier.globalLine"
// as visible copy. The canonical translator is window.globalT, and an
// unresolvable key must now yield '' rather than the key itself.
const quickJumpStart = component.indexOf('window.globalRenderPrefQuickJump = function');
const quickJumpEnd = component.indexOf('window.globalRenderProUpsellStrip = function', quickJumpStart);
if (quickJumpStart < 0 || quickJumpEnd < 0) throw new Error('Could not isolate globalRenderPrefQuickJump()');
const quickJump = component.slice(quickJumpStart, quickJumpEnd);
checkPresent(quickJump, "typeof window.globalT === 'function'", 'quick-jump row resolves strings through the canonical window.globalT');
checkAbsent(quickJump, 'window.i18n', 'quick-jump row no longer probes the non-existent window.i18n object');
checkAbsent(quickJump, '|| key;', 'quick-jump resolver never falls back to printing a raw dotted key');
checkPresent(quickJump, "aria-label=\"' + _t('preferences.quickjump.aria'", 'quick-jump nav carries a localized accessible name');
checkPresent(quickJump, "'preferences.quickjump.proOnly'", 'Pro-only chip suffix is a dict lookup');
checkPresent(quickJump, "'preferences.quickjump.itemCountAria'", 'counter badge aria-label is a dict lookup');
checkPresent(quickJump, "'preferences.quickjump.itemCountOneAria'", 'counter badge aria-label has a singular form (Support is always 1)');
checkPresent(quickJump, "var tierLine = tierCopy ? '<p class=\"pref-tier-microcopy\">'", 'tier microcopy is omitted rather than left as an empty paragraph');
// The condensed hero's tier pill: the Basic label must resolve too, not only Pro.
checkPresent(renderer, "_t('preferences.tier.basic', 'Basic')", 'condensed hero tier pill localizes the Basic label');
[
  "'preferences.quickjump.aria':",
  "'preferences.quickjump.itemCountAria':",
  "'preferences.quickjump.itemCountOneAria':",
  "'preferences.quickjump.proOnly':"
].forEach((marker) => {
  checkPresent(englishDictionary, marker, 'English quick-jump chrome translations');
  checkPresent(spanishDictionary, marker, 'Spanish quick-jump chrome translations');
});

// ── Night mode: Off / On / Auto (user request) ─────────────────────────
// Preferences carries the same three states the footer cycle button walks,
// through the shell's single-writer seam (globalGetNightMode /
// globalSetNightMode, owned by ChromeMounts). These pins cover the tile
// markup, the routing, the accent-scoped segment rule, both locales, and
// the two-layer night token block in index-shell.html: surfaces darken for
// everyone, while the red identity applies ONLY when no color tint is
// chosen — a tinted night keeps the tint's hue (never writes the key here).
checkPresent(component, "data-night-pref=\"' + o[0] + '\"", 'night tile renders data-night-pref per state');
checkPresent(component, "['off', '☀️', 'preferences.nightMode.off', 'Off']", 'night tile Off segment');
checkPresent(component, "['on', '🌙', 'preferences.nightMode.on', 'On']", 'night tile On segment');
checkPresent(component, "['auto', '🌇', 'preferences.nightMode.auto', 'Auto']", 'night tile Auto segment');
checkPresent(component, 'class="pref-tile-segmented pref-night-seg"', 'night segments reuse the segmented primitive');
checkPresent(component, 'aria-label="Night mode"', 'night segment group carries an accessible name');
// Selected-option description (user request): a live line under the control
// says what the chosen option does; the group points at it via
// aria-describedby, and the key follows both the rendered and clicked mode
// so the copy stays locale-translatable through data-i18n.
checkPresent(component, 'id="pref-night-desc" aria-live="polite"',
  'the sub-panel carries a live description of the selected option');
checkPresent(component, 'aria-describedby="pref-night-desc"',
  'the segmented group points at its description for screen readers');
checkPresent(component, 'var st = stateMsgs[mode] || stateMsgs.off;',
  'the initial description falls back to Off for an unknown mode');
checkPresent(component, "' + st[0] + '\">' + st[1] + '</p>'",
  'the initial description carries its i18n key and copy');
checkPresent(component, "'preferences.nightMode.state.' + mode",
  'the description key follows the clicked option');
checkPresent(component, '.insp-subpanel-body .pref-night-desc { margin-top:',
  'the description is spaced under the control within the sub-panel body');
checkPresent(component, 'window.globalGetNightMode()', 'night tile reads through the shell seam');
checkPresent(component, 'window.globalSetNightMode(mode)', 'night tile writes through the ONE shell writer');
checkPresent(component, '.pref-night-seg .pref-seg-btn.active {', 'night segments are accent-scoped (not the fixed cyan)');
checkAbsent(component, "localStorage.setItem('td_night_mode'", 'Preferences never writes the night key directly (single writer)');
checkAbsent(component, "localStorage.getItem('td_night_mode'", 'Preferences never reads the night key directly (single writer)');
// index-shell.html — layer 1 (universal surfaces) + layer 2 (no-tint red).
checkPresent(shell, 'html[data-night-mode]:not([data-color-tint])', 'night red identity is scoped to no-tint');
checkPresent(shell, 'html[data-night-mode][data-color-tint="default"]', 'the default tint counts as no tint for night');
checkPresent(shell, '--text-tertiary: #ef4444', 'night tertiary meets AA on near-black');
checkAbsent(shell, '--text-tertiary: #b91c1c', 'the AA-failing night tertiary is gone');
checkPresent(shell, '--shell-chroma: var(--accent, #ef4444)', 'shell chrome follows the (possibly tinted) accent');
checkPresent(shell, ':where(html.night-mode-anim', 'theme cross-fade is zero-specificity (element rules win)');
if (!/@media \(prefers-reduced-motion: no-preference\) \{\s*:where\(html\.night-mode-anim/.test(shell)) {
  throw new Error('night cross-fade is not wrapped in the reduced-motion guard');
}
checks += 1;
checkPresent(shell, 'html[data-night-mode] img { filter: brightness(0.92)', 'photos dim at night');
checkPresent(shell, 'html[data-night-mode] canvas { filter: brightness(0.88)', 'chart canvases dim at night');
checkPresent(shell, 'html[data-night-mode] .td-svg-backdrop-layer { filter: brightness(0.72)', 'SVG backdrops dim at night');
checkPresent(shell, "nmv === 'auto' && (function () {", 'pre-paint boot mirrors the auto clock window');
checkPresent(shell, "nmMeta.setAttribute('content', '#050507')", 'pre-paint boot flips theme-color to night black');
[
  "'shell.footer.nightMode.on':",
  "'shell.footer.nightMode.auto':",
  "'preferences.nightMode':",
  "'preferences.nightMode.desc':",
  "'preferences.nightMode.off':",
  "'preferences.nightMode.on':",
  "'preferences.nightMode.auto':",
  "'preferences.nightMode.state.off':",
  "'preferences.nightMode.state.on':",
  "'preferences.nightMode.state.auto':"
].forEach((marker) => {
  checkPresent(englishDictionary, marker, 'English night-mode translations');
  checkPresent(spanishDictionary, marker, 'Spanish night-mode translations');
});

// ── Offline Support → "Cached data" sub-panel (user request) ────────────
// The tile is a nav row (Sidebar / Night-mode pattern) whose switch keeps
// toggling; the sub-panel lists what is cached with sizes and offers ONE
// clear action. Inventory and clear both route through the OWNERS —
// AppCache.stats()/clear() and the OfflineCache TILE_CACHE bridge — this
// panel never reads __app_cache itself and never calls the factory-reset
// path (globalClearCache() → localStorage.clear() wipes user data).
checkPresent(component, "wrapAttrs: 'data-offline-open-config=\"1\" role=\"button\" tabindex=\"0\"'",
  'the Offline Support tile is a nav row that opens the cached-data sub-panel');
checkPresent(component, 'window.renderOfflineCacheSubpanel', 'the sub-panel has a renderer');
checkPresent(component, 'window.__prefOfflineInit', 'the sub-panel wires through a bind-once init');
checkPresent(component, '[data-subpanel="offline-cache"] .insp-subpanel-body',
  'the clear action re-renders the OPEN sub-panel in place (idempotent open)');
checkPresent(component, 'window.AppCache.stats()', 'inventory is measured through the AppCache owner');
checkPresent(component, 'window.AppCache.clear()', 'clear routes through the AppCache owner');
checkPresent(component, 'window.OfflineCache.TILE_CACHE',
  'map tiles are measured through the OfflineCache bridge');
checkPresent(component, "n.indexOf('td-tiles-') === 0",
  'clear deletes only the app tile cache, never every Cache Storage entry');
checkPresent(component, 'data-offline-clear-cache', 'the clear action is delegated');
checkPresent(component, 'data-offline-tiles-meta', 'the tiles row carries the async size hook');
checkAbsent(component, 'globalClearCache()',
  'cache clearing never routes through the factory-reset path');

// Sound effects (master plan §A): the tile exists, its switch is keyed so the
// panel can wire it, and the WRITE goes through the owner of the AudioContext
// and of `td_sound_enabled` — never to that key directly.
checkPresent(component, 'data-pref-key="soundEffects"', 'the sound-effects switch is rendered');
checkPresent(component, 'data-i18n="preferences.sound.title"', 'the sound tile names itself through the dict');
checkPresent(component, 'data-i18n="preferences.sound.desc"', 'the sound tile explains itself through the dict');
checkPresent(component, 'NC.setSoundEnabled(desired)',
  'the switch writes through NotificationCenter.setSoundEnabled (the key has ONE owner)');
checkAbsent(component, "localStorage.setItem('td_sound_enabled'",
  'the panel never writes td_sound_enabled itself');

[
  "'preferences.sound.title':",
  "'preferences.sound.desc':"
].forEach((marker) => {
  checkPresent(englishDictionary, marker, 'English sound-effects translations');
  checkPresent(spanishDictionary, marker, 'Spanish sound-effects translations');
});

[
  "'preferences.offlineCache.title':",
  "'preferences.offlineCache.weather':",
  "'preferences.offlineCache.astro':",
  "'preferences.offlineCache.places':",
  "'preferences.offlineCache.trips':",
  "'preferences.offlineCache.gear':",
  "'preferences.offlineCache.other':",
  "'preferences.offlineCache.tiles':",
  "'preferences.offlineCache.total':",
  "'preferences.offlineCache.empty':",
  "'preferences.offlineCache.measuring':",
  "'preferences.offlineCache.clear':",
  "'preferences.offlineCache.clearNote':",
  "'preferences.offlineCache.cleared':"
].forEach((marker) => {
  checkPresent(englishDictionary, marker, 'English cached-data translations');
  checkPresent(spanishDictionary, marker, 'Spanish cached-data translations');
});

// ── Tier switch refreshes every mounted Preferences root ───────────────
// Switching to Advanced must update the segmented control AND the side-nav
// lock state wherever the panel lives (modal, inline container or inspector
// slot). The upsell CTA used to refresh only #modal-body/inline-container,
// leaving an inspector-slot panel showing Basic and locked Extensions.
checkPresent(component, 'window.globalRefreshPrefTierUI = function (rootEl, opts)', 'tier refresh has one exported owner');
checkPresent(component, "document.querySelectorAll('[data-pref-root]')", 'tier refresh finds mounted roots, including the inspector slot');
checkPresent(component, "root.classList.contains('pref-root--fullscreen')", 'tier refresh keeps the fullscreen sizing class');
checkPresent(component, "pref-sidenav-item.active[data-section-target]", 'tier refresh keeps the active section');
checkPresent(component, "window.globalRefreshPrefTierUI(null, { wire: false, load: false })", 'modal tier switch uses the shared root refresh before its own wiring');
checkPresent(component, "window.globalRefreshPrefTierUI() : [];", 'upsell CTA uses the shared root refresh');
checkPresent(component, "window.globalRefreshPrefTierUI(root);", 'segmented tier switch uses the shared root refresh');

// ── Advanced upgrade celebration modal ─────────────────────────────────
// Switching to Advanced shows a visual dialog, names the new plugins from the
// canonical catalog, plays the fanfare through NotificationCenter, and fires
// the shared confetti owner (which respects reduced motion).
const celebrateStart = component.indexOf('window.globalCelebrateProUpgrade = function ()');
const celebrateSrc = celebrateStart < 0 ? '' : component.slice(celebrateStart, celebrateStart + 12000);
checkPresent(celebrateSrc, "nc.playSound('fanfare')", 'Advanced upgrade plays the fanfare through NotificationCenter');
checkPresent(celebrateSrc, "globalGetPluginCatalog()", 'Advanced upgrade reads the canonical plugin catalog for its plugin list');
checkPresent(celebrateSrc, "pl.tier === 'pro'", 'the celebration lists only Advanced plugins');
checkPresent(celebrateSrc, 'tier-cel-plugins', 'the celebration renders the new-plugin grid');
checkPresent(celebrateSrc, "t('preferences.tier.celebrate.pluginsTitle'", 'the plugin section has an i18n title');
checkPresent(celebrateSrc, "setTimeout(function () { try { cf(); } catch (_) {} }, 420)", 'the confetti burst repeats for a fuller celebration');
[
  "preferences.tier.celebrate.enabledTitle",
  "preferences.tier.celebrate.pluginsTitle",
  "preferences.tier.celebrate.pluginsHint",
  "preferences.tier.celebrate.count"
].forEach((key) => {
  checkPresent(englishDictionary, "'" + key + "':", 'English Advanced celebration key ' + key);
  checkPresent(spanishDictionary, "'" + key + "':", 'Spanish Advanced celebration key ' + key);
});

console.log('PreferencesCondensed.tests.js: ' + checks + ' passed, 0 failed');
