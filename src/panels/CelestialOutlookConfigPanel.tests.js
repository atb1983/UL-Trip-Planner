/**
 * CelestialOutlookConfigPanel.tests.js — tests for the grouped Celestial Outlook config.
 * ===========================================================================
 *
 * Locks the 2026-09 consolidation: nine flat category toggles became three
 * master switches (Major Solar System / Events & Watches / Satellites) with the
 * individual categories inside each group's disclosure.
 *
 * The user explicitly asked that the "Major Solar System" group include the
 * Moon and the Sun, so those membership assertions are the point of this file.
 *
 * The second contract locked here is the deduplication: a concept that exists on
 * both surfaces (the widget filter `ne_cat_*` and the panel filter
 * `cel_visibility_v1`) renders ONE row that writes BOTH keys. Planets used to
 * appear twice — once under Major Solar System, once under Visible tonight —
 * with two switches for the same idea.
 *
 * Run with:  node src/panels/CelestialOutlookConfigPanel.tests.js
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const src = fs.readFileSync(path.join(__dirname, 'CelestialOutlookConfigPanel.mjs'), 'utf8');
const cssSrc = fs.readFileSync(path.join(__dirname, 'CelestialOutlookConfigPanel.css'), 'utf8');
const dictSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');

/**
 * Load the panel into a sandbox and return the window object. `flags` seeds the
 * `ne_cat_<key>` localStorage values (absent = enabled, matching the widget).
 */
function loadPanel(flags, i18nDict, visHidden) {
  const store = {};
  Object.keys(flags || {}).forEach(function (k) { store['ne_cat_' + k] = flags[k] ? 'true' : 'false'; });
  if (visHidden) store.cel_visibility_v1 = JSON.stringify(visHidden);
  const localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; }
  };
  const win = {
    localStorage,
    i18nDict: i18nDict || {},
    navigator: { language: 'en-US' },
    appDataStore: { getHomeLocation: () => null }
  };
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    window: win,
    localStorage,
    navigator: win.navigator,
    Intl,
    Date
  };
  sandbox.window.window = win;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  return { win: win, sandbox: sandbox, store: store };
}

function readStringConstants(code, name) {
  // Evaluate just the constant in a sandbox so the assertions below run against
  // the real array, not a regex guess.
  const sandbox = { window: undefined };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return sandbox[name];
}

// ─── Grouping contract ─────────────────────────────────────────────────────

const groups = readStringConstants(src, '_NEAR_EVENTS_GROUPS');
const categories = readStringConstants(src, '_NEAR_EVENTS_CATEGORIES');

// NOTE: the constants are evaluated in a separate VM realm, so compare joined
// strings rather than array identities (a realm mismatch would otherwise make
// every deepStrictEqual fail while the values are identical).
const join = (arr) => arr.map(String).join(',');

assert(Array.isArray(groups) && groups.length === 3,
  'exactly three master groups replace the nine flat toggles');
assert.equal(join(groups.map((g) => g.key)), 'major,events,satellites',
  'group order is Major Solar System / Events & Watches / Satellites');

assert(Array.isArray(categories) && categories.length === 9,
  'all nine categories are still configurable (grouped, not deleted)');

const membersOf = (key) => categories.filter((c) => c.group === key).map((c) => c.key);
assert.equal(join(membersOf('major')), 'sun,golden,moon,planet',
  'Major Solar System contains the Sun and the Moon (user requirement) plus golden hour and planets');
assert.equal(join(membersOf('events')), 'meteor,eclipse,neo,season',
  'Events & Watches contains meteors, eclipses, NEOs and seasons');
assert.equal(join(membersOf('satellites')), 'satellite',
  'Satellites contains the Starlink category');

assert(!/deep sky|deepsky/i.test(src.split('_NEAR_EVENTS_GROUPS')[1] || ''),
  'no Deep Sky group is offered — the Celestial Outlook card renders no deep-sky objects');

// Every category must belong to a real group, or its master switch silently
// would not control it (the exact drift class this file exists to prevent).
const groupKeys = groups.map((g) => g.key);
categories.forEach((c) => {
  assert(groupKeys.indexOf(c.group) !== -1,
    'category ' + c.key + ' belongs to a declared group');
});

// ─── Rendered markup ───────────────────────────────────────────────────────

const html = loadPanel({}).win.CelestialOutlookConfigPanel.getContent();
assert(typeof html === 'string' && html.length > 0, 'getContent returns non-empty markup');
assert.equal((html.match(/class="pref-switch necfg-switch necfg-gswitch"/g) || []).length, 3,
  'one master switch per group, carrying the switch class that draws its track/knob');
assert.equal((html.match(/class="necfg-gexpand"/g) || []).length, 3,
  'one disclosure toggle per group (Major Solar System, Sky & events, Satellites)');
