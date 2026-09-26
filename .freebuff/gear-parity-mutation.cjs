#!/usr/bin/env node
'use strict';
/**
 * .freebuff/gear-parity-mutation.cjs — scratch mutation proof (do not ship).
 *
 * The gate claims: a surface that names an item — or fills a layer — the
 * engine does not recommend for its OWN input fails. Prove it by un-fixing the
 * panel: restore the pre-scope catalog suggestion in `_resolveCell`
 * (`if (scopeAdmits && …)` → `if (…)`), which let an optional matrix column
 * refill itself with a purchase chip. With the mutant, the sweep must report
 * findings; with the real panel, zero.
 */
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const REAL = path.join(ROOT, 'src', 'panels', 'GearOptimizerPanel.mjs');
const MUTANT_NAME = '.__gear-parity-mutant.mjs';
const MUTANT = path.join(ROOT, 'src', 'panels', MUTANT_NAME);

const GATE = "if (scopeAdmits && (_mode === 'recommended' || _mode === 'ultralight')) {";
const OPEN = "if (_mode === 'recommended' || _mode === 'ultralight') {";

(async () => {
  const audit = await import(pathToFileURL(path.join(ROOT, 'scripts', 'audit-gear-parity.mjs')).href);
  const { GearKit: GK } = await import(pathToFileURL(path.join(ROOT, 'src', 'services', 'GearKit.mjs')).href);
  const { GearTaxonomy } = await import(pathToFileURL(path.join(ROOT, 'src', 'services', 'GearTaxonomy.mjs')).href);
  const H = audit.loadPanelHarness();

  // A matrix category (the requirement-scope half covers Clothing, Companion,
  // Sleep — kit cards are a system projection, see the audit header).
  const cat = GearTaxonomy.ORDER.filter((c) => /Clothing/.test(c))[0];
  const scenarios = [];
  for (const shape of audit.SHAPES) {
    for (const wx of audit.WEATHERS) {
      for (const temp of audit.TEMPS) scenarios.push({ cat, shape, temp, weather: wx, mode: 'recommended' });
      for (const temp of audit.ULTRALIGHT_TEMPS) scenarios.push({ cat, shape, temp, weather: wx, mode: 'ultralight' });
    }
  }

  const sweep = (panelFile) => {
    const findings = [];
    for (const s of scenarios) {
      const band = GK.bandForTemp(s.temp);
      // LIKE FOR LIKE, mirroring the gate: a severity pick hands the catalog
      // the structured forecast while the ladder keeps the resolved token.
      const catalogInput = s.weather.structured
        ? { rainPercent: s.weather.rainPercent, windKmh: s.weather.windKmh }
        : s.weather.key;
      const ladderToken = GK.normWeather(catalogInput);
      const plan = GK.strategyPlan(s.mode, {
        tempKey: band, activity: 'hiking', shape: s.shape, weather: catalogInput,
      });
      const planNames = ((plan.categories[cat] || {}).suggestions || []).map((e) => e.name);
      const spec = GK.requiredLayersForMode(cat, band, ladderToken, s.mode, s.shape);
      const chips = audit.panelChipsFor(H, s, panelFile);
      for (const c of chips) {
        const reasons = [];
        if (planNames.indexOf(c.name) === -1) reasons.push('name not in plan');
        if (!audit.layerAdmitted(spec, c.layer)) reasons.push('layer not required');
        if (reasons.length) findings.push(s.shape + ' · ' + s.temp + '°C · ' + s.weather.key + ' · ' + s.mode
          + ' → ' + c.name + ' [' + c.layer + '] (' + reasons.join('; ') + ')');
      }
    }
    return findings;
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
  console.log('real panel: ' + clean.length + ' / ' + scenarios.length + ' scenarios with a finding');
  for (const f of clean.slice(0, 5)) console.log('   · ' + f);
  console.log('scope gate removed: ' + mutant.length + ' / ' + scenarios.length + ' scenarios with a finding');
  for (const f of mutant.slice(0, 5)) console.log('   · ' + f);
  console.log('mutant removed: ' + !fs.existsSync(MUTANT));
  const decisive = clean.length === 0 && mutant.length > 0;
  console.log(decisive
    ? '\n✓ the gate catches the regression: clean=0, mutant=' + mutant.length
    : '\n✗ NOT decisive: clean=' + clean.length + ', mutant=' + mutant.length);
  process.exit(decisive ? 0 : 1);
})().catch((err) => { console.error(err); process.exit(1); });
