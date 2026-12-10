'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const panelPath = path.join(__dirname, 'CelestialOutlookPanel.mjs');
const dictPath = path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs');
const panelSrc = fs.readFileSync(panelPath, 'utf8');
const dictSrc = fs.readFileSync(dictPath, 'utf8');
const cssSrc = fs.readFileSync(path.join(__dirname, 'CelestialOutlookPanel.css'), 'utf8');

// The Group by control is rendered in the overflow menu. None is the
// default for a simpler first view while Month and Type remain selectable.
assert.match(panelSrc, /function _getCelGroupMode\(\)[\s\S]+?val === 'month'[\s\S]+?val === 'type'[\s\S]+?val === 'none'/,
  'group mode accepts the persisted month/type/none values');
assert.match(panelSrc, /function _getCelGroupMode\(\)[\s\S]+?return 'none';/,
  'group mode defaults to None for new users (simpler first view)');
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
assert.ok(panelSrc.includes('return { html: html, events: events, hasProviderEvents: hasEvents };'),
  'body builder returns the events array alongside the HTML, plus the provider-event flag');
// The cold-cache auto-fetch is gated on the PROVIDER event count. Every
// synthetic push fires even with zero provider data — the constellation list
// alone is never empty (min 3 on any date/latitude) — so any test against
// events.length is permanently true and the auto-fetch never ran.
assert.match(panelSrc, /var events = _celestialPanelReadEvents\(\);\s*\n[^\n]*\n(?:[^\n]*\n){0,6}?\s*var providerEventCount = events\.length;/,
  'providerEventCount is captured immediately after the provider read');
assert.match(panelSrc, /var providerEventCount = events\.length;[\s\S]{0,6000}?constells\.forEach/,
  'providerEventCount is captured BEFORE the constellation push (the first synthetic append)');
assert.match(panelSrc, /var providerEventCount = events\.length;[\s\S]{0,6000}?var hasEvents = providerEventCount > 0;/,
  'hasEvents is derived from the provider count, not the post-synthetic array length');
