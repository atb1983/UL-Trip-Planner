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
function loadPanel(flags, i18nDict) {
  const store = {};
  Object.keys(flags || {}).forEach(function (k) { store['ne_cat_' + k] = flags[k] ? 'true' : 'false'; });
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
assert.equal((html.match(/class="pref-switch necfg-gswitch"/g) || []).length, 3,
  'one master switch per group');
assert.equal((html.match(/class="necfg-gexpand"/g) || []).length, 3,
  'one disclosure toggle per group');
assert.equal((html.match(/data-necat-key="/g) || []).length, 9,
  'all nine member switches still render (inside the group disclosures)');
assert.equal((html.match(/class="necfg-group-items"/g) || []).length, 3,
  'each group ships its members in a disclosure container');
assert.equal((html.match(/necfg-group-items" id="necfg-items-\w+" hidden/g) || []).length, 3,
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
assert(/class="pref-switch necfg-gswitch" data-neg-key="major" aria-checked="mixed"/.test(partial),
  'a partially enabled group renders the mixed state');
assert(/data-neg-count="major">2 of 4 on/.test(partial),
  'the group reports how many of its categories are on');
const allOff = loadPanel({ sun: false, golden: false, moon: false, planet: false }).win.CelestialOutlookConfigPanel.getContent();
assert(/class="pref-switch necfg-gswitch" data-neg-key="major" aria-checked="false"/.test(allOff),
  'a fully disabled group renders aria-checked=false');

// ─── Persistence contract ──────────────────────────────────────────────────

assert(/localStorage\.getItem\('ne_cat_' \+ key\) !== 'false'/.test(src),
  'category state reads the same ne_cat_* key the widget reads');
assert(/localStorage\.setItem\('ne_cat_' \+ key, on \? 'true' : 'false'\)/.test(src),
  'category state writes the same ne_cat_* key (no second adapter)');
assert(/widget\.celestialOutlook\.config\.atLeastOne/.test(src),
  'the at-least-one-category rule is still enforced');
assert(/globalRegenerateCelestialOutlook/.test(src),
  'a change re-renders the dashboard card immediately');

// ─── Group switch CSS + i18n ───────────────────────────────────────────────

assert(cssSrc.indexOf('.necfg-row .pref-switch {') !== -1,
  'the canonical member switch CSS block is untouched');
assert(/\.necfg-ghead \.necfg-switch\[aria-checked="mixed"\]::after[\s\S]*?content: '–'/.test(cssSrc),
  'the mixed group state has its own visible treatment (not colour-only silence)');
assert(/\.necfg-gexpand[\s\S]*?min-height: 44px[\s\S]*?margin: 0 !important/.test(cssSrc),
  'the disclosure chevron keeps a 44x44 target and resets the _forms.css margin leak');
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
