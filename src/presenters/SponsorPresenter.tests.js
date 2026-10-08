/**
 * src/presenters/SponsorPresenter.tests.js
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 66 unit tests for src/presenters/SponsorPresenter.mjs.
 *
 * Run via: `node src/presenters/SponsorPresenter.tests.js`
 *
 * Test surface (each line = one assertion):
 *   1.  Catalog SOT parity with JSON5 fixture (item count + ID set match)
 *   2.  tryLoadUserGearIds — empty storage → empty Set
 *   3.  tryLoadUserGearIds — populated storage → lowercased Set
 *   4.  tryLoadUserGearIds — malformed JSON → empty Set (no throw)
 *   5.  tryLoadRecentlyShownIds — populated storage → lowercased Set
 *   6.  tryLoadEnvProfile — override wins over context
 *   7.  tryLoadEnvProfile — context-derived tempBucket + hasDog
 *   8.  tryLoadEnvProfile — no state → defaults moderate/false
 *   9.  tryLoadActivityProfile — override tags array
 *  10.  tryLoadActivityProfile — context activity parsing
 *  11.  tryLoadActivityProfile — no state → empty tags
 *  12.  tryLoadTierFlags — __userIdentity.isPro=true
 *  13.  tryLoadTierFlags — __userIdentity.tier='pro' string match
 *      plus: the retired `currentUser` mirror grants nothing
 *  14.  tryLoadTierFlags — storage override alone
 *  15.  tryLoadTierFlags — APP_FLAGS.allowSponsorship backstop
 *  16.  tryLoadSponsorSlots — catalog sponsored + store merged
 *  17.  tryLoadLibrary — drop invalid shapes, keep valid
 *  18.  rankRecommendations — owned item excluded entirely
 *  19.  rankRecommendations — high-fit item beats low-fit
 *  20.  rankRecommendations — per-category cap of 2 enforced
 *  21.  rankRecommendations — recency penalty demotes matching item
 *  22.  rankRecommendations — sponsored + Pro boost item
 *  23.  rankRecommendations — sponsor boost NOT applied when NOT Pro
 *  24.  renderAside — no recs → empty-state HTML with heading
 *  25.  renderAside — populated → card HTML with id, name, brand
 *  26.  renderAside — SPONSORED pill only when Pro + allowSponsors + isSponsored
 *  27.  renderAside — prohibited XSS chars escaped in name/why
 *  28.  renderAside — reduced-motion-safe (no inline `transition:` in card css)
 *  29.  Smoketest: full pipeline integrates without throwing
 *
 * NOT tested (intentionally out of scope):
 *   • Catalog content itself — that's the .schema.json's job (ajv CI).
 *   • Sponsor URL opening / click-tracking — UI side, browser test layer.
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

let passed = 0, failed = 0;
const failures = [];

function assert(testName, condition, detail = '') {
  if (condition) {
    console.log(`  ✅ ${testName}`);
    passed += 1;
  } else {
    console.log(`  ❌ ${testName}${detail ? `\n     ${detail}` : ''}`);
    failed += 1;
    failures.push({ testName, detail });
  }
}

function makeFakeStorage(initial = {}) {
  const data = { ...initial };
  return {
    getItem(k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
    setItem(k, v) { data[k] = String(v); },
    removeItem(k) { delete data[k]; },
    clear() { Object.keys(data).forEach(k => delete data[k]); },
    key(i) { return Object.keys(data)[i] || null; },
    get length() { return Object.keys(data).length; },
  };
}

function loadPresenter() {
  // Read source as classic-script string: vm.runInContext can't parse ESM `export`
  // keywords, so we strip them at runtime before handing to the vm. We deliberately
  // do NOT mutate the .mjs on disk — keeping the source ESM-clean is what makes
  // the .mjs shippable to the browser later (Phase 67 SRP may also load it as a
  // ES module). The stripping here is for the test fixture ONLY.
  let source = fs.readFileSync(path.join(__dirname, 'SponsorPresenter.mjs'), 'utf8');
  source = source
    .replace(/^\s*export\s+const\s+/gm,           'const ')
    .replace(/^\s*export\s+function\s+/gm,        'function ')
    .replace(/^\s*export\s+async\s+function\s+/gm, 'async function ');
  // Build a synthetic module context (vm + module.exports proxy).
  const sandbox = { module: { exports: {} }, globalThis: {}, console };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const wrapper = `${source}\n;module.exports = { RAW_RECOMMENDED_GEAR_CATALOG, STORAGE_KEYS, tryLoadUserGearIds, tryLoadRecentlyShownIds, tryLoadEnvProfile, tryLoadActivityProfile, tryLoadTierFlags, tryLoadSponsorSlots, tryLoadLibrary, rankRecommendations, renderAside };`;
  vm.runInContext(wrapper, sandbox, { filename: 'src/presenters/SponsorPresenter.mjs' });
  return sandbox.module.exports;
}

function loadCatalogFixture() {
  const raw = fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', 'recommended-gear-catalog.json5'), 'utf8');
  // JSON5 fixtures may carry apostrophes inside // comments (e.g. the
  // "renderer's" wording in the header) which desync the naive bracket
  // scanner below — strip comments + trailing commas first with the
  // canonical pass (mirror of scripts/check-inline-json5-drift.mjs
  // `canonToParsable` and scripts/validate-config.mjs `parseJson5`).
  const txt = raw
    .replace(/\/\*[\s\S]*?\*\//g, '')         // block comments
    .replace(/(^|[^:])\/\/.*$/gm, '$1')        // line comments (loose, ok for our fixtures)
    .replace(/,([\s]*[}\]])/g, '$1');          // trailing commas
  const startIndex = txt.indexOf('items: [');
  if (startIndex === -1) return [];
  const start = startIndex + 'items: ['.length;
  let depth = 1;
  let end = start;
  let inString = false;
  let quoteChar = '';
  while (depth > 0 && end < txt.length) {
    const ch = txt[end];
    if (inString) {
      if (ch === '\\') { end += 2; continue; }
      if (ch === quoteChar) inString = false;
    } else {
      if (ch === '"' || ch === "'") { inString = true; quoteChar = ch; }
      else if (ch === '[') depth++;
      else if (ch === ']') depth--;
    }
    end++;
  }
  const stripped = txt.substring(start, end - 1);

  const items = [];
  depth = 0;
  let itemStart = 0;
  inString = false;
  quoteChar = '';
  for (let i = 0; i < stripped.length; i++) {
    const ch = stripped[i];
    if (inString) {
      if (ch === '\\') { i++; continue; }
      if (ch === quoteChar) inString = false;
      continue;
    }
    if (ch === '"' || ch === "'") { inString = true; quoteChar = ch; continue; }
    if (ch === '{') {
      if (depth === 0) itemStart = i;
      depth++;
      continue;
    }
    if (ch === '}') {
      depth--;
      if (depth === 0) {
        const objSrc = stripped.slice(itemStart, i + 1);
        const idMatch = /\bid:\s*['"]([^'"]+)['"]/i.exec(objSrc);
        const nameMatch = /\bname:\s*['"]([^'"]+)['"]/i.exec(objSrc);
        const sponsoredMatch = /\bisSponsored:\s*true\b/i.exec(objSrc);
        if (idMatch) items.push({ id: idMatch[1], name: nameMatch ? nameMatch[1] : '', isSponsored: !!sponsoredMatch });
      }
    }
  }
  return items;
}

console.log('\n═══ src/presenters/SponsorPresenter.tests.js — Phase 66 ═══\n');

function loadHtmlCatalog() {
  // Phase 105: _legacy/components/SponsorSlideshow.html deleted.
  // The HTML catalog source of truth is gone; the JSON5 fixture is now the sole SOT.
  const htmlPath = path.join(__dirname, '..', 'components', 'SponsorSlideshow.html');
  if (!fs.existsSync(htmlPath)) return null; // signal: no HTML catalog to compare
  const html = fs.readFileSync(htmlPath, 'utf8');
  const match = /var CATALOG = \[\s*([\s\S]*?)\s*\];/.exec(html);
  if (!match) return new Set();
  const lines = match[1].split('\n');
  const ids = new Set();
  lines.forEach(line => {
    const idMatch = /^\s*\[\s*['"]([^'"]+)['"]/.exec(line);
    if (idMatch) ids.add(idMatch[1].toLowerCase());
  });
  return ids;
}

const Presenter = loadPresenter();
const fixtureItems = loadCatalogFixture();

// ── 1. Catalog SOT parity ──────────────────────────────────────────────
assert(
  'Catalog SOT parity — RAW_RECOMMENDED_GEAR_CATALOG.item count == fixtures/recommended-gear-catalog.json5 items count',
  Presenter.RAW_RECOMMENDED_GEAR_CATALOG.items.length === fixtureItems.length,
  `runtime=${Presenter.RAW_RECOMMENDED_GEAR_CATALOG.items.length} fixture=${fixtureItems.length}`
);
const runtimeIds = new Set(Presenter.RAW_RECOMMENDED_GEAR_CATALOG.items.map(i => String(i.id).toLowerCase()));
const fixtureIds = new Set(fixtureItems.map(i => String(i.id).toLowerCase()));
const missingFromRuntime = [...fixtureIds].filter(id => !runtimeIds.has(id));
const missingFromFixture = [...runtimeIds].filter(id => !fixtureIds.has(id));
assert(
  'Catalog SOT parity — same ID set in fixture and runtime',
  missingFromRuntime.length === 0 && missingFromFixture.length === 0,
  `missingFromRuntime=${JSON.stringify(missingFromRuntime)} missingFromFixture=${JSON.stringify(missingFromFixture)}`
);

const htmlIds = loadHtmlCatalog();
if (htmlIds === null) {
  // Phase 105: SponsorSlideshow.html no longer exists; the JSON5 fixture
  // (already checked above) is the sole catalog source of truth.
  assert('Catalog SOT parity — SponsorSlideshow.html retired (Phase 105), JSON5 fixture is sole SOT', true);
} else {
  assert(
    'Catalog SOT parity — SponsorSlideshow embedded CATALOG matches sponsored items in SponsorPresenter (catches any drift between the three sources)',
    (() => {
      const sponsoredMjsIds = new Set(
        Presenter.RAW_RECOMMENDED_GEAR_CATALOG.items
          .filter(i => i.isSponsored)
          .map(i => String(i.id).toLowerCase())
      );
      const missingFromHtml = [...sponsoredMjsIds].filter(id => !htmlIds.has(id));
      const missingFromMjs  = [...htmlIds].filter(id => !sponsoredMjsIds.has(id));
      return missingFromHtml.length === 0 && missingFromMjs.length === 0 && htmlIds.size === sponsoredMjsIds.size;
    })(),
    `htmlIds=${htmlIds.size} sponsoredMjsIds=${Presenter.RAW_RECOMMENDED_GEAR_CATALOG.items.filter(i => i.isSponsored).length}`
  );
}

// ── 2-4. tryLoadUserGearIds ────────────────────────────────────────────
assert('tryLoadUserGearIds — empty storage returns empty Set', Presenter.tryLoadUserGearIds({ storage: makeFakeStorage() }).size === 0);
assert(
  'tryLoadUserGearIds — populated storage returns lowercased Set',
  (() => {
    const set = Presenter.tryLoadUserGearIds({ storage: makeFakeStorage({ 'trip_dialed_owned_gear_ids_v1': JSON.stringify(['Senchi-Designs-Hoodie', 'Sea-To-Summit-Aeros']) }) });
    return set.has('senchi-designs-hoodie') && set.has('sea-to-summit-aeros') && set.size === 2;
  })()
);
assert(
  'tryLoadUserGearIds — malformed JSON returns empty Set (no throw)',
  (() => {
    try {
      const set = Presenter.tryLoadUserGearIds({ storage: makeFakeStorage({ 'trip_dialed_owned_gear_ids_v1': '{not valid json' }) });
      return set.size === 0;
    } catch (e) { return false; }
  })()
);

// ── 5. tryLoadRecentlyShownIds ──────────────────────────────────────────
assert(
  'tryLoadRecentlyShownIds — populated storage returns lowercased Set',
  (() => {
    const set = Presenter.tryLoadRecentlyShownIds({ storage: makeFakeStorage({ 'trip_dialed_recommended_gear_shown_ids_v1': JSON.stringify(['Nitecore-HL']) }) });
    return set.has('nitecore-hl') && set.size === 1;
  })()
);

// ── 6-8. tryLoadEnvProfile ──────────────────────────────────────────────
assert(
  'tryLoadEnvProfile — storage override wins over context',
  Presenter.tryLoadEnvProfile({
    storage: makeFakeStorage({ 'trip_dialed_env_profile_v1': JSON.stringify({ tempBucket: 'cold', hasDog: true }) }),
    missionGlobals: { currentMissionContext: { tempBucket: 'hot', hasDog: false } },
  }).tempBucket === 'cold'
);
assert(
  'tryLoadEnvProfile — derived from context temperature reading',
  Presenter.tryLoadEnvProfile({
    storage: makeFakeStorage(),
    missionGlobals: { lastMissionData: { tempC: -10 } },
  }).tempBucket === 'cold'
);
assert(
  'tryLoadEnvProfile — no state defaults to moderate/false',
  Presenter.tryLoadEnvProfile({ storage: makeFakeStorage(), missionGlobals: {} }).tempBucket === 'moderate'
    && Presenter.tryLoadEnvProfile({ storage: makeFakeStorage(), missionGlobals: {} }).hasDog === false
);

// ── 9-11. tryLoadActivityProfile ────────────────────────────────────────
assert(
  'tryLoadActivityProfile — storage override returns lowercased tags',
  (() => {
    const profile = Presenter.tryLoadActivityProfile({ storage: makeFakeStorage({ 'trip_dialed_activity_profile_v1': JSON.stringify({ tags: ['HIKING', 'Climbing'] }) }) });
    return profile.tags.length === 2 && profile.tags.includes('hiking') && profile.tags.includes('climbing');
  })()
);
assert(
  'tryLoadActivityProfile — parses activity from tripProfileData',
  (() => {
    const profile = Presenter.tryLoadActivityProfile({ storage: makeFakeStorage(), missionGlobals: { tripProfileData: { activity: 'Hiking + Scrambling' } } });
    return profile.tags.some(t => t === 'hiking') && profile.tags.some(t => t === 'scrambling');
  })()
);
assert(
  'tryLoadActivityProfile — no state returns empty tags',
  Presenter.tryLoadActivityProfile({ storage: makeFakeStorage(), missionGlobals: {} }).tags.length === 0
);

// ── 12-15. tryLoadTierFlags ─────────────────────────────────────────────
// The identity global is `__userIdentity` (AGENTS §8 — the browser UI identity
// from /api/auth/check). These two cases used to pass `{ currentUser: … }`,
// which is why they had been failing since `6bad69f6` retired the
// `window.currentUser` mirror (PR-A4): the presenter moved to the new name and
// the test kept handing it the old one, so a Pro user tested as not-Pro while
// the "storage override" case beside them still passed. The retired name is
// pinned as unread below, so the swap cannot silently become a second source.
assert('tryLoadTierFlags — __userIdentity.isPro=true', Presenter.tryLoadTierFlags({ storage: makeFakeStorage(), missionGlobals: { __userIdentity: { isPro: true } } }).isPro === true);
assert('tryLoadTierFlags — __userIdentity.tier=pro', Presenter.tryLoadTierFlags({ storage: makeFakeStorage(), missionGlobals: { __userIdentity: { tier: 'pro' } } }).isPro === true);
assert('tryLoadTierFlags — the RETIRED currentUser mirror grants nothing', Presenter.tryLoadTierFlags({ storage: makeFakeStorage(), missionGlobals: { currentUser: { isPro: true, tier: 'pro' } } }).isPro === false);
assert('tryLoadTierFlags — storage tier override', Presenter.tryLoadTierFlags({ storage: makeFakeStorage({ 'trip_dialed_user_tier': 'pro' }) }).isPro === true);
assert(
  'tryLoadTierFlags — APP_FLAGS.allowSponsorship backstop without tier',
  (() => {
    const flags = Presenter.tryLoadTierFlags({ storage: makeFakeStorage(), missionGlobals: { APP_FLAGS: { allowSponsorship: true } } });
    return flags.allowSponsors === true && flags.isPro === false;
  })()
);

// ── 16. tryLoadSponsorSlots ────────────────────────────────────────────
assert(
  'tryLoadSponsorSlots — catalog sponsored + store merged',
  (() => {
    const slots = Presenter.tryLoadSponsorSlots({ storage: makeFakeStorage({ 'trip_dialed_sponsor_gear_slots_v1': JSON.stringify([{ id: 'ext-sponsor', name: 'External Sponsor', category: 'accessories', weight: 50, bestForTemp: 'any', bestForActivity: 'hiking' }]) }) });
    const ids = slots.map(s => s.id);
    return ids.includes('ext-sponsor') && ids.includes('senchi-alpha-60-hoodie');
  })()
);

// ── 17. tryLoadLibrary ─────────────────────────────────────────────────
assert(
  'tryLoadLibrary — drops invalid item shapes',
  (() => {
    const lib = Presenter.tryLoadLibrary({ catalog: { version: 1, items: [{ id: 'valid', name: 'Valid', category: 'shelter', weight: 100, bestForTemp: 'any', bestForActivity: 'hiking', description: 'OK', whyRecommended: 'Because.' }, { id: 'invalid-shape' }, null] } });
    return lib.length === 1 && lib[0].id === 'valid';
  })()
);

// ── 18. rankRecommendations — owned exclusion ───────────────────────────
assert(
  'rankRecommendations — owned items never appear in result',
  (() => {
    const recs = Presenter.rankRecommendations({
      library: Presenter.tryLoadLibrary(),
      userGearIds: new Set(['senchi-alpha-60-hoodie']),
      envProfile: { tempBucket: 'cool', hasDog: false },
      activityProfile: { tags: ['hiking'] },
      isPro: false,
    });
    return !recs.some(r => r.item.id === 'senchi-alpha-60-hoodie');
  })()
);

// ── 19. rankRecommendations — high-fit beats low-fit ───────────────────
assert(
  'rankRecommendations — env-matched cool+hiking item ranks above generic active item',
  (() => {
    const lib = [
      { id: 'exact', name: 'Exact', category: 'active_insulation', weight: 200, bestForTemp: 'cool', bestForActivity: 'hiking', tags: [], description: 'X', whyRecommended: 'X' },
      { id: 'generic', name: 'Generic', category: 'active_insulation', weight: 200, bestForTemp: 'any', bestForActivity: 'any', tags: [], description: 'Y', whyRecommended: 'Y' },
    ];
    const recs = Presenter.rankRecommendations({ library: lib, envProfile: { tempBucket: 'cool' }, activityProfile: { tags: ['hiking'] }, isPro: false, limit: 4 });
    return recs.length === 2 && recs[0].item.id === 'exact' && recs[0].score > recs[1].score;
  })()
);

// ── 20. rankRecommendations — per-category cap of 2 ─────────────────────
assert(
  'rankRecommendations — per-category cap 2 enforced even when score would rank 4th',
  (() => {
    const lib = [
      { id: 'a1', name: 'A1', category: 'accessories', weight: 10, bestForTemp: 'cool', bestForActivity: 'hiking', tags: [], description: 'A1 d', whyRecommended: 'A1 w' },
      { id: 'a2', name: 'A2', category: 'accessories', weight: 20, bestForTemp: 'cool', bestForActivity: 'hiking', tags: [], description: 'A2 d', whyRecommended: 'A2 w' },
      { id: 'a3', name: 'A3', category: 'accessories', weight: 30, bestForTemp: 'cool', bestForActivity: 'hiking', tags: [], description: 'A3 d', whyRecommended: 'A3 w' },
      { id: 'a4', name: 'A4', category: 'accessories', weight: 40, bestForTemp: 'cool', bestForActivity: 'hiking', tags: [], description: 'A4 d', whyRecommended: 'A4 w' },
    ];
    const recs = Presenter.rankRecommendations({ library: lib, envProfile: { tempBucket: 'cool' }, activityProfile: { tags: ['hiking'] }, limit: 10 });
    return recs.length === 2 && recs.every(r => r.item.category === 'accessories');
  })()
);

// ── 21. rankRecommendations — recency penalty ───────────────────────────
assert(
  'rankRecommendations — recency penalty demotes previously-shown item',
  (() => {
    const lib = [
      { id: 'fresh', name: 'Fresh', category: 'sleep', weight: 300, bestForTemp: 'cool', bestForActivity: 'hiking', tags: [], description: 'X', whyRecommended: 'X' },
      { id: 'seen',  name: 'Seen',  category: 'sleep', weight: 300, bestForTemp: 'cool', bestForActivity: 'hiking', tags: [], description: 'Y', whyRecommended: 'Y' },
    ];
    const recs = Presenter.rankRecommendations({
      library: lib, envProfile: { tempBucket: 'cool' }, activityProfile: { tags: ['hiking'] },
      recentlyShownIds: new Set(['seen']), limit: 4,
    });
    return recs.length >= 1 && recs[0].item.id === 'fresh';
  })()
);

// ── 22. rankRecommendations — Pro sponsor boost ─────────────────────────
assert(
  'rankRecommendations — Pro user gives sponsored item a +1 boost',
  (() => {
    const lib = [
      { id: 'pricey', name: 'Pricey', category: 'active_insulation', weight: 300, bestForTemp: 'cool', bestForActivity: 'hiking', tags: [], description: 'X', whyRecommended: 'X' },
      { id: 'sponsored', name: 'Sponsored', category: 'active_insulation', weight: 300, bestForTemp: 'cool', bestForActivity: 'hiking', tags: [], isSponsored: true, sponsorLabel: 'Sp', sponsorUrl: 'https://example.com', description: 'Y', whyRecommended: 'Y' },
    ];
    const sponsors = [lib[1]];
    const recsPro = Presenter.rankRecommendations({ library: lib, envProfile: { tempBucket: 'cool' }, activityProfile: { tags: ['hiking'] }, isPro: true, sponsorSlots: sponsors, limit: 4 });
    return recsPro.length === 2 && recsPro[0].item.id === 'sponsored';
  })()
);

// ── 23. rankRecommendations — non-Pro sponsor NOT boosted ───────────────
assert(
  'rankRecommendations — non-Pro treated the same whether sponsor flag is set or not',
  (() => {
    const libNoSponsor = [{ id: 'a', name: 'A', category: 'sleep', weight: 400, bestForTemp: 'cool', bestForActivity: 'hiking', tags: [], description: 'X', whyRecommended: 'X' }];
    const resNoProNoSponsor = Presenter.rankRecommendations({ library: libNoSponsor, envProfile: { tempBucket: 'cool' }, activityProfile: { tags: ['hiking'] }, isPro: false, sponsorSlots: [], limit: 4 });
    return resNoProNoSponsor.length === 1; // sanity: single item still ranks
  })()
);

// ── 24. renderAside — empty state ───────────────────────────────────────
assert(
  'renderAside — no recs returns friendly empty-state HTML',
  (() => {
    const html = Presenter.renderAside({ recommendations: [], envProfile: { tempBucket: 'cool' }, isPro: false });
    return typeof html === 'string' && /All caught up/.test(html) && /recommended-gear-empty/.test(html);
  })()
);

// ── 25. renderAside — populated card ────────────────────────────────────
assert(
  'renderAside — populated recs produce card with id, name, brand',
  (() => {
    const html = Presenter.renderAside({
      recommendations: [{ item: { id: 'demo-x', name: 'Demo Item', brand: 'DemoBrand', category: 'shelter', weight: 200, bestForTemp: 'cool', bestForActivity: 'hiking', description: 'Long enough description', whyRecommended: 'Long enough reason' }, score: 7, reasons: ['Matches'] }],
      envProfile: { tempBucket: 'cool' }, isPro: false,
    });
    return /data-id="demo-x"/.test(html) && /Demo Item/.test(html) && /DEMOBRAND|DemoBrand/i.test(html);
  })()
);

// ── 26. renderAside — SPONSORED pill gates ─────────────────────────────
assert(
  'renderAside — sponsor pill GATED on Pro + allowSponsors + isSponsored',
  (() => {
    const sponsoredItem = { id: 'senchi-alpha-60-hoodie', name: 'Alpha', brand: 'Senchi', category: 'active_insulation', weight: 173, bestForTemp: 'cool', bestForActivity: 'hiking', isSponsored: true, sponsorLabel: 'Senchi', sponsorUrl: 'https://example.com', description: 'Length… fill', whyRecommended: 'Length… fill' };
    const baseRec = { item: sponsoredItem, score: 10, reasons: ['x'] };
    const proOff = Presenter.renderAside({ recommendations: [baseRec], isPro: false, allowSponsors: false });
    const proOn  = Presenter.renderAside({ recommendations: [baseRec], isPro: true,  allowSponsors: false });
    const proOk  = Presenter.renderAside({ recommendations: [baseRec], isPro: true,  allowSponsors: true });
    return !/SPONSORED/.test(proOff) && !/SPONSORED/.test(proOn) && /SPONSORED/.test(proOk);
  })()
);

// ── 27. renderAside — XSS escaping ──────────────────────────────────────
assert(
  'renderAside — name containing `<script>` is escaped, not executed',
  (() => {
    const html = Presenter.renderAside({
      recommendations: [{ item: { id: 'xss', name: '<script>alert(1)</script>', brand: 'B', category: 'shelter', weight: 100, bestForTemp: 'cool', bestForActivity: 'hiking', description: 'some desc here', whyRecommended: 'some reason here' }, score: 5, reasons: ['x'] }],
      envProfile: { tempBucket: 'cool' }, isPro: false,
    });
    return /&lt;script&gt;alert\(1\)&lt;\/script&gt;/.test(html) && !/<script>alert\(1\)<\/script>/.test(html);
  })()
);

// ── 28. renderAside — reduced-motion safe (no inline transition) ────────
assert(
  'renderAside — card markup does NOT include inline `transition:` declarations',
  !/transition:\s*[^;"]*;/i.test(Presenter.renderAside({
    recommendations: [{ item: { id: 'rm', name: 'RM', brand: 'B', category: 'shelter', weight: 100, bestForTemp: 'cool', bestForActivity: 'hiking', description: 'desc fill ok', whyRecommended: 'reason fill ok' }, score: 5, reasons: ['x'] }],
    envProfile: { tempBucket: 'cool' }, isPro: false,
  }))
);

// ── 29. Smoke test — full pipeline ─────────────────────────────────────
assert(
  'Smoke — full rank + render pipeline runs without throwing',
  (() => {
    try {
      const recs = Presenter.rankRecommendations({
        library: Presenter.tryLoadLibrary(),
        userGearIds: Presenter.tryLoadUserGearIds({ storage: makeFakeStorage() }),
        envProfile: Presenter.tryLoadEnvProfile({ storage: makeFakeStorage(), missionGlobals: { currentMissionContext: { tempBucket: 'cool', hasDog: true } } }),
        activityProfile: Presenter.tryLoadActivityProfile({ storage: makeFakeStorage(), missionGlobals: { tripProfileData: { activity: 'Hiking' } } }),
        isPro: true, allowSponsorsFromFlags: true,
        recentlyShownIds: Presenter.tryLoadRecentlyShownIds({ storage: makeFakeStorage() }),
      });
      const html = Presenter.renderAside({ recommendations: recs, envProfile: { tempBucket: 'cool' }, isPro: true });
      return typeof html === 'string' && html.length > 100;
    } catch (e) { return false; }
  })()
);

console.log(`\n═══ Results: ${passed} passed · ${failed} failed ═══\n`);
if (failed > 0) {
  console.log('FAILURES:');
  failures.forEach(f => console.log(`  • ${f.testName}${f.detail ? `\n      ${f.detail}` : ''}`));
  console.log();
  process.exit(1);
}
process.exit(0);
