#!/usr/bin/env node
/**
 * scripts/audit-landing.mjs
 * ---------------------------------------------------------------------------
 * Blocking gate: THE LANDING PAGE MUST DESCRIBE THE APP THAT EXISTS.
 *
 * The measure that prompted it. The marketing page hand-writes its plugin list
 * — the app's own catalogue is generated from `fixtures/plugin-surfaces.json5` —
 * so it drifted silently: measured against
 * `src/components/PluginCatalog.generated.html`, the page listed 13 of the 21
 * user-facing plugins, **including no map at all** (the surface a hiker asks
 * about first), no Travel Tips, no Notifications, no Network Control. It also
 * named three plugins the app does not have ("Inspiration & Discovery",
 * "Lifetime Stats", "Activities"), and three copy claims were false:
 *
 *   ▪ "Coordinate crew, split gear" — CrewPanel has a roster, roles and body
 *     and pet weights; gear splitting does not exist (grep: no such code path).
 *   ▪ "imports CSV and JSON" — the gear importer accepts `.csv` only
 *     (`src/components/ImportDialog.html`: `accept=".csv"`).
 *   ▪ "In-App Map with OpenRouteService foot-hiking" — tiles, elevation and
 *     geocoding are keyless; the ORS key is optional and only draws route lines.
 *
 * What it measures:
 *
 *   ▪ `plugin-missing` — HARD. A user-facing plugin in the app's catalogue that
 *     the landing page never names. This is the exact drift it was written for.
 *   ▪ `plugin-unknown` — HARD. A plugin the landing page names that the app does
 *     not have. A marketing page that invents a feature is worse than one that
 *     under-lists.
 *   ▪ `tier-mismatch` — HARD. Same plugin, different tier badge. "PRO" on a
 *     Basic feature is a promise the app breaks on first login.
 *   ▪ `count-mismatch` — HARD. The numbers in the copy ("20 plugins", "5", "15")
 *     are read out of the catalogue and compared. Marketing arithmetic is the
 *     oldest lie on the web, and this one was fixable by counting.
 *   ▪ `i18n-missing` — HARD. A `data-i18n` key in the markup with no value in one
 *     locale. A key with no Spanish value silently renders English on a Spanish
 *     page, which is the failure nobody reports because the page "works".
 *   ▪ `i18n-dead` — HARD. A dict entry no key uses: two sources of truth for one
 *     string inside one dict, which is how the copy rots silently.
 *   ▪ `escaped-markup` — HARD. A literal `\u2014` in MARKUP. Inside the dict
 *     that sequence is a JS escape and renders as an em dash; in HTML it is six
 *     characters on screen, and it is what a crawler or a social scraper — none
 *     of which run the page's i18n walker — reads. Four shipped.
 *   ▪ `screenshot-*` — HARD. The six screenshot tiles are real captures of the
 *     app's own surfaces, so each one is re-resolved against the app: a tile
 *     whose subject no longer resolves (`screenshot-unresolved`), a tile with no
 *     capture file (`screenshot-missing`), a tile that has reverted to a
 *     hand-drawn mockup (`screenshot-drawing`), a tile with no accessible name
 *     (`screenshot-label`) or no `alt` (`screenshot-alt`). Four of the six had
 *     already drifted by the time they were measured — see SCREENSHOT_TILES.
 *   ▪ `floor` / `probe-missing` — anti-no-op, see FLOOR and REQUIRED below.
 *
 * Anti-no-op: a landing audit that finds nothing because it stopped parsing is
 * indistinguishable from a landing page that drifted back to correct. So there is
 * a FLOOR on what must have been measured (plugins, i18n keys) and NAMED PROBES
 * that must each still be found — including one plugin per tier and the four hero
 * statistics.
 *
 * Self-test: `node scripts/audit-landing.tests.js` (fixtures, never this file).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const LANDING = 'src/views/Landing.html';
export const CATALOGUE = 'src/components/PluginCatalog.generated.html';

/**
 * Plugins the app ships that the landing page deliberately does not advertise,
 * each with its reason. An exclusion is a DECISION and has to say what it is:
 * `sponsorslideshow` is a monetization surface, and a marketing page listing
 * "Sponsor Slideshow" among its free tools reads as an ad for an ad.
 */
export const EXCLUDED = {
  sponsorslideshow: 'monetization surface, not a user feature',
};

/** Infrastructure entries in the catalogue that are not user-facing plugins. */
const NON_PLUGINS = new Set(['system', 'statusBar', 'ultralight']);

/** Anti-no-op floor: the audit must have MEASURED at least this much. */
export const FLOOR = { plugins: 15, keys: 120 };

/**
 * Named probes: each must be found by the run, or the gate fails. Without these,
 * a parser that silently stops at the first `</ul>` reports a clean page.
 */
export const REQUIRED = {
  plugins: ['tripDialer', 'weather', 'map', 'gearManager', 'pitch', 'notifications'],
  keys: ['plugins.full.subtitle', 'features.title', 'hero.stat1.num', 'faq.q6', 'tiers.pro.f6'],
};

/**
 * The six screenshot tiles, and HOW EACH ONE RESOLVES IN THE APP.
 *
 * WHY THIS TABLE EXISTS
 * ---------------------
 * The tiles were six hand-drawn inline <svg> mockups. A drawing is a CLAIM
 * about the UI, and it drifts silently — measured, four of the six had already
 * drifted before this gate existed. The Skyline tile advertised "moon phase
 * visualization, sun arc, celestial timeline" while the Skyline widget has only
 * ever rendered daylight length, sunrise/solar-noon/sunset and the moon phase;
 * the Gear Optimizer tile advertised "a gear list with weight totals and
 * category color-coding" while the panel is a temperature-by-activity coverage
 * matrix; the Crew tile advertised a "shared gear list" the panel does not have;
 * and the Journal tile advertised "photo, text, mood rating, tags and a
 * conditions snapshot" while the surface is a ten-section day log with a
 * synthesis of rating/mood, distance, gear delta, hydration and nutrition.
 *
 * The tiles are now photographs (.freebuff/landing-screenshots.cjs captures the
 * real built app through e2e/harness.mjs), so the remaining failure mode is the
 * mirror image: the app renames or retires a surface and the photo keeps
 * advertising it. So each tile names HOW its subject is reached, and the gate
 * re-derives that from the app's own sources:
 *
 *   ▪ `panel`  — `globalRightInspector.registerPanel('<id>'` in index-shell.html
 *   ▪ `bridge` — a {Name}Full widget module that WidgetRegistry registers
 *   ▪ `widget` — a `data-widget="<Name>"` slot on the dashboard
 *   ▪ `canvas` — the shell canvas itself (dashboard mode)
 */
