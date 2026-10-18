/**
 * deployed-rail-declared-tabs.tests.js — audit D16, PR-SEP-11.
 *
 * The founding case: the `insights` plugin declared
 * `{ mode: 'deployed', tab: 'insights', label: 'Smart Insights' }` in
 * fixtures/plugin-surfaces.json5, and that declaration was DEAD — the dynamic
 * rail skips every surface whose mode is not `dashboard` (`RailMounts.mjs:215`),
 * so a `deployed` surface is rendered only if it is ALSO listed in the hardcoded
 * `DEPLOYED_TABS`, and `pitch` was while `insights` was not. The plugin had an
 * icon defined for the tab and a panel that rendered fine; the only thing
 * missing was the list entry.
 *
 * That case was later resolved the OTHER way (user request): the Smart Insights
 * tab was removed from the rail and its fixture declaration was removed with it,
 * so no dead claim is left behind. The checks below are unchanged — they enforce
 * the general rule the case demonstrates: a `deployed` declaration and a
 * `DEPLOYED_TABS` entry are ONE decision, never two.
 *
 * So this is not a one-line omission. It is a SECOND list that has to agree with
 * the fixture, with nothing checking that it does — which is why the plugin
 * believed it had a deployed tab for as long as it did not. These tests read the
 * fixture, so the next plugin that declares a `deployed` surface and is not
 * listed fails here instead of shipping another dead declaration.
 *
 * There is a THIRD list, and it is the one that hid `insights` a second time:
 * `renderRail` does not paint `DEPLOYED_TABS`, it paints the tabs that appear in
 * `DEPLOYED_PRIMARY_TAB_IDS` (journey) or `DEPLOYED_TOOL_TAB_IDS` (tools). A tab
 * in `DEPLOYED_TABS` and in NEITHER section is listed in the ⋯ customize menu,
 * resolves through `globalShowPanel`, and renders no button at all — invisible
 * rather than broken. The partition test below is what catches that.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const FIXTURE = fs.readFileSync(path.join(ROOT, 'fixtures', 'plugin-surfaces.json5'), 'utf8');
const RAIL = fs.readFileSync(path.join(ROOT, 'src', 'shell', 'chrome', 'RailMounts.mjs'), 'utf8');

/** Every `{ mode: 'deployed', tab: '…' }` the fixture declares. */
function declaredDeployedTabs() {
  const out = [];
  const re = /\{\s*mode:\s*'deployed'\s*,\s*tab:\s*'([^']+)'/g;
  let m;
  while ((m = re.exec(FIXTURE)) !== null) out.push(m[1]);
  return [...new Set(out)].sort();
}

