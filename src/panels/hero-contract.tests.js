#!/usr/bin/env node
'use strict';

/**
 * hero-contract.tests.js — the drawer-digest contract.
 * ====================================================
 *
 * Every panel the sidebar/rail can open is a two-pane sheet: a condensed
 * digest (`.sheet-condensed`) and the full surface (`.sheet-full-only`), with
 * `.panel-open-full-btn` as the one way from the digest into the full pane.
 * Shell.html owns the swap rule (`.rail-sheet-wrapper.fullscreen`), and
 * `src/styles/styles/_panel-primitives.css` owns the skeleton.
 *
 * This gate does NOT try to make the panels visually identical — the card
 * dialect (shared `panel-condensed-header`) and the banner dialect (a tinted
 * hero) are both sanctioned. What it pins is the part a user can be stranded
 * by:
 *   1. the digest exists at all;
 *   2. it ends in a real, WIRED expand control;
 *   3. it declares where its "offline / cached / local" status line comes from;
 *   4. its canonical copy sites (titles, subs, metric labels, featured
 *      headings) are localized, not English literals;
 *   5. every statically registered panel declares one of those stances, so a
 *      new `registerPanel()` cannot silently ship a drawer with no digest.
 *
 * Run with: node src/panels/hero-contract.tests.js
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const readPanel = (file) => fs.readFileSync(path.join(__dirname, file), 'utf8');

// ─────────────────────────────────────────────────────────────────────
// 1. Tint vocabulary (the original gate — kept, it is still the cheapest
//    proof that a panel did not lose its identity colour).
// ─────────────────────────────────────────────────────────────────────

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
  ['HistoryPanel.mjs', 'panel-hero-tint--slate'],
  ['MapPanel.mjs', 'panel-hero-tint--emerald'],
  ['SavedRoutesPanel.mjs', 'panel-hero-tint--emerald'],
  ['WidgetPanel.mjs', 'panel-hero-tint--slate'],
  ['CalendarPanel.mjs', 'panel-hero-tint--cyan'],
  ['GearOptimizerPanel.mjs', 'panel-hero-tint--red'],
  ['TravelHelperPanel.mjs', 'panel-hero-tint--amber'],
];

for (const [file, tint] of cases) {
  assert.ok(readPanel(file).includes(tint), `${file}: canonical tint is present`);
}

const favourites = readPanel('FavouritesPanel.mjs');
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

const discovery = readPanel('DiscoveryPanel.mjs');
assert.ok(
  /_buildHeroBanner\(places, actionsHtml, overflowHtml\)/.test(discovery),
  'Discovery: full-panel actions + overflow are passed into the hero'
);
assert.ok(
  /_buildHeroBanner[\s\S]*\(actionsHtml \|\| ''\)[\s\S]*disc-hero-home/.test(discovery),
  'Discovery: actions row renders inside the hero body (before the home pill, below the stats)'
);
assert.ok(
  /panel-condensed disc-condensed panel-hero-tint--orange/.test(discovery),
  'Discovery: condensed hero carries the same orange tint as the full hero'
);

const history = readPanel('HistoryPanel.mjs');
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

const celestial = readPanel('CelestialOutlookPanel.mjs');
assert.ok(
  /panel-condensed panel-hero-tint--violet/.test(celestial),
  'Celestial: condensed card carries the same violet tint as the full hero'
);

const gop = readPanel('GearOptimizerPanel.mjs');
assert.ok(
  /gop-cond-head panel-hero-tinted panel-hero-tint--red/.test(gop),
  'GearOptimizer: condensed head carries the same red tint as the full hero'
);

const savedRoutes = readPanel('SavedRoutesPanel.mjs');
assert.ok(
  /panel-condensed panel-hero-tint--emerald/.test(savedRoutes),
  'SavedRoutes: condensed card carries the emerald tint of its map plugin'
);
assert.ok(
  /panel-hero-tint--emerald[\s\S]{0,600}?panel-condensed-header/.test(savedRoutes),
  'SavedRoutes: condensed hero header renders unconditionally (not gated by the sheet head)'
);

const widget = readPanel('WidgetPanel.mjs');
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
  ['CalendarPanel.mjs', 'panel-hero-tint--cyan'],
];
for (const [file, tint] of cardDialect) {
  const source = readPanel(file);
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
  ['TravelHelperPanel.mjs', 'panel-hero-tint--amber'],
];
for (const [file, tint] of bannerDialect) {
  const source = readPanel(file);
  assert.ok(
    new RegExp(`panel-hero-tinted[\\s\\S]*?${tint}`).test(source),
    `${file}: condensed hero uses the panel-hero-tinted banner + canonical tint`
  );
}

// ─────────────────────────────────────────────────────────────────────
// 2. Digest closure — one row per statically registered panel.
//
// `cta` is the id (or data-attribute) the digest uses to expand.
// `ctaClass` is the button class when the panel has not adopted the shared
// `.panel-open-full-btn` (declared, not ignored).
// `status` says where the "offline / local / cached" line comes from.
// `ctaFile` points at the file that owns a panel hosted outside src/panels.
// ─────────────────────────────────────────────────────────────────────

const DIGESTS = [
  { id: 'favourites', file: 'FavouritesPanel.mjs', cta: 'favourites-panel-open-full', status: 'custom' },
  { id: 'crew', file: 'CrewPanel.mjs', cta: 'crew-panel-open-full', status: 'canonical' },
  { id: 'celestial', file: 'CelestialOutlookPanel.mjs', cta: 'celestial-panel-open-full', status: 'canonical' },
  { id: 'lunar', file: 'LunarForecastPanel.mjs', cta: 'lunar-panel-open-full', status: 'canonical' },
  { id: 'trip-history', file: 'HistoryPanel.mjs', cta: 'hist-panel-open-full', status: 'canonical' },
  { id: 'widgets', file: 'WidgetPanel.mjs', cta: 'widget-panel-open-full', status: 'canonical' },
  { id: 'gear-optimizer', file: 'GearOptimizerPanel.mjs', cta: 'gop-open-full', ctaClass: 'gop-cond-open', status: 'canonical' },
  { id: 'calendar', file: 'CalendarPanel.mjs', cta: 'cp-open-full', status: 'canonical' },
  { id: 'stats', file: 'StatsPanel.mjs', cta: 'stats-panel-open-full', status: 'canonical' },
  { id: 'achievements', file: 'AchievementsPanel.mjs', cta: 'achievements-panel-open-full', status: 'canonical' },
  { id: 'gear-closet', file: 'GearClosetPanel.mjs', cta: 'gc-open-full', status: 'canonical' },
  { id: 'discovery', file: 'DiscoveryPanel.mjs', cta: 'discovery-panel-open-full', status: 'canonical' },
  { id: 'saved-routes', file: 'SavedRoutesPanel.mjs', cta: 'sr-open-full', status: 'canonical' },
  { id: 'skytime', file: 'SkytimePanel.mjs', cta: 'skytime-panel-open-full', status: 'canonical' },
  { id: 'profile', file: 'ProfilePanel.mjs', cta: 'profile-panel-open-full', status: 'canonical' },
  { id: 'travelHelper', file: 'TravelHelperPanel.mjs', cta: 'data-tvh-open-full', status: 'canonical' },
  { id: 'preferences', file: 'PreferencesPanel.mjs', cta: 'pref-condensed-expand', ctaFile: '../components/PreferencesPanel.html', status: 'html' },
  // Map's condensed pane is the map preview; expansion is owned by the sheet
  // head / `_viewerOnExpand`, and its `map-panel-open-full` node is a hidden
  // backwards-compat hook (not a user-facing control), so it declares no CTA.
  { id: 'map', file: 'MapPanel.mjs', cta: null, ctaClass: 'mp-open-full-btn', status: 'canonical', note: 'expands via the sheet head / _viewerOnExpand' },
];

// Panels that ship ONE surface (no condensed digest) by design: their content
// is already the compact thing (a card, a picker, a form) and the sheet head
// still offers fullscreen.
const SINGLE_SURFACE = [
  { id: 'hydration-and-nutrition', file: 'HydrationAndNutritionTrackerPanel.mjs', cta: 'hnp-open-full' },
  { id: 'hydration-and-nutrition-card', file: null, cta: null, note: 'adapter registered inline in index-shell.html' },
];

// Panels with no condensed pane at all, and why. Settings forms, pickers and
// the deployed-trip surfaces whose whole body is the working surface. If one
// of these grows a digest, move it into DIGESTS (the coverage check below
// fails if a registered id is in neither list).
const NO_DIGEST = [
  ['set-location', 'SetLocationPanel.mjs', 'compact picker; the map preview owns its own expand'],
  ['place-details', 'SetLocationPanel.mjs', 'read-only place card'],
  ['briefing', 'BriefingPanel.mjs', 'deployed-trip briefing; the body is already the digest'],
  ['pitch-guide', 'PitchGuidePanel.mjs', 'deployed-trip tool surface'],
  ['notification-feed', 'NotificationFeedPanel.mjs', 'notification list'],
  ['summary', 'SummaryPanel.mjs', 'deployed-trip summary card'],
  ['active', 'ActiveTripPanel.mjs', 'deployed-trip workspace card'],
  ['weather', null, 'registered inline in index-shell.html'],
  ['inspiration-config', 'InspirationConfigPanel.mjs', 'settings form'],
  ['celestial-outlook-config', 'CelestialOutlookConfigPanel.mjs', 'settings form'],
  ['activities-config', 'ActivitiesConfigPanel.mjs', 'settings form'],
  ['custom-activity-pack', 'CustomActivityPackPanel.mjs', 'settings form'],
  ['notifications-config', 'NotificationsConfigPanel.mjs', 'settings form'],
  ['weather-config', 'WeatherConfigPanel.mjs', 'settings form'],
  ['network-config', 'NetworkConfigPanel.mjs', 'settings form'],
  ['font-size', 'FontSizePanel.mjs', 'settings form'],
  ['language', 'LanguagePanel.mjs', 'settings form'],
  ['units', 'UnitsPanel.mjs', 'settings form'],
  ['api-keys', 'ApiKeysPanel.mjs', 'settings form'],
  ['color-tint', 'ColorTintPanel.mjs', 'settings form'],
  ['space-invaders', 'SpaceInvadersPanel.mjs', 'game; mounts fullscreen already'],
];

// Copy that used to ship as English literals inside a digest. These are source
// fragments (not words), so a fallback argument like `_ft(k, 'Saved')` never
// trips them.
const BANNED_LITERALS = {
  'FavouritesPanel.mjs': [
    '<div class="l">Saved</div>',
    '<div class="l">Nearest</div>',
    '<div class="l">Categories</div>',
    '>Featured Places<',
    ">Set your home base to add favourites<",
  ],
};

// Canonical copy sites: a digest's title/sub, a metric label and a featured
// heading are all places a user reads. If the text node between the tags is a
// bare English literal (no `'`/`+`/`{}`, i.e. not an interpolated localizer
// call) the Spanish drawer cannot translate it.
function literalCopySites(src) {
  const out = [];
  // Capture a text node after a canonical copy-site class, up to the next tag.
  // The character class excludes the punctuation every INTERPOLATION carries
  // (`'`, `+`, `(`, `?`, `:`), so `' + _t('key', 'Fallback') + '` never matches
  // while a bare `Saved` does. That is exactly the distinction that matters:
  // a localized call is fine, an English literal is not.
  const pureText = /([^<>'+()?:]+)/;
  const re = /<(div|span)\b([^>]*\bclass="[^"]*\b(?:panel-condensed-title|panel-condensed-sub|panel-featured-title|panel-mini-stat)\b[^"]*"[^>]*)>([^<]+)</g;
  let m;
  while ((m = re.exec(src))) {
    const attrs = m[2];
    if (/data-i18n=/.test(attrs)) continue;
    const literal = pureText.exec(m[3]);
    if (!literal) continue;
    const text = literal[1].trim();
    if (!text || !/[A-Za-z]{2,}/.test(text)) continue;
    out.push(text);
  }
  const lRe = /<(div|span)\b([^>]*\bclass="l"[^>]*)>([^<]+)</g;
  while ((m = lRe.exec(src))) {
    const literal = pureText.exec(m[3]);
    if (!literal) continue;
    const text = literal[1].trim();
    if (!text || !/[A-Za-z]{2,}/.test(text)) continue;
    out.push(text);
  }
  return out;
}

for (const entry of DIGESTS) {
  const src = readPanel(entry.file);
  const where = entry.file + ' (' + entry.id + ')';

  assert.ok(/sheet-condensed/.test(src), `${where}: ships a condensed digest pane`);

  const ctaClass = entry.ctaClass || 'panel-open-full-btn';
  // Preferences hosts its digest (and its CTA) in PreferencesPanel.html, so
  // the class check has to read the file that actually renders it.
  const classSrc = entry.ctaFile
    ? fs.readFileSync(path.join(__dirname, entry.ctaFile), 'utf8')
    : src;
  assert.ok(
    new RegExp(`class="[^"]*${ctaClass}`).test(classSrc),
    `${where}: digest CTA uses ${ctaClass}`
  );

  if (entry.cta) {
    const ctaSrc = entry.ctaFile
      ? fs.readFileSync(path.join(__dirname, entry.ctaFile), 'utf8')
      : src;
    const hits = ctaSrc.split(entry.cta).length - 1;
    assert.ok(
      hits >= 2,
      `${where}: CTA hook "${entry.cta}" is rendered AND referenced by a wiring path (found ${hits} reference${hits === 1 ? '' : 's'})`
    );
  }

  // The status line is what the condensed footer strip shows; without one the
  // strip would only name the plugin and never say whether the surface works
  // offline (user report). `html` = hosted in the panel's companion HTML.
  const statusSrc = entry.status === 'html' && entry.ctaFile
    ? fs.readFileSync(path.join(__dirname, entry.ctaFile), 'utf8')
    : src;
  if (entry.status === 'canonical' || entry.status === 'html') {
    assert.ok(/panel-data-status/.test(statusSrc), `${where}: declares the shared panel-data-status line`);
  } else if (entry.status === 'custom') {
    assert.ok(/data-status/.test(statusSrc), `${where}: declares a panel-specific status line`);
  }

  const lits = literalCopySites(src);
  assert.deepStrictEqual(
    lits,
    [],
    `${where}: canonical copy sites must call a localizer (unguarded English literals: ${JSON.stringify(lits)})`
  );

  const banned = BANNED_LITERALS[entry.file] || [];
  for (const fragment of banned) {
    assert.ok(
      !src.includes(fragment),
      `${where}: retired English digest literal is back: ${fragment}`
    );
  }
}

for (const entry of SINGLE_SURFACE) {
  if (!entry.file) continue;
  const src = readPanel(entry.file);
  assert.ok(/sheet-condensed/.test(src) === false || entry.note, `${entry.file}: declares its single-surface stance`);
  if (entry.cta) {
    const hits = src.split(entry.cta).length - 1;
    assert.ok(hits >= 2, `${entry.file}: single-surface CTA "${entry.cta}" is rendered and wired (found ${hits})`);
  }
}

for (const [id, file, reason] of NO_DIGEST) {
  assert.ok(reason && reason.length > 8, `${id}: exemption needs a real reason`);
  if (!file) continue;
  const src = readPanel(file);
  assert.ok(
    !/sheet-condensed/.test(src),
    `${id}: declared "no digest" but ${file} now renders .sheet-condensed — move it into DIGESTS`
  );
}

// ─────────────────────────────────────────────────────────────────────
// 3. Coverage — every statically registered panel has a declared stance.
// ─────────────────────────────────────────────────────────────────────

const shellSrc = fs.readFileSync(
  path.join(__dirname, '..', 'views', 'index-shell.html'),
  'utf8'
);
const registered = [...shellSrc.matchAll(/registerPanel\(\s*'([^']+)'/g)].map((m) => m[1]);
assert.ok(registered.length > 20, 'index-shell.html exposes the inspector panel registry');

const declared = new Set([
  ...DIGESTS.map((e) => e.id),
  ...SINGLE_SURFACE.map((e) => e.id),
  ...NO_DIGEST.map((e) => e[0]),
]);
for (const id of registered) {
  assert.ok(
    declared.has(id),
    `registered panel "${id}" has no declared drawer stance — add it to DIGESTS, SINGLE_SURFACE or NO_DIGEST (with a reason)`
  );
}

console.log('Hero contract checks passed (' + registered.length + ' registered panels covered)');
