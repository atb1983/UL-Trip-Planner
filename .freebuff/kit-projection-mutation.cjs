#!/usr/bin/env node
'use strict';
/**
 * .freebuff/kit-projection-mutation.cjs — scratch mutation proof (do not ship).
 *
 * The kit half claims: a kit chip must be a pair `selectStrategyItems` picks
 * for this input — and that this is NOT the name-half in disguise. Prove it by
 * un-fixing the panel: `_kitLayerPicks` filters its catalog suggestions
 * through the engine's strategy projection (`selectStrategyItems`); with that
 * filter removed the panel renders EVERY entry the plan names, so:
 *
 *   clean   → 0 kit findings, 0 name findings
 *   mutant  → >0 kit findings, 0 name findings   ← the new half is what sees it
 */
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const REAL = path.join(ROOT, 'src', 'panels', 'GearOptimizerPanel.mjs');
const MUTANT_NAME = '.__kit-projection-mutant.mjs';
const MUTANT = path.join(ROOT, 'src', 'panels', MUTANT_NAME);

const GATE = "if (_mode !== 'manual' && GK && typeof GK.selectStrategyItems === 'function') {";
const OPEN = 'if (false) {';

(async () => {
  const audit = await import(pathToFileURL(path.join(ROOT, 'scripts', 'audit-gear-parity.mjs')).href);
  const { GearKit: GK } = await import(pathToFileURL(path.join(ROOT, 'src', 'services', 'GearKit.mjs')).href);
  const { GearTaxonomy } = await import(pathToFileURL(path.join(ROOT, 'src', 'services', 'GearTaxonomy.mjs')).href);
  const H = audit.loadPanelHarness();

  const kitCats = GearTaxonomy.ORDER.filter((c) => GK.isKit(c));
  const scenarios = [];
  for (const cat of kitCats) {
    for (const shape of audit.SHAPES) {
      for (const wx of audit.WEATHERS) {
        for (const temp of audit.TEMPS) scenarios.push({ cat, shape, temp, weather: wx, mode: 'recommended' });
        for (const temp of audit.ULTRALIGHT_TEMPS) scenarios.push({ cat, shape, temp, weather: wx, mode: 'ultralight' });
      }
    }
  }

  // Mirrors the sweep: the catalog gets the structured input for a severity
  // pick, the ladder keeps the token (the ladder half is not under test here).
  const planFor = (s) => GK.strategyPlan(s.mode, {
    tempKey: GK.bandForTemp(s.temp), activity: 'hiking', shape: s.shape,
    weather: s.weather.structured
      ? { rainPercent: s.weather.rainPercent, windKmh: s.weather.windKmh }
      : s.weather.key,
  });

  const sweep = (panelFile) => {
    let kit = 0;
    let name = 0;
    const kitSamples = [];
    for (const s of scenarios) {
      const plan = planFor(s);
      const pairs = audit.kitProjectionFor(GK, plan, s.cat);
      const planNames = (((plan.categories || {})[s.cat] || {}).suggestions || []).map((e) => e.name);
      const chips = audit.panelChipsFor(H, s, panelFile);
      for (const c of chips) {
        const label = s.cat + ' · ' + s.shape + ' · ' + s.temp + '°C · ' + s.weather.key + ' · ' + s.mode
          + ' → ' + c.name + ' [' + c.layer + ']';
        if (planNames.indexOf(c.name) === -1) name++;
        if (!pairs.has(c.name + '\u0000' + c.layer)) { kit++; if (kitSamples.length < 5) kitSamples.push(label); }
      }
    }
    return { kit, name, kitSamples };
  };

  let clean = null;
  let mutant = null;
  let failure = null;
  try {
    clean = sweep('GearOptimizerPanel.mjs');
    const src = fs.readFileSync(REAL, 'utf8');
    if (src.indexOf(GATE) === -1) throw new Error('mutation anchor not found: ' + GATE);
    fs.writeFileSync(MUTANT, src.replace(GATE, OPEN));
    mutant = sweep(MUTANT_NAME);
  } catch (err) {
    failure = err;
  } finally {
    if (fs.existsSync(MUTANT)) fs.unlinkSync(MUTANT);
  }

  if (failure) { console.error(failure); process.exit(1); }
  console.log('kit scenarios: ' + scenarios.length + ' (4 kit categories × shapes × weathers × bands × modes)');
  console.log('real panel      — kit findings: ' + clean.kit + ', name findings: ' + clean.name);
  console.log('projection off  — kit findings: ' + mutant.kit + ', name findings: ' + mutant.name);
  for (const s of mutant.kitSamples) console.log('   · ' + s);
  console.log('mutant removed: ' + !fs.existsSync(MUTANT));
  const decisive = clean.kit === 0 && mutant.kit > 0 && mutant.name === 0;
  console.log(decisive
    ? '\n✓ the kit half catches what the name-half cannot: clean kit=0, mutant kit=' + mutant.kit + ' with mutant name=0'
    : '\n✗ NOT decisive: clean kit=' + clean.kit + ', mutant kit=' + mutant.kit + ', mutant name=' + mutant.name);
  process.exit(decisive ? 0 : 1);
})().catch((err) => { console.error(err); process.exit(1); });
