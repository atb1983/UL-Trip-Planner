/**
 * Gear care after a trip — ONE place that decides what a used kit needs when
 * you get home, and what it must NOT be told.
 *
 * The question the wrap-up could not answer: a trip is over, the pack is in the
 * hall, and the things that will be ruined by neglect are the ones nobody
 * mentions — a down bag left compressed and damp, a membrane jacket washed in
 * softener, a bike drivetrain with a week of grit in it, a dog with a tick. The
 * app already knew every fact those answers depend on (overnight, wet, cycling,
 * a companion on the trip, a down sleeping bag in the list); it just never
 * asked.
 *
 * DESIGN RULES
 *  - Pure and total. `factsFromTrip` reads a draft + a list of item names and
 *    nothing else; `plan` reads the facts it is handed. No storage, no DOM, no
 *    network — so the wrap-up, a test and (later) a PDF page all describe the
 *    same aftercare.
 *  - Every step carries an i18n KEY **and** shipped English text. A surface
 *    resolves `t(key, text)`, so a missing dictionary entry reads as English
 *    rather than as a raw key — this module is loaded from the shell, where the
 *    dictionary may not be installed yet.
 *  - Advice only. Nothing here writes a trip, a pack, a score or a stat: care
 *    happens at home, after the record was closed, and an aftercare item is not
 *    a correction to the record.
 *  - No speculative items. A step appears because a FACT is true; a day hike
 *    with no down, no bike and no dog gets an empty plan (`plan` returns []),
 *    and the caller states that instead of inventing something to tick.
 */

/** Item ids, in the order the plan lists them. Fixed, so two renders of the
 *  same trip cannot reorder the cards under the reader. */
export var CARE_ORDER = ['down', 'membrane', 'sleep', 'boots', 'companion', 'bike'];

/** Normalize a name list into one lowercase haystack; '' when there is none. */
function _haystack(names) {
  if (!Array.isArray(names) || !names.length) return '';
  var out = [];
  for (var i = 0; i < names.length; i++) {
    var n = names[i];
    if (n == null) continue;
    var s = (typeof n === 'string') ? n : String(n.name || n.item || n._name || '');
    s = s.trim().toLowerCase();
    if (s) out.push(s);
  }
  return out.join(' | ');
}

function _has(hay, needles) {
  if (!hay) return false;
  for (var i = 0; i < needles.length; i++) {
    if (hay.indexOf(needles[i]) !== -1) return true;
  }
  return false;
}

function _num(v) {
  var n = Number(v);
  return isFinite(n) ? n : NaN;
}

/**
 * The facts an aftercare plan depends on.
 *
 * @param {{draft?:object, gearNames?:string[], wet?:boolean}} input
 *   `gearNames` is whatever list the trip recorded — pack rows, checklist
 *   names, archived review gear. Only NAMES are read (never weights), because
 *   a care step is about materials, not mass.
 * @returns {{overnight:boolean, wet:boolean, cycling:boolean, companion:boolean,
 *   down:boolean, membrane:boolean, boots:boolean}}
 */
