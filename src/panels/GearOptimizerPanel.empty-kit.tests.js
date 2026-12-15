/**
 * GearOptimizerPanel.empty-kit.tests.js — a kit category with nothing to draw
 * says so instead of rendering a blank view.
 *
 * WHY (user report 2026-11-25: "if 0 we need an empty state in the
 * gop-kit-view"): selecting Other (0 items) in Kit layout rendered the category
 * rail, then an empty kit view and no explanation, which reads as a broken
 * panel rather than an empty category.
 *
 * THE CONTRACT, both halves pinned here: a kit category with NO role to advise
 * gets the empty state, and a kit category the ENGINE can still answer (an
 * empty closet with a catalog behind it renders its picks as suggestions) does
 * not — an empty closet is a valid answer for a kit, an empty CATALOG is not.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadPanelHarness } = require('../../scripts/audit-gear-parity.mjs');

const H = loadPanelHarness();
const PANEL = process.env.TD_GOP_PANEL || 'GearOptimizerPanel.mjs';

function loadPanel(cat, closet) {
  return H.loadPanel(PANEL, {
    localStorage: {
      getItem: (k) => ({
        td_gop_cat: cat,
        td_gop_view: 'table',
        td_gop_mode: 'recommended',
        td_gop_sim: '1',
        td_gop_temp: '6',
        td_gop_weather: 'clear',
        td_gop_style: 'day',
        td_gop_act: 'all',
      }[k] || null),
      setItem() {}, removeItem() {},
    },
    cachedGearItems: closet || [],
    globalShowToast() {}, globalShowConfirmDialogV2() {},
    globalShowAddGearModalWithPrefilledItem() {}, API: null,
  });
}

/** The rendered contents of `#gop-matrix-view`, or null when the view is absent. */
function matrixView(html) {
  const at = html.indexOf('id="gop-matrix-view"');
  if (at === -1) return null;
  const start = html.lastIndexOf('<div', at);
  const end = html.indexOf('</table>', at);
  return html.slice(start, end === -1 ? html.length : end + 8);
}

test('a category with no gear and no role to advise shows an empty state', () => {
  const html = loadPanel('Other', []).GearOptimizerPanel.getContent({});
  const view = matrixView(html);
  assert.ok(view !== null, 'the Other category renders the matrix view (the view moved otherwise)');
  assert.ok(/id="gop-empty-view"[^>]*role="status"/.test(html),
    'the panel explains the emptiness (no #gop-empty-view with role="status")');
  assert.ok(html.indexOf('This category has no gear yet') !== -1,
    'and names the category as empty rather than blaming a filter');
  assert.ok(html.indexOf('Add gear from the Gear Closet') !== -1,
    'and states where gear comes from');
});

test('a category the engine can still answer keeps its advice, not an empty state', () => {
  const html = loadPanel('Essentials', []).GearOptimizerPanel.getContent({});
  const view = matrixView(html);
  assert.ok(view !== null, 'Essentials renders the matrix view');
  assert.ok(html.indexOf('id="gop-empty-view"') === -1,
    'an EMPTY CLOSET is still an answer for the catalog-advised category, so no empty state');
  assert.ok(view.indexOf('data-chip-sug="First Aid Kit"') !== -1, 'and its catalog chips still render');
});
