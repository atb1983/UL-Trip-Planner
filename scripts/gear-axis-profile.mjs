#!/usr/bin/env node
/**
 * scripts/gear-axis-profile.mjs
 * -----------------------------
 * Derives ONE axis profile per category, so "which axes does this category
 * actually have" is a question with an answer instead of two hand-kept lists.
 *
 * WHY THIS FILE EXISTS
 * The panel currently answers that question twice, with two different lists,
 * and they disagree with each other AND with the engine:
 *
 *   • `GearKit.isKit`  → Shelter, Cook & Hydration, Essentials, Other are
 *     "kit" and render as cards with no coverage cells. But Shelter and Cook
 *     each carry a TEMPERATURE TIER (`LAYER_SETS[…].tiers[0]`), so below 1 °C
 *     the plan requires a groundsheet and winter fuel — requirements the card
 *     list silently drops.
 *   • the panel's own `_categoryHasActivities` → Companion and Sleep have no
 *     activity axis. But Companion's SUGGESTIONS do vary by activity, so the
 *     picker it removes is the one that mattered, while it keeps the picker
 *     for Essentials, where nothing varies.
 *
 * The fix is not a third list. It is ONE profile, and this file derives it.
 *
 * THE POINT OF THE PROFILE: IT NEEDS NO NEW DATA
 * Every field below is already in the engine:
 *   tempTiers / baseLayers / anyOf  ← `LAYER_SETS[cat]`
 *   actVaries                       ← the `act` arrays in `SUGGEST[cat]`
 *   planVariesByTemp / planVariesByWeather ← what `requiredLayersForMode`
 *                                    actually returns across the axes
 * So this is a presentation unification, not a data migration: nothing has to
 * be authored for a category, because the engine already knows its shape.
 *
 * THE STATIC/DYNAMIC AGREEMENT IS THE CONTRACT
 * Each axis is derived TWICE — read off the declared tables, and measured by
 * calling the engine — and `--check` fails if the two ever disagree. That is
 * what makes the spec's table checkable rather than a claim: a category whose
 * ladder is edited so that its tier stops mattering fails here instead of
 * quietly leaving a stale row in a document.
 *
 * NOT the panel's change: this derives and verifies. The panel reads the
 * profile (from the engine, once implemented) — nothing here is wired into a
 * gate, because the profile is a spec input, not a contract yet.
 *
 * Usage:
 *   node scripts/gear-axis-profile.mjs             # human table
 *   node scripts/gear-axis-profile.mjs --markdown  # for the docs (§14.2)
 *   node scripts/gear-axis-profile.mjs --shapes    # the shape axis (§15.2)
 *   node scripts/gear-axis-profile.mjs --check     # exit 1 on disagreement
 */

import { pathToFileURL } from 'node:url';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The categories, in the order the rail and the plan use. */
export const CATEGORIES = [
  'Clothing', 'Sleep', 'Shelter', 'Cook & Hydration', 'Essentials', 'Companion', 'Other',
];

/** The temperature bands the ladder is defined over. */
export const BANDS = [
  'lt0', 'range0_2', 'range2_5', 'range5_8', 'range8_12', 'range12_15', 'range15_18', 'gt18',
];

/** The activity axes worth sweeping — aliases folded to their canonical ids. */
export const ACTIVITIES = ['any', 'hiking', 'walk', 'running', 'cycling', 'camping', 'climbing'];

/** Weather tokens that can move a requirement (the ladder's only weather input). */
export const WEATHERS = ['dry', 'rain', 'snow', 'wind'];

/** A human name for a temperature tier, for the doc table. */
function tierTrigger(tier) {
  const at = Number(tier.at);
  if (!isFinite(at)) return '?';
  if (at <= 0) return '≤ 0 °C';
  return '≤ ' + at + ' °C';
}

/**
 * ONE profile for one category, derived from the engine.
 *
 * static fields  — what the tables DECLARE
 *   baseLayers, tempTiers, tierTriggers, tierAdds, anyOf, actVariedRows
 * dynamic fields — what the engine DOES
 *   planVariesByTemp, planVariesByWeather, suggestionsVaryByActivity
 */