export function factsFromTrip(input) {
  var opts = (input && typeof input === 'object') ? input : {};
  var draft = (opts.draft && typeof opts.draft === 'object') ? opts.draft : {};
  var hay = _haystack(opts.gearNames);

  // OVERNIGHT: the same signals the rail's and the pack's overnight test use, so
  // a trip cannot be overnight for the pack and a day hike for aftercare.
  var days = _num(draft.durationDays);
  var nights = _num(draft.nights);
  var overnight = !!(draft.isOvernight || draft.stayOvernight || draft.overnight
    || draft.tripType === 'overnight' || draft.duration === 'overnight'
    || (nights > 0) || (days > 1));

  // The trip's ACTIVITY, from every shape an archived record can hold it in:
  // the draft's own `activity`/`act`, the mission params an older entry nests,
  // or the trip object itself. It can also be a LIST, so it is joined first —
  // `String(['Hike'])` matches nothing, which read as "no activity known".
  var actRaw = draft.activity || draft.act
    || (draft.missionParams && draft.missionParams.activity)
    || (draft.trip && draft.trip.activity) || '';
  var act = (Array.isArray(actRaw) ? actRaw.join(' ') : String(actRaw || '')).toLowerCase();
  // CYCLING is a fact about the TRIP first, and only a fallback from the pack
  // when the trip states no activity at all. The gear NEEDLES are items that
  // only a ride carries — the bare word "bike" matched a bike multi-tool or a
  // bike lock in a walker's closet, which is how a walking trip was handed
  // chain-and-brake advice (user report: "it is showing some cycling advice
  // when the trip is just walking activity").
  // `bik` (not `bike`): a trip recorded as "Mountain biking" is a ride, and the
  // word a record uses for the sport is not always the noun for the object.
  var cycling = /cycl|bik|bici|mtb/.test(act)
    || (!act && _has(hay, ['cycling jersey', 'padded cycling', 'cycling shorts',
      'bike helmet', 'bike lock', 'bike computer', 'bicycle', 'bicicleta']));

  var companion = !!(draft.companion || draft.pet || draft.hasPet)
    || _has(hay, ['dog', 'perro', 'pet ', 'companion']);

  // Materials, from the names the trip actually carried. `down` is the fill,
  // not the word "jacket": a synthetic puffy is washed differently and must not
  // be handed the down instructions.
  var down = _has(hay, ['down jacket', 'down puff', 'down bag', 'down sleeping', 'sleeping bag', 'quilt', 'plum']);
  var membrane = _has(hay, ['shell', 'rain jacket', 'waterproof', 'gore', 'membrane', 'impermeable']);
  var boots = _has(hay, ['boot', 'trail runner', 'shoe', 'sandal', 'bota', 'zapatilla']);

  // WET is the caller's answer (it owns the forecast): a membrane item that
  // never got wet still wants its annual re-proof, but a wet trip is what makes
  // "dry it before it goes away" a step rather than advice.
  return {
    overnight: overnight,
    wet: !!(opts.wet),
    cycling: cycling,
    companion: companion,
    down: down,
    membrane: membrane || !!(opts.wet),
    boots: boots
  };
}

function _step(key, text) { return { key: key, text: text }; }

var CARE_ITEMS = {
  down: function () {
    return {
      id: 'down',
      icon: '\uD83E\uDEB6',
      titleKey: 'care.down.title',
      title: 'Down bag or jacket',
      whyKey: 'care.down.why',
      why: 'Down loses loft for good if it is stored damp or compressed.',
      steps: [
        _step('care.down.s1', 'Air it fully before it goes back in the closet — a compressed, damp bag is where mildew starts.'),
        _step('care.down.s2', 'Wash only when it smells or has lost loft: down detergent, no softener, then tumble dry LOW with two clean tennis balls until it is completely dry.'),
        _step('care.down.s3', 'Store it LOOSE (a cotton sack or the top of the cupboard), never in the stuff sack.')
      ]
    };
  },
  membrane: function () {
    return {
      id: 'membrane',
      icon: '\uD83E\uDDE5',
      titleKey: 'care.membrane.title',
      title: 'Waterproof / membrane layer',
      whyKey: 'care.membrane.why',
      why: 'A membrane stops breathing once sweat, sunscreen and detergent block its pores.',
      steps: [
        _step('care.membrane.s1', 'Brush off mud and rinse with cool water — a washing machine is fine on a gentle cycle, but never with softener or bleach.'),
        _step('care.membrane.s2', 'Tumble dry LOW or iron on cool (no steam) to reactivate the durable water repellent.'),
        _step('care.membrane.s3', 'Still soaking through? Re-proof with a spray-on or wash-in DWR, then tumble dry again.')
      ]
    };
  },
  sleep: function () {
    return {
      id: 'sleep',
      icon: '\u26FA',
      titleKey: 'care.sleep.title',
      title: 'Tent & sleep system',
      whyKey: 'care.sleep.why',
      why: 'A tent packed away wet is the fastest way to a rotten shelter.',
      steps: [
        _step('care.sleep.s1', 'Pitch or hang the tent and the groundsheet at home until bone dry — inside and out, including the stuff sacks.'),
        _step('care.sleep.s2', 'Wipe the floor and the inside of the fly with a damp cloth; never store it folded on the same creases, so the coating does not crack.'),
        _step('care.sleep.s3', 'Check the poles for grit, the zips for fabric caught in the teeth, and the pegs and guy lines before they go back in the bag.')
      ]
    };
  },
  boots: function () {
    return {
      id: 'boots',
      icon: '\uD83E\uDD7E',
      titleKey: 'care.boots.title',
      title: 'Boots & trail shoes',
      whyKey: 'care.boots.why',
      why: 'Mud left on the seams shortens the life of the stitching; heat ruins the glue.',
      steps: [
        _step('care.boots.s1', 'Rinse the mud off with cold water and a brush, then dry at room temperature — never on a radiator or in an oven.'),
        _step('care.boots.s2', 'Re-lace if the laces are frayed, and treat leather with conditioner while it is still slightly damp.'),
        _step('care.boots.s3', 'Stuff them with newspaper to hold their shape and pull the insoles out to dry separately.')
      ]
    };
  },
  companion: function () {
    return {
      id: 'companion',
      icon: '\uD83D\uDC36',
      titleKey: 'care.companion.title',
      title: 'Your companion',
      whyKey: 'care.companion.why',
      why: 'Ticks and harness rubs are easy to miss on the drive home.',
      steps: [
        _step('care.companion.s1', 'Run your hands over the dog — ears, armpits, groin, between the toes — for ticks; remove any you find with a tick tool, not your fingers.'),
        _step('care.companion.s2', 'Check the harness and the paws for rubs, cuts and burrs, and wash the harness by hand if it is muddy.'),
        _step('care.companion.s3', 'Wash the food bowl and the water bottles, and top up the water you carried back out.')
      ]
    };
  },
  bike: function () {
    return {
      id: 'bike',
      icon: '\uD83D\uDEB2',
      titleKey: 'care.bike.title',
      title: 'Your bike',
      whyKey: 'care.bike.why',
      why: 'Grit in the chain wears the drivetrain every kilometre after the ride.',
      steps: [
        _step('care.bike.s1', 'Rinse the frame and the drivetrain with low pressure, then dry the chain with a rag.'),
        _step('care.bike.s2', 'Degrease, re-lube and wipe off the excess; check the chain for stretch and the brake pads for wear.'),
        _step('care.bike.s3', 'Check tyre pressure and look for cuts or embedded glass before the next ride.')
      ]
    };
  }
};

