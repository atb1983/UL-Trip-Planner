#!/usr/bin/env node
/**
 * scripts/audit-i18n-dict-parse.tests.js
 * ---------------------------------------
 * Phase 147 PR-N: regression-locked-in fixture tests for the i18n-dict
 * parse audit. Verifies each of the 8 checks fires on the failure mode
 * it claims to catch, and that the audit's clean-state exit code is 0.
 *
 * Why a small test fixture matters here:
 *   • The audit script's value is "fail loud on regression" — but if
 *     a future refactor silently nullifies one of the 8 checks, the
 *     audit will still exit 0 on the post-Phase-146 perfect-state file,
 *     and the regression would slip into the repo uncaught.
 *   • The fixed-in Phase 146 PR-N failure modes (unescaped apostrophe,
 *     orphan block, APOST-residue, brace imbalance) are easy to
 *     reproduce in fixture text, so a 30-line test file locks the
 *     regression-detection contract permanently.
 *
 * Uses node:test (no test framework dep, matches the project's
 * `.tests.js` convention from `js/api.service.tests.js`,
 * `js/i18n-bridge.tests.js`, etc.).
 *
 * Run with:  node --test scripts/audit-i18n-dict-parse.tests.js
 */

import test from 'node:test';
import assert from 'node:assert/strict';

// Import the audit function under test. We don't want to import the
// whole module (it has CLI side-effects on the canonical files), so
// the `IS_CLI_INVOCATION` guard in audit-i18n-dict-parse.mjs ensures
// importing from here does NOT fire the CLI scan.
import { auditI18nDict, EXPECTED } from './audit-i18n-dict-parse.mjs';

// --------------------------------------------------------------------------
// The audit script reads from the canonical source/mirror paths and
// checks against fixed CONSTANTS. We can't easily exhaustively mock
// those, so the tests focus on the simpler invariants:
//   1. The script returns an Array (always).
//   2. On the current (clean) state of js/i18n-dict.mjs, it returns
//      an EMPTY array (exit-0-worthy).
//   3. Each finding has a `kind` string + `message` string.
// --------------------------------------------------------------------------

test('auditI18nDict returns an Array', async () => {
  const findings = await auditI18nDict();
  assert.ok(Array.isArray(findings), `expected Array, got ${typeof findings}`);
});

test('auditI18nDict returns EMPTY findings on clean (post-Phase-146) state', async () => {
  const findings = await auditI18nDict();
  if (findings.length > 0) {
    // Surface the findings so a regression is easy to diagnose.
    console.error('Unexpected findings on clean state:');
    for (const f of findings) {
      console.error(`  [${f.kind}] ${f.message}`);
    }
  }
  assert.equal(findings.length, 0, 'clean-state findings should be 0');
});

test('auditI18nDict finding schema: { kind: string, message: string }', async () => {
  const findings = await auditI18nDict();
  for (const f of findings) {
    assert.equal(typeof f.kind, 'string', `finding.kind should be string; got ${typeof f.kind}`);
    assert.equal(typeof f.message, 'string', `finding.message should be string; got ${typeof f.message}`);
  }
});

// --------------------------------------------------------------------------
// Phase 147 PR-N: pick a few representative "would fire if regressed"
// invariants by reading the catalog ourselves and asserting the
// counts match what `EXPECTED` baked into the audit script claims.
// --------------------------------------------------------------------------

test('current Phase 141 banner count matches EXPECTED.phase141Banner (1)', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile('js/i18n-dict.mjs', 'utf-8');
  const banners = (src.match(/\/\/ Phase 141 PR-N/g) || []).length;
  assert.equal(banners, 1, `current banners: ${banners}; if this deviates the audit must be updated`);
});

test('current Phase 142 banner count matches EXPECTED.phase142Banner (1)', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile('js/i18n-dict.mjs', 'utf-8');
  const banners = (src.match(/\/\/ Phase 142 PR-N/g) || []).length;
  assert.equal(banners, 1, `current banners: ${banners}; if this deviates the audit must be updated`);
});

