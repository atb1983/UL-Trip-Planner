#!/usr/bin/env node
'use strict';
// .freebuff/gop-severity-probe.cjs — scratch: what does each simulator weather key answer?
const path = require('path');
const { pathToFileURL } = require('url');
const ROOT = path.join(__dirname, '..');

(async () => {
  const audit = await import(pathToFileURL(path.join(ROOT, 'scripts', 'audit-gear-parity.mjs')).href);
  const { GearKit: GK } = await import(pathToFileURL(path.join(ROOT, 'src', 'services', 'GearKit.mjs')).href);
  const H = audit.loadPanelHarness();
  const cat = 'Clothing';
  for (const key of ['clear', 'rain', 'downpour', 'wind', 'gale', 'snow', 'storm']) {
    const scenario = { cat, shape: 'day', temp: 7, weather: { key: key }, mode: 'recommended' };
    const chips = audit.panelChipsFor(H, scenario);
    const shell = chips.filter((c) => c.layer === 'shell').map((c) => c.name);
    const spec = GK.requiredLayersForMode(cat, GK.bandForTemp(7),
      GK.normWeather(audit.RAW_BY_KEY ? audit.RAW_BY_KEY[key] : key), 'recommended', 'day');
    console.log(key.padEnd(9),
      '| shell chip:', JSON.stringify(shell).padEnd(34),
      '| token:', GK.normWeather({ clear: 'clear', rain: 'rain', downpour: { rainPercent: 65 }, wind: 'wind', gale: { windKmh: 45 }, snow: 'snow', storm: { rainPercent: 65, windKmh: 45 } }[key]).padEnd(6),
      '| lanes:', chips.length);
    void spec;
  }
  // The ladder must not move between a token and its severity sibling.
  for (const pair of [['rain', { rainPercent: 65 }], ['wind', { windKmh: 45 }]]) {
    const a = GK.requiredLayersForMode(cat, GK.bandForTemp(7), pair[0], 'recommended', 'day');
    const b = GK.requiredLayersForMode(cat, GK.bandForTemp(7), pair[1], 'recommended', 'day');
    console.log('ladder', pair[0], '=== severity sibling:', JSON.stringify(a.req) === JSON.stringify(b.req));
  }
})().catch((e) => { console.error(e); process.exit(1); });
