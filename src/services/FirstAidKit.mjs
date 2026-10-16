/**
 * FirstAidKit.mjs — the composition rules for an ultralight first-aid kit.
 * =======================================================================
 *
 * WHAT THIS OWNS, AND WHAT IT DOES NOT
 * ------------------------------------
 * One question: given how long the trip runs, what it will be like, and who is
 * coming, WHICH basics belong in the kit and HOW MANY of each. It is pure — no
 * window, no DOM, no storage, no network — so the rule is testable directly and
 * cannot grow a second opinion about a trip.
 *
 * It does NOT own:
 *   • what the user already owns. The closet is the authority
 *     (`src/stores/gearClosetStore.mjs`); the caller subtracts what is there
 *     before writing anything, because the write seam upserts BY NAME and
 *     re-running a plan must not overwrite a row the user edited.
 *   • the writing or the presentation. There is no kit dialog: the plan is
 *     presented by the ONE surface that reads it — the Travel Helper panel,
 *     through `src/services/travel-helper-first-aid-bridge.mjs` (the trip
 *     context → this module's input adapter) — and creating the item is the
 *     app's existing Add Gear dialog, which that card opens pre-filled.
 *   • the trip's facts. Duration, conditions and companions arrive as a plain
 *     input object — the caller reads them off the draft, the forecast and the
 *     crew through their own seams, so this file never guesses at a trip.
 *
 * THE BASICS ARE THE BASICS
 * -------------------------
 * Ultralight means the smallest kit that still answers a real injury: stop
 * bleeding, clean and cover a wound, kill a blister before it ends the day,
 * handle a sting or a reaction, get a tick off, and get off the hill if
 * something is broken. A bigger kit adds splints, airway gear and IV supplies —
 * weight that answers a question this app cannot answer from a phone, and the
 * escalation for those injuries is the SOS flow, not a heavier bag. So every
 * line is CORE (every trip), CONDITION (the trip states the hazard it answers)
 * or GROUP (someone other than the user is coming).
 *
 * Weight per line is the PACKED weight for THIS trip (doses × days, pads ×
 * people), because the closet sums `weight × quantity` and a "10 doses" line
 * that reported one dose's weight would understate the pack — the same rule
 * GearKit's catalog rows follow.
 *
 * NOT MEDICAL ADVICE. This is a packing plan; dosing belongs to the label and
 * to a pharmacist. `urgencyNote` is the one line every surface must render: a
 * serious injury is an SOS, not a heavier kit.
 *
 * Run the rules' tests:  node src/services/FirstAidKit.tests.js
 */

'use strict';

/** The closet pair every created line files under (Essentials > First Aid). */
export const KIT_CATEGORY = 'Essentials';
export const KIT_SUBCATEGORY = 'Essentials>First Aid';

/**
 * The forecast facts the plan reacts to, in the vocabulary the rest of the app
 * already speaks: `cold` / `snow` / `wind` come from the trip's temperature and
 * weather, `uv` from the stated sun reading (`GearKit.sunProtectionFires`), and
 * `remote` is the user's own "no quick way out" answer — it is never inferred
 * from distance, because a trailhead five minutes from a road is not remote.
 */
const CONDITION_KEYS = ['wet', 'cold', 'hot', 'snow', 'wind', 'uv', 'remote', 'insects', 'ticks'];

function _num(v, fallback) {
  var n = Number(v);
  if (!isFinite(n) || n < 0) return fallback;
  return n;
}

function _int(v, fallback) {
  return Math.floor(_num(v, fallback));
}

/**
 * Coerce anything a surface hands over into the shape the rules read. Missing
 * fields fall back to the honest minimum (one person, one day, no stated
 * hazard) rather than to a plausible-looking average: a plan built from
 * invented facts is worse than a plan built from few.
 */
