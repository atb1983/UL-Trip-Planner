/**
 * GearClosetPanel.group-blocks.tests.js
 *
 * One BLOCK per leaf group in `#gc-view-grid` (user request: a group's cards
 * must read as their own block, not a run of loose cards between two headers).
 *
 * The grid's cards used to be direct children of the CSS grid, so the only
 * thing separating one group from the next was a full-width header. The render
 * now wraps a leaf group's cards in `.gc-group-cards`, which is a STRUCTURAL
 * change three walkers depend on:
 *
 *   - collapse (`_applyGroupCollapse`) hides the block as one sibling rather
 *     than each card — it must never learn a new depth level;
 *   - the header sync (`_syncClosetGroupHeaders`) counts the block's cards, or
 *     every group would read "0 shown" and be hidden under any filter;
 *   - the group-aware sorter sorts inside the block and re-appends header then
 *     block, or a sort would pull the grouping apart.
 *
 * This suite pins the render shape and those three readers.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const PANEL = fs.readFileSync(path.join(ROOT, 'src', 'panels', 'GearClosetPanel.mjs'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'src', 'panels', 'GearClosetPanel.css'), 'utf8');

const gridRender = PANEL.slice(
  PANEL.indexOf('id="gc-view-grid"'),
  PANEL.indexOf('id="gc-view-table"')
);

test('the grid render wraps each leaf group\'s cards in its own block', () => {
  assert.ok(gridRender.length > 200, 'the grid render region was located');
  assert.match(gridRender, /html \+= '<div class="gc-group-cards">'/,
    'the item callback opens a block for the group\'s first card');
  assert.match(gridRender, /if \(_gridBlockOpen\) \{ html \+= '<\/div>'; _gridBlockOpen = false; \}/,
    'the next header closes the open block before it paints');
  // The close is separated from the grid's own `</div>` by the empty-state
  // placeholder, so the assertion follows the statement order (block closed
  // BEFORE the grid's closing tag) rather than demanding adjacency.
  assert.match(gridRender, /if \(_gridBlockOpen\) html \+= '<\/div>';[\s\S]{0,240}?html \+= '<\/div>';/,
    'the grid closes a block still open on its last card');
  // The header must stay a DIRECT child of the grid: collapse and the header
  // sync walk the grid's children, and a header nested inside a card block is
  // invisible to both.
  assert.doesNotMatch(gridRender, /<div class="gc-group-cards">[^']*gc-group-hdr/,
    'the group header is never placed inside the card block');
});

test('a flat subcategory header names its parent category too', () => {
  // User report 2026-11-25: "we are missing the category here, it only shows the
  // subcategory". The flat subcategory mode has no parent header row above it
  // (unlike the nested activity tree), so the leaf alone was the whole address.
  assert.ok(PANEL.includes("label = subParent ? (_catLabel(subParent) + ' \\u203A ' + subLabel) : subLabel;"),
    'the header label prefixes the leaf with its category');
  assert.match(PANEL, /var subParent = _subParentCat\(key\);/,
    'the parent is read back off the full path token rather than guessed from the leaf name');
});

test('the table group band carries a hover-revealed select-all checkbox', () => {
  assert.match(PANEL, /<td class="gc-group-row-cb"><input type="checkbox" class="gc-item-checkbox gc-group-checkbox"/,
    'the group row starts with a checkbox cell in the item checkbox column');
  assert.match(PANEL, /data-gc-group-check="1"/,
    'the band control is identifiable apart from an item checkbox');
  // Colspan is dynamic (category column is hidden for category/subcategory/activity grouping).
  // With Notes column added: 8 remaining cols when category shown, 7 when hidden.
  assert.match(PANEL, /<td colspan="' \+ \(\(\(_groupBy === 'category'\) \|\| \(_groupBy === 'subcategory'\) \|\| \(_groupBy === 'activity'\)\) \? '7' : '8'\) \+ '" class="gc-group-hdr-cell"/,
    'the header cell spans remaining columns (dynamic for optional category column) so the row sums correctly');
  assert.match(PANEL, /function _groupItemRows\(groupRow\)/,
    'the band resolves its own descendant item rows');
  assert.match(PANEL, /function syncGroupCheckboxes\(\)/,
    'its checked/indeterminate state follows those rows');
  assert.match(PANEL, /if \(targetCb\.classList && targetCb\.classList\.contains\('gc-group-checkbox'\)\)/,
    'ticking it selects the group instead of being read as an item index');
  assert.match(CSS, /\.gc-group-row \.gc-group-checkbox \{ opacity: 0; \}/,
    'the control is hidden until the band is hovered, like an item checkbox');
  assert.match(CSS, /\.gc-group-row:hover \.gc-group-checkbox/,
    'hover is the reveal');
  assert.match(CSS, /\.gc-group-row \.gc-group-checkbox:indeterminate/,
    'a partial selection stays visible');
});

test('sorting belongs to the column headers, not the overflow menu', () => {
  // User request 2026-11-26: the ⋯ menu's "Sort by" section is removed. The
  // menu is for what has no other home (view, group by); the headers already
  // name every sortable field and show the direction, so the radio list was a
  // second control for one job.
  assert.doesNotMatch(PANEL, /gc-sort-name|gc-sort-weight|gc-sort-cat/,
    'no sort radio survives in the overflow menu');
  assert.doesNotMatch(PANEL, /panel\.gearCloset\.sortBy/,
    'and its section label is not rendered');
  assert.match(PANEL, /doSort\(this\.getAttribute\('data-sort'\)\)/,
    'the column headers are the sort entry point');
  assert.match(PANEL,
    /var dir = \(_activeTableSort && _activeTableSort\.field === field && _activeTableSort\.dir === 'asc'\) \? 'desc' : 'asc';/,
    'and a header click still toggles asc -> desc');
});

test('a group block is a full-width grid item with its own card grid', () => {
  const block = CSS.slice(CSS.indexOf('.gc-group-cards {'), CSS.indexOf('.gc-group-cards:empty'));
  assert.ok(block.length > 80, 'the block rule exists');
  assert.match(block, /grid-column:\s*1 \/ -1/,
    'the block spans the grid so it cannot share a row with another group');
  assert.match(block, /grid-template-columns:\s*repeat\(auto-fill, minmax\(210px, 1fr\)\)/,
    'cards inside the block keep the grid view\'s column rhythm');
  assert.match(CSS, /\.gc-group-cards:empty \{ display: none; \}/,
    'an empty block collapses instead of leaving a padded compartment');
});

test('the header sync counts a block\'s cards instead of the block', () => {
  const sync = PANEL.slice(
    PANEL.indexOf('function _syncClosetGroupHeaders'),
    PANEL.indexOf('// Card view carousel: same rule one level deeper')
  );
  assert.match(sync, /kids\[j\]\.classList\.contains\('gc-group-cards'\)/,
    'the sync recognises the grid\'s block');
  assert.match(sync, /blk\[b\]\.classList\.contains\(cont\.itemCls\)/,
    'it counts the block\'s cards');
  assert.match(sync, /blockEl\.style\.display = visible > 0 \? '' : 'none'/,
    'a group whose cards all filtered out hides its block with its header');
});

test('a repainted group header stays tappable through the slot-level fallback', () => {
  const bind = PANEL.slice(
    PANEL.indexOf('function _bindGroupCollapse'),
    PANEL.indexOf('// The "+" pre-fill for a header')
  );
  assert.match(bind, /h\.addEventListener\('click'/,
    'a freshly rendered header is bound directly');
  assert.match(bind, /slotEl\.addEventListener\('click'/,
    'the slot keeps a delegated listener that survives a repaint');
  assert.match(bind, /closest\('\.gc-group-row, \.gc-group-hdr'\)/,
    'the delegated listener still resolves the table row and the grid header');
  assert.match(bind, /hdr\._gcCollapseBound\) return/,
    'only unbound headers use the fallback, so one click never folds twice');
});

test('the group-aware sorter sorts inside the block and re-appends it under its header', () => {
  const sort = PANEL.slice(
    PANEL.indexOf('function _sortGrouped'),
    PANEL.indexOf('// Sort a container by the row')
  );
  assert.match(sort, /cur\.block = ch/,
    'the sorter records the block that owns a group\'s cards');
  assert.match(sort, /groups\[g\]\.block \|\| container/,
    'cards are re-appended into their block when one exists');
  assert.match(sort, /if \(groups\[g\]\.block\) container\.appendChild\(groups\[g\]\.block\)/,
    'the block itself follows its header after a sort');
});

test('fold still works on the block as one sibling', () => {
  // The block is a non-header child, which is exactly the shape the collapse
  // pass already hides; it must not have gained its own header/depth handling.
  const collapse = PANEL.slice(
    PANEL.indexOf('function _applyGroupCollapse'),
    PANEL.indexOf('function _setCollapsedClass')
  );
  assert.match(collapse, /gc-group-hdr'\) \|\| el\.classList\.contains\('gc-group-row'\)/,
    'the collapse pass still walks headers, with the block as an ordinary child');
  assert.doesNotMatch(collapse, /gc-group-cards/,
    'the block adds no second tree to the collapse pass');
  assert.match(CSS, /\.gc-collapsed-child \{ display: none !important; \}/,
    'a folded block is hidden by the shared fold class');
});

// ── data-idx points into the FULL closet, not the paint list ────────────
// A name whose delete is still owed is hidden from the render, while every
// handler resolves data-idx against `_readItems()`. Numbering rows from the
// filtered list shifted every row after a tombstoned one — edit/delete then
// acted on the wrong item, but only for closets with a pending delete.
test('rows are numbered by the FULL closet, so a hidden row cannot shift them', () => {
  assert.match(PANEL, /var allItems = _readItems\(\);\s*\n\s*var items = _paintableItems\(\);/,
    'the render keeps the full list beside the paintable one');
  assert.match(PANEL, /html \+= _gcCardHtml\(item, allItems\.indexOf\(item\)\)/,
    'grid cards carry the full-list index');
  assert.match(PANEL, /html \+= _gcTableRowHtml\(item, allItems\.indexOf\(item\), grp\.label,/,
    'table rows carry the full-list index');
  assert.match(PANEL, /html \+= _visCardHtml\(item, allItems\.indexOf\(item\)\)/,
    'visual cards carry the full-list index');
  assert.match(PANEL, /_visCardHtml\(grp\.items\[cvj\], allItems\.indexOf\(grp\.items\[cvj\]\)\)/,
    'carousel cards carry the full-list index');
  assert.doesNotMatch(PANEL, /_gc(?:Card|TableRow)Html\(item, items\.indexOf\(item\)\)/,
    'no builder falls back to the filtered list');
});
