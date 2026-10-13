#!/usr/bin/env node
'use strict';

/**
 * scripts/gear-axis-profile.tests.js — self-test for the §14 axis-profile spec.
 * ==========================================================================
 *
 * A spec whose table was typed instead of derived is exactly the failure this
 * repo keeps paying for, so the table is pinned to the engine here:
 *
 *   ▪ the measured profile of every category is asserted (the table's
 *     substance: tiers, the alt group, which axes actually move);
 *   ▪ the DOC's markdown table is compared against the script's own render, so
 *     a tier edited in `LAYER_SETS` cannot leave a stale row in §14.2;
 *   ▪ `--check` is driven with a synthetic profile, proving the
 *     declared-vs-behaviour disagreement is actually reported (a checker that
 *     never fires is the same null gate as any other);
 *   ▪ and the two defects that were CLAIMS ABOUT CODE — Companion's removed
 *     activity axis (D2 here, D1 in the doc), and `all` carrying two labels on
 *     one screen (D3 here, D2 in the doc) — are pinned against the panel source
 *     as FIXED, including the retirement of `_categoryHasActivities` itself and
 *     the engine profile the replacement reads. Undoing either fix fails here,
 *     so it cannot happen without the spec being revisited.
 *
 * Run:    node scripts/gear-axis-profile.tests.js
 */

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const DOC = path.join(ROOT, 'docs/02-plugins/GEAR_OPTIMIZER_ENGINE.md');
const PANEL = path.join(ROOT, 'src/panels/GearOptimizerPanel.mjs');
const KIT_SRC = path.join(ROOT, 'src/services/GearKit.mjs');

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
    if (cond) { this.passed++; console.log(`✔ ${msg}`); }
    else { this.failed++; this.failures.push(msg); console.log(`✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed) this.failures.forEach((f) => console.log('  - ' + f));
    return this.failed === 0;
  }
}

async function runTests() {
  const tester = new SimpleTester();
  const prof = await import(pathToFileURL(path.join(ROOT, 'scripts/gear-axis-profile.mjs')).href);
  const { GearKit } = await import(pathToFileURL(path.join(ROOT, 'src/services/GearKit.mjs')).href);
  const profiles = prof.axisProfiles(GearKit);
  const by = {};
  for (const p of profiles) by[p.catKey] = p;

  await tester.group('the measured profile (the §14.2 table, pinned to the engine)', (t) => {
    t.assert(profiles.length === 7, 'all seven categories are profiled');
    // The two rows D1 is about: a tier the card rendering cannot show.
    t.assert(by['Shelter'].tempTiers === 1 && by['Shelter'].tierAdds[0] === 'ground',
      'Shelter declares its ≤ 1 °C ground tier (the role the cards hide)');
    t.assert(by['Cook & Hydration'].tempTiers === 1 && by['Cook & Hydration'].tierAdds[0] === 'winter-fuel',
      'Cook & Hydration declares its ≤ 1 °C winter-fuel tier (the role the cards hide)');
    t.assert(by['Shelter'].planVariesByTemp && by['Cook & Hydration'].planVariesByTemp,
      'and both plans really do change with temperature (not just a declared table)');
    t.assert(by['Shelter'].anyOf === 1,
      "Shelter's one alternative group (the tarp collision in §14.6)");
    // The two categories with no tier at all.
    t.assert(!by['Essentials'].planVariesByTemp && !by['Other'].planVariesByTemp,
      'Essentials and Other are genuinely temperature-independent');
    // The activity axis, and the one D2 is about.
    t.assert(by['Companion'].suggestionsVaryByActivity === true,
      "Companion's suggestions DO vary by activity (the axis the panel removes)");
    t.assert(by['Sleep'].suggestionsVaryByActivity === false,
      "Sleep's do not (so removing its picker is right)");
    t.assert(by['Essentials'].suggestionsVaryByActivity === false,
      "Essentials' do not (so KEEPING its picker is the mistake)");
    t.assert(by['Clothing'].weatherVaries === true,
      'Clothing is the only category whose plan moves with weather');
    t.assert(profiles.filter((p) => p.weatherVaries).length === 1,
      'exactly one category has a weather axis');
  });

  await tester.group('the doc table cannot drift from the engine', (t) => {
    const doc = fs.readFileSync(DOC, 'utf8');
    t.assert(/## 14\. The per-category axis profile/.test(doc), '§14 is in the engine doc');
    // The doc's own table, VERBATIM, must equal what the script renders. A
    // cell-by-cell check would miss a header or a column that drifted, which
    // is how a table stops describing what it claims to describe.
    // Scoped to 14.2's own section: 15.2 states a second table that opens
    // with the same seven category names, and an unscoped scan reads both.
    const sec = doc.slice(doc.indexOf('### 14.2'), doc.indexOf('### 14.3'));
    const rendered = prof.renderTable(profiles).split('\n');
    t.assert(sec.indexOf(rendered.join('\n')) !== -1,
      '§14.2 contains the derived table verbatim (header, order and every cell)');
    const rows = sec.split('\n')
      .filter((l) => /^\| (Clothing|Sleep|Shelter|Cook & Hydration|Essentials|Companion|Other) \|/.test(l))
      .map((l) => l.trim());
    t.assert(rows.length === 7,
      '§14.2 states one row per category (found ' + rows.length + ')');
    for (const p of profiles) {
      const row = rows.find((l) => l.startsWith('| ' + p.catKey + ' |'));
      t.assert(!!row, '§14.2 has a row for ' + p.catKey);
      if (!row) continue;
      // The tier text is the part that goes stale when LAYER_SETS changes.
      if (p.tempTiers) {
        for (let i = 0; i < p.tempTiers; i++) {
          t.assert(row.indexOf(p.tierAdds[i]) !== -1,
            `${p.catKey}: the doc row still names its tier role "${p.tierAdds[i]}"`);
        }
      }
      // And the three yes/no answers.
      const cells = row.split('|').map((c) => c.trim());
      t.assert(cells[6] === (p.planVariesByTemp ? '**yes**' : 'no'),
        `${p.catKey}: the doc's "plan changes with temp" cell still matches the engine`);
      t.assert(cells[7] === (p.weatherVaries ? '**yes**' : 'no'),
        `${p.catKey}: the doc's "with weather" cell still matches the engine`);
      t.assert(cells[8] === (p.suggestionsVaryByActivity ? '**yes**' : 'no'),
        `${p.catKey}: the doc's "with activity" cell still matches the engine`);
    }
  });

  await tester.group('the --check disagreement detector actually fires', (t) => {
    // The real repo is clean.
    t.assert(prof.profileDisagreements(GearKit, profiles).length === 0,
      'the real profiles raise no disagreement');
    // A declared tier that changes nothing must be reported…
    // The fakes carry `declaresActivityAxis` — the DECLARED axis, which is
    // now the act-pinned catalog rows and nothing else. A shape used to be
    // able to declare one too (the day kitchen named the activities you cook
    // on), which is why that was a union; the key is gone with the row.
    const broken = [{
      catKey: 'Fake', tempTiers: 1, planVariesByTemp: false, declaresActivityAxis: false,
      suggestionsVaryByActivity: false,
    }];
    const fired = prof.profileDisagreements(GearKit, broken);
    t.assert(fired.length === 1 && /temperature tier/.test(fired[0]),
      'a declared tier with no effect IS reported (' + fired[0] + ')');
    // …and a catalog that implies an axis the engine ignores must be too.
    const broken2 = [{
      catKey: 'Fake2', tempTiers: 0, planVariesByTemp: false, declaresActivityAxis: true,
      suggestionsVaryByActivity: false,
    }];
    const fired2 = prof.profileDisagreements(GearKit, broken2);
    t.assert(fired2.length === 1 && /activity axis/.test(fired2[0]),
      'a catalog implying an axis the engine ignores IS reported');
    // A coherent profile stays silent.
    const ok = [{
      catKey: 'Fine', tempTiers: 1, planVariesByTemp: true, declaresActivityAxis: true,
      suggestionsVaryByActivity: true,
    }];
    t.assert(prof.profileDisagreements(GearKit, ok).length === 0,
      'a coherent profile raises nothing');
    // The retired detector, pinned by its ABSENCE from the result rather than
    // by a fake: the day kitchen no longer declares an activity axis, so the
    // shape half of the union contributes nothing. If the `cookActivities`
    // escape hatch came back this would flip to true, and the row would be
    // declaring an axis the catalog answers uniformly.
    t.assert(by['Cook & Hydration'].declaresActivityAxis === false
      && by['Cook & Hydration'].actVariedRows === 0
      && by['Cook & Hydration'].suggestionsVaryByActivity === false,
      'the day kitchen declares no activity axis at all — the trim is the shape\u2019s alone');
  });

  await tester.group('\u00a714.3 D2 is FIXED and D3 is fixed \u2014 both pinned against the panel source', (t) => {
    const src = fs.readFileSync(PANEL, 'utf8');
    // D2 \u2014 FIXED: the activity axis is the ENGINE's answer, and the panel keeps
    // no list. Three halves, because "Companion got its picker back" can be true
    // of a fourth hand-kept list that happens to answer correctly today: the old
    // list has to be GONE, the function that held it DELETED (§14.4 retires
    // `_categoryHasActivities` itself, not only its contents), and the gate has
    // to READ the profile.
    t.assert(!/catKey !== 'Companion' && catKey !== 'Sleep'/.test(src),
      'D2 fixed: the hand-kept "no activity axis" list is gone from the panel');
    t.assert(!/function _categoryHasActivities/.test(src),
      'D2 fixed: `_categoryHasActivities` itself is deleted (\u00a714.4 retires it, not just its list)');
    // The gate's own body, sliced so the pins below cannot be satisfied by a
    // comment or by a neighbour that happens to mention the same names.
    const gateFn = (src.match(/function _catHasActivityAxis[\s\S]*?\n  \}/) || [''])[0];
    t.assert(/_catProfile\(catKey\)[\s\S]*?actVaries/.test(gateFn),
      'D2 fixed: the gate reads the engine profile\u2019s `actVaries`');
    t.assert(gateFn.length > 80 && !/isKit/.test(gateFn),
      'D2 fixed: and it is NOT derived from `isKit` \u2014 that is the parity gate\u2019s projection contract, not a rendering switch (\u00a714.4)');
    // ONE reader of the profile in the panel (\u00a714.5 adds a second CONSUMER \u2014 the
    // rail marker \u2014 so the lookup is funnelled through one helper rather than
    // growing a second call site that could drift in its guards).
    const profileFn = (src.match(/function _catProfile[\s\S]*?\n  \}/) || [''])[0];
    t.assert(/GK\.categoryAxisProfile\(cat\)/.test(profileFn),
      '\u00a714.5: `_catProfile` is the panel\u2019s ONE reader of the engine profile');
    const callSites = (src.match(/GK\.categoryAxisProfile\(/g) || []).length;
    t.assert(callSites === 1,
      '\u00a714.5: and the profile is looked up in exactly one place (found ' + callSites + ')');
    const calls = (src.match(/_catHasActivityAxis\(/g) || []).length;
    t.assert(calls >= 10,
      'D2 fixed: every call site reads the one gate (found ' + calls + ', expected \u2265 10)');
    // The engine half, so the gate has something to read, and the answer that
    // makes D2 a fix rather than a rename: Companion yes, Sleep and Essentials no.
    t.assert(typeof GearKit.categoryAxisProfile === 'function'
      && GearKit.categoryAxisProfile('Companion').actVaries === true
      && GearKit.categoryAxisProfile('Sleep').actVaries === false
      && GearKit.categoryAxisProfile('Essentials').actVaries === false,
      'D2 fixed: GearKit.categoryAxisProfile answers per category (Companion yes, Sleep/Essentials no)');
    // And ONE owner: this script renders that profile rather than keeping the
    // second reading of it that let the panel and the table disagree.
    const scriptSrc = fs.readFileSync(path.join(ROOT, 'scripts/gear-axis-profile.mjs'), 'utf8');
    t.assert(/return GK\.categoryAxisProfile\(catKey\);/.test(scriptSrc) && !/const planSig = /.test(scriptSrc),
      '\u00a714.4: the script renders the engine profile instead of deriving a second copy of it');
    // D3 \u2014 FIXED: one state, ONE label. The two hand-computed `actLabel`s are
    // gone and a single `_activeActLabel()` owns it, so the simulator pill and
    // the pack summary can no longer disagree about the user's own filter. `all`
    // reads "All Activities" in both (the summary used to read "Hiking").
    t.assert(!/var actLabel = _activeAct === 'all'/.test(src)
      && !/panel\.gearOptimizer\.hiking/.test(src),
      'D3 fixed: no site hand-computes an `actLabel`, and the summary no longer renames `all` to Hiking');
    t.assert(/function _activeActLabel\(\)[\s\S]{0,600}?panel\.gearOptimizer\.allActivities[\s\S]{0,200}?_actDisplay\(_activeAct\)/.test(src),
      'D3 fixed: ONE `_activeActLabel()` owns the label, and `all` reads All Activities');
    t.assert((src.match(/var actLabel = _activeActLabel\(\);/g) || []).length === 2,
      'D3 fixed: both consumers (the simulator pill and the pack summary) read the one label');
  });

  await tester.group('\u00a715: the day-kitchen trim', (t) => {
    const doc = fs.readFileSync(DOC, 'utf8');
    t.assert(/## 15\. The trip-shape axis/.test(doc), '\u00a715 is in the engine doc');
    const shapes = prof.shapeProfiles(GearKit);
    const day = shapes.find((s) => s.shape === 'day');
    const night = shapes.find((s) => s.shape === 'overnight');
    t.assert(shapes.length === 2, 'the shape axis is exactly two-valued (no third shape)');
    // The \u00a715.1 claim: "not overnight" already IS the day fastpack.
    t.assert(GearKit.normTripShape(null) === 'day' && GearKit.normTripShape('fastpack') === 'day'
      && GearKit.normTripShape('overnight') === 'overnight' && GearKit.normTripShape(2) === 'overnight',
      '\u00a715.1: an absent, unknown or fastpack value folds to day; only a night reads overnight');
    // The \u00a715.2 claim: day still excludes exactly Sleep and Shelter as whole
    // categories \u2014 the trim added a ROLE, it did not change the category gate.
    const excluded = day.categories.filter((c) => !c.inShape).map((c) => c.catKey);
    t.assert(excluded.length === 2 && excluded.indexOf('Sleep') !== -1 && excluded.indexOf('Shelter') !== -1,
      '\u00a715.2: a day trip has no Sleep and no Shelter, and keeps every other category');
    // The \u00a715.2 claim, as SHIPPED: a day trip has no kitchen, and keeps
    // exactly the roles a fastpacker does not drop \u2014 which is the water kit.
    t.assert(day.perMode.recommended['Cook & Hydration'].req.indexOf('stove') === -1,
      '\u00a715.2: a day trip no longer REQUIRES a stove');
    t.assert(day.perMode.recommended['Cook & Hydration'].req.indexOf('cookware') === -1,
      '\u00a715.2: ...nor the cookware \u2014 a pot is only carried to cook with');
    t.assert(day.perMode.recommended['Cook & Hydration'].req.join(',') === 'filter,bottle',
      '\u00a715.2: ...and keeps filter and bottle \u2014 no cook is not no water');
    t.assert(night.perMode.recommended['Cook & Hydration'].req.indexOf('stove') !== -1,
      '\u00a715.2: an overnight trip is untouched by the trim');
    // The \u00a715.3 claim: the trim is the SHAPE's and takes no activity, so the
    // capability is a trim and not a deletion \u2014 the trip that cooks is a night
    // out. Every activity must answer identically, which is the assertion a
    // reintroduced `cookActivities` exception would fail.
    for (const act of ['any', 'hiking', 'walk', 'camping', 'running', 'cycling', 'climbing']) {
      t.assert(day.reachByActivity[act].stove === false && day.reachByActivity[act].cookware === false,
        '\u00a715.3: a day ' + act + ' carries neither stove nor cookware \u2014 the trim takes no activity');
      t.assert(day.reachByActivity[act].filter === true && day.reachByActivity[act].bottle === true,
        '\u00a715.3: ...while its water kit is kept on every activity');
    }
    for (const act of ['any', 'running', 'cycling', 'climbing', 'hiking']) {
      t.assert(night.reachByActivity[act].stove === true && night.reachByActivity[act].cookware === true,
        '\u00a715.3: the trim is the shape\u2019s, so an overnight ' + act + ' still carries the whole kitchen');
    }
    t.assert(day.stoveReachable === false && day.cookwareReachable === false,
      '\u00a715.3: the shape-level roll-up answers no \u2014 a day trip has no stove, and never needed an exception to have one');
    // The two-lookups half. The ladder and the catalog are separate reads of
    // the same declared trim; this is what a half-applied trim would break,
    // and what the gear-parity gate structurally CANNOT see (its kit half
    // compares the panel against the catalog projection).
    t.assert(day.trimDisagreements.length === 0 && night.trimDisagreements.length === 0,
      '\u00a715.3: the catalog offers a role exactly when the ladder requires it, on both shapes');
    // The doc's tables, verbatim, must equal what the script renders.
    const sec = doc.slice(doc.indexOf('### 15.2'), doc.indexOf('### 15.3'));
    t.assert(sec.indexOf(prof.renderShapeTable(shapes)) !== -1,
      '\u00a715.2 contains the derived shape table verbatim');
    const sec3 = doc.slice(doc.indexOf('### 15.3'), doc.indexOf('### 15.4'));
    t.assert(/stove reachable on this shape: NO/.test(sec3),
      '\u00a715.3 states the measured reachability, not an assumption');
    t.assert(sec3.indexOf(prof.renderShapeTrims(shapes)) !== -1,
      '\u00a715.3 contains the derived per-activity kitchen table verbatim');
    // The ENGINE-side claim, pinned because the obvious spelling is a no-op:
    // `excludeLayers` was a MODE-table key, so writing it on the SHAPE table
    // changed nothing until the ladder learned to read it. Found by mutation.
    const kit = fs.readFileSync(KIT_SRC, 'utf8');
    const reqFn = kit.slice(kit.indexOf('function requiredLayersForMode'),
      kit.indexOf('function suggestMatchesShape'));
    t.assert(reqFn.length > 200 && /shapeTrimmedLayers\(shape, catKey\)/.test(reqFn),
      '\u00a715.3: the ladder really reads the shape table\u2019s trim (the no-op trap is closed)');
    // The catalog reads the SAME helper \u2014 and the two calls are now
    // textually identical, so "both call it" is a single match. What has to be
    // pinned separately is that the catalog is not wrapped in a second
    // `completeCatalog` guard: that opt-out is the category gate and nothing
    // else, and a guard creeping back around the role trim is what handed the
    // simulator-off "Day Fastpack" checklist a stove the ladder had dropped.
    const sugFn = kit.slice(kit.indexOf('function suggestFor'), kit.indexOf('function strategyPlan'));
    t.assert(/shapeTrimmedLayers\(shape, catKey\)/.test(sugFn),
      '\u00a715.3: ...and so does the catalog lookup, off the same helper');
    // Counted in CODE, not in prose: the function's own comment names the flag
    // to explain why it is not there, and a comment is not a second gate.
    const sugCode = sugFn.replace(/^\s*\/\/.*$/gm, '');
    t.assert((sugCode.match(/completeCatalog/g) || []).length === 1,
      '\u00a715.3: `completeCatalog` gates the category list ONLY \u2014 it may not reach the role trim');
    // The declared table, not a hand-kept copy of it.
    t.assert(JSON.stringify(GearKit.STRATEGY_SHAPE_POLICY.day['Cook & Hydration'])
      === JSON.stringify({ excludeLayers: ['stove', 'winter-fuel', 'cookware'] }),
      '\u00a715.3: the whole day kitchen is declared, and no activity brings it back');
  });

  return tester.report();
}

runTests().then((ok) => process.exit(ok ? 0 : 1)).catch((e) => { console.error(e); process.exit(2); });
