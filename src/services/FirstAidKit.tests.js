/**
 * FirstAidKit.tests.js — the ultralight first-aid kit's composition rules.
 *
 * The plan is the only thing standing between a user and a kit that is either
 * useless (no wound care) or heavy (a clinic in a bag), and it is generated
 * rather than typed — so the rules that decide "how many" and "only when the
 * trip asks" are pinned here, at the layer that owns them.
 *
 * What each group is for:
 *   1. SHAPE     — every line is a closet item (the write seam upserts by name
 *                  into Essentials > First Aid) and the weights sum honestly.
 *   2. DURATION  — quantity grows with days on the trail, not with nothing.
 *   3. CONDITIONS— a hazard the trip does NOT state adds no weight; a hazard it
 *                  does state adds its own line, and only that line.
 *   4. COMPANIONS— people, children and pets each change the kit, and a pet or
 *                  child is never read as "another adult".
 *   5. FAIL-CLOSED — no input, garbage input and out-of-range input produce a
 *                  usable minimum kit and never a NaN weight or a throw.
 *
 * Run:    node src/services/FirstAidKit.tests.js
 */

'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadKit() {
  // `export ` is the only ESM keyword this module uses (no imports, no
  // `export default`), so stripping the keyword keeps every declaration as
  // written — the same transform scripts/run-all-tests.mjs applies to an
  // inlined include. The trailing assignment is how the sandbox hands the
  // module's exports back: the kit is pure (no window, no DOM — see its
  // docblock), so the harness reads them directly instead of inventing a
  // `window` for them to hang on. That fabricated global was exactly the shape
  // of the dead Travel Helper link: the bridge read `window.__fa`, which
  // nothing in the app published.
  const source = fs.readFileSync(path.join(__dirname, 'FirstAidKit.mjs'), 'utf8')
    .replace(/^\s*export\s+/gm, '');
  const script = source + '\n;globalThis.__firstAidKitExports = { buildFirstAidKit: buildFirstAidKit,'
    + ' normalizeInput: normalizeInput, missingInputs: missingInputs,'
    + ' KIT_CATEGORY: KIT_CATEGORY, KIT_SUBCATEGORY: KIT_SUBCATEGORY };';
  const sandbox = { console };
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { filename: 'FirstAidKit.mjs' });
  const fa = sandbox.__firstAidKitExports;
  assert.ok(fa && typeof fa.buildFirstAidKit === 'function',
    'FirstAidKit.mjs loads and its named exports are readable');
  return fa;
}