export function categoryAxisProfile(GK, catKey) {
  const spec = GK.LAYER_SETS[catKey] || { base: [], tiers: [], anyOf: [] };
  const tiers = spec.tiers || [];

  // ── static: the declared activity axis of the category's catalog rows ──
  const rows = GK.SUGGEST[catKey] || [];
  // A row "varies by activity" when it is pinned to specific activities
  // rather than answering 'any'. A category whose every row is 'any' has no
  // activity axis from its CATALOG, however many rows it has.
  const actVariedRows = rows.filter((r) => {
    const act = Array.isArray(r.act) ? r.act : [];
    return act.length > 0 && act.indexOf('any') === -1;
  }).length;
  // A SHAPE used to be able to condition a role on the activity as well
  // (`strategyShapePolicy.day` named the activities you cook on), so the
  // declared axis was the union of the two and the shape half was read off
  // `cookActivities`. That key is gone: the day kitchen is a plain trim on
  // EVERY activity, because the trip you cook on is an overnight one and
  // `overnight` declares no trim at all. The shape half of the union is
  // therefore removed rather than left in place — a detector for a table key
  // nothing declares matches nothing, and a check that silently stops
  // detecting is indistinguishable from a clean result.
  const declaresActivityAxis = actVariedRows > 0;

  // ── dynamic: the plan across each axis ────────────────────────────────
  // Sampled per ACTIVITY *and* per SHAPE, for the same reason on both axes: a
  // plan is only "identical in all 8 bands" with respect to a trip. Sampling
  // one fixed trip masked a real axis twice. First the activity, because a
  // band-conditioned role can be triggered by one activity and not another.
  // Then the SHAPE, which the day kitchen trim now does on every activity:
  // with `shape` pinned to 'day' this sweep reported "Cook & Hydration
  // declares 1 temperature tier but the plan is identical in all 8 bands" —
  // true of a day trip and false of the category, because `winter-fuel` is
  // still the ≤ 1 °C answer for a night out. A disagreement a shape trim can
  // produce by itself is a disagreement about the SAMPLING, not the engine.
  const planSig = (weather, act, shape) => BANDS.map((b) => {
    const plan = GK.requiredLayersForMode(catKey, b, weather, 'recommended', shape, act);
    return (plan.req || []).slice().sort().join(',');
  });
  const TRIPS = [];
  for (const shape of SHAPES) for (const act of ACTIVITIES) TRIPS.push({ shape, act });
  const drySigs = TRIPS.map((tr) => planSig('dry', tr.act, tr.shape));
  const planVariesByTemp = drySigs.some((sigs) => new Set(sigs).size > 1);

  // A category's weather axis: does ANY band get a different plan when the
  // weather is not dry? Sampled per band, per activity AND per shape, so a
  // single rain-only band counts wherever it happens to live.
  const weatherVaries = WEATHERS.some((w) => w !== 'dry'
    && TRIPS.some((tr, i) => planSig(w, tr.act, tr.shape).some((sig, bi) => sig !== drySigs[i][bi])));

  // A category's activity axis, measured: do the suggestions differ when the
  // caller changes ONLY the activity?
  const suggSigs = ACTIVITIES.map((a) => {
    let out;
    try {
      out = (GK.suggestFor(catKey, 'range12_15', a, 'recommended', 'day', '') || [])
        .map((r) => r.item ? r.item.name : r.name).join('|');
    } catch { out = 'ERR'; }
    return out;
  });
  const suggestionsVaryByActivity = new Set(suggSigs).size > 1;

  return {
    catKey,
    isKitToday: !!GK.isKit(catKey),
    baseLayers: (spec.base || []).length,
    tempTiers: tiers.length,
    tierTriggers: tiers.map(tierTrigger),
    tierAdds: tiers.map((t) => (t.add || []).slice().join(' + ')),
    anyOf: (spec.anyOf || []).length,
    actVariedRows,
    declaresActivityAxis,
    rows: rows.length,
    planVariesByTemp,
    weatherVaries,
    suggestionsVaryByActivity,
  };
}