assert.ok(panelSrc.includes('if (!body.hasProviderEvents) {'),
  'cold-cache auto-fetch is gated on the provider-event flag');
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
assert.ok(!panelSrc.includes('class="cel-solar-context-toggle"')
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
// The summary title is a variable now: "Tonight" for today, "Night of …" once
// the hero's day stepper moves the focus.
assert.match(panelSrc, /cel-solar-context-summary-toggle[\s\S]+?tonightTitle/,
  'card hosts the collapsible Tonight summary');
assert.match(panelSrc, /'panel\.celestial\.tonightContext', 'Tonight'/,
  'the summary title keeps the Tonight label for today');
assert.match(panelSrc, /cel-hero-spotlight cel-solar-context-next[\s\S]+?cel-hero-countdown/,
  'card hosts the next-event spotlight with its countdown');
assert.match(panelSrc, /cel-solar-context-summary-toggle[\s\S]+?cel-solar-context-body[\s\S]+?cel-hero-spotlight cel-solar-context-next/,
  'summary renders above the next-event spotlight body in one collapsible card');
// User request (2026-08): the solar-context card moved ABOVE the search
// toolbar (it used to render below it). Lock the new order so a future
// reorder doesn't silently regress the layout.
assert.match(panelSrc, /close cel-hero-zone[\s\S]+?class=\"cel-solar-context\"[\s\S]+?class=\"cel-full-toolbar\"/,
  'solar-context renders above the full toolbar (right after the hero)');
assert.match(cssSrc, /\.cel-solar-context-body\s*\{[\s\S]+?flex-direction: column/,
  'solar-context body stacks current+next vertically');
assert.ok(!cssSrc.includes('.cel-solar-context-toggle {'),
  'the removed Show details toggle carries no residual CSS');
// Consolidation (user request 2026-09): the deep-sky "Visible Tonight" block
// moved out of its own tall banner and into the solar-context card as a
// collapsed-by-default disclosure, so tonight's sky reads as one section.
assert.match(panelSrc, /var tonightHtml = _celestialPanelTonightHtml\(tonightTargets, S(?:,\s*tonightEvents)?\);[\s\S]+?class="cel-solar-context"[\s\S]+?\+ tonightHtml[\s\S]+?<\/details>/,
  'the Visible Tonight block is nested inside the consolidated solar-context card');
assert.equal((panelSrc.match(/html \+= _celestialPanelTonightHtml\(/g) || []).length, 0,
  'the tonight block no longer renders as a standalone banner below the toolbar');
// Consolidation (user request 2026-09): the Visible Tonight list is the single
// tonight surface — every category, not just deep-sky objects — and the
// .cel-filters chips filter it alongside the event rows.
assert.match(panelSrc, /function _celestialPanelTonightTargets\(ctx, enrichedSky, starlinkCached, atDate\)/,
  'the tonight list is built from every category (deep-sky + solar system + Starlink) for a chosen night');
assert.match(panelSrc, /var SOLAR_BODIES = \['Moon',[\s\S]+?type: body === 'Moon' \? 'moon' : 'planet'/,
  'solar-system bodies join the tonight list with canonical moon/planet types');
assert.match(panelSrc, /type: 'satellite'[\s\S]+?visibleTonight:/,
  'Starlink passes join the tonight list');
assert.match(panelSrc, /class="cel-deepsky-tile cel-item-clickable" data-cat="/,
  'tonight tiles carry the canonical data-cat the filter chips key off');
assert.match(panelSrc, /function _applyCelFilters\(\)[\s\S]+?\.cel-deepsky-tile\[data-cat\]/,
  'filter chips apply to tonight tiles as well as event rows (multi-select)');
assert.match(panelSrc, /class="cel-deepsky-empty" hidden/,
  'an empty-grid note explains a filter that matches no tonight target');
assert.match(cssSrc, /\.cel-deepsky-empty \{/,
  'the empty-grid note is styled');
// The Starlink chip was only shown when a pass sat in the lookahead window;
// it now shows whenever Starlink data exists (user request).
assert.match(panelSrc, /var satelliteChip = ctype\.id === 'satellite' && starlinkAvailable/,
  'the Starlink chip is available whenever Starlink data exists');
// Visible Tonight is a plain section (no nested accordion) to keep the
// Tonight card compact and avoid duplicated expand/collapse levels.
assert.match(panelSrc, /class="cel-deepsky-section">'[\s\S]+?class="cel-deepsky-toggle cel-deepsky-heading">/,
  'deep-sky section renders as a plain section heading (not a nested disclosure)');
assert.match(panelSrc, /class="cel-deepsky-grid">/,
  'visible-tonight grid renders directly in the section body');
assert.ok(!panelSrc.includes('deepSkyToggle') && !panelSrc.includes("class=\"cel-deepsky-toggle\" id="),
  'deep-sky section needs no JS toggle wiring');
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
// ONE satellites row now covers Starlink AND the tracked objects (user request
// 2026-12-10): to a reader they are the same thing — hardware crossing the sky —
// and two summary rows made them look like two systems. The row sits inside the
// consolidated current/next card, like the block it replaces.
assert.match(panelSrc, /<details class="cel-solar-context"[\s\S]+?satellitesMountHtml[\s\S]+?<\/details>/,
  'the satellites row nests inside the consolidated solar-context section');
assert.match(panelSrc, /class="cel-starlink-summary cel-satellites-open-detail" data-cel-satellites-open="1"/,
  'one merged row opens the satellites sheet');
assert.ok(!/data-cel-starlink-open="1"/.test(panelSrc) && !/data-cel-tracked-open="1"/.test(panelSrc),
  'the two per-kind rows are gone — one concept, one row');
assert.match(panelSrc,
  /function _openSatellitesDetail\(\)[\s\S]+?bundle\.trackedPasses[\s\S]+?bundle\.starlinkPasses/,
  'the sheet lists tracked objects and then the Starlink fleet from ONE bundle');
assert.match(panelSrc, /function _celSatNextPass\(bundle\)/,
  'the row advertises the soonest pass of EITHER kind');
assert.match(panelSrc, /var satellitesComplete = [\s\S]+?data-satellites-rendered=/,
  'the placeholder reports whether BOTH snapshots are present');
assert.match(panelSrc, /satMountEl\.getAttribute\('data-satellites-rendered'\) !== '1'/,
  'ONE async pass fills whichever snapshot is missing');
assert.match(panelSrc, /\(satellitesHtml \? '' : ' hidden'\)/,
  'the placeholder ships hidden until a payload can fill it');

// Visible Tonight covers tracked satellites too (ISS, CSS, HST…), not just
// Starlink passes: the block answers "what is up tonight", and a tracked pass is
// the same kind of object as a Starlink pass (user report 2026-12-10).
const tonightFnSrc = panelSrc.slice(
  panelSrc.indexOf('function _celestialPanelTonightTargets'),
  panelSrc.indexOf('function _celestialPanelTonightHtml'));
assert(tonightFnSrc.indexOf('TrackedSatellitesService') !== -1
  && tonightFnSrc.indexOf("type: 'tracked-satellite'") !== -1,
  'Visible Tonight adds tracked satellite passes from the cached snapshot');

// A Visible Tonight tile is an object that is up NOW, not a dated appointment:
// its detail must say so. It read "UPCOMING" because a tile carries no date
// (user report 2026-12-10: M31 showed UPCOMING next to its own visible-tonight
// description).
assert.match(panelSrc,
  /else if \(eventObj\.visibleTonight\)\s*\{\s*dateStr = [^;]*panel\.celestial\.visibleTonight/,
  'the detail header says "Visible Tonight" for an undated up-now object');
assert.match(panelSrc, /function _celTonightTileEvent\(t, S\)/,
  'one helper builds the tile tap-through event');
assert.equal((panelSrc.match(/_celTonightTileEvent\(/g) || []).length, 4,
  'the helper is defined once and used by all three tile handlers (no inline copies)');
assert(!/description: t\.name \+ \(t\.type/.test(panelSrc),
  'no handler hand-builds the English-only tile description anymore');
assert.ok(dictSrc.includes("'panel.celestial.visibleTonightDesc'"),
  'the tile description is localized in both locales');
// The tile detail follows the day stepper: tonight on today, "visible that
// night · Dec 13" once the hero steps forward — the tile and the card must
// describe the same night.
assert.match(panelSrc, /var visibleNight = _celDayOffset === 0 \? '' : _celDayFocusLabel\(_celDayFocusDate\(\)\);/,
  'the tile event records the focused night');
assert.match(panelSrc, /else if \(eventObj\.visibleTonight && eventObj\.visibleNight\)[\s\S]{0,220}?panel\.celestial\.visibleThatNight/,
  'the detail header names a future night');
assert.ok(dictSrc.includes("'panel.celestial.visibleThatNight'") && dictSrc.includes("'panel.celestial.visibleThatNightDesc'"),
  'the future-night header and description are localized');

// The hero carries the Sky panel's inline day stepper (‹ Today · Dec 13 ›), and
// the card beneath it renders for THAT day: counts, Next Up and Visible Tonight
// all follow the label, so the stepper can never head a different night than the
// one it shows (user request 2026-12-10).
assert.match(panelSrc, /bodyExtra: _celDayNavHtml\(S\)/,
  'the hero receives the day stepper through the shared hero slot');
assert.match(panelSrc, /id="cel-day-prev"/, 'the stepper has a previous-day button');
assert.match(panelSrc, /id="cel-day-next"/, 'the stepper has a next-day button');
assert.match(panelSrc, /lunar-nav-inline sky-nav-inline cel-day-nav/,
  'the stepper reuses the shared inline nav classes, not a bespoke control');
assert.match(panelSrc, /var _celDayOffset = 0;/, 'the day focus starts at today');
assert.match(panelSrc,
  /_shiftDay\(-1\)[\s\S]+?_shiftDay\(1\)/,
  'both arrows shift the focus and re-render');
assert.match(panelSrc, /if \(next < 0\) next = 0;[\s\S]+?CEL_DAY_FOCUS_MAX/, 'the focus never goes before today');
assert.match(panelSrc, /_celIsSameDay\(events\[te\]\.date, dayFocusDate\)/,
  'the events-today count follows the focused day');
assert.match(panelSrc, /_celestialPanelTonightTargets\(missionCtx, enrichedSky, isTodayFocus \? starlinkCached : null, dayFocusDate\)/,
  'Visible Tonight is computed for the focused night');
assert.match(panelSrc, /var tonightTitle = isTodayFocus[\s\S]+?'panel\.celestial\.nightOf'/,
  'a future night names itself instead of saying "Tonight"');
const unmountSrc = panelSrc.slice(panelSrc.indexOf('function celestialPanelUnmount'));
assert(unmountSrc.indexOf('_celDayOffset = 0;') !== -1, 'unmount resets the focus to today');

// The spotlight must OPEN the event it names. It used events[0] — the list head —
// so a card could announce the ISS pass and open a NEO hours away.
assert.match(panelSrc, /var heroNext = _celNextUpEvent\(events[\s\S]{0,400}?_openCelestialEventDetail\(heroNext\)/,
  'the hero spotlight opens the same event it displays');

// Next Up is the SOONEST event still ahead, not events[0]: the list is grouped
// for reading, so its head was often hours away while an ISS pass left sooner.
assert.match(panelSrc, /var nextEv = _celNextUpEvent\(events, isTodayFocus \? Date\.now\(\) : dayFocusDate\.getTime\(\)\);/,
  'the hero asks the next-up resolver for the focused day instead of taking the list head');
assert.match(panelSrc, /function _celNextUpEvent\(events, sinceMs\)[\s\S]+?ms < nowMs/,
  'the resolver ignores anything already past (or before the focused day)');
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
assert.match(panelSrc, /_celestialVisibleConstellations\(missionCtx\.lat, refDate, missionCtx\.lon, missionCtx\.elevation\)/,
  'constellation visibility receives home elevation and the resolved reference date');
assert.match(panelSrc, /_celestialVisiblePlanets\(missionCtx\.lat, missionCtx\.lon, refDate, missionCtx\.elevation\)/,
  'planet visibility receives home elevation and the resolved reference date');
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
// The hero used to print Events / Next main event / Showers as pill buttons,
// duplicating the All chip, the Meteors chip and the Next Up spotlight 40px
// below. Those pills (and their filter wiring) are gone: the chips are the
// one filter door and the spotlight owns the countdown.
assert.ok(!panelSrc.includes("filter: 'meteor'") && !panelSrc.includes("filter: 'all'"),
  'hero carries no duplicate filter pills');
assert.ok(!panelSrc.includes('.cel-hero-stat[data-filter]'),
  'hero stat filter wiring is removed with the pills');
assert.ok(!cssSrc.includes('.cel-full-root .cel-hero-stat'),
  'panel no longer styles a hero stat pill row');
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
assert.match(panelSrc, /id="cel-view-cards-container"[\s\S]+?cel-flow-cards-grid/,
  'cards view renders grouped cards grid (carousel removed for lower density)');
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
// The Table's icon column repeated what the Category column and the group
// headers already say, so the table is four sortable columns plus the Inspect
// action (the only keyboard door — rows are click-wired, not focusable).
assert.ok(!panelSrc.includes('cel-th-icon') && !panelSrc.includes('cel-td-icon'),
  'table drops the duplicate icon column');
assert.ok(panelSrc.includes('<td colspan="5">'),
  'table group rows span the remaining five columns');
assert.match(panelSrc, /cel-deepsky-toggle-sub/,
  'Visible Tonight shows a compact object-count summary');
assert.match(cssSrc, /\.cel-full-root \.cel-hero\s*\{[\s\S]+?backdrop-filter:\s*blur\(20px\)/,
  'celestial hero banner receives reskinned cosmic glassmorphism styling');

// Detail CTAs follow the canonical inspector pattern: they are NOT the last
// thing in the scrolling body. The row goes through openSubPanel's
// footerActions slot (rendered below .insp-subpanel-body), laid out
// horizontally instead of as two full-width stacked buttons.
assert.match(panelSrc, /var footerActions = '<div class="cel-detail-actions">'/,
  'detail CTAs are built as one footer action row');
assert.match(panelSrc, /footerActions: footerActions,/,
  'detail passes the row through the canonical pinned footer slot');
assert.ok(!/class="cel-detail-cta">[^]*?\+ '<button[^]*?class="cel-detail-plan"/.test(panelSrc.slice(panelSrc.indexOf('var detailHtml'), panelSrc.indexOf('var footerActions'))),
  'the CTAs are no longer emitted inside the scrolling detail body');
assert.match(cssSrc, /\[data-subpanel="celestial-detail"\] \.insp-subpanel-footer \{[^}]*flex:\s*0 0 auto/,
  'celestial detail footer is pinned below the scroller');
assert.match(cssSrc, /\.cel-detail-actions \{[^}]*display:\s*flex[^}]*gap:\s*8px/,
  'footer CTAs sit in one horizontal row');
assert.match(cssSrc, /\.cel-detail-plan \{[^}]*flex:\s*1 1 0/,
  'Plan Trip remains the primary footer CTA');

// Footer CTAs are gated by what can actually act (user request 2026-11-20):
// no Plan Trip while a trip is live, reminder only with the notifications
// plugin + scheduler, calendar export only with the calendar plugin.
assert.match(panelSrc, /function _celInActiveTrip\(\)/, 'one active-trip predicate exists');
assert.match(panelSrc, /if \(!_celInActiveTrip\(\)\) \{\s*\n\s*footerActions \+= '<button type="button" id="cel-detail-plan-trip"/,
  'Plan Trip is drawn only when no trip is live');
assert.match(panelSrc, /if \(celNextMs > Date\.now\(\)\)/,
  'the reminder CTA is shown for future events');
assert.match(panelSrc, /var nc = \(typeof window !== 'undefined'\) \? window\.NotificationCenter : null;/,
  'the reminder handler resolves the canonical NotificationCenter');
assert.match(panelSrc, /nc\.scheduleEvent\(\{/,
  'the reminder goes through the canonical scheduler, not a second reminder store');
assert.match(panelSrc, /data-cel-notify-id="/,
  'the reminder carries the scheduler dedupe id');
assert.match(panelSrc, /if \(_celCalendarReady\(\)\) \{/, 'calendar export is gated on the calendar plugin');
assert.match(panelSrc, /class="cel-detail-more-btn"/, 'secondary actions live behind a more-actions button');
assert.match(panelSrc, /class="cel-detail-more-menu" id="cel-detail-more-menu" role="menu" hidden>/, 'secondary actions render in an overflow menu');
assert.match(cssSrc, /\.cel-detail-menu-item\.cel-detail-remind \{/, 'the reminder is styled as an overflow-menu action');
assert.match(cssSrc, /\.cel-detail-remind\.is-scheduled \{/, 'a scheduled reminder shows a set state');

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
assert.match(panelSrc, /function _openCelestialEventDetail\(eventObj,[^\)]*\)[\s\S]{0,600}?_celDismissOpenDetail\(\);/,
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

// ── Blocking-defect regression guards (B-1 … B-7) ────────────────────────
// Every one of these locked a bug that shipped green. They are source-shape
// guards because the panel is an include-pipeline module with no injectable
// seam; each names the failure it prevents from coming back.

// B-1 — AstroEventsService is server-only (Node child_process + the
// astronomy-engine bare specifier), so NO browser global can ever exist.
// The sky payload reaches the browser only via the getAstroEventsData RPC.
// Strip comments so a doc-comment explaining WHY the global is unreachable
// does not read as a live read.
const panelCode = panelSrc
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
assert.ok(!/window\.AstroEventsService\s*=/.test(panelCode),
  'the panel never invents a window.AstroEventsService bridge (it cannot resolve in a browser)');
assert.ok(!/window\.AstroEventsService/.test(panelCode),
  'the panel never reads a window.AstroEventsService that can never be defined');
assert.ok(/window\.AstroSkyPayload/.test(panelCode),
  'the panel reads the sky payload through its real owner, AstroSkyPayload');
assert.match(panelCode, /window\.AstroSkyPayload\.fromRpcResult\(result\)/,
  'the panel adopts the sky payload the getAstroEventsData RPC returns');

// B-5 — the cached-snapshot accessor is getCached(). Calling
// getCachedSnapshot left the snapshot null, so the tonight tiles were rebuilt
// without any satellite entry while the DOM they wire was built WITH one:
// data-target-idx drifted and the pass/re-entry rows became dead UI.
assert.ok(panelSrc.includes('window.StarlinkDataService.getCached()'),
  'the tonight tiles read the Starlink snapshot through the real getCached() accessor');
assert.ok(!panelSrc.includes('getCachedSnapshot'),
  'the phantom getCachedSnapshot accessor is gone');
assert.ok(panelSrc.includes('var starlinkData = starlinkSnap;'),
  'the pass-row wiring uses the resolved snapshot instead of a both-branches-null ternary');

// B-6 — the Google Calendar link built its stamp from LOCAL components and
// then appended 'Z', displacing every event by the viewer's UTC offset and
// disagreeing with the .ics export from the same Date.
assert.match(panelSrc, /var start = _celICSStamp\(evDate\);/,
  'the Google Calendar start stamp reuses the shared UTC ICS helper');
assert.match(panelSrc, /var end = _celICSStamp\(new Date\(evDate\.getTime\(\) \+ 3600000\)\);/,
  'the Google Calendar end stamp reuses the shared UTC ICS helper');
assert.ok(!/getFullYear\(\)[\s\S]{0,200}?'T' \+ hh \+ mi \+ '00Z'/.test(panelSrc),
  'no local-wall-clock stamp is labelled Z any more');
assert.ok(panelSrc.includes("window.open(url, '_blank', 'noopener')"),
  'the calendar link opens without handing the opener to the new tab');

// B-7 — window.globalShowConfirm is not an API anywhere in the repo, so the
// guard was always false and the block never ran. The single canonical gate
// (globalConfirmTripCreation, via _planTripFromEvent) is the only confirmation.
assert.ok(!panelSrc.includes('globalShowConfirm('),
  'the panel does not call the non-existent globalShowConfirm');
assert.ok(!panelSrc.includes('panel.celestial.confirmPlanTrip'),
  'no i18n key is referenced for the removed second confirmation');
assert.match(panelSrc, /if \(window\._planTripFromEvent\) window\._planTripFromEvent\(planTripBtn\);/,
  'Plan Trip routes straight through the canonical create-trip gate');

// B-4 — activating the cold-cache branch means its own defects must not ship.
// aria-hidden removes the subtree from the a11y tree, so it cannot coexist
// with aria-live; the duplicate declarations made the first hint write a
// detached node; the hint must be queried AFTER the skeleton injection.
assert.ok(!/aria-hidden="true" aria-live/.test(panelSrc),
  'no skeleton combines aria-hidden with aria-live (the live region could never announce)');
assert.equal((panelSrc.match(/var loadingHint/g) || []).length, 1,
  'loadingHint is declared once, not twice in the same scope');
assert.equal((panelSrc.match(/var SP = window\._sharedPanel/g) || []).length, 1,
  'SP is declared once in celestialPanelMount');
assert.match(panelSrc, /featuredEl\.innerHTML = skeletonHtml;[\s\S]{0,1400}?loadingHint = slotEl\.querySelector/,
  'the loading hint is re-queried after the skeleton injection detaches the old node');

// ── Guards for two bugs an audit caught in the B-1…B-7 pass ──────────────

// The sky payload's `moon` is { altitude, azimuth, distance, phase,
// illumination } — it has NO RA/Dec, and there is no `sun` object at all.
// Reading `enriched.moon.ra || 0` yields { ra: 0, dec: 0 }, a TRUTHY value
// that then suppresses the real ephemeris from ObservationMath and computes
// the Moon's altitude from RA 0h / Dec 0deg. RA/Dec must come only from
// ObservationMath.getSolarSystemPositions.
// Exactly two assignments, both inside the ObservationMath loop and both from
// its `p` — that is what makes the count meaningful: any extra assignment (from
// the payload, or from anywhere else) breaks it.
assert.equal((panelCode.match(/livePositions\.(sun|moon)\s*=/g) || []).length, 2,
  'livePositions is assigned exactly twice');
assert.match(panelCode, /livePositions\.sun = \{ ra: p\.ra, dec: p\.dec \}/,
  'livePositions.sun comes from the ObservationMath ephemeris');
assert.match(panelCode, /livePositions\.moon = \{ ra: p\.ra, dec: p\.dec \}/,
  'livePositions.moon comes from the ObservationMath ephemeris');
assert.match(panelCode, /getSolarSystemPositions\(utcTimestamp, lat, lon\)/,
  'RA/Dec comes from ObservationMath.getSolarSystemPositions');

// The markup class is `panel-featured`, not `cel-featured`. The wrong selector
// never matched, so the featured skeleton never injected and the empty/failure
// path had nothing to restore into.
assert.match(panelCode, /slotEl\.querySelector\('\.panel-featured'\)/,
  'the skeleton targets the real .panel-featured element');
assert.ok(!/querySelector\('\.cel-featured'\)/.test(panelCode), 'the non-existent .cel-featured selector is gone');
// On an empty/failed fetch the skeletons and the wiped table must be restored —
// otherwise the user is stranded on shimmer with no message and no sort headers.
assert.match(panelCode, /function restoreEmptyState\(\)/, 'the cold-cache branch can restore the empty state');
assert.match(panelCode, /^\s*restoreEmptyState\(\);$/m, 'the empty/failure path actually calls it');
assert.match(panelCode, /if \(tableEl\) tableEl\.innerHTML = tableHtml;/,
  'the table container (sort headers) is restored on the empty path');
assert.ok(!/\}\.catch\(function \(\) \{\s*\n\s*if \(loadingHint\)/.test(panelCode),
  'the unreachable catch on a never-rejecting promise is gone');
// Remounting on failure would re-enter the branch (the cache is still empty).
assert.ok(!/restoreEmptyState\(\);[\s\S]{0,400}?celestialPanelMount\(slotEl, props\);/.test(panelCode),
  'the empty path restores in place rather than remounting into a fetch loop');
// The i18n value already carries the emoji.
assert.ok(!/textContent = '\uD83D\uDD2D ' \+/.test(panelCode) && !/textContent = '🔭 ' \+/.test(panelCode),
  'the loading hint does not double the emoji the i18n string already has');
// Moon angular size is DEGREES; it was rendered with an arcsecond mark.
assert.ok(!/rows\.push\(\['🌙 Angular size', moonAngle \+ '″'\]\)/.test(panelCode),
  'moon angular size is not labelled arcseconds (it is computed in degrees)');

// ── One view, one empty note ──────────────────────────────────────────────
// User report: filtering to a category with no matches printed "No events match
// this filter." TWICE, and the table looked present alongside the grid.
// Cause: the table's note was emitted AFTER `#cel-view-table-container` closed,
// so it was a sibling of all three view containers and stayed on screen
// whatever view was open; which view was visible was decided only by wiring
// that an interrupted mount never reaches.
assert.match(panelCode,
  /html \+= '<div id="cel-view-table-container"[\s\S]{0,4000}?<div id="cel-table-empty"[\s\S]{0,200}?html \+= '<\/div>';\s*\n\s*html \+= '<\/div>';/,
  'the table\'s "no results" note is emitted INSIDE #cel-view-table-container, not after it');
assert.ok(!/html \+= '<\/tbody><\/table><\/div>';/.test(panelCode),
  'the table container is no longer closed before its own empty note');
assert.match(panelCode, /<div class="sheet-full-only cel-full-root" data-cel-view="' \+ _getCelView\(\) \+ '">/,
  'the rendered root states which view is live, so the markup alone shows one surface');
assert.match(panelCode, /viewRoot\.setAttribute\('data-cel-view', view\.id\)/,
  '_setActiveView keeps the rendered attribute in step with the view it shows');
assert.match(panelCode,
  /if \(cardsContainer \|\| gridContainer \|\| tableContainer\) _setActiveView\(_celViewIdx\(\)\);/,
  '_setActiveView runs whenever the containers exist, not only when the overflow chips were found');
assert.strictEqual((panelCode.match(/_setActiveView\(_celViewIdx\(\)\)/g) || []).length, 1,
  'the initial view is applied from exactly one place, the unconditional guard');
assert.match(cssSrc,
  /\.cel-full-root \.cel-view-cards-container,\s*\.cel-full-root \.cel-card-grid,\s*\.cel-full-root \.cel-view-table-container \{ display: none; \}/,
  'CSS hides all three view containers by default, so none can leak in');
assert.match(cssSrc, /\.cel-full-root\[data-cel-view="cards"\] \.cel-view-cards-container \{ display: block; \}/,
  'CSS shows the cards view when it is the active one');
assert.match(cssSrc, /\.cel-full-root\[data-cel-view="grid"\] \.cel-card-grid \{ display: grid; \}/,
  'CSS shows the grid view (as a grid) when it is the active one');
assert.match(cssSrc, /\.cel-full-root\[data-cel-view="table"\] \.cel-view-table-container \{ display: block; \}/,
  'CSS shows the table view when it is the active one');
const hideAllAt = cssSrc.indexOf('.cel-full-root .cel-view-cards-container,');
const firstViewRuleAt = cssSrc.indexOf('.cel-full-root[data-cel-view=');
assert.ok(hideAllAt !== -1 && firstViewRuleAt > hideAllAt,
  'the attribute rules come after the hide-everything rule, so they win the cascade');

// ─── "Categories & visibility" opens the ONE config panel ─────────────────
// The overflow action used to call globalRightInspector.openPanel(), which is
// not an InspectorSlot method (it is mountPanel), and its fallback opened an
// unregistered `celestial-visibility` sub-panel with `content:` where the shell
// reads `props.html` — so the CTA did nothing at all. The registered
// `celestial-outlook-config` panel is the surface that writes BOTH ne_cat_*
// (card) and cel_visibility_v1 (this panel), so it is the only one to open.
// The CTA must STACK the sheet over this panel, so closing it returns to the
// Celestial Outlook the reader was on (user request 2026-12-10) — mountPanel
// would unmount it and leave an empty inspector.
assert.match(panelSrc,
  /function _celOpenVisibilityConfig\(\)[\s\S]+?openSubPanel\('celestial-outlook-config'/,
  'the visibility CTA stacks the registered config panel over this one');
assert.match(panelSrc,
  /function _celOpenVisibilityConfig\(\)[\s\S]+?mountPanel\('celestial-outlook-config'\)/,
  'a shell without stacking support still opens the config panel');
assert.ok(panelSrc.indexOf("_celT(window._sharedPanel, 'panel.celestial.categoriesVisibility'") !== -1,
  'the stacked sheet keeps the CTA\'s own localized title');
assert.ok(!/globalRightInspector\.openPanel\(/.test(panelSrc),
  'no caller reaches for a non-existent openPanel API');
assert.ok(!/_openCelVisibilityDialog|cel-vis-dialog|cel-vis-check/.test(panelSrc + cssSrc),
  'the unreachable duplicate visibility dialog and its orphan CSS are gone (one settings surface)');
// Tapping a Visible Tonight tile opens its detail — or did nothing at all: the
// wiring block recomputed the target list with `enrichedSky`, a variable that
// only exists inside the body builder, so it threw a ReferenceError that its own
// try/catch swallowed. No tile was ever wired, and `_celTonightTargets` (the
// document-level fallback) was never published either. The body now publishes
// the list it rendered and the wiring reads that one.
// A Starlink pass and a tracked satellite (ISS, HST) are different things and
// sit on adjacent chips; they used to wear the same satellite glyph (user
// request 2026-12-10). Read the taxonomy icons rather than matching the
// escaped literals the source stores them as.
const typeIcons = {};
panelSrc.replace(/\{ id: '([a-z-]+)',\s+icon: '([^']*)'/g, (m, id, icon) => { typeIcons[id] = icon; return m; });
assert(typeIcons.satellite && typeIcons['tracked-satellite'],
  'both satellite types declare an icon');
assert(typeIcons.satellite !== typeIcons['tracked-satellite'],
  'Starlink and tracked satellites use distinct icons');
assert(/if \(type === 'satellite'\) return event && event\.reEntry \? '🔥' : '📡';/.test(panelSrc) &&
  /if \(type === 'tracked-satellite'\) return event && event\.reEntry \? '🔥' : '🛰️';/.test(panelSrc),
  'the fallback glyph resolver keeps them distinct too');

// The satellites sheet uses an id no panel owns, so openSubPanel() needs
// `props.html` to build the body. A call with `content:` instead (not a
// recognised option) returns null before any overlay is built (user report
// 2026-12-10).
function _callBlock(src, at) {
  const ends = ['\n      });', '\n    });', '\n  });', '\n});']
    .map((s) => src.indexOf(s, at + 10)).filter((i) => i !== -1);
  return src.slice(at, Math.min(...ends) + 10);
}
['satellites-detail'].forEach((id) => {
  const re = new RegExp("openSubPanel\\('" + id + "'", 'g');
  let m;
  let seen = 0;
  while ((m = re.exec(panelSrc)) !== null) {
    seen++;
    const block = _callBlock(panelSrc, m.index);
    assert(/props:\s*\{\s*html:/.test(block),
      id + ' passes its body as props.html (openSubPanel refuses an unknown id without one)');
    assert(block.indexOf('content:') === -1,
      id + ' does not pass the unrecognised `content:` option');
  }
  assert(seen > 0, id + ' is opened from this panel');
});

// A grid card is role="button" on the card itself, so the card must open its
// detail the way its Inspect button does. The generic pass skips cards that hold
// an Inspect button (`:not(:has(...))`), and only the button was wired — tapping
// the card body did nothing (user report 2026-12-10).
assert(panelSrc.indexOf('#cel-view-grid-container .cel-card[data-event-idx]') !== -1,
  'grid cards are wired as their own tap target');
assert(/card\.addEventListener\('click', openGridCard\);\s*\n\s*card\.addEventListener\('keydown', openGridCard\);/.test(panelSrc),
  'a grid card opens on click and on Enter/Space, like its role="button" promises');
assert(/\.closest\('button, a'\)\) return;/.test(panelSrc),
  'the card defers a tap that landed on its own Inspect button');

const wireStart = panelSrc.indexOf('function _wireInteractiveRows()');
assert(wireStart !== -1, 'the Visible Tonight tap-through wiring exists');
assert(panelSrc.indexOf('enrichedSky', wireStart) === -1,
  'the wiring never reads enrichedSky (out of its scope — it threw, silently)');
assert(/window\._celTonightTargets = tonightTargets;/.test(panelSrc),
  'the body builder publishes the exact target list its tiles index into');
assert(/var tonightTargets = \(typeof window !== 'undefined' && window\._celTonightTargets\) \|\| \[\]/.test(panelSrc),
  'the wiring binds the tiles to the rendered list, not a recomputation');

// A render that started with EMPTY snapshots fills the row only after the
// services answer; the follow-up refresh is what puts the ISS rows and the chip
// on screen. It must happen once, or the rebuild re-arms the fetch forever.
assert.match(panelSrc,
  /if \(_celSatellitesPromoted\) return;[\s\S]{0,220}?celestialPanelRefresh\(slotEl, props\)/,
  'the first successful satellites fetch rebuilds the panel so its rows + chip appear');
assert.match(panelSrc,
  /var _celSatellitesPromoted = false;/,
  'the promotion is latched, so a rebuild cannot re-arm the fetch on every pass');
// The fetch asks _resolveMissionContext() for coordinates and silently does
// nothing without them. That context now reads the app's own home location
// first — a reader whose base lives only in appDataStore must still get passes
// instead of a panel that never fetches (and never says why).
assert.match(panelSrc,
  /function _resolveMissionContext\(\)[\s\S]+?window\.appDataStore\.getHomeLocation\(\)/,
  'the mission context resolves the stored home location, not only user_location_coords');

assert.match(panelSrc,
  /function _celOpenVisibilityConfig\(\)[\s\S]+?globalShowToast\([\s\S]+?'warn'/,
  'a refused mount explains itself instead of failing silently');

console.log('CelestialOutlookPanel Cards & Group by tests passed');