export const SCREENSHOT_TILES = [
  { key: 'dashboard', via: 'canvas' },
  { key: 'skyline', via: 'widget', widget: 'Skyline' },
  { key: 'gear-optimizer', via: 'panel' },
  { key: 'crew', via: 'panel' },
  { key: 'forecast', via: 'bridge' },
  // journal is BRIDGE-ONLY, not a registered panel: `registerPanel('journal'`
  // appears nowhere in src/ and is absent from all 41 registerPanel() calls in
  // the built bundle. It resolves through InspectorSlot's FullWidget bridge
  // (InspectorSlot.mjs:1240-1256), which registers the id permanently with
  // `_isBridge: true` the first time globalShowPanel('journal') runs — which
  // boot does, which is why a pristine page already lists it. Measured; see
  // .freebuff/journal-resolution.cjs.
  { key: 'journal', via: 'bridge' },
];

export const LANDING_SHOTS_DIR = 'src/assets/landing';
export const SCREENSHOT_FLOOR = 6;

// ── copy claims ─────────────────────────────────────────────────────────────
// WHY THIS EXISTS
// ---------------
// `plugin-missing` guards the plugin LIST because the list is generated. The
// prose is not generated from anything, so a sentence can assert a capability
// the app does not have and every toolchain stays silent — measured on this page
// before any of it was gated, in three separate rounds:
//
//   ▪ "Coordinate crew, **split gear**" — CrewPanel has a roster, roles and
//     weights. There is no gear splitting anywhere.
//   ▪ "imports CSV **and JSON**" — the SHIPPED importer accepts `.csv` only.
//     The `.csv,.json` input that does accept JSON lives in
//     `src/legacy/AllGearManagerComponent.mjs`, and `src/components/AllGearManager.html`
//     is included by nothing: the built page carries **0** copies of that input
//     and **1** of the `.csv` one. The claim was false, but only the *reachability*
//     made it false — a future edit that re-includes that file would make the copy
//     true and the sentence stale at the same time.
//   ▪ "an **activity profile per member** so nobody's calorie and water maths is
//     borrowed from someone else" — CrewPanel members store memberId, type, name,
//     imgUrl, email, role, emoji, weight, isActive, sortOrder, petSize, notes and
//     nothing else. No activity profile, no calories, no water maths exists in the
//     app for a crew member (the one `activityProfile` in the tree is the TRIP's,
//     in SponsorPresenter).
//
// So each claim below is a triple: the COPY that must be present, the EVIDENCE in
// the app that must back it, and — for claims about what the app does NOT do —
// the phrases that must never appear. The forbidden half is the one that does the
// real work: a drawing of the UI is replaced, but a SENTENCE nobody can check is
// the same failure wearing different clothes, and this is what puts it back under
// a gate.
//
// FAIL-CLOSED AND NOT VACUOUS
// ---------------------------
// Every evidence predicate reports what it MEASURED, not just a boolean, and
// `CLAIM_FLOOR` asserts those measurements are non-trivial. A predicate whose
// subject moved must fail, not quietly pass on an empty string: that is the
// difference between "the map needs no key" and "I could not find the map config".
export const CLAIM_FLOOR = {
  // Minimum SIZE of each source a predicate reads. A subject that moved (a
  // Config rewrite, a panel split into two files) must fail loudly rather than
  // let a predicate match against a stub it half-remembers.
  evidenceChars: { config: 4000, crew: 2000, importer: 400, forecast: 4000, gearData: 400, shell: 4000 },
  // Minimum count of crew member field literals the panel must still declare.
  // Six is well under the real number and well over the one a renamed panel
  // would leave behind.
  members: { crew: 6 },
};

const claimSourcePaths = {
  config: 'src/utils/Config.mjs',
  crew: 'src/panels/CrewPanel.mjs',
  importer: 'src/components/ImportDialog.html',
  // RETIRED (2026-12-05): the legacy gear-import component was deleted. Its host
  // (`legacyImporterHost`) no longer includes it and the shell never included the
  // host, so the only `.csv,.json` input that ever existed is gone. The key stays
  // so the predicate can say the retired input is still unreachable, and
  // RETIRED_SOURCE_KEYS below stops a deleted file from taking the audit down.
  legacyImporter: 'src/legacy/AllGearManagerComponent.mjs',
  legacyImporterHost: 'src/components/AllGearManager.html',
  shell: 'src/views/index-shell.html',
  forecast: 'src/views/widgets/ForecastFullWidget.mjs',
  gearData: 'src/components/gearClosetData.mjs',
};

/**
 * Claim subjects that may legitimately no longer exist on disk.
 *
 * A claim's evidence has to come from source, so a MISSING source is normally a
 * broken audit, not a passing claim: the path was renamed and the predicate would
 * be reading nothing. `src/legacy/AllGearManagerComponent.mjs` is the one subject
 * that really was deleted (see `claimSourcePaths`); reading it must yield an empty
 * string, not take this whole audit — and with it every gate queued after it in
 * `check:gates` — down with ENOENT.
 */
const RETIRED_SOURCE_KEYS = new Set(['legacyImporter']);

/**
 * Read every subject a claim's evidence predicate names. Injectable for the
 * self-test, exactly like `opts.landing`.
 */
