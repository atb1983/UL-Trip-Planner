/**
 * scripts/audit-landing.tests.js — the landing audit's own tests.
 *
 * Fixture-based on purpose (§6.5): every rule is asserted against corpora this
 * file owns, never against src/views/Landing.html, so the suite cannot fire on a
 * colleague's keystroke. The real verdict on the real page belongs to the gate.
 *
 * Run: node scripts/audit-landing.tests.js
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { runAudit, parseCatalogue, parseLandingEntries, catalogueLines, matchPlugin, dictKeys, dictValue, readClaimSources, FLOOR, REQUIRED, EXCLUDED, decodeEntities, parseScreenshotTiles, screenshotResolves, SCREENSHOT_TILES, SCREENSHOT_FLOOR, COPY_CLAIMS, CLAIM_EVIDENCE, CLAIM_FLOOR } from './audit-landing.mjs';

const kinds = (r, kind) => r.findings.filter((f) => f.kind === kind);

/** The `en:` or `es:` half of the fixture's i18nDict — the slice `dictValue` reads. */
function dictBlock(landing, locale) {
  const en = landing.indexOf('en: {');
  const es = landing.indexOf('es: {');
  assert.ok(en > -1 && es > en, 'the fixture must carry both locale blocks');
  return locale === 'en' ? landing.slice(en, es) : landing.slice(es);
}

/**
 * A catalogue + landing pair that passes everything, so each test adds exactly
 * one fault. The counts in the copy are derived from this fixture's plugin list —
 * a fixture whose numbers disagree with its own catalogue is a dirty fixture.
 */
function truth() {
  const rows = [];
  const basic = ['tripDialer', 'weather', 'insights', 'tips', 'history'];
  const pro = ['pitch', 'celestial', 'lunar', 'sky', 'map', 'gearManager', 'adventureTeam', 'network', 'notifications', 'discovery', 'journal', 'stats'];
  const EXPECTED = basic.length + pro.length;   // what the copy claims
  const advertised = basic.length + pro.length;
  const label = (id) => ({
    tripDialer: 'Trip Dialer', weather: 'Detailed Forecast', insights: 'Trip Insights', tips: 'Travel Tips',
    history: 'Trip & Search History', pitch: 'Pitch Guide', celestial: 'Celestial Outlook', lunar: 'Lunar Forecast',
    sky: 'Sky Map', map: 'In-App Map', gearManager: 'Gear Manager', adventureTeam: 'Adventure Team',
    network: 'Network Control', notifications: 'Notifications', discovery: 'Discovery',
    journal: 'Trip Journal', stats: 'Stats',
  })[id];
  for (const id of basic) rows.push({ id, tier: 'basic', label: label(id) });
  for (const id of pro) rows.push({ id, tier: 'pro', label: label(id) });
  rows.push({ id: 'sponsorslideshow', tier: 'basic', label: 'Sponsor Slideshow' });
  return { catalog: catalogue(rows), landing: page(rows.filter((r) => r.id !== 'sponsorslideshow')), expected: EXPECTED, advertised, basicCount: basic.length, proCount: pro.length };
}

function catalogue(rows) {
  return 'const pluginList = [\n' + rows.map((r) =>
    '    { id: "' + r.id + '", label: "' + r.label + '", icon: "\u{1F9F5}", desc: "d", isCard: true, tier: "' + r.tier + '", location: "plugin", category: "C", color: "slate", surfaces: {} },').join('\n')
    + '\n];\n';
}

function page(rows) {
  const basic = rows.filter((r) => r.tier === 'basic');
  const pro = rows.filter((r) => r.tier === 'pro');
  const line = (r) => '          <li class="plugin-line" role="listitem">\n'
    + '            <span class="plugin-line-icon" aria-hidden="true">\u{1F9F5}</span>\n'
    + '            <span class="plugin-line-name" data-i18n="plugins.' + r.id + '.name">' + r.label.replace(/&/g, '&amp;') + '</span>\n'
    + '            <span class="plugin-line-tier ' + r.tier + '" data-i18n="plugins.tier.' + r.tier + '">' + r.tier.toUpperCase() + '</span>\n'
    + '            <span class="plugin-line-desc" data-i18n="plugins.' + r.id + '.desc">Desc for ' + r.label + '.</span>\n'
    + '          </li>';
  // Every key the markup uses is also DECLARED, in both locales — otherwise the
  // honest corpus would be dirty and every assertion below would be noise. The
  // filler keys exist so the fixture clears the audit's KEY FLOOR: the floor is
  // a claim about the real page, and a fixture that cannot reach it would make
  // the check untestable rather than false.
  const basicN = basic.length;
  const proN = pro.length;
  const filler = Array.from({ length: 90 }, (_, i) => 'filler.k' + i);
  const keys = [
    'features.title', 'hero.stat1.num', 'hero.stat1.label', 'faq.q6', 'faq.a6', 'faq.a3',
    'features.gear.desc', 'features.map.desc', 'features.crew.desc', 'features.weather.desc',
    'hero.stat2.label',
    'tiers.pro.f2', 'tiers.pro.f3', 'tiers.pro.f4', 'tiers.pro.f5', 'tiers.pro.f6',
    'plugins.tier.basic', 'plugins.tier.pro', 'plugins.full.basicGroup', 'plugins.full.proGroup',
    'plugins.full.subtitle',
    ...rows.flatMap((r) => ['plugins.' + r.id + '.name', 'plugins.' + r.id + '.desc']),
    ...Object.values(SHOT_CAPTION_KEY),
    ...filler,
  ];
  // The claim sentences are written to be TRUE of `claimSources()` below — the
  // same discipline the real page now follows, and the reason the honest corpus
  // can assert zero findings.
  const values = {
    'hero.stat1.num': String(rows.length),
    'hero.stat2.label': 'API keys needed',
    'features.gear.desc': 'Import a CSV from PackWizard or LighterPack, then watch base weight update live.',
    'features.map.desc': 'A real map with overlays and elevation profiles \u2014 and no API key required for any of it.',
    'features.crew.desc': 'Keep the roster honest: a role, emoji and avatar per person, body and pet weights, notes and position.',
    'features.weather.desc': 'Multi-day windows with hourly conditions, solar data and wind, plus severe-weather alerts.',
    'faq.a6': 'No. Map tiles, elevation and place lookup are keyless. A free OpenRouteService key is optional.',
    'faq.a3': 'The Gear Closet imports CSV, the format PackWizard and LighterPack export, with a guided importer that maps the columns for you.',
    'plugins.full.subtitle': rows.length + ' opt-in plugins, every one of them free. Basic mode shows ' + basicN + '; Pro surfaces the other ' + proN + '.',
  };
  const dict = () => keys.map((k) => "        '" + k + "': '" + (values[k] || ('copy ' + k)) + "',").join('\n');
  const html = [
    '<!DOCTYPE html><html lang="en"><body>',
    '  <a href="#main-content" class="skip-link">Skip</a>',
    '  <h1>Trip Dialed</h1>',
    '  <span data-i18n="hero.stat1.num">' + rows.length + '</span>',
    '  <span data-i18n="hero.stat1.label">free plugins</span>',
    '  ' + filler.map((k) => '<span data-i18n="' + k + '">x</span>').join('\n  '),
    '      <details class="plugins-browse" id="plugins-browse">',
    '        <p data-i18n="plugins.full.subtitle">' + rows.length + ' plugins</p>',
    '        <p data-i18n="plugins.full.basicGroup">Basic</p>',
    '        <p data-i18n="plugins.full.proGroup">Pro</p>',
    '        <ul class="plugins-browse-list" role="list">',
    basic.map(line).join('\n'),
    '        </ul>',
    '        <ul class="plugins-browse-list" role="list">',
    pro.map(line).join('\n'),
    '        </ul>',
    '      </details>',
    '  <h2 data-i18n="features.title">Built for the Trail</h2>',
    '  <p data-i18n="features.crew.desc">Keep the roster honest.</p>',
    '  <p data-i18n="features.gear.desc">Import a CSV.</p>',
    '  <p data-i18n="features.map.desc">No API key required.</p>',
    '  <p data-i18n="features.weather.desc">Multi-day windows.</p>',
    '  <span data-i18n="hero.stat2.label">API keys needed</span>',
    '  <div class="screenshot-grid">',
    SCREENSHOT_TILES.map((t) => shotTile(t.key)).join('\n'),
    '  </div>',
    '  <article class="tier-card pro"><ul class="tier-features" role="list">',
    ['f2', 'f3', 'f4', 'f5', 'f6'].map((n) => '    <li role="listitem"><span data-i18n="tiers.pro.' + n + '">copy tiers.pro.' + n + '</span></li>').join('\n'),
    '  </ul></article>',
    '  <details class="faq-item"><summary data-i18n="faq.q6">Keys?</summary><p data-i18n="faq.a6">No.</p></details>',
    '  <details class="faq-item"><summary>Import?</summary><p data-i18n="faq.a3">Yes.</p></details>',
    '  <script>',
    '    const i18nDict = {',
    '      en: {',
    dict(),
    '      },',
    '      es: {',
    dict(),
    '      },',
    '    };',
    '  </script>',
    '</body></html>',
  ].join('\n');
  return html;
}