function run() {
  const fa = loadKit();
  const build = fa.buildFirstAidKit;
  const names = (kit) => kit.items.map((i) => i.name);
  const find = (kit, needle) => kit.items.filter((i) => i.name.toLowerCase().indexOf(needle) !== -1);

  // ── 1. SHAPE ─────────────────────────────────────────────────────────
  const base = build({ days: 1, companions: { people: 1 } });
  assert.ok(Array.isArray(base.items) && base.items.length > 0, 'a one-day solo trip still gets a kit');
  assert.equal(fa.KIT_CATEGORY, 'Essentials', 'kit lines file under the Essentials category');
  assert.equal(fa.KIT_SUBCATEGORY, 'Essentials>First Aid', 'and under the First Aid sub the optimizer renders');
  for (const line of base.items) {
    assert.equal(line.category, 'Essentials', `${line.name}: category is the closet's canonical key`);
    assert.equal(line.subcategory, 'Essentials>First Aid', `${line.name}: subcategory is the First Aid pair`);
    assert.equal(line.unit, 'g', `${line.name}: weights are grams`);
    assert.ok(Number.isFinite(line.weight) && line.weight > 0, `${line.name}: a finite positive weight (got ${line.weight})`);
    assert.ok(Number.isInteger(line.quantity) && line.quantity >= 1, `${line.name}: an integer quantity of at least one (got ${line.quantity})`);
    assert.equal(line.bestForTemp, 'any', `${line.name}: a first-aid item is not temperature-rated`);
    assert.equal(line.bestForActivity, 'any', `${line.name}: nor activity-rated`);
    assert.ok(line.tags.indexOf('fak') !== -1, `${line.name}: carries the FAK tag so the closet can group it`);
    assert.ok(/^panel\.firstAidKit\.why\./.test(line.whyKey), `${line.name}: names its own reason key (${line.whyKey})`);
    assert.ok(typeof line.why === 'string' && line.why.length > 10, `${line.name}: and a readable fallback for the reason`);
  }
  const expected = base.items.reduce((n, l) => n + l.weight * l.quantity, 0);
  assert.equal(base.totalGrams, expected, 'the total is the sum of packed weight × quantity (nothing double-counted)');
  assert.ok(base.totalGrams > 0 && base.totalGrams < 900,
    `an ultralight kit stays under a kilo for a solo day (got ${base.totalGrams} g)`);
  assert.equal(new Set(names(base)).size, base.items.length,
    'no line repeats a name — the write seam upserts BY NAME, so a duplicate would silently merge two lines');
  assert.ok(base.urgencyNote && base.urgencyNote.key, 'the plan carries the SOS escalation line');
  assert.ok(base.notes.some((n) => n.key === 'panel.firstAidKit.notePrescriptions'),
    'and the prescriptions reminder no generated list can cover');

  // The wound/blister/pain basics are not optional, in any input shape.
  for (const must of ['bandage', 'blister', 'gauze', 'tape', 'antiseptic', 'analgesic', 'antihistamine', 'tweezers', 'gloves']) {
    assert.ok(find(base, must).length > 0, `the basics include ${must}`);
  }

  // ── 2. DURATION ──────────────────────────────────────────────────────
  const day1 = build({ days: 1, companions: { people: 2 } });
  const day6 = build({ days: 6, companions: { people: 2 } });
  const blister1 = find(day1, 'blister')[0];
  const blister6 = find(day6, 'blister')[0];
  assert.ok(blister6.quantity > blister1.quantity,
    `blister care grows with trail days (${blister1.quantity} → ${blister6.quantity})`);
  const pain1 = find(day1, 'analgesic')[0];
  const pain6 = find(day6, 'analgesic')[0];
  assert.ok(pain6.weight > pain1.weight,
    `the painkiller line is dosed per person-day, so its packed weight grows (${pain1.weight} g → ${pain6.weight} g)`);
  assert.equal(find(day1, 'medical tape')[0].quantity, 1, 'one tape roll on a short trip');
  assert.equal(find(day6, 'medical tape')[0].quantity, 2, 'a second roll past five days');
  assert.ok(day6.totalGrams > day1.totalGrams, 'the longer trip weighs more than the shorter one');

  // ── 3. CONDITIONS ────────────────────────────────────────────────────
  const warmClear = build({ days: 2, companions: { people: 1 }, conditions: {} });
  assert.equal(find(warmClear, 'emergency blanket').length, 0,
    'a warm, clear, non-remote trip carries no exposure blanket — the trip did not ask for one');
  assert.equal(find(warmClear, 'compression wrap').length, 0,
    'and no compression wrap');
  assert.equal(find(warmClear, 'irrigation syringe').length, 0,
    'and no irrigation syringe: nothing about this trip is remote or long');

  const cold = build({ days: 2, companions: { people: 2 }, conditions: { cold: true } });
  assert.equal(find(cold, 'emergency blanket')[0].quantity, 2,
    'a cold trip adds one blanket PER PERSON (the exposure that makes a small injury dangerous)');
  assert.equal(find(cold, 'vet wrap').length, 0, 'and nothing a dog needs');

  const sixDays = build({ days: 3, companions: { people: 1 }, conditions: {} });
  assert.equal(find(sixDays, 'irrigation syringe').length, 1,
    'three days on the trail is long enough to add wound irrigation even without the remote flag');
  const remote = build({ days: 1, companions: { people: 1 }, conditions: { remote: true } });
  for (const must of ['irrigation syringe', 'wound closure', 'compression wrap']) {
    assert.equal(find(remote, must).length, 1, `a remote trip adds ${must} on a one-day walk`);
  }
  const ticks = build({ days: 1, companions: { people: 1 }, conditions: { ticks: true } });
  assert.equal(find(ticks, 'tick remover').length, 1, 'the tick hazard adds the tick tool');
  assert.equal(find(ticks, 'sting relief').length, 0, 'and not the sting cream it did not ask for');
  const insects = build({ days: 1, companions: { people: 1 }, conditions: { insects: true } });
  assert.equal(find(insects, 'sting relief').length, 1, 'the insect hazard adds sting relief');
  assert.equal(find(insects, 'tick remover').length, 0, 'and not the tick tool');
  // Each added line states the hazard it answers, so a surface can say WHY it
  // appeared instead of presenting an unexplained line.
  for (const line of remote.items.concat(ticks.items, cold.items)) {
    if (line.tier === 'condition' || line.tier === 'group') {
      assert.ok(line.condition, `${line.name}: a conditional line names the condition that added it`);
    }
  }

  // ── 4. COMPANIONS ────────────────────────────────────────────────────
  const solo = build({ days: 3, companions: { people: 1 } });
  const pair = build({ days: 3, companions: { people: 2 } });
  const group = build({ days: 3, companions: { people: 4 } });
  assert.ok(pair.totalGrams > solo.totalGrams, 'two people outweigh one');
  assert.ok(group.totalGrams > pair.totalGrams, 'four outweigh two');
  assert.equal(find(group, 'gloves')[0].quantity, 4,
    'a group gets more glove pairs — the hygiene line scales with hands, not with days');
  assert.equal(find(group, 'gauze')[0].quantity, 2, 'and more gauze');
  assert.equal(find(pair, 'gauze')[0].quantity, 1, 'while a pair needs one pack');

  const kids = build({ days: 1, companions: { people: 2, children: 1 } });
  assert.ok(kids.notes.some((n) => n.key === 'panel.firstAidKit.noteChildren'),
    'a child on the trip adds the weight-based-dosing reminder');
  assert.equal(build({ days: 1, companions: { people: 1, children: 0 } }).notes
    .some((n) => n.key === 'panel.firstAidKit.noteChildren'), false,
  'and a trip with no child does not carry it');
  assert.equal(build({ days: 1, companions: { people: 1, children: 5 } }).children, 1,
    'children are clamped to the party size — a child cannot be counted twice');

  const dog = build({ days: 1, companions: { people: 1, pets: 1 } });
  assert.equal(find(dog, 'vet wrap')[0].quantity, 1, 'a dog adds a paw wrap');
  assert.ok(dog.notes.some((n) => n.key === 'panel.firstAidKit.notePets'), 'and the nearest-vet reminder');
  const twoDogs = build({ days: 1, companions: { people: 1, pets: 2 } });
  assert.equal(find(twoDogs, 'vet wrap')[0].quantity, 2, 'two dogs get a wrap each');

  const remoteLong = build({ days: 4, companions: { people: 1, pets: 1 }, conditions: { remote: true } });
  assert.ok(remoteLong.notes.some((n) => n.key === 'panel.firstAidKit.noteRemote'),
    'a remote trip carries the plan-and-check-in reminder');

  // ── 5. FAIL-CLOSED ───────────────────────────────────────────────────
  const nothing = build();
  assert.equal(nothing.days, 1, 'no input reads as a one-day trip, not as zero days');
  assert.equal(nothing.people, 1, 'and as one person');
  assert.equal(find(nothing, 'emergency blanket').length, 0, 'with no condition claimed on the user’s behalf');
  assert.equal(nothing.items.reduce((n, l) => n + l.weight * l.quantity, 0), nothing.totalGrams,
    'and the total still adds up');
  for (const line of nothing.items) {
    assert.ok(Number.isFinite(line.weight) && line.weight > 0, `${line.name}: no NaN or zero weight without input`);
  }
  const garbage = build({ days: 'abc', companions: { people: -3, children: -1, pets: null }, conditions: 'wet' });
  assert.equal(garbage.days, 1, 'a non-numeric duration falls back to one day');
  assert.equal(garbage.people, 1, 'a negative party falls back to one person');
  assert.equal(garbage.pets, 0, 'a null pet count is no pets');
  assert.equal(garbage.conditions.wet, false, 'a non-object conditions input states no hazard, not a guessed one');
  const huge = build({ days: 100000, companions: { people: 100000 } });
  assert.ok(Number.isFinite(huge.totalGrams) && huge.totalGrams > 0,
    'an absurd trip still produces finite numbers rather than Infinity/NaN (the write seam would reject them unseen)');

  // `Array.from` first: the list comes back from the sandbox realm, and a
  // cross-realm array fails `deepStrictEqual` on its prototype alone — a
  // fixture bug that would keep failing after a real one was fixed.
  assert.deepEqual(Array.from(fa.missingInputs({})), ['days', 'conditions', 'companions'],
    'every unstated input is reported as missing, in one place');
  assert.deepEqual(Array.from(fa.missingInputs({ days: 2, conditions: {}, companions: { people: 1 } })), [],
    'and a fully stated trip reports nothing missing');
  assert.deepEqual(Array.from(fa.missingInputs(null)), ['days', 'conditions', 'companions'],
    'no input at all is all three');

  console.log('\nAll FirstAidKit assertions passed.');
}

run();
