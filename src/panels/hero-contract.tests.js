#!/usr/bin/env node
'use strict';

const fs = require('fs');
const assert = require('assert');

const cases = [
  ['FavouritesPanel.mjs', 'panel-hero-tint--pink'],
  ['DiscoveryPanel.mjs', 'panel-hero-tint--orange'],
  ['CelestialOutlookPanel.mjs', 'panel-hero-tint--violet'],
  ['LunarForecastPanel.mjs', 'panel-hero-tint--indigo'],
  ['SkytimePanel.mjs', 'panel-hero-tint--amber'],
  ['CrewPanel.mjs', 'panel-hero-tint--navy'],
  ['StatsPanel.mjs', 'panel-hero-tint--purple'],
  ['AchievementsPanel.mjs', 'panel-hero-tint--yellow'],
  ['GearClosetPanel.mjs', 'panel-hero-tint--red'],
  ['GearOptimizerPanel.mjs', 'panel-hero-tint--red'],
  ['HistoryPanel.mjs', 'panel-hero-tint--slate'],
  ['MapPanel.mjs', 'panel-hero-tint--emerald'],
  ['SavedRoutesPanel.mjs', 'panel-hero-tint--emerald'],
  ['WidgetPanel.mjs', 'panel-hero-tint--slate'],
];

for (const [file, tint] of cases) {
  const source = fs.readFileSync(`${__dirname}/${file}`, 'utf8');
  assert.ok(source.includes(tint), `${file}: canonical tint is present`);
}

const favourites = fs.readFileSync(`${__dirname}/FavouritesPanel.mjs`, 'utf8');
assert.ok(
  /_buildHeroHeader\(places, headerActionsHtml, overflowHtml\)/.test(favourites),
  'Favourites: full-panel actions + overflow are passed into the hero header'
);
assert.ok(
  /function _buildHeroHeader[\s\S]*_buildHero\(places, actionsHtml, overflowHtml\)/.test(favourites),
  'Favourites: hero header delegates full-panel actions + overflow to the hero'
);
assert.ok(
  /panel-condensed panel-hero-tint--pink/.test(favourites),
  'Favourites: condensed card carries the same pink tint as the full hero'
);

const discovery = fs.readFileSync(`${__dirname}/DiscoveryPanel.mjs`, 'utf8');
assert.ok(
  /_buildHeroBanner\(places, belowStatsActions, overflowHtml\)/.test(discovery),
  'Discovery: full-panel actions + overflow are passed into the hero'
);
assert.ok(
  /_buildHeroBanner[\s\S]*\(actionsHtml \|\| ''\)[\s\S]*disc-hero-home/.test(discovery),
  'Discovery: actions row renders inside the hero body (before the home pill, below the stats)'
);
assert.ok(
  /disc-condensed-hero panel-hero-tinted panel-hero-tint--orange/.test(discovery),
  'Discovery: condensed hero carries the same orange tint as the full hero'
);

const history = fs.readFileSync(`${__dirname}/HistoryPanel.mjs`, 'utf8');
assert.ok(
  /hist-hero-right[\s\S]*hist-overflow-wrap/.test(history),
  'History: overflow control remains in the hero action zone'
);
assert.ok(
  /sheet-condensed"><div class="panel-condensed panel-hero-tint--slate">/.test(history),
  'History: condensed view is wrapped in the tinted condensed card'
);
assert.ok(
  /panel-condensed-header/.test(history),
  'History: condensed card renders the shared hero header'
);

const celestial = fs.readFileSync(`${__dirname}/CelestialOutlookPanel.mjs`, 'utf8');
assert.ok(
  /panel-condensed panel-hero-tint--violet/.test(celestial),
  'Celestial: condensed card carries the same violet tint as the full hero'
);

const gop = fs.readFileSync(`${__dirname}/GearOptimizerPanel.mjs`, 'utf8');
assert.ok(
  /gop-cond-head panel-hero-tinted panel-hero-tint--red/.test(gop),
  'GearOptimizer: condensed head carries the same red tint as the full hero'
);

const savedRoutes = fs.readFileSync(`${__dirname}/SavedRoutesPanel.mjs`, 'utf8');
assert.ok(
  /panel-condensed panel-hero-tint--emerald/.test(savedRoutes),
  'SavedRoutes: condensed card carries the emerald tint of its map plugin'
);
assert.ok(
  /panel-hero-tint--emerald">' \+\s*\/\/ Hero header always renders/.test(savedRoutes),
  'SavedRoutes: condensed hero header renders unconditionally (not gated by the sheet head)'
);

const widget = fs.readFileSync(`${__dirname}/WidgetPanel.mjs`, 'utf8');
assert.ok(
  /panel-condensed panel-hero-tint--slate/.test(widget),
  'Widget: condensed card carries the slate tint of its system plugin'
);
assert.ok(
  !/wg-hero-banner/.test(widget),
  'Widget: condensed header uses the shared panel-condensed-header (no floating banner island)'
);

// Uniform condensed hero contract: every drawer panel renders a tinted
// hero header. Card dialect = panel-condensed + tint + shared header;
// banner dialect = panel-hero-tinted + tint (mirrors the full hero).
const cardDialect = [
  ['FavouritesPanel.mjs', 'panel-hero-tint--pink'],
  ['CelestialOutlookPanel.mjs', 'panel-hero-tint--violet'],
  ['SavedRoutesPanel.mjs', 'panel-hero-tint--emerald'],
  ['WidgetPanel.mjs', 'panel-hero-tint--slate'],
  ['HistoryPanel.mjs', 'panel-hero-tint--slate'],
];
for (const [file, tint] of cardDialect) {
  const source = fs.readFileSync(`${__dirname}/${file}`, 'utf8');
  assert.ok(
    new RegExp(`panel-condensed ${tint}`).test(source),
    `${file}: condensed card carries its canonical tint`
  );
  assert.ok(
    /panel-condensed-header/.test(source),
    `${file}: condensed card renders the shared hero header`
  );
}

const bannerDialect = [
  ['MapPanel.mjs', 'panel-hero-tint--emerald'],
  ['DiscoveryPanel.mjs', 'panel-hero-tint--orange'],
  ['LunarForecastPanel.mjs', 'panel-hero-tint--indigo'],
  ['SkytimePanel.mjs', 'panel-hero-tint--amber'],
  ['StatsPanel.mjs', 'panel-hero-tint--purple'],
  ['AchievementsPanel.mjs', 'panel-hero-tint--yellow'],
  ['CrewPanel.mjs', 'panel-hero-tint--navy'],
  ['GearOptimizerPanel.mjs', 'panel-hero-tint--red'],
];
for (const [file, tint] of bannerDialect) {
  const source = fs.readFileSync(`${__dirname}/${file}`, 'utf8');
  assert.ok(
    new RegExp(`panel-hero-tinted[\\s\\S]*?${tint}`).test(source),
    `${file}: condensed hero uses the panel-hero-tinted banner + canonical tint`
  );
}

console.log('Hero contract checks passed');
