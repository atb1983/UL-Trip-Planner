#!/usr/bin/env node
/**
 * scripts/audit-plugin-domain-gate.tests.js
 * ---------------------------------------------------------------------------
 * Locks the behaviour of scripts/audit-plugin-domain-gate.mjs.
 *
 * An audit that scans nothing, or that stopped matching, reports "clean"
 * forever — and this repo has a measured history of both (the Starlink gate
 * itself was invisible to every file-level check, and an earlier draft of this
 * very audit was green while its core detector missed the defect it was written
 * for). These tests pin the properties that make a green result mean something:
 *
 *   1. the RULE TABLE is itself checked — every entry declares its plugin, its
 *      publisher and a justification, every plugin id is real, every publisher
 *      still resolves (the anti-decay floor);
 *   2. CODE MASKING is correct on the shapes that actually break it — braces
 *      inside strings and comments must not shift brace pairing, which is the
 *      regression for a bug that closed a function body 80 lines early and hid
 *      every guard above it;
 *   3. GUARD DETECTION recognises each real guard shape (inline condition,
 *      guard clause, the gate's own availability check) and REJECTS each
 *      ungoverned one — including the Starlink shape the audit exists for;
 *   4. a seam's own DEFINITION is not a consultation of it;
 *   5. owners, import specifiers and a plugin's own panels are exempt;
 *   6. the FLOORS fire when the rule table stops matching, and the injection
 *      seam is exercised by a fault (a harness that cannot fail is worse than
 *      no harness);
 *   7. on the REAL repository the audit is not vacuous, and the one defect this
 *      session actually fixed reads as CLEAN — the precondition that proves the
 *      detector sees what it claims to see.
 *
 * Run with: node --test scripts/audit-plugin-domain-gate.tests.js
 * Conventions follow scripts/audit-gear-storage-ownership.tests.js.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DOMAIN_PROVIDERS,
  UI_SCAN_ROOTS,
  OUT_OF_SCOPE_ROOTS,
  maskCode,
  functionRegions,
  braceBlocks,
  governingCondition,
  importSpans,
  innermostRegion,
  guardVerdict,
  gateRefFor,
  collectDomainUse,
  listFindings,
  runGrowthGate,
  runStrictGate,
  verifyProviders,
  resolveOwnerMap,
  checkFloors,
  loadPluginSurfaces,
} from './audit-plugin-domain-gate.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, '..');

const PROVIDERS = [
  { plugin: 'celestial', owners: ['celestial'], provider: 'StarlinkDataService', publisher: 'src/services/StarlinkDataService.mjs', why: 'test' },
];

/** Run the real collector over a throwaway repo-shaped tree. */
function scan(files, { owners = new Map(), providers = PROVIDERS } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'plugin-domain-'));
  try {
    for (const [rel, body] of Object.entries(files)) {
      const full = join(dir, rel);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, body);
    }
    const result = collectDomainUse({ root: dir, providers, owners, scanRoots: ['src'] });
    return listFindings(result.findings);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// 1. The rule table is itself checked
// ---------------------------------------------------------------------------
test('every declared provider declares a plugin, a publisher and a justification', () => {
  assert.ok(DOMAIN_PROVIDERS.length >= 5, 'the table must not be trivially small');
  for (const p of DOMAIN_PROVIDERS) {
    assert.ok(p.plugin, 'plugin id is required');
    assert.ok(p.provider, `${p.plugin}: provider name is required`);
    assert.ok(p.publisher, `${p.provider}: publisher is required`);
    assert.ok(p.publisher.endsWith('.mjs') || p.publisher.endsWith('.js'),
      `${p.provider}: publisher must be a real source path`);
    assert.ok(p.why && p.why.length > 40,
      `${p.provider}: needs a justification a reviewer can check, not a name`);
    assert.ok(Array.isArray(p.owners) && p.owners.includes(p.plugin),
      `${p.provider}: owners must include its own plugin, or it would flag the plugin's own surfaces`);
  }
});

test('every plugin id in the rule table exists in the catalogue', () => {
  const ids = new Set(loadPluginSurfaces(join(REPO_ROOT, 'fixtures', 'plugin-surfaces.json5')).map((p) => p.id));
  for (const p of DOMAIN_PROVIDERS) {
    assert.ok(ids.has(p.plugin), `${p.plugin} is not a plugin in fixtures/plugin-surfaces.json5`);
  }
});