/**
 * The six screenshot tiles, as real captures rather than drawings.
 *
 * `LABELS` are the CURRENT labels, written from the surfaces' own rendered
 * output (.freebuff/landing-surface-facts.cjs). The pre-capture labels are
 * recorded in the tests below because four of them had drifted — that history is
 * the reason the check exists, so it is worth keeping next to the fixture.
 */
const SHOT_LABEL = {
  dashboard: 'Trip Dashboard — departure countdown, an active trip summary with distance and duration, resume and plan actions, and the widget grid',
  skyline: 'Skyline & Sun Curve — daylight length, sunrise and sunset times, solar noon, and the current moon phase',
  'gear-optimizer': 'Gear Optimizer — a temperature-by-activity coverage matrix derived from your gear closet',
  crew: 'Crew Coordination — crew member cards with role and active state, and the group total weight',
  forecast: 'Weather Forecast — a five-day window, current temperature, day telemetry and a temperature trend curve',
  journal: 'Trip Journal — a ten-section day log with a readiness score and a synthesis of the day',
};
const SHOT_CAPTION_KEY = {
  dashboard: 'screenshots.dashboard', skyline: 'screenshots.sky',
  'gear-optimizer': 'screenshots.gearOpt', crew: 'screenshots.crew',
  forecast: 'screenshots.weather', journal: 'screenshots.journal',
};

function shotTile(key) {
  return '        <figure class="screenshot-tile" role="img" aria-label="' + SHOT_LABEL[key] + '">\n'
    + '          <img class="screenshot-tile-img" src="assets/landing/' + key + '.webp" alt="" loading="lazy" decoding="async">\n'
    + '          <figcaption class="screenshot-overlay">\n'
    + '            <span class="screenshot-overlay-text" data-i18n="' + SHOT_CAPTION_KEY[key] + '">' + key + '</span>\n'
    + '          </figcaption>\n'
    + '        </figure>';
}

/** App sources that satisfy every declared screenshot tile. */
function shotSources() {
  return {
    indexShell: SCREENSHOT_TILES.filter((t) => t.via === 'panel')
      .map((t) => "window.globalRightInspector.registerPanel('" + t.key + "', window.Panel);").join('\n'),
    shellChrome: '<main id="shell-canvas" data-slot="canvas"></main>',
    dashboard: '<div id="slot-skyline" data-widget="Skyline"></div>',
    widgets: SCREENSHOT_TILES.filter((t) => t.via === 'bridge')
      .map((t) => t.key.charAt(0).toUpperCase() + t.key.slice(1) + 'FullWidget.mjs').join('\n'),
    moduleText: SCREENSHOT_TILES.filter((t) => t.via === 'bridge')
      .map((t) => "window.WidgetRegistry.register('" + t.key.charAt(0).toUpperCase() + t.key.slice(1) + "Full', {});").join('\n'),
  };
}

/**
 * App sources that satisfy EVERY declared copy claim.
 *
 * These are hand-built stand-ins shaped to the real files, and that is the point:
 * the evidence predicates must be satisfiable by a synthetic corpus, so a test can
 * remove one fact at a time and require the gate to notice. Padding matters too —
 * `CLAIM_FLOOR` measures each subject's SIZE so a predicate cannot pass by
 * matching a three-line stub it half-remembers.
 */