/**
 * The aftercare plan for a set of facts. Pure: same facts in, same plan out.
 *
 * Returns `[{ id, icon, titleKey, title, whyKey, why, steps: [{key, text}] }]`,
 * ordered by `CARE_ORDER`, with an item only when its fact is true. An empty
 * array is a real answer — the caller states "nothing special" rather than
 * inventing a checklist.
 */
export function plan(facts) {
  var f = (facts && typeof facts === 'object') ? facts : {};
  var out = [];
  var want = {
    down: !!(f.down || f.overnight),
    membrane: !!(f.membrane || f.wet),
    sleep: !!f.overnight,
    boots: !!f.boots,
    companion: !!f.companion,
    bike: !!f.cycling
  };
  for (var i = 0; i < CARE_ORDER.length; i++) {
    var id = CARE_ORDER[i];
    if (!want[id]) continue;
    var build = CARE_ITEMS[id];
    if (typeof build === 'function') out.push(build());
  }
  return out;
}

/** One call for a surface: facts from a trip, then the plan for them. */
export function planForTrip(input) {
  return plan(factsFromTrip(input));
}

/* ── PROGRESS ───────────────────────────────────────────────────────────
 *
 * The plan above is advice; this is what the user has actually done about it.
 * ONE store, ONE key, ONE shape:
 *
 *     td_gear_care_done → { "<tripKey>": { "down:0": true, "sleep:2": true } }
 *
 * Read and written ONLY through this module. The wrap hub and the Trip
 * Summary's care tab both ask `window.GearCare`, so the two surfaces cannot
 * disagree about which step is ticked — the same reason the plan itself lives
 * here. Stored through TripDialedStorage, so the key is namespaced and an
 * account boundary wipes it with the rest of the user's own data.
 *
 * A tick is a note TO SELF, not a correction: nothing here writes a trip, a
 * pack, a score or a stat, and the record is untouched.
 */
export var DONE_KEY = 'td_gear_care_done';

/** How many trips the document remembers. The oldest fall off, so a year of
 *  finished trips cannot grow one localStorage key without bound. */
export var DONE_TRIPS_CAP = 24;

function _doneStore() {
  if (typeof window === 'undefined' || !window.TripDialedStorage) return null;
  var api = window.TripDialedStorage;
  return (typeof api.get === 'function' && typeof api.set === 'function') ? api : null;
}

function _readAllDone() {
  var api = _doneStore();
  if (!api) return {};
  var doc = null;
  try { doc = api.get(DONE_KEY, null); } catch (_) { doc = null; }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return {};
  return doc;
}

/** The stable id of one step inside one item: `<itemId>:<index>`. */
export function stepId(itemId, index) {
  return String(itemId || '') + ':' + String(index == null ? 0 : index);
}

