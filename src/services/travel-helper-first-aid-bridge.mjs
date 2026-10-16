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
    why: why,
    kit: plan
  };
}

/** Numbered steps the card prints. Keep the card scannable: the kit is a
 * packing plan, so the steps are the "read this before you pack" notes the
 * plan already states, plus the reason the kit exists at all. */
function buildKitSteps(plan) {
  var steps = [];
  if (plan && plan.items && plan.items.length) {
    steps.push({
      en: 'Ultralight Essentials > First Aid kit for this trip: ' +
        plan.totalGrams + ' g, ' + plan.items.length + ' line' +
        (plan.items.length === 1 ? '' : 's') + '.',
      es: 'Kit ultraligero de Primeros Auxilios para este viaje: ' +
        plan.totalGrams + ' g, ' + plan.items.length + ' artícul' +
        (plan.items.length === 1 ? 'o' : 'os') + '.'
    });
  }
  if (plan && plan.urgencyNote && plan.urgencyNote.text) {
    steps.push({
      en: plan.urgencyNote.text,
      es: plan.urgencyNote.text
    });
  }
  if (plan && plan.notes) {
    for (var i = 0; i < plan.notes.length; i++) {
      var n = plan.notes[i];
      if (n && n.text) steps.push({ en: n.text, es: n.text });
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

export { KIT_SECTION, KIT_CATEGORY, KIT_FIRST_AID_CATEGORY, KIT_FIRST_AID_SUBCATEGORY, readFirstAidKit, kitRecord };
