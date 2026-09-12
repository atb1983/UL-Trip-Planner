'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const panelPath = path.join(__dirname, 'CelestialOutlookPanel.mjs');
const dictPath = path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs');
const panelSrc = fs.readFileSync(panelPath, 'utf8');
const dictSrc = fs.readFileSync(dictPath, 'utf8');
const cssSrc = fs.readFileSync(path.join(__dirname, 'CelestialOutlookPanel.css'), 'utf8');

// The Group by control is rendered in the overflow menu. Type is the
// default for new users while Month and None remain selectable.
assert.match(panelSrc, /function _getCelGroupMode\(\)[\s\S]+?val === 'month'[\s\S]+?val === 'type'[\s\S]+?val === 'none'/,
  'group mode accepts the persisted month/type/none values');
assert.match(panelSrc, /function _getCelGroupMode\(\)[\s\S]+?return 'type';/,
  'group mode defaults to Type for new users (no persisted preference)');
assert.match(panelSrc, /function _buildCelGroupButtons\(S\)[\s\S]+?data-group-mode="' \+ options\[g\]\.id/,
  'overflow menu renders data-group-mode controls');
assert.match(panelSrc, /id="cel-group-row"[\s\S]+?_buildCelGroupButtons\(S\)/,
  'overflow menu includes the Group by row');
assert.match(panelSrc, /function _groupCelEvents\(events, S\)/,
  'grouping adapter exists');
assert.ok((panelSrc.match(/_groupCelEvents\(events, S\)/g) || []).length >= 3,
  'grid, initial table, and live table rendering use the selected grouping');
assert.match(panelSrc, /function _wireTableRows\(\)[\s\S]+?tableTbody\.querySelectorAll\('\.cel-item-clickable'\)/,
  'table rows use the dedicated wiring helper');
assert.ok(cssSrc.includes('.cel-table .cel-td-action .cel-inspect-btn')
  && cssSrc.includes('min-height: 44px')
  && cssSrc.includes('margin: 0 !important'),
  'table Inspect action stays vertically centered with an accessible target');
assert.match(panelSrc, /function _wireTableRows\(\)[\s\S]+?tableTbody\.querySelectorAll\('\.cel-item-clickable'\)/,
  'table rows use the dedicated wiring helper');
// The mount must wire clicks against the SAME events array the body built
// (returned as `{ html, events }`). A separately re-read array was shorter
// because the builder appends synthetic Milky Way / constellations / local
// planets — so appended rows' data-event-idx pointed past the wiring array
// and their Inspect/details silently did nothing.
assert.ok(panelSrc.includes('return { html: html, events: events };'),
  'body builder returns the events array alongside the HTML');
assert.match(panelSrc, /var body = _celestialPanelBuildBodyHtml\(props\);[\s\S]+?var events = body\.events;/,
  'mount wires against the same events array the body was built with');
assert.equal((panelSrc.match(/var events = _celestialPanelReadEvents\(\);\n\s*slotEl\.innerHTML = _celestialPanelBuildBodyHtml\(props\);/g) || []).length, 0,
  'mount no longer reads events separately from the body build');
assert.equal((panelSrc.match(/var clickables = slotEl\.querySelectorAll\('\.cel-item-clickable'\)/g) || []).length, 0,
  'table rows are not wired a second time by a global clickables loop');
assert.match(panelSrc, /var nonTableItems = slotEl\.querySelectorAll\('\.sheet-condensed \.cel-item-clickable, #cel-view-grid-container \.cel-item-clickable[^']*'\)/,
  'condensed and grid items retain inspection wiring without touching table rows');
assert.match(panelSrc, /role=.*button/,
  'condensed and grid event items expose keyboard button semantics');
assert.ok(panelSrc.includes('tabindex='),
  'condensed and grid event items expose keyboard focus targets');