export function normalizeInput(input) {
  var src = (input && typeof input === 'object') ? input : {};
  var cond = (src.conditions && typeof src.conditions === 'object') ? src.conditions : {};
  var comp = (src.companions && typeof src.companions === 'object') ? src.companions : {};
  var conditions = {};
  for (var i = 0; i < CONDITION_KEYS.length; i++) {
    var k = CONDITION_KEYS[i];
    conditions[k] = cond[k] === true;
  }
  var people = Math.max(1, _int(comp.people, 1) || 1);
  var children = Math.min(_int(comp.children, 0), people);
  var pets = _int(comp.pets, 0);
  var days = Math.max(1, _int(src.days, 1) || 1);
  var nights = src.nights == null ? Math.max(0, days - 1) : Math.max(0, _int(src.nights, days - 1));
  return {
    days: days,
    nights: nights,
    activity: String(src.activity == null ? '' : src.activity).trim(),
    companions: { people: people, children: children, pets: pets },
    conditions: conditions
  };
}

function _line(o) {
  return {
    name: o.name,
    category: KIT_CATEGORY,
    subcategory: KIT_SUBCATEGORY,
    // `unit`/`quantity` are the closet's own pair; `weight` is the packed
    // weight of ONE unit for this trip.
    unit: 'g',
    weight: Math.max(1, Math.round(o.weight)),
    quantity: Math.max(1, Math.round(o.quantity || 1)),
    bestForTemp: 'any',
    bestForActivity: 'any',
    tags: ['first aid', 'fak', o.tier],
    tier: o.tier,
    whyKey: 'panel.firstAidKit.why.' + o.why,
    why: o.whyText || '',
    condition: o.condition || ''
  };
}

/**
 * Build the kit.
 * @param {object} input  { days, nights, activity, conditions, companions }
 * @returns {object} { items, totalGrams, days, nights, people, pets, notes, urgencyNote }
 */