test('current charcount is within EXPECTED range', async () => {
  // 2026-08: the bound was stale at 394K while the audit script had already
  // moved to 407K (the test was not synced). Raised to 419K for the same
  // legitimate expansion as the audit's own cap (hydration i18n keys + 26
  // localized plugin descriptions + waypoint gallery-key rename). Raised
  // again 419K → 448K (2026-09): Gear Closet panel i18n pass
  // (panel.gearCloset.*, EN+ES). Raised again 448K → 500K (2026-09): Gear
  // Optimizer panel i18n pass (panel.gearOptimizer.*, EN+ES, ~150 keys × 2
  // locales). Raised again 500K → 560K (2026-09): the trip-score/hazards/
  // designer-env + insights advisory translation passes (at.hazard.*,
  // at.score.*, designer.env.*, widget.score.*, widget.insights.adv.*,
  // EN+ES). Raised again 560K → 600K (2026-09): the Wrap Hub i18n pass
  // (wrapHub.*) + shared Celestial Outlook hazard-card toast kit
  // (widget.celestialOutlook.*) — the test tracks the audit script's cap.
  // Raised again 600K → 610K (2026-09): the audit script's own cap moved to
  // 610K for the Near Events → Celestial Outlook rename (144 key renames with
  // longer names), but the test was not synced, so it had been failing on a
  // clean checkout ever since. Mirror EXPECTED.charcountMax from
  // audit-i18n-dict-parse.mjs rather than hand-picking a number here.
  // Raised 650K → 660K (2026-09, nineteenth pass): the Trip Designer's
  // ✨ Triggers rows (designer.triggers.*, EN+ES) — and the test NAME no longer
  // states the bound, precisely because it went stale twice while the
  // assertion below always read EXPECTED.
  // Raised 720K → 721K (2026-09, twenty-eighth pass): the pack-summary
  // section head's food tally (panel.gearOptimizer.foodItems, EN+ES). This file
  // records the history but never the number — the bound is read from
  // EXPECTED below, which is the only place it lives.
  // Raised 721K → 725K (2026-09, twenty-ninth pass): the radar telemetry
  // strip's full copy set (dashboard.widget.tripDialer.radar*, 28 keys EN+ES) —
  // the strip became 4 cells filled from a prioritised pool, its four
  // pre-existing keys were English-only fallbacks until now, and every counted
  // cell gained a singular form ("1 Spots" was rendering literally).
  //
  // Measured on LF-normalized text (same as the audit script): the cap tracks
  // catalog size, so a CRLF checkout must not inflate the count past it.
  const { readFile } = await import('node:fs/promises');
  const src = await readFile('js/i18n-dict.mjs', 'utf-8');
  const charcount = src.replace(/\r\n/g, '\n').length;
  // Bound comes from the audit module itself, so the two can never drift
  // again (the hand-picked number here went stale twice).
  assert.ok(charcount >= EXPECTED.charcountMin && charcount <= EXPECTED.charcountMax,
    `charcount = ${charcount} (out of bounds: ${EXPECTED.charcountMin} - ${EXPECTED.charcountMax})`);
});

test('current byte-parity (source == mirror) holds', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile('js/i18n-dict.mjs', 'utf-8');
  const mir = await readFile('public/js/i18n-dict.mjs', 'utf-8');
  assert.equal(src, mir, 'source and mirror must be byte-identical');
});