/** Every id in the rail's hardcoded DEPLOYED_TABS list. */
function renderedDeployedTabs() {
  const at = RAIL.indexOf('const DEPLOYED_TABS = [');
  assert.notEqual(at, -1, 'DEPLOYED_TABS is gone from RailMounts');
  const open = RAIL.indexOf('[', at);
  const close = RAIL.indexOf('\n];', open);
  const body = RAIL.slice(open, close);
  return [...new Set([...body.matchAll(/\{\s*id:\s*'([^']+)'/g)].map((m) => m[1]))].sort();
}

/** Every quoted id in a `const NAME = ['a', 'b'];` list in the rail source. */
function railListConst(name) {
  const at = RAIL.indexOf('const ' + name + ' = [');
  assert.notEqual(at, -1, name + ' is gone from RailMounts');
  const open = RAIL.indexOf('[', at);
  const close = RAIL.indexOf(']', open);
  return [...RAIL.slice(open, close).matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

/** Every `tab: '…'` the fixture declares, whatever `mode:` it carries. */
function declaredTabsAnyMode() {
  const out = [];
  const re = /tab:\s*'([^']+)'/g;
  let m;
  while ((m = re.exec(FIXTURE)) !== null) out.push(m[1]);
  return [...new Set(out)].sort();
}

const DECLARED = declaredDeployedTabs();
const DECLARED_ANY_MODE = declaredTabsAnyMode();
const RENDERED = renderedDeployedTabs();

// Tabs the rail owns, not a plugin's: the app's own surfaces, plus the two
// core tool tabs. Exempt by name rather than by a growing allowlist, so a NEW
// undeclared tab still fails.
const CORE = ['briefing', 'active', 'summary', 'journal', 'gear-checklist'];

// Declarations the rail does not render, and WHY each is still here. Writing
// this file is what found them: D16 was filed against `insights` alone, and the
// derived check immediately surfaced three more plus a name mismatch. None is
// resolved here, because each is a product question — "should the Active Trip
// rail carry a Weather / Hydration / Celestial tab?" is not a question this
// audit may answer, and answering it by DELETING the declarations would be
// just as much a decision as answering it by adding four tabs.
//
// So they are named, which is the difference between a known disagreement and a
// silent one: a fifth entry fails, and these four are visible on every run.
const KNOWN_UNRENDERED = {
  weather: 'declared by the weather plugin; the AT rail shows weather through the Conditions card instead',
  hydration: 'declared by the weather plugin; the AT rail has no hydration tab (the tracker is a widget)',
  celestial: 'declared by the celestial plugin; its inspector is reachable via globalShowPanel("celestial"), not a rail tab',
  // A NAME MISMATCH, not a missing tab: the fixture declares `gear`, the rail
  // renders `gear-checklist`. Both refer to the same surface, so this one is a
  // spelling disagreement between the two lists rather than a feature gap.
  gear: 'NAME MISMATCH: the rail renders this surface as `gear-checklist`, the fixture declares `gear`',
};

test('the fixture really does declare deployed surfaces (anti-no-op floor)', () => {
  // A sweep that finds nothing passes vacuously — and a vacuous pass is
  // indistinguishable from a clean tree, which is the failure mode this whole
  // audit keeps meeting.
  assert.ok(DECLARED.length >= 2,
    'only ' + DECLARED.length + ' deployed surfaces parsed from the fixture — the scan is broken, '
    + 'so every coverage assertion below would be vacuous');
});

test('every declared deployed tab is rendered, or is a NAMED known exception', () => {
  for (const tab of DECLARED) {
    if (RENDERED.includes(tab)) continue;
    assert.ok(Object.prototype.hasOwnProperty.call(KNOWN_UNRENDERED, tab),
      `the fixture declares a 'deployed' surface for "${tab}" but the rail never renders it, and it `
      + 'is not a known exception. The dynamic rail skips non-dashboard modes, so a deployed '
      + 'surface needs a DEPLOYED_TABS entry too — or the fixture must stop claiming one.');
  }
});

test('the named exceptions are still exceptions (no stale exemptions)', () => {
  // An exemption that outlives its reason is worse than no exemption: it would
  // hide the NEXT disagreement behind a name that used to be a real finding.
  for (const tab of Object.keys(KNOWN_UNRENDERED)) {
    assert.ok(!RENDERED.includes(tab),
      `"${tab}" is listed as a known-unrendered exception but the rail now renders it — remove the `
      + 'exemption so the derived check covers it again');
    assert.ok(DECLARED.includes(tab),
      `"${tab}" is listed as a known-unrendered exception but the fixture no longer declares it — `
      + 'remove the stale entry');
  }
});

// Rendered deployed-rail ids whose plugin declares the same surface under a
// DIFFERENT mode. The deployed rail is allowed to paint a surface the fixture
// declares `mode: 'dashboard'`: that entry says where the tab sits on the
// dashboards rail, while RailMounts paints the same panel id on the deployed
// rail from its own hardcoded list (the dynamic rail skips every non-dashboard
// surface, so a second `deployed` declaration would not be rendered by the
// derived path either — it would only be a duplicate claim on one surface).
//
// This is a named EXCEPTION, not a blanket exemption: the alias must still name
// a tab the fixture declares in SOME mode, so a typo'd id can never hide here,
// and the entry retires itself the moment a `deployed` declaration appears.
const RENDERED_ALIASES = {
  'hydration-and-nutrition': 'the weather plugin declares this surface as mode: dashboard; the '
    + 'deployed rail paints the same panel id from DEPLOYED_TABS',
};

test('the rail renders nothing the fixture has never heard of', () => {
  // The other direction, and the one that catches a typo'd id.
  for (const tab of RENDERED) {
    if (CORE.includes(tab)) continue;
    if (DECLARED.includes(tab)) continue;
    const aliased = Object.prototype.hasOwnProperty.call(RENDERED_ALIASES, tab);
    assert.ok(aliased && DECLARED_ANY_MODE.includes(tab),
      `the rail renders "${tab}" but no plugin declares a surface for it in any mode — either a `
      + 'plugin declaration was dropped, or this id is a typo that can never resolve');
  }
});

test('the rendered-id aliases are still aliases (no stale entries)', () => {
  // An alias that outlives its reason hides the NEXT disagreement behind a name
  // that used to be a real finding.
  for (const tab of Object.keys(RENDERED_ALIASES)) {
    assert.ok(RENDERED.includes(tab),
      `"${tab}" is aliased as rendered but the rail no longer lists it in DEPLOYED_TABS — `
      + 'remove the alias');
    assert.ok(DECLARED_ANY_MODE.includes(tab),
      `"${tab}" is aliased but the fixture no longer declares it in any mode — remove the alias`);
    assert.ok(!DECLARED.includes(tab),
      `"${tab}" now has a mode: 'deployed' declaration, so the alias is no longer needed — `
      + 'remove it so the derived check covers this tab again');
  }
});

test('every deployed rail tab lands in a painted section (no orphan tab)', () => {
  // `renderRail`'s deployed branch splits the visible list into
  // DEPLOYED_PRIMARY_TAB_IDS (journey), DEPLOYED_TOOL_TAB_IDS (tools) and — new
  // — DEPLOYED_FOOTER_TOOL_TAB_IDS (tools painted in the pinned footer block,
  // above Preferences), and paints nothing outside them. A tab in
  // DEPLOYED_TABS that appears in NONE of them is listed in the ⋯ customize menu
  // and resolves through globalShowPanel, so nothing else fails — it just never
  // renders. That is how `insights` shipped invisible while its plugin believed
  // it had a deployed tab.
  //
  // The footer list is a SUBSET of the tools list, not a third section: a
  // footer tab keeps its tool identity (its click routes through
  // _deployedOpenTool and it does not take the active-tab highlight), and only
  // where it is painted differs. Hence the subset check below — a footer id that
  // is not a tool would render with tool behaviour that was never declared for
  // it.
  const PRIMARY = railListConst('DEPLOYED_PRIMARY_TAB_IDS');
  const TOOLS = railListConst('DEPLOYED_TOOL_TAB_IDS');
  const FOOTER_TOOLS = railListConst('DEPLOYED_FOOTER_TOOL_TAB_IDS');
  assert.ok(PRIMARY.length >= 1 && TOOLS.length >= 1,
    'the section lists parsed empty — every assertion below would be vacuous');
  for (const tab of RENDERED) {
    assert.ok(PRIMARY.includes(tab) || TOOLS.includes(tab),
      `the rail lists "${tab}" but it is in none of the painted sections, so renderRail paints `
      + 'no button for it — add it to the section it belongs to');
  }
  for (const tab of [...PRIMARY, ...TOOLS]) {
    assert.ok(RENDERED.includes(tab),
      `"${tab}" is listed as a rail section but is not in DEPLOYED_TABS — the section entry is dead`);
  }
  for (const tab of PRIMARY) {
    assert.ok(!TOOLS.includes(tab),
      `"${tab}" is in both sections — renderRail would paint it twice`);
  }
  for (const tab of FOOTER_TOOLS) {
    assert.ok(TOOLS.includes(tab),
      `"${tab}" is painted in the footer but is not a tool — it would keep the journey section's `
      + 'behaviour (active-tab highlight, journey routing) that it was never declared with');
    assert.ok(!PRIMARY.includes(tab),
      `"${tab}" is in the footer AND the journey section — renderRail would paint it twice`);
  }
});

/**
 * Which plugin DECLARES each rail tab, parsed from the fixture's own object
 * blocks — once for `mode: 'deployed'` surfaces (what the rail paints) and once
 * for any mode (a surface the same panel id carries on another rail, which is
 * the `RENDERED_ALIASES` case below).
 *
 * The rail's `_deployedTabPluginId` map is a SECOND list, and this file already
 * exists because two lists that must agree with nothing checking them is how
 * `insights` went missing — the same shape of disagreement, one layer over: a
 * tab can be gated by the wrong plugin as easily as by none.
 */
function declaredOwners() {
  const deployed = new Map();
  const anyMode = new Map();
  const blocks = FIXTURE.split(/\n  \{\n/).slice(1);
  const add = (map, tab, id) => {
    if (!map.has(tab)) map.set(tab, []);
    if (!map.get(tab).includes(id)) map.get(tab).push(id);
  };
  for (const block of blocks) {
    const id = /^\s*id:\s*'([^']+)'/m.exec(block);
    if (!id) continue;
    for (const m of block.matchAll(/\{\s*mode:\s*'([a-z]+)'\s*,\s*tab:\s*'([^']+)'/g)) {
      add(anyMode, m[2], id[1]);
      if (m[1] === 'deployed') add(deployed, m[2], id[1]);
    }
  }
  return { deployed, anyMode };
}

/** The rail's `tabId === 'x') return 'y'` pairs, read from the gate function. */
function gateMappings() {
  const fn = /function _deployedTabPluginId\(tabId\) \{([\s\S]*?)\n\}/.exec(RAIL);
  assert.ok(fn, '_deployedTabPluginId is gone from RailMounts');
  return [...fn[1].matchAll(/tabId\s*===\s*'([^']+)'\s*\)\s*return\s*'([^']+)'/g)]
    .map((m) => ({ tab: m[1], plugin: m[2] }));
}

const OWNERS = declaredOwners();
const OWNERS_DEPLOYED = OWNERS.deployed;
const OWNERS_ANY_MODE = OWNERS.anyMode;
const GATES = gateMappings();

// Gate mappings whose tab the fixture does not declare as a deployed surface.
// Named rather than allowlisted, in this file's usual shape: a THIRD entry
// fails, and these two stay visible on every run.
const GATE_WITHOUT_DECLARED_SURFACE = {
  // A CORE rail tab: the fixture declares no sidebar surface for the `journal`
  // plugin at all, but the tab is gated on it deliberately so the rail button
  // disappears with the plugin — the same rule atHydrateStepper applies to the
  // step it owns.
  journal: 'CORE rail tab gated on the journal plugin, which declares no sidebar surface',
  // The KNOWN_UNRENDERED name mismatch above: the fixture declares this AT
  // surface as `gear`, the rail paints it as `gear-checklist`.
  'gear-checklist': 'CORE rail tab; the fixture declares the same surface as `gear` (known name mismatch)',
};

test('the fixture owner scan is not vacuous', () => {
  assert.ok(OWNERS_DEPLOYED.size >= 2 && OWNERS_ANY_MODE.size >= 4 && GATES.length >= 2,
    'parsed ' + OWNERS_DEPLOYED.size + ' deployed owners, ' + OWNERS_ANY_MODE.size + ' owners in any '
    + 'mode and ' + GATES.length + ' gate mappings — the scan is broken, so the agreement check '
    + 'below would pass without measuring anything');
});

test('a plugin-gated tab is gated by the plugin that DECLARES it', () => {
  // "Declares" is deliberately any-mode: the deployed rail paints panel ids the
  // fixture may declare on the dashboards rail (`hydration-and-nutrition`). What
  // must never happen is a gate on a plugin that declares the tab NOWHERE.
  for (const { tab, plugin } of GATES) {
    const declaredBy = OWNERS_ANY_MODE.get(tab) || [];
    if (!declaredBy.length) {
      assert.ok(Object.prototype.hasOwnProperty.call(GATE_WITHOUT_DECLARED_SURFACE, tab),
        `the rail gates "${tab}" on plugin '${plugin}', but no plugin declares a deployed surface for `
        + 'that tab — the gate follows a switch the fixture never ties to it. Either declare the '
        + 'surface, or name the exception in GATE_WITHOUT_DECLARED_SURFACE with its reason.');
      continue;
    }
    assert.ok(declaredBy.includes(plugin),
      `the rail gates "${tab}" on plugin '${plugin}', but the fixture declares that surface under `
      + `[${declaredBy.join(', ')}] — the gate and the declaration disagree, so the tab follows a `
      + 'switch that has nothing to do with it');
  }
});

test('the gate exceptions are still exceptions (no stale entries)', () => {
  for (const tab of Object.keys(GATE_WITHOUT_DECLARED_SURFACE)) {
    assert.ok(!(OWNERS_ANY_MODE.get(tab) || []).length,
      `"${tab}" is listed as a gate without a declared surface, but the fixture now declares one — `
      + 'remove the exception so the agreement check covers it again');
    assert.ok(GATES.some((g) => g.tab === tab),
      `"${tab}" is listed as a gate exception but the rail no longer gates it — remove the entry`);
  }
});test('the advice surfaces all belong to `travelHelper` (the plugin split, then the merge)', () => {
  // History this pins, in one place, because each step silently regresses the
  // previous one if only half of it is kept:
  //   1. 2026-10-17 — the advice panel was split out of `tips`, so switching off
  //      the tips carousel stopped deleting the emergency advice panel (the
  //      safety surface riding an onboarding kill switch).
  //   2. 2026-10-18 — the two rotating-tips widgets followed the panel: them, the
  //      rail sheet and the AT panel footer are one content domain, and a user
  //      decision retired `tips` rather than leave it owning nothing.
  // The property that must hold either way: the advice tab is gated by ONE
  // plugin, that plugin is the one that DECLARES the surface, and the retired id
  // is gone from the fixture (a leftover `tips` id fails closed in every reader —
  // `globalIsPluginEnabled('tips')` is false, so a surviving gate hides its
  // surface without a trace).
  assert.deepEqual(OWNERS_DEPLOYED.get('travelHelper'), ['travelHelper'],
    'the advice tab is a DEPLOYED surface declared by exactly one plugin, `travelHelper` (got ' +
    JSON.stringify(OWNERS_DEPLOYED.get('travelHelper') || []) + ')');
  const gate = GATES.find((g) => g.tab === 'travelHelper');
  assert.ok(gate && gate.plugin === 'travelHelper',
    'the rail gates the advice tab on `travelHelper` (got ' + (gate && gate.plugin) + ')');

  const blocks = FIXTURE.split(/\n  \{\n/).slice(1);
  const blockFor = (id) => blocks.find((b) => new RegExp('^\\s*id:\\s*\'' + id + '\'', 'm').test(b));
  const helperBlock = blockFor('travelHelper');
  assert.ok(helperBlock, '`travelHelper` is declared in the fixture');
  assert.ok(!blockFor('tips'),
    'the retired `tips` plugin is GONE from the fixture (a declared id with no surfaces is a card '
    + 'that promises a toggle nothing answers)');
  assert.ok(/slot-tips/.test(helperBlock),
    '`travelHelper` owns the dashboard Travel Tips carousel (slot-tips)');
  assert.ok(/slot-mission-tips-at/.test(helperBlock),
    'and the Active-Trip Trail Tips widget (slot-mission-tips-at)');
  // The retired DASHBOARD widget card (user request 2026-10-17, "remove the
  // travelhelperwidget it is not in used") stays retired: the two widget slots
  // above are the tips carousels, which have modules, data and gallery entries.
  assert.ok(!/slot-travel-helper/.test(helperBlock),
    'the retired travel-helper card slot is NOT re-declared — no module mounts it');
  assert.ok(/tier:\s*'basic'/.test(helperBlock),
    '`travelHelper` is a basic (free) plugin — a merge must not move free safety content behind a tier');
});

test('a plugin-gated deployed tab is gated by the rail, not shown unconditionally', () => {
  // A plugin-owned surface is gated by its owner: the `insights` fixture comment
  // says its surfaces are gated ("when the plugin is disabled the widget slot
  // clears and the AT inspector panel hides"). A rail entry with no plugin
  // mapping would render a tab claiming a surface its owner has withdrawn.
  const fn = /function _deployedTabPluginId\(tabId\) \{([\s\S]*?)\n\}/.exec(RAIL);
  assert.ok(fn, '_deployedTabPluginId is gone from RailMounts');
  const mapped = [...fn[1].matchAll(/tabId\s*===\s*'([^']+)'\s*\)\s*return\s*'([^']+)'/g)]
    .map((m) => m[1]);
  for (const tab of DECLARED) {
    // Only tabs whose owning plugin is declared in the fixture are gated; a
    // CORE tab has no plugin and needs no mapping.
    if (RENDERED.includes(tab) && !['briefing', 'active', 'summary'].includes(tab)) {
      assert.ok(mapped.includes(tab),
        `"${tab}" is rendered but has no _deployedTabPluginId mapping, so it shows even when its `
        + 'owning plugin is switched off');
    }
  }
});