function claimSources() {
  const pad = (s, n) => s + '\n' + ('// padding to satisfy the evidence floor\n'.repeat(Math.ceil(n / 40))).slice(0, n);
  const config = pad([
    "MAP_CONFIG: {",
    "  tile: { url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: 'OSM' },",
    "  elevation: { endpoint: 'https://api.open-meteo.com/v1/elevation' },",
    "  geocoding: { provider: 'nominatim', endpoint: 'https://nominatim.openstreetmap.org/search' },",
    "  routing: {",
    "    provider: 'openrouteservice',",
    "    profile: 'foot-hiking',",
    "    endpoint: 'https://api.heigit.org/openrouteservice/v2/directions/foot-hiking/geojson',",
    "    // PR-A3: legacy metadata — read-only, do not revive the credential store.",
    "    apiKeyStorageKey: 'openrouteservice_api_key'",
    "  },",
    "}",
  ].join('\n'), 4200);
  const crew = pad([
    "members.unshift({",
    "  memberId: USER_MEMBER_ID,",
    "  type: 'explorer',",
    "  name: identity.name,",
    "  imgUrl: identity.avatarUrl,",
    "  email: identity.email,",
    "  role: 'Trip Leader',",
    "  emoji: '👤',",
    "  weight: 75,",
    "  isActive: true,",
    "  sortOrder: 0",
    "});",
    "var m = member || { type: 'explorer', memberId: '', name: '', role: '', emoji: '👤', imgUrl: '', weight: 75, petSize: 'medium', notes: '', isActive: true };",
    "function _planCrewTrip() {",
    "  window.globalShellMode.set('designing');",
    "  setTimeout(function () { window.globalMountTripDesignerView(canvas, {}); }, 50);",
    "}",
  ].join('\n'), 2400);
  const importer = pad('<input type="file" id="onboarding-file-input" accept=".csv" style="display:none;">', 500);
  // The real app has a SECOND importer that accepts .csv,.json — in a component
  // the shell never includes. Reproduced here so the "unreachable" rule has
  // something real to reason about.
  const legacyImporter = pad('<input type="file" id="settings-pw-file" accept=".csv,.json">', 500);
  const legacyImporterHost = pad("<script>include('src/legacy/AllGearManagerComponent.mjs');</script>", 300);
  const shell = pad("<html><body><script>include('src/components/ImportDialog.html');</script></body></html>", 4200);
  // Shaped like the real widget, because the weather predicate reads the gate's
  // own body and its render branch — a three-line stub cannot express either.
  const forecast = pad([
    '  function _isWeatherDemo() {',
    '    try {',
    "      if (typeof window !== 'undefined' && window.PluginKeyAvailability &&",
    "          typeof window.PluginKeyAvailability.computeStatus === 'function') {",
    "        var st = window.PluginKeyAvailability.computeStatus('weather');",
    '        return !!(st && (st.available === false || st.demo === true));',
    '      }',
    '    } catch (_) { /* seam unavailable — treat as live */ }',
    '    return false;',
    '  }',
    '  function _renderDemo(slotEl, homeLocation) {}',
    '  function mount(slotEl, homeLocation) {',
    '    if (_isWeatherDemo()) {',
    '      _renderDemo(slotEl, homeLocation);',
    '      return;',
    '    }',
    '  }',
  ].join('\n'), 4200);
  const gearData = pad([
    '// Get CSV from PackWizard.com',
    '// LighterPack export parsing',
    'export function globalHandlePackWizardFile(input) {}',
  ].join('\n'), 500);
  return { config, crew, importer, legacyImporter, legacyImporterHost, shell, forecast, gearData };
}

const audit = (o) => runAudit({
  landing: o.landing,
  catalogue: o.catalog,
  shotSrc: o.shotSrc ?? shotSources(),
  shotFiles: o.shotFiles ?? new Set(SCREENSHOT_TILES.map((t) => t.key)),
  claimSrc: o.claimSrc ?? claimSources(),
  claims: o.claims,
  evidence: o.evidence,
});

// ── the honest corpus ──────────────────────────────────────────────────────
test('a landing page that matches the app, in both locales, is clean', () => {
  const r = audit(truth());
  assert.deepEqual(r.findings, [], 'the honest corpus must be silent: ' + JSON.stringify(r.findings, null, 1));
});

// ── plugin coverage ─────────────────────────────────────────────────────────
/** Remove exactly ONE `<li class="plugin-line">` block — the one naming `label`. */
function dropLine(landing, label) {
  const esc = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/&/g, '&amp;');
  // The lazy `[\\s\\S]*?` may not cross a `</li>`: without that guard the match
  // starts at the FIRST plugin line and swallows every line up to the target
  // (measured: dropping one line removed six, and the test blamed the gate).
  const re = new RegExp('\\s*<li class="plugin-line"(?:(?!</li>)[\\s\\S])*?>' + esc + '<(?:(?!</li>)[\\s\\S])*?</li>');
  if (!re.test(landing)) throw new Error('fixture has no plugin line named ' + label);
  return landing.replace(re, '');
}

test('a plugin the app ships and the page never names is a finding', () => {
  const t = truth();
  const r = audit({ ...t, landing: dropLine(t.landing, 'Pitch Guide') });
  const hits = kinds(r, 'plugin-missing');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].detail.id, 'pitch');
});

test('a plugin the page names but the app does not have is a finding', () => {
  const t = truth();
  const landing = t.landing.replace('data-i18n="plugins.tips.name">Travel Tips<',
    'data-i18n="plugins.tips.name">Weather Radar Suite<');
  const r = audit({ ...t, landing });
  const hits = kinds(r, 'plugin-unknown');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].detail.name, 'Weather Radar Suite');
});

test('the same plugin with the wrong tier badge is a finding', () => {
  const t = truth();
  const landing = t.landing
    .replace('class="plugin-line-tier basic" data-i18n="plugins.tier.basic"', 'class="plugin-line-tier pro" data-i18n="plugins.tier.pro"');
  const r = audit({ ...t, landing });
  assert.ok(kinds(r, 'tier-mismatch').length >= 1);
});

test('a Basic plugin named in the Pro tier card is a finding', () => {
  const t = truth();
  const landing = t.landing.replace("'tiers.pro.f2': 'copy tiers.pro.f2',", "'tiers.pro.f2': 'Trip Dialer and more,'");
  const r = audit({ ...t, landing });
  const hits = kinds(r, 'tier-mismatch');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].detail.name, 'Trip Dialer');
});

test('a Pro card mentioning "Lunar Forecast" does not accuse "Detailed Forecast" (measured false positive)', () => {
  const t = truth();
  const landing = t.landing.replace("'tiers.pro.f4': 'copy tiers.pro.f4',", "'tiers.pro.f4': 'Sky Map, Lunar Forecast, Celestial Outlook',");
  const r = audit({ ...t, landing });
  assert.deepEqual(kinds(r, 'tier-mismatch'), [],
    'whole-label matching only: a shared head word is not the same plugin');
});

test('a plugin card mentioning "Trip Designer" does not accuse "Trip Dialer" (measured false positive)', () => {
  const t = truth();
  const landing = t.landing.replace("'tiers.pro.f2': 'copy tiers.pro.f2',", "'tiers.pro.f2': 'Trip Designer routes and more',");
  const r = audit({ ...t, landing });
  assert.deepEqual(kinds(r, 'tier-mismatch'), []);
});

test('the marketing count that disagrees with the catalogue is a finding', () => {
  const t = truth();
  const landing = t.landing.replace("'hero.stat1.num': '" + t.expected + "',", "'hero.stat1.num': '42',");
  const r = audit({ ...t, landing });
  const hits = kinds(r, 'count-mismatch');
  assert.ok(hits.some((h) => h.detail.what === 'hero.stat1.num'), JSON.stringify(hits));
});