export function readClaimSources(opts = {}) {
  const out = {};
  // Keyed by the SHORT name (`config`, `crew`, …), not the path. The first
  // version tested `p in opts` against the PATH, so every `opts.claimSrc`
  // override was silently ignored and eleven of eighteen mutations reported
  // "no findings at all" — a harness that looked like a failing gate.
  for (const [k, p] of Object.entries(claimSourcePaths)) {
    if (k in opts) { out[k] = opts[k]; continue; }
    try {
      out[k] = fs.readFileSync(path.join(ROOT, p), 'utf8');
    } catch (err) {
      if (RETIRED_SOURCE_KEYS.has(k)) { out[k] = ''; continue; }
      // Fail loudly and specifically: a renamed source is not evidence, and a
      // bare ENOENT stack trace never names the claim it disarmed.
      throw new Error('audit-landing: claim source for "' + k + '" is missing: ' + p
        + ' (a renamed or deleted source is not a passing claim — update claimSourcePaths)');
    }
  }
  return out;
}

/**
 * Evidence predicates. Each returns { ok, why, measured } where `measured` is a
 * number or string the floor can hold it to — a predicate that measured nothing
 * must not be able to report success.
 */
export const CLAIM_EVIDENCE = {
  /** Map tiles / geocoding / elevation are keyless: their endpoints carry no credential. */
  'map-keyless': (s) => {
    const tile = /url:\s*'https:\/\/\{s\}\.tile\.openstreetmap\.org/.test(s.config);
    const geo = /endpoint:\s*'https:\/\/nominatim\.openstreetmap\.org/.test(s.config);
    // No endpoint in the config may carry a key in its URL.
    const keyed = [...s.config.matchAll(/https?:\/\/[^\`'"\\s)]+/g)]
      .map((m) => m[0])
      .filter((u) => /apiKey=|apikey=|access_token=|token=|key=/i.test(u));
    return {
      ok: tile && geo && keyed.length === 0,
      why: tile && geo && keyed.length === 0
        ? 'tiles + geocoding are OpenStreetMap endpoints with no credential'
        : 'expected OSM tiles + Nominatim geocoding and NO credentialed endpoint'
          + (keyed.length ? '; found: ' + keyed.slice(0, 2).join(', ') : ''),
      measured: s.config.length,
    };
  },

  /** The OpenRouteService key is OPTIONAL metadata, not a client credential store. */
  'ors-key-optional': (s) => {
    const hasRouting = /routing:\s*\{[\s\S]{0,400}openrouteservice/i.test(s.config);
    // The config must carry no REQUIRED key: the ORS block is present and its
    // key reference is documented as legacy metadata.
    const legacyNoted = /apiKeyStorageKey/.test(s.config) && /legacy metadata/i.test(s.config);
    return {
      ok: hasRouting && legacyNoted,
      why: hasRouting && legacyNoted
        ? 'routing is configured and the key reference is legacy metadata (PR-A3)'
        : 'expected an OpenRouteService routing block whose key is legacy/optional metadata',
      measured: (s.config.match(/apiKeyStorageKey/g) || []).length,
    };
  },

  /** The shipped gear importer accepts CSV — and no shipped gear input accepts JSON. */
  'gear-importer-csv-only': (s) => {
    const accepts = [...s.importer.matchAll(/accept="([^"]*)"/g)].map((m) => m[1]);
    const acceptsCsv = accepts.some((a) => a.includes('.csv'));
    const acceptsJson = accepts.some((a) => /json/i.test(a));
    // The one input that DOES accept JSON must be unreachable: its owning module
    // is only reachable through a component the shell does not include.
    const legacyHost = s.legacyImporterHost || '';
    const legacyHasJson = /accept="[^"]*json/i.test(s.legacyImporter);
    const legacyReachable = /include\(\s*['"][^'"]*AllGearManager\.html['"]/.test(s.shell);
    return {
      ok: acceptsCsv && !acceptsJson && !(legacyHasJson && legacyReachable),
      why: acceptsCsv && !acceptsJson && !(legacyHasJson && legacyReachable)
        ? 'the shipped importer takes .csv and no shipped gear input takes JSON'
          + (legacyHasJson ? ' (a .csv,.json input exists in ' + claimSourcePaths.legacyImporter
            + ' but ' + claimSourcePaths.legacyImporterHost + ' is not included by the shell)' : '')
        : 'the shipped gear importer must accept .csv and must not accept JSON'
          + (legacyReachable && legacyHasJson ? '; the .csv,.json legacy input is REACHABLE again' : ''),
      measured: accepts.length,
    };
  },

  /** The copy's named third-party importers are ones the app actually handles. */
  'gear-named-importers': (s) => {
    const named = ['PackWizard', 'LighterPack'];
    const hit = named.filter((n) => new RegExp(n, 'i').test(s.gearData) || new RegExp(n, 'i').test(s.importer));
    return {
      ok: hit.length === named.length,
      why: hit.length === named.length
        ? 'the gear code names ' + named.join(' and ')
        : 'the copy names importers the gear code never mentions; missing: '
          + named.filter((n) => !hit.includes(n)).join(', '),
      measured: hit.length,
    };
  },

  /** Crew members carry the fields the copy attributes to them — and no more. */
  'crew-member-fields': (s) => {
    // The member literal the panel builds for itself is the canonical shape.
    const block = /members\.unshift\(\{[\s\S]{0,600}?\}\);/.exec(s.crew);
    const fields = ['memberId', 'type', 'name', 'role', 'emoji', 'weight', 'isActive', 'sortOrder'];
    const found = block ? fields.filter((f) => block[0].includes(f + ':')) : [];
    return {
      ok: !!block && found.length === fields.length,
      why: block && found.length === fields.length
        ? 'a crew member carries ' + found.length + '/' + fields.length + ' claimed fields'
        : 'expected a crew member literal carrying ' + fields.join(', '),
      measured: found.length,
    };
  },

  /** Crew has NO per-member activity/calorie/water profile — the claim that was false. */
  'crew-has-no-activity-profile': (s) => {
    // Scan the panel for the capability the copy used to assert.
    const invented = [
      /\bactivityProfile\b/, /\bmemberActivity\b/, /\bactivityLevel\b/,
      /\bkcal\b/i, /\bcalorie/i, /\bwaterNeed\b/, /\bwaterNeedPerDay\b/,
      /\bgearSplit\b/, /\bsplitGear\b/, /\bsharedGear\b/i,
    ];
    const found = invented.filter((re) => re.test(s.crew)).map(String);
    return {
      ok: found.length === 0,
      why: found.length === 0
        ? 'CrewPanel implements no per-member activity/calorie/water profile and no gear splitting'
        : 'CrewPanel now contains ' + found.join(', ') + ' — if that is a real new capability, '
          + 'the landing copy may now say so; if it is not, the copy must not claim it',
      measured: found.length,
    };
  },

  /** Crew really does open the trip designer, which the replacement copy promises. */
  'crew-opens-designer': (s) => {
    const opens = /globalMountTripDesignerView/.test(s.crew);
    const gated = /globalShellMode[\s\S]{0,80}set\(\s*'designing'/.test(s.crew);
    return {
      ok: opens && gated,
      why: opens && gated
        ? 'the crew Plan Trip action mounts the trip designer in designing mode'
        : 'expected the crew Plan Trip action to mount the trip designer',
      measured: (s.crew.match(/globalMountTripDesignerView/g) || []).length,
    };
  },

  /** Weather is key-gated in the app, so the page must not promise keyless LIVE weather. */
  'weather-is-key-gated': (s) => {
    const demoGate = /function _isWeatherDemo\(/.test(s.forecast);
    const viaAvailability = /PluginKeyAvailability/.test(s.forecast) || /WeatherDemoState/.test(s.forecast);
    // The gate must be ABLE to say "demo", not merely exist. An existence check
    // would keep passing for a body that always answers "live" — which is the
    // one change that makes keyless live weather REAL, and the one that must
    // unblock that copy instead of forbidding it forever. So the verdict is
    // read out of the function's own body, not the file.
    const body = /function _isWeatherDemo\(\)\s*\{([\s\S]{0,1500}?)\n\s{2}\}/.exec(s.forecast);
    const canSayDemo = !!body && /return\s+!{1,2}\(/.test(body[1]);
    // …and the render path must BRANCH on it, or demo data could never be
    // shown and the badge the copy has to be careful about does not exist.
    const branched = /if\s*\(\s*_isWeatherDemo\(\)\s*\)/.test(s.forecast);
    const ok = demoGate && viaAvailability && canSayDemo && branched;
    return {
      ok,
      why: ok
        ? 'the forecast widget renders DEMO data when the weather key is unavailable, '
          + 'so the page must not promise live weather without a key'
        : 'expected the forecast widget to gate on weather key availability and BRANCH on it'
          + (demoGate ? '' : ' (_isWeatherDemo is gone)')
          + (viaAvailability ? '' : ' (nothing consults PluginKeyAvailability)')
          + (canSayDemo ? '' : ' (the gate can no longer return a demo verdict)')
          + (branched ? '' : ' (nothing branches on _isWeatherDemo)')
          + ' — if that gate is gone, keyless weather may now be claimed',
      measured: (s.forecast.match(/_isWeatherDemo/g) || []).length,
    };
  },
};

/**
 * The claims themselves. `copy` locates the sentence in the dict; `evidence` must
 * all hold for it to be true; `forbids` are phrases the app does NOT support and
 * which must therefore never reappear in the marketing copy.
 */
export const COPY_CLAIMS = [
  {
    id: 'gear-importer-format',
    copyKeys: ['features.gear.desc', 'faq.a3'],
    requiresPhrase: /import a csv/i,
    evidence: ['gear-importer-csv-only', 'gear-named-importers'],
    note: '"Import a CSV from PackWizard or LighterPack" — the shipped importer takes .csv only',
  },
  {
    id: 'map-needs-no-key',
    copyKeys: ['features.map.desc', 'faq.a6'],
    requiresPhrase: /no\s*\n?\s*api key required|keyless/i,
    evidence: ['map-keyless', 'ors-key-optional'],
    note: '"no API key required for any of it" — tiles/geocoding are keyless, ORS is optional',
  },
  {
    id: 'crew-roster-only',
    copyKeys: ['features.crew.desc'],
    requiresPhrase: /roster honest/i,
    evidence: ['crew-member-fields', 'crew-has-no-activity-profile', 'crew-opens-designer'],
    note: 'the roster claims — and, since 2026-10, what the copy must NOT claim',
    forbids: [
      { phrase: /\bsplit(?:s|ting)?\s+(?:the\s+)?(?:gear|pack)\b/i, why: 'CrewPanel has no gear splitting' },
      { phrase: /\bactivity profile per (?:member|person)\b/i, why: 'no per-member activity profile exists' },
      { phrase: /\bcalorie and water\b/i, why: 'no per-member calorie or water maths exists' },
      { phrase: /\bimports? CSV and JSON\b/i, why: 'the shipped importer takes .csv only' },
    ],
  },
  {
    id: 'weather-keyless-live-not-promised',
    copyKeys: ['hero.stat2.label', 'features.weather.desc', 'faq.a6'],
    requiresPhrase: null,
    evidence: ['weather-is-key-gated'],
    note: 'the app gates weather on key availability, so no copy may promise keyless LIVE weather',
    forbids: [
      { phrase: /\blive (?:weather|forecast)s?\b[^.]{0,40}\bno (?:api )?key\b/i,
        why: 'weather falls back to DEMO data without a key (ForecastFullWidget._isWeatherDemo)' },
      { phrase: /\b(?:weather|forecast)[^.]{0,40}\b(?:needs?|requires?) no (?:api )?key\b/i,
        why: 'the weather plugin renders a DEMO DATA badge without a key' },
    ],
  },
];

/**
 * Does the tile's subject still resolve in the app? Everything is derived from
 * source, never from a hand-maintained list of "known good" surfaces — that list
 * would be the drift the gate exists to catch.
 */
export function screenshotResolves(tile, src) {
  if (tile.via === 'canvas') {
    // <main id="shell-canvas"> lives in the shell chrome, not index-shell.html.
    //
    // THE ONE ROUTE NOT KEYED BY THE TILE NAME, and deliberately so: the shell
    // has exactly one canvas, so there is nothing to match a name against. Its
    // evidence is the element's existence, which means this route would pass for
    // ANY key — stated here, and pinned by a self-test that asserts both the
    // positive and the "canvas is gone" negative, so the limitation is a recorded
    // property rather than a silent hole. The other three routes all fail closed
    // on an unknown key (also self-tested).
    return /id="shell-canvas"/.test(src.shellChrome);
  }
  if (tile.via === 'panel') {
    return src.indexShell.includes("registerPanel('" + tile.key + "'");
  }
  if (tile.via === 'widget') {
    return src.dashboard.includes('data-widget="' + tile.widget + '"');
  }
  if (tile.via === 'bridge') {
    const mod = tile.key.charAt(0).toUpperCase() + tile.key.slice(1) + 'FullWidget.mjs';
    // The module must exist AND publish itself to WidgetRegistry under the
    // name the bridge looks up — a module that exists but never registers
    // (SkylineFullWidget.mjs is exactly that case: included by nothing, and
    // `WidgetRegistry.has('SkylineFull')` measures false) is NOT a surface.
    if (!src.widgets.includes(mod)) return false;
    return src.moduleText.includes("WidgetRegistry.register('" + tile.key.charAt(0).toUpperCase() + tile.key.slice(1) + "Full'");
  }
  return false;
}

/** The `<figure class="screenshot-tile">` blocks, with their image and label. */
export function parseScreenshotTiles(html) {
  const out = [];
  const re = /<figure class="screenshot-tile"([^>]*)>([\s\S]*?)<\/figure>/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    const attrs = m[1];
    const inner = m[2];
    const label = /aria-label="([^"]*)"/.exec(attrs);
    const img = /<img\b([^>]*)>/.exec(inner);
    const srcAttr = img ? /src="([^"]*)"/.exec(img[1]) : null;
    out.push({
      label: label ? label[1] : '',
      img: srcAttr ? srcAttr[1] : null,
      altAttr: img ? /\balt="([^"]*)"/.exec(img[1]) : null,
      lazy: img ? /\bloading="lazy"/.test(img[1]) : false,
      inlineSvg: /<svg[\s\S]*?<\/svg>/.test(inner),
      caption: /data-i18n="([^"]+)"/.exec(inner),
    });
  }
  return out;
}

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&rsquo;': '\u2019', '&mdash;': '\u2014', '&middot;': '\u00b7', '&nbsp;': ' ' };
export const decodeEntities = (s) => s.replace(/&[a-z]+;/g, (m) => (m in ENTITIES ? ENTITIES[m] : m));

/** Parse the generated catalogue the same way `build-plugin-catalog.mjs` writes it. */
export function parseCatalogue(text) {
  const out = [];
  for (const chunk of text.split('{ id: "').slice(1)) {
    const id = chunk.slice(0, chunk.indexOf('"'));
    const pick = (k) => {
      const m = new RegExp(k + ': "([^"]*)"').exec(chunk);
      return m ? m[1] : '';
    };
    out.push({
      id,
      label: pick('label'),
      icon: pick('icon'),
      tier: pick('tier'),
      location: pick('location'),
      isDeveloper: /\bisDeveloper: true/.test(chunk),
    });
  }
  return out;
}

/**
 * Every plugin entry the landing page renders — the six showcase tiles and the
 * twenty catalogue lines. Each block is parsed on its OWN: one greedy regex over
 * the document matched the first tile and stopped (measured).
 */
export function parseLandingEntries(html) {
  const out = [];
  const grab = (block, kind) => {
    const nameM = kind === 'tile'
      ? /class="plugin-tile-name"[^>]*><span[^>]*>([^<]*)</.exec(block)
      : /class="plugin-line-name"[^>]*>([^<]*)</.exec(block);
    if (!nameM) return;
    const descM = kind === 'tile'
      ? /class="plugin-tile-desc"[^>]*>([^<]*)</.exec(block)
      : /class="plugin-line-desc"[^>]*>([^<]*)</.exec(block);
    out.push({
      kind,
      name: decodeEntities(nameM[1]).trim(),
      tier: (new RegExp('class="plugin-(?:line|tile)-(?:tier|meta) (basic|pro)"').exec(block) || [])[1],
      desc: decodeEntities((descM || [])[1] || '').trim(),
    });
  };
  for (const m of html.matchAll(/<li class="plugin-line"[\s\S]*?<\/li>/g)) grab(m[0], 'line');
  for (const m of html.matchAll(/<article class="plugin-tile-showcase"[\s\S]*?<\/article>/g)) grab(m[0], 'tile');
  return out;
}

/** The catalogue lines only — the showcase is a six-tile teaser, not coverage. */
export const catalogueLines = (entries) => entries.filter((e) => e.kind === 'line');

const norm = (s) => s.toLowerCase().replace(/[^a-z]/g, '');

/** Match a landing label to a catalogue plugin by label (or a stable substring). */
export function matchPlugin(label, plugins) {
  const k = norm(label);
  if (!k) return null;
  return plugins.find((p) => norm(p.label) === k)
    || plugins.find((p) => norm(p.label).includes(k) && k.length >= 6)
    || plugins.find((p) => k.includes(norm(p.label)) && norm(p.label).length >= 6)
    || null;
}

/** Flat dotted keys declared in one locale block of the inline dict. */
export function dictKeys(block) {
  const out = new Map();
  for (const m of block.matchAll(/(['"]?)([A-Za-z][\w]*(?:\.[A-Za-z][\w]*)+)\1\s*:\s*'/g)) {
    out.set(m[2], m.index);
  }
  return out;
}

/**
 * The STRING value of a flat dict key inside a locale block, with `\uXXXX`
 * escapes resolved. `dictKeys` deliberately returns key -> INDEX (the i18n
 * rules only ever ask "does this key exist"), but a copy claim has to read the
 * sentence it is judging, so it needs the value too.
 */
export function dictValue(blockText, key) {
  const k = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp("(?:'|\")" + k + "(?:'|\")\\s*:\\s*'((?:[^'\\\\]|\\\\.)*)'").exec(blockText);
  if (!m) return null;
  return m[1].replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

export function runAudit(opts = {}) {
  const landingText = opts.landing ?? fs.readFileSync(path.join(ROOT, LANDING), 'utf8');
  const catalogueText = opts.catalogue ?? fs.readFileSync(path.join(ROOT, CATALOGUE), 'utf8');
  const findings = [];
  const add = (kind, detail) => findings.push({ kind, detail });

  // ── the app's catalogue ──────────────────────────────────────────────────
  const all = parseCatalogue(catalogueText);
  const plugins = all.filter((p) => !NON_PLUGINS.has(p.id) && !p.isDeveloper);
  const required = plugins.filter((p) => !EXCLUDED[p.id]);
  const byId = new Map(plugins.map((p) => [p.id, p]));

  // ── what the page claims ─────────────────────────────────────────────────
  const entries = parseLandingEntries(landingText);
  const lines = catalogueLines(entries);
  const covered = new Set();
  for (const e of entries) {
    const hit = matchPlugin(e.name, plugins);
    if (!hit) { add('plugin-unknown', { name: e.name, kind: e.kind }); continue; }
    covered.add(hit.id);
    if (e.tier && hit.tier !== e.tier) {
      add('tier-mismatch', { name: e.name, page: e.tier, app: hit.tier, kind: e.kind });
    }
  }
  for (const p of required) {
    if (!covered.has(p.id)) add('plugin-missing', { id: p.id, label: p.label, tier: p.tier });
  }

  // ── the numbers in the copy ──────────────────────────────────────────────
  const basicCount = required.filter((p) => p.tier === 'basic').length;
  const proCount = required.filter((p) => p.tier === 'pro').length;
  const claimedTotal = /'plugins\.full\.subtitle':\s*'([^']*)'/.exec(landingText);
  const claimedHero = /'hero\.stat1\.num':\s*'([^']*)'/.exec(landingText);
  const claimedBasic = /'plugins\.full\.subtitle':\s*'[^']*?(\d+)\s*;/.exec(landingText);
  const claimedPro = /'plugins\.full\.subtitle':\s*'[^']*?(\d+)\s*(?:plugins|—|-)/.exec(landingText);
  const numOf = (m, i) => (m ? Number((m[i] || '').replace(/\D/g, '')) : null);
  if (claimedTotal && !new RegExp('\\b' + required.length + '\\b').test(claimedTotal[1])) {
    add('count-mismatch', { what: 'plugins.full.subtitle total', expected: required.length, found: claimedTotal[1].slice(0, 60) });
  }
  if (claimedHero && Number(claimedHero[1]) !== required.length) {
    add('count-mismatch', { what: 'hero.stat1.num', expected: required.length, found: claimedHero[1] });
  }
  const basicClaimed = /show(?:s)?\s+(\d+)/i.exec((claimedTotal || [])[1] || '');
  if (basicClaimed && Number(basicClaimed[1]) !== basicCount) {
    add('count-mismatch', { what: 'Basic plugin count', expected: basicCount, found: Number(basicClaimed[1]) });
  }
  const proClaimed = /other\s+(\d+)/i.exec((claimedTotal || [])[1] || '');
  if (proClaimed && Number(proClaimed[1]) !== proCount) {
    add('count-mismatch', { what: 'Pro plugin count', expected: proCount, found: Number(proClaimed[1]) });
  }
  // The tier cards enumerate plugins by name; a Basic feature named only under
  // Pro is a promise the Settings switch does not keep. Matched on the WHOLE
  // label, not a word of it: matching the first word reported all three Basic
  // plugins as Pro features because `tiers.pro.f2` legitimately contains "Trip
  // Designer" (six false findings), and matching the LAST word reported
  // "Detailed Forecast" as Pro because `tiers.pro.f4` lists "Lunar Forecast"
  // (one more). Free prose needs an exact phrase.
  for (const key of ['tiers.pro.f2', 'tiers.pro.f3', 'tiers.pro.f4', 'tiers.pro.f5', 'tiers.pro.f6']) {
    const m = new RegExp("'" + key + "':\\s*'([^']*)'").exec(landingText);
    if (!m) continue;
    const card = decodeEntities(m[1]);
    for (const p of required.filter((x) => x.tier === 'basic')) {
      const phrase = p.label.replace(/\s+/g, ' ').trim();
      if (new RegExp('\\b' + phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(card)) {
        add('tier-mismatch', { name: p.label, page: 'listed under Pro (' + key + ')', app: 'basic' });
      }
    }
  }

  // ── i18n coverage, both locales ──────────────────────────────────────────
  const used = new Set();
  for (const m of landingText.matchAll(/data-i18n(?:-aria-label|-title|-placeholder|-alt)?="([^"]+)"/g)) used.add(m[1]);
  const dictAt = landingText.indexOf('i18nDict');
  const enAt = landingText.indexOf('en:', dictAt);
  const esAt = landingText.indexOf('es:', enAt);
  const en = dictAt === -1 || enAt === -1 || esAt === -1
    ? new Map()
    : dictKeys(landingText.slice(enAt, esAt));
  const es = esAt === -1 ? new Map() : dictKeys(landingText.slice(esAt));
  for (const k of used) {
    if (!en.has(k)) add('i18n-missing', { key: k, locale: 'en' });
    if (!es.has(k)) add('i18n-missing', { key: k, locale: 'es' });
  }
  for (const k of en.keys()) if (!used.has(k)) add('i18n-dead', { key: k, locale: 'en' });
  for (const k of es.keys()) if (!used.has(k)) add('i18n-dead', { key: k, locale: 'es' });

  // ── escapes that reach the reader ────────────────────────────────────────
  // Real script blocks are the ones that start a line: this file contains the
  // four-character sequence `<script>` in PROSE, so a naive `<script…</script>`
  // strip swallows 49 KB of markup (measured) and reports zero.
  let inScript = false;
  const markup = landingText.split('\n').filter((line) => {
    const opens = /^\s*<script[\s>]/.test(line);
    const closes = /^\s*<\/script>/.test(line);
    if (inScript) { if (closes) inScript = false; return false; }
    if (opens) { inScript = !closes; return false; }
    return true;
  }).join('\n');
  for (const m of markup.matchAll(new RegExp('\\\\u[0-9a-fA-F]{4}', 'g'))) {
    add('escaped-markup', { sequence: m[0], context: markup.slice(Math.max(0, m.index - 40), m.index + 8).replace(/\s+/g, ' ') });
  }

  // ── the screenshot tiles ────────────────────────────────────────────────
  // Six photographs of real surfaces. Each one is only honest if the app still
  // HAS the surface it shows, so every tile is re-resolved against the app's
  // own sources, and every referenced file must exist in the source tree.
  const shots = parseScreenshotTiles(landingText);
  // `opts.shotSrc` exists so the self-test can mutate resolution without
  // touching a shared source file: the same reason `opts.landing` /
  // `opts.catalogue` are already injectable.
  const shotSrc = opts.shotSrc ?? {
    indexShell: fs.readFileSync(path.join(ROOT, 'src/views/index-shell.html'), 'utf8'),
    shellChrome: fs.readFileSync(path.join(ROOT, 'src/shell/chrome/Shell.html'), 'utf8'),
    dashboard: fs.readFileSync(path.join(ROOT, 'src/views/DashboardView.mjs'), 'utf8'),
    widgets: fs.readdirSync(path.join(ROOT, 'src/views/widgets')).join('\n'),
    // Concatenated module bodies, so the bridge check can confirm a {Name}Full
    // module actually calls WidgetRegistry.register('{Name}Full') rather than
    // merely existing on disk.
    moduleText: fs.readdirSync(path.join(ROOT, 'src/views/widgets'))
      .filter((f) => f.endsWith('.mjs') && !f.endsWith('.tests.js'))
      .map((f) => fs.readFileSync(path.join(ROOT, 'src/views/widgets', f), 'utf8'))
      .join('\n'),
  };
  // Which capture files exist. Overridable for the same reason.
  const shotFiles = opts.shotFiles ?? new Set(
    fs.existsSync(path.join(ROOT, LANDING_SHOTS_DIR))
      ? fs.readdirSync(path.join(ROOT, LANDING_SHOTS_DIR)).map((f) => f.replace(/\.webp$/, ''))
      : []
  );
  const shotKeys = new Set();
  for (const tile of shots) {
    if (!tile.img) {
      add('screenshot-drawing', { label: tile.label, why: 'no <img> in the tile' });
      continue;
    }
    const m = /^assets\/landing\/([a-z0-9-]+)\.webp$/.exec(tile.img);
    if (!m) {
      add('screenshot-src', { label: tile.label, src: tile.img, why: 'expected assets/landing/<surface>.webp' });
      continue;
    }
    const key = m[1];
    shotKeys.add(key);
    const declared = SCREENSHOT_TILES.find((t) => t.key === key);
    if (!declared) {
      add('screenshot-unknown', { key, why: 'not a declared surface' });
    } else if (!screenshotResolves(declared, shotSrc)) {
      add('screenshot-unresolved', {
        key, via: declared.via,
        why: declared.via === 'panel' ? 'no registerPanel(\'' + key + '\') in index-shell.html'
          : declared.via === 'widget' ? 'no data-widget="' + declared.widget + '" slot on the dashboard'
            : declared.via === 'bridge' ? 'no ' + key + 'FullWidget.mjs that registers WidgetRegistry \'' + key.charAt(0).toUpperCase() + key.slice(1) + 'Full\''
              : 'no #shell-canvas in the shell chrome',
      });
    }
    if (!shotFiles.has(key)) {
      add('screenshot-missing', { key, why: 'no ' + LANDING_SHOTS_DIR + '/' + key + '.webp' });
    }
    if (!tile.altAttr) add('screenshot-alt', { key, why: '<img> has no alt attribute' });
    if (!tile.label.trim()) add('screenshot-label', { key, why: 'figure has no aria-label, so the photo has no accessible name' });
    if (tile.inlineSvg) {
      add('screenshot-drawing', { key, why: 'tile still contains an inline <svg> mockup' });
    }
  }
  for (const t of SCREENSHOT_TILES) {
    if (!shotKeys.has(t.key)) add('screenshot-missing', { key: t.key, why: 'declared surface has no tile' });
  }

  // ── the copy claims ──────────────────────────────────────────────────────
  // The prose is hand-written, so nothing else in the toolchain can tell a
  // sentence that describes the app from one that describes a product the team
  // wishes they had. Each claim is checked three ways: its sentence must still be
  // locatable (so a reword cannot silently retire the check), every evidence
  // predicate must hold against the app's own sources, and every forbidden
  // phrase — the capabilities this app does NOT have — must stay out of the copy.
  //
  // SCOPE, STATED PLAINLY: the forbidden phrases are authored in English and are
  // matched against the markup AND both locale blocks, which reliably catches an
  // English sentence pasted into the Spanish dict. A NEW false sentence written
  // from scratch in Spanish is a review question this gate cannot answer without
  // a second phrase list per language; `i18n-missing` keeps the two locales in
  // step, so the sentence at least cannot exist in one language and not the other.
  const claimSrc = readClaimSources(opts.claimSrc ?? {});
  const enBlock = dictAt === -1 || enAt === -1 || esAt === -1 ? '' : landingText.slice(enAt, esAt);
  const esBlock = esAt === -1 ? '' : landingText.slice(esAt);
  const evidenceUsed = new Set();
  // Both tables are injectable for the self-test, exactly like `opts.landing`.
  // Without that, `claim-evidence-missing` (a claim naming a predicate that does
  // not exist) and `claim-probe-missing` (a predicate no claim reaches) were
  // unreachable branches — the two ways this half of the audit could stop
  // checking anything, which is the failure the file is written against.
  const claims = opts.claims ?? COPY_CLAIMS;
  const evidenceTable = opts.evidence ?? CLAIM_EVIDENCE;
  for (const claim of claims) {
    // 1. The claim's own sentence must still exist, in both locales.
    const found = [];
    for (const key of claim.copyKeys) {
      const enVal = dictValue(enBlock, key);
      const esVal = dictValue(esBlock, key);
      if (enVal == null) {
        add('claim-copy-missing', { claim: claim.id, key, locale: 'en' });
      } else {
        found.push(enVal);
      }
      if (esVal == null) add('claim-copy-missing', { claim: claim.id, key, locale: 'es' });
    }
    // 2. The English sentence must still make the claim the rule is about.
    const joined = found.join('   ');
    if (claim.requiresPhrase && found.length && !claim.requiresPhrase.test(joined)) {
      add('claim-reworded', {
        claim: claim.id, keys: claim.copyKeys, expect: String(claim.requiresPhrase),
        got: joined.replace(/\s+/g, ' ').slice(0, 90),
        why: 'the sentence no longer matches this rule; update the rule or the copy deliberately',
      });
    }
    // 3. The evidence must hold.
    for (const id of claim.evidence) {
      evidenceUsed.add(id);
      const pred = evidenceTable[id];
      if (typeof pred !== 'function') {
        // An unknown predicate must FAIL, never silently pass: a typo in the
        // table would otherwise turn a claim into an unchecked sentence.
        add('claim-evidence-missing', { claim: claim.id, evidence: id });
        continue;
      }
      let res;
      try { res = pred(claimSrc); }
      catch (e) { add('claim-evidence-error', { claim: claim.id, evidence: id, error: String(e && e.message) }); continue; }
      if (!res || res.ok !== true) {
        add('claim-unsupported', { claim: claim.id, evidence: id, why: (res && res.why) || 'predicate returned no verdict' });
      }
    }
    // 4. The capabilities the app does NOT have must stay unclaimed.
    for (const f of claim.forbids || []) {
      for (const [where, text] of [['markup', markup], ['en', enBlock], ['es', esBlock]]) {
        const m = f.phrase.exec(text);
        if (m) {
          add('claim-forbidden', {
            claim: claim.id, where, matched: m[0],
            why: f.why,
            context: text.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40).replace(/\s+/g, ' '),
          });
        }
      }
    }
  }

  // ── anti-no-op ───────────────────────────────────────────────────────────
  if (plugins.length < FLOOR.plugins) {
    add('floor', { what: 'catalogue plugins measured', measured: plugins.length, floor: FLOOR.plugins });
  }
  if (used.size < FLOOR.keys) {
    add('floor', { what: 'data-i18n keys measured', measured: used.size, floor: FLOOR.keys });
  }
  for (const id of REQUIRED.plugins) {
    if (byId.has(id) && !covered.has(id)) add('probe-missing', { what: 'plugin', id });
  }
  for (const key of REQUIRED.keys) {
    if (!used.has(key)) add('probe-missing', { what: 'i18n key', key });
  }
  if (shots.length < SCREENSHOT_FLOOR) {
    add('floor', { what: 'screenshot tiles measured', measured: shots.length, floor: SCREENSHOT_FLOOR });
  }
  // Every declared evidence predicate must be REACHED by some claim, and must
  // have measured a non-trivial subject. A predicate nothing calls, or one whose
  // subject moved and now measures nothing, must fail — otherwise the claim
  // table quietly stops checking anything, which is the failure this whole file
  // is written against.
  for (const id of Object.keys(evidenceTable)) {
    if (!evidenceUsed.has(id)) add('claim-probe-missing', { evidence: id });
  }
  for (const [key, floor] of Object.entries(CLAIM_FLOOR.evidenceChars)) {
    const got = (claimSrc[key] || '').length;
    if (got < floor) {
      add('claim-evidence-floor', { source: key, measured: got, floor });
    }
  }
  for (const [key, floor] of Object.entries(CLAIM_FLOOR.members)) {
    const got = (claimSrc[key] || '').match(/\b(memberId|role|emoji|weight|type)\b\s*:/g)?.length ?? 0;
    if (got < floor) {
      add('claim-evidence-floor', { source: key, measured: got, floor });
    }
  }

  return {
    findings,
    measured: {
      plugins: plugins.length,
      advertised: required.length,
      listed: lines.length,
      tiles: entries.length - lines.length,
      basic: basicCount,
      pro: proCount,
      keys: used.size,
      en: en.size,
      es: es.size,
      screenshots: shots.length,
      claims: claims.length,
      claimEvidence: Object.keys(evidenceTable).length,
    },
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const json = process.argv.includes('--json');
  const { findings, measured } = runAudit();
  if (json) {
    console.log(JSON.stringify({ findings, measured }, null, 2));
  } else {
    console.log('[audit:landing] ' + measured.plugins + ' app plugin(s), ' + measured.advertised + ' advertised, '
      + measured.listed + ' listed + ' + measured.tiles + ' tiles; ' + measured.basic + ' basic / ' + measured.pro + ' pro; '
      + measured.keys + ' i18n key(s) (en ' + measured.en + ' / es ' + measured.es + '); '
      + measured.screenshots + ' screenshot tile(s), all resolved against the app; '
      + measured.claims + ' copy claim(s) over ' + measured.claimEvidence + ' evidence predicate(s)');
    for (const f of findings) console.log('  ✗ ' + f.kind + '  ' + JSON.stringify(f.detail));
    if (!findings.length) console.log('✓ the landing page describes the app that exists.');
    else console.log('✗ audit:landing: ' + findings.length + ' finding(s)');
  }
  process.exit(findings.length ? 1 : 0);
}