test('every declared provider still resolves its publisher (the anti-decay check)', () => {
  const problems = verifyProviders(DOMAIN_PROVIDERS, REPO_ROOT);
  assert.deepEqual(problems, [], `rule table has drifted: ${JSON.stringify(problems)}`);
});

test('the out-of-scope roots are stated, not implied', () => {
  assert.ok(OUT_OF_SCOPE_ROOTS.includes('src/services'),
    'a stated limit is a limit; an implied one is a claim');
  for (const root of UI_SCAN_ROOTS) assert.ok(!root.includes('services'));
});

// ---------------------------------------------------------------------------
// 2. Masking must not corrupt structure
// ---------------------------------------------------------------------------
test('braces inside strings and comments do not shift brace pairing', () => {
  // The regression: a string holding a lone `{` used to unbalance pairing, so
  // the enclosing function appeared to end ~80 lines early and every guard
  // above that point became invisible.
  const src = [
    'function outer() {',
    "  var s = '{';",
    '  // a } brace in a comment',
    '  var t = "}{";',
    '  var v = 1;',
    '  return window.StarlinkDataService;',
    '}',
  ].join('\n');
  const masked = maskCode(src);
  const blocks = braceBlocks(src, masked.isCode);
  const fnStart = src.indexOf('{');
  const body = blocks.find((b) => b.start === fnStart);
  assert.ok(body, 'the function body is a block');
  assert.equal(src.slice(body.end, body.end + 1), '}', 'the body ends at its own brace');
  assert.equal(body.end, src.lastIndexOf('}'), 'not 80 lines early');
});

test('template interpolation, regex literals and escapes survive masking', () => {
  const src = [
    'function f() {',
    '  var a = `x${ { k: 1 }.k }y`;',
    '  var re = /[{]/g;',
    '  var q = "he said \\"{\\"";',
    '  return a + re.source + q;',
    '}',
  ].join('\n');
  const masked = maskCode(src);
  const blocks = braceBlocks(src, masked.isCode);
  const body = blocks.find((b) => b.start === src.indexOf('{'));
  assert.equal(body.end, src.lastIndexOf('}'), 'pairing survives every awkward literal');
  assert.ok(masked.text.includes('"he said'), 'strings stay readable in the text view');
  assert.ok(masked.code.includes('return a + re.source'), 'code survives in the code view');
});

test('a comment is blanked in BOTH views, a string only in the code view', () => {
  const masked = maskCode('var a = 1; // globalIsPluginEnabled(\'celestial\')\nvar b = "keep";');
  assert.ok(!masked.text.includes('globalIsPluginEnabled'),
    'a comment must not count as gate evidence');
  assert.ok(masked.text.includes('"keep"'),
    'a string must stay: gate evidence IS a string literal');
  assert.ok(!masked.code.includes('keep'), 'the code view blanks string contents');
});

// ---------------------------------------------------------------------------
// 3 + 4. Guard detection
// ---------------------------------------------------------------------------
/** Evaluate one file's guard verdict for a provider read. */
function verdictOf(body, plugin, needle) {
  const masked = maskCode(body);
  const regions = functionRegions(masked.code, body, masked.isCode);
  const blocks = braceBlocks(body, masked.isCode);
  const conds = blocks
    .map((b) => {
      const c = governingCondition(masked.code, b.start);
      return c ? { blockStart: b.start, start: c.start, end: c.end, text: masked.text.slice(c.start, c.end) } : null;
    })
    .filter(Boolean);
  const off = masked.text.indexOf(needle);
  return guardVerdict(blocks, conds, masked.code, masked.text, off, gateRefFor(plugin));
}

test('an inline `if (GATE && …provider)` guard is recognised', () => {
  const v = verdictOf(
    'function f() {\n  if (isCelestialPluginEnabled() && window.StarlinkDataService) {\n    render();\n  }\n}',
    'celestial', 'window.StarlinkDataService',
  );
  assert.equal(v.guarded, true);
});

test('the gate-clause idiom `if (!GATE) return null;` guards a read DEEP inside a nested block', () => {
  // The measured shape: the guard sits at the top of the function while the
  // read is inside a `try`. Scanning only the innermost block missed it.
  const v = verdictOf(
    'function f() {\n  if (!isWeatherPluginEnabled()) return null;\n  try {\n    try {\n      x = window.WeatherHazards;\n    } catch (e) {}\n  } catch (e) {}\n}',
    'weather', 'window.WeatherHazards',
  );
  assert.equal(v.guarded, true);
});