export function axisProfiles(GK) {
  return CATEGORIES.map((cat) => categoryAxisProfile(GK, cat));
}

/** The shape axis, in the vocabulary `normTripShape` actually has. */
export const SHAPES = ['day', 'overnight'];

/** Every category, in the order `strategyPlan` keys them. */
export const ALL_CATEGORIES = [
  'Clothing', 'Companion', 'Sleep', 'Shelter', 'Cook & Hydration', 'Essentials', 'Other',
];

/**
 * ONE profile per TRIP SHAPE: which categories the shape has at all, and which
 * roles it requires, per mode.
 *
 * The shape axis is deliberately TWO-valued. `normTripShape` maps every
 * unknown or absent value to 'day', so "not overnight" already IS the day
 * fastpack — a third shape is not what this model needs, and the drawer's own
 * copy says so ("No sleep/shelter — lightest possible pack"). What the shape
 * lacks is a per-LAYER trim: `day` excludes whole CATEGORIES (Sleep, Shelter)
 * but cannot drop a role inside a category it keeps (the stove).
 *
 * `stoveReachableByActivity` / `cookwareReachableByActivity` are the capability
 * question a layer trim has to answer, and they are per-ACTIVITY because the
 * day kitchen trim is activity-shaped: a day run and a day hike are different
 * trips that happen to share a shape. The engine has NO optional-role concept
 * — "optional" in the panel is DERIVED from the requirement set (a column is
 * optional when this scenario does not require it), not a per-role flag — so a
 * role is either required or absent, and a trim that was not activity-shaped
 * would have DELETED the stove for every day trip at once. This is the number
 * that makes the difference visible instead of assumed.
 *
 * `trimDisagreements` is the two-lookups half. `requiredLayersForMode` and
 * `suggestFor` are separate reads of the same declared trim, and a trim
 * applied to only one of them is how a surface ends up naming a role the plan
 * does not have. It must be empty: the catalog offers a role exactly when the
 * ladder requires it, for every (activity × band × weather × mode) on both
 * shapes.
 */
export function shapeProfile(GK, shapeKey) {
  const perMode = {};
  for (const mode of ['manual', 'recommended', 'ultralight']) {
    const rows = {};
    for (const cat of ALL_CATEGORIES) {
      const inShape = GK.categoryInShape(cat, shapeKey);
      const plan = GK.requiredLayersForMode(cat, 'range12_15', 'dry', mode, shapeKey);
      rows[cat] = { inShape, req: (plan.req || []).slice() };
    }
    perMode[mode] = rows;
  }
  // Reachable = required by at least one (mode × band × weather) for THIS
  // activity, and offered by the catalog at least as often.
  const reachByActivity = {};
  const trimDisagreements = [];
  for (const act of ACTIVITIES) {
    const required = {};
    for (const layer of ['stove', 'cookware', 'filter', 'bottle', 'winter-fuel']) required[layer] = false;
    for (const mode of ['manual', 'recommended', 'ultralight']) {
      for (const band of BANDS) {
        for (const w of WEATHERS) {
          const p = GK.requiredLayersForMode('Cook & Hydration', band, w, mode, shapeKey, act);
          for (const layer of Object.keys(required)) {
            if ((p.req || []).indexOf(layer) !== -1) required[layer] = true;
          }
        }
      }
    }
    // The agreement half, at the same resolution the gate checks it at.
    for (const mode of ['recommended', 'ultralight']) {
      for (const band of BANDS) {
        const plan = GK.strategyPlan(mode, { tempKey: band, activity: act, shape: shapeKey, weather: 'dry' });
        const cook = plan.categories['Cook & Hydration'];
        for (const layer of ['stove', 'cookware', 'filter', 'bottle', 'winter-fuel']) {
          const req = (cook.required.req || []).indexOf(layer) !== -1;
          const off = (cook.suggestions || []).some((s) => s.layer === layer);
          if (req !== off) trimDisagreements.push(`${shapeKey}/${act}/${band}/${mode}: ${layer} required=${req} offered=${off}`);
        }
      }
    }
    reachByActivity[act] = required;
  }
  return {
    shape: shapeKey,
    categories: ALL_CATEGORIES.map((c) => ({ catKey: c, inShape: perMode.recommended[c].inShape })),
    perMode,
    reachByActivity,
    trimDisagreements,
    // Shape-level roll-up: can this shape have a stove at ALL? Kept because it
    // is the deletion question, and "reachable somewhere" is the answer that
    // distinguishes a trim from a deletion.
    stoveReachable: ACTIVITIES.some((a) => reachByActivity[a].stove),
    cookwareReachable: ACTIVITIES.some((a) => reachByActivity[a].cookware),
  };
}

