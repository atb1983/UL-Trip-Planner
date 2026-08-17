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
assert.equal((panelSrc.match(/var clickables = slotEl\.querySelectorAll\('\.cel-item-clickable'\)/g) || []).length, 0,
  'table rows are not wired a second time by a global clickables loop');
assert.match(panelSrc, /var nonTableItems = slotEl\.querySelectorAll\('\.sheet-condensed \.cel-item-clickable, #cel-view-grid-container \.cel-item-clickable'\)/,
  'condensed and grid items retain inspection wiring without touching table rows');
assert.match(panelSrc, /role=.*button/,
  'condensed and grid event items expose keyboard button semantics');
assert.ok(panelSrc.includes('tabindex='),
  'condensed and grid event items expose keyboard focus targets');
assert.ok(panelSrc.includes('data-event-idx=') && panelSrc.includes('data-cat='),
  'grid event cards retain event metadata for inspection');
assert.match(panelSrc, /function openNonTableItem\(ev\)[\s\S]+?ev\.key !== 'Enter'[\s\S]+?ev\.key !== ' '/,
  'condensed and grid items support Enter and Space activation');
assert.match(panelSrc, /function _cleanupCelestialMount\(slotEl\)[\s\S]+?__celPopoverCleanup/,
  'remount cleanup tracks popover listeners and countdown timers');

// Planning from an event detail must leave the right inspector closed so the
// Trip Designer can take over the canvas without the Celestial panel reopening.
const planTripFn = panelSrc.match(/window\._planTripFromEvent = function \(btn\) \{[\s\S]+?\n  \};/);
assert.ok(planTripFn, '_planTripFromEvent handler exists');
assert.match(planTripFn[0], /closeSubPanel\(\)/,
  'Plan Trip closes the open Celestial detail subpanel');
assert.match(planTripFn[0], /globalRightInspector[\s\S]+?close\(\)/,
  'Plan Trip closes the right inspector sheet');
assert.ok(!/mountPanel\(['\"]celestial['\"]/.test(planTripFn[0]),
  'Plan Trip does not reopen Celestial over the Trip Designer');
assert.match(planTripFn[0], /globalShellMode\.set\(['\"]designing['\"]\)/,
  'Plan Trip transitions to Trip Designer mode');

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
// 3D Flow Card view assertions
assert.match(panelSrc, /function _getCelView\(\)[\s\S]+?val === 'cards'/,
  'view mode accepts cards / 3D flow');
assert.match(panelSrc, /function _buildCelViewButtons\(S, activeIdx\)[\s\S]+?id:\s*'cards'/,
  'view buttons include cards / 3D flow');
assert.match(panelSrc, /function _buildCelFlowCardHtml\(ef, idx, S, isCarousel\)[\s\S]+?flow-card-3d[\s\S]+?flow-card-stage[\s\S]+?flow-card-glow[\s\S]+?flow-card-pedestal[\s\S]+?flow-card-meta-top[\s\S]+?flow-card-specs/,
  '3D Flow Card HTML builder implements canonical stage, glow, pedestal, specs and meta structure');
assert.match(panelSrc, /id="cel-view-cards-container"[\s\S]+?cel-flow-track-wrap[\s\S]+?cel-flow-cards-grid/,
  'cards view container renders both 3D flow track carousel and cards grid');
assert.match(cssSrc, /\.cel-view-cards-container[\s\S]+?\.cel-flow-track-section[\s\S]+?\.cel-flow-cards-grid/,
  '3D Flow card container and track styles are defined in CSS');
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
]) {
  const occurrences = dictSrc.split(key).length - 1;
  assert.ok(occurrences >= 2, `${key} exists in both en and es dictionaries`);
}

console.log('CelestialOutlookPanel 3D Flow & Group by tests passed');
