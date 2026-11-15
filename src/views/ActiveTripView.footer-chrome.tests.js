/**
 * ActiveTripView.footer-chrome.tests.js
 *
 * The hero footer is ONE row of sibling controls (the hint strip, the
 * pre-departure checks chip and the morphing CTA), so their heights have to
 * agree — they were 32px, 44px and ~40px, three optical centres on one line.
 * The row now carries a single `--hf-ctl-h` (46px: the 44px touch target plus
 * the 1px borders box-sizing counts) and every control in it reads that token.
 *
 * The glyph slots are the other half: they were emoji at 12/13/14px, floating
 * on whichever surface owned them. They are canonical UL_ICONS stroke marks in
 * tinted tiles now, and each slot sizes its own SVG.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const HTML = fs.readFileSync(path.join(ROOT, 'src', 'views', 'ActiveTripView.html'), 'utf8');
const MJS = fs.readFileSync(path.join(ROOT, 'src', 'views', 'ActiveTripView.mjs'), 'utf8');

// The footer row and the review list under it are one template literal; the
// list starts inside the row, so the two slices are taken separately (the
// literal is long enough that a single slice would either clip the rows or
// swallow the next section).
const FOOTER_START = MJS.indexOf('id="at-hero-footer"');
const PANEL_START = MJS.indexOf('id="at-predep-checks-panel"', FOOTER_START);
const footerMarkup = FOOTER_START === -1 ? '' : MJS.slice(FOOTER_START, PANEL_START);
const rowsMarkup = PANEL_START === -1 ? '' : MJS.slice(PANEL_START, PANEL_START + 6000);

test('one control height is declared and every footer control reads it', () => {
  assert.match(HTML, /--hf-ctl-h:\s*46px/, 'the footer declares the shared height token');
  const uses = HTML.match(/min-height:\s*var\(--hf-ctl-h\)/g) || [];
  // .hf-hint, .predep-checks-chip, .btn-step-action, .predep-checks-panel rows
  assert.ok(uses.length >= 4, 'the token is applied to at least four controls (got ' + uses.length + ')');
  assert.match(HTML, /\.hf-hint\s*\{[^}]*min-height:\s*var\(--hf-ctl-h\)/s,
    'the hint strip no longer hardcodes 32px');
  assert.doesNotMatch(HTML, /\.hf-hint\s*\{[^}]*min-height:\s*32px/s,
    'the old 32px strip height is gone');
  assert.match(HTML, /\.predep-checks-chip\s*\{[^}]*min-height:\s*var\(--hf-ctl-h\)/s,
    'the checks chip uses the same height');
  assert.match(HTML, /\.hero-footer \.btn-step-action\s*\{[^}]*min-height:\s*var\(--hf-ctl-h\)/s,
    'the CTA uses the same height');
  assert.match(HTML, /\.ha-current-loc\s*\{[^}]*align-self:\s*stretch/s,
    'the current-location pill fills the strip instead of floating inside it');
});

test('footer glyph slots render stroke icons, not emoji', () => {
  assert.ok(footerMarkup.length > 1000, 'the footer row markup was located');
  assert.ok(rowsMarkup.length > 1000, 'the review rows markup was located');
  const all = footerMarkup + rowsMarkup;
  const slots = ['deploy-icon', 'cta-ico', 'predep-checks-ico', 'ha-current-loc-pin',
    'predep-checks-row-ico'];
  slots.forEach((cls) => {
    assert.ok(all.indexOf('class="' + cls + '"') !== -1,
      cls + ' is present in the footer markup');
  });
  // The deploy slot's glyph is not spelled in the footer template: the CTA is
  // one morphing button and atHydrateDeployBtn writes its phase icon into
  // `.deploy-icon` at hydrate time. Its UL_ICONS read therefore lives outside
  // the footer slice, and joining it in is what keeps this check about the
  // GLYPH SOURCE rather than about where the assignment was written.
  const DEPLOY_ICON_AT = MJS.indexOf("btn.querySelector('.deploy-icon')");
  const deployIconWrite = DEPLOY_ICON_AT === -1 ? '' : MJS.slice(DEPLOY_ICON_AT, DEPLOY_ICON_AT + 6000);
  assert.ok(deployIconWrite.indexOf('.svgRocket') !== -1,
    'the deploy slot renders its rocket from UL_ICONS at hydrate time');
  const glyphSource = all + deployIconWrite;
  const icons = glyphSource.match(/\(window\.UL_ICONS \|\| \{\}\)\.svg[A-Z][A-Za-z]*/g) || [];
  assert.ok(icons.length >= 8,
    'the footer draws its glyphs from UL_ICONS (got ' + icons.length + ')');
  // The names are the glyphs the FOOTER's slots actually read: the pin (current
  // location), the hint chevron, the checks chip, the warning/hydration rows,
  // the two CTA marks, plus the deploy rocket the hydrate write supplies above.
  // svgCloudSun is not a footer slot (the envelope chip lives in the hero), so
  // requiring it here made the test fail on markup it was never about.
  ['svgRocket', 'svgFlag', 'svgBox', 'svgBook', 'svgMeal', 'svgPin', 'svgCheck', 'svgChevronRight']
    .forEach((name) => {
      assert.ok(icons.some((i) => i.indexOf(name) !== -1), name + ' is used by a footer slot');
    });
  ['🚀', '🎒', '📓', '🏁', '🍽️', '🚩', '📍'].forEach((glyph) => {
    assert.ok(all.indexOf('>' + glyph + '<') === -1,
      'no bare ' + glyph + ' is an element\'s only content in the footer');
  });
});

test('each icon slot owns its SVG size and tint', () => {
  assert.match(HTML, /\.hero-footer \.deploy-icon > svg,\s*\n\s*\.hero-footer \.cta-ico > svg \{[^}]*width:\s*14px/s,
    'CTA marks share one size');
  assert.match(HTML, /\.hero-footer \.hint-ico > svg \{[^}]*width:\s*12px/s,
    'the hint mark is sized for its 20px tile');
  assert.match(HTML, /\.hero-footer \.predep-checks-row-ico > svg \{[^}]*width:\s*15px/s,
    'row marks are sized for their 28px tile');
  assert.match(HTML, /\.hero-footer \.predep-checks-row-ico \{ color: #fca5a5; \}/,
    'a required row tints its mark red');
  assert.match(HTML, /\.hero-footer \.hint-warn-btn\.warn-amber \.predep-checks-row-ico \{ color: #fcd34d; \}/,
    'an optional row tints its mark amber');
});