export function shapeProfiles(GK) {
  return SHAPES.map((s) => shapeProfile(GK, s));
}

/** The §15.2 table: one row per category, one column pair per shape. */
export function renderShapeTable(profiles) {
  const head = ['Category',
    ...profiles.map((p) => p.shape + ': in shape?'),
    ...profiles.map((p) => p.shape + ': required (Recommended)')];
  const body = ALL_CATEGORIES.map((cat) => {
    const cells = [cat];
    for (const p of profiles) {
      const row = p.categories.find((c) => c.catKey === cat);
      cells.push(row && row.inShape ? 'yes' : '**no**');
    }
    for (const p of profiles) {
      const row = p.categories.find((c) => c.catKey === cat);
      cells.push(row && row.inShape ? (p.perMode.recommended[cat].req.join(', ') || '—') : '—');
    }
    return cells;
  });
  return [
    '| ' + head.join(' | ') + ' |',
    '| ' + head.map(() => '---').join(' | ') + ' |',
    ...body.map((r) => '| ' + r.join(' | ') + ' |'),
  ].join('\n');
}

/** The per-mode trim each shape carries, as prose lines (not table columns). */
export function renderShapeTrims(profiles) {
  return profiles.map((p) => {
    const out = [p.shape + ':'];
    for (const cat of ALL_CATEGORIES) {
      const row = p.categories.find((c) => c.catKey === cat);
      if (!row || !row.inShape) continue;
      const rec = p.perMode.recommended[cat].req.join(',');
      const ult = p.perMode.ultralight[cat].req.join(',');
      if (rec !== ult) out.push('  Ultralight drops [' + cat + '] → ' + (ult || '(nothing)'));
    }
    // Per-ACTIVITY, because that is the resolution the capability question is
    // actually asked at. The shape-level answer is a roll-up ("can this shape
    // have a stove at all?") and it hides exactly the case that matters: a
    // trim that is uniform is a deletion, and this line is where the two are
    // told apart.
    out.push('  kitchen by activity (stove / winter fuel):');
    for (const act of ACTIVITIES) {
      const r = p.reachByActivity[act] || {};
      out.push('    ' + act.padEnd(9) + (r.stove ? 'stove' : '—').padEnd(7)
        + (r['winter-fuel'] ? 'winter fuel' : '—').padEnd(13)
        + (r.cookware ? 'cookware' : '—').padEnd(10)
        + (r.filter ? 'filter' : '—').padEnd(8)
        + (r.bottle ? 'bottle' : '—'));
    }
    out.push('  stove reachable on this shape: ' + (p.stoveReachable ? 'yes' : 'NO'));
    out.push('  cookware reachable: ' + (p.cookwareReachable ? 'yes' : 'NO'));
    out.push('  catalog/requirement disagreements: ' + p.trimDisagreements.length);
    return out.join('\n');
  }).join('\n');
}

/**
 * The contract: the declared tables and the engine's behaviour must agree.
 * Returns a list of disagreements (empty = the spec's table is checkable).
 */
