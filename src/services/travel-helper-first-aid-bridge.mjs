/** travel-helper-first-aid-bridge.mjs — the Travel Helper panel's read of the
 * ultralight first-aid kit plan.
 *
 * WHAT THIS OWNS
 * --------------
 * ONE seam between two existing, independently-owned modules:
 *
 *   • src/services/FirstAidKit.mjs  — pure composition rules (duration /
 *     conditions / companions → which basics and how many). Tested directly.
 *   • src/panels/TravelHelperPanel.mjs — the advice panel that already owns
 *     `window.TravelHelperPanel`, its categories, pills, search, CSS classes.
 *
 * This bridge does NOT own kit composition, kit persistence, kit UI, or the
 * panel's advice list. It owns exactly one thing: the adapted bridge record
 * shape that the advice list can render alongside the other helper cards, and
 * the trip-facts -> FirstAidKit input adapter the panel calls.
 *
 * HOW IT FITS
 * -----------
 * The kit is presented as a card in the Travel Helper "safety" section. It is
 * the panel's option to build the kit inline (local, no network, no storage) so
 * the user can see WHAT the ultralight kit for THIS trip contains before it is
 * written anywhere. Storage, ownership and "Add to Essentials > First Aid" is
 * a separate surface — see AGENTS.md §3.4 / §4.3 and the existing
 * Essentials > First Aid closet path.
 */

'use strict';

import {
  buildFirstAidKit,
  missingInputs,
  normalizeInput,
  KIT_CATEGORY as _KIT_CATEGORY,
  KIT_SUBCATEGORY as _KIT_SUBCATEGORY
} from './FirstAidKit.mjs';

var _FIRST_AID_KIT_CATEGORY = (typeof _KIT_CATEGORY === 'string' ? _KIT_CATEGORY : 'Essentials');
var _FIRST_AID_KIT_SUBCATEGORY = (typeof _KIT_SUBCATEGORY === 'string' ? _KIT_SUBCATEGORY : 'Essentials>First Aid');

// The kit is reached through THIS module's own import (top of file), not
// through a window global. That is the whole reason the bridge is a module:
// index-shell.html loads it from the same `/js/services/` URL the kit module
// lives at, so both resolve to ONE instance and no `window.__fa` publish is
// needed. It used to read `window.__fa` — a global NOTHING in the app ever set
// (only the bridge's own tests faked it), so every read answered "no kit" in
// production while the tests stayed green.
function _loadFirstAidKit() {
  return (typeof buildFirstAidKit === 'function') ? _KIT_API : null;
}

var _KIT_API = {
  buildFirstAidKit: buildFirstAidKit,
  normalizeInput: normalizeInput,
  missingInputs: missingInputs,
  KIT_CATEGORY: _KIT_CATEGORY,
  KIT_SUBCATEGORY: _KIT_SUBCATEGORY
};

/** The section id the kit card appears under in the advice list. */
var KIT_SECTION = 'safety';

/** Lower-cased category the kit card carries so the panel's category pills can
 *  show/hide it with the rest of the list. */
var KIT_CATEGORY = 'first-aid';

/** Canonical locator for the kit lines the plan produces. Same pair as
 * FirstAidKit.mjs's KIT_CATEGORY / KIT_SUBCATEGORY — forwarded from the kit
 * module so this bridge never hardcodes the pair. */
var KIT_FIRST_AID_CATEGORY = _FIRST_AID_KIT_CATEGORY;
var KIT_FIRST_AID_SUBCATEGORY = _FIRST_AID_KIT_SUBCATEGORY;

/** The plan's LINES, in the shape the advice list renders: what the user has to
 *  bring, how many, and the packed grams that line contributes.
 *
 *  The arithmetic lives HERE, beside the plan, because the closet's own rule is
 *  `weight × quantity` (FirstAidKit.mjs's header) and a second surface deriving
 *  it could disagree with `totalGrams` — which is exactly the number the card's
 *  summary and the hero button quote. `why` is carried through from the kit's
 *  own vocabulary ('bleeding', 'blister', …) so a surface can label a line
 *  without re-reading the catalog. */
function kitLines(plan) {
  var out = [];
  var items = (plan && plan.items) || [];
  for (var i = 0; i < items.length; i++) {
    var it = items[i] || {};
    var qty = Math.max(1, Math.round(Number(it.quantity) || 1));
    var unit = Math.max(1, Math.round(Number(it.weight) || 0));
    out.push({
      name: String(it.name == null ? '' : it.name),
      quantity: qty,
      // One unit's packed weight × how many the trip needs, the same product
      // totalGrams sums.
      grams: unit * qty,
      tier: it.tier || 'core',
      why: it.why || '',
      whyText: it.whyText || ''
    });
  }
  return out;
}