// ── i18n ───────────────────────────────────────────────────────────────────
test('a data-i18n key with no value in one locale is a finding', () => {
  const t = truth();
  const landing = t.landing.replace("        'filler.k88': 'copy filler.k88',\n        'filler.k89': 'copy filler.k89',", '');
  const r = audit({ ...t, landing });
  const hits = kinds(r, 'i18n-missing');
  assert.ok(hits.length >= 2, 'both faq keys are used by the markup and now missing');
  assert.ok(hits.every((h) => h.detail.locale === 'en'));
});

test('a dict entry no key uses is a finding, in the locale that owns it', () => {
  const t = truth();
  const landing = t.landing.replace("        'filler.k0': 'copy filler.k0',", "        'filler.k0': 'copy filler.k0',\n        'ghost.key': 'nobody renders me',");
  const r = audit({ ...t, landing });
  const hits = kinds(r, 'i18n-dead');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].detail.key, 'ghost.key');
});

test('a literal unicode escape in MARKUP is a finding (it is an escape only inside the dict)', () => {
  const t = truth();
  const landing = t.landing.replace('<h2 data-i18n="features.title">Built for the Trail</h2>',
    '<h2 data-i18n="features.title">Built \\u2014 for the Trail</h2>');
  const r = audit({ ...t, landing });
  const hits = kinds(r, 'escaped-markup');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].detail.sequence, '\\u2014');
});

test('the same escape inside the dict is NOT a finding', () => {
  const t = truth();
  const landing = t.landing.replace("'features.title': 'copy features.title',", "'features.title': 'copy \\u2014 features.title',");
  const r = audit({ ...t, landing });
  assert.deepEqual(kinds(r, 'escaped-markup'), [], 'in JS that sequence is an escape and renders as a dash');
});

test('a `<script>` mentioned in prose does not blind the escape scan (measured)', () => {
  const t = truth();
  // The real page carries the four-character sequence in a comment; a naive
  // strip paired the first real open with the last real close and reported zero
  // escapes on a file that had four.
  const landing = t.landing.replace('<body>', '<!-- the delegated listener lives in the inline <script> below -->')
    + '\n<!-- and again in a comment -->\n';
  const r = audit({ ...t, landing: landing.replace('features.title">Built for the Trail', 'features.title">Built \\u2014 for the Trail') });
  assert.equal(kinds(r, 'escaped-markup').length, 1);
});

// ── anti-no-op ─────────────────────────────────────────────────────────────
test('a catalogue below the floor is a finding, not a quieter pass', () => {
  const rows = [{ id: 'a', tier: 'basic', label: 'Alpha' }, { id: 'b', tier: 'pro', label: 'Beta' }];
  const r = runAudit({ landing: page(rows), catalogue: catalogue(rows) });
  const hits = kinds(r, 'floor');
  assert.ok(hits.some((h) => h.detail.what === 'catalogue plugins measured' && h.detail.floor === FLOOR.plugins));
  assert.ok(hits.every((h) => typeof h.detail.floor === 'number'));
});

test('every required probe is checked, and a missing one is a finding', () => {
  const t = truth();
  const victim = REQUIRED.plugins.find((id) => id !== 'tripDialer');
  const victimLabel = parseCatalogue(t.catalog).find((p) => p.id === victim).label;
  const r = audit({ ...t, landing: dropLine(t.landing, victimLabel) });
  const hits = kinds(r, 'probe-missing');
  assert.ok(hits.some((h) => h.detail.what === 'plugin' && h.detail.id === victim),
    'a required plugin absent from the page is both plugin-missing and a missing probe');
});

test('the exclusions are declared with a reason', () => {
  for (const [id, why] of Object.entries(EXCLUDED)) {
    assert.ok(id && why && why.length > 10, 'an exclusion must say why: ' + id);
  }
});

// ── the parsers, directly ──────────────────────────────────────────────────
test('parseCatalogue reads every entry the generator wrote', () => {
  const rows = parseCatalogue(truth().catalog);
  assert.equal(rows.filter((r) => r.tier === 'pro').length, 12);
  assert.equal(rows.filter((r) => r.tier === 'basic').length, 6);
});

test('parseLandingEntries reads every block, tiles and lines alike', () => {
  const t = truth();
  const entries = parseLandingEntries(t.landing);
  assert.equal(entries.length, t.advertised, 'every catalogue line in the fixture is parsed');
  assert.equal(catalogueLines(entries).length, t.advertised);
  assert.ok(entries.every((e) => e.tier === 'basic' || e.tier === 'pro'));
});

test('HTML entities in a plugin name are decoded before matching', () => {
  const t = truth();
  assert.equal(decodeEntities('Trip &amp; Search History'), 'Trip & Search History');
  const parsed = parseLandingEntries(t.landing);
  assert.ok(matchPlugin('Trip & Search History', parseCatalogue(t.catalog)));
  assert.ok(parsed.some((e) => e.name === 'Trip & Search History'), 'the raw name is decoded on the way out');
});

test('dictKeys reads flat dotted keys and ignores nesting', () => {
  const keys = dictKeys("  en: {\n    'a.b': 'x',\n    plain: 1,\n    'c.d.e': 'y',\n  },");
  assert.deepEqual([...keys.keys()], ['a.b', 'c.d.e']);
});

