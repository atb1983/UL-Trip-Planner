#!/usr/bin/env node
'use strict';

/**
 * audit-map-overlay-ownership.tests.js — self-test for the overlay gate.
 * ======================================================================
 *
 * The gate is only worth having if it FAILS on the things it claims to catch,
 * so this suite drives the detectors with synthetic sources (a new shared-map
 * member, a new map-attached module holder, a re-inlined key list, a registry
 * row that is incomplete) and only then asserts the real repo is clean.
 *
 * Run:    node scripts/audit-map-overlay-ownership.tests.js
 */

const path = require('path');

const ROOT = path.join(__dirname, '..');

// ─── SimpleTester (repo convention) ───────────────────────────────────────
class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach((f) => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

(async () => {
  // The gate is ESM; load it without forcing the whole suite to be ESM.
  const audit = await import(path.join(__dirname, 'audit-map-overlay-ownership.mjs'));
  const registry = await import(path.join(ROOT, 'js', 'components', 'map-leaflet', 'overlay-ownership.mjs'));
  const fs = require('fs');

  const tester = new SimpleTester();

  await tester.group('registry is well-formed (unique keys, owner + kind + policy on every row)', (t) => {
    const entries = registry.SHARED_MAP_LAYER_OWNERSHIP;
    t.assert(Array.isArray(entries) && entries.length > 0, 'registry is a non-empty array');
    t.assert(audit.registryProblems(entries).length === 0,
      'no well-formedness problems: ' + audit.registryProblems(entries).join(' | '));
    const keys = entries.map((e) => e.key);
    t.assert(new Set(keys).size === keys.length, 'keys are unique');
    t.assert(keys.every((k) => /^_[A-Za-z0-9_]+$/.test(k)), 'every key is a member-style name');
    // The policies this seam implements must each be represented, or the
    // derived teardowns would silently become no-ops.
    for (const policy of ['route', 'open']) {
      t.assert(entries.some((e) => e.reset === policy), `registry declares at least one '${policy}' member`);
    }
    t.assert(entries.some((e) => e.reset === 'preference'),
      "at least one 'preference' member is documented (the deliberate inheritance)");
  });

  await tester.group('MEMBER rule: a new shared-map member with no registry row is caught', (t) => {
    const found = audit.scanInstanceMembers('mi._brandNewOverlay = L.layerGroup();\nmapInstance._anotherOne = 1;\n');
    t.assert(found.length === 2, 'both assignments found (got ' + found.length + ')');
    const registeredKeys = new Set(registry.SHARED_MAP_LAYER_OWNERSHIP.map((e) => e.key));
    t.assert(found.every((f) => !registeredKeys.has(f.name)),
      'synthetic members are NOT registered, so the gate would report them');
    // Comment prose must not be mistaken for a write, or docs about a member
    // would fail the gate.
    const commented = audit.scanInstanceMembers('// the old code did mi._mpRoute = null here\n/* mi._mpWpGroup = null */\nmi._mpRoute = null;\n');
    t.assert(commented.length === 1 && commented[0].name === '_mpRoute',
      'a member named only in comments is ignored (got ' + JSON.stringify(commented) + ')');
    // Private per-panel maps are a different instance and must stay out.
    const priv = audit.scanInstanceMembers('_mapInstance._qmpPendingMarker = L.marker([0,0]);\n');
    t.assert(priv.length === 0, 'QuickMapPanel-like private maps are not flagged as shared members');
  });

  await tester.group('HOLDER rule: a map-attached module holder with no registry row is caught', (t) => {
    const holders = audit.scanModuleHolders('var _someGroup = null;\n_someGroup = window.L.layerGroup().addTo(map);\n');
    t.assert(holders.length === 1 && holders[0] === '_someGroup',
      'map-attached module holder detected (got ' + JSON.stringify(holders) + ')');
    const unrelated = audit.scanModuleHolders('var _cachePromise = null;\nvar _adapter = null;\n');
    t.assert(unrelated.length === 0, 'non-layer module state is not flagged');
  });

  await tester.group('TEARDOWN rule: the seam derives its keys and wires every clearer', (t) => {
    const seam = fs.readFileSync(path.join(ROOT, 'js', 'components', 'map-leaflet', 'overlays.mjs'), 'utf8');
    t.assert(/var ROUTE_OVERLAY_KEYS = layerKeysFor\('route'\);/.test(seam),
      "clearRouteOverlays' key list is DERIVED from the registry, not hand-written");
    t.assert(/export function clearConsumerOverlays\(/.test(seam),
      'the open-time reset exists');
    for (const e of registry.SHARED_MAP_LAYER_OWNERSHIP.filter((x) => x.clearer)) {
      t.assert(new RegExp('function ' + e.clearer + '\\(').test(seam),
        `${e.clearer}() is defined in the seam (clearer for ${e.key})`);
    }
    t.assert(/clearGpsTrail: clearGpsTrail/.test(seam) && /clearSightLines: clearSightLines/.test(seam),
      'both module-owned clearers are reachable through the OPEN_CLEARERS table');
    t.assert(/handlersForReset\('route'\)/.test(seam),
      'registered map handlers are detached by the teardown');
    // The clearers must accept the map they are told to clear, so the reset is
    // not secretly bound to the global instance.
    t.assert(/export function clearGpsTrail\(map\)/.test(seam) && /export function clearSightLines\(map\)/.test(seam),
      'module-owned clearers take the map they clear');
  });

  await tester.group('OPENER rule: the map opener calls the open-time reset', (t) => {
    const opener = fs.readFileSync(path.join(ROOT, 'src', 'components', 'MapView.html'), 'utf8');
    t.assert(/clearConsumerOverlays\(mapInstance\)/.test(opener),
      'MapView calls the open-time reset before rendering the new mode');
    t.assert(/clearMarkersAndRoute\(\);\n[\s\S]{0,1800}?clearConsumerOverlays\(mapInstance\)/.test(opener),
      'the reset runs after the opener own teardown, in the same open path');
    // The opener's own tool output must be registered members, not bare layers.
    t.assert(/mapInstance\._mvMeasureGroup = L\.layerGroup\(\)/.test(opener)
      && /mapInstance\._mvLocateGroup = L\.layerGroup\(\)/.test(opener)
      && /mapInstance\._mvDraftGroup = L\.layerGroup\(\)/.test(opener)
      && /mapInstance\._tdResetOwnLayers = _resetOwnToolLayers;/.test(opener),
      'measurement / locate / draft layers live in registered groups with a registered reset hook');
  });

  await tester.group('the REAL repo is clean (every member declared, every reset wired)', (t) => {
    const violations = audit.findViolations();
    t.assert(violations.length === 0,
      'no ownership violations: ' + violations.map((v) => `[${v.rule}] ${v.detail}`).join(' | '));
  });

  const ok = tester.report();
  process.exit(ok ? 0 : 1);
})().catch((err) => {
  console.error('audit-map-overlay-ownership.tests.js crashed:', err);
  process.exit(2);
});