/** One card record the advice list can render, built from a FirstAidKit plan. */
function kitRecord(plan) {
  var summary = plan.items.length
    ? 'Essentials > First Aid, ' + plan.totalGrams + ' g, ' + plan.items.length + ' line' + (plan.items.length === 1 ? '' : 's')
    : 'Essentials > First Aid';

  var why = [];
  if (plan.notes) {
    for (var i = 0; i < plan.notes.length; i++) {
      var n = plan.notes[i];
      if (n && n.key && n.key.indexOf('notePrescriptions') === -1 &&
          n.key.indexOf('noteChildren') === -1 &&
          n.key.indexOf('notePets') === -1 &&
          n.key.indexOf('noteRemote') === -1) {
        why.push(n.key);
      }
    }
  }

  return {
    id: 'first-aid-kit-plan',
    category: KIT_CATEGORY,
    priority: 2,
    title: { en: 'First Aid Kit', es: 'Botiquín de primeros auxilios' },
    emoji: '🩹',
    summary: { en: summary, es: summary },
    steps: buildKitSteps(plan),
    // What to bring, line by line. The DETAIL of the kit is the point of the
    // card: a summary that only says "236 g, 12 lines" tells the user nothing
    // they can pack from.
    lines: kitLines(plan),
    why: why,
    kit: plan
  };
}

/** The notes under the card: the "read this before you pack" sentences the plan
 *  already states, starting with the one line no surface may drop (a serious
 *  injury is an SOS, not a heavier kit).
 *
 *  These are NOT the contents — the contents are `lines`, rendered as a
 *  checklist so the card reads as a packing list rather than a numbered
 *  procedure. The totals sentence that used to open this list is gone with the
 *  change: the card's summary and the hero button already quote "236 g, 12
 *  lines", and a third copy of a number is a third chance for it to disagree. */
/** The Spanish side of one kit sentence.
 *
 *  Each line the kit states carries its dictionary `key`. Both locales used to
 *  get `en` filled with the English sentence, so a Spanish reader met English
 *  advice — including the safety line, the one sentence no surface may drop.
 *  The key is the owner's word; the English sentence stays the fallback for the
 *  window before the dictionary bridge is published. */
function _esText(key, fallback) {
  try {
    if (key && typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var v = window.globalT(key);
      if (v && v !== key) return v;
    }
  } catch (_) { /* pre-boot: the plain sentence reads in English, never blank */ }
  return fallback;
}

function buildKitSteps(plan) {
  var steps = [];
  if (plan && plan.urgencyNote && plan.urgencyNote.text) {
    steps.push({
      en: plan.urgencyNote.text,
      es: _esText(plan.urgencyNote.key, plan.urgencyNote.text)
    });
  }
  if (plan && plan.notes) {
    for (var i = 0; i < plan.notes.length; i++) {
      var n = plan.notes[i];
      if (n && n.text) steps.push({ en: n.text, es: _esText(n.key, n.text) });
    }
  }
  return steps;
}

/** Build the kit plan for the trip the panel currently sees, or null when the
 * trip facts are too thin to compose one. */
function buildKitForTrip(ctx) {
  var fa = _loadFirstAidKit();
  if (!fa || typeof fa.buildFirstAidKit !== 'function') return null;
  if (!ctx || !ctx.hasTrip) return null;

  // The kit rules expect duration, conditions and companions. Adapt what the
  // travel helper context already derives, and do not invent facts the context
  // did not state.
  var input = {
    days: ctx.durationDays > 0 ? ctx.durationDays : 1,
    nights: ctx.durationDays > 0 ? Math.max(0, ctx.durationDays - 1) : 0,
    activity: ctx.activity || '',
    conditions: kitConditions(ctx),
    companions: kitCompanions(ctx)
  };

  try {
    return fa.buildFirstAidKit(input);
  } catch (_) {
    // Pure rules should not throw, but the bridge is best-effort and must not
    // take down the panel when the kit is present but misbehaves.
    return null;
  }
}

function kitConditions(ctx) {
  ctx = ctx || {};
  return {
    wet: !!(ctx.hasRain),
    cold: !!(ctx.cold != null && ctx.cold <= 5),
    hot: !!(ctx.heat != null && ctx.heat >= 28),
    snow: !!(ctx.season === 'winter'),
    wind: !!(ctx.windSpeed != null && ctx.windSpeed >= 30),
    uv: !!(ctx.uvIndex != null && ctx.uvIndex >= 6),
    remote: false,
    insects: false,
    ticks: false
  };
}

function kitCompanions(ctx) {
  ctx = ctx || {};
  var crew = ctx.crew;
  var people = (crew && typeof crew === 'object' && crew.people > 0)
    ? crew.people : 1;
  var children = (crew && typeof crew === 'object' && crew.children > 0)
    ? crew.children : 0;
  var pets = ctx.dogComing ? 1 : 0;
  return { people: people, children: children, pets: pets };
}

/** The read the Travel Helper panel calls. Same shape as the other helper
 * reads the panel already does: a list of cards plus the context it already has. */
function readFirstAidKit(ctx) {
  var plan = buildKitForTrip(ctx);
  var cards = [];
  if (plan) cards.push(kitRecord(plan));
  return { ctx: ctx || {}, cards: cards, available: plan !== null };
}

if (typeof window !== 'undefined') {
  window.TravelHelperFirstAidKit = {
    KIT_SECTION: KIT_SECTION,
    KIT_CATEGORY: KIT_CATEGORY,
    KIT_FIRST_AID_CATEGORY: KIT_FIRST_AID_CATEGORY,
    KIT_FIRST_AID_SUBCATEGORY: KIT_FIRST_AID_SUBCATEGORY,
    readFirstAidKit: readFirstAidKit,
    kitRecord: kitRecord
  };
}

export { KIT_SECTION, KIT_CATEGORY, KIT_FIRST_AID_CATEGORY, KIT_FIRST_AID_SUBCATEGORY, readFirstAidKit, kitRecord, kitLines };