test('the gate\'s OWN availability check is not an ungoverned derivation', () => {
  const v = verdictOf(
    'function f() {\n  if (isCelestialPluginEnabled() && typeof window.StarlinkDataService) {\n    render();\n  }\n}',
    'celestial', 'window.StarlinkDataService',
  );
  assert.equal(v.guarded, true, 'the read sits inside the condition, not the body');
});

test('THE DEFECT: a sibling seam does not make an ungoverned read compliant', () => {
  // Exactly the shipped Starlink bug — one seam for weather, one for celestial,
  // a lunar read correctly guarded and the Starlink read not guarded at all,
  // inside one function that also computes an `isCelestialEnabled` flag.
  const v = verdictOf(
    [
      'function derive() {',
      '  var w = 1;',
      '  if (isWeatherPluginEnabled() && window.WeatherHazards) w = 2;',
      '  if (isCelestialPluginEnabled() && window.atComputeLunarPhase) w = 3;',
      '  if (typeof window.StarlinkDataService) w = 4;',
      '  return { isCelestialEnabled: isCelestialPluginEnabled(), w: w };',
      '}',
    ].join('\n'),
    'celestial', 'window.StarlinkDataService',
  );
  assert.equal(v.guarded, false, 'the Starlink read is not under the celestial gate');
});

test('an `else` block is the ABSENCE of a guard', () => {
  const v = verdictOf(
    'function f() {\n  if (isCelestialPluginEnabled()) {\n    a();\n  } else {\n    b(window.StarlinkDataService);\n  }\n}',
    'celestial', 'window.StarlinkDataService',
  );
  assert.equal(v.guarded, false);
});