export function buildFirstAidKit(input) {
  var f = normalizeInput(input);
  var people = f.companions.people;
  var days = f.days;
  var c = f.conditions;
  var items = [];

  // ── CORE: the wound/blister/pain basics every trip carries ──────────────
  items.push(_line({
    name: 'Adhesive Bandages (assorted)', tier: 'core', why: 'bleeding',
    whyText: 'Cuts and grazes are the most common trail injury; assorted sizes cover fingers and knees',
    weight: 15, quantity: 1
  }));
  items.push(_line({
    name: 'Blister Care (moleskin + tape)', tier: 'core', why: 'blister',
    whyText: 'A blister treated early costs minutes; one ignored costs the day',
    // One set per person, plus a spare set per 3 days on the trail.
    weight: 20, quantity: people + Math.floor(days / 3)
  }));
  items.push(_line({
    name: 'Sterile Gauze Pads (2-pack)', tier: 'core', why: 'wound',
    whyText: 'Pressure on a bleeding wound needs a sterile pad, not a bandage',
    weight: 10, quantity: people > 2 ? 2 : 1
  }));
  items.push(_line({
    name: 'Medical Tape (1.25 cm)', tier: 'core', why: 'fixing',
    whyText: 'Holds gauze, closes a dressing, and doubles as blister tape',
    weight: 20, quantity: days > 5 ? 2 : 1
  }));
  items.push(_line({
    name: 'Antiseptic Wipes', tier: 'core', why: 'clean',
    whyText: 'A wound you cannot clean is a wound that needs a clinic',
    weight: 3, quantity: Math.max(3, people * 2)
  }));
  items.push(_line({
    name: 'Analgesic (your usual painkiller)', tier: 'core', why: 'pain',
    whyText: 'Pain that stops you walking is an evacuation risk on its own',
    // Doses: one per person per trail day, plus one spare day.
    weight: Math.round((Math.max(1, people) * (days + 1)) * 0.6), quantity: 1
  }));
  items.push(_line({
    name: 'Antihistamine', tier: 'core', why: 'allergy',
    whyText: 'Stings and contact reactions are the common allergy on trail',
    weight: Math.round(people * 0.5 * 2) || 1, quantity: 1
  }));
  items.push(_line({
    name: 'Tweezers (fine point)', tier: 'core', why: 'splinter',
    whyText: 'Splinters, thorns and ticks all need the same tool',
    weight: 10, quantity: 1
  }));
  items.push(_line({
    name: 'Nitrile Gloves', tier: 'core', why: 'hygiene',
    whyText: 'Treating someone else’s bleeding wound is not a bare-handed job',
    weight: 6, quantity: people > 2 ? 4 : 2
  }));

  // ── CONDITION: what the trip states it will be ──────────────────────────
  if (c.ticks) {
    items.push(_line({
      name: 'Tick Remover', tier: 'condition', why: 'tick', condition: 'ticks',
      whyText: 'A tick removed in the first hours is the difference that matters',
      weight: 5, quantity: 1
    }));
  }
  if (c.insects) {
    items.push(_line({
      name: 'Sting Relief Cream', tier: 'condition', why: 'sting', condition: 'insects',
      whyText: 'Warm, wet trips are insect trips',
      weight: 15, quantity: 1
    }));
  }
  if (c.remote || days >= 3) {
    items.push(_line({
      name: 'Wound Irrigation Syringe (10 ml)', tier: 'condition', why: 'irrigate',
      condition: 'remote',
      whyText: 'Flushing a dirty wound is the one field treatment that changes the outcome',
      weight: 25, quantity: 1
    }));
    items.push(_line({
      name: 'Wound Closure Strips', tier: 'condition', why: 'closure',
      condition: 'remote',
      whyText: 'Closing a clean cut keeps you walking on a trip with no clinic nearby',
      weight: 5, quantity: 1
    }));
    items.push(_line({
      name: 'Elastic Compression Wrap (7.5 cm)', tier: 'condition', why: 'sprain',
      condition: 'remote',
      whyText: 'A rolled ankle days from the trailhead has to be supported, not just iced',
      weight: 60, quantity: 1
    }));
  }
  if (c.cold || c.snow || c.remote) {
    items.push(_line({
      name: 'Emergency Blanket (foil)', tier: 'condition', why: 'exposure',
      condition: c.cold || c.snow ? 'cold' : 'remote',
      whyText: 'Shock and exposure are what make a small injury dangerous',
      weight: 60, quantity: people
    }));
  }

  // ── GROUP: whoever else is coming ───────────────────────────────────────
  if (f.companions.pets > 0) {
    items.push(_line({
      name: 'Vet Wrap (self-adhesive, 5 cm)', tier: 'group', why: 'paw',
      condition: 'pets',
      whyText: 'Paw cuts are the common trail injury for a dog, and human tape does not stay on',
      weight: 30, quantity: f.companions.pets
    }));
  }

  var totalGrams = 0;
  for (var i = 0; i < items.length; i++) totalGrams += items[i].weight * items[i].quantity;

  var notes = [];
  notes.push({
    key: 'panel.firstAidKit.notePrescriptions',
    text: 'Your own prescriptions — and anything a companion takes — are not on this list: add them by name.'
  });
  if (f.companions.children > 0) {
    notes.push({
      key: 'panel.firstAidKit.noteChildren',
      text: 'Children get weight-based doses, not adult halves — confirm the dose for each medicine with a pharmacist before you pack it.'
    });
  }
  if (f.companions.pets > 0) {
    notes.push({
      key: 'panel.firstAidKit.notePets',
      text: 'Know where the nearest vet is on the route, and carry the pet’s own medication if it takes any.'
    });
  }
  if (c.remote) {
    notes.push({
      key: 'panel.firstAidKit.noteRemote',
      text: 'Remote trip: leave a plan and a check-in time. A kit bought you time, not a rescue.'
    });
  }

  return {
    items: items,
    totalGrams: totalGrams,
    days: days,
    nights: f.nights,
    activity: f.activity,
    people: people,
    children: f.companions.children,
    pets: f.companions.pets,
    conditions: c,
    notes: notes,
    // The one line no surface may drop: the kit is for the small stuff.
    urgencyNote: {
      key: 'panel.firstAidKit.urgency',
      text: 'Serious injury, heavy bleeding or a suspected break: use SOS — not this kit.'
    }
  };
}

/**
 * What the input needs that the caller could not read off the trip. Returned as
 * a list so the dialog can ASK for exactly the missing facts instead of showing
 * every control: an unanswered "remote?" is a real fork in the plan (the whole
 * CONDITION tier hangs off it), while a missing activity is not.
 */
export function missingInputs(input) {
  var src = (input && typeof input === 'object') ? input : {};
  var missing = [];
  if (!(Number(src.days) > 0)) missing.push('days');
  var cond = (typeof src.conditions === 'object' && src.conditions) || null;
  if (!cond) missing.push('conditions');
  if (!(src.companions && Number(src.companions.people) > 0)) missing.push('companions');
  return missing;
}