test('the floor and the probes describe a real corpus, not constants', () => {
  const t = truth();
  const r = audit(t);
  assert.ok(FLOOR.plugins < r.measured.plugins, 'the floor must be below the real plugin count');
  assert.ok(FLOOR.keys > 0 && FLOOR.keys < 400, 'the key floor must be a number a real page clears');
  assert.ok(REQUIRED.plugins.length >= 4);
  assert.ok(REQUIRED.keys.length >= 4);
  // Every required plugin is one the fixture's catalogue really has, and every
  // required key is one the fixture's markup really uses — otherwise the probes
  // are decoration that can never fire.
  const ids = new Set(parseCatalogue(t.catalog).map((p) => p.id));
  for (const id of REQUIRED.plugins) assert.ok(ids.has(id), 'probe names a plugin the fixture lacks: ' + id);
  const used = new Set([...t.landing.matchAll(/data-i18n(?:-aria-label)?="([^"]+)"/g)].map((m) => m[1]));
  for (const key of REQUIRED.keys) {
    if (key === 'faq.a6') continue;   // present in the fixture too, kept for the real page
    assert.ok(used.has(key), 'probe names a key the fixture never renders: ' + key);
  }
});

// ── the screenshot tiles ──────────────────────────────────────────────────
// Every assertion below removes ONE thing and requires the gate to notice. A
// check that cannot fail is the failure mode this file exists to rule out, so
// each case also asserts the finding is ABSENT from the honest corpus — a rule
// that fires on clean input would be just as useless as one that never fires.

test('the honest corpus carries six screenshot tiles, and all six resolve', () => {
  const t = truth();
  const tiles = parseScreenshotTiles(t.landing);
  assert.equal(tiles.length, SCREENSHOT_FLOOR);
  const src = shotSources();
  for (const tile of SCREENSHOT_TILES) {
    const found = tiles.find((x) => x.img === 'assets/landing/' + tile.key + '.webp');
    assert.ok(found, 'no tile for ' + tile.key);
    assert.equal(screenshotResolves(tile, src), true,
      'the fixture app sources should satisfy ' + tile.key);
  }
  assert.deepEqual(kinds(audit(t), 'screenshot-unresolved'), []);
  assert.deepEqual(kinds(audit(t), 'screenshot-missing'), []);
  assert.deepEqual(kinds(audit(t), 'screenshot-drawing'), []);
});

test('a tile whose surface the app no longer registers is a finding', () => {
  // The CrewPanel retires: registerPanel('crew') is gone from index-shell.html.
  // `[^\n]*\n?` because crew is the LAST panel in the fixture list, so its line
  // has no trailing newline — a `.*\n` mutation silently matched nothing and
  // the test passed for the wrong reason.
  const t = truth();
  const src = shotSources();
  const stripped = src.indexShell.replace(/registerPanel\('crew'[^\n]*\n?/, '');
  assert.notEqual(stripped, src.indexShell, 'the mutation must actually change the source');
  assert.ok(!stripped.includes("registerPanel('crew'"), 'the mutation must remove the registration');
  const r = audit({ ...t, shotSrc: { ...src, indexShell: stripped } });
  const hits = kinds(r, 'screenshot-unresolved').filter((h) => h.detail.key === 'crew');
  assert.equal(hits.length, 1, JSON.stringify(r.findings, null, 1));
  assert.equal(hits[0].detail.via, 'panel');
});

test('a bridge tile whose FullWidget module stops registering is a finding', () => {
  // The module stays on disk but is no longer handed to WidgetRegistry — the
  // exact state SkylineFullWidget.mjs is in (measured: has('SkylineFull') is
  // false, because nothing includes it). Existence alone must not pass.
  const t = truth();
  const src = shotSources();
  const stripped = src.moduleText.replace(/register\('JournalFull'[^\n]*\n?/, '');
  assert.ok(src.widgets.includes('JournalFullWidget.mjs'), 'the module is still on disk');
  assert.ok(!stripped.includes("register('JournalFull'"), 'the mutation must remove the registration');
  const r = audit({ ...t, shotSrc: { ...src, moduleText: stripped } });
  const hits = kinds(r, 'screenshot-unresolved').filter((h) => h.detail.key === 'journal');
  assert.equal(hits.length, 1, JSON.stringify(r.findings, null, 1));
  assert.equal(hits[0].detail.via, 'bridge');
});

test('a tile whose dashboard widget slot is removed is a finding', () => {
  const t = truth();
  const r = audit({ ...t, shotSrc: { ...shotSources(), dashboard: '<div id="dw-focus-grid"></div>' } });
  assert.equal(kinds(r, 'screenshot-unresolved').filter((h) => h.detail.key === 'skyline').length, 1);
});

test('a tile whose capture file was never committed is a finding', () => {
  const t = truth();
  const files = new Set(SCREENSHOT_TILES.map((x) => x.key));
  files.delete('forecast');
  const r = audit({ ...t, shotFiles: files });
  const hits = kinds(r, 'screenshot-missing');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].detail.key, 'forecast');
});

test('a declared surface that lost its tile is a finding (the six cannot shrink silently)', () => {
  const t = truth();
  const r = audit({ ...t, landing: t.landing.replace(shotTile('crew'), '') });
  assert.ok(kinds(r, 'screenshot-missing').some((h) => h.detail.key === 'crew'));
});

test('a tile that reverts to a hand-drawn <svg> mockup is a finding', () => {
  const t = truth();
  // Two shapes, because they are caught at different points: a tile with no
  // <img> at all is caught before its key is known (so the finding names the
  // label), and a tile that keeps its <img> but grows an inline drawing beside
  // it is caught after (so the finding names the surface).
  const bare = '        <figure class="screenshot-tile" role="img" aria-label="Trip Dashboard — a drawing">\n'
    + '          <svg class="screenshot-tile-svg" viewBox="0 0 320 200"><rect width="320" height="200"/></svg>\n'
    + '          <figcaption class="screenshot-overlay"><span data-i18n="screenshots.dashboard">x</span></figcaption>\n'
    + '        </figure>';
  const bareHits = kinds(audit({ ...t, landing: t.landing.replace(shotTile('dashboard'), bare) }), 'screenshot-drawing');
  assert.equal(bareHits.length, 1, JSON.stringify(bareHits, null, 1));
  assert.equal(bareHits[0].detail.key, undefined, 'no <img> means no key is knowable yet');
  assert.match(bareHits[0].detail.why, /no <img>/);

  const both = shotTile('crew').replace(
    '<figcaption class="screenshot-overlay">',
    '<svg class="screenshot-tile-svg" viewBox="0 0 320 200"><rect width="320" height="200"/></svg>\n'
    + '          <figcaption class="screenshot-overlay">');
  const bothHits = kinds(audit({ ...t, landing: t.landing.replace(shotTile('crew'), both) }), 'screenshot-drawing');
  assert.equal(bothHits.length, 1, JSON.stringify(bothHits, null, 1));
  assert.equal(bothHits[0].detail.key, 'crew');
});

test('a photo with no accessible name is a finding', () => {
  const t = truth();
  const r = audit({ ...t, landing: t.landing.replace(/aria-label="Trip Dashboard[^"]*"/, '') });
  assert.equal(kinds(r, 'screenshot-label').length, 1);
});

test('a photo with no alt attribute is a finding', () => {
  const t = truth();
  const r = audit({ ...t, landing: t.landing.replace('alt="" loading="lazy" decoding="async">\n          <figcaption class="screenshot-overlay">\n            <span class="screenshot-overlay-text" data-i18n="screenshots.crew">', 'loading="lazy">\n          <figcaption class="screenshot-overlay">\n            <span class="screenshot-overlay-text" data-i18n="screenshots.crew">') });
  assert.equal(kinds(r, 'screenshot-alt').length, 1);
});

test('a photo pointing outside assets/landing/ is a finding', () => {
  const t = truth();
  const r = audit({ ...t, landing: t.landing.replace('src="assets/landing/crew.webp"', 'src="https://example.test/crew.png"') });
  assert.equal(kinds(r, 'screenshot-src').length, 1);
});

test('a tile naming a surface the audit does not declare is a finding', () => {
  const t = truth();
  const r = audit({
    ...t,
    landing: t.landing.replace('assets/landing/crew.webp', 'assets/landing/some-new-panel.webp'),
    shotFiles: new Set([...SCREENSHOT_TILES.map((x) => x.key), 'some-new-panel']),
  });
  const hits = kinds(r, 'screenshot-unknown');
  assert.equal(hits.length, 1, JSON.stringify(r.findings, null, 1));
  assert.equal(hits[0].detail.key, 'some-new-panel');
});

test('a page with fewer tiles than the floor is a finding, not a quieter pass', () => {
  const t = truth();
  let landing = t.landing;
  for (const key of ['journal', 'crew']) landing = landing.replace(shotTile(key), '');
  const r = audit({ ...t, landing });
  assert.ok(kinds(r, 'floor').some((h) => h.detail.what === 'screenshot tiles measured'),
    JSON.stringify(r.findings, null, 1));
});

test('the screenshot rules describe a real corpus, not constants', () => {
  const t = truth();
  assert.equal(SCREENSHOT_TILES.length, SCREENSHOT_FLOOR);
  // Every declared key must be one the fixture page really renders, and every
  // `via` must be one the resolver actually implements.
  for (const tile of SCREENSHOT_TILES) {
    assert.ok(t.landing.includes('assets/landing/' + tile.key + '.webp'),
      'declared surface has no tile in the fixture: ' + tile.key);
    assert.ok(['canvas', 'panel', 'widget', 'bridge'].includes(tile.via),
      'unknown resolution route: ' + tile.via);
    // An unknown route must FAIL closed, never silently pass.
    if (!['canvas', 'panel', 'widget', 'bridge'].includes(tile.via)) {
      assert.equal(screenshotResolves(tile, shotSources()), false);
    }
  }
  assert.equal(screenshotResolves({ key: 'nope', via: 'panel' }, shotSources()), false);
  assert.equal(screenshotResolves({ key: 'nope', via: 'bridge' }, shotSources()), false);
  // The canvas route is the one that is NOT keyed by the tile name — the shell
  // has a single canvas, so its evidence is the element's existence. Its real
  // failure mode is therefore "the canvas is gone", not "the key is unknown",
  // and that is what is asserted here. Stated rather than hidden, because a
  // route that passes for any key is a route that cannot fail for the wrong
  // reason later.
  assert.equal(screenshotResolves({ key: 'dashboard', via: 'canvas' }, shotSources()), true);
  assert.equal(
    screenshotResolves({ key: 'dashboard', via: 'canvas' },
      { ...shotSources(), shellChrome: '<main data-slot="canvas"></main>' }),
    false);
});

// ── the marketing copy's non-numeric claims ─────────────────────────────────
// The numeric claims were countable: 20 advertised plugins against the
// catalogue, 185 keys in both locales. These four are not countable — "imports
// CSV", "no API key", "no gear splitting" are sentences about behaviour, and a
// copy edit can make one false with no number moving. Each test below removes
// exactly ONE fact and requires the gate to notice, and each also asserts the
// finding is ABSENT from the honest corpus: a rule that fires on clean input
// would be as useless as one that never fires.

/** Remove the line containing `needle` from one named source. The needle is a LITERAL. */
function dropFrom(src, key, needle) {
  const before = src[key];
  const lit = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const after = before.replace(new RegExp('^.*' + lit + '.*\\n', 'm'), '');
  assert.notEqual(after, before, 'the fixture no longer contains: ' + needle);
  return { ...src, [key]: after };
}

test('a forbidden phrase back in the English dict is a finding', () => {
  const t = truth();
  const landing = t.landing.replace(
    /'features\.crew\.desc': '[^']*',/,
    "'features.crew.desc': 'A roster with an activity profile per member and calorie and water maths.',");
  const r = audit({ ...t, landing });
  const hits = kinds(r, 'claim-forbidden');
  assert.ok(hits.length >= 1, 'the invented crew capability must be refused');
  assert.ok(hits.some((h) => h.detail.where === 'en'));
  assert.deepEqual(kinds(audit(t), 'claim-forbidden'), []);
});

test('an ENGLISH false sentence pasted into the SPANISH dict is a finding', () => {
  const t = truth();
  // The realistic slip is the English sentence being copied into the `es` block
  // and never translated. The phrase list is English-only by design (a second
  // per-language list is not something this gate can keep honest), so this is
  // the half of that hazard the gate DOES cover, and it is pinned here so the
  // limitation cannot quietly grow.
  const lines = [...t.landing.matchAll(/^\s*'features\.crew\.desc': '[^']*',$/gm)].map((m) => m[0]);
  assert.equal(lines.length, 2, 'the fixture declares the key in both locales');
  // Both lines are BYTE-IDENTICAL (the fixture's two dicts share one value map),
  // so a plain `replace` would rewrite the EN one and this test would pass for
  // the wrong reason. Splice the second occurrence by index instead.
  const first = t.landing.indexOf(lines[0]);
  const at = t.landing.indexOf(lines[1], first + lines[0].length);
  assert.ok(at > first, 'the es occurrence must follow the en one');
  const falseLine = lines[1].replace(/'[^']*',$/, "'A roster with an activity profile per member and calorie and water maths.',");
  assert.notEqual(falseLine, lines[1], 'the es value must actually change');
  const landing = t.landing.slice(0, at) + falseLine + t.landing.slice(at + lines[1].length);
  const r = audit({ ...t, landing });
  const hits = kinds(r, 'claim-forbidden');
  assert.ok(hits.some((h) => h.detail.where === 'es'),
    'an ES-dict copy of the false claim must be refused: ' + JSON.stringify(hits));
});

test('a forbidden phrase in the MARKUP fallback is a finding', () => {
  const t = truth();
  const landing = t.landing.replace(
    '<p data-i18n="features.crew.desc">Keep the roster honest.</p>',
    '<p data-i18n="features.crew.desc">Split the gear across the crew.</p>');
  const r = audit({ ...t, landing });
  const hits = kinds(r, 'claim-forbidden');
  assert.ok(hits.some((h) => h.detail.where === 'markup'), JSON.stringify(hits));
  assert.ok(hits.some((h) => /split/i.test(h.detail.matched)));
});

// Every declared predicate, with the ONE fact it reads removed. A predicate the
// suite cannot break is a predicate nobody has shown can fail.
const EVIDENCE_FAULTS = [
  ['map-keyless', 'map-needs-no-key', (s) => ({
    ...s, config: s.config.replace('https://{s}.tile.openstreetmap.org', 'https://tiles.example.com'),
  })],
  ['map-keyless', 'map-needs-no-key', (s) => ({
    ...s, config: s.config.replace('endpoint: \'https://nominatim.openstreetmap.org',
      'endpoint: \'https://geocode.example.com'),
  })],
  // A credentialed URL appearing anywhere in the config breaks the claim. Note
  // the credential must be INSIDE a URL — the predicate scans endpoint strings,
  // so a `?apiKey=` on a bare provider name is not what it claims to catch, and
  // a test row pretending otherwise would be a test that passes for the wrong
  // reason.
  ['map-keyless', 'map-needs-no-key', (s) => ({
    ...s, config: s.config.replace('https://api.open-meteo.com/v1/elevation', 'https://api.open-meteo.com/v1/elevation?key=SECRET'),
  })],
  ['ors-key-optional', 'map-needs-no-key', (s) => dropFrom(s, 'config', 'apiKeyStorageKey')],
  ['ors-key-optional', 'map-needs-no-key', (s) => ({
    ...s, config: s.config.replace('// PR-A3: legacy metadata', '// routing credentials'),
  })],
  ['gear-importer-csv-only', 'gear-importer-format', (s) => ({
    ...s, importer: s.importer.replace('accept=".csv"', 'accept=".json"'),
  })],
  // The one .csv,.json input becomes a lie the moment its host is included.
  ['gear-importer-csv-only', 'gear-importer-format', (s) => ({
    ...s, shell: s.shell.replace('</body></html>',
      "<script>include('src/components/AllGearManager.html');</script></body></html>"),
  })],
  ['gear-named-importers', 'gear-importer-format', (s) => ({
    ...s,
    importer: s.importer.replace('accept=".csv"', 'accept=".csv"'),
    gearData: s.gearData.replace(/PackWizard|LighterPack/g, 'a spreadsheet export'),
  })],
  ['crew-member-fields', 'crew-roster-only', (s) => dropFrom(s, 'crew', "emoji: '👤',")],
  ['crew-has-no-activity-profile', 'crew-roster-only', (s) => ({
    ...s, crew: s.crew.replace('  isActive: true,', "  isActive: true,\n  activityProfile: 'high',\n  kcal: 2400,"),
  })],
  // Even the mention alone flips it: a new capability deserves new copy, so the
  // gate reports rather than allowing the sentence to stay silently true-by-luck.
  ['crew-has-no-activity-profile', 'crew-roster-only', (s) => ({
    ...s, crew: s.crew.replace('function _planCrewTrip()', '// gearSplit: per-member split\nfunction _planCrewTrip()'),
  })],
  ['crew-opens-designer', 'crew-roster-only', (s) => dropFrom(s, 'crew', 'globalMountTripDesignerView')],
  ['crew-opens-designer', 'crew-roster-only', (s) => ({
    ...s, crew: s.crew.replace("globalShellMode.set('designing')", 'globalShellMode.set("viewing")'),
  })],
  // The availability check spans two lines, so this is deliberately NOT a
  // single-line drop: one line away still consults availability, and a fault
  // that leaves the predicate satisfied is worse than no fault at all.
  ['weather-is-key-gated', 'weather-keyless-live-not-promised', (s) => ({
    ...s, forecast: s.forecast.replace(/^.*PluginKeyAvailability.*\n/gm, ''),
  })],
  ['weather-is-key-gated', 'weather-keyless-live-not-promised', (s) => dropFrom(s, 'forecast', 'function _isWeatherDemo(')],
  // The gate that makes the whole weather claim necessary can be NEUTERED
  // instead of deleted — a body that always answers "live" satisfies an
  // existence check, which is why the predicate reads the verdict out of the
  // function rather than testing that it is there.
  ['weather-is-key-gated', 'weather-keyless-live-not-promised', (s) => ({
    ...s, forecast: s.forecast.replace('return !!(st && (st.available === false || st.demo === true));', 'return false;'),
  })],
  // …and the render path can stop branching on it, leaving a gate nothing uses.
  ['weather-is-key-gated', 'weather-keyless-live-not-promised', (s) => dropFrom(s, 'forecast', 'if (_isWeatherDemo()) {')],
];

test('removing any one evidence fact breaks exactly that claim', () => {
  assert.deepEqual(kinds(audit(truth()), 'claim-unsupported'), [],
    'the honest corpus must satisfy every predicate');
  for (const [i, [id, claim, mutate]] of EVIDENCE_FAULTS.entries()) {
    const t = truth();
    const r = audit({ ...t, claimSrc: mutate(claimSources()) });
    const hits = kinds(r, 'claim-unsupported');
    const mine = hits.filter((h) => h.detail.evidence === id);
    assert.equal(mine.length, 1,
      'row ' + i + ': removing the ' + id + ' fact should break exactly the ' + claim
      + ' claim once; got ' + JSON.stringify(hits.map((h) => h.detail)));
    assert.equal(mine[0].detail.claim, claim);
    assert.ok(mine[0].detail.why.length > 10, 'the finding must say why, not just that it failed');
  }
});

test('a claim sentence deleted from one locale is a finding', () => {
  const t = truth();
  const line = t.landing.match(/^\s*'features\.gear\.desc': '[^']*',$/m)[0];
  const r = audit({ ...t, landing: t.landing.replace(line + '\n', '') });
  const hits = kinds(r, 'claim-copy-missing');
  assert.deepEqual(hits.map((h) => [h.detail.claim, h.detail.key, h.detail.locale]),
    [['gear-importer-format', 'features.gear.desc', 'en']]);
});

test('a claim sentence reworded away from the claim is a finding', () => {
  const t = truth();
  const landing = t.landing.replace(
    /'features\.gear\.desc': '[^']*',/,
    "'features.gear.desc': 'Bring your own spreadsheet and we will take it from there.',");
  const r = audit({ ...t, landing });
  const hits = kinds(r, 'claim-reworded');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].detail.claim, 'gear-importer-format');
  assert.ok(hits[0].detail.got.length > 0, 'the finding must quote what the copy now says');
});