/** One trip key for every care surface: the record's own id when the trip has
 *  one, else its name + start date, else `current` (a trip still being planned). */
export function tripKeyOf(source) {
  var s = (source && typeof source === 'object') ? source : {};
  var mp = (s.missionParams && typeof s.missionParams === 'object') ? s.missionParams : {};
  var id = s.id || s._id || s.tripId || mp.tripId || s.tripKey;
  if (id) return String(id);
  var name = s.name || s.tripName || s.title || mp.name || '';
  var start = s.startDate || mp.startDate || '';
  if (name || start) return String(name) + '|' + String(start);
  return 'current';
}

/** The ticked steps for one trip. Always a fresh plain object, never the
 *  stored document itself (a caller cannot mutate the store by accident). */
export function doneMap(tripKey) {
  var all = _readAllDone();
  var rec = all[String(tripKey || '')];
  if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return {};
  var out = {};
  for (var k in rec) { if (rec[k] === true) out[k] = true; }
  return out;
}

/** Tick or untick one step. Returns the trip's new map. */
export function setDone(tripKey, id, on) {
  var key = String(tripKey || '');
  if (!key || !id) return doneMap(key);
  var all = _readAllDone();
  var rec = (all[key] && typeof all[key] === 'object' && !Array.isArray(all[key])) ? all[key] : {};
  if (on) rec[String(id)] = true;
  else delete rec[String(id)];
  all[key] = rec;
  var keys = Object.keys(all);
  while (keys.length > DONE_TRIPS_CAP) delete all[keys.shift()];
  var api = _doneStore();
  if (api) { try { api.set(DONE_KEY, all); } catch (_) { /* private mode / quota */ } }
  return doneMap(key);
}

/** Forget one trip's ticks (the plan's own Reset). */
export function clearDone(tripKey) {
  var key = String(tripKey || '');
  var all = _readAllDone();
  if (key && Object.prototype.hasOwnProperty.call(all, key)) delete all[key];
  var api = _doneStore();
  if (api) { try { api.set(DONE_KEY, all); } catch (_) { /* private mode / quota */ } }
  return {};
}

/** How far through THIS plan the reader is. Counts only steps the current plan
 *  contains, so a plan that changed (a wet trip gaining a membrane item) never
 *  reports progress it cannot show. */
export function progressOf(items, tripKey) {
  var list = Array.isArray(items) ? items : [];
  var done = doneMap(tripKey);
  var total = 0;
  var ticked = 0;
  for (var i = 0; i < list.length; i++) {
    var item = list[i] || {};
    var steps = Array.isArray(item.steps) ? item.steps : [];
    for (var s = 0; s < steps.length; s++) {
      total++;
      if (done[stepId(item.id, s)]) ticked++;
    }
  }
  return { done: ticked, total: total, pct: total > 0 ? Math.round((ticked / total) * 100) : 0 };
}

/** Steps of one item that are ticked, and how many it has. */
export function itemProgress(item, done) {
  var steps = (item && Array.isArray(item.steps)) ? item.steps : [];
  var map = done || {};
  var ticked = 0;
  for (var s = 0; s < steps.length; s++) {
    if (map[stepId(item.id, s)]) ticked++;
  }
  return { done: ticked, total: steps.length };
}

/* The bridge the CLASSIC include uses. ActiveTripView is a GAS-style include and
 * cannot import this module, so the wrap card reads it through one documented
 * global (no second copy of the rules anywhere). Deliberate and recorded in the
 * window-namespace repo baseline. */
if (typeof window !== 'undefined') {
  window.GearCare = {
    CARE_ORDER: CARE_ORDER,
    factsFromTrip: factsFromTrip,
    plan: plan,
    planForTrip: planForTrip,
    DONE_KEY: DONE_KEY,
    stepId: stepId,
    tripKeyOf: tripKeyOf,
    doneMap: doneMap,
    setDone: setDone,
    clearDone: clearDone,
    progressOf: progressOf,
    itemProgress: itemProgress
  };
}

export default {
  CARE_ORDER: CARE_ORDER, factsFromTrip: factsFromTrip, plan: plan, planForTrip: planForTrip,
  DONE_KEY: DONE_KEY, stepId: stepId, tripKeyOf: tripKeyOf, doneMap: doneMap,
  setDone: setDone, clearDone: clearDone, progressOf: progressOf, itemProgress: itemProgress
};
