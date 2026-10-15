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
  // DEPLOYED_PRIMARY_TAB_IDS (journey) and DEPLOYED_TOOL_TAB_IDS (tools) and
  // paints nothing outside them. A tab in DEPLOYED_TABS that appears in NEITHER
  // is listed in the ⋯ customize menu and resolves through globalShowPanel, so
  // nothing else fails — it just never renders. That is how `insights` shipped
  // invisible while its plugin believed it had a deployed tab.
  const PRIMARY = railListConst('DEPLOYED_PRIMARY_TAB_IDS');
  const TOOLS = railListConst('DEPLOYED_TOOL_TAB_IDS');
  assert.ok(PRIMARY.length >= 1 && TOOLS.length >= 1,
    'the section lists parsed empty — every assertion below would be vacuous');
  for (const tab of RENDERED) {
    assert.ok(PRIMARY.includes(tab) || TOOLS.includes(tab),
      `the rail lists "${tab}" but it is in neither DEPLOYED_PRIMARY_TAB_IDS nor `
      + 'DEPLOYED_TOOL_TAB_IDS, so renderRail paints no button for it — add it to the section '
      + 'it belongs to');
  }
  for (const tab of [...PRIMARY, ...TOOLS]) {
    assert.ok(RENDERED.includes(tab),
      `"${tab}" is listed as a rail section but is not in DEPLOYED_TABS — the section entry is dead`);
  }
  for (const tab of PRIMARY) {
    assert.ok(!TOOLS.includes(tab),
      `"${tab}" is in both sections — renderRail would paint it twice`);
  }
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