test('a subject that shrank below the evidence floor is a finding', () => {
  // Shaving a source to a stub also invalidates the predicates that read it, so
  // this asserts the FLOOR finding specifically rather than claiming to be the
  // only one: the floor is what distinguishes "this moved" from "this is empty".
  for (const key of Object.keys(CLAIM_FLOOR.evidenceChars)) {
    const t = truth();
    const claimSrc = { ...claimSources(), [key]: '// moved\n' };
    const hits = kinds(audit({ ...t, claimSrc }), 'claim-evidence-floor');
    assert.ok(hits.some((h) => h.detail.source === key),
      'a stub ' + key + ' must fail the evidence floor');
    assert.ok(hits.find((h) => h.detail.source === key).detail.floor === CLAIM_FLOOR.evidenceChars[key]);
  }
});

test('a crew panel that lost its member fields is a finding', () => {
  const t = truth();
  // Both member literals have to lose their fields: the floor counts field
  // literals anywhere in the panel, so dropping one line out of the second
  // literal would leave the count comfortably above six and prove nothing.
  let src = dropFrom(dropFrom(dropFrom(claimSources(), 'crew', 'memberId:'), 'crew', 'role:'), 'crew', 'weight:');
  src = dropFrom(src, 'crew', 'var m = member');
  const r = audit({ ...t, claimSrc: src });
  assert.ok(kinds(r, 'claim-evidence-floor').some((h) => h.detail.source === 'crew'),
    'a crew panel with almost no member fields must fail the member floor');
  assert.ok(kinds(r, 'claim-unsupported').some((h) => h.detail.evidence === 'crew-member-fields'));
});