assert.equal((html.match(/data-necat-key="/g) || []).length, 9,
  'all nine member switches still render (inside the group disclosures)');
assert.equal((html.match(/class="necfg-group-items"/g) || []).length, 3,
  'each group ships its members in a disclosure container (all groups collapsible)');
assert.equal((html.match(/id="necfg-items-[^"]+" hidden/g) || []).length, 3,
  'group disclosures start collapsed');
assert(/class="necfg-row necfg-ghead"/.test(html),
  'group headers reuse the canonical .necfg-row switch styling (no duplicated switch CSS)');
assert(/aria-controls="necfg-items-major"/.test(html),
  'the disclosure is associated with its member list for screen readers');
assert(/aria-checked="(true|false|mixed)"/.test(html), 'master switches expose an ARIA checked state');
assert(!/40\.41|-3\.70/.test(src),
  'no hardcoded fallback city — the panel shows no best-times strip without a real location');

// Partial state: only two of the four major categories on → master is "mixed".
const partial = loadPanel({ sun: false, moon: false }).win.CelestialOutlookConfigPanel.getContent();
assert(/class="pref-switch necfg-switch necfg-gswitch" data-neg-key="major" aria-checked="mixed"/.test(partial),
  'a partially enabled group renders the mixed state');
assert(/data-neg-count="major">2 of 4 on/.test(partial),
  'the group reports how many of its categories are on');
const allOff = loadPanel({ sun: false, golden: false, moon: false, planet: false }).win.CelestialOutlookConfigPanel.getContent();
assert(/class="pref-switch necfg-switch necfg-gswitch" data-neg-key="major" aria-checked="false"/.test(allOff),
  'a fully disabled group renders aria-checked=false');

// The master switch is TRAILING and the icon leads every group head, so the
// three category groups and the two panel-only groups start at the same left
// edge. A leading switch left a dead 44px column on the heads that had one
// (user report: "too much indentation").
assert.ok(html.indexOf('necfg-row-ico--group') < html.indexOf('necfg-gswitch'),
  'the group icon leads the head, so every group starts at the same left edge');
assert.ok(html.indexOf('necfg-gswitch') < html.indexOf('necfg-gexpand'),
  'the master switch sits beside the disclosure, not in front of the icon');

// Groups list alphabetically by their displayed name (user request).
const renderedGroups = [];
html.replace(/class="necfg-group" data-neg-key="([a-z-]+)"/g, function (m, key) { renderedGroups.push(key); return m; });
assert.equal(renderedGroups.join(','), 'major,satellites,events',
  'group sections render alphabetically by name (Major Solar System, Satellites, Sky & events)');

// The tonight-object rows and the dated events share ONE group (user request
// 2026-12-10): the panel lists both in one sky list, so the sheet asked the same
// question twice under two heads. The merged rows sit in the Sky & events
// disclosure and the group master covers them, exactly like the Satellites merge.
const eventsBlock = html.slice(html.indexOf('id="necfg-items-events"'));
assert(eventsBlock.indexOf('data-necat-key="meteor"') !== -1
  && eventsBlock.indexOf('data-nevis-key="galaxy"') !== -1
  && eventsBlock.indexOf('data-nevis-key="milky-way"') !== -1,
  'Sky & events holds the dated categories and the tonight objects in one list');
assert(html.indexOf('data-neg-key="visible-objects"') === -1,
  'Visible tonight objects no longer renders a group head of its own');
assert(/data-neg-count="events">10 of 10 on/.test(html),
  'Sky & events counts 4 dated categories + 6 tonight object classes');

// Starlink and the tracked objects are ONE group (user request 2026-12-10): to a
// reader they are the same thing — hardware crossing the sky — and two heads
// made them look like two systems. The tracked rows render inside the Satellites
// disclosure, and the redundant "All tracked satellites" master row is gone:
// the group master already means "all of them".
const satBlock = html.slice(html.indexOf('id="necfg-items-satellites"'), html.indexOf('class="necfg-group" data-neg-key="events"'));
assert(satBlock.indexOf('data-necat-key="satellite"') !== -1
  && satBlock.indexOf('data-nevis-key="tracked-sat:25544"') !== -1
  && satBlock.indexOf('data-nevis-key="tracked-sat:59588"') !== -1,
  'the Satellites disclosure holds the Starlink category and every tracked object');
assert(html.indexOf('All tracked satellites') === -1,
  'the duplicate "All tracked satellites" master row is gone');
// Every row draws its artwork. The tracked rows were the only ones with an empty
// icon column: their id is `tracked-sat:<norad>`, which names no artwork, and
// they passed no iconKey at all (user report 2026-12-10).
const trackedChildRows = satBlock.match(/<div class="necfg-row necfg-row--cat necfg-row--child"><button[\s\S]*?<div class="necfg-title">/g) || [];
assert(trackedChildRows.length > 0, 'the Satellites disclosure renders tracked child rows');
trackedChildRows.forEach((row, i) => {
  assert(row.indexOf('necfg-row-ico') !== -1, 'tracked row ' + i + ' draws an icon');
  assert(row.indexOf('M7 17 17 7') !== -1, 'tracked row ' + i + ' draws the satellite glyph, not the meteor fallback');
});
assert(/data-neg-count="satellites">6 of 6 on/.test(html),
  'the Satellites group counts its merged tracked members (1 Starlink + 5 objects)');
const satOff = loadPanel({}, null, ['tracked-sat:25544']).win.CelestialOutlookConfigPanel.getContent();
assert(/data-neg-count="satellites">5 of 6 on/.test(satOff),
  'hiding one tracked object moves the Satellites group into its mixed state');

// ─── One row per concept, both surfaces ────────────────────────────────────

// Planets is the concept that used to be duplicated: the Major Solar System
// group's row and the panel's "Visible tonight objects" row were two switches
// writing two different keys for the same thing.
assert.equal((html.match(/data-nevis-key="planet"/g) || []).length, 1,
  'Planets renders exactly one row (no second switch in Visible tonight objects)');
assert(/data-necat-key="planet"[^>]*data-nevis-key="planet"/.test(html),
  'the Planets switch carries both the widget and the panel key');
assert(!/data-nevis-key="planet"[^>]*data-necat-key/.test(html),
  'the shared row is not rendered a second time as a panel-only row');
assert(/data-necat-key="meteor"[^>]*data-nevis-key="meteor"/.test(html),
  'meteor showers drive the card and the panel from one switch');
assert(/data-nevis-key="star"/.test(html) && !/data-necat-key="star"/.test(html),
  'panel-only concepts still write only the panel key');

const panelLoader = loadPanel({});
assert.equal(typeof panelLoader.sandbox._necfgSetCategory, 'function',
  'the one writer for a category is a module function (testable, not inline)');
panelLoader.sandbox._necfgSetCategory(panelLoader.sandbox._necfgCategoryByKey('planet'), false);
assert.equal(panelLoader.store.ne_cat_planet, 'false',
  'turning a shared concept off writes the widget key');
assert.equal(panelLoader.store.cel_visibility_v1, '["planet"]',
  'turning a shared concept off hides it in the panel too');
panelLoader.sandbox._necfgSetCategory(panelLoader.sandbox._necfgCategoryByKey('planet'), true);
assert.equal(panelLoader.store.ne_cat_planet, 'true', 'turning it back on restores the widget key');
assert.equal(panelLoader.store.cel_visibility_v1, '[]', 'turning it back on unhides it in the panel');

// A panel-hidden type also reads as off here, so the row and the panel agree
// even when the panel's own visibility dialog made the change.
const panelHidden = loadPanel({}, null, ['moon']).win.CelestialOutlookConfigPanel.getContent();
assert(/data-necat-key="moon"[^>]*aria-checked="false"/.test(panelHidden),
  'a type hidden in the panel renders its shared row as off');
assert(/data-neg-count="major">3 of 4 on/.test(panelHidden),
  'the group count reflects both stores (a panel-hidden type is not "on")');

// ─── Persistence contract ──────────────────────────────────────────────────

assert(/localStorage\.getItem\('ne_cat_' \+ key\) !== 'false'/.test(src),
  'category state reads the same ne_cat_* key the widget reads');
assert(/localStorage\.setItem\('ne_cat_' \+ key, on \? 'true' : 'false'\)/.test(src),
  'category state writes the same ne_cat_* key (no second adapter)');
assert(/widget\.celestialOutlook\.config\.atLeastOne/.test(src),
  'the at-least-one-category rule is still enforced');
assert(/globalRegenerateCelestialOutlook/.test(src),
  'a change re-renders the dashboard card immediately');
assert(/window\._celApplyFilters/.test(src),
  'a change re-filters the open panel immediately (both surfaces refresh)');

// ─── Group switch CSS + i18n ───────────────────────────────────────────────

assert(cssSrc.indexOf('.necfg-row .pref-switch {') !== -1,
  'the canonical member switch CSS block is untouched');
assert(/\.necfg-ghead \.necfg-switch\[aria-checked="mixed"\]::after[\s\S]*?content: '–'/.test(cssSrc),
  'the mixed group state has its own visible treatment (not colour-only silence)');
assert(/\.necfg-gexpand[\s\S]*?min-width: 28px/.test(cssSrc),
  'the disclosure chevron has a compact target');
assert(/\.necfg-group-items\[hidden\] \{ display: none; \}/.test(cssSrc),
  'the collapsed group container is actually hidden');

for (const key of [
  'widget.celestialOutlook.config.group.major',
  'widget.celestialOutlook.config.group.majorDesc',
  'widget.celestialOutlook.config.group.events',
  'widget.celestialOutlook.config.group.eventsDesc',
  'widget.celestialOutlook.config.group.satellites',
  'widget.celestialOutlook.config.group.satellitesDesc',
  'widget.celestialOutlook.config.groupCount',
  'widget.celestialOutlook.config.toggleGroup',
  'widget.celestialOutlook.config.showCats',
  'widget.celestialOutlook.config.hideCats'
]) {
  const occurrences = dictSrc.split(key).length - 1;
  assert(occurrences >= 2, key + ' exists in both en and es dictionaries');
}

console.log('CelestialOutlookConfigPanel grouped-options tests passed');