assert.ok(panelSrc.includes('data-event-idx=') && panelSrc.includes('data-cat=')
  && /\{ id: 'constellation',/.test(panelSrc),
  'grid event cards retain event metadata for inspection');
assert.ok(!panelSrc.includes('class="cel-viscon"') && !cssSrc.includes('.cel-viscon {'),
  'standalone constellation visibility block is removed while the category remains');
assert.match(panelSrc, /cachedRpc\('getAstroEventsData',[\s\S]+?\{ forceRefresh: !!forceRefresh \}\)/,
  'Celestial refresh forwards an explicit forceRefresh option to cachedRpc');
assert.match(panelSrc, /_fetchCelestialEvents\(true\)[\s\S]+?celestialPanelMount\(slotEl, props\)/,
  'overflow refresh bypasses cache and remounts with the fresh response');
assert.match(panelSrc, /function _celestialPanelBuildBodyHtml\(props\)[\s\S]+?var visiblePlanets = _celestialVisiblePlanets\(/,
  'planet visibility data is computed where the shared event collection is built');
// Consolidation (user request 2026-09): the "Major Solar System Objects
// visibility" right-inspector sub-panel and its "Show details" toggle were
// removed — solar-system bodies now appear in the all-category Visible
// Tonight disclosure inside the .cel-solar-context card.
assert.ok(!panelSrc.includes('cel-solar-context-toggle')
  && !panelSrc.includes('celestial-planet-visibility')
  && !panelSrc.includes('cel-planet-visibility'),
  'the planet-visibility sub-panel and its Show details toggle are removed');
assert.ok(!panelSrc.includes('id="cel-solar-context-details"'),
  'solar context does not render an inline expanding details panel');
// The next-event spotlight moved out of the hero into the .cel-solar-context
// card, which now renders a coherent "Current & Next events" component:
// the ☀️ Tonight summary (current, with Show details) above the next-event
// spotlight (next, with the live countdown).
assert.ok(!/nextEvent: nextEv \? \{/.test(panelSrc),
  'hero no longer renders its own next-event spotlight (moved to the card)');
assert.match(panelSrc, /class=\"cel-solar-context\"/,
  'solar-context card still exists as the combined current+next surface');
assert.match(panelSrc, /cel-solar-context-current[\s\S]+?panel\.celestial\.objectsTonight/,
  'card hosts the current Tonight summary row with the all-category object count');
assert.match(panelSrc, /cel-hero-spotlight cel-solar-context-next[\s\S]+?cel-hero-countdown/,
  'card hosts the next-event spotlight with its countdown');
assert.match(panelSrc, /cel-solar-context-current[\s\S]+?cel-hero-spotlight cel-solar-context-next/,
  'current row renders above the next-event spotlight in one card');
// User request (2026-08): the solar-context card moved ABOVE the search
// toolbar (it used to render below it). Lock the new order so a future
// reorder doesn't silently regress the layout.
assert.match(panelSrc, /close cel-hero-zone[\s\S]+?class=\"cel-solar-context\"[\s\S]+?class=\"cel-full-toolbar\"/,
  'solar-context renders above the full toolbar (right after the hero)');
assert.match(cssSrc, /\.cel-solar-context\s*\{[\s\S]+?flex-direction: column/,
  'solar-context card stacks current+next vertically');
assert.ok(!cssSrc.includes('.cel-solar-context-toggle {'),
  'the removed Show details toggle carries no residual CSS');
// Consolidation (user request 2026-09): the deep-sky "Visible Tonight" block
// moved out of its own tall banner and into the solar-context card as a
// collapsed-by-default disclosure, so tonight's sky reads as one section.
assert.match(panelSrc, /var tonightHtml = _celestialPanelTonightHtml\(tonightTargets, S\);[\s\S]+?class="cel-solar-context"[\s\S]+?\+ tonightHtml[\s\S]+?<\/section>/,
  'the Visible Tonight block is nested inside the consolidated solar-context card');
assert.equal((panelSrc.match(/html \+= _celestialPanelTonightHtml\(/g) || []).length, 0,
  'the tonight block no longer renders as a standalone banner below the toolbar');
// Consolidation (user request 2026-09): the Visible Tonight list is the single
// tonight surface — every category, not just deep-sky objects — and the
// .cel-filters chips filter it alongside the event rows.
assert.match(panelSrc, /function _celestialPanelTonightTargets\(ctx, enrichedSky, starlinkCached\)/,
  'the tonight list is built from every category (deep-sky + solar system + Starlink)');
assert.match(panelSrc, /var SOLAR_BODIES = \['Moon',[\s\S]+?type: body === 'Moon' \? 'moon' : 'planet'/,
  'solar-system bodies join the tonight list with canonical moon/planet types');
assert.match(panelSrc, /type: 'satellite'[\s\S]+?visibleTonight:/,
  'Starlink passes join the tonight list');
assert.match(panelSrc, /class="cel-deepsky-tile cel-item-clickable" data-cat="/,
  'tonight tiles carry the canonical data-cat the filter chips key off');
assert.match(panelSrc, /function _applyCelFilter\(cat\)[\s\S]+?\.cel-deepsky-tile\[data-cat\]/,
  'filter chips apply to tonight tiles as well as event rows');
assert.match(panelSrc, /class="cel-deepsky-empty" hidden/,
  'an empty-grid note explains a filter that matches no tonight target');
assert.match(cssSrc, /\.cel-deepsky-empty \{/,
  'the empty-grid note is styled');
// The Starlink chip was only shown when a pass sat in the lookahead window;
// it now shows whenever Starlink data exists (user request).
assert.match(panelSrc, /var satelliteChip = ctype\.id === 'satellite' && starlinkAvailable/,
  'the Starlink chip is available whenever Starlink data exists');
// A native <details>/<summary> disclosure, not a JS-wired button: the panel
// body also renders through getContent() in hosts (globalShowPanel modal
// route) that never run mount()'s handlers.
assert.match(panelSrc, /class="cel-deepsky-section">'[\s\S]+?class="cel-deepsky-toggle">/,
  'deep-sky section is a details/summary disclosure');
assert.match(panelSrc, /<\/summary>'[\s\S]+?class="cel-deepsky-grid">/,
  'collapsed deep-sky disclosure keeps the tile grid as its body');
assert.ok(!panelSrc.includes('deepSkyToggle') && !panelSrc.includes("class=\"cel-deepsky-toggle\" id="),
  'deep-sky disclosure needs no JS toggle wiring');
assert.match(cssSrc, /\.cel-deepsky-section\[open\] \.cel-deepsky-chevron/,
  'deep-sky chevron reflects the expanded state');
assert.match(cssSrc, /\.cel-deepsky-toggle::-webkit-details-marker/,
  'deep-sky summary drops the default disclosure marker');
assert.match(cssSrc, /\.cel-deepsky-toggle::after\s*\{\s*content:\s*none/,
  'deep-sky summary drops the legacy global summary chevron');
// User request: the in-card Inspect button was pushed down by the legacy
// unscoped _forms.css `button { margin-top:25px }` leak. Fix: width:auto +
// margin:0 !important neutralize it. The planet-visibility row variant was
// removed with its sub-panel; the shared card variant remains.
assert.match(cssSrc, /\.cel-card-inspect-btn[\s\S]+?width:auto[\s\S]+?margin:0 !important[\s\S]+?display:inline-flex/,
  'in-card inspect button resets the _forms.css width/margin leaks');
// The type pill resolves from the canonical taxonomy (`_celTypeOne`) — the
// hardcoded per-type English map this assertion used to key off is gone; the
// contract being checked is unchanged: constellation details run through the
// shared right-inspector detail flow with a localized type pill.
assert.ok(panelSrc.includes('_celTypeOne(typeLabel)')
  && panelSrc.includes("eventObj.type === 'constellation'")
  && panelSrc.includes("globalRightInspector.openSubPanel('celestial-detail'"),
  'Constellation details use the right-inspector detail flow');
// The altitude fact renders in the SHARED detail body for every solar body
// (Sun / Moon / planets) — the per-type planet branch this assertion used to
// key off was consolidated into `_celDetailBodyHtml`; the contract (planet
// details state the altitude) is unchanged.
assert.match(panelSrc, /isSolarBody \|\| isDeepSkyEvent\) && eventObj\.altitude != null/,
  'Planet details include visibility altitude in the right inspector');
assert.match(panelSrc, /cel-card-inspect-btn[\s\S]+?gridInspectButtons[\s\S]+?_openCelestialEventDetail\(events\[idx\]\)/,
  'constellation and other grid card Inspect actions open the shared detail view');
assert.match(panelSrc, /id="cel-view-table" class="cel-table"/,
  'Celestial table has a stable translated table surface');
assert.match(panelSrc, /tableLabel/,
  'Celestial table container has a localized accessible label');
assert.match(panelSrc, /S\.t\('panel\.celestial\.type.' \+ \(et\.type \|\| 'other'\)/,
  'live table category cells use localized type labels');
assert.equal((panelSrc.match(/id=\\?"cel-optional-row\\?"/g) || []).length, 0,
  'optional-events overflow section removed (Milky Way always shown, user request)');
assert.match(panelSrc, /\{ id: 'milky-way',[\s\S]+?chipKey: 'panel\.celestial\.milkyWay'/,
  'Milky Way is a canonical chip type in the taxonomy');
assert.ok(!panelSrc.includes('data-cel-optional'),
  'Milky Way no longer has an optional-category toggle in the overflow (always shown, user request)');
assert.ok(!panelSrc.includes("data-cat=\"conjunction\""),
  'conjunction filter chip is removed');
assert.match(panelSrc, /var typeOrder = CEL_TYPES\.map\(function \(t\) \{ return t\.id; \}\)/,
  'Type grouping order is derived from the canonical taxonomy');
assert.match(panelSrc, /\{ id: 'sun',[\s\S]+?\{ id: 'planet',/,
  'taxonomy keeps sun before planet');
// Deep-sky types + Starlink are promoted into the shared event collection so
// the filter chips, Type grouping, and table rows cover them (user request).
assert.match(panelSrc, /deepSkyVisible = _celestialPanelDeepSky\(missionCtx, enrichedSky\)\.filter[\s\S]+?events\.push\(\{[\s\S]+?deepSky: true/,
  'well-placed deep-sky objects are promoted into the shared event collection');
assert.match(panelSrc, /\{ id: 'galaxy'[\s\S]+?\{ id: 'nebula'[\s\S]+?\{ id: 'cluster'[\s\S]+?\{ id: 'star'[\s\S]+?\{ id: 'satellite'/,
  'taxonomy exposes the deep-sky types and Starlink in chip order');
assert.match(panelSrc, /for \(var ct = 0; ct < CEL_TYPES\.length; ct\+\+\)[\s\S]+?data-cat="' \+ ctype\.id/,
  'filter chips are generated from the canonical taxonomy');
// NEO is a first-class taxonomy type (icon/accent/Type-group/i18n) but was the
// only one without a filter chip — it was reachable only through "All".
assert.match(panelSrc, /\{ id: 'neo',[\s\S]+?chipKey: 'panel\.celestial\.neos'[\s\S]+?chip: 'conditional' \}/,
  'Near-Earth objects are a canonical chip type');
assert.match(panelSrc, /typeCounts\[evtType\] = \(typeCounts\[evtType\] \|\| 0\) \+ 1/,
  'chip counts are tallied from the events array');
// Deep-sky avatars landed earlier; planet/constellation/milky-way/sun still
// fell through to the generic cel-ava-default gradient.
assert.match(panelSrc, /function _celAvaCls\(type\) \{[\s\S]+?meta\.avatar/,
  'avatar class resolves from the canonical taxonomy');
assert.match(panelSrc, /\{ id: 'planet',[\s\S]+?avatar: 'cel-ava-planet'/,
  'planet events get a type-specific avatar class');
assert.match(panelSrc, /\{ id: 'milky-way',[\s\S]+?avatar: 'cel-ava-milky-way'/,
  'Milky Way gets a type-specific avatar class');
assert.match(panelSrc, /\{ id: 'constellation',[\s\S]+?avatar: 'cel-ava-constellation'/,
  'constellation events get a type-specific avatar class');
assert.match(panelSrc, /\{ id: 'sun',[\s\S]+?avatar: 'cel-ava-sun'/,
  'sun events get a type-specific avatar class');
assert.match(cssSrc, /\.cel-ava-sun \{/,
  'sun avatar gradient is defined');
assert.match(cssSrc, /\.cel-ava-planet \{/,
  'planet avatar gradient is defined');
assert.match(cssSrc, /\.cel-ava-constellation \{/,
  'constellation avatar gradient is defined');
assert.match(cssSrc, /\.cel-ava-milky-way \{/,
  'Milky Way avatar gradient is defined');
// Flow-card timing badge and month grouping used hardcoded English.
assert.match(panelSrc, /function _celTimingLabel\(d, S\)[\s\S]+?panel\.celestial\.inDays/,
  'flow-card timing label is localized');
assert.match(panelSrc, /toLocaleString\(_celLocale\(\), \{ month: 'long'/,
  'month grouping uses the active locale');
assert.ok(dictSrc.includes("'panel.celestial.neos'") && dictSrc.includes("'panel.celestial.inDays'"),
  'new NEO chip and timing labels exist in the i18n dictionary');
assert.ok(dictSrc.includes("'panel.celestial.starlinkSummary'"),
  'collapsed Starlink summary label exists in the i18n dictionary');
// Starlink is part of the consolidated current/next card, not a standalone
// tall block above the filter chips (user request: one sky section).
assert.match(panelSrc, /<section class="cel-solar-context"[\s\S]+?starlinkMountHtml[\s\S]+?<\/section>/,
  'Starlink placeholder nests inside the consolidated solar-context section');
assert.match(panelSrc, /'<details class="cel-starlink-section">'[\s\S]+?cel-starlink-toggle[\s\S]+?<\/details>'/,
  'Starlink fleet renders as a collapsed native disclosure');
assert.ok(!/html \+= '<div id="cel-starlink-mount"/.test(panelSrc),
  'Starlink placeholder is no longer emitted as a standalone block');
// Wrapper classes with no CSS contract were dropped (user request).
assert.ok(!/class="cel-starlink-passes"/.test(panelSrc),
  'no dead cel-starlink-passes wrapper class in the Starlink markup');
assert.ok(!/class="cel-starlink-reentries"/.test(panelSrc),
  'no dead cel-starlink-reentries wrapper class in the Starlink markup');
// The placeholder is emitted only when it can carry content, and ships hidden
// when only the live service can fill it (user request: never show an empty
// Starlink block).
assert.match(panelSrc, /var starlinkAvailable = !!\(starlinkHtml \|\| starlinkCanFill\)[\s\S]+?var starlinkMountHtml = starlinkAvailable/,
  'Starlink placeholder renders only when cached data or the live service can fill it');
assert.match(panelSrc, /\+ \(starlinkHtml \? '' : ' hidden'\) \+/,
  'placeholder ships hidden until the live payload lands');
assert.match(panelSrc, /starlinkMountEl\.removeAttribute\('hidden'\)/,
  'async fill reveals the hidden Starlink placeholder');
assert.match(cssSrc, /\.cel-starlink-toggle \{/,
  'Starlink disclosure summary row is styled');
assert.match(cssSrc, /\.cel-starlink-section\[open\] \.cel-starlink-chevron/,
  'Starlink chevron rotates when the disclosure opens');
assert.match(panelSrc, /slPasses[\s\S]+?type: 'satellite'[\s\S]+?slReEntries/,
  'cached Starlink passes and re-entries become satellite events');
assert.match(panelSrc, /panel\.celestial\.eventDeepSky[\s\S]+?panel\.celestial\.eventReentry[\s\S]+?panel\.celestial\.eventSatellitePass/,
  'deep-sky and Starlink rows get localized descriptions');
assert.ok(!panelSrc.includes("event.type = 'conjunction'"),
  'server conjunction events are no longer retyped/promoted');
assert.match(panelSrc, /indexOf\('conjunction'\) >= 0\)/,
  'conjunction-named events are dropped so they never surface as planets');
assert.ok(!panelSrc.includes('_isCelCategoryEnabled'),
  'per-category visibility filtering removed (every category always shown, user request)');
assert.match(panelSrc, /events\.push\(\{ name: 'Milky Way Core'[\s\S]+?type: 'milky-way'/,
  'Milky Way receives a canonical event entry for all views');
assert.ok(!panelSrc.includes('data-cel-optional')
  && !panelSrc.includes('_CEL_OPTIONAL_CATEGORIES_KEY'),
  'optional celestial categories are removed (Milky Way always shown, user request)');
assert.ok(!panelSrc.includes("_celOptionalCategoryButtons(S)"),
  'overflow no longer invokes the empty optional-category builder');
assert.match(panelSrc, /elevation: typeof coord\.elevation === 'number'/,
  'Celestial location context accepts persisted home elevation');
assert.match(panelSrc, /_celestialVisibleConstellations\(missionCtx\.lat, new Date\(\), missionCtx\.lon, missionCtx\.elevation\)/,
  'constellation visibility receives home elevation');
assert.match(panelSrc, /_celestialVisiblePlanets\(missionCtx\.lat, missionCtx\.lon, new Date\(\), missionCtx\.elevation\)/,
  'planet visibility receives home elevation');
assert.ok(panelSrc.includes("type: 'constellation'")
  && panelSrc.includes("type: 'planet'")
  && panelSrc.includes('_celestialVisiblePlanets')
  && panelSrc.includes('cel-solar-context')
  && panelSrc.includes('eventConstellation')
  && /\{ id: 'constellation',/.test(panelSrc),
  'visible constellations are promoted into the shared event collection for every view');
assert.match(panelSrc, /function openNonTableItem\(ev\)[\s\S]+?ev\.key !== 'Enter'[\s\S]+?ev\.key !== ' '/,
  'condensed and grid items support Enter and Space activation');
assert.match(panelSrc, /function _cleanupCelestialMount\(slotEl\)[\s\S]+?__celPopoverCleanup/,
  'remount cleanup tracks popover listeners and countdown timers');

// Planning from an event detail must leave the right inspector closed so the
// Trip Designer can take over the canvas without the Celestial panel reopening.
const planTripFn = panelSrc.match(/window\._planTripFromEvent = function \(btn\) \{[\s\S]+?\n {2,3}\};/);
assert.ok(planTripFn, '_planTripFromEvent handler exists');
assert.match(planTripFn[0], /closeSubPanel\(\)/,
  'Plan Trip closes the open Celestial detail subpanel');
assert.match(planTripFn[0], /globalRightInspector[\s\S]+?close\(\)/,
  'Plan Trip closes the right inspector sheet');
assert.ok(!/mountPanel\(['\"]celestial['\"]/.test(planTripFn[0]),
  'Plan Trip does not reopen Celestial over the Trip Designer');
assert.match(planTripFn[0], /globalShellMode\.set\(['\"]designing['\"]\)/,
  'Plan Trip transitions to Trip Designer mode');
assert.match(planTripFn[0], /globalConfirmTripCreation\(doPlan\)/,
  'Plan Trip routes through the shared create-trip discard gate');

assert.match(panelSrc, /slotEl\.__celPopoverCleanup = function \(\)/,
  'document-level popover listeners are removable');

// Detail view remains scannable: the existing translated paragraph content
// receives card treatment, icon accents, bold labels, and responsive spacing.
assert.match(cssSrc, /\.cel-detail-body > p\s*\{[\s\S]+?padding:/,
  'detail body paragraphs receive card spacing');
assert.match(cssSrc, /\.cel-detail-body > p::before\s*\{[\s\S]+?border-radius:/,
  'detail body paragraphs receive icon badges');
assert.match(cssSrc, /\.cel-detail-body > p > strong\s*\{[\s\S]+?font-weight:\s*800/,
  'detail labels are strongly emphasized');
assert.match(cssSrc, /\.cel-detail-body > p\.cel-detail-fact-sky[\s\S]+?rgba\(16,185,129,0\.12\)/,
  'dark-sky recommendation receives a success accent');
assert.ok(panelSrc.includes('cel-detail-fact-sky'),
  'dark-sky fact uses a semantic class');
assert.ok(panelSrc.includes('cel-detail-fact-peak'),
  'optional peak fact uses a semantic class');
assert.ok(panelSrc.includes('cel-detail-fact-zhr'),
  'optional ZHR fact uses a semantic class');
assert.ok(!/cel-detail-body > p:nth-child\(2\)|cel-detail-body > p:nth-child\(3\)|cel-detail-body > p:nth-child\(4\)/.test(cssSrc),
  'detail accents do not depend on fragile paragraph positions');
assert.match(cssSrc, /@media \(max-width: 420px\)[\s\S]+?\.cel-detail-body > p/,
  'detail cards have a narrow-screen layout adjustment');
assert.ok(!/\b(?:AM|PM)\b|ampm|h12/.test(panelSrc),
  'Celestial Outlook contains no AM/PM time formatting');
assert.match(panelSrc, /function _celTimeLabel\(d\)[\s\S]+?return \(h < 10 \? '0' \+ h : h\) \+ ':'/,
  'Celestial Outlook uses zero-padded 24-hour time labels');

// Cards view assertions
assert.match(panelSrc, /function _celIcon\(type, event\)[\s\S]+?new moon[\s\S]+?full moon[\s\S]+?type === 'neo'/,
  'event icon resolver distinguishes moon phases and NEO variants');
assert.ok((panelSrc.match(/_celIcon\([^)]*,\s*[^)]*\)/g) || []).length >= 6,
  'Cards, grid, table, and detail surfaces pass event context to the icon resolver');
assert.ok(!panelSrc.includes("filter: 'next'"),
  'next main event hero stat is informational and not clickable');
assert.match(cssSrc, /\.cel-full-root \.cel-hero-stat\s*\{[\s\S]+?cursor:\s*default/,
  'hero stats use non-interactive cursor styling');
assert.match(panelSrc, /function _getCelView\(\)[\s\S]+?val === 'cards'/,
  'view mode accepts the internal cards mode');
assert.match(panelSrc, /function _buildCelViewButtons\(S, activeIdx\)[\s\S]+?id:\s*'cards'/,
  'view buttons expose the Cards label');
assert.match(panelSrc, /function _buildCelFlowCardHtml\(ef, idx, S, isCarousel\)[\s\S]+?flow-card-3d[\s\S]+?flow-card-stage[\s\S]+?flow-card-glow[\s\S]+?flow-card-pedestal[\s\S]+?flow-card-meta-top[\s\S]+?flow-card-specs/,
  '3D Flow Card HTML builder implements canonical stage, glow, pedestal, specs and meta structure');

assert.match(cssSrc, /\.cel-full-root \.flow-card-actions[\s\S]+?align-items:\s*center[\s\S]+?margin:\s*0/,
  'flow-card actions reset inherited margins and center controls');
assert.ok(cssSrc.includes('.cel-full-root .flow-card-actions .flow-card-btn')
  && cssSrc.includes('min-height: 44px')
  && cssSrc.includes('margin: 0 !important'),
  'flow-card buttons preserve accessible touch targets without vertical displacement');
assert.match(panelSrc, /flow-card-btn-primary cel-card-inspect-btn/,
  '3D Flow Card keeps the inspect action');
assert.ok(panelSrc.includes('flow-card-orbit-icon')
  && panelSrc.includes('flow-card-spec-icon')
  && panelSrc.includes("panel.celestial.skyLabel"),
  '3D Flow Cards use icon-led compact metadata and localized sky label');
assert.ok(cssSrc.includes('flow-card-3d::after')
  && cssSrc.includes('flow-card-stage--') === false
  && cssSrc.includes('flow-card-orbit-icon')
  && cssSrc.includes('flow-card-spec-icon'),
  '3D Flow Cards use colorful accent-driven visual styling');
assert.match(panelSrc, /flow-card-btn-primary cel-card-inspect-btn/,
  '3D Flow Card HTML builder implements canonical stage, glow, pedestal, specs and meta structure');
assert.match(panelSrc, /id="cel-view-cards-container"[\s\S]+?cel-flow-track-wrap[\s\S]+?cel-flow-cards-grid/,
  'cards view container renders both 3D flow track carousel and cards grid');
assert.match(cssSrc, /\.cel-view-cards-container[\s\S]+?\.cel-flow-cards-grid/,
  'Cards container and grid styles are defined (cel-flow-track-head removed)');
assert.ok(!panelSrc.includes('cel-flow-track-head') && !cssSrc.includes('cel-flow-track-head'),
  'cel-flow-track-head header is removed (user request)');
assert.ok(!panelSrc.includes('cel-flow-track-section') && !cssSrc.includes('cel-flow-track-section'),
  'confusing cel-flow-track-section wrapper is removed');
assert.match(panelSrc, /subtitle:\s*S\.t\('panel\.celestial\.subtitle'/,
  'celestial hero passes a localized subtitle');
assert.match(cssSrc, /\.cel-full-root \.cel-hero-spotlight\s*\{[\s\S]+?flex:\s*0 1 auto[\s\S]+?width:\s*fit-content[\s\S]+?align-self:\s*flex-start/,
  'hero spotlight fits content instead of stretching across the hero');
assert.match(cssSrc, /@media \(max-width: 500px\)[\s\S]+?\.cel-full-root \.cel-hero-spotlight\s*\{[\s\S]+?width:\s*100%/,
  'hero spotlight returns to full width on narrow screens');
assert.match(cssSrc, /\.cel-full-root \.cel-hero-subtitle\s*\{[\s\S]+?font-size:\s*11px/,

  'celestial hero subtitle has dedicated styling');
assert.match(cssSrc, /\.cel-full-root \.cel-hero-stats\s*\{[\s\S]+?border-top:\s*1px solid/,
  'celestial hero separates heading content from stats');
assert.match(cssSrc, /\.cel-full-root \.cel-hero-stats\s*\{[\s\S]+?width:\s*100%/,
  'celestial hero stats occupy the row below the separator');
assert.match(cssSrc, /\.cel-full-root \.cel-hero\s*\{[\s\S]+?backdrop-filter:\s*blur\(20px\)/,
  'celestial hero banner receives reskinned cosmic glassmorphism styling');

// New UI strings must be present in both canonical locale sections.
for (const key of [
  'panel.celestial.groupBy',
  'panel.celestial.groupMonth',
  'panel.celestial.groupType',
  'panel.celestial.groupNone',
  'panel.celestial.groupAll',
  'panel.celestial.type.meteor',
  'panel.celestial.type.moon',
  'panel.celestial.type.eclipse',
  'panel.celestial.type.neo',
  'panel.celestial.type.planet',
  'panel.celestial.type.other',
  'panel.celestial.cardsView',
  'panel.celestial.flowView',
  'panel.celestial.date',
  'panel.celestial.peakRate',
  'panel.celestial.skyClass',
  'panel.celestial.optics',
  'panel.celestial.peakNight',
  'panel.celestial.fullPhase',
  'panel.celestial.optimalSky',
  'panel.celestial.anySky',
  'panel.celestial.solarSafe',
  'panel.celestial.darkSky',
  'panel.celestial.telescope',
  'panel.celestial.binocularsEye',
  'panel.celestial.nakedEye',
  'panel.celestial.details',
  'panel.celestial.encounter',
  'panel.celestial.encounters',
  'panel.celestial.constellations',
  'panel.celestial.eventConstellation',
  'panel.celestial.planets',
  'panel.celestial.tonightContext',
  'panel.celestial.objectsTonight',
  'panel.celestial.noTonightTargets',
  'panel.celestial.type.galaxy',
  'panel.celestial.type.nebula',
  'panel.celestial.type.cluster',
  'panel.celestial.type.star',
  'panel.celestial.type.satellite',
  'panel.celestial.eventDeepSky',
  'panel.celestial.eventSatellitePass',
  'panel.celestial.eventReentry',
]) {
  const occurrences = dictSrc.split(key).length - 1;
  assert.ok(occurrences >= 2, `${key} exists in both en and es dictionaries`);
}

// ── Tap-through detail (`props.event`) ─────────────────────────────────────
// The dashboard Near Events card hands over the event the user tapped and the
// panel opens THAT event's detail instead of the condensed sky overview.
assert.match(panelSrc, /function _celOpenPendingEventDetail\(slotEl, props, events, opts\)/,
  'the panel resolves a tap-through event after mount');
assert.match(panelSrc, /var body = _celestialPanelBuildBodyHtml\(props\);[\s\S]+?_celOpenPendingEventDetail\(slotEl, props, events\)/,
  'the tap-through runs against the same events array the body was built with');
assert.match(panelSrc, /function _celMatchIncomingEvent\(events, payload\)[\s\S]+?_celSameDay\(evDate, wantDate\)/,
  'a tap-through event is matched to this panel\u2019s own record by name AND night');
assert.match(panelSrc, /function _celEventFromPayload\(payload\)[\s\S]+?description: payload\.desc \|\| payload\.when/,
  'a payload with no counterpart in the panel still opens a usable detail');
assert.match(panelSrc, /function _celDismissOpenDetail\(\)[\s\S]+?closeSubPanel\(\)/,
  'an already-open detail is dismissed before the tapped event opens');
assert.match(panelSrc, /function _openCelestialEventDetail\(eventObj\) \{\s+if \(!eventObj\) return;[\s\S]{0,500}?_celDismissOpenDetail\(\);/,
  'every detail open (table/grid/condensed/flow/hero/tap-through) dismisses the previous one at a single point');
assert.match(panelSrc, /if \(!hasEvents && !\(opts && opts\.allowFallback\)\) return;/,
  'the tap-through waits for the event list unless the fetch settled empty');
assert.match(panelSrc, /_celOpenPendingEventDetail\(slotEl, props, null, \{ allowFallback: true \}\)/,
  'an empty fetch still opens the tapped event detail from its payload');
assert.match(panelSrc, /if \(slotEl && slotEl\.__celDetailEvent === props\.event\) return;/,
  're-mounts with the same props never re-open a dismissed detail');
assert.ok(panelSrc.includes('if (slotEl) slotEl.__celDetailEvent = null;'),
  'the tap-through marker is cleared on unmount');
// The detail body honors an explicit `description` (the grid Inspect action
// already passes one) so cross-surface events describe themselves.
assert.match(panelSrc, /var descValue = \(eventObj\.description != null && eventObj\.description !== ''\)/,
  'detail body prefers an explicit event description');

console.log('CelestialOutlookPanel Cards & Group by tests passed');