test('a predicate no claim reaches is a finding (a claim table that stopped checking)', () => {
  const t = truth();
  // Dropping the weather claim strands `weather-is-key-gated`: the predicate is
  // still declared, but nothing asks it any more. That is the quietest way this
  // audit could go blind, so it is a finding rather than dead code.
  const claims = COPY_CLAIMS.filter((c) => c.id !== 'weather-keyless-live-not-promised');
  const r = audit({ ...t, claims });
  const hits = kinds(r, 'claim-probe-missing');
  assert.deepEqual(hits.map((h) => h.detail.evidence), ['weather-is-key-gated']);
  assert.deepEqual(kinds(audit(t), 'claim-probe-missing'), []);
});

test('a claim naming a predicate that does not exist is a finding', () => {
  const t = truth();
  const claims = COPY_CLAIMS.map((c) => (c.id === 'crew-roster-only'
    ? { ...c, evidence: [...c.evidence, 'crew-has-gear-splitting'] } : c));
  const r = audit({ ...t, claims });
  const hits = kinds(r, 'claim-evidence-missing');
  assert.deepEqual(hits.map((h) => [h.detail.claim, h.detail.evidence]),
    [['crew-roster-only', 'crew-has-gear-splitting']]);
  // Fail closed, not open: a typo in the table must not turn the other two
  // predicates of the same claim into unchecked sentences.
  assert.equal(kinds(r, 'claim-unsupported').length, 0);
});