test('a seam\'s own DEFINITION is not a consultation of it', () => {
  // With only the definition present, the file must read as never asking.
  const rows = scan({
    'src/Surface.mjs': [
      'function isCelestialPluginEnabled() {',
      "  return window.globalIsPluginEnabled('celestial');",
      '}',
      'function render() { return window.StarlinkDataService; }',
    ].join('\n'),
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, 'ungated-file',
    'defining the seam must not make the file look compliant');
});

test('a file that DOES consult the gate is reported per site, not per file', () => {
  const rows = scan({
    'src/Surface.mjs': [
      'function good() {',
      '  if (isCelestialPluginEnabled()) return window.StarlinkDataService;',
      '}',
      'function bad() { return window.StarlinkDataService; }',
    ].join('\n'),
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, 'ungated-site');
  assert.equal(rows[0].sites.length, 1);
  assert.equal(rows[0].sites[0].region, 'bad');
});

// ---------------------------------------------------------------------------
// 5. Exemptions
// ---------------------------------------------------------------------------
test('a plugin\'s OWN surface is exempt, and a sibling plugin may be co-owner', () => {
  const providers = [{ plugin: 'celestial', owners: ['celestial', 'lunar'], provider: 'StarlinkDataService', publisher: 'x.mjs', why: 'test' }];
  const owners = new Map([
    ['src/panels/CelestialOutlookPanel.mjs', 'celestial'],
    ['src/views/widgets/LunarPhaseWidget.mjs', 'lunar'],
    ['src/views/widgets/InsightsWidget.mjs', 'insights'],
  ]);
  const rows = scan({
    'src/panels/CelestialOutlookPanel.mjs': 'window.StarlinkDataService;',
    'src/views/widgets/LunarPhaseWidget.mjs': 'window.StarlinkDataService;',
    'src/views/widgets/InsightsWidget.mjs': 'window.StarlinkDataService;',
  }, { owners, providers });
  assert.equal(rows.length, 1, 'only the foreign surface is reported');
  assert.equal(rows[0].file, 'src/views/widgets/InsightsWidget.mjs');
});

test('an import specifier is a dependency, not a rendered derivation', () => {
  const rows = scan({
    'src/Surface.mjs': [
      "import { _pitchScoreFor } from '/js/widgets/insightsPitchScoring.mjs';",
      'export const x = 1;',
    ].join('\n'),
  }, { providers: [{ plugin: 'pitch', owners: ['pitch'], provider: 'insightsPitchScoring', kind: 'module', publisher: 'x.mjs', why: 'test' }] });
  assert.equal(rows.length, 0, 'declaring the import is not deriving from the plugin');
});

test('multi-line import spans are recognised', () => {
  const masked = maskCode("import {\n  a,\n  b,\n} from '/js/widgets/insightsPitchScoring.mjs';\nvar x = 1;");
  const spans = importSpans(masked.text);
  assert.equal(spans.length, 1);
  assert.ok(masked.text.slice(spans[0][0], spans[0][1]).includes('insightsPitchScoring'));
});

test('the provider\'s own publisher is exempt from flagging itself', () => {
  const rows = scan({
    'src/route-ui-helpers.mjs': 'window.RouteUiHelpers = {}; function c() { return RouteUiHelpers; }',
  }, { providers: [{ plugin: 'map', owners: ['map'], provider: 'RouteUiHelpers', publisher: 'src/route-ui-helpers.mjs', why: 'test' }] });
  assert.equal(rows.length, 0);
});

test('test files are never gated', () => {
  const rows = scan({ 'src/Surface.tests.mjs': 'window.StarlinkDataService;' });
  assert.equal(rows.length, 0);
});

// ---------------------------------------------------------------------------
// 6. Floors — and an injection seam exercised by a fault
// ---------------------------------------------------------------------------
test('floors fail when the scan visits nothing', () => {
  const problems = checkFloors({
    rows: [{ file: 'a', plugin: 'b', kind: 'ungated-file', providers: ['p'], sites: [] }],
    providers: PROVIDERS, scanned: 0, providerProblems: [], owners: 50,
    consumption: { StarlinkDataService: ['a'] },
  });
  assert.ok(problems.some((p) => /scan visited only 0/.test(p)), JSON.stringify(problems));
});

test('floors fail when the owner map has collapsed', () => {
  const problems = checkFloors({
    rows: [{ file: 'a', plugin: 'b', kind: 'ungated-file', providers: ['p'], sites: [] }],
    providers: PROVIDERS, scanned: 500, providerProblems: [], owners: 0,
    consumption: { StarlinkDataService: ['a'] },
  });
  assert.ok(problems.some((p) => /owner map has collapsed/.test(p)), JSON.stringify(problems));
});

test('floors fail when a provider is referenced by nothing (the table went stale)', () => {
  const problems = checkFloors({
    rows: [{ file: 'a', plugin: 'b', kind: 'ungated-file', providers: ['StarlinkDataService'], sites: [] }],
    providers: PROVIDERS, scanned: 500, providerProblems: [], owners: 50,
    consumption: { StarlinkDataService: [] },
  });
  assert.ok(problems.some((p) => /stopped matching the tree/.test(p)), JSON.stringify(problems));
});

test('floors fail when a provider publisher no longer publishes it', () => {
  const problems = checkFloors({
    rows: [{ file: 'a', plugin: 'b', kind: 'ungated-file', providers: ['StarlinkDataService'], sites: [] }],
    providers: PROVIDERS, scanned: 500, owners: 50,
    consumption: { StarlinkDataService: ['a'] },
    providerProblems: [{ plugin: 'celestial', provider: 'StarlinkDataService', reason: 'publisher missing', publisher: 'x.mjs' }],
  });
  assert.ok(problems.some((p) => /publisher missing/.test(p)), JSON.stringify(problems));
});

test('floors fail when NOTHING is reported (a detector that stopped reporting)', () => {
  const problems = checkFloors({
    rows: [], providers: PROVIDERS, scanned: 500, providerProblems: [], owners: 50,
    consumption: { StarlinkDataService: ['a'] },
  });
  assert.ok(problems.some((p) => /indistinguishable from a clean tree/.test(p)), JSON.stringify(problems));
});

test('the floors are INJECTABLE — a deliberate low floor is honoured (no unfalsifiable check)', () => {
  const args = {
    rows: [], providers: PROVIDERS, scanned: 0, providerProblems: [], owners: 0,
    consumption: { StarlinkDataService: [] },
  };
  assert.ok(checkFloors(args).length >= 4, 'the real floors fire');
  assert.deepEqual(
    checkFloors({ ...args, floors: { minScanned: 0, minOwners: 0, minConsumers: 0, minFindings: 0 } }),
    [],
    'a lowered floor must actually lower the check, or it is not a floor',
  );
});

test('verifyProviders detects a publisher that stopped publishing (exercised by a fault)', () => {
  // The positive case MUST fire first, or the negative case below proves nothing.
  const dir = mkdtempSync(join(tmpdir(), 'plugin-prov-'));
  try {
    mkdirSync(join(dir, 'src'), { recursive: true });
    writeFileSync(join(dir, 'src/pub.mjs'), 'window.StarlinkDataService = {};');
    const providers = [{ plugin: 'celestial', provider: 'StarlinkDataService', publisher: 'src/pub.mjs', why: 't' }];
    assert.deepEqual(verifyProviders(providers, dir), [], 'precondition: a real publisher verifies clean');
    writeFileSync(join(dir, 'src/pub.mjs'), 'window.Renamed = {};');
    const problems = verifyProviders(providers, dir);
    assert.equal(problems.length, 1, 'a renamed publisher is a finding, not a silent zero');
    assert.match(problems[0].reason, /no longer publishes/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// 7. Gate behaviour
// ---------------------------------------------------------------------------
test('growth gate fails on a new offender and on a known one gaining a provider', () => {
  const baseline = {
    entries: [{ file: 'src/known.mjs', plugin: 'celestial', kind: 'ungated-file', providers: ['StarlinkDataService'] }],
  };
  const violations = runGrowthGate([
    { file: 'src/known.mjs', plugin: 'celestial', kind: 'ungated-file', providers: ['StarlinkDataService', 'atComputeLunarPhase'], sites: [] },
    { file: 'src/fresh.mjs', plugin: 'celestial', kind: 'ungated-site', providers: ['StarlinkDataService'], sites: [] },
  ], baseline);
  const byFile = Object.fromEntries(violations.map((v) => [v.file, v.providers]));
  assert.deepEqual(byFile['src/known.mjs'], ['atComputeLunarPhase'], 'a widened provider is a violation');
  assert.ok(byFile['src/fresh.mjs'], 'a brand-new offender is a violation');
});

test('growth gate passes when a finding is MIGRATED away', () => {
  // Paying debt down must never fail the build.
  assert.equal(runGrowthGate([], {
    entries: [{ file: 'src/gone.mjs', plugin: 'celestial', kind: 'ungated-file', providers: ['StarlinkDataService'] }],
  }).length, 0);
});

test('growth gate passes when the baseline still describes reality', () => {
  const rows = [{ file: 'src/a.mjs', plugin: 'celestial', kind: 'ungated-file', providers: ['StarlinkDataService'], sites: [] }];
  assert.equal(runGrowthGate(rows, {
    entries: [{ file: 'src/a.mjs', plugin: 'celestial', kind: 'ungated-file', providers: ['StarlinkDataService'] }],
  }).length, 0);
});

test('strict gate lists every offender', () => {
  const rows = [
    { file: 'a', plugin: 'celestial', kind: 'ungated-file', providers: ['x'], sites: [] },
    { file: 'b', plugin: 'celestial', kind: 'ungated-site', providers: ['x'], sites: [] },
  ];
  assert.equal(runStrictGate(rows).length, 2);
});

// ---------------------------------------------------------------------------
// 8. THE REGRESSION THAT MATTERS: it must see the real tree, and see the fix
// ---------------------------------------------------------------------------
test('on the REAL repo the audit is not vacuous', () => {
  const { owner } = resolveOwnerMap(REPO_ROOT);
  const { findings, scanned, consumption } = collectDomainUse({ root: REPO_ROOT, owners: owner });
  const rows = listFindings(findings);
  assert.ok(scanned > 100, `the scan must visit real surfaces, saw ${scanned}`);
  assert.ok(owner.size >= 20, `the catalogue must still resolve owners, saw ${owner.size}`);
  assert.ok(rows.length > 0, 'the real tree carries known ungated derivations — a walk bug would report clean forever');
  for (const p of DOMAIN_PROVIDERS) {
    assert.ok((consumption[p.provider] || []).length > 0, `${p.provider} is consumed nowhere — the table has gone stale`);
  }
});

test('THE FIXED DEFECT READS AS CLEAN: InsightsWidget\'s Starlink + lunar reads are gated', () => {
  // The precondition that the detector is aimed at the right thing. The Starlink
  // advisory shipped ungated; it is gated now, and a detector that cannot tell
  // the two apart is not measuring this at all. Its remaining weather finding is
  // real debt and is baselined, so only the celestial rows are asserted here.
  const { owner } = resolveOwnerMap(REPO_ROOT);
  const { findings } = collectDomainUse({ root: REPO_ROOT, owners: owner });
  const rows = listFindings(findings).filter((r) => r.file === 'src/views/widgets/InsightsWidget.mjs');
  assert.ok(!rows.some((r) => r.plugin === 'celestial'),
    `the celestial Starlink/lunar reads are gated; got ${JSON.stringify(rows.filter((r) => r.plugin === 'celestial'))}`);
});

test('the source of the fixed defect still carries the gate it is credited with', () => {
  // Guard against "the finding disappeared because the seam stopped being read",
  // which would make the test above pass for the wrong reason.
  //
  // The predicate is now the SHARED owner (js/plugin-enabled.mjs) rather than a
  // private copy, so this pins both halves: that the call is the owner's, and
  // that the owner is actually imported. A regex over the call alone would be
  // satisfied by a file that calls `isPluginEnabled` with nothing behind it.
  const src = fs.readFileSync(join(REPO_ROOT, 'src/views/widgets/InsightsWidget.mjs'), 'utf8');
  assert.ok(/isPluginEnabled\('celestial'\)\s*&&[\s\S]{0,120}window\.StarlinkDataService/.test(src),
    'the Starlink block must still be gated on the celestial plugin');
  assert.ok(/^import\s+\{\s*isPluginEnabled\s*\}\s+from\s+'\/js\/plugin-enabled\.mjs';/m.test(src),
    'the predicate must come from the shared owner, not a local definition');
});

test('the migrated widgets carry NO private plugin-enabled copy (the consolidation holds)', () => {
  // Seven byte-identical copies of one nine-line predicate is seven places to
  // forget to ask — which is how the Starlink advisory shipped ungated. The
  // shared owner exists so that cannot recur silently.
  const owners = [
    'src/views/widgets/InsightsWidget.mjs',
    'src/views/widgets/InsightsFullWidget.mjs',
    'src/views/widgets/PitchWidget.mjs',
    'src/views/widgets/PitchFullWidget.mjs',
  ];
  for (const rel of owners) {
    const src = fs.readFileSync(join(REPO_ROOT, rel), 'utf8');
    assert.ok(
      !/function\s+_?is(?:Weather|Celestial|Pitch|Activities)PluginEnabled\s*\(/.test(src)
        && !/function\s+_isCelestialEnabled\s*\(/.test(src),
      `${rel} still defines a private plugin-enabled predicate`,
    );
    assert.ok(!/getItem\('plugin_(?:weather|celestial|pitch)'\)/.test(src),
      `${rel} still reads a plugin_<id> key directly instead of asking the owner`);
  }
});

test('the shared owner preserves the fail-open semantics the copies had', () => {
  // Fail-open is a user-visible decision (a fresh account still sees content),
  // not an accident: an UNSET key must mean "on", not "off".
  //
  // Read through the code masker, and anchored WITHOUT the `m` flag. Both
  // matter, and both were measured: the module's own doc comment names
  // `globalIsPluginEnabled` and `plugin_<id>` (so a raw indexOf found the
  // prose, not the code), and with `m` the regex `return true;\s*}\s*$` matched
  // the INNER `return true` of `if (val === 'true')`. Both made this test pass
  // against a mutated owner.
  const abs = join(REPO_ROOT, 'js', 'plugin-enabled.mjs');
  assert.ok(fs.existsSync(abs), 'the shared owner exists');
  const code = maskCode(fs.readFileSync(abs, 'utf8')).text;
  assert.ok(/if\s*\(\s*val === 'false'\s*\)\s*return false;/.test(code), 'explicit false is honoured');
  assert.ok(/if\s*\(\s*val === 'true'\s*\)\s*return true;/.test(code), 'explicit true is honoured');
  const tail = code.replace(/\s+$/, '');
  assert.ok(/\breturn true;\s*\}$/.test(tail),
    'anything else falls through to enabled — the LAST statement must be return true');
  assert.ok(
    code.indexOf('globalIsPluginEnabled') < code.indexOf("getItem('plugin_'"),
    'the shared effective gate is consulted BEFORE the persisted key — the degraded fallback must never win',
  );
});

test('the region scanner names the enclosing function of an offset', () => {
  const src = 'function outer() {\n  function inner() {\n    return 1;\n  }\n  return inner();\n}';
  const masked = maskCode(src);
  const regions = functionRegions(masked.code, src, masked.isCode);
  assert.equal(innermostRegion(regions, src.indexOf('return 1;')).name, 'inner');
  assert.equal(innermostRegion(regions, src.indexOf('return inner();')).name, 'outer');
});