export function profileDisagreements(GK, profiles) {
  const out = [];
  for (const p of profiles) {
    // A declared tier that changes nothing is a table the engine does not read.
    if (p.tempTiers > 0 && !p.planVariesByTemp) {
      out.push(`${p.catKey}: declares ${p.tempTiers} temperature tier(s) but the plan is identical in all 8 bands`);
    }
    // A declared tier that no weather token moves is fine (it is a cold rule),
    // but a category with NO tiers must not claim a temperature axis at all.
    if (p.tempTiers === 0 && p.planVariesByTemp) {
      out.push(`${p.catKey}: the plan changes with temperature but no tier is declared`);
    }
    // The activity axis, static against measured. The static side is the
    // DECLARED axis — the act-pinned catalog rows — because that is a
    // declaration the engine is supposed to honour.
    const staticSays = p.declaresActivityAxis;
    if (staticSays !== p.suggestionsVaryByActivity) {
      out.push(`${p.catKey}: catalog rows imply ${staticSays ? 'an' : 'no'} activity axis, `
        + `but the suggestions ${p.suggestionsVaryByActivity ? 'do' : 'do not'} vary`);
    }
  }
  return out;
}

const COLUMNS = [
  ['Category', (p) => p.catKey],
  ['`isKit` today', (p) => (p.isKitToday ? 'kit' : 'matrix')],
  ['Base roles', (p) => p.baseLayers],
  ['Temp tiers', (p) => (p.tempTiers ? p.tierTriggers.map((t, i) => `${t} → ${p.tierAdds[i]}`).join('; ') : '—')],
  ['alt group', (p) => (p.anyOf ? `${p.anyOf}` : '—')],
  ['Plan changes with temp', (p) => (p.planVariesByTemp ? '**yes**' : 'no')],
  ['Plan changes with weather', (p) => (p.weatherVaries ? '**yes**' : 'no')],
  ['Suggestions change with activity', (p) => (p.suggestionsVaryByActivity ? '**yes**' : 'no')],
];

export function renderTable(profiles) {
  const head = COLUMNS.map((c) => c[0]);
  const rule = head.map(() => '---');
  const body = profiles.map((p) => COLUMNS.map((c) => String(c[1](p))));
  return [
    '| ' + head.join(' | ') + ' |',
    '| ' + rule.join(' | ') + ' |',
    ...body.map((r) => '| ' + r.join(' | ') + ' |'),
  ].join('\n');
}

async function loadGearKit() {
  const mod = await import(pathToFileURL(join(projectRoot, 'src/services/GearKit.mjs')).href);
  return mod.GearKit;
}

const IS_CLI = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (IS_CLI) {
  const args = process.argv.slice(2);
  const GK = await loadGearKit();
  const profiles = axisProfiles(GK);
  const disagreements = profileDisagreements(GK, profiles);

  if (args.includes('--markdown')) {
    console.log(renderTable(profiles));
  } else if (args.includes('--shapes')) {
    const shapes = shapeProfiles(GK);
    console.log(renderShapeTable(shapes));
    console.log('');
    console.log(renderShapeTrims(shapes));
  } else {
    for (const p of profiles) {
      console.log('\n' + p.catKey + '  (' + (p.isKitToday ? 'isKit: kit' : 'isKit: matrix') + ')');
      console.log('  base roles      ' + p.baseLayers + (p.anyOf ? '  (+' + p.anyOf + ' alternative group)' : ''));
      console.log('  temp tiers      ' + (p.tempTiers ? p.tierTriggers.map((t, i) => t + ' → ' + p.tierAdds[i]).join('; ') : 'none'));
      console.log('  plan varies     temp: ' + (p.planVariesByTemp ? 'YES' : 'no')
        + '   weather: ' + (p.weatherVaries ? 'YES' : 'no')
        + '   activity (suggestions): ' + (p.suggestionsVaryByActivity ? 'YES' : 'no'));
      console.log('  activity rows   ' + p.actVariedRows + ' of ' + p.rows + ' pinned to specific activities');
    }
  }

  if (args.includes('--check')) {
    if (disagreements.length === 0) {
      console.log('\n\u2713 gear-axis-profile: every category\'s declared tables agree with the engine\'s behaviour.');
      process.exit(0);
    }
    console.error(`\u2717 gear-axis-profile: ${disagreements.length} disagreement(s):`);
    for (const d of disagreements) console.error('    - ' + d);
    process.exit(1);
  }
  if (disagreements.length) {
    console.error('\nNote: ' + disagreements.length + ' declared/behaviour disagreement(s) — run with --check.');
  }
}