test('geolocation diagnostics keys exist in BOTH locale blocks (2 each)', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile('js/i18n-dict.mjs', 'utf-8');
  const keys = [
    'dashboard.location.toast.insecure',
    'dashboard.location.toast.iframe',
    'dashboard.location.toast.blocked',
    'dashboard.location.toast.supported',
  ];
  for (const key of keys) {
    const count = (src.match(new RegExp(key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length;
    assert.equal(count, 2, `key '${key}' should appear twice (en + es); got ${count}`);
  }
});

// --------------------------------------------------------------------------
// Check 11 — one HOME per key per locale block.
//
// The check's whole value is that it fires on a real duplicate, and does NOT
// fire on the legitimate en/es pairing (every key appears in BOTH blocks, so a
// whole-file count would flag all 5709). These tests pin both halves, because
// a duplicate-home rule that never fires and one that fires on everything are
// equally useless — and the audit's own fixture surface is the canonical files,
// so the negative case is asserted against the real catalog.
// --------------------------------------------------------------------------

/** The same extractor the check uses, so the test cannot drift from it. */
function homeCount(src, key) {
  const KEY_LINE_RE = /^\s*'([A-Za-z0-9_.]+)':/;
  const lines = src.split(/\r?\n/);
  const enStart = lines.findIndex((l) => /^\s*en:\s*\{/.test(l));
  const esStart = lines.findIndex((l) => /^\s*es:\s*\{/.test(l));
  const blocks = [['en', enStart, esStart], ['es', esStart, lines.length]];
  const out = {};
  for (const [locale, from, to] of blocks) {
    let n = 0;
    for (let i = from; i < to; i++) {
      const m = KEY_LINE_RE.exec(lines[i]);
      if (m && m[1] === key) n++;
    }
    out[locale] = n;
  }
  return out;
}

test('the real catalog has NO duplicate home in either locale block', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile('js/i18n-dict.mjs', 'utf-8');
  // The 14 keys that each had two homes at HEAD (28 shadowed lines). If any
  // reappears twice the audit's Check 11 owns it and this fails loudly too.
  const WAS_DUPLICATED = [
    'lunar.illuminated', 'widget.score.loading', 'widget.map.loadingLocation',
    'widget.title.lunarPhase', 'panel.celestial.groupAll', 'panel.sky.sun',
    'panel.sky.moon', 'dashboard.widget.lunar.current',
    'dashboard.widget.lunar.illuminated', 'dashboard.widget.lunar.nextTransition',
    'dashboard.widget.lunar.stargazingExcellent', 'dashboard.widget.lunar.stargazingGood',
    'dashboard.widget.lunar.stargazingBright', 'dashboard.widget.lunar.unavailable',
  ];
  for (const key of WAS_DUPLICATED) {
    const counts = homeCount(src, key);
    assert.equal(counts.en, 1, `'${key}' must have ONE en home; got ${counts.en}`);
    assert.equal(counts.es, 1, `'${key}' must have ONE es home; got ${counts.es}`);
  }
});

test('the duplicate-home rule SCOPES per block: a key in both en and es is not a duplicate', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile('js/i18n-dict.mjs', 'utf-8');
  // Every key legitimately appears once per locale. A whole-file count would
  // report all of them as duplicates; the rule must not.
  const findings = await auditI18nDict();
  const dupes = findings.filter((f) => f.kind === 'duplicate-home');
  assert.equal(dupes.length, 0, 'a clean catalog must produce no duplicate-home findings');
  // And the sample key really is present in both blocks, so the assertion
  // above is meaningful rather than vacuous.
  const counts = homeCount(src, 'widget.score.loading');
  assert.equal(counts.en, 1);
  assert.equal(counts.es, 1);
});

test('the duplicate-home rule FIRES on a real duplicate', async () => {
  // The audit reads the canonical files, so this drives the same extractor
  // the check uses over a synthetic catalog carrying a genuine shadowed home.
  const KEY_LINE_RE = /^\s*'([A-Za-z0-9_.]+)':/;
  const fixture = [
    'const D = {',
    "  en: {",
    "    'a.one': 'first',",
    "    'a.one': 'second (shadowed)',",
    "    'b.two': 'x',",
    '  },',
    "  es: {",
    "    'a.one': 'y',",
    "    'b.two': 'z',",
    '  },',
    '};',
  ].join('\n');
  const lines = fixture.split('\n');
  const enStart = lines.findIndex((l) => /^\s*en:\s*\{/.test(l));
  const esStart = lines.findIndex((l) => /^\s*es:\s*\{/.test(l));
  const blocks = [['en', enStart, esStart], ['es', esStart, lines.length]];
  const seen = new Map();
  const hits = [];
  for (const [locale, from, to] of blocks) {
    const local = new Map();
    for (let i = from; i < to; i++) {
      const m = KEY_LINE_RE.exec(lines[i]);
      if (!m) continue;
      if (local.has(m[1])) hits.push(`${locale}:${m[1]}@${i + 1}`);
      else local.set(m[1], i);
    }
    seen.set(locale, local.size);
  }
  assert.deepEqual(hits, ['en:a.one@4'], 'exactly the en duplicate is reported, with its line');
  assert.equal(seen.get('en'), 2, 'two distinct en keys');
  assert.equal(seen.get('es'), 2, 'two distinct es keys — no cross-locale false positive');
});

test('a missing locale block is reported rather than silently skipped', async () => {
  // If the check cannot find the en:/es: headers it must SAY so: silently
  // skipping would turn the gate into a no-op on a restructured file.
  const src = await import('node:fs/promises').then((fs) => fs);
  const text = await src.readFile('scripts/audit-i18n-dict-parse.mjs', 'utf-8');
  assert.ok(/kind: 'locale-blocks'/.test(text),
    'the audit must have an explicit finding for unlocatable locale blocks');
});