test('a predicate that throws is a finding, not a crash and not a pass', () => {
  const t = truth();
  const evidence = { ...CLAIM_EVIDENCE, 'crew-opens-designer': () => { throw new Error('boom'); } };
  const r = audit({ ...t, evidence });
  const hits = kinds(r, 'claim-evidence-error');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].detail.evidence, 'crew-opens-designer');
  assert.match(hits[0].detail.error, /boom/);
});

test('the claim rules describe a real corpus, not constants', () => {
  const t = truth();
  const r = audit(t);
  assert.equal(r.measured.claims, COPY_CLAIMS.length);
  assert.equal(r.measured.claimEvidence, Object.keys(CLAIM_EVIDENCE).length);
  // Every predicate a claim names exists, and every declared predicate is named
  // by something — otherwise a claim is unchecked or a predicate is decoration.
  for (const claim of COPY_CLAIMS) {
    assert.ok(claim.evidence.length > 0, claim.id + ' asserts nothing');
    assert.ok(claim.copyKeys.length > 0, claim.id + ' locates no copy');
    for (const id of claim.evidence) {
      assert.equal(typeof CLAIM_EVIDENCE[id], 'function', claim.id + ' names a missing predicate: ' + id);
    }
  }
  const referenced = new Set(COPY_CLAIMS.flatMap((c) => c.evidence));
  for (const id of Object.keys(CLAIM_EVIDENCE)) {
    assert.ok(referenced.has(id), 'no claim asks for this predicate: ' + id);
  }
  // Every claim's copyKeys are declared in BOTH locales of the fixture and used
  // by its markup, so "the sentence vanished" is reachable as a fault.
  const used = new Set([...t.landing.matchAll(/data-i18n(?:-aria-label)?="([^"]+)"/g)].map((m) => m[1]));
  for (const claim of COPY_CLAIMS) {
    for (const key of claim.copyKeys) {
      assert.ok(used.has(key), claim.id + ' names a key the fixture never renders: ' + key);
      assert.notEqual(dictValue(dictBlock(t.landing, 'en'), key), null, claim.id + ' / ' + key + ' absent from en');
      assert.notEqual(dictValue(dictBlock(t.landing, 'es'), key), null, claim.id + ' / ' + key + ' absent from es');
    }
  }
  // The floors must sit below what the fixture measures, or they can never fire
  // on a real subject and only ever fire on a stub.
  const src = claimSources();
  for (const [key, floor] of Object.entries(CLAIM_FLOOR.evidenceChars)) {
    assert.ok(src[key].length > floor, 'floor ' + key + ' is not below the fixture: ' + src[key].length);
  }
  const members = src.crew.match(/\b(memberId|role|emoji|weight|type)\b\s*:/g)?.length ?? 0;
  assert.ok(members > CLAIM_FLOOR.members.crew, 'the member floor is not below the fixture: ' + members);
  // And each predicate must actually be satisfied by the corpus, so a
  // `claim-unsupported` assertion above is measuring a fault and not a lie.
  for (const [id, pred] of Object.entries(CLAIM_EVIDENCE)) {
    const res = pred(src);
    assert.equal(res.ok, true, id + ' is not satisfied by its own fixture: ' + res.why);
  }
});

test('a deleted claim source is retired by name, and anything else fails loudly', () => {
  // The regression: `src/legacy/AllGearManagerComponent.mjs` was deleted, and
  // reading it threw ENOENT out of the audit — so `check:gates` died at this
  // step and every gate queued after it never ran. One renamed file disarmed the
  // whole chain. The one subject that really was retired now reads as empty (the
  // predicate still proves the input is unreachable); every other missing source
  // is named in the error instead of taking the process down with a stack trace.
  const out = readClaimSources();
  assert.equal(out.legacyImporter, '', 'the retired legacy importer reads as absent');

  const realRead = fs.readFileSync;
  try {
    fs.readFileSync = (p) => {
      if (String(p).endsWith('CrewPanel.mjs')) {
        const err = new Error('ENOENT: no such file or directory');
        err.code = 'ENOENT';
        throw err;
      }
      return realRead.call(fs, p);
    };
    assert.throws(() => readClaimSources(), (err) => {
      assert.match(err.message, /claim source for "crew" is missing/);
      assert.match(err.message, /CrewPanel\.mjs/);
      return true;
    }, 'a renamed source is a broken audit, named specifically');
  } finally {
    fs.readFileSync = realRead;
  }
});

test('readClaimSources keys its overrides by SHORT name', () => {
  // The regression: the first version tested `p in opts` against the PATH, so
  // every override was ignored and eleven of eighteen mutations reported no
  // findings at all — a harness that looked like a failing gate.
  const out = readClaimSources({ crew: 'SHORT-NAME-OVERRIDE' });
  assert.equal(out.crew, 'SHORT-NAME-OVERRIDE');
  for (const key of ['config', 'crew', 'importer', 'legacyImporter', 'legacyImporterHost',
    'shell', 'forecast', 'gearData']) {
    assert.equal(typeof out[key], 'string', 'missing claim source: ' + key);
  }
});
