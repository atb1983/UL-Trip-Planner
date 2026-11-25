/**
 * GearPackWidget.strategy-hint.tests.js — the "Start here" badge beside the
 * pack's Strategy chip.
 *
 * A brand-new user meets the pack card before any decision is made, and the
 * one control that changes everything (which LIST the pack is built from) is
 * a small chip marked only "Strategy". The badge introduces it — the same
 * onboarding contract the dashboard CTA hint already uses — and then retires
 * itself after a couple of page loads so it can never become permanent chrome.
 *
 * What must stay true:
 *   1. The badge is RENDERED, translated, and the glyph is decoration.
 *   2. The show count is capped at two and counted ONCE PER PAGE LOAD. This
 *      widget re-mounts on every strategy switch and gear edit, so counting
 *      renders would burn both shows before the user read one.
 *   3. The count is checked BEFORE the badge paints, so a retired badge never
 *      flashes for a frame.
 *   4. The badge is an OVERLAY with a spotlight dim (user request: same
 *      treatment as the dashboard CTA hint / Trip Designer gate hint) — the
 *      rest of the app darkens, the badge floats over the strategy chip, and
 *      BOTH are retired by a few-second timer or the first tap anywhere.
 *   5. The motion is optional (reduced-motion turns it off).
 *   6. Both locales carry the key.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..');
const SRC = fs.readFileSync(path.join(ROOT, 'src/views/widgets/GearPackWidget.mjs'), 'utf8');
const DICT = fs.readFileSync(path.join(ROOT, 'js/i18n-dict.mjs'), 'utf8');

test('the strategy row renders a Start here badge', () => {
  assert.match(SRC, /_gpStratHintHtml\(\)\s*\+[\s\S]{0,120}?'<button type="button" class="gp-strat-chip gp-strat-chip--cta gp-autofill-opts" id="gp-strat-trigger"/,
    'the badge is not placed beside the autofill options trigger');
  assert.match(SRC, /_gpStratHintHtml\s*\(/, 'no badge builder');
  assert.match(SRC, /_tGp\('widget\.gearpack\.strategy\.startHere', 'Start here'\)/,
    'the badge copy is hardcoded instead of resolved through the dictionary');
});

test('the badge glyph is decoration, not an announcement', () => {
  assert.match(SRC, /class="gp-strat-hint-ico" aria-hidden="true"/,
    'the pointing emoji is exposed to screen readers');
});

test('the show count is capped at two page loads', () => {
  assert.match(SRC, /GP_STRAT_HINT_MAX_SHOWS\s*=\s*2/, 'the cap is not two shows');
  assert.match(SRC, /td_gear_strategy_hint_shown/, 'no dedicated storage key');
  // Once per PAGE LOAD: the lazy read runs the first time the card builds and
  // never again, so re-renders (this widget re-mounts constantly) cannot spend
  // the remaining show.
  assert.match(SRC, /if \(_gpStratHintAllowedThisPage === null\)/,
    'the count is not session-scoped, so every re-render spends a show');
  assert.match(SRC, /setItem\(GP_STRAT_HINT_KEY, String\(n \+ 1\)\)/,
    'the show is never recorded, so the badge would be permanent');
  // Retired BEFORE the markup is produced: the builder returns '' for a
  // retired badge, so it cannot be painted for a frame and then hidden.
  assert.match(SRC, /function _gpStratHintHtml\(\) \{\s*\n\s*if \(!_gpStratHintAllowed\(\)\) return '';/,
    'the badge is built before the cap is checked');
});

test('the badge floats over its chip instead of taking row space', () => {
  assert.match(SRC, /\.gp-strat-hint \{[^}]*position:absolute[^}]*pointer-events:none/,
    'the badge still occupies layout (or can block the chip it points at)');
  // Hidden until the mount arms it: the overlay must never paint in the row
  // for a frame before the dim exists behind it.
  assert.match(SRC, /\.gp-strat-hint\.show \{[^}]*visibility:visible/,
    'the badge has no armed state, so it cannot fade in with the dim');
  assert.match(SRC, /\.gp-strat-hint\.gp-strat-hint-out \{/,
    'there is no exit style, so the badge would pop out instead of fading');
});

test('the spotlight dims the app and retires itself', () => {
  // Same dim primitive as the dashboard hero hint + designer gate hint.
  assert.match(SRC, /el\.className = 'cta-spotlight'/, 'no spotlight dim element');
  assert.match(SRC, /var GP_STRAT_HINT_DISMISS_MS = 4800;/, 'no dwell before auto-dismiss');
  assert.match(SRC, /setTimeout\(_gpStratHintHide, GP_STRAT_HINT_DISMISS_MS\)/,
    'the badge never auto-dismisses');
  // Any tap anywhere ends it (user request) — no zone exemption.
  assert.match(SRC, /addEventListener\('pointerdown', _onTap, true\)/,
    'no tap-anywhere dismissal');
  assert.match(SRC, /document\.removeEventListener\('pointerdown', sp\.docTap, true\)/,
    'the tap listener is never removed');
  // Armed once per page load, after the markup lands, and torn down with the
  // card — otherwise a re-mount restarts the dim for a user who just read it.
  assert.match(SRC, /if \(_gpStratHintArmed \|\| _gpStratHintAllowedThisPage !== true\) return;/,
    'a re-mount can re-arm the spotlight');
  assert.match(SRC, /slotEl\.innerHTML = html;\s*\n[\s\S]{0,600}?_gpStratHintArm\(slotEl\)/,
    'the spotlight is not armed with the markup that carries the badge');
  assert.match(SRC, /try \{ _gpStratHintHide\(\); \} catch \(_\) \{\}\s*\n\s*if \(slotEl\) slotEl\.innerHTML = ''/,
    'unmount leaves the dim on #shell');
});

test('the badge motion is optional', () => {
  assert.match(SRC, /@media \(prefers-reduced-motion: reduce\) \{ \.gp-strat-hint-ico \{ animation:none; \} \.gp-strat-hint, \.gp-strat-hint\.show \{ transition-duration:0\.01ms; \} \}/,
    'the bob/fades ignore prefers-reduced-motion');
});

test('both locales carry the badge copy', () => {
  assert.match(DICT, /'widget\.gearpack\.strategy\.startHere': 'Start here'/,
    'English copy missing');
  assert.match(DICT, /'widget\.gearpack\.strategy\.startHere': 'Empieza aquí'/,
    'Spanish copy missing');
});
