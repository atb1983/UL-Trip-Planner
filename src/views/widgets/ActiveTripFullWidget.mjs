/**
 * ActiveTripFullWidget.mjs — Active Trip & Launch Inspector Companion.
 * ==============================================================================
 * Matches proposal/depart_scenario_right_panel_mockup.html 1:1.
 *
 * Implements the full-featured Active Trip & Trailhead Launch Inspector:
 *   1. Pre-Trail Go / No-Go Radar (4 verification pillars + telemetry explainers)
 *   2. Interactive Route Map Preview (SVG topo canvas) & 5-Point Waypoints Table
 *   3. Interactive 🎒 Gear Pack verification with dynamic live weight recalculation
 *   4. High-contrast 🚀 START TRIP · LAUNCH TIMER primary launch trigger
 *
 * Mount contract:
 *   window.mountActiveTripFull(slotEl, props) -> fills slot.innerHTML + wires handlers
 *   window.unmountActiveTripFull(slotEl) -> clears slot
 */

'use strict';

// Used-state (which packed items were actually used on the trail) is owned by
// GearPackCore, beside the checklist it annotates: this widget, the Gear Pack
// card and the Gear Weight card's dead-weight list all read and mutate the ONE
// `td_gear_used_state` map through those seams. The panel used to keep its own
// reader/writer/toggle for the same key, which is exactly how a surface ends
// up disagreeing with the pack about what you actually carried. Real ESM —
// index-shell.html loads this widget with the same `import` block that loads
// GearCategoryFullWidget (which already imports Core).
import { _catIcon, _catKey, _catRank, _checklistSubRank, _countsAs, _getUsedState, _usedKeyMap, _usedKeyValue, _itemVisual, _mergeGhostRows, _rowCountsAs, _rememberBrokenPhoto, gearPackPublishedExtraRows, _toggleUsedState, gearPackChecklistMutation, gearPackPackedKeySet, gearResolvedWeight, _packedKeyHas } from '/js/widgets/GearPackCore.mjs';
import { wireCardToggle } from '/js/card-toggle.mjs';
// The shared wording for a member's stated optional inputs and whether their own
// resting rate produced the figure (see the service) — the Trip Stats card
// prints the same sentence about the same member.
import { memberStatureLabel, memberEstimateBadge } from '/js/services/HydrationScenario.mjs';
import { buildSafetyCard } from '/js/services/SafetyCard.mjs';
// ONE progress answer (docs/active-trip-on-trail-timeline-audit.md §3.4):
// percent, the pointer and the terminal state come from the projection — this
// pane formats them and never counts its own list.
import { buildTrailProgress, composeReturnProjection } from '/js/services/TrailProgress.mjs';
import { buildTrailTimeline } from '/js/services/TrailTimeline.mjs';
import { copyHelpText } from '/js/components/TrailHelpSheet.mjs';
// THE TRIP'S LAP CLOCK (js/trip-lap-timer.mjs): laps are derived from the trip's
// own start, check-ins and breaks, and the log is published into the trip record
// as the `laps` gate section. Loaded for its side effect (it publishes
// `window.TripLapTimer`); this widget reads it through that door so a sandbox
// without the module still renders.
import '/js/trip-lap-timer.mjs';

// ── Shared Helpers ─────────────────────────────────────────────────────────

function _esc(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// ── The chronology's marks ────────────────────────────────────────────────
// Every mark in the Trail chronology and the stop timeline comes from the
// stroke registry (`UL_ICONS`), tinted per kind. A pictograph standing alone in
// an icon position asks the platform's text fallback for a glyph no font
// carries — that is the boxed-hex complaint behind this rule. The tint is
// decoration, never the message: the row's label says what happened, so
// colour is not the only signal.
var ATF_TL_ICO = {
  '📍': 'svgPin', '🚩': 'svgPin', '➜': 'svgRoute', '🏁': 'svgFlag',
  '⛺': 'svgCamp', '☕': 'svgCoffee', '🌅': 'svgSunrise', '🛒': 'svgBox'
};
function _atfTlIco(nameOrGlyph, tint) {
  var key = String(nameOrGlyph == null ? '' : nameOrGlyph);
  var svgName = (key.charAt(0) === 's' && key.charAt(1) === 'v' && key.charAt(2) === 'g')
    ? key : (ATF_TL_ICO[key] || 'svgPin');
  var svg = '';
  try { svg = (typeof window !== 'undefined' && window.UL_ICONS && window.UL_ICONS[svgName]) || ''; } catch (_) { svg = ''; }
  return '<span class="atf-tl-ico" aria-hidden="true"' + (tint ? ' style="color:' + tint + '"' : '') + '>' + svg + '</span>';
}

// A PLACE NAME IS A DOOR (user request 2026-11): the card's title and the
// next-stop name open the SAME read-only place panel the Active Trip hero's
// current-location band opens (`place-details`, owned by SetLocationPanel;
// the Wikipedia enrichment is owned by atOpenPlaceDetails in ActiveTripView).
// One opener, one dialog — this widget adds no second place surface.
function _atfPlaceDoorHtml(name, lat, lon, cls) {
  var label = String(name == null ? '' : name).trim();
  if (!label) return '';
  var attrs = ' data-atf-place="' + _esc(label) + '"';
  if (typeof lat === 'number' && isFinite(lat)) attrs += ' data-atf-place-lat="' + _esc(String(lat)) + '"';
  if (typeof lon === 'number' && isFinite(lon)) attrs += ' data-atf-place-lon="' + _esc(String(lon)) + '"';
  var aria = _t('widget.activeTrip.place.openDetails', 'Open location details for {name}', { name: label });
  return '<button type="button" class="atf-place-door' + (cls ? ' ' + cls : '') + '"' + attrs
    + ' aria-label="' + _esc(aria) + '" title="' + _esc(aria) + '">' + _esc(label) + '</button>';
}

// Normalized place key — the same shape the place panel pairs names with.
function _atfPlaceKey(s) {
  return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

// ONE delegated listener on the card body: the doors are re-rendered (compact
// vs full, tab switches) so per-element wiring would leak. Real <button>s, so
// Enter/Space and focus ring come for free.
function _wireAtfPlaceDoors(slotEl) {
  if (!slotEl || typeof slotEl.addEventListener !== 'function') return;
  if (slotEl.getAttribute && slotEl.getAttribute('data-atf-place-wired') !== null) return;
  if (slotEl.setAttribute) slotEl.setAttribute('data-atf-place-wired', '');
  slotEl.addEventListener('click', function (ev) {
    var door = null;
    try {
      var t = ev && ev.target;
      door = (t && typeof t.closest === 'function') ? t.closest('[data-atf-place]') : null;
    } catch (_) { door = null; }
    if (!door || typeof door.getAttribute !== 'function') return;
    var name = String(door.getAttribute('data-atf-place') || '').trim();
    if (!name) return;
    var la = parseFloat(door.getAttribute('data-atf-place-lat'));
    var lo = parseFloat(door.getAttribute('data-atf-place-lon'));
    var lat = isFinite(la) ? la : null;
    var lon = isFinite(lo) ? lo : null;
    try {
      if (typeof window !== 'undefined' && typeof window.atOpenPlaceDetails === 'function'
          && window.atOpenPlaceDetails(name, lat, lon)) return;
    } catch (_) { /* fall through to the bare panel mount */ }
    // No AT canvas behind this card (a standalone mount): open the SAME panel
    // with what the card knows. The panel resolves photo/favourite itself.
    try {
      var insp = (typeof window !== 'undefined') ? window.globalRightInspector : null;
      if (insp && typeof insp.mountPanel === 'function') {
        insp.mountPanel('place-details', { viewOnly: true, name: name, lat: lat, lon: lon }, { push: true });
      }
    } catch (_) { /* nothing to open — the click is inert, not a crash */ }
  });
}

// RT-3/RT-4: every distance label in this companion goes through the
// canonical Units module (the same formatter the Saved Routes panel, the map
// card and the Trip Route widget use), so an imperial user never reads
// kilometres here. Coerces a non-numeric distance, which would otherwise throw
// on `.toFixed`. Numeric math (leg distances, done/total) stays in km; only
// display converts.
function _fmtKm(v) {
  var n = (typeof v === 'number') ? v : parseFloat(v);
  if (!isFinite(n)) return '--';
  try {
    if (typeof window !== 'undefined' && window.Units
        && typeof window.Units.formatDistance === 'function') {
      return window.Units.formatDistance(n, { inKm: true });
    }
  } catch (_) { /* fall through to metric */ }
  return (Math.round(n * 10) / 10).toFixed(1) + ' km';
}

// RT-3: elevation labels go through the same preference (m/ft).
function _fmtElev(v) {
  var n = (typeof v === 'number') ? v : parseFloat(v);
  if (!isFinite(n)) return '--';
  try {
    if (typeof window !== 'undefined' && window.Units
        && typeof window.Units.formatElevation === 'function') {
      return window.Units.formatElevation(n);
    }
  } catch (_) { /* fall through to metric */ }
  return Math.round(n) + ' m';
}

// i18n (established in-shell pattern — window._sharedPanel.t wraps
// window.globalT against TD_ATTR_BRIDGE_DICT; falls back to the English
// fallback string when the helper isn't wired). `vars` fills the dictionary's
// {placeholder} slots: window.globalT is a LOOKUP only (js/i18n-dict.mjs), so
// a note that names a value (the overdue duration, the forecast horizon)
// MUST interpolate here or it ships the literal token.
var _S = (typeof window !== 'undefined' && window._sharedPanel) || { t: function (_, f) { return f || ''; } };
var _t = function _t(key, fallback, vars) {
  var s = (typeof _S.t === 'function') ? _S.t(key, fallback || key) : (fallback || key);
  if (vars && typeof s === 'string') {
    for (var vk in vars) {
      if (Object.prototype.hasOwnProperty.call(vars, vk)) {
        s = s.split('{' + vk + '}').join(String(vars[vk]));
      }
    }
  }
  return s;
};

function _getDraft() {
  try {
    if (typeof window !== 'undefined' && window.atReadTripDraft) {
      return window.atReadTripDraft();
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem('td_shell_designer_draft');
      if (raw) return JSON.parse(raw);
    }
  } catch (_) {}
  return null;
}

function _getTripState() {
  try {
    if (typeof window !== 'undefined' && window.atDeriveTripState) {
      return window.atDeriveTripState();
    }
    var cs = _readConfirmState();
    if (cs && cs.tripState) return cs.tripState;
  } catch (_) {}
  return 'pre-deploy';
}

// Plugin availability (canonical gate, mirrors atIsPluginEnabled in
// ActiveTripView + the rail's _deployedPluginEnabled): the Gear Pack /
// Route tabs are hidden when their owning plugin is disabled — same parity
// as the stepper skipping the step and the rail dropping the button
// (user request).
function _pluginEnabled(id) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
      return !!window.globalIsPluginEnabled(id);
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem('plugin_' + id) !== 'false';
    }
  } catch (_) {}
  return true;
}

// ── Real-data helpers (user request: the panel must not show dummy data) ──
// All values are derived from the app's live sources: the trip draft, the
// applied route (draft.routeId → SavedRoutesPanel), the weather service
// (__tdWeatherService), the confirm state, and the gear pack (lastApiResult
// totalList + td_gear_checklist + td_gear_worn_state).

function _getWeather() {
  try {
    var draft = _getDraft() || {};
    var ws = typeof window !== 'undefined' ? (window.__tdWeatherService || window.WeatherInteractor || (typeof window.WeatherService === 'function' ? new window.WeatherService(new window.MockWeatherProvider()) : null)) : null;
    if (ws && typeof ws.getWeatherData === 'function') {
      return ws.getWeatherData(draft.origin || 'Mock City', false, draft.forecastSource || 'live');
    }
  } catch (_) {}
  return null;
}

function _getRoute() {
  try {
    var draft = _getDraft() || {};
    // One by-id lookup owner (RouteUiHelpers.findSavedRoute → the panel's live
    // list, else the td_saved_routes key).
    if (draft.routeId && typeof window !== 'undefined' && window.RouteUiHelpers &&
        typeof window.RouteUiHelpers.findSavedRoute === 'function') {
      return window.RouteUiHelpers.findSavedRoute(draft.routeId);
    }
  } catch (_) {}
  return null;
}

function _getConfirm() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem('td_active_trip_confirm_state');
      if (raw) { var p = JSON.parse(raw); if (p && typeof p === 'object') return p; }
    }
  } catch (_) {}
  return { weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' };
}

// Normalized name for dedup — strips emoji/punctuation so a planned item
// ('Puffy Jacket 🧥') and its checklist key ('Puffy Jacket') still match.
function _normGearName(n) {
  return String(n || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

// Owned closet items (GearRepository → td_gear_closet → td_all_gear), matching
// PR-SEP-6c (audit D7): `td_all_gear` is gone from this cascade. Nothing writes
// it, so reading it could surface a stale closet whenever td_gear_closet was
// legitimately empty. gearClosetStore reads it once as a last resort and
// migrates it forward, which is what makes dropping it here safe.
// GearPackCore._getOwnedClosetItems so the Active Trip tab has a fallback when
// no plan/result is loaded.
function _getOwnedClosetItems() {
  var closet = [];
  try {
    if (typeof window !== 'undefined' && window.GearRepository && typeof window.GearRepository.getAll === 'function') {
      var all = window.GearRepository.getAll();
      if (Array.isArray(all) && all.length > 0) closet = all.slice();
    }
  } catch (_) {}
  if (!closet.length) {
    try {
      var raw = (typeof window !== 'undefined' && window.localStorage) ?
        (window.localStorage.getItem('td_gear_closet') || window.localStorage.getItem('trip_dialed_master_gear_cache')) : null;
      if (raw) closet = JSON.parse(raw);
    } catch (_) {}
  }
  return closet;
}

// The ONE completion pair this panel states: the canonical checklist progress
// (`window.gearPackChecklistProgress` — GearPackCore, published by
// GearPackWidget), the same read the Gear Pack card's badge, the mini preview
// and the Gear Weight card's `Confirm gear packed (x/y)` button state.
// `_getGearPackChecklist()` below still owns the ROWS and their WEIGHTS (which
// items this trip packs, and how heavy they are); the FRACTION is the
// checklist's. Stating this list's own fraction read the closet during an
// Active Trip — the plan cache is nulled there — so the tab could report
// "0 / 67 items packed for this trip" while the checklist held two ticks.
// `null` when the bridge is absent (a pre-boot page): fail soft to the list.
function _gearChecklistPair() {
  try {
    if (typeof window !== 'undefined' && typeof window.gearPackChecklistProgress === 'function') {
      var p = window.gearPackChecklistProgress();
      if (p && p.total !== undefined && p.total !== null) {
        var total = Math.max(0, Number(p.total) || 0);
        var packed = Math.min(Math.max(0, Number(p.packed) || 0), total);
        return { packed: packed, total: total, pct: total > 0 ? Math.round((packed / total) * 100) : 0 };
      }
    }
  } catch (_) {}
  return null;
}

// Checklist/companion gear pack: aggregates items from lastApiResult.totalList
// → draft.totalList → owned closet, then merges with live checklist + worn
// state using normalized-name matching so packed counts and weights are correct
// even when names carry emoji/case differences.
function _getGearPackChecklist() {
  var out = { items: [], total: 0, packedCount: 0, baseG: 0, wornG: 0, consG: 0, pct: 0, groups: {} };
  try {
    var all = [];
    try {
      if (typeof window !== 'undefined' && window.lastApiResult &&
          Array.isArray(window.lastApiResult.totalList) && window.lastApiResult.totalList.length > 0) {
        all = window.lastApiResult.totalList.slice();
      }
    } catch (_) {}
    if (!all.length) {
      var draft = _getDraft();
      if (draft && Array.isArray(draft.totalList) && draft.totalList.length > 0) {
        all = draft.totalList.slice();
      }
    }
    if (!all.length) {
      all = _getOwnedClosetItems();
    }
    /* THE TRIP'S PACK IS BIGGER THAN THE CLOSET. `all` above is closet-shaped
       (the API list, the draft's list, the owned closet), but a packed row does
       not have to live in the closet: a GHOST — a recommendation the user packed
       without ever creating the item — and an owned item since deleted from the
       closet are both checklist rows the closet cannot answer for.

       They used to resolve to NOTHING here, and the pane's two halves then
       disagreed in the field (user report, reproduced): the header read
       "15 / 15 items packed · 0 g" directly above "No items packed yet", every
       weight tile read 0 g, and the Dead Weight Audit offered NO control at
       all — the used/unused toggle is injected only into packed rows, so the
       audit was unreachable on exactly the trip it exists for.

       `_mergeGhostRows` is the pack's OWN merge (the Gear Pack card calls this
       same helper), so a ghost row here is the same row there, category and
       weight included. */
    try { _mergeGhostRows(all); } catch (_) {}
    /* …and the rows that live ONLY on the checklist.
     *
     * The HydrationScenario-derived rows (Water Carry / Food Rations /
     * Electrolyte Tabs) and the NOT-IN-CLOSET gap-fill recommendations are rows
     * the pack renders and the user ticks, but they have no closet twin — so a
     * list built from the closet-shaped `all` above simply does not contain
     * them. The pack's own universe counts them (`15 / 15 items packed`), which
     * is how this pane could show a count above a list that was missing the
     * rows it counted, and why every CONSUMABLE was missing while the Consum.
     * tile read 0 g: food and hydration are exactly the layers that arrive as
     * derived rows rather than closet items.
     *
     * `gearPackPublishedExtraRows` is the widget's OWN published facts (category
     * painted, weight, layer) — not a re-scan of the hydration plan here, which
     * is the second answer this file keeps avoiding. */
    try {
      var published = gearPackPublishedExtraRows() || [];
      var _seen = {};
      for (var ai = 0; ai < all.length; ai++) {
        var an = all[ai] && (all[ai].name || all[ai].item || all[ai]._name);
        var ak = _normGearName(an);   // this file's own normalizer, not a second copy
        if (ak) _seen[ak] = true;
      }
      for (var pi = 0; pi < published.length; pi++) {
        var prow = published[pi] || {};
        var pk = _normGearName(prow.name);
        if (!prow.name || !pk || _seen[pk]) continue;
        _seen[pk] = true;
        all.push({
          name: prow.name,
          item: prow.name,
          category: prow.category || 'Essentials',
          weight: prow.weight || 0,
          // The row's OWN Counts-As (`consumable` for the derived hydration and
          // food rows), kept SEPARATE from its layer: `weightType` is what
          // `_countsAs` reads, and a layer is not a weight type. The layer goes
          // on its own field below because it is a different kind of fact — it
          // is how this row is CLASSIFIED when the item itself states nothing
          // (see the `_rowCountsAs` call in the loop).
          weightType: prow.weightType || '',
          _publishedLayer: prow.layer || '',
          subcategory: prow.sub || '',
          // The row badges in THIS pane are read as the literals 'must' /
          // 'auto' (see the render below), and a published recommendation
          // carries no such literal — so it is not invented here. The row is
          // listed; what it is called is the pack's business.
          _must: prow.must === true
        });
      }
    } catch (_) {}
    var worn = {};
    try { var rawW = window.localStorage.getItem('td_gear_worn_state'); if (rawW) worn = JSON.parse(rawW) || {}; } catch (_) {}
    // Packed state comes from the OWNER, not from a private re-read of
    // td_gear_checklist. This pane used to build its own normalized key set
    // from localStorage while the headline count came from
    // gearPackChecklistProgress() — two statements of one fact, which could
    // disagree. When they did, the pane reported `16/16 · 100%` above a list
    // reading "No items packed yet", every weight tile showed 0 g, and the
    // Dead Weight Audit said "0 g · No dead weight" while offering no control at
    // all (the used/unused toggle is injected only into rows whose checkbox is
    // checked). The audit was unreachable on exactly the trip it exists for.
    var packedKeys = {};
    try { packedKeys = gearPackPackedKeySet() || {}; } catch (_) { packedKeys = {}; }
    for (var i = 0; i < all.length; i++) {
      var it = all[i];
      if (!it) continue;
      var name = it.name || it.item || it._name || '';
      if (!name) continue;
      // ONE weight seam (GearPackCore.gearResolvedWeight): typed override → the
      // row's own weight → the engine's estimate. This read `it.weight ||
      // it.weightG` raw, so a weight the user typed into the gear pack never
      // reached this summary. `weightG` is THIS list's spelling for a published
      // row, so it is folded into the field the seam reads instead of being
      // dropped — the seam owns the rule, not the caller.
      var wtRow = (it.weight == null && it.weightG != null)
        ? { name: name, weight: Number(it.weightG) }
        : it;
      var wt = gearResolvedWeight(wtRow);
      // The Gear Pack card's Counts-As is the authority (see _countsAs), so the
      // deploy summary reads it rather than re-deriving worn/consumed from
      // `weightType` and arriving at a different split for the same pack.
      // A PUBLISHED row carries the layer the pack painted it under, which is
      // often the only thing that says "worn": Trail Sandals states no
      // `weightType`, and reading it as carry printed its 420 g beside the other
      // worn rows instead of the Worn badge — three rows in one group, two of
      // them wearing and one silently not. `_rowCountsAs` is Core's own answer
      // for exactly this ("what this row COUNTS AS, when the renderer knows a
      // layer the item itself may not state"), and it still honours a stored
      // choice and a stated `weightType` first.
      var atCountsAs = it._publishedLayer
        ? _rowCountsAs(name, it, { layerCls: it._publishedLayer })
        : _countsAs(name, it);
      var isWorn = atCountsAs === 'worn';
      var isCons = atCountsAs === 'consumable';
      var packed = _packedKeyHas(packedKeys, name);
      // THE ITEM'S OWN VISUAL, not the category's. `_itemVisual` is the pack's
      // ONE resolver — a stored photo first, then the item's own emoji, then a
      // keyword thumb on the name — so a row here is the same picture the Gear
      // Pack card, the pack summary and the optimizer's cells draw. The pane
      // used to have no icon at all and stamped a generic 🎒 on every packed
      // row, which says "bag" about fifteen different things (user report: the
      // rows need their real icons, not generic ones). It returns HTML — an
      // escaped glyph or an `<img>` whose src went through `_safeUrl` — which
      // is why it is stored, not re-escaped at the call site.
      var atCat = it.category || 'Essentials';
      var visual = '';
      try { visual = _itemVisual(it, atCat, { cls: 'atf-gear-thumb' }) || ''; } catch (_) { visual = ''; }
      out.items.push({ name: name, category: atCat, subcategory: it.subcategory || '', wt: wt, type: isWorn ? 'worn' : (isCons ? 'cons' : 'base'), packed: packed, badge: it._badge || '', visual: visual });
      out.total++;
      if (packed) {
        out.packedCount++;
        if (isWorn) out.wornG += wt;
        else if (isCons) out.consG += wt;
        else out.baseG += wt;
      }
    }
    if (out.total > 0) out.pct = Math.round((out.packedCount / out.total) * 100);
    // Replace the list-derived fraction with the canonical checklist pair.
    // The list numbers above stay the fallback for a build with no seam, and
    // the rows keep their own flags (they are this panel's content, not the
    // fraction).
    var _pair = _gearChecklistPair();
    if (_pair) { out.packedCount = _pair.packed; out.total = _pair.total; out.pct = _pair.pct; }
    // GROUP ORDER and ROW ORDER come from the CHECKLIST's owner, not from the
    // order the source list happened to arrive in (user report: "this is not
    // sorted in the order we have it in the gear checklist with the category
    // and subcategory order — it is supposed to be unified but here it doesn't
    // show properly").
    //
    // Two levels of the same fact were being answered twice:
    //  • the key was the RAW category string, so 'Cook & Hydration' (a closet
    //    row) and 'Cook & Hydration 🍳' (a plan-derived row) opened TWO groups
    //    with the same heading — the derived hydration rows sat in their own
    //    copy of the category at the bottom of the pane. `_catKey` merges them.
    //  • insertion order is the source list's order, so the categories read
    //    differently here than on every other pack surface. `_catRank` and
    //    `_checklistSubRank` are the two rankings the checklist paints with
    //    (the Dead Weight tab already sorts through these same seams).
    var _groupByKey = {};
    for (var g = 0; g < out.items.length; g++) {
      var it2 = out.items[g];
      var _gk = _catKey(it2.category || 'Essentials');
      if (!_groupByKey[_gk]) _groupByKey[_gk] = [];
      _groupByKey[_gk].push(it2);
    }
    var _gkKeys = Object.keys(_groupByKey).sort(function (a, b) {
      var ra = _catRank(a);
      var rb = _catRank(b);
      var na = typeof ra === 'number' && isFinite(ra) ? ra : Number.MAX_SAFE_INTEGER;
      var nb = typeof rb === 'number' && isFinite(rb) ? rb : Number.MAX_SAFE_INTEGER;
      if (na !== nb) return na - nb;
      return String(a).localeCompare(String(b));
    });
    for (var gki2 = 0; gki2 < _gkKeys.length; gki2++) {
      var _ok = _gkKeys[gki2];
      // STABLE: ties keep the source order, exactly as the checklist's own
      // subcategory sort does — rows inside one subcategory stay put.
      _groupByKey[_ok].sort(function (a, b) { return _checklistSubRank(a) - _checklistSubRank(b); });
      out.groups[_ok] = _groupByKey[_ok];
    }
  } catch (_) {}
  return out;
}

// ── Gear checklist persistence (canonical contract) ────────────────────
// Toggles in this widget's gear tab are REAL pack mutations, and they now go
// through the ONE owner (`gearPackChecklistMutation`) like every other pack
// surface: the key is resolved with `_checklistKeyFor`, the plan/ghost/used
// rows stay in step, and the "changing something → confirm again" invalidation
// runs once from `_writeChecklist` instead of a private copy here.

// READ-ONLY now: this panel no longer writes the checklist, so this is just
// the view. It still heals the legacy ARRAY shape (typeof [] === 'object')
// for the same reason GearPackCore._getPackedState does — an array checklist is
// a supported state, and a view that rendered it as an empty pack while every
// other surface listed its rows is the one disagreement this is here to remove.
function _readChecklist() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    var raw = window.localStorage.getItem('td_gear_checklist');
    if (raw) {
      var p = JSON.parse(raw);
      if (p && typeof p === 'object' && !Array.isArray(p)) return p;
    }
  } catch (_) {}
  return {};
}

function _readConfirmState() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    var raw = window.localStorage.getItem('td_active_trip_confirm_state');
    if (raw) { var p = JSON.parse(raw); if (p && typeof p === 'object') return p; }
  } catch (_) {}
  return null;
}

// The SAME intent, through the ONE owner. This panel used to write the
// checklist itself, which put two real bugs behind one missing import:
//
//  1. It wrote the ROW's own name. The checklist is keyed by the item's name
//     while the universe is keyed by the NORMALIZED name, so an untick wrote
//     `{"Puffy Jacket 🧥": true, "Puffy Jacket": false}` and `_packedKeySet`
//     — which only ever ADDS on `=== true` — still answered "packed". The
//     checkbox looked unticked here and stayed ticked everywhere else.
//  2. `_readChecklist` accepted an array (typeof [] === 'object'), and
//     `JSON.stringify` drops string keys written onto an array, so the merged
//     write was DISCARDED on the way out. The checkbox moved, the progress bar
//     updated, and nothing persisted.
//
// `gearPackChecklistMutation` resolves the key through `_checklistKeyFor`,
// keeps the plan/ghost/used rows in step, heals the array shape through
// `_getPackedState`, and runs the single `_writeChecklist` invalidation + the
// `td:gear-closet-changed` announcement the private copy skipped — which is
// what kept the Hydration planner, the Trip Dialer cell and the Briefing gear
// cell showing pre-toggle counts until they were remounted.
function _persistGearUpdateThroughCore(entries) {
  var names = Object.keys(entries || {});
  if (!names.length) return;
  for (var i = 0; i < names.length; i++) {
    try {
      // `set`, not `toggle`: these callers STATE a value. A toggle would invert
      // whatever the row already held, so a bulk "check these" would unpack the
      // rows that were already checked.
      gearPackChecklistMutation('set', { name: names[i], packed: entries[names[i]] === true });
    } catch (_) { /* one bad row must not abandon the rest */ }
  }
}

function _fmtWt(g) {
  if (g == null || isNaN(g)) return '--';
  if (g >= 1000) return (g / 1000).toFixed(2) + ' kg';
  return Math.round(g) + ' g';
}

// ── Trip-status helpers (user request: the widget shows real trip summary
// info before launch and while live) ───────────────────────────────────

// Human-friendly duration: "2d 4h 12m" / "4h 12m" / "12m".
function _fmtCountdown(secs) {
  if (!secs || isNaN(secs) || secs < 0) return '';
  secs = Math.round(secs);
  var d = Math.floor(secs / 86400);
  var h = Math.floor((secs % 86400) / 3600);
  var m = Math.floor((secs % 3600) / 60);
  if (d > 0) return d + 'd ' + h + 'h ' + m + 'm';
  if (h > 0) return h + 'h ' + m + 'm';
  return m + 'm';
}

// Elapsed/countdown clock — plain HH:MM:SS under 24h, and "4d 8h 58m" past
// it. The SAME format the Timer widget's #ov-timer uses, so the live status
// hero and the timer row read identically and tick together (user report: the
// hero showed "2h 16m" while the timer row showed "02:17:31", and the hero
// only refreshed every 30s).
//
// The day rollover is NOT optional: `h` is a raw hour count, so a trip left
// running for 29 days printed "696:23:25" — an hour figure read as a clock
// (user report). The Active Trip hero's own timer already rolls over
// (`atFormatHeroTimer`: "a 104-hour countdown is unreadable as 104:58:15"),
// so this widget asks THAT formatter first and the two surfaces cannot
// disagree about a long trip. The inline copy is the same rule, for a boot
// where the AT module has not loaded — deliberately identical to
// `atFormatHeroTimer`, not a second opinion.
function _fmtClock(secs) {
  if (secs == null || isNaN(secs) || secs < 0) return '';
  secs = Math.floor(secs);
  try {
    if (typeof window !== 'undefined' && typeof window.atFormatHeroTimer === 'function') {
      return window.atFormatHeroTimer(secs);
    }
  } catch (_) { /* AT module partial — use the inline copy */ }
  var d = Math.floor(secs / 86400);
  if (d > 0) {
    var dh = Math.floor((secs % 86400) / 3600);
    var dm = Math.floor((secs % 3600) / 60);
    return d + 'd ' + dh + 'h ' + dm + 'm';
  }
  var h = Math.floor(secs / 3600);
  var m = Math.floor((secs % 3600) / 60);
  var s = secs % 60;
  return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
}

// Seconds elapsed since the trip deployed (mirrors atElapsedSinceDeploy /
// TimerWidget: window mirror OR localStorage, epoch ms or date string).
function _getElapsedSecs() {
  try {
    if (typeof window === 'undefined') return null;
    var raw = (typeof window.mission_deployed_at !== 'undefined' && window.mission_deployed_at) ||
      (window.localStorage && window.localStorage.getItem('mission_deployed_at')) ||
      (window.lastApiResult && window.lastApiResult.deployedAt);
    if (!raw) return null;
    var depMs = _deployStampMs(raw);
    if (depMs == null) return null;
    return Math.max(0, Math.floor((Date.now() - depMs) / 1000));
  } catch (_) { return null; }
}

// A deploy stamp as epoch ms — epoch ms, or the legacy en-GB "DD/MM/YYYY HH:MM"
// string the deploy flow used to write.
//
// `new Date('05/11/2026 13:02')` reads that string MONTH-first, i.e. 11 May, so
// a trip started on 5 November reported "178d 1h 0m" elapsed (user report
// 2026-11: "after I restarted this shows a weird number"). Day-first when the
// string is day-first, exactly like the hero's `atParseDeployStamp`.
function _deployStampMs(raw) {
  if (raw == null || raw === '') return null;
  try {
    var s = String(raw).trim();
    if (s === '') return null;
    if (/^\d+$/.test(s)) {
      var n = Number(s);
      return isFinite(n) ? n : null;
    }
    var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
    if (m) {
      var d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]),
        Number(m[4] || 0), Number(m[5] || 0), Number(m[6] || 0));
      return isNaN(d.getTime()) ? null : d.getTime();
    }
    var parsed = new Date(s);
    return isNaN(parsed.getTime()) ? null : parsed.getTime();
  } catch (_) { return null; }
}

// Seconds until the draft's startDate (null when unset or already past).
function _getStartsInSecs(draft) {
  try {
    if (!draft || !draft.startDate) return null;
    var startMs = new Date(draft.startDate).getTime();
    if (isNaN(startMs)) return null;
    return Math.max(0, Math.floor((startMs - Date.now()) / 1000));
  } catch (_) { return null; }
}

// Real hydration summary — single source of truth: the HydrationScenario
// module, exposed on the existing window.HydrationScenarioCalculator bridge
// (set by the HydrationTrackerFull widget). Returns null when the planner hasn't
// loaded yet, so the widget degrades gracefully instead of duplicating the
// scenario math.
//
// The plan it reads is `tripPlanResult` — the frozen plan a STARTED trip
// recommends, else the engine on the trip draft — not `calculate(tripDraft)`. A
// live recomputation here meant this card could state a trip total the planner,
// the pack and the compact card had already moved past, which is the second
// answer (user report 2026-11-22) this file is otherwise careful to avoid.
function _getHydrationSummary(draft) {
  try {
    if (typeof window === 'undefined' || !window.HydrationScenarioCalculator) return null;
    var hsc = window.HydrationScenarioCalculator;
    var r = null;
    if (typeof hsc.tripPlanResult === 'function') {
      r = hsc.tripPlanResult(draft || {});
    } else {
      // A partial boot / test stub that predates the seam still answers from the
      // engine, exactly as this card did before.
      var trip = (typeof hsc.tripDraftScenario === 'function')
        ? hsc.tripDraftScenario(draft || {})
        : null;
      if (!trip) return null;
      r = hsc.calculate(trip);
    }
    if (!r || typeof r.totalWater !== 'number') return null;
    return {
      water: r.totalWater,
      pace: r.perPersonWaterRate,
      kcal: r.totalCalories,
      electrolytes: r.electrolytes,
      foodKg: r.foodKg,
      // WHO the totals are for. The chips above answer "how much", and on a
      // trip with crew or an animal the plan also has to answer "whose share" —
      // which is the same people[]/pets[] the planner and the pack rows read,
      // each carrying that member's own optional stature and refined flag.
      people: Array.isArray(r.people) ? r.people : [],
      pets: Array.isArray(r.pets) ? r.pets : [],
      tripDays: r.tripDays
    };
  } catch (_) { return null; }
}

/**
 * The per-member half of the status card: each person and animal with their own
 * litres and kcal, the optional inputs behind a refined figure, and the badge
 * that says whether those inputs were the ones used.
 *
 * A solo trip is fully described by the totals, so this renders only for a party
 * of two or more — the same rule the planner's own breakdown uses. The words
 * come from the service that owns those fields (`memberStatureLabel` /
 * `memberEstimateBadge`), so this card and the Trip Stats card cannot end up
 * describing the same member differently.
 */
function _hydrationMembersHtml(hydr) {
  if (!hydr) return '';
  var members = (hydr.people || []).concat(hydr.pets || []);
  if (members.length < 2) return '';
  var rows = '';
  for (var i = 0; i < members.length; i++) {
    var m = members[i];
    if (!m || typeof m.waterL !== 'number') continue;
    var stated = memberStatureLabel(m, _t);
    var badge = memberEstimateBadge(m, _t);
    var chip = badge
      ? '<span class="atf-hydr-chip' + (m.restRefined ? ' atf-hydr-chip--on' : '') + '">' + _esc(badge) + '</span>'
      : '';
    rows += '<div class="atf-hydr-mbr" role="listitem">'
      + '<span class="atf-hydr-i" aria-hidden="true">' + _esc(m.icon || (m.type === 'pet' ? '\u{1F43E}' : '\u{1F9CD}')) + '</span>'
      + '<span class="atf-hydr-main">'
      + '<span class="atf-hydr-name">' + _esc(m.name || '') + '</span>'
      + (stated ? '<span class="atf-hydr-sub">' + _esc(stated) + ' ' + chip + '</span>'
        : (chip ? '<span class="atf-hydr-sub">' + chip + '</span>' : ''))
      + '</span>'
      + '<span class="atf-hydr-val">' + m.waterL.toFixed(1) + ' L · ' + Math.round(m.calories || 0).toLocaleString() + ' kcal</span>'
      + '</div>';
  }
  if (!rows) return '';
  return '<div class="atf-hydr-members" role="list" aria-label="' + _esc(_t('widget.activeTrip.status.perMemberAria', 'Water and food per member')) + '">'
    + rows + '</div>';
}

// Activity display label for the itinerary chip (the draft stores the
// activity key; the same four keys the HydrationScenario ACTIVITIES use).
function _activityLabel(key) {
  var labels = { walk: 'Walk', hike: 'Hike', run: 'Run', cycle: 'Cycle' };
  return (key && labels[key]) ? labels[key] : (key ? String(key) : '');
}

// ── Inject CSS ─────────────────────────────────────────────────────────────

var _cssInjected = false;

function _injectActiveTripStyles() {
  if (_cssInjected) return;
  _cssInjected = true;

  var css =
    // Reskinned surfaces (match conditions card .td-insp-card deep glass aesthetic):
    // Sleek dark glass with deep slate-900/950 gradient (rgba(15, 23, 42, 0.85) -> rgba(8, 14, 28, 0.92))
    // with 1px solid rgba(255, 255, 255, 0.1) and 20px blur.
    '.atf-widget { font-family:var(--font-sans, "Inter", sans-serif); color:var(--text-primary, #f8fafc); display:flex; flex-direction:column; background:rgba(15, 23, 42, 0.95); height:100%; }' +
    '.atf-head { display:flex; align-items:center; justify-content:space-between; padding:14px 18px; border-bottom:1px solid rgba(255, 255, 255, 0.08); background:rgba(15, 23, 42, 0.85); backdrop-filter:blur(16px); }' +
    // The Route & Stops pane IS the Trip Route panel (mounted `embedded`, so the
    // tab is its title). The widget head — the current place and the "Active
    // Trail" badge — restated the view above a pane that already names it, so it
    // steps aside while that tab is open (user request 2026-12-04). The tab
    // state lives on the root as one attribute, set by the ONE activator.
    '.atf-widget[data-atf-active-tab="route"] .atf-head { display:none; }' +
    // Panel head matches the Briefing side panel head (.at-side-title): Sora
    // uppercase slate label with a 16px emoji — the two inspector panels now
    // read as the same chrome family (user request: match the briefing).
    '.atf-title { font-family:var(--font-display, "Sora", sans-serif); font-size:11px; font-weight:800; letter-spacing:1.2px; text-transform:uppercase; color:var(--text-secondary, #94a3b8); display:flex; align-items:center; gap:8px; line-height:1; }' +
    '.atf-title .emoji { font-size:16px; line-height:1; display:inline-flex; align-items:center; justify-content:center; flex:0 0 auto; }' +
    // Place-name doors (title + next stop): the text keeps the surrounding
    // type, gains a dotted underline as the affordance, and a visible focus
    // ring — they are real buttons, not spans pretending to be one.
    '.atf-place-door { font:inherit; color:inherit; background:none; border:0; padding:0; margin:0; cursor:pointer; text-align:left; border-bottom:1px dashed rgba(255,255,255,0.28); line-height:inherit; display:inline-flex; align-items:center; }' +
    '.atf-place-door:hover { color:var(--accent, #22d3ee); border-bottom-color:currentColor; }' +
    '.atf-place-door:focus-visible { outline:2px solid var(--accent, #22d3ee); outline-offset:2px; border-radius:3px; }' +
    '.atf-status-next-name .atf-place-door { display:inline; min-width:0; overflow:hidden; text-overflow:ellipsis; }' +
    '.atf-badge { display:inline-flex; align-items:center; gap:6px; color:var(--success, #10b981); border:1px solid rgba(16, 185, 129, 0.35); background:rgba(16, 185, 129, 0.12); font-size:10.5px; font-weight:800; padding:3px 9px; border-radius:99px; height:26px; line-height:1; box-sizing:border-box; }' +
    '.atf-badge .dot { width:6px; height:6px; border-radius:50%; background:var(--success, #10b981); box-shadow:0 0 8px var(--success, #10b981); animation:atfPulse 1.8s infinite ease-in-out; }' +
    '@keyframes atfPulse { 0%, 100% { opacity:1; transform:scale(1); } 50% { opacity:0.35; transform:scale(0.85); } }' +
    
    // Tabs Bar. The row is a segmented control on an inset track: without the
    // track the tabs read as three unrelated buttons floating on the widget
    // glass. The shape (gap/padding/radius/hairline) mirrors the Journal's
    // full-panel tab bar (.jfd-tabs in src/styles/JournalWidget.css) so the
    // app's two full panels read the same; the emerald active state stays this
    // widget's own accent. The recessed fill is this widget's deep-slate
    // surface (same as .atf-wrap-box) rather than the journal's near-black,
    // which the reskin contract below forbids here.
    // The track is inset to .atf-body's 16px so the tab row and the cards below
    // share one left edge.
    '.atf-tabs-bar { display:flex; gap:4px; margin:12px 16px 0; padding:3px; overflow-x:auto; background:rgba(8, 14, 28, 0.55); border:1px solid rgba(255, 255, 255, 0.08); border-radius:10px; scrollbar-width:none; }' +
    // The narrow sheet (up to 320px) scrolls rather than clipping labels; a
    // scrollbar drawn inside the rounded track looks broken, and the cut-off
    // tab is the affordance. Same treatment as the journal day-pill row.
    '.atf-tabs-bar::-webkit-scrollbar { display:none; }' +
    // margin:0 + width:auto neutralize the legacy unscoped `button {
    // margin-top:25px }` / `input,select,button { width:100% }` from
    // _forms.css — without it the tabs sit 25px below the bar's top edge
    // (AGENTS.md §4.6: don't expand the legacy global-state surface, scope
    // the override here). Same pattern as GearPackWidget.mjs opt-action-btn.
    '.atf-tab { font-family:inherit; flex:1; padding:7px 6px; border-radius:8px; font-size:11px; font-weight:800; color:var(--text-secondary, #94a3b8); background:transparent; border:1px solid transparent; display:flex; align-items:center; justify-content:center; gap:4px; cursor:pointer; white-space:nowrap; transition:all 0.15s ease; margin:0; width:auto; }' +
    '.atf-tab:hover { background:rgba(255, 255, 255, 0.06); color:#fff; }' +
    '.atf-tab.active { background:rgba(16, 185, 129, 0.18); color:#6ee7b7; border-color:rgba(16, 185, 129, 0.45); box-shadow:0 2px 8px rgba(16, 185, 129, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.06); }' +
    // The tab row is the panel's primary navigation and had no focus ring at
    // all (the sibling conditions toggle has one); keyboard users could not
    // tell which tab they were on.
    '.atf-tab:focus-visible { outline:2px solid var(--accent, #06b6d4); outline-offset:2px; }' +
    '@media (prefers-reduced-motion:reduce){ .atf-tab { transition:none; } }' +
    
    // Body & Cards
    '.atf-body { flex:1; overflow-y:auto; padding:14px 16px; display:flex; flex-direction:column; gap:12px; }' +
    '.atf-tab-pane { display:none; flex-direction:column; gap:12px; animation:atfFade 0.2s ease; }' +
    '.atf-tab-pane.active { display:flex; }' +
    '@keyframes atfFade { from { opacity:0; transform:translateY(4px); } to { opacity:1; transform:translateY(0); } }' +
    
    // Cards (.td-insp-card deep glass styling)
    '.atf-card { position:relative; overflow:hidden; background:linear-gradient(165deg, rgba(15, 23, 42, 0.85) 0%, rgba(8, 14, 28, 0.92) 100%); border:1px solid rgba(255, 255, 255, 0.1); border-radius:16px; padding:16px; box-shadow:0 12px 36px rgba(0, 0, 0, 0.4), inset 0 1px 1px rgba(255, 255, 255, 0.08); backdrop-filter:blur(20px); -webkit-backdrop-filter:blur(20px); transition:all 0.25s cubic-bezier(0.16, 1, 0.3, 1); }' +
    '.atf-card:hover { border-color:color-mix(in srgb, var(--atf-acc, #10b981) 35%, transparent); box-shadow:0 16px 40px rgba(0, 0, 0, 0.5), 0 0 20px color-mix(in srgb, var(--atf-acc, #10b981) 12%, transparent); }' +
    // Card hairline mirrors .br-card: a soft color-mix fade of the accent
    // (strong at the left edge → transparent right), not a hard color bar.
    '.atf-card::before { content:""; position:absolute; top:0; left:14px; right:14px; height:2px; border-radius:0 0 4px 4px; background:linear-gradient(90deg, color-mix(in srgb, var(--atf-acc, #10b981) 70%, transparent) 0%, color-mix(in srgb, var(--atf-acc, #10b981) 18%, transparent) 100%); opacity:0.8; }' +
    // ── Status card compaction (user request: "a bit more compact, height
    // wise"). Measured, not guessed: the full card is 223px, and the harness
    // could not measure it faithfully — atf-status-window and atf-status-next
    // need state==='active' AND a next waypoint, so a live read there covered 3
    // of the 5 blocks and read 132px. These numbers come from rendering the SAME
    // markup against the SAME rules outside that data dependency.
    //
    // Scoped to the status card: `.atf-card` is shared with the Conditions and
    // Quick Log cards, so trimming its padding here would silently resize two
    // surfaces nobody asked about.
    '.atf-card[data-atf-card="status"] { padding:12px; }' +
    // The "Next Stop" caption was a whole row of its own above the stop name.
    // It is a CAPTION, not a control, so it belongs inline with the thing it
    // captions — and the "All Stops →" door moves to the right of that same row,
    // so the header row disappears without deleting anything inside it. The label
    // stays real translated DOM text (no ::before), so nothing that reads the
    // stop name, or a screen reader, loses it.
    '.atf-status-next-row { margin-top:0; align-items:center; }' +
    '.atf-status-next-name { display:flex; align-items:baseline; }' +
    '.atf-status-next-lbl { display:inline-flex; margin-right:6px; }' +
    '.atf-card-head { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:10px; }' +
    '.atf-card-title { display:flex; align-items:center; gap:6px; font-size:9px; font-weight:800; color:var(--text-secondary, #94a3b8); text-transform:uppercase; letter-spacing:0.8px; }' +
    '.atf-card-action { font-size:10px; color:var(--atf-acc, #06b6d4); cursor:pointer; font-weight:700; white-space:nowrap; margin:0; width:auto; }' +
    '.atf-card-action:hover { text-decoration:underline; }' +
    // "Open full map" — a real BUTTON (not the text-link .atf-card-action the
    // other heads use), because it acts rather than navigates: it gets the
    // pill's own hit area, hover tint and a visible focus ring, and
    // margin-left:auto keeps it beside the ▾ toggle in the head's
    // space-between row (three children would otherwise spread apart).
    '.atf-card-foot { margin-top:10px; padding-top:9px; border-top:1px solid rgba(255, 255, 255, 0.08); display:flex; }' +
    '.atf-card-foot .atf-open-map-btn { margin:0; width:100%; justify-content:center; }' +
    '.atf-open-map-btn { font-family:inherit; margin:0 0 0 auto; padding:5px 10px; min-height:30px; display:inline-flex; align-items:center; gap:5px; border-radius:8px; font-size:10px; font-weight:800; letter-spacing:0.2px; white-space:nowrap; cursor:pointer; color:var(--atf-acc, #06b6d4); background:color-mix(in srgb, var(--atf-acc, #06b6d4) 14%, transparent); border:1px solid color-mix(in srgb, var(--atf-acc, #06b6d4) 38%, transparent); transition:background 0.2s ease, border-color 0.2s ease; }' +
    '.atf-open-map-btn:hover { background:color-mix(in srgb, var(--atf-acc, #06b6d4) 24%, transparent); border-color:color-mix(in srgb, var(--atf-acc, #06b6d4) 55%, transparent); }' +
    '.atf-open-map-btn:focus-visible { outline:2px solid var(--atf-acc, #06b6d4); outline-offset:2px; }' +
    // Icon chip matches .br-chip: an accent-tinted tile (per-card --atf-acc)
    // with a matching border + soft glow instead of a neutral grey box.
    '.atf-chip { display:inline-flex; align-items:center; justify-content:center; width:22px; height:22px; border-radius:7px; font-size:12px; line-height:1; flex-shrink:0; background:color-mix(in srgb, var(--atf-acc, #06b6d4) 16%, transparent); border:1px solid color-mix(in srgb, var(--atf-acc, #06b6d4) 38%, transparent); box-shadow:0 0 10px color-mix(in srgb, var(--atf-acc, #06b6d4) 22%, transparent); }' +

    // Quick Log card: TWO labelled groups — the JOURNAL's own completion (ring
    // + what is still missing + the ONE way into the journal) and the day's
    // MOMENTS log. They are two different subjects, and they used to be
    // interleaved (ring → moments → journal CTA), so the CTA read as if it
    // belonged to the moments (user request). No rule here zeroes a
    // form-control margin: the global reset owns that (AGENTS §5.1).
    '.atf-ql-group { background:rgba(0,0,0,0.35); border:1px solid rgba(255,255,255,0.08); border-radius:10px; padding:11px 12px; }' +
    '.atf-ql-group + .atf-ql-group { margin-top:10px; }' +
    '.atf-ql-glabel { display:flex; align-items:center; gap:6px; font-size:9.5px; font-weight:800; letter-spacing:0.6px; text-transform:uppercase; color:var(--text-tertiary, #64748b); margin-bottom:8px; }' +
    '.atf-ql-jrow { display:flex; align-items:center; gap:12px; margin-bottom:10px; }' +
    // The ring is a BUTTON (user request: the percentage should be actionable),
    // so it owes the resets a bare element cannot inherit from `.atf-ql-ring`
    // alone — no UA background/border/padding, and a visible focus ring.
    '.atf-ql-ring { position:relative; width:52px; height:52px; flex-shrink:0; padding:0; margin:0; border:0; background:none; color:inherit; font:inherit; display:block; }' +
    '.atf-ql-ring--action { cursor:pointer; }' +
    '.atf-ql-ring--action:hover svg { transform:rotate(-90deg) scale(1.06); }' +
    '.atf-ql-ring--action:focus-visible { outline:2px solid var(--accent, #06b6d4); outline-offset:2px; border-radius:50%; }' +
    '.atf-ql-ring svg { width:100%; height:100%; transform:rotate(-90deg); transition:transform 0.15s ease; }' +
    '@media (prefers-reduced-motion: reduce) { .atf-ql-ring svg { transition:none; } .atf-ql-ring--action:hover svg { transform:rotate(-90deg); } }' +
    '.atf-ql-ring-val { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; font-size:12px; font-weight:800; color:var(--text-primary, #f8fafc); }' +
    '.atf-ql-jtxt { min-width:0; }' +
    '.atf-ql-jtitle { font-size:11px; font-weight:700; color:var(--text-primary, #f8fafc); }' +
    '.atf-ql-jsub { font-size:10px; color:var(--text-secondary, #94a3b8); margin-top:2px; }' +
    '.atf-ql-cta { font-family:inherit; width:100%; padding:9px; border-radius:8px; box-sizing:border-box; background:rgba(6,182,212,0.12); border:1px solid rgba(6,182,212,0.3); color:#22d3ee; font-size:11px; font-weight:700; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:6px; text-transform:uppercase; letter-spacing:0.3px; }' +
    '.atf-ql-cta:hover { background:rgba(6,182,212,0.2); }' +
    '.atf-ql-cta:focus-visible { outline:2px solid var(--accent, #06b6d4); outline-offset:2px; }' +
    '.atf-ql-moments { display:flex; flex-direction:column; gap:6px; max-height:180px; overflow-y:auto; }' +
    '.atf-ql-empty { font-size:11px; color:var(--text-tertiary, #64748b); font-style:italic; }' +
    '.atf-ql-moment { display:flex; align-items:center; gap:8px; font-size:11px; color:var(--text-primary, #f8fafc); background:rgba(255,255,255,0.04); border-radius:6px; padding:6px 8px; }' +
    '.atf-ql-moment-ico { flex-shrink:0; }' +
    '.atf-ql-moment-text { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }' +
    '.atf-ql-moment-time { flex-shrink:0; font-size:9px; color:var(--text-tertiary, #64748b); font-family:monospace; white-space:nowrap; }' +
    '.atf-ql-addrow { display:flex; align-items:center; gap:6px; margin-top:8px; }' +
    '.atf-ql-input { flex:1; min-width:0; padding:7px 10px; border-radius:8px; box-sizing:border-box; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.1); color:var(--text-primary, #f8fafc); font-size:11px; font-family:inherit; }' +
    '.atf-ql-input::placeholder { color:var(--text-tertiary, #64748b); }' +
    '.atf-ql-input:focus-visible { outline:2px solid var(--accent, #06b6d4); outline-offset:1px; }' +
    '.atf-ql-add { flex-shrink:0; padding:7px 12px; border-radius:8px; box-sizing:border-box; background:rgba(16,185,129,0.2); border:1px solid rgba(16,185,129,0.4); color:#6ee7b7; font-size:11px; font-weight:700; cursor:pointer; }' +
    '.atf-ql-add:hover { background:rgba(16,185,129,0.3); }' +
    '.atf-ql-add:focus-visible { outline:2px solid var(--success, #10b981); outline-offset:2px; }' +

    // Go/No-Go Pillars
    '.atf-gonogo-grid { display:grid; grid-template-columns:repeat(4, 1fr); gap:6px; }' +
    '.atf-pillar { background:rgba(8, 14, 28, 0.6); border:1px solid rgba(255, 255, 255, 0.08); border-radius:10px; padding:10px 4px; text-align:center; cursor:pointer; transition:all 0.2s ease; }' +
    '.atf-pillar:hover { border-color:rgba(16, 185, 129, 0.4); background:rgba(16, 185, 129, 0.12); transform:translateY(-2px); }' +
    '.atf-p-icon { font-size:14px; }' +
    '.atf-p-title { font-size:9px; font-weight:700; color:var(--text-secondary, #94a3b8); margin:2px 0 1px; }' +
    '.atf-p-val { font-size:10px; font-weight:800; color:#6ee7b7; font-family:var(--font-mono, monospace); }' +
    '.atf-info-box { background:rgba(8, 14, 28, 0.95); border:1px solid rgba(6, 182, 212, 0.35); border-radius:10px; padding:10px 12px; font-size:11px; color:#cbd5e1; line-height:1.5; display:none; margin-top:8px; }' +

    // Route & Waypoints
    '.atf-wp-row { display:flex; align-items:center; justify-content:space-between; padding:7px 9px; background:rgba(255, 255, 255, 0.04); border:1px solid rgba(255, 255, 255, 0.04); border-radius:8px; font-size:11px; margin-bottom:5px; }' +
    '.atf-wp-left { display:flex; align-items:center; gap:8px; }' +
    '.atf-wp-elev { font-family:var(--font-mono, monospace); font-size:10.5px; color:#06b6d4; font-weight:700; }' +
    // Flagged waypoints: a camp or a resupply stop is not just another pin.
    // Icon + text (never colour alone), one shape for every surface that draws
    // them — the route timeline and the next-stop card.
    '.atf-wp-flag { display:inline-flex; align-items:center; gap:4px; font-size:9px; font-weight:800; letter-spacing:0.02em; padding:1px 6px; border-radius:99px; border:1px solid transparent; white-space:nowrap; }' +
    '.atf-wp-flag--camp { color:#fcd34d; background:rgba(245,158,11,0.12); border-color:rgba(245,158,11,0.32); }' +
    '.atf-wp-flag--resupply { color:#7dd3fc; background:rgba(56,189,248,0.12); border-color:rgba(56,189,248,0.32); }' +
    '.atf-wp-flag--water { color:#5eead4; background:rgba(20,184,166,0.12); border-color:rgba(20,184,166,0.32); }' +
    '.atf-wp-flag--viewpoint { color:#c4b5fd; background:rgba(167,139,250,0.12); border-color:rgba(167,139,250,0.32); }' +
    '.atf-wp-flags { display:flex; flex-wrap:wrap; gap:6px; margin-bottom:6px; }' +
    // Mark controls: every stop can be marked as a camp / resupply point
    // (user request). Full 44px targets — these sit under a dense timeline,
    // but a control a thumb cannot hit is not a control.
    '.atf-mark-row { display:flex; flex-wrap:wrap; gap:6px; margin-top:8px; }' +
    '.atf-mark { display:inline-flex; align-items:center; gap:5px; min-height:44px; padding:0 12px; border-radius:99px; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.12); color:#94a3b8; font-size:10px; font-weight:800; cursor:pointer; }' +
    '.atf-mark:hover { border-color:rgba(255,255,255,0.24); color:#e2e8f0; }' +
    '.atf-mark:focus-visible { outline:2px solid var(--accent, #06b6d4); outline-offset:2px; }' +
    '.atf-mark.is-on { color:#fcd34d; background:rgba(245,158,11,0.14); border-color:rgba(245,158,11,0.4); }' +
    '.atf-mark[data-atf-mark="resupply"].is-on { color:#7dd3fc; background:rgba(56,189,248,0.14); border-color:rgba(56,189,248,0.4); }' +
    // ONE menu per stop (user request 2026-11-20): the two marks were always
    // visible under every row, so a two-stop route carried four controls for a
    // mark most trips never use. The trigger is the only control the row shows;
    // the options are the SAME store-backed buttons inside a closed popover.
    '.atf-mark-row { position:relative; }' +
    '.atf-mark-menu-btn { min-width:44px; min-height:44px; display:inline-flex; align-items:center; justify-content:center; border-radius:8px; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.12); color:#94a3b8; font-size:16px; font-weight:800; line-height:1; cursor:pointer; }' +
    '.atf-mark-menu-btn:hover, .atf-mark-menu-btn:focus-visible, .atf-mark-menu-btn[aria-expanded="true"] { background:rgba(255,255,255,0.1); border-color:rgba(255,255,255,0.26); color:#fff; }' +
    '.atf-mark-menu-btn:focus-visible, .atf-mark-opt:focus-visible { outline:2px solid var(--accent, #06b6d4); outline-offset:2px; }' +
    '.atf-mark-pop { position:absolute; left:0; top:calc(100% + 4px); z-index:6; min-width:190px; padding:6px; border-radius:10px; background:#0f172a; border:1px solid rgba(255,255,255,0.14); box-shadow:0 12px 28px rgba(0,0,0,0.5); display:flex; flex-direction:column; gap:4px; }' +
    '.atf-mark-pop[hidden] { display:none; }' +
    '.atf-mark-opt { width:100%; justify-content:flex-start; border-radius:8px; border-color:transparent; background:transparent; color:#e2e8f0; }' +
    '.atf-mark-opt:hover { background:rgba(255,255,255,0.08); }' +
    // ── Route tab primitives ────────────────────────────────────────────
    // This pane used to spell every shape out in inline styles, so nothing
    // could be restyled without editing the template string. One class per
    // shape now: the markup carries the meaning, the stylesheet carries the
    // look, and a re-skin changes this block instead of forty attributes.
    '.atf-rt-card { background:rgba(0,0,0,0.35); border:1px solid rgba(255,255,255,0.08); border-radius:10px; padding:12px 14px; }' +
    '.atf-rt-card--next { background:rgba(16,185,129,0.08); border-color:rgba(16,185,129,0.25); margin-top:8px; }' +
    '.atf-rt-head { display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; }' +
    '.atf-rt-title { font-size:11px; font-weight:700; color:#fff; }' +
    '.atf-rt-pct { font-size:10px; font-weight:800; color:#06b6d4; }' +
    '.atf-rt-pct--done { color:#10b981; }' +
    '.atf-rt-track { height:6px; background:rgba(255,255,255,0.08); border-radius:99px; overflow:hidden; }' +
    '.atf-rt-fill { height:100%; background:linear-gradient(90deg,#06b6d4,#10b981); border-radius:99px; transition:width 0.3s ease; }' +
    '.atf-rt-sub { font-size:9.5px; color:#94a3b8; margin-top:6px; }' +
    '.atf-rt-elev { font-size:9.5px; color:#94a3b8; margin:2px 0 6px; }' +
    '.atf-rt-plan { margin-top:8px; display:flex; flex-direction:column; gap:6px; }' +
    '.atf-rt-planrow { display:flex; align-items:flex-start; gap:8px; }' +
    '.atf-rt-planbody { min-width:0; }' +
    '.atf-rt-planlbl { font-size:10px; font-weight:700; color:#e2e8f0; }' +
    '.atf-rt-planval { font-size:10.5px; color:#fff; font-weight:700; }' +
    '.atf-rt-planmeta { font-size:9.5px; color:#94a3b8; }' +
    '.atf-rt-plandone { font-size:9.5px; color:#10b981; font-weight:700; }' +
    '.atf-rt-actionhead { display:flex; align-items:center; gap:8px; margin-bottom:6px; }' +
    '.atf-rt-actionico { font-size:13px; }' +
    '.atf-rt-kicker { font-size:9px; font-weight:800; text-transform:uppercase; letter-spacing:0.5px; color:#6ee7b7; }' +
    '.atf-rt-name { font-size:12px; font-weight:800; color:#fff; }' +
    '.atf-rt-metrics { display:flex; gap:12px; flex-wrap:wrap; margin-bottom:8px; }' +
    '.atf-rt-metric { font-size:10px; color:#94a3b8; }' +
    '.atf-rt-metricval { color:#6ee7b7; font-weight:700; }' +
    '.atf-rt-metricval--loss { color:#38bdf8; }' +
    // The two actions are vertically CENTRED against each other (user request
    // 2026-11-21): `stretch` pulled the shorter check-in to the break button's
    // height, so its label sat low in a taller box. Both keep a 44px target.
    '.atf-rt-actions { display:flex; gap:8px; align-items:center; }' +
    '.atf-rt-checkin { flex:1 1 auto; width:auto; min-height:44px; padding:8px; border-radius:6px; background:rgba(16,185,129,0.15); border:1px solid rgba(16,185,129,0.4); color:#6ee7b7; font-size:11px; font-weight:800; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:6px; }' +
    // Break is the second action, never a replacement for the check-in: a
    // pause is something you take BETWEEN stops, so it sits beside the CTA.
    '.atf-rt-break { flex:0 1 auto; min-height:44px; padding:8px 10px; border-radius:6px; background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.35); color:#fbbf24; font-size:11px; font-weight:800; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:6px; }' +
    '.atf-rt-break:hover, .atf-rt-break:focus-visible { background:rgba(245,158,11,0.22); }' +
    '.atf-rt-break.is-on { background:rgba(251,191,36,0.28); border-color:rgba(251,191,36,0.6); color:#fde68a; }' +
    '.atf-rt-returnlbl { font-size:11px; font-weight:700; color:#6ee7b7; }' +
    '.atf-rt-returnmeta { font-size:10px; color:#94a3b8; margin-top:4px; }' +
    '.atf-rt-returnmeta b { color:#e2e8f0; }' +
    '.atf-rt-itinerary { display:flex; align-items:center; gap:10px; background:rgba(0,0,0,0.35); border:1px solid rgba(255,255,255,0.08); border-radius:10px; padding:10px 14px; margin-bottom:8px; }' +
    '.atf-rt-itinerary-ico { font-size:15px; }' +
    '.atf-rt-itinerary-title { font-size:11px; font-weight:700; color:#fff; }' +
    '.atf-rt-itinerary-sub { font-size:9.5px; color:#94a3b8; margin-top:1px; }' +
    '.atf-rt-empty { font-size:11px; color:#94a3b8; line-height:1.5; padding:6px 2px; }' +
    // Static route thumbnail: the whole picture is ONE button (its own hit
    // area, well past 44px), so the door is keyboard-native and needs no
    // interactive child of its own.
    '.atf-wp-ico--start { color:#10b981; }' +
    '.atf-wp-ico--end { color:#a855f7; }' +
    '.atf-wp-ico--mid { color:#94a3b8; }' +
    '.atf-wp-meta { font-size:9.5px; color:#94a3b8; }' +
    '.atf-wp-delta { font-size:9.5px; font-weight:700; }' +
    '.atf-wp-delta--up { color:#6ee7b7; }' +
    '.atf-wp-delta--down { color:#38bdf8; }' +
    // The LEG between two stops (user request 2026-11-21): its own estimated
    // time, quieter than the running distance beside it.
    '.atf-wp-leg { font-size:9.5px; font-weight:700; color:#cbd5e1; }' +
    '.atf-wp-elev-wrap { text-align:right; }' +
    // RETIRED (2026-11-21, user request: "hide"): the stop-by-stop rail under
    // the route card is hidden, not deleted. The rows, their marks and their
    // wiring stay in the DOM — the same route is already told by the route card
    // and the Active Trip timeline — so restoring it is this one declaration.
    '.atf-tl { display:none; margin-top:10px; flex-direction:column; gap:0; }' +
    '.atf-tl-row { display:flex; align-items:stretch; gap:10px; }' +
    '.atf-tl-rail { display:flex; flex-direction:column; align-items:center; width:16px; flex-shrink:0; }' +
    '.atf-tl-dot--ahead { background:#f59e0b; }' +
    '.atf-tl-dot { width:8px; height:8px; border-radius:50%; border:2px solid rgba(255,255,255,0.1); flex-shrink:0; margin-top:4px; background:rgba(255,255,255,0.15); }' +
    '.atf-tl-dot--done { background:#10b981; }' +
    '.atf-tl-dot--current { background:#06b6d4; border-color:#06b6d4; }' +
    '.atf-tl-dot--break { background:rgba(251,191,36,0.55); border-color:rgba(251,191,36,0.3); }' +
    '.atf-tl-dot--open { background:#fbbf24; border-color:rgba(251,191,36,0.45); }' +
    '.atf-tl-line { width:2px; flex:1; background:rgba(255,255,255,0.08); margin:2px 0; }' +
    '.atf-tl-line--done { background:#10b981; }' +
    '.atf-tl-line--break { background:rgba(251,191,36,0.35); }' +
    '.atf-tl-body { padding-bottom:8px; min-width:0; }' +
    '.atf-tl-head { display:flex; align-items:center; gap:5px; flex-wrap:wrap; }' +
    '.atf-tl-ico { font-size:10px; }' +
    '.atf-tl-name { font-size:10.5px; font-weight:600; color:#94a3b8; }' +
    '.atf-tl-name--done { color:#10b981; }' +
    '.atf-tl-name--current { color:#fff; font-weight:800; }' +
    // Per-row correction (§3.13). 32px rather than 44: this is a dense
    // chronology row, and the same record is also reachable from the route
    // pane's own controls; the target still clears the smallest touch floor
    // the shell uses for inline row affordances.
    '.atf-tl-acts { margin-left:auto; display:flex; align-items:center; gap:2px; }' +
    '.atf-tl-undo { background:none; border:0; color:var(--text-tertiary,#64748b); font-size:10px; font-weight:700; padding:4px 8px; border-radius:6px; cursor:pointer; min-width:32px; min-height:32px; }' +
    '.atf-tl-time-input { width:74px; background:rgba(255,255,255,0.06); border:1px solid var(--border-medium,rgba(255,255,255,0.18)); border-radius:6px; color:var(--text-primary,#f8fafc); font:inherit; font-size:10.5px; padding:3px 4px; margin:0; }' +
    '.atf-tl-time-input:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:1px; }' +
    '.atf-tl-foot { display:flex; justify-content:flex-end; gap:6px; padding-top:5px; margin-top:5px; border-top:1px solid rgba(255,255,255,0.06); }' +
    '.atf-tl-stop { color:var(--text-secondary,#94a3b8); }' +
    '.atf-tl-stop:hover { color:var(--critical,#ef4444); background:rgba(239,68,68,0.12); }' +
    '.atf-tl-undo:hover { color:var(--text-primary,#f8fafc); background:rgba(255,255,255,0.06); }' +
    '.atf-tl-undo:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:1px; }' +
    '.atf-tl-undo[data-atf-tl-undo-armed="true"] { color:var(--warning,#f59e0b); background:rgba(245,158,11,0.14); }' +
    '.atf-tl-check { font-size:9px; color:#10b981; }' +
    '.atf-tl-meta { font-size:9px; color:#64748b; margin-top:1px; }' +
    '.atf-tl-breakname { font-size:10.5px; font-weight:800; color:#fde68a; }' +
    '.atf-tl-breakmeta { font-size:9px; color:#b45309; margin-top:1px; }' +
    '.atf-tl-breakspan { font-size:10.5px; font-weight:600; color:#e2e8f0; }' +

    // Gear Checklist
    '.atf-gear-metrics { display:grid; grid-template-columns:repeat(4, 1fr); gap:6px; }' +
    '.atf-gear-box { background:rgba(8, 14, 28, 0.6); border:1px solid rgba(255, 255, 255, 0.08); border-radius:8px; padding:8px 4px; text-align:center; }' +
    '.atf-gear-box .lbl { font-size:8.5px; color:var(--text-muted, #64748b); font-weight:700; text-transform:uppercase; }' +
    '.atf-gear-box .val { font-size:12.5px; font-weight:800; margin-top:2px; }' +
    '.atf-gear-progress-track { width:100%; height:6px; background:rgba(255, 255, 255, 0.08); border-radius:99px; overflow:hidden; }' +
    '.atf-gear-progress-fill { height:100%; background:linear-gradient(90deg, #06b6d4, #10b981); border-radius:99px; transition:width 0.25s ease; }' +
    '.atf-gear-group { background:rgba(15, 23, 42, 0.7); border:1px solid rgba(255, 255, 255, 0.08); border-radius:12px; overflow:hidden; }' +
    '.atf-gear-group-hd { padding:8px 12px; background:rgba(8, 14, 28, 0.6); display:flex; justify-content:space-between; align-items:center; font-size:11.5px; font-weight:800; }' +
    '.atf-gear-item { display:flex; align-items:center; justify-content:space-between; padding:8px 12px; border-top:1px solid rgba(255, 255, 255, 0.04); font-size:11px; cursor:pointer; }' +
    '.atf-gear-chk { width:16px; height:16px; border:1.5px solid rgba(255, 255, 255, 0.2); border-radius:4px; background:rgba(255, 255, 255, 0.08); display:grid; place-content:center; transition:all 0.15s ease; }' +
    '.atf-gear-chk.checked { background:#10b981; border-color:#10b981; }' +
    '.atf-gear-chk.checked::before { content:"✓"; color:#fff; font-size:10.5px; font-weight:800; }' +
    // The used/unused control on a packed row. It wears `.atf-dw-toggle` — the
    // class these rules already own. It used to be stamped `.atf-dw-btn`, which
    // no rule in this stylesheet matched, so the one control the Dead Weight
    // Audit exists to offer rendered as an unstyled default button.
    '.atf-dw-toggle { font-size:10px; font-weight:800; text-transform:uppercase; letter-spacing:0.4px; padding:3px 8px; border-radius:6px; cursor:pointer; border:1px solid transparent; transition:all 0.15s ease; margin:0; width:auto; flex-shrink:0; }' +
    '.atf-dw-toggle.used { background:rgba(16, 185, 129, 0.15); border-color:rgba(16, 185, 129, 0.4); color:#6ee7b7; }' +
    '.atf-dw-toggle.unused { background:rgba(239, 68, 68, 0.15); border-color:rgba(239, 68, 68, 0.4); color:#fca5a5; }' +
    '.atf-dw-toggle:hover { filter:brightness(1.2); transform:translateY(-1px); }' +
    '.atf-dw-toggle:focus-visible { outline:2px solid #22d3ee; outline-offset:2px; }' +
    // The two hooks the injection puts on a packed row. A name that can dim
    // (marked unused) needs a class to dim through; the 🎒/⚠️ marker needs a box
    // that does not reflow the row when its glyph changes, and the checkbox +
    // name block takes the slack so the control stays pinned to the row's end
    // whatever the name's length.
    // The row's icon box, sized for BOTH shapes the pack's resolver returns: a
    // stored photo (an `<img>`) and a plain glyph. The glyph box is fixed so the
    // 🎒→⚠️ swap of an earlier pass could not reflow the row, and `is-unused`
    // dims the item's OWN visual rather than replacing it — a row that stopped
    // being a parka the moment you did not need it would lie about the pack.
    '.atf-gear-ico { width:18px; height:18px; flex:0 0 18px; display:inline-flex; align-items:center; justify-content:center; font-size:13px; line-height:1; }' +
    '.atf-gear-ico img, .atf-gear-ico .atf-gear-thumb { width:18px; height:18px; object-fit:cover; border-radius:5px; border:1px solid rgba(255,255,255,0.12); }' +
    '.atf-gear-ico.is-unused { opacity:0.45; }' +
    // The name cluster. `justify-content: flex-start` is stated here rather than
    // left to the default, because the ROW is `space-between`: an unstated
    // cluster inherits the free space and the name drifts away from the
    // checkbox it belongs to. The layout the markup used to carry as an inline
    // style lives here, where the rest of the row's box model does.
    '.atf-gear-main { flex:1 1 auto; min-width:0; display:flex; align-items:center; justify-content:flex-start; gap:8px; } ' +
    // A long name ellipsises rather than pushing its badge off the row.
    '.atf-gear-main > span { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; } ' +
    // The plain weight badge. It keeps its own right padding: it is the LAST
    // thing in a `space-between` row, so it has no neighbour holding it off the
    // border.
    '.atf-gear-wt { font-family:var(--font-mono,monospace); font-size:9.5px; color:#94a3b8; padding-right:10px; flex:0 0 auto; } ' +
    // The other four row badges, as classes rather than four inline CSS strings
    // (see the note at their call site).
    '.atf-badge-req { background:rgba(244,63,94,0.15); border:1px solid rgba(244,63,94,0.35); color:#fda4af; font-size:8.5px; font-weight:800; padding:1px 5px; border-radius:4px; } ' +
    '.atf-badge-auto { background:rgba(245,158,11,0.15); border:1px solid rgba(245,158,11,0.35); color:#fde68a; font-size:8.5px; font-weight:800; padding:1px 5px; border-radius:4px; } ' +
    // The two TEXT badges (Worn / Consumable) sit between the name and the
    // used-unused toggle, and had no gap of their own — the row's `space-between`
    // put the toggle flush against the word, so "Worn" and the control that
    // changes it read as one label. Same 10px the weight badge keeps on the far
    // side, so the row has one rhythm rather than three.
    '.atf-badge-worn, .atf-badge-cons { font-size:9px; font-weight:700; flex:0 0 auto; padding-right:10px; } ' +
    // ROLE COLOURS (user request: "consumable should be amber, and Worn should
    // be blue"). They were the other way round — worn amber, consumable purple —
    // and purple is the app's NOT-IN-CLOSET identity, so a consumable wore the
    // same ink as a placeholder. Blue states what is ON you (the same cool ink
    // the shell uses for states), amber what you will eat and drink.
    '.atf-badge-worn { color:#38bdf8; } ' +
    '.atf-badge-cons { color:#f59e0b; } ' +
    // The item NAME. `.atf-gear-name` used to be this rule and was applied to
    // the ICON by a `div > span` selector (see the injection note), which is how
    // a glyph ended up sitting on a `flex:1` text rule.
    '.atf-gear-item-name { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:#f8fafc; font-weight:600; } ' +
    '.atf-gear-item-name.is-unused { color:#fda4af; } ' +
    // Touch floor: this is the only control the audit offers, and it is offered
    // on a phone one-handed while the pack is on.
    '@media (max-width:720px),(pointer:coarse){.atf-dw-toggle{min-height:44px;padding:6px 12px;}} ' +
    '@media (max-width:460px){.atf-status-hero{flex-wrap:wrap;}.atf-status-window{margin-left:0;align-items:center;width:100%;max-width:100%;}} ' +
    // Gear Pack v2 styles (active trip — status-first, max-height scroll, no optimize btn)
    // The card is as tall as its list, and the PANE scrolls (`.atf-body` already
    // carries `overflow-y:auto`). It used to cap itself at 420px and clip: with a
    // long pack the last rows simply were not on screen, and the inner list's own
    // scrollbar was a second, competing scroll surface inside a scroll the user
    // was already holding. One scroll owner, and the card's height is its
    // content's.
    '.atf-gear-v2 { display:flex; flex-direction:column; gap:10px; }' +
    '.atf-gear-v2 .gp2-status { display:flex; align-items:center; gap:10px; padding:10px 12px; border-radius:10px; border:1px solid rgba(255,255,255,0.08); background:rgba(16,185,129,0.08); }' +
    '.atf-gear-v2 .gp2-status.warn { background:rgba(245,158,11,0.08); border-color:rgba(245,158,11,0.25); }' +
    '.atf-gear-v2 .gp2-pct { font-size:22px; font-weight:800; color:#6ee7b7; line-height:1; }' +
    '.atf-gear-v2 .gp2-pct.warn { color:#fbbf24; }' +
    '.atf-gear-v2 .gp2-status-meta { font-size:10.5px; color:#94a3b8; line-height:1.35; }' +
    '.atf-gear-v2 .gp2-status-meta b { color:#f8fafc; font-weight:700; }' +
    // EVEN ROWS, whatever the tile count. The columns are set by the render
    // (`--gp2-cols`, = `ceil(tiles / 2)`), so six tiles are 3 + 3 rather than
    // 4 + 2 with two empty cells beside the last pair, and seven (the Dead
    // Weight tile is conditional, so both counts happen in normal use) are
    // 4 + 3 — the most even split either way. A fixed column count cannot be
    // even at both six and seven.
    //
    // Two columns at phone width: four across a 320px card is ~70px per tile,
    // which is below the width an 8.5px uppercase label like "Consum." can be
    // read at. Phones get more rows instead — a taller block beats unreadable
    // tiles.
    '.atf-gear-v2 .gp2-metrics { display:grid; grid-template-columns:repeat(var(--gp2-cols, 3), minmax(0, 1fr)); gap:6px; }' +
    '@media (max-width:420px){.atf-gear-v2 .gp2-metrics{grid-template-columns:repeat(2, minmax(0, 1fr));}}' +
    '.atf-gear-v2 .gp2-tile { background:rgba(8,14,28,0.6); border:1px solid rgba(255,255,255,0.08); border-radius:8px; padding:7px 8px; display:flex; flex-direction:column; gap:1px; }' +
    '.atf-gear-v2 .gp2-tile-lbl { font-size:8.5px; color:#64748b; font-weight:700; text-transform:uppercase; letter-spacing:.5px; }' +
    '.atf-gear-v2 .gp2-tile-val { font-size:12px; font-weight:800; margin-top:1px; }' +
    '.atf-gear-v2 .gp2-tile-val.accent { color:#06b6d4; }' +
    '.atf-gear-v2 .gp2-tile-val.green { color:#10b981; }' +
    '.atf-gear-v2 .gp2-tile-val.purple { color:#a855f7; }' +
    '.atf-gear-v2 .gp2-tile-val.red { color:#ef4444; }' +
    '.atf-gear-v2 .gp2-section { font-size:9.5px; font-weight:800; text-transform:uppercase; letter-spacing:.6px; color:#64748b; margin:2px 0 3px; }' +
    '.atf-gear-v2 .gp2-section.missing { color:#fca5a5; }' +
    '.atf-gear-v2 .gp2-row { display:flex; align-items:center; gap:8px; padding:6px 8px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.05); border-radius:6px; font-size:11px; }' +
    '.atf-gear-v2 .gp2-row .ico { font-size:12px; width:16px; text-align:center; flex-shrink:0; }' +
    '.atf-gear-v2 .gp2-row .name { flex:1; min-width:0; color:#f8fafc; font-weight:600; }' +
    '.atf-gear-v2 .gp2-row .meta { font-size:9.5px; color:#ef4444; font-weight:700; white-space:nowrap; }' +
    '.atf-gear-v2 .gp2-row .wt { font-size:10px; font-weight:700; color:#94a3b8; white-space:nowrap; }' +
    '.atf-gear-v2 .gp2-row .badge { font-size:8.5px; padding:1px 5px; border-radius:4px; font-weight:800; text-transform:uppercase; letter-spacing:.3px; flex-shrink:0; }' +
    '.atf-gear-v2 .gp2-row .badge-must { background:rgba(239,68,68,0.15); color:#fca5a5; border:1px solid rgba(239,68,68,0.3); }' +
    '.atf-gear-v2 .gp2-row .badge-auto { background:rgba(245,158,11,0.15); color:#fde68a; border:1px solid rgba(245,158,11,0.3); }' +
    '.atf-gear-v2 .gp2-row .badge-worn { background:rgba(16,185,129,0.15); color:#6ee7b7; border:1px solid rgba(16,185,129,0.3); }' +
    '.atf-gear-v2 .gp2-row .badge-cons { background:rgba(168,85,247,0.15); color:#d8b4fe; border:1px solid rgba(168,85,247,0.3); }' +
    // THE LIST SCROLLS; the GROUPS inside it do not shrink. `.gp2-list` is a
    // scroll container (`overflow-y:auto`) inside a height-capped flex column,
    // …and its children — the category groups, which clip their own corners with
    // `overflow:hidden` — are `flex:0 0 auto`, so every group keeps its natural
    // height instead of SHRINKING to the space left over and clipping its rows.
    // That shrink was the original "15 packed rows, rows 8-15 not on screen"
    // bug; with no max-height on the card there is nothing to shrink into, and
    // the rule stays as the belt to that braces.
    '.atf-gear-v2 .gp2-list { display:flex; flex-direction:column; gap:4px; }' +
    '.atf-gear-v2 .gp2-list > * { flex:0 0 auto; }' +
    '.atf-gear-v2 .gp2-actions { display:flex; gap:8px; flex-shrink:0; }' +
    '.atf-gear-v2 .gp2-btn { flex:1; padding:8px; border-radius:6px; font-size:10.5px; font-weight:800; cursor:pointer; border:1px solid; text-align:center; }' +
    // (`.gp2-btn-primary` was dropped with the "✓ Pack All" button — the
    // action row now holds the ghost "Open Gear Pack" alone.)
    '.atf-gear-v2 .gp2-btn-ghost { background:transparent; border-color:rgba(255,255,255,0.1); color:#94a3b8; }' +
    '.atf-gear-v2 .gp2-empty { font-size:10.5px; color:#64748b; text-align:center; padding:10px; }' +
    // ── Gear checklist tab: the mounted card inside a pane ────────────────
    // Three panel-side decisions, all scoped to the tab's host so nothing here
    // can reach the dashboard slot's card or this panel's own gear card.
    // 1. The pane IS the card surface (`.atf-card` supplies padding + border),
    //    so the nested widget's own chrome would double it up.
    '.atf-gear-check-host > .widget { padding:0; border:none; background:none; box-shadow:none; }' +
    // 2. The card states its own reading ("19/19 packed" in the status block, in
    //    the header meta and in the tiles). The mini preview is the COLLAPSED
    //    card's one-line summary — in a pane nothing collapses, so it would be
    //    a fourth statement of the same number.
    '.atf-gear-check-host .gearpack-mini { display:none; }' +
    // 3. The pane is one column of a scrolling body; the card keeps its own
    //    internal flow instead of claiming a second scroll owner.
    '.atf-gear-check-host > .widget { min-width:0; }' +
    // The Dead Weight hero. Once the pack is full this is what the pane is
    // ABOUT, so its weight is a hero number and the audit copy sits under it,
    // rather than a caption wedged between the status block and the tiles.
    // Tone lives here (the `.has-dead` class) so the number and the panel
    // background cannot be restyled from two places and disagree.
    '.atf-gear-v2 .gp2-dw { display:flex; flex-direction:column; gap:3px; border:1px solid rgba(16,185,129,0.28); border-radius:10px; padding:11px 13px; background:linear-gradient(165deg, rgba(15,23,42,0.85), rgba(8,14,28,0.92)); }' +
    '.atf-gear-v2 .gp2-dw.has-dead { background:linear-gradient(165deg, rgba(38,18,24,0.85), rgba(24,10,16,0.92)); }' +
    '.atf-gear-v2 .gp2-dw-head { display:flex; align-items:baseline; justify-content:space-between; gap:8px; }' +
    '.atf-gear-v2 .gp2-dw-title { font-size:11.5px; font-weight:800; color:#fff; }' +
    '.atf-gear-v2 .gp2-dw-val { font-family:var(--font-display,Sora,sans-serif); font-size:16px; font-weight:800; color:#6ee7b7; white-space:nowrap; }' +
    '.atf-gear-v2 .gp2-dw-val.red { color:#fca5a5; }' +
    '.atf-gear-v2 .gp2-dw-val.green { color:#6ee7b7; }' +
    '.atf-gear-v2 .gp2-dw-sub { font-size:10px; color:#94a3b8; line-height:1.4; }' +
    // The settled pack status: one quiet line. The big percentage block is
    // sized for a question ("what is still missing?") that a finished pack no
    // longer has.
    '.atf-gear-v2 .gp2-status--quiet { padding:6px 11px; background:rgba(255,255,255,0.03); }' +
    '.atf-gear-v2 .gp2-missing-row { border-color:rgba(239,68,68,0.18); background:rgba(239,68,68,0.04); }' +
    '.atf-gear-v2 .gp2-missing-row .meta { color:#fca5a5; }' +

    // Launch CTA Footer
    '.atf-footer { padding:14px 16px; background:rgba(15, 23, 42, 0.95); border-top:1px solid rgba(255, 255, 255, 0.08); display:flex; flex-direction:column; gap:8px; backdrop-filter:blur(16px); }' +
    '.atf-offline-ready { font-size:11px; color:#94a3b8; text-align:center; padding-top:2px; }' +
    '.atf-offline-ready::before { content:\'\u2713 \'; color:#10b981; font-weight:700; }' +
    // User request: #atf-launch-btn matches #at-deploy-btn chrome.
    // Pre-deploy = amber gradient (same as .btn-step-action.amber).
    // Active state (LOG MY TRIP / FINISH) = emerald.
    '.atf-launch-btn { width:100%; padding:12px 16px; border-radius:10px; font-family:var(--font-display, "Sora", sans-serif); font-size:13.5px; font-weight:800; letter-spacing:0.5px; text-transform:uppercase; color:#fff; background:linear-gradient(135deg, #f59e0b 0%, #d97706 100%); border:1px solid rgba(251, 191, 36, 0.6); box-shadow:0 0 20px rgba(245, 158, 11, 0.3); display:flex; align-items:center; justify-content:center; gap:8px; cursor:pointer; transition:all 0.2s cubic-bezier(0.16, 1, 0.3, 1); margin:0; }' +
    '.atf-launch-btn:hover { filter:brightness(1.12); transform:translateY(-1.5px); }' +
    // Active trip state: LOG MY TRIP / FINISH TRIP uses emerald.
    '.atf-launch-btn.atf-launch-btn--active { background:linear-gradient(135deg, #10b981 0%, #059669 100%); border:1px solid rgba(52, 211, 153, 0.6); box-shadow:0 0 20px rgba(16, 185, 129, 0.3); }' +
    // Review state (user request): START TRIP with outstanding pre-flight
    // warnings keeps amber but with a pulsing glow.
    '.atf-launch-btn.atf-launch-btn--review { background:linear-gradient(135deg, #f59e0b 0%, #d97706 100%); border:1px solid #fbbf24; box-shadow:0 0 20px rgba(245, 158, 11, 0.35); }' +
    // 44px minimum height: both of these are safety controls, and the shared
    // row stretches so SOS keeps the same target as the new triage button.
    '.atf-sub-btn { flex:1; min-height:44px; padding:7px 10px; border-radius:6px; font-size:11px; font-weight:700; background:rgba(255, 255, 255, 0.05); border:1px solid rgba(255, 255, 255, 0.08); color:var(--text-secondary, #94a3b8); cursor:pointer; display:flex; align-items:center; justify-content:center; gap:4px; margin:0; width:auto; }' +
    '.atf-sub-btn:hover { background:rgba(255, 255, 255, 0.1); color:#fff; }' +
    // Emergency SOS (user request): the footer SOS button is RED — the
    // emergency affordance must read as danger at a glance, distinct from
    // the neutral secondary sub-buttons.
    '.atf-sub-btn#atf-sos-btn { background:rgba(239, 68, 68, 0.14); border:1px solid rgba(248, 113, 113, 0.45); color:#fecaca; }' +
    '.atf-sos-ico { display:inline-flex; align-items:center; color:currentColor; }' +
    '.atf-sos-ico .ul-ico-svg { width:1em; height:1em; stroke:currentColor; }' +
    '.atf-sub-btn#atf-sos-btn:hover { background:rgba(239, 68, 68, 0.24); border-color:#f87171; color:#fee2e2; }' +
    // "I have a problem" (user request 2026-10-17): the Travel Helper card is
    // hidden on the canvas by default, so the triage flow moves here — right
    // beside SOS, in the panel that is open on every live step. Amber, the
    // Travel Helper's own accent, keeps it distinct from the red emergency
    // affordance while still reading as the second safety action.
    '.atf-sub-btn#atf-problem-btn { background:rgba(249, 115, 22, 0.16); border:1px solid rgba(251, 146, 60, 0.46); color:#fff7ed; }' +
    '.atf-sub-btn#atf-problem-btn:hover { background:rgba(249, 115, 22, 0.26); border-color:#fb923c; color:#ffffff; }' +
    '.atf-sub-btn#atf-problem-btn .ul-ico-svg { color:#ffffff; stroke:#ffffff; flex:0 0 auto; }' +
    // Live-trip exits in the footer (user request 2026-11-21): the break toggle
    // and Stop trip used to live only inside the Route tab / the stop rail, so a
    // walker on another tab had to find them. They sit beside the safety row —
    // one amber (pause, reversible), one red (ends the trip, behind the shared
    // confirm) — and both keep the 44px target of the row they share.

    // Emergency SOS dialog body lives in src/styles/styles/_active-trip-sos.css
    // (composed into Styles.html) so the dashboard hero chip's fallback —
    // which opens the same dialog WITHOUT this widget mounted — is styled too.

    // Compact Focus-card variant — bordered card so it reads as a grid card
    // (the full widget is a borderless panel inside the inspector chrome).
    '.atf-compact { border:1px solid rgba(255, 255, 255, 0.1); border-radius:14px; overflow:hidden; box-shadow:0 8px 32px rgba(0, 0, 0, 0.3); }' +
    '.atf-compact .atf-body { padding:12px 14px; }' +
    '.atf-compact .atf-footer { padding:10px 14px; }' +
    // Embedded (Active Trip side panel) mount: the panel already supplies the
    // frame, so the widget's own padding was a second inset under the tab
    // strip — the empty height the user reported. Tighten the head/body/footer
    // and drop the body's outer card frame; its children are the real cards.
    '.atf-embedded .atf-head { padding:10px 14px; }' +
    '.atf-embedded .atf-body { padding:10px 12px; gap:10px; }' +
    '.atf-embedded .atf-tab-pane { gap:10px; }' +
    '.atf-embedded .atf-body > .atf-card { padding:0; border:0; background:none; box-shadow:none; backdrop-filter:none; -webkit-backdrop-filter:none; }' +
    '.atf-embedded .atf-body > .atf-card::before { display:none; }' +
    '.atf-embedded .atf-footer { padding:10px 14px; gap:6px; }' +

    // Trip Status summary (user request): pre-deploy shows the countdown +
    // itinerary meta; live shows elapsed time, next waypoint, route and
    // hydration summaries — the widget reads as a real mission status.
    '.atf-status-hero { display:flex; align-items:center; gap:14px; flex-wrap:nowrap; }' +
    // The hero is a flex row whose first cell is a LIVE clock, so its width
    // changes every second. Two properties keep "On trail" still instead of
    // sliding left and right as the digits tick (user report):
    //   • tabular-nums — every digit occupies the same advance, so 03:12:09 →
    //     03:12:10 does not reflow the row;
    //   • a min-width sized for the WIDEST reading this cell can show, so the
    //     reserved box does not change when the format flips between the
    //     HH:MM:SS clock and the "4d 8h 58m" day form past 24h.
    // min-width is a reservation, not a cap: a longer reading still grows the
    // cell (and would still move the label), it just never does so at a tick.
    '.atf-status-big { font-family:var(--font-display, "Sora", sans-serif); font-size:18px; font-weight:850; letter-spacing:-0.02em; color:#fff; display:flex; align-items:center; gap:8px; flex-shrink:0; font-variant-numeric:tabular-nums; font-feature-settings:"tnum" 1; min-width:132px; }' +
    '.atf-status-sub { font-size:10.5px; color:var(--text-secondary, #94a3b8); font-weight:600; min-width:0; white-space:nowrap; }' +
    '.atf-status-chips { display:flex; flex-wrap:wrap; gap:6px; margin-top:8px; }' +
    '.atf-status-window { margin-left:auto; display:flex; flex-direction:column; align-items:flex-end; gap:4px; min-width:138px; max-width:208px; }' +
    // Active trips: the status facts live in a strip inside the Trip Dialer
    // companion host (see statusCardHtml). The strip lost its surface when the
    // old Trip Status card was removed and read as loose text inside the host
    // (user report 2026-11-17: "missing the outer card. we used to have it"),
    // so it carries the card chrome itself — one surface, not a second card.
    '.atf-status-strip { display:flex; flex-direction:column; gap:8px; }' +
    '.atf-status-card { padding:12px; border:1px solid rgba(255, 255, 255, 0.1); border-radius:16px; background:linear-gradient(165deg, rgba(15, 23, 42, 0.85) 0%, rgba(8, 14, 28, 0.92) 100%); box-shadow:0 10px 28px rgba(0, 0, 0, 0.38), inset 0 1px 1px rgba(255, 255, 255, 0.07); }' +
    '.atf-status-strip .atf-status-window { margin-left:0; align-items:stretch; max-width:none; }' +
    '.atf-status-hero--strip { flex-wrap:wrap; gap:8px 12px; }' +
    '.atf-status-doors { display:flex; flex-wrap:wrap; gap:10px; align-items:center; }' +
    '.atf-status-ret { font-size:10.5px; font-weight:700; color:var(--text-secondary, #94a3b8); white-space:nowrap; }' +
    '.atf-status-ret b { color:#fff; font-family:var(--font-mono, monospace); font-weight:800; }' +
    '.atf-status-bar { position:relative; width:100%; height:6px; border-radius:99px; background:rgba(255,255,255,0.10); overflow:hidden; }' +
    '.atf-status-bar-fill { display:block; height:100%; border-radius:99px; background:linear-gradient(90deg, #06b6d4, #22d3ee); transition:width 0.3s ease; }' +
    // Pace tint: the fill says ahead / on plan / behind at a glance. The label
    // beside it carries the same word, so colour is never the only signal.
    '.atf-status-bar--ahead .atf-status-bar-fill { background:linear-gradient(90deg, #10b981, #34d399); }' +
    '.atf-status-bar--behind .atf-status-bar-fill { background:linear-gradient(90deg, #f59e0b, #fbbf24); }' +
    '.atf-status-bar--on .atf-status-bar-fill { background:linear-gradient(90deg, #06b6d4, #22d3ee); }' +
    // Ticks: where a check-in happened (neutral) and where the plan expects the
    // next stop (amber). Drawn over the track, under no pointer events.
    '.atf-status-bar-ticks { position:absolute; inset:0; pointer-events:none; }' +
    '.atf-status-bar-tick { position:absolute; top:0; bottom:0; width:2px; margin-left:-1px; background:rgba(255,255,255,0.55); }' +
    '.atf-status-bar-tick--next { background:#fbbf24; }' +
    '.atf-status-bar-lbl { font-size:9.5px; font-weight:700; color:var(--text-muted, #94a3b8); font-family:var(--font-mono, monospace); }' +
    '@media (prefers-reduced-motion:reduce){ .atf-status-bar-fill { transition:none; } }' +
    '.atf-status-chip { display:inline-flex; align-items:center; gap:5px; padding:4px 10px; border-radius:99px; background:rgba(6, 182, 212, 0.1); border:1px solid rgba(6, 182, 212, 0.28); color:#a5f3fc; font-size:10px; font-weight:750; }' +
    // Per-member consumables: the chips above state how much the trip needs in
    // total, this states whose share is which. Same ruled-sub-row treatment as
    // Next Waypoint, and the NAME cell is the only flexible one so a long crew
    // name ellipsises instead of pushing the litres off a 320px card.
    '.atf-hydr-members { display:flex; flex-direction:column; gap:2px; margin-top:8px; padding-top:7px; border-top:1px solid rgba(255, 255, 255, 0.08); }' +
    '.atf-hydr-mbr { display:flex; align-items:center; gap:8px; padding:4px 0; min-width:0; }' +
    '.atf-hydr-i { flex:0 0 auto; font-size:13px; line-height:1; }' +
    '.atf-hydr-main { flex:1 1 auto; min-width:0; display:flex; flex-direction:column; gap:1px; }' +
    '.atf-hydr-name { font-size:11px; font-weight:750; color:#fff; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }' +
    '.atf-hydr-sub { font-size:9.5px; color:var(--text-tertiary, #64748b); line-height:1.35; }' +
    '.atf-hydr-chip { display:inline-block; margin-left:2px; padding:1px 6px; border-radius:99px; font-size:8.5px; font-weight:800; letter-spacing:0.3px; background:rgba(148, 163, 184, 0.14); color:var(--text-secondary, #94a3b8); border:1px solid rgba(148, 163, 184, 0.24); white-space:nowrap; }' +
    '.atf-hydr-chip--on { background:rgba(6, 182, 212, 0.14); color:#67e8f9; border-color:rgba(6, 182, 212, 0.3); }' +
    '.atf-hydr-val { flex:0 0 auto; font-family:var(--font-display, "Sora", sans-serif); font-weight:800; font-size:10.5px; color:#bae6fd; white-space:nowrap; font-variant-numeric:tabular-nums; }' +
    // Next Waypoint, merged into the status card: a ruled sub-row so it reads
    // as the same card's detail, not a second card (user request).
    '.atf-status-next { margin-top:8px; padding-top:7px; border-top:1px solid rgba(255, 255, 255, 0.08); }' +
    '.atf-status-next-hd { display:flex; align-items:center; justify-content:space-between; gap:8px; }' +
    '.atf-status-next-lbl { display:inline-flex; align-items:center; gap:5px; font-size:9px; font-weight:800; letter-spacing:0.5px; text-transform:uppercase; color:var(--text-tertiary, #64748b); }' +
    '.atf-status-next-link { margin:0; width:auto; padding:3px 8px; border-radius:6px; border:1px solid rgba(6, 182, 212, 0.35); background:rgba(6, 182, 212, 0.1); color:#67e8f9; font-size:10px; font-weight:800; cursor:pointer; white-space:nowrap; }' +
    '.atf-status-next-link:hover { filter:brightness(1.15); }' +
    '.atf-status-next-link:focus-visible { outline:2px solid #22d3ee; outline-offset:2px; }' +
    '.atf-status-next-row { display:flex; align-items:center; justify-content:space-between; gap:10px; }' +
    '.atf-status-next-id { min-width:0; }' +
    '.atf-status-next-name { font-size:12.5px; font-weight:800; color:#fff; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }' +
    '.atf-status-next-sub { font-size:10.5px; color:var(--text-secondary, #94a3b8); margin-top:2px; }' +
    '.atf-status-next-elev { text-align:right; flex-shrink:0; }' +
    '.atf-status-next-elev-val { font-family:var(--font-display, "Sora", sans-serif); font-size:14.5px; font-weight:850; color:#6ee7b7; }' +
    '.atf-status-next-elev-val.is-down { color:#38bdf8; }' +
    '.atf-status-next-elev-lbl { font-size:9px; color:var(--text-secondary, #94a3b8); font-weight:700; text-transform:uppercase; letter-spacing:0.4px; }' +
    // Compact card status strip (one glanceable line under the head).
    '.atf-status--compact { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:8px 12px; border:1px solid rgba(6, 182, 212, 0.28); border-radius:10px; background:rgba(6, 182, 212, 0.08); margin-bottom:10px; }' +
    // Same reservation as .atf-status-big (see the note there): the compact strip
    // is also a flex row led by a live clock, so its next-stop clause must not
    // slide as the digits tick or when the format rolls past 24h.
    '.atf-status-hero-sm { font-family:var(--font-mono, monospace); font-weight:850; font-size:12px; color:#a5f3fc; display:flex; align-items:center; gap:6px; white-space:nowrap; font-variant-numeric:tabular-nums; min-width:96px; }' +
    '.atf-status-sub-sm { font-size:10px; color:var(--text-secondary, #94a3b8); font-weight:700; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; }' +

    // Completed-state header badge (violet — same family as the briefing
    // lunar accent; the pulsing green dot stops for a finished trip).
    '.atf-badge--complete { color:#c4b5fd; border-color:rgba(168, 85, 247, 0.4); background:rgba(168, 85, 247, 0.12); }' +
    '.atf-badge--complete .dot { background:#a78bfa; box-shadow:0 0 8px rgba(168, 85, 247, 0.45); animation:none; }' +

    // Conditions card (real trailhead weather; user request 2026-09)
    '.atf-cond-now { display:flex; align-items:baseline; gap:10px; flex-wrap:wrap; }' +
    '.atf-cond-temp { font-family:var(--font-display, "Sora", sans-serif); font-size:30px; font-weight:850; letter-spacing:-0.03em; color:#fff; line-height:1; }' +    '.atf-cond-temp.hot, .atf-cond-feel.hot { color:#facc15; }'
    + '.atf-cond-temp.warn, .atf-cond-feel.warn { color:#fb923c; }'
    + '.atf-cond-temp.severe, .atf-cond-feel.severe { color:#ef4444; }'
    + '.atf-cond-temp.extreme, .atf-cond-feel.extreme { color:#dc2626; }'
    // Canon palette: the 15–30°C band is the comfortable band (white), not
    // amber — see WeatherGrades.tempColor / GearKit.tempColorForDisplay.
    + '.atf-cond-temp.warm, .atf-cond-feel.warm { color:#ffffff; }'
    + '.atf-cond-temp.cold, .atf-cond-feel.cold { color:#67e8f9; }'
    + '.atf-cond-temp.freezing, .atf-cond-feel.freezing { color:#93c5fd; }' +
    '.atf-cond-copy { font-size:11.5px; color:var(--text-secondary, #94a3b8); font-weight:700; }' +
    '.atf-cond-feel-badge { display:inline-flex; align-items:center; gap:3px; padding:1px 6px; border-radius:999px; border:1px solid rgba(6,182,212,0.32); background:rgba(6,182,212,0.10); color:var(--accent,#22d3ee); font:700 10px var(--font-mono,monospace); white-space:nowrap; cursor:pointer; appearance:none; -webkit-appearance:none; line-height:1.2; margin-left:2px; vertical-align:baseline; }' +
    '.atf-cond-feel-badge:hover { background:rgba(6,182,212,0.16); border-color:rgba(6,182,212,0.45); }' +
    '.atf-cond-feel-badge:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:1px; }' +
    '.atf-cond-day { font-size:9px; font-weight:800; text-transform:uppercase; letter-spacing:0.8px; color:var(--text-tertiary, #64748b); white-space:nowrap; }' +
    '.atf-cond-head-right { display:flex; align-items:center; gap:8px; margin-left:auto; }' +
    '.atf-cond-grid { display:grid; grid-template-columns:repeat(4, 1fr); gap:6px; margin-top:10px; }' +
    '.atf-cond-cell { background:rgba(8, 14, 28, 0.5); border:1px solid rgba(255, 255, 255, 0.07); border-radius:8px; padding:7px 4px; text-align:center; min-width:0; }' +
    '.atf-cond-cell .lbl { font-size:8.5px; font-weight:800; text-transform:uppercase; letter-spacing:0.4px; color:var(--text-tertiary, #64748b); }' +
    '.atf-cond-cell .val { font-family:var(--font-mono, monospace); font-size:11.5px; font-weight:800; color:#e2e8f0; margin-top:1px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:100%; }' +
    // Canon temperature palette (WeatherGrades.tempColor → GearKit): the
    // inline color wins, these classes are the CSS-only fallback and must
    // use the SAME hexes (freezing #93c5fd, cold #67e8f9, comfortable
    // 15–30 #ffffff, 31–34 #facc15, 35–36 #fb923c, 37–38 #ef4444, >38 #dc2626).
    '.atf-cond-cell .val.hot { color:#facc15; }'
    + '.atf-cond-cell .val.warn { color:#fb923c; }'
    + '.atf-cond-cell .val.severe { color:#ef4444; }'
    + '.atf-cond-cell .val.extreme { color:#dc2626; }'
    + '.atf-cond-cell .val.warm { color:#ffffff; }'
    + '.atf-cond-cell .val.cold { color:#67e8f9; }'
    + '.atf-cond-cell .val.freezing { color:#93c5fd; }' +
    // Wind severity grading — same thresholds as inspector.mjs windColor.
    '.atf-cond-cell .val.wx-calm { color:#6ee7b7; }' +
    '.atf-cond-cell .val.wx-moderate { color:#fcd34d; }' +
    '.atf-cond-cell .val.wx-strong { color:#fb923c; }' +
    '.atf-cond-cell .val.wx-extreme { color:#f87171; }' +
    // Rain probability grading — same thresholds as inspector.mjs rainColor.
    '.atf-cond-cell .val.wx-low { color:#93c5fd; }' +
    '.atf-cond-cell .val.wx-possible { color:#60a5fa; }' +
    '.atf-cond-cell .val.wx-likely { color:#38bdf8; }' +
    '.atf-cond-cell .val.wx-heavy { color:#2563eb; }' +
    '.atf-cond-note { margin-top:8px; padding:7px 10px; border-radius:8px; font-size:10.5px; line-height:1.45; color:var(--text-tertiary, #94a3b8); background:rgba(245, 158, 11, 0.08); border:1px solid rgba(245, 158, 11, 0.22); }' +

    // Conditions DETAIL region (user request: the metric grid, the sun chips
    // and the hourly strip collapse as ONE region). The row is the region's
    // caption AND its control, so the block is never an unattributed pile of
    // numbers. It is styled on this card's existing caption vocabulary (9px
    // uppercase label like .atf-hourly-lbl) so it is not a new control system.
    // 24px tall by design: the sibling card control (.br-card-toggle) is a
    // 22×22 chevron, and this is a full-width button — strictly MORE hit area
    // than the control it sits beside, not a new small-target exception.
    '.atf-cond-more { display:flex; align-items:center; justify-content:space-between; gap:8px; width:100%; box-sizing:border-box; margin:10px 0 0; padding:4px 9px; min-height:24px; border-radius:8px; background:rgba(255, 255, 255, 0.03); border:1px solid rgba(255, 255, 255, 0.08); color:var(--text-secondary, #94a3b8); font-family:inherit; cursor:pointer; text-align:left; }' +
    '.atf-cond-more:hover { background:rgba(255, 255, 255, 0.07); color:#fff; }' +
    '.atf-cond-more:focus-visible { outline:2px solid var(--accent, #06b6d4); outline-offset:2px; }' +
    '.atf-cond-more-lbl { font-size:9px; font-weight:800; letter-spacing:0.5px; text-transform:uppercase; }' +
    '.atf-cond-more-chev { font-size:10px; line-height:1; color:var(--text-tertiary, #64748b); }' +
    '.atf-cond-detail { margin-top:8px; }' +
    // The no-payload state. Sized like the card's other body blocks so the head
    // + body keep the card's rhythm rather than collapsing to a bare line.
    '.atf-cond-empty { padding:10px 12px; text-align:center; }' +
    '.atf-cond-empty-msg { font-size:11px; color:var(--text-secondary, #94a3b8); }' +
    '.atf-cond-empty-hint { margin-top:4px; font-size:10px; color:var(--text-tertiary, #64748b); }' +
    // The Conditions head's two tools — ↻ refresh and the forecast chart that
    // opens the full Forecast widget. One box style, so they read as a pair of
    // actions rather than two unrelated marks: sized and spaced like the head's
    // other controls (`br-card-toggle` is a 22×22 chevron in the same row), and
    // siblings of the day label — not children of it — so a click on one cannot
    // be read as a click on the day.
    '.atf-cond-head-right { display:inline-flex; align-items:center; gap:6px; }' +
    '.atf-cond-refresh, .atf-cond-open { display:inline-flex; align-items:center; justify-content:center; width:22px; height:22px; min-height:22px; padding:0; border-radius:7px; border:1px solid rgba(255, 255, 255, 0.1); background:rgba(255, 255, 255, 0.03); color:var(--text-secondary, #94a3b8); font-family:inherit; font-size:12px; line-height:1; cursor:pointer; }' +
    '.atf-cond-refresh:hover, .atf-cond-open:hover { background:rgba(255, 255, 255, 0.08); color:#fff; }' +
    '.atf-cond-refresh:focus-visible, .atf-cond-open:focus-visible { outline:2px solid var(--accent, #06b6d4); outline-offset:2px; }' +
    // In-flight: the control reports the outcome rather than sitting inert. The
    // glyph holds its box (no reflow) and only spins.
    '.atf-cond-refresh[data-busy="1"] { cursor:progress; opacity:.7; }' +
    '.atf-cond-refresh[data-busy="1"] > span { display:inline-block; animation:atf-cond-refresh-spin .9s linear infinite; }' +
    '@keyframes atf-cond-refresh-spin { from { transform:rotate(0deg); } to { transform:rotate(360deg); } }' +
    '@media (prefers-reduced-motion: reduce) { .atf-cond-refresh[data-busy="1"] > span { animation:none; } }' +
    // The region's top gap belongs to the row above it (one owner); the grid
    // keeps its own 10px only where nothing precedes it.
    '.atf-cond-detail > .atf-cond-grid { margin-top:0; }' +
    // ONE rule hides the region, and it is a CLASS on the card rather than an
    // inline display, because the card-level ▾/▸ writes `display` on the
    // card's direct children: an inline hide here would be wiped by every
    // re-expand of the card and the two states would disagree.
    '.atf-card.atf-cond-detail-collapsed .atf-cond-detail { display:none; }' +

    // Briefing day-pill row. Base layout (flex row, gap, scroll) comes from
    // the shared journal day-pill primitive .jfs-day-pills in
    // src/styles/JournalWidget.css; this is only the narrow-column delta —
    // the pane is ~290px wide at 320px, so wrapping beats one squeezed row,
    // and min-width keeps each pill at the 44px touch target. The Journal
    // companion's own briefing row (.jfc-brief-pills) carries the same delta.
    '.atf-day-pills { margin:0 0 10px; flex-wrap:wrap; }' +
    '.atf-day-pills .jfs-pill-btn { flex:0 1 auto; min-width:44px; }' +

    // Live Conditions enrichment (user request 2026-09): a sun strip
    // (sunrise/sunset/light remaining) and a mini hourly forecast over the
    // trip window so the panel answers "is the window clear?" at a glance.
    '.atf-sun-row { display:flex; flex-wrap:wrap; gap:6px; margin-top:8px; }' +
    '.atf-sun-chip { display:inline-flex; align-items:center; gap:5px; padding:3px 9px; border-radius:99px; background:rgba(255, 255, 255, 0.05); border:1px solid rgba(255, 255, 255, 0.1); font-size:10px; font-weight:750; color:var(--text-secondary, #94a3b8); white-space:nowrap; }' +
    '.atf-sun-chip b { color:#e2e8f0; font-weight:800; font-family:var(--font-mono, monospace); }' +
    '.atf-sun-chip.dark { border-color:rgba(168, 85, 247, 0.4); background:rgba(168, 85, 247, 0.12); color:#c4b5fd; }' +
    '.atf-sun-chip.warn { border-color:rgba(245, 158, 11, 0.45); background:rgba(245, 158, 11, 0.12); color:#fde68a; }' +
    '.atf-sun-chip.danger { border-color:rgba(239, 68, 68, 0.5); background:rgba(239, 68, 68, 0.16); color:#fecaca; }' +
    '.atf-hourly-lbl { display:flex; align-items:center; justify-content:space-between; gap:8px; margin:10px 0 5px; font-size:9px; font-weight:800; letter-spacing:0.5px; text-transform:uppercase; color:var(--text-tertiary, #64748b); }' +
    '.atf-hstrip { display:flex; gap:6px; overflow-x:auto; padding-bottom:2px; scrollbar-width:thin; }' +
    '.atf-hcell { flex:0 0 62px; display:flex; flex-direction:column; align-items:center; gap:2px; padding:6px 4px 5px; border-radius:9px; background:rgba(8, 14, 28, 0.55); border:1px solid rgba(255, 255, 255, 0.07); text-align:center; min-width:0; }' +
    '.atf-hcell.now { border-color:rgba(6, 182, 212, 0.45); background:rgba(6, 182, 212, 0.1); }' +
    '.atf-hcell .hm { font-family:var(--font-mono, monospace); font-size:9px; font-weight:800; color:var(--text-tertiary, #94a3b8); white-space:nowrap; }' +
    '.atf-hcell.now .hm { color:#22d3ee; }' +
    '.atf-hcell .hi { font-size:13px; line-height:1; }' +
    '.atf-hcell .ht { font-family:var(--font-mono, monospace); font-size:11.5px; font-weight:800; color:#fff; }' +
    '.atf-hcell .hr { font-size:8.5px; font-weight:700; color:#38bdf8; white-space:nowrap; }' +
    '.atf-hcell .hr.wet { color:#fbbf24; }' +

    // Trip-window hazard rows (canonical advisory values; red = high,
    // amber = med — same severity family as the review flow).
    '.atf-haz-list { display:flex; flex-direction:column; gap:6px; margin-top:10px; }' +
    '.atf-haz-row { display:flex; align-items:center; gap:8px; padding:7px 10px; border-radius:8px; font-size:11px; font-weight:700; line-height:1.35; border:1px solid rgba(255, 255, 255, 0.08); background:rgba(0, 0, 0, 0.22); color:var(--text-primary, #f8fafc); }' +
    '.atf-haz-row .atf-haz-ico { font-size:13px; line-height:1; flex-shrink:0; }' +
    '.atf-haz-row.red { border-color:rgba(239, 68, 68, 0.45); background:rgba(239, 68, 68, 0.12); }' +
    '.atf-haz-row.yellow { border-color:rgba(245, 158, 11, 0.4); background:rgba(245, 158, 11, 0.1); }' +
    '.atf-haz-row .atf-haz-sev { margin-left:auto; flex-shrink:0; font:800 9px var(--font-mono, monospace); letter-spacing:0.04em; text-transform:uppercase; padding:2px 6px; border-radius:5px; white-space:nowrap; background:rgba(255, 255, 255, 0.06); color:var(--text-secondary, #94a3b8); }' +
    '.atf-haz-row.red .atf-haz-sev { background:rgba(239, 68, 68, 0.25); color:#ef4444; }' +
    '.atf-haz-row.yellow .atf-haz-sev { background:rgba(245, 158, 11, 0.22); color:#f59e0b; }' +
    '.atf-cond-ack { width:100%; margin:8px 0 0; padding:7px 10px; border-radius:8px; font-size:11px; font-weight:800; letter-spacing:0.3px; color:#fecaca; background:rgba(239, 68, 68, 0.16); border:1px solid rgba(248, 113, 113, 0.45); cursor:pointer; transition:filter 0.15s ease, transform 0.15s ease; box-sizing:border-box; }' +
    '.atf-cond-ack:hover { filter:brightness(1.15); }' +

    // (No route-preview rules here — this panel draws no route geometry at
    // all; see the routeStopsLabel comment below.)

    // Completed-trip pack summary (no interactive checklist left).
    '.atf-wrap-box { display:flex; flex-direction:column; gap:6px; padding:12px 14px; border-radius:12px; background:rgba(8, 14, 28, 0.55); border:1px solid rgba(255, 255, 255, 0.08); font-size:11px; line-height:1.5; color:var(--text-secondary, #94a3b8); }' +
    '.atf-wrap-box b { color:#e2e8f0; font-size:12px; }' +
    '.atf-wrap-box.warn { border-color:rgba(239, 68, 68, 0.35); }' +

    // Compact Focus-card conditions strip (2026-09 audit pass)
    '.atf-cond-compact { display:flex; align-items:center; gap:6px; flex-wrap:wrap; padding:8px 12px; border:1px solid rgba(56, 189, 248, 0.28); border-radius:10px; background:rgba(56, 189, 248, 0.08); margin-bottom:10px; }' +
    '.atf-cc-temp { font-family:var(--font-display, "Sora", sans-serif); font-size:17px; font-weight:850; color:#fff; line-height:1; }' +
    '.atf-cc-chip { display:inline-flex; align-items:center; padding:3px 8px; border-radius:99px; background:rgba(255, 255, 255, 0.06); border:1px solid rgba(255, 255, 255, 0.1); font-size:10px; font-weight:750; color:var(--text-secondary, #94a3b8); white-space:nowrap; }' +
    '.atf-cc-haz { display:inline-flex; align-items:center; padding:3px 8px; border-radius:99px; font-size:9.5px; font-weight:800; white-space:nowrap; }' +
    '.atf-cc-haz.red { background:rgba(239, 68, 68, 0.16); border:1px solid rgba(239, 68, 68, 0.45); color:#fca5a5; }' +
    '.atf-cc-haz.yellow { background:rgba(245, 158, 11, 0.14); border:1px solid rgba(245, 158, 11, 0.4); color:#fde68a; }' +
    '.atf-cc-review { margin:0; padding:3px 10px; border-radius:99px; font-size:10px; font-weight:800; color:#fecaca; background:rgba(239, 68, 68, 0.16); border:1px solid rgba(248, 113, 113, 0.45); cursor:pointer; width:auto; box-sizing:border-box; }' +
    '.atf-cc-review:hover { filter:brightness(1.15); }';

  var styleEl = document.createElement('style');
  styleEl.textContent = css;
  styleEl.setAttribute('data-atf-css', '');
  document.head.appendChild(styleEl);
}

// ── State badge + Conditions / hazards card helpers (user request 2026-09) ─
// The panel is mission control, not planning chrome: it shows the real
// trailhead conditions + trip-window hazards with the same value-bearing
// rows the hero/review flow uses, and a My Notes mirror. All data comes
// from the live seams (weather service, atDeriveWeatherOnlyAdvisories /
// atHazardsNeedAcknowledgement when the AT canvas owns this mount).

function _atfStateBadge(state) {
  if (state === 'active') return { label: _t('widget.activeTrip.status.activeTrail', 'Active Trail'), cls: '' };
  if (state === 'complete') return { label: _t('widget.activeTrip.status.tripComplete', 'Trip Complete'), cls: 'atf-badge--complete' };
  return { label: _t('widget.activeTrip.status.depart', 'Step 2c Depart'), cls: '' };
}

// Planned return + window progress for the Trip Status card (user request:
// show the return date/time beside the live hero, with a progress bar).
// The window is the AT's OWN planned end (atTripWindowEndInfo = start +
// durationDays) so the card, the countdown and the ending-soon/overdue rules
// can never disagree; a draft with no resolvable start renders nothing rather
// than inventing a window.
/**
 * Trip-window progress for the Trip Status card.
 *
 * The clock is the only progress source that exists WITHOUT GPS: a trip has a
 * planned start and a planned return, so elapsed time is a fact even when no
 * position is known. Three things make that fact useful:
 *
 *  - ANCHOR: the first check-in is when the trip actually started. A trip that
 *    started at 06:40 while the plan said 08:00 must not read 0% until 08:00
 *    (user report: the bar sat at 0% on a running trip), so the earliest
 *    check-in on this route becomes the start when it precedes the plan. A
 *    LATE start still counts from the plan: the delay is real elapsed time.
 *  - TICKS: every check-in is drawn where it happened on the window, and the
 *    next stop's planned arrival (when the itinerary names one) is drawn where
 *    it is EXPECTED — the bar then shows the walk against the plan, not just a
 *    percentage.
 *  - TINT: stops done against window consumed says ahead / on plan / behind
 *    without a single GPS reading (and without the pace engine, which needs two
 *    LOCATED check-ins). The label states the same word, so the colour is never
 *    the only carrier of it.
 *
 * Returns { pct, anchorMs, startMs, endMs, label, pace, ticks } or null when
 * there is no window to measure.
 */
function _atfWindowProgress(draft, state) {
  try {
    var startMs = (draft && draft.startDate) ? new Date(draft.startDate).getTime() : NaN;
    if (isNaN(startMs)) return null;
    var endMs = null;
    if (typeof window !== 'undefined' && typeof window.atTripWindowEndInfo === 'function') {
      var info = window.atTripWindowEndInfo();
      if (info && info.plannedEndMs) endMs = info.plannedEndMs;
    }
    if (!endMs) {
      var durDays = (draft && typeof draft.durationDays === 'number'
        && isFinite(draft.durationDays) && draft.durationDays > 0) ? draft.durationDays : 1;
      endMs = startMs + durDays * 86400000;
    }
    if (!(endMs > startMs)) return null;

    // The route's own check-ins and stops — the anchor and the ticks. Read
    // through the store/injection seams every other surface uses; a missing
    // seam leaves the bar a pure clock, never an error.
    var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    var store = (typeof window !== 'undefined') ? window.localStorage : null;
    var routeKey = (typeof window !== 'undefined' && window.RouteUiHelpers
        && typeof window.RouteUiHelpers.activeRouteKey === 'function')
      ? window.RouteUiHelpers.activeRouteKey(draft)
      : ((draft && draft.routeId) ? String(draft.routeId) : 'default');
    var checkins = [];
    if (WC && store && typeof WC.loadCheckins === 'function') {
      try { checkins = WC.loadCheckins(store, routeKey) || []; } catch (_) { checkins = []; }
    }
    var wps = [];
    try {
      var saved = (typeof window !== 'undefined' && window.RouteUiHelpers
        && typeof window.RouteUiHelpers.findSavedRoute === 'function' && draft && draft.routeId)
        ? window.RouteUiHelpers.findSavedRoute(draft.routeId) : null;
      wps = (saved && Array.isArray(saved.waypoints)) ? saved.waypoints
        : ((draft && Array.isArray(draft.waypoints)) ? draft.waypoints : []);
    } catch (_) { wps = []; }

    var firstMs = 0;
    var byId = {};
    for (var ci = 0; ci < checkins.length; ci++) {
      var c = checkins[ci];
      if (!c) continue;
      var ts = Number(c.timestamp);
      if (isFinite(ts) && ts > 0 && (!firstMs || ts < firstMs)) firstMs = ts;
      if (c.wpId) byId[String(c.wpId)] = true;
    }
    var anchorMs = (firstMs > 0 && firstMs < startMs) ? firstMs : startMs;
    var span = endMs - anchorMs;
    var pct = state === 'complete'
      ? 100
      : Math.max(0, Math.min(100, Math.round((Date.now() - anchorMs) / span * 100)));

    // Ahead / on plan / behind: stops done against the window consumed. Stops
    // are assumed to be spread across the window, which is exactly what this
    // bar claims to show — a route with wildly uneven legs states its own
    // leg-level ETAs in the Route tab.
    var doneCount = 0;
    for (var wi = 0; wi < wps.length; wi++) {
      var wid = (WC && typeof WC.waypointId === 'function') ? WC.waypointId(wps[wi], wi) : ('wp-' + wi);
      if (byId[String(wid)]) doneCount++;
    }
    var donePct = wps.length ? Math.round(doneCount / wps.length * 100) : null;
    var pace = 'on';
    if (donePct != null && state !== 'complete') {
      if (donePct - pct >= 8) pace = 'ahead';
      else if (pct - donePct >= 8) pace = 'behind';
    }

    var ticks = [];
    for (var ti = 0; ti < checkins.length && ticks.length < 60; ti++) {
      var tc = checkins[ti];
      var tts = tc ? Number(tc.timestamp) : NaN;
      if (!isFinite(tts) || !(tts > 0) || tts < anchorMs || tts >= endMs) continue;
      ticks.push({
        pct: Math.max(0, Math.min(100, Math.round((tts - anchorMs) / span * 100))),
        kind: 'checkin',
        label: _atfReturnLabel(tts)
      });
    }
    // The next stop's PLANNED arrival, when the itinerary names one: the tick
    // says where the plan expects the walker, so the gap between it and the
    // fill's edge IS the schedule state. No schedule → no tick (never a guess).
    try {
      var TIS = (typeof window !== 'undefined') ? window.TripItinerarySchedule : null;
      if (TIS && wps.length) {
        var nextIdx = -1;
        for (var ni = 0; ni < wps.length; ni++) {
          var nid = (WC && typeof WC.waypointId === 'function') ? WC.waypointId(wps[ni], ni) : ('wp-' + ni);
          if (!byId[String(nid)]) { nextIdx = ni; break; }
        }
        if (nextIdx >= 0) {
          var sched = (typeof TIS.readTripItinerarySchedule === 'function') ? TIS.readTripItinerarySchedule(draft) : null;
          if (!sched && typeof TIS.deriveItinerarySchedule === 'function') sched = TIS.deriveItinerarySchedule(draft);
          var st = (sched && typeof TIS.scheduleStopForWaypoint === 'function')
            ? TIS.scheduleStopForWaypoint(sched, {
                waypointId: (WC && typeof WC.waypointId === 'function') ? WC.waypointId(wps[nextIdx], nextIdx) : '',
                index: nextIdx,
                name: (wps[nextIdx] && wps[nextIdx].name) || ''
              })
            : null;
          var etaRaw = st ? (st.plannedArrivalAt || st.plannedDepartureAt) : null;
          var etaMs = etaRaw ? new Date(etaRaw).getTime() : NaN;
          if (isFinite(etaMs) && etaMs > anchorMs && etaMs < endMs) {
            ticks.push({
              pct: Math.max(0, Math.min(100, Math.round((etaMs - anchorMs) / span * 100))),
              kind: 'next',
              label: _atfReturnLabel(etaMs)
            });
          }
        }
      }
    } catch (_) { /* the plan's ETA is additive; a bad schedule drops the tick */ }

    return {
      pct: pct, anchorMs: anchorMs, startMs: startMs, endMs: endMs,
      label: _atfReturnLabel(endMs), pace: pace, ticks: ticks
    };
  } catch (_) { return null; }
}

// The pace TINT and WORD of the window bar — one owner, so the first render,
// the 1s tick and the check-in repaint cannot disagree about the same label.
function _atfWinPaceClass(wp) {
  return (wp && wp.pace === 'ahead') ? 'atf-status-bar--ahead'
    : ((wp && wp.pace === 'behind') ? 'atf-status-bar--behind' : 'atf-status-bar--on');
}
function _atfWinPaceWord(wp) {
  if (wp && wp.pace === 'ahead') return _t('widget.activeTrip.status.windowAhead', 'ahead of schedule');
  if (wp && wp.pace === 'behind') return _t('widget.activeTrip.status.windowBehind', 'behind schedule');
  return _t('widget.activeTrip.status.windowOn', 'on schedule');
}
function _atfWinBarLabel(wp) {
  return (wp ? wp.pct : 0) + '% ' + _t('widget.activeTrip.status.elapsed', 'elapsed')
    + ' · ' + _atfWinPaceWord(wp);
}
function _atfWinTicksHtml(wp) {
  var out = '';
  var ticks = (wp && Array.isArray(wp.ticks)) ? wp.ticks : [];
  for (var i = 0; i < ticks.length; i++) {
    var tk = ticks[i];
    if (!tk) continue;
    var title = (tk.kind === 'next')
      ? _t('widget.activeTrip.status.barTickNext', 'Next stop ~ {time}', { time: tk.label })
      : _t('widget.activeTrip.status.barTickDone', 'Checked in {time}', { time: tk.label });
    out += '<span class="atf-status-bar-tick' + (tk.kind === 'next' ? ' atf-status-bar-tick--next' : '') +
      '" style="left:' + tk.pct + '%;" data-atf-tick="' + tk.kind + '" title="' + _esc(title) + '"></span>';
  }
  return out;
}

// ONE projected return for the Active Trip surfaces (docs §3.9): remaining
// route at the trip's own base pace, compared with the plan's end inside a
// 5-minute dead band. PaceEngine owns the arithmetic; this supplies the trip's
// numbers. Nothing usable → null, and the caller omits the row.
function _atfReturnProjection(draft, state, routeDist, progressKm, plannedAtMs) {
  try {
    if (state !== 'active') return null;
    if (routeDist == null || !(routeDist > 0) || progressKm == null) return null;
    var remaining = Math.round(Math.max(0, Number(routeDist) - Number(progressKm)) * 10) / 10;
    if (!isFinite(remaining)) return null;
    var baseKph = null;
    try {
      var UH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
      if (UH && typeof UH.baseKphForActivity === 'function') {
        var b = Number(UH.baseKphForActivity(draft && draft.activity, 0));
        if (isFinite(b) && b > 0) baseKph = b;
      }
    } catch (_) { baseKph = null; }
    var proj = composeReturnProjection({
      nowMs: Date.now(),
      remainingKm: remaining,
      baseKph: baseKph || undefined,
      plannedAtMs: (plannedAtMs > 0) ? plannedAtMs : undefined,
      deadBandMin: 5
    });
    if (!proj || !proj.ok) return null;
    var label = _atfReturnLabel(proj.projectedAt);
    if (!label) return null;
    return { label: label, deltaMin: (proj.deltaMin == null ? null : proj.deltaMin) };
  } catch (_) { return null; }
}

// "+24 min vs plan" / "−6 min vs plan" / "on plan" — one wording, so the card
// and the chronology cannot describe the same delta differently.
function _atfReturnDeltaText(proj) {
  if (!proj) return '';
  var d = Number(proj.deltaMin);
  if (!isFinite(d) || Math.abs(d) <= 5) return _t('at.trail.returnOnPlan', 'on plan');
  return d > 0
    ? _t('at.trail.returnBehind', '+{n} min vs plan', { n: d })
    : _t('at.trail.returnAhead', '−{n} min vs plan', { n: Math.abs(d) });
}

// "Sep 1, 18:00" (year only when it differs from the current one).
// ── Flagged waypoints (camp / resupply / water / viewpoint) ───────────────────────────────────
// A camp or a resupply stop is not just another pin: it is where the plan
// changes (sleep, water, food); a water source or a viewpoint is where the walk
// pays off. ONE classifier answers for every surface that draws a stop — the timeline, the next-stop card and the check-in action — so
// a stop cannot wear a ⛺ in one place and nothing in another.
//
// A flag comes from one of three places, all read the same way:
//   · the waypoint's own type (`type` / `kind` / `pointType`, or camp flags),
//   · the `resupply` boolean some route records carry,
//   · the user's saved resupply marks (`WaypointCheckins.resupplyStopIds`),
//     matched on every id form the stop can be stored under.
// `campNote` carries a schedule fragment ("Pitch by 18:40") when the itinerary
// knows one; it extends the camp label rather than adding a second chip.
function _atfWaypointFlags(wp, opts) {
  opts = opts || {};
  var flags = [];
  if (!wp) return flags;
  var norm = function (v) { return String(v == null ? '' : v).trim().toLowerCase(); };
  var kinds = [norm(wp.type), norm(wp.kind), norm(wp.pointType), norm(wp.customPointType)];
  var hasKind = function (k) { return kinds.indexOf(k) !== -1; };
  // The user's own marks (a stop marked as a camp / resupply from the route
  // tab) arrive as id sets keyed by every id form the stop is stored under.
  var idInSet = function (set) {
    if (!set) return false;
    var ids = [];
    if (opts.wpId != null) ids.push(String(opts.wpId));
    if (opts.idx != null) ids.push('wp-' + opts.idx);
    if (wp.id != null) ids.push(String(wp.id));
    for (var i = 0; i < ids.length; i++) {
      if (Object.prototype.hasOwnProperty.call(set, ids[i])) return true;
    }
    return false;
  };
  var isCamp = wp.camp === true || wp.isCamp === true
    || hasKind('camp') || hasKind('campsite') || opts.campSchedule != null
    || idInSet(opts.campIds);
  var isResupply = wp.resupply === true || wp.isResupply === true
    || hasKind('resupply') || hasKind('store') || hasKind('shop')
    || idInSet(opts.resupplyIds);
  if (isResupply) {
    flags.push({
      key: 'resupply', icon: '\uD83D\uDED2',
      label: _t('widget.activeTrip.route.resupply', 'Resupply'),
      cls: 'atf-wp-flag--resupply'
    });
  }
  if (isCamp) {
    var campLabel = _t('widget.activeTrip.route.camp', 'Camp');
    if (opts.campNote) campLabel += ' · ' + opts.campNote;
    flags.push({
      key: 'camp', icon: '\u26FA',
      label: campLabel,
      cls: 'atf-wp-flag--camp'
    });
  }
  var isWater = hasKind('water') || hasKind('water source') || hasKind('spring')
    || hasKind('stream') || hasKind('waterfall') || hasKind('lake');
  if (isWater) {
    flags.push({
      key: 'water', icon: '\uD83D\uDCA7',
      label: _t('widget.activeTrip.route.water', 'Water source'),
      cls: 'atf-wp-flag--water'
    });
  }
  var isViewpoint = hasKind('viewpoint') || hasKind('vista') || hasKind('lookout');
  if (isViewpoint) {
    flags.push({
      key: 'viewpoint', icon: '\uD83D\uDC40',
      label: _t('widget.activeTrip.route.viewpoint', 'Viewpoint'),
      cls: 'atf-wp-flag--viewpoint'
    });
  }
  return flags;
}

/** The flags as markup: one chip each, icon + text, never colour alone. */
function _atfWpFlagsHtml(flags) {
  var out = '';
  for (var i = 0; flags && i < flags.length; i++) {
    var f = flags[i];
    if (!f) continue;
    out += '<span class="atf-wp-flag ' + f.cls + '">'
      + '<span aria-hidden="true">' + f.icon + '</span> ' + _esc(f.label)
      + '</span>';
  }
  return out;
}

function _atfReturnLabel(ms) {
  try {
    var d = new Date(ms);
    if (isNaN(d.getTime())) return '';
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    var time = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    var year = d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : '';
    return months[d.getMonth()] + ' ' + d.getDate() + year + ', ' + time;
  } catch (_) { return ''; }
}

function _atfCondNum(v) {
  return (typeof v === 'number' && isFinite(v)) ? Math.round(v) : null;
}

function _atfCondEmoji(cur) {
  try {
    var cond = String((cur && (cur.condition || cur.main)) || '').toLowerCase();
    var t = typeof cur.temp === 'number' ? cur.temp : null;
    var r = Number(cur.rain);
    if (!isFinite(r)) r = 0;
    if (/thunder|storm/i.test(cond)) return '⛈️';
    if (/snow|sleet|ice/i.test(cond) || (t != null && t <= 0)) return '🌨️';
    if (/rain|drizzle|shower/i.test(cond) || r >= 60) return '🌧️';
    if (/fog|mist|haze/i.test(cond)) return '🌫️';
    if (/cloud/i.test(cond)) return (r >= 40 ? '⛅' : '☁️');
    if (/clear|sunny/i.test(cond) || (t != null && t >= 28)) return '☀️';
    return '🌤️';
  } catch (_) { return '🌤️'; }
}

// A day's temperature RANGE, widened — never invented — by the day's own
// representative slots.
//
// The provider's 3-hour list starts at "now", so for today `actualHigh` and
// `actualLow` are the extremes of the blocks STILL AHEAD: check the card late
// in a flat day and both ends collapse onto the same number (the user report of
// "Hi 16 / Lo 16" next to a 16° live reading). `peak.temp` / `cold.temp` are
// real readings from that same day (the service picks them out of the same
// block set), so max()/min() can only widen the pair to the range the day
// actually had — never fabricate one outside it.
function _atfDayRangeHigh(day) {
  if (!day || typeof day !== 'object') return null;
  var hi = _atfCondNum(day.actualHigh);
  var pk = _atfCondNum(day.peak && day.peak.temp);
  if (pk != null && (hi == null || pk > hi)) return pk;
  return hi;
}
function _atfDayRangeLow(day) {
  if (!day || typeof day !== 'object') return null;
  var lo = _atfCondNum(day.actualLow);
  var ck = _atfCondNum(day.cold && day.cold.temp);
  if (ck != null && (lo == null || ck < lo)) return ck;
  return lo;
}

function _atfDayLabel(ms) {
  try {
    if (!ms || isNaN(ms)) return '';
    var d = new Date(ms);
    var now = new Date();
    if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()) {
      return _t('widget.activeTrip.conditions.now', 'Now');
    }
    return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()] + ' ' + d.getDate();
  } catch (_) { return ''; }
}

// Display label for a quick-log moment: includes the calendar day when a
// timestamp is available (id "ql-<ms>", ts/createdAt) so moments from
// different days are distinguishable; falls back to the stored time.
function _atfMomentWhen(qm) {
  try {
    if (!qm || typeof qm !== 'object') return '';
    var ms = null;
    if (typeof qm.ts === 'number' && isFinite(qm.ts)) ms = qm.ts;
    else if (typeof qm.createdAt === 'number' && isFinite(qm.createdAt)) ms = qm.createdAt;
    else if (typeof qm.id === 'string') {
      var m = qm.id.match(/^ql-(\d{10,})$/);
      if (m) ms = Number(m[1]);
    }
    var time = (qm.time != null) ? String(qm.time) : '';
    if (ms != null && isFinite(ms)) {
      var d = new Date(ms);
      if (!isNaN(d.getTime())) {
        var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        var dayStr = months[d.getMonth()] + ' ' + d.getDate();
        var clock = time || _atfClockOf(ms);
        return clock ? (dayStr + ' ' + clock) : dayStr;
      }
    }
    return time;
  } catch (_) { return (qm && qm.time) ? String(qm.time) : ''; }
}

// The forecast day that covers the trip's start (calendar-day match against
// draft.startDate). Null when the trip starts beyond the forecast horizon.
//
// If the trip's start day has already fallen off the front of the forecast
// window (e.g. a trip that began yesterday and the provider now serves
// today onward) but the trip is still in progress and overlaps available
// forecast days, fall back to the first in-window forecast day so an
// active/ongoing trip keeps showing its current conditions instead of a
// false "beyond the forecast" warning.
function _atfForecastStartDay(days, draft) {
  try {
    if (!Array.isArray(days) || !days.length) return null;
    if (!draft || !draft.startDate) return days[0] || null;
    var start = new Date(draft.startDate);
    if (isNaN(start.getTime())) return days[0] || null;
    var startDay = new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime();
    for (var i = 0; i < days.length; i++) {
      var d = days[i];
      if (!d || typeof d.dt !== 'number') continue;
      var t = new Date(d.dt * 1000);
      if (!isNaN(t.getTime()) && new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime() === startDay) return d;
    }
    // Exact start day not in payload: try first forecast day inside the trip window.
    var winDays = _atfTripWindowDays(days, draft);
    if (winDays.length > 0) return winDays[0];
    return null;
  } catch (_) {
    return (Array.isArray(days) && days[0]) || null;
  }
}

// Overnight plan detection (partial-boot fallback — same shape rule the
// WeatherTimelineWidget uses). An overnight plan stores a fractional
// durationDays (< 1) and crosses midnight, ending in the early morning.
function _isOvernightPlan(draft) {
  if (!draft || typeof draft !== 'object') return false;
  if (draft.durationSource === 'overnight'
      || draft.tripType === 'overnight'
      || draft.duration === 'overnight'
      || draft.isOvernight || draft.stayOvernight) {
    return true;
  }
  var days = draft.durationDays;
  if (typeof days !== 'number' || !isFinite(days) || days <= 0 || days >= 1) return false;
  if (!draft.startDate) return false;
  var start = new Date(draft.startDate);
  if (isNaN(start.getTime())) return false;
  var end = new Date(start.getTime() + Math.round(days * 1440) * 60000);
  var sameDay = end.getFullYear() === start.getFullYear()
    && end.getMonth() === start.getMonth() && end.getDate() === start.getDate();
  return !sameDay && end.getHours() >= 4 && end.getHours() < 12;
}

// Forecast days INSIDE the trip window, in order (calendar-day window from
// draft.startDate, mirroring atTripWindowDays in ActiveTripView). Empty
// when the draft has no usable start date or no days fall in-window.
function _atfTripWindowDays(days, draft) {
  try {
    if (!Array.isArray(days) || !days.length) return [];
    if (!draft || !draft.startDate) return days;
    var start = new Date(draft.startDate);
    if (isNaN(start.getTime())) return days;
    var duration = Math.max(1, Math.round(Number(draft.durationDays)) || 1);
    if (_isOvernightPlan(draft)) duration = 2;
    var dayStart = new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime();
    var endMs = dayStart + duration * 86400000;
    var out = [];
    for (var i = 0; i < days.length; i++) {
      var d = days[i];
      if (!d || typeof d.dt !== 'number') continue;
      var ms = d.dt * 1000;
      var t = new Date(ms);
      if (isNaN(t.getTime())) continue;
      var dayMs = new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
      if (dayMs >= dayStart && dayMs < endMs) out.push(d);
    }
    return out;
  } catch (_) { return Array.isArray(days) ? days : []; }
}

// Per-day pill row for the briefing pane (user request 2026-09): All /
// D1 / D2 … so the user can read each trip day's conditions. Rendered only
// when the trip window covers more than one forecast day. Returns ''
// otherwise.
//
// Reuses the Journal day-pill primitive (jfs-pill-btn, and the jfs-day-pills
// row layout) instead of inventing a second pill style. The class names this
// used to emit (atf-day-pills / atf-day-pill) had NO CSS anywhere, so the row
// rendered as bare browser buttons with no active state; .atf-day-pills now
// carries only the narrow-column delta (see the widget's style block).
function _atfBriefDayPillsHtml(days, draft, briefDayIdx) {
  var winDays = _atfTripWindowDays(days, draft);
  if (winDays.length <= 1) return '';
  // aria-pressed carries the active day to assistive tech (the class alone
  // is visual only); the row is a group of toggle buttons, not a tablist,
  // because it filters a single card instead of owning panels.
  var html = '<div class="jfs-day-pills atf-day-pills" role="group" aria-label="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.tripDayTabs', 'Trip day tabs')) || 'Trip day tabs')) + '">';
  html += '<button type="button" class="jfs-pill-btn' + (briefDayIdx == null ? ' active' : '') + '" aria-pressed="' + (briefDayIdx == null ? 'true' : 'false') + '" data-atf-bday="all">' + _esc(_t('widget.activeTrip.tabs.all', 'All')) + '</button>';
  for (var i = 0; i < winDays.length; i++) {
    var d = winDays[i];
    var idx = i;
    var on = briefDayIdx === idx;
    html += '<button type="button" class="jfs-pill-btn' + (on ? ' active' : '') + '" aria-pressed="' + (on ? 'true' : 'false') + '" data-atf-bday="' + idx + '">D' + (idx + 1) + ' · ' + _esc(_atfDayLabel((typeof d.dt === 'number') ? d.dt * 1000 : Date.now())) + '</button>';
  }
  html += '</div>';
  return html;
}

// Factual weather hazards for the trip window — the SAME canonical seam the
// hero chips + review dialog read (weather-only, trip-window scoped). The
// rows carry real values in the title ("gusts to 45 km/h", "up to 39°C").
function _atfWeatherAdvisories() {
  try {
    if (typeof window === 'undefined' || typeof window.atDeriveWeatherOnlyAdvisories !== 'function') return [];
    var list = window.atDeriveWeatherOnlyAdvisories();
    if (!Array.isArray(list)) return [];
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      if (!a || (a.severity !== 'high' && a.severity !== 'med')) continue;
      if (a.outsideTrip) continue;
      out.push(a);
    }
    return out;
  } catch (_) { return []; }
}

// (The widget's own route-geometry preview was REMOVED — user request: the
// Briefing Route Map card is the single place route geometry renders. Its
// projection helper went with it; `RouteUiHelpers.projectRouteSvg` stays the
// shared math for the surfaces that still draw a route: TripMapPreviewCard,
// the Saved Routes thumbnails and the export sheets.)

// Local clock label ("HH:MM") from an epoch-seconds or ms value.
function _atfClock(ms, secs) {
  try {
    var d = new Date(secs ? ms * 1000 : ms);
    if (isNaN(d.getTime())) return '';
    var p = function (n) { return String(n).padStart(2, '0'); };
    return p(d.getHours()) + ':' + p(d.getMinutes());
  } catch (_) { return ''; }
}


// Daylight chips for the LIVE card (user request 2026-09): sunrise time,
// sunset time and a daylight-left countdown to tonight's sunset (same real
// sunriseRaw/sunsetRaw fields the Timer reads). Returns '' when the payload
// has no sun data so the card never invents times.
// Sunrise / sunset epoch-ms from the weather payload (same fields the
// Timer widget reads — raw epoch seconds OR pre-converted milliseconds).
// Returns null when the payload carries no sun data so nothing is invented.
function _atfSunriseMs(wData) {
  try {
    var d0 = (wData && wData.days && wData.days[0]) ? wData.days[0] : null;
    var raw = (d0 && (d0.sunriseRaw || d0.sunriseTs)) || (wData && wData.sunriseRaw);
    if (!raw) {
      var cur = wData && wData.current;
      raw = cur && (cur.sunriseRaw || cur.sunriseTs);
    }
    if (raw == null) return null;
    var n = Number(raw);
    return (isFinite(n)) ? (n < 1e12 ? n * 1000 : n) : null;
  } catch (_) { return null; }
}

function _atfSunsetMs(wData) {
  try {
    var d0 = (wData && wData.days && wData.days[0]) ? wData.days[0] : null;
    var raw = (d0 && (d0.sunsetRaw || d0.sunsetTs)) || (wData && wData.sunsetRaw);
    if (!raw) {
      var cur = wData && wData.current;
      raw = cur && (cur.sunsetRaw || cur.sunsetTs);
    }
    if (raw == null) return null;
    var n = Number(raw);
    return (isFinite(n)) ? (n < 1e12 ? n * 1000 : n) : null;
  } catch (_) { return null; }
}

// Remaining-daylight chip state (user request 2026-09 audit): a LIVE
// countdown to tonight's sunset, color-graded so the user sees the wrap-up
// window at a glance — neutral while daylight is plentiful, amber (warn)
// under 2h, red (danger) under 45m, and the night chip once sunset passes.
function _atfDaylightChipState(setMs) {
  if (!isFinite(setMs)) {
    return { text: '🌙 ' + _t('widget.activeTrip.conditions.dark', 'Dark'), cls: 'dark' };
  }
  var min = Math.floor((setMs - Date.now()) / 60000);
  if (min <= 0) {
    return { text: '🌙 ' + _t('widget.activeTrip.conditions.dark', 'Dark'), cls: 'dark' };
  }
  var hh = Math.floor(min / 60);
  var mm = min % 60;
  var txt = (hh > 0 ? hh + 'h ' : '') + mm + 'm ' + _t('widget.activeTrip.conditions.lightLeft', 'light left');
  var cls = (min <= 45 ? 'danger' : (min <= 120 ? 'warn' : ''));
  return { text: '☀️ ' + txt, cls: cls };
}

// Daylight chips for the LIVE card (user request 2026-09): sunrise time,
// sunset time and a daylight-left countdown to tonight's sunset (same real
// sunriseRaw/sunsetRaw fields the Timer reads). The countdown chip carries
// the stable id #atf-daylight-chip so the mount ticker can re-stamp it in
// place every tick. Returns '' when the payload has no sun data so the card
// never invents times.
function _atfSunChipsHtml(wData) {
  try {
    var riseMs = _atfSunriseMs(wData);
    var setMs = _atfSunsetMs(wData);
    if (riseMs == null || setMs == null) return '';
    var dl = _atfDaylightChipState(setMs);
    var chips = '<span class="atf-sun-chip" title="' + _esc(_t('panel.sky.sunrise', 'Sunrise')) + '">🌅 <b>' + _esc(_atfClock(riseMs)) + '</b></span>'
      + '<span class="atf-sun-chip" title="' + _esc(_t('panel.sky.sunset', 'Sunset')) + '">🌇 <b>' + _esc(_atfClock(setMs)) + '</b></span>'
      + '<span class="atf-sun-chip atf-daylight-chip' + (dl.cls ? ' ' + dl.cls : '') + '" id="atf-daylight-chip" title="' + _esc(_t('panel.sky.daylight', 'Daylight')) + '">' + _esc(dl.text) + '</span>';
    return '<div class="atf-sun-row">' + chips + '</div>';
  } catch (_) { return ''; }
}

// Condition → emoji for the hourly strip (same families as the forecast
// widgets: thunder/rain/snow/fog/cloud/clear → canonical icons).
function _atfCondGlyph(cond) {
  try {
    var c = String(cond || '').toLowerCase();
    if (c.indexOf('thunder') !== -1 || c.indexOf('storm') !== -1) return '⛈️';
    if (c.indexOf('rain') !== -1 || c.indexOf('drizzle') !== -1 || c.indexOf('shower') !== -1) return '🌧️';
    if (c.indexOf('snow') !== -1 || c.indexOf('sleet') !== -1 || c.indexOf('ice') !== -1) return '🌨️';
    if (c.indexOf('mist') !== -1 || c.indexOf('fog') !== -1 || c.indexOf('haze') !== -1) return '🌫️';
    if (c.indexOf('cloud') !== -1 || c.indexOf('overcast') !== -1) return '☁️';
    if (c.indexOf('clear') !== -1 || c.indexOf('sun') !== -1) return '☀️';
    return '🌤️';
  } catch (_) { return '🌤️'; }
}

// The LIVE window for the active card's hourly strip + hazard rows:
// epoch-ms from the trip's own start to the LOCAL END OF TODAY.
//
// It used to stop at the planned end for a sub-day trip (a 2.5h loop read two
// cells and then the strip vanished for the rest of the day). The live card's
// job is "what happens next, until tonight": the now reading plus every hour
// still ahead of it (user request — the live card shows the now condition
// through the end of the day). Only returned when the trip has actually
// BEGUN (started today or earlier — a deployed trip starting tomorrow belongs
// to that day's forecast, not to today's live hours); a no-date draft yields
// null so nothing is invented.
function _atfLiveWindowHours(draft) {
  try {
    if (!draft || !draft.startDate) return null;
    var start = new Date(draft.startDate);
    if (isNaN(start.getTime())) return null;
    var nowMs = Date.now();
    var now = new Date(nowMs);
    var endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 0);
    var endMs = endOfDay.getTime();
    // The start day must not be in the future: that day's hours are the
    // forecast day cards' business, not this strip's.
    var startDayEnd = new Date(start.getFullYear(), start.getMonth(), start.getDate(), 23, 59, 59, 0).getTime();
    if (startDayEnd > endMs) return null;
    if (endMs <= nowMs) return null; // the day is over (midnight boundary)
    return { startMs: start.getTime(), endMs: endMs };
  } catch (_) { return null; }
}

// Local "HH:MM" clock for a date at the given epoch ms (label-only).
function _atfClockOf(ms) {
  try {
    var d = new Date(ms);
    if (isNaN(d.getTime())) return '';
    var p = function (n) { return String(n).padStart(2, '0'); };
    return p(d.getHours()) + ':' + p(d.getMinutes());
  } catch (_) { return ''; }
}

// Hourly mini-forecast for the LIVE card, each cell with local time,
// condition, temp and rain %. Data-gated — returns '' when the payload has no
// hourly readings or when the trip has not begun (see _atfLiveWindowHours).
function _atfLiveHourlyHtml(draft, wData) {
  try {
    if (!wData || !Array.isArray(wData.days) || !wData.days[0]) return '';
    var day = wData.days[0];
    if (!day || !Array.isArray(day.hourly) || !day.hourly.length) return '';
    var win = _atfLiveWindowHours(draft);
    if (!win) return '';
    var nowMs = Date.now();
    var cells = '';
    var shown = 0;
    for (var i = 0; i < day.hourly.length; i++) {
      if (shown >= 8) break;
      var h = day.hourly[i];
      if (!h || typeof h !== 'object') continue;
      var slot = (h.slot && typeof h.slot === 'object') ? h.slot : h;
      if (typeof slot.temp !== 'number') continue;
      var entryMs = null;
      if (typeof h.dt === 'number') entryMs = h.dt * 1000;
      else {
        var tm = String(h.time || '').match(/^(\d{1,2}):(\d{2})/);
        if (tm) {
          var bd = new Date();
          bd.setHours(parseInt(tm[1], 10), parseInt(tm[2], 10), 0, 0);
          entryMs = bd.getTime();
        }
      }
      if (entryMs == null || isNaN(entryMs)) continue;
      // Only hours still ahead of the hiker are drawn (never the past), out to
      // the end of the day.
      if (entryMs < nowMs - 15 * 60000) continue;
      if (entryMs < win.startMs - 15 * 60000) continue;
      if (entryMs > win.endMs) break;
      var isNow = Math.abs(entryMs - nowMs) <= 75 * 60000;
      var rain = typeof slot.rain === 'number' ? Math.round(slot.rain) : null;
      /* The whole title is composed FIRST and escaped once. Half of it was being
         escaped while the `rain` half was interpolated raw, so a `title` that
         reads fine for every number a forecast can produce was still, by the
         attribute's own rules, a concatenation of an unescaped value. */
      var cellTitle = String(h.time || _atfClockOf(entryMs))
        + (rain != null ? ' · ' + rain + '% rain' : '');
      cells += '<div class="atf-hcell' + (isNow ? ' now' : '') + '" title="' + _esc(cellTitle) + '">'
        + '<span class="hm">' + _esc(h.time || _atfClockOf(entryMs)) + '</span>'
        + '<span class="hi" aria-hidden="true">' + _atfCondGlyph(slot.condition) + '</span>'
        + '<span class="ht">' + Math.round(slot.temp) + '°</span>'
        + (rain != null ? '<span class="hr' + (rain >= 40 ? ' wet' : '') + '">🌧️ ' + rain + '%</span>' : '')
        + '</div>';
      shown++;
    }
    if (!cells) return '';
    var lblText = _esc(_t('widget.activeTrip.conditions.tripWindow', 'Live · hourly'));
    var lblRight = '<span>' + _esc(_atfClockOf(nowMs)) + ' → ' + _esc(_atfClockOf(win.endMs)) + '</span>';
    return '<div class="atf-hourly-lbl"><span>' + lblText + '</span>' + lblRight + '</div>'
      + '<div class="atf-hstrip">' + cells + '</div>';
  } catch (_) { return ''; }
}

// Hourly mini-forecast for ONE SELECTED trip day — the day-scoped twin of
// `_atfLiveHourlyHtml` above. That strip answers "what happens next, until
// tonight" and is therefore gated on `live`; a day pill asks a different
// question ("what does D2 look like?") and had NO answer at all: selecting D2
// dropped the strip and left the four-cell grid alone, so the second day
// rendered with no forecast under it (user report: "the D2 doesn't show any
// forecast").
//
// The hours are SAMPLED across the day (step = ceil(n/8)) rather than taken
// from the top: a 24-hour array read left-to-right would describe midnight to
// 07:00 and nothing else, which is the same defect in a different shape.
// Sunrise/sunset chips stay out of this branch — the daylight chip is a live
// countdown to TONIGHT's sunset and is meaningless on a future day.
function _atfDayHourlyHtml(day) {
  try {
    if (!day || !Array.isArray(day.hourly) || !day.hourly.length) return '';
    var slots = [];
    for (var i = 0; i < day.hourly.length; i++) {
      var h = day.hourly[i];
      if (!h || typeof h !== 'object') continue;
      var slot = (h.slot && typeof h.slot === 'object') ? h.slot : h;
      if (typeof slot.temp !== 'number') continue;
      slots.push({ h: h, slot: slot });
    }
    if (!slots.length) return '';
    var step = Math.max(1, Math.ceil(slots.length / 8));
    var cells = '';
    var first = '';
    var last = '';
    for (var s = 0; s < slots.length; s += step) {
      var ent = slots[s];
      var clock = String(ent.h.time || (typeof ent.h.dt === 'number' ? _atfClockOf(ent.h.dt * 1000) : ''));
      if (!clock) continue;
      if (!first) first = clock;
      last = clock;
      var rain = typeof ent.slot.rain === 'number' ? Math.round(ent.slot.rain) : null;
      /* Composed first, escaped once — the same rule the live strip's cell
         title follows (a half-escaped title is a title with an unescaped
         half in it). */
      var cellTitle = clock + (rain != null ? ' · ' + rain + '% rain' : '');
      cells += '<div class="atf-hcell" title="' + _esc(cellTitle) + '">'
        + '<span class="hm">' + _esc(clock) + '</span>'
        + '<span class="hi" aria-hidden="true">' + _atfCondGlyph(ent.slot.condition) + '</span>'
        + '<span class="ht">' + Math.round(ent.slot.temp) + '°</span>'
        + (rain != null ? '<span class="hr' + (rain >= 40 ? ' wet' : '') + '">🌧️ ' + rain + '%</span>' : '')
        + '</div>';
    }
    if (!cells) return '';
    return '<div class="atf-hourly-lbl"><span>'
      + _esc(_t('widget.activeTrip.conditions.dayHourly', 'Forecast · hourly'))
      + '</span><span>' + _esc(first) + ' → ' + _esc(last) + '</span></div>'
      + '<div class="atf-hstrip">' + cells + '</div>';
  } catch (_) { return ''; }
}

// Next-hours hazard rows for the LIVE card (user request 2026-09 audit):
// the SAME remaining-window the hourly strip covers (now → planned end
// today), with each hourly slot graded against the CANONICAL thresholds
// (HAZARD_THRESHOLDS via window.WeatherHazards, falling back to the shared
// WT_HAZ constants the forecast/timeline surfaces use). One row per type
// with the real peak value + the clock of the worst hour, e.g.
// "High winds — gusts to 48 km/h · 16:00". INFORMATIONAL ONLY — on trail
// nothing gates or asks for acknowledgement; out-of-window/past hours are
// simply not scanned. Returns '' when nothing crosses a threshold.
function _atfLiveHazardsHtml(draft, wData) {
  try {
    if (!wData || !Array.isArray(wData.days) || !wData.days[0]) return '';
    var day = wData.days[0];
    if (!day || !Array.isArray(day.hourly) || !day.hourly.length) return '';
    var win = _atfLiveWindowHours(draft);
    if (!win) return '';
    var thr = { rainHeavy: 60, rainSevere: 80, windHigh: 40, windSevere: 45, freeze: 0, freezeSevere: -3, heatHigh: 30, heatSevere: 36 };
    try {
      if (typeof window !== 'undefined' && window.WeatherHazards && window.WeatherHazards.HAZARD_THRESHOLDS) {
        var hz = window.WeatherHazards.HAZARD_THRESHOLDS;
        thr = { rainHeavy: hz.rainHeavy, rainSevere: hz.rainSevere, windHigh: hz.windHigh, windSevere: hz.windSevere, freeze: hz.freeze, freezeSevere: hz.freezeSevere, heatHigh: hz.heatHigh, heatSevere: hz.heatSevere };
      }
    } catch (_) { /* keep the WT_HAZ fallback */ }
    var nowMs = Date.now();
    var windPk = { val: -Infinity, ms: null };
    var rainPk = { val: -Infinity, ms: null };
    var coldPk = { val: Infinity, ms: null };
    var hotPk = { val: -Infinity, ms: null };
    for (var i = 0; i < day.hourly.length; i++) {
      var h = day.hourly[i];
      if (!h || typeof h !== 'object') continue;
      var slot = (h.slot && typeof h.slot === 'object') ? h.slot : h;
      // Entry instant from the payload's dt (epoch secs) — ms-based so the
      // window filter never drifts on minute-of-day wraparound.
      var entryMs = null;
      if (typeof h.dt === 'number') entryMs = h.dt * 1000;
      else {
        var tm = String(h.time || '').match(/^(\d{1,2}):(\d{2})/);
        if (tm) {
          var bd = new Date();
          bd.setHours(parseInt(tm[1], 10), parseInt(tm[2], 10), 0, 0);
          entryMs = bd.getTime();
        }
      }
      if (entryMs == null || isNaN(entryMs)) continue;
      // Only hours still ahead of the hiker are scanned (never the past).
      if (entryMs < nowMs - 15 * 60000) continue;
      if (entryMs < win.startMs - 15 * 60000) continue;
      if (entryMs > win.endMs) break;
      var w = Number(slot.wind != null ? slot.wind : slot.g);
      var r = Number(slot.rain != null ? slot.rain : slot.r);
      var t = Number(slot.temp != null ? slot.temp : slot.t);
      if (isFinite(w) && w > windPk.val) { windPk.val = w; windPk.ms = entryMs; }
      if (isFinite(r) && r > rainPk.val) { rainPk.val = r; rainPk.ms = entryMs; }
      if (isFinite(t)) {
        if (t < coldPk.val) { coldPk.val = t; coldPk.ms = entryMs; }
        if (t > hotPk.val) { hotPk.val = t; hotPk.ms = entryMs; }
      }
    }
    var rows = '';
    function rowAt(cls, ico, title, sev) {
      rows += '<div class="atf-haz-row ' + cls + '" title="' + _esc(title) + '">'
        + '<span class="atf-haz-ico" aria-hidden="true">' + ico + '</span>'
        + '<span>' + _esc(title) + '</span>'
        + '<span class="atf-haz-sev">' + sev + '</span>'
      + '</div>';
    }
    function withTime(pk) {
      return pk.ms != null ? ' · ' + _atfClockOf(pk.ms) : '';
    }
    if (isFinite(windPk.val) && windPk.val >= thr.windHigh) {
      rowAt(windPk.val >= thr.windSevere ? 'red' : 'yellow', '💨',
        'High winds — gusts to ' + Math.round(windPk.val) + ' km/h' + withTime(windPk),
        windPk.val >= thr.windSevere ? 'HIGH' : 'MED');
    }
    if (isFinite(rainPk.val) && rainPk.val >= thr.rainHeavy) {
      rowAt(rainPk.val >= thr.rainSevere ? 'red' : 'yellow', '🌧️',
        'Rain chance — up to ' + Math.round(rainPk.val) + '%' + withTime(rainPk),
        rainPk.val >= thr.rainSevere ? 'HIGH' : 'MED');
    }
    if (isFinite(coldPk.val) && coldPk.val <= thr.freeze) {
      rowAt(coldPk.val <= thr.freezeSevere ? 'red' : 'yellow', '❄️',
        'Freezing low of ' + Math.round(coldPk.val) + '°C' + withTime(coldPk),
        coldPk.val <= thr.freezeSevere ? 'HIGH' : 'MED');
    }
    if (isFinite(hotPk.val) && hotPk.val >= thr.heatHigh) {
      var sevHot = hotPk.val >= thr.heatSevere;
      rowAt(sevHot ? 'red' : 'yellow', '🥵',
        (sevHot ? 'Heatwave' : 'Hot day') + ' — up to ' + Math.round(hotPk.val) + '°C' + withTime(hotPk),
        sevHot ? 'HIGH' : 'MED');
    }
    return rows ? '<div class="atf-haz-list">' + rows + '</div>' : '';
  } catch (_) { return ''; }
}

// Max wind / rain across a forecast day's representative slots (start/peak/
// cold + hourly when present) — used by the completed-trip recap so the
// wind/rain cells read the day itself, not "now".
function _atfDayWindRain(day) {
  var wind = null, rain = null;
  try {
    var slots = [];
    if (day && typeof day === 'object') {
      if (day.start && typeof day.start === 'object') slots.push(day.start);
      if (day.peak && typeof day.peak === 'object') slots.push(day.peak);
      if (day.cold && typeof day.cold === 'object') slots.push(day.cold);
      if (Array.isArray(day.hourly)) {
        for (var i = 0; i < day.hourly.length; i++) {
          var h = day.hourly[i];
          if (h && h.slot && typeof h.slot === 'object') slots.push(h.slot);
        }
      }
    }
    for (var si = 0; si < slots.length; si++) {
      var s = slots[si];
      var w = Number(s.wind); if (isFinite(w) && (wind == null || w > wind)) wind = w;
      var r = Number(s.rain); if (isFinite(r) && (rain == null || r > rain)) rain = r;
    }
  } catch (_) {}
  return { wind: wind, rain: rain };
}

// Conditions + trip-window hazard card. Skipped (returns '') when no weather
// payload is available so the empty surfaces keep their honest states.
// Can this trip fetch a live forecast RIGHT NOW? One question, asked of the
// designer's canonical predicate rather than re-derived here: live source, not
// demo data, a place that resolves, and a transport that exists. The AT reads
// the raw draft (localStorage) while that predicate expects the designer's state
// object, so the draft is handed over with `forecastSource` forced — every
// restore path writes exactly that value, and the DEMO check inside the
// predicate is the part that actually decides the button for a keyless session.
// A refresh that cannot succeed is not offered (AGENTS.md: a control's
// visibility and its action ask ONE question).
function _atfCondRefreshAvailable(draft) {
  try {
    if (typeof window === 'undefined' || typeof window.tdForecastRefreshAvailable !== 'function') return false;
    if (!draft || !draft.origin) return false;
    var probe = {};
    for (var k in draft) { if (Object.prototype.hasOwnProperty.call(draft, k)) probe[k] = draft[k]; }
    probe.forecastSource = 'live';
    return !!window.tdForecastRefreshAvailable(probe);
  } catch (_) { return false; }
}

// The ↻ control. `⛅` (U+26C5) rather than `🌤️` (U+1F324): the sun-behind-cloud
// range U+1F321–U+1F32C is text-default and already migrated to inline SVG, so a
// weather glyph in that family inside a button is an audit finding whether or
// not it carries U+FE0F. U+26C5 is a fully-emoji pictograph outside that family
// and owes no selector — the same glyph the designer's `#td-env-forecast-btn`
// ships. Label + title reuse `widget.forecastFull.refresh` (both locales
// already exist); no new dictionary entry, and no hardcoded English.
/**
 * One icon, from the shell's UL_ICONS registry, as inline SVG.
 *
 * These card-title chips were EMOJI, and U+1F324 is a text-default pictograph — a
 * text font cannot draw it, so the platform substitutes a boxed hex code (the
 * "weird icon" users report). `audit:emoji-presentation` flagged ONE of the two
 * sites; the second sits behind a variable (`headIco`), so the scanner cannot see
 * it, and both are fixed here rather than the one the gate happens to catch.
 * The registry's SVGs already carry `ul-ico-svg`, so no font stack can answer.
 */
function _atfIcon(name, fallbackText) {
  try {
    var icons = (typeof window !== 'undefined') && window.UL_ICONS;
    var icon = icons && icons[name];
    if (icon) return icon;
  } catch (_) { /* pre-boot: the registry is not published yet */ }
  /* Fail SOFT to a glyph rather than painting an empty chip — this is chrome, and
     a missing registry must not cost the card its title mark. The fallback is a
     pictograph OUTSIDE the text-default weather family, so it owes no selector. */
  return fallbackText || '';
}

function _atfCondRefreshHtml(draft) {
  if (!_atfCondRefreshAvailable(draft)) return '';
  /* Escape AT THE ATTRIBUTE, once per use, rather than pre-escaping into `lbl`.
     The value was already safe here (a dictionary string), but a pre-escaped
     variable is indistinguishable from a raw one at the boundary: escaping it
     again would double-encode any `&`, and NOT escaping it would put the burden
     on every future reader of `lbl`. `audit:attr-escaping` reads it the same way
     — it credits the escape it can SEE at the attribute and nothing else. */
  var lbl = _t('widget.forecastFull.refresh', 'Refresh forecast');
  /* The glyph is the registry's REFRESH mark (`UL_ICONS.svgRefresh`), not the
     cloud (user request: "the refresh button needs to look like a refresh
     icon"). The cloud said WEATHER in a control that re-FETCHES, so the one
     affordance in the head that acts on the payload wore the glyph of the
     subject instead of the action — and it duplicated the card title's own
     cloud chip two spans to its left. `svgRefresh` is what the designer's env
     head wears for the same action, so the two refresh controls now agree.
     The span stays (the busy state spins it): `[data-busy="1"] > span`.
     Fallback is ↻ U+21BB — a symbol-block glyph, not a pictograph, so a
     missing registry costs the button its shape, never a boxed hex code. */
  return '<button type="button" class="atf-cond-refresh" data-atf-cond-refresh="1"'
    + ' aria-label="' + _esc(lbl) + '" title="' + _esc(lbl) + '"><span aria-hidden="true">'
    + _atfIcon('svgRefresh', '↻') + '</span></button>';
}

/**
 * The head's SECOND tool: open the Forecast full widget in the right panel
 * (user request). The card states the conditions; this is how you go deeper
 * than the card — the same two-step route the Forecast widget's own card tap
 * and the active-trip hero's weather chip use: `globalOpenWidgetFullPanel`
 * first (the shell's registry, which resolves the ForecastFull variant), then
 * the inspector adapter for a shell that never published that seam.
 *
 * NOT gated on `_atfCondRefreshAvailable`: that predicate answers "is there an
 * internet forecast to FETCH", and a refresh that cannot fetch is a control
 * that lies. Opening the panel is always meaningful — it carries the demo /
 * cached readings and the API-key setup too, which is exactly what the empty
 * state above needs. So it ships in BOTH heads.
 *
 * Glyph: `📈` — a chart reads as "the whole forecast" next to ↻ refresh and a
 * ▾ collapse chevron, and it is deliberately NOT the card title's cloud again:
 * two identical marks in one row read as decoration, not as two different
 * controls. An emoji rather than the registry's `svgForecast`, because every
 * other mark in this card head is one (the title chip is ⛅).
 */
function _atfCondOpenForecastHtml() {
  var lbl = _t('widget.activeTrip.conditions.openForecast', 'Open full forecast');
  // `⛶` in the SHARED `.wam-expand-ico` wrapper — the exact markup the widget
  // header's expand button prints. That button says "open the full surface", and
  // this one says the same thing, so they wear the same mark in the same span:
  // a card's own glyph (📈, ⛅) says what the card is ABOUT, and a control that
  // leaves the card says how to get out of it. One spelling of "full screen" in
  // the app, so it cannot drift between the surfaces that offer it.
  return '<button type="button" class="atf-cond-open" data-atf-cond-open="1"'
    + ' aria-label="' + _esc(lbl) + '" title="' + _esc(lbl) + '">'
    + '<span aria-hidden="true" class="wam-expand-ico">⛶</span></button>';
}

/**
 * Open the Forecast full widget (the target `_atfCondOpenForecastHtml`'s button
 * promises). ONE owner for the route: the widget's two panes and both card
 * render passes call this, and it delegates to the shell seam rather than
 * mounting anything of its own — if neither seam answers, the click reports
 * nothing rather than pretending a panel opened.
 */
function _atfOpenForecastPanel() {
  try {
    if (typeof window === 'undefined') return false;
    if (typeof window.globalOpenWidgetFullPanel === 'function') {
      try { if (window.globalOpenWidgetFullPanel('Forecast')) return true; } catch (_) { /* fall through */ }
    }
    var insp = window.globalRightInspector;
    if (insp && typeof insp.mountPanel === 'function' && typeof window.mountForecastFull === 'function') {
      if (typeof insp.getPanel !== 'function' || !insp.getPanel('ForecastFull')) {
        insp.registerPanel('ForecastFull', {
          mount: function (slot, props) { window.mountForecastFull(slot, props || {}); },
          unmount: function (slot) { if (typeof window.unmountForecastFull === 'function') window.unmountForecastFull(slot); }
        });
      }
      insp.mountPanel('ForecastFull');
      return true;
    }
  } catch (_) { /* pre-boot / a shell without the seam: the click is a no-op */ }
  return false;
}

/**
 * Open the Gear Pack full widget — the route ONE place owns, exactly as
 * `_atfOpenForecastPanel` owns the Forecast one: shell seam first, then the
 * inspector adapter, and a click that changed nothing if neither answers.
 */
function _atfOpenGearPackPanel(opener) {
  try {
    if (typeof window === 'undefined') return false;
    // The Active Trip's OWN gear surface: the full-screen gear checklist
    // (`atRoutePanelToSideInspector('gear-checklist')` is the router behind the
    // rail tab, the stepper chip and the Edit Pack button, and it is what opens
    // `gearPackOpenEditModal`). That is the panel this button promises — the
    // CHECKLIST — so it goes through the router rather than reaching for the
    // modal or the widget registry itself.
    //
    // `globalOpenWidgetFullPanel('GearPack')` stays as the FALLBACK for a shell
    // with no Active Trip router: the gear pack surface is a better answer than
    // a click that changed nothing, and both are the same subject.
    if (typeof window.atRoutePanelToSideInspector === 'function') {
      try {
        var routed = window.atRoutePanelToSideInspector('gear-checklist', opener ? { opener: opener } : {});
        if (routed !== false) return true;
      } catch (_) { /* fall through */ }
    }
    if (typeof window.globalOpenWidgetFullPanel === 'function') {
      try { if (window.globalOpenWidgetFullPanel('GearPack')) return true; } catch (_) { /* fall through */ }
    }
    var insp = window.globalRightInspector;
    if (insp && typeof insp.mountPanel === 'function' && typeof window.mountGearPackFull === 'function') {
      if (typeof insp.getPanel !== 'function' || !insp.getPanel('GearPackFull')) {
        insp.registerPanel('GearPackFull', {
          mount: function (slot, props) { window.mountGearPackFull(slot, props || {}); },
          unmount: function (slot) { if (typeof window.unmountGearPackFull === 'function') window.unmountGearPackFull(slot); }
        });
      }
      insp.mountPanel('GearPackFull');
      return true;
    }
  } catch (_) { /* pre-boot / a shell without the seam: the click is a no-op */ }
  return false;
}

function _atfConditionsCardHtml(draft, wData, state, briefDayIdx) {
  // The Live Conditions card was removed from the Active Trip full widget
  // (user request). The helper stays because the pane calls it and the day
  // pills / refresh seams are pinned to it, but it prints nothing.
  return '';
}

// Pre-flight launch gate (user request 2026-09): the panel's START TRIP
// mirrors the AT hero — unacknowledged serious hazards open the canonical
// review dialog, an unsatisfied weather step opens the confirm flow, and
// only then does deployment run. Falls back to a direct deploy when the AT
// seams are absent (non-AT contexts / early boot).
function _atfDeployOrReview() {
  var _seamsOk = true;
  try {
    if (typeof window !== 'undefined' && typeof window.atHazardsNeedAcknowledgement === 'function' && window.atHazardsNeedAcknowledgement()) {
      if (typeof window.atReviewHazards === 'function') { window.atReviewHazards(); return; }
    }
    if (typeof window !== 'undefined' && typeof window.atWeatherStepSatisfied === 'function' && !window.atWeatherStepSatisfied()) {
      if (typeof window.globalConfirmWeather === 'function') { window.globalConfirmWeather(); return; }
    }
  } catch (_) {
    // A thrown exception from a prerequisite check is a bug, not "seam unavailable".
    // Log it and block deploy so a broken hazard check can't silently let a trip deploy.
    _seamsOk = false;
    try {
      if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
        window.globalShowToast(_t('widget.activeTrip.deploy.prereqUnavailable', '⚠️ Deploy prerequisites unavailable — try again.'), 'error');
      }
    } catch (_) {}
    return;
  }
  if (typeof window !== 'undefined' && typeof window.globalDeployMission === 'function') {
    window.globalDeployMission();
  } else {
    try {
      if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
        window.globalShowToast(_t('widget.activeTrip.deploy.unavailable', '⚠️ Deploy unavailable — try again.'), 'error');
      }
    } catch (_) {}
  }
}

// Compact Focus-card conditions strip (2026-09 audit pass): one glanceable
// line under the status strip — now temp + feels, start-day hi/lo, wind,
// rain — plus a hazard count chip and a Review button when serious hazards
// are unacknowledged. Same real seams as the full card.
// FINISH TRIP on a LIVE trip means what the AT canvas's own finish CTA means:
// complete the trip and open the wrap. The footer button used to open the
// summary panel instead, leaving the trip live — a FINISH TRIP press that
// finished nothing (user report 2026-11: "this button should trigger exactly
// the same as #at-finish-trip-cta"). It CLICKS that control rather than
// re-implementing its flow, so the two entry points can never diverge; the
// seams below are only the fallbacks for a canvas that is not mounted.
function _atfFinishTrip() {
  try {
    var cta = (typeof document !== 'undefined' && document && typeof document.getElementById === 'function')
      ? document.getElementById('at-finish-trip-cta') : null;
    if (cta && typeof cta.click === 'function') { cta.click(); return; }
  } catch (_) {}
  try {
    if (typeof window !== 'undefined') {
      if (typeof window.atCompleteActiveTrip === 'function') { window.atCompleteActiveTrip(); return; }
      if (typeof window.globalFinishMission === 'function') { window.globalFinishMission(); return; }
      if (typeof window.globalShowPanel === 'function') { window.globalShowPanel('summary'); }
    }
  } catch (_) {}
}

function _atfConditionsCompactHtml(draft, wData, state) {
  try {
    // Same defect as the full card, same fix: a payload that never arrived is a
    // STATE, not an absence. `return ''` made this strip vanish silently instead
    // of saying it has nothing.
    if (!wData || typeof wData !== 'object') {
      var atfCompactLoading = (typeof window !== 'undefined' && window.__tdForecastFetched === false);
      return '<div class="atf-cond-compact atf-cond-empty"><span class="atf-cond-empty-msg">'
        + _esc(_t(
          atfCompactLoading ? 'widget.activeTrip.conditions.loading' : 'widget.activeTrip.conditions.unavailable',
          atfCompactLoading ? 'Fetching conditions for this trip…' : 'Conditions are not available for this trip right now.'
        ))
        + '</span></div>';
    }
    var cur = (wData.current && typeof wData.current === 'object') ? wData.current : null;
    var days = Array.isArray(wData.days) ? wData.days : [];
    var startDay = _atfForecastStartDay(days, draft);
    var hasCur = !!(cur && typeof cur.temp === 'number');
    if (!hasCur && !startDay) return '';
    var temp = hasCur ? _atfCondNum(cur.temp) : null;
    var feel = _atfCondNum(cur && cur.feel);
    var hi = _atfCondNum(startDay && startDay.actualHigh);
    var lo = _atfCondNum(startDay && startDay.actualLow);
    var wind = _atfCondNum(cur && cur.wind);
    var rain = _atfCondNum(cur && cur.rain);
    var chips = '';
    if (hi != null || lo != null) {
      chips += '<span class="atf-cc-chip">' + (hi != null ? hi + '°' : '—') + ' / ' + (lo != null ? lo + '°' : '—') + '</span>';
    }
    if (wind != null) chips += '<span class="atf-cc-chip">💨 ' + wind + ' km/h</span>';
    if (rain != null) chips += '<span class="atf-cc-chip">🌧️ ' + rain + '%</span>';
    var review = '';
    if (state !== 'active') {
      var advisories = _atfWeatherAdvisories();
      var hasHigh = false;
      for (var ai = 0; ai < advisories.length; ai++) {
        if (advisories[ai].severity === 'high') { hasHigh = true; break; }
      }
      var needAck = false;
      try {
        needAck = (typeof window !== 'undefined' && typeof window.atHazardsNeedAcknowledgement === 'function' && !!window.atHazardsNeedAcknowledgement());
      } catch (_) { needAck = false; }
      if (advisories.length) {
        var _hazLbl = advisories.length > 1 ? _t('widget.activeTrip.conditions.hazardPlural', 'hazards') : _t('widget.activeTrip.conditions.hazardSingular', 'hazard');
        review = '<span class="atf-cc-haz ' + (hasHigh ? 'red' : 'yellow') + '">⚠ ' + advisories.length + ' ' + _esc(_hazLbl) + '</span>';
        if (needAck) review += '<button type="button" class="atf-cc-review" title="' + _esc(_t('widget.activeTrip.conditions.reviewTitle', 'Review serious hazards')) + '">' + _esc(String(_t('widget.activeTrip.conditions.review', 'Review serious hazards')).replace(/^[^\p{L}\p{N}]+/u, '').trim() || 'Review') + '</button>';
      }
    }
    if (temp == null && feel == null && !chips && !review) return '';
    return '<div class="atf-cond-compact">'
      + (temp != null ? '<span class="atf-cc-temp">' + temp + '°</span>' : '')
      + (feel != null ? '<span class="atf-cc-chip">' + _esc(_t('widget.activeTrip.conditions.feels', 'Feels')) + ' ' + feel + '°</span>' : '')
      + chips + review + '</div>';
  } catch (_) { return ''; }
}

// ── Trip Dialer companion card ─────────────────────────────────────────────
// The Active Trip inspector is the Trip Dialer's companion surface, so its
// briefing column renders the SAME canonical card the Briefing side panel
// renders (window.TripDialerCompanionCard, loaded by the shell from
// src/components/TripDialerCompanionCard.mjs) — one readiness model (route /
// weather / gear / pitch / SOS pillars + top blocker + departs · crew · gear
// telemetry) instead of a second, drifting one. Gated on the Trip Dialer
// plugin (the card of a disabled surface is a dead card) and silently absent
// when the bridge isn't loaded, so the card is additive and never empty.
// `onTrail` — the Active Trip's live facts as DATA (running clock, planned
// return, the check-in label, whether the route tab is on). The card owns the
// layout, so it renders those facts in its own body and drops whatever it
// already states; the host's standalone strip only ships when no card renders.
function _companionCardHtml(draft, state, wData, onTrail) {
  try {
    if (!draft || !_pluginEnabled('tripDialer')) return '';
    var renderer = (typeof window !== 'undefined') && window.TripDialerCompanionCard;
    if (!renderer || typeof renderer.render !== 'function') return '';
    var params;
    if (typeof renderer.collect === 'function') {
      params = renderer.collect(draft, {
        state: state,
        isPluginEnabled: _pluginEnabled,
        weatherData: wData || null,
        hazardsNeedAck: (typeof window.atHazardsNeedAcknowledgement === 'function')
          ? !!window.atHazardsNeedAcknowledgement() : undefined,
        // Same two canonical rules the briefing card reads, so the card can
        // never claim 100% Ready while this view is still holding an
        // unconfirmed forecast or pack (user report 2026-09).
        weatherNeedsReview: (typeof window.atWeatherStepSatisfied === 'function')
          ? !window.atWeatherStepSatisfied() : undefined,
        gearNeedsConfirm: (typeof window.atGearPackPending === 'function')
          ? !!window.atGearPackPending() : undefined
      });
    } else {
      // Pre-collector bridge (older shell): still render, with the widget's
      // own gear pack numbers instead of the checklist model.
      var gp = _getGearPackChecklist();
      params = {
        draft: draft,
        phase: state === 'active' ? 'active' : (state === 'complete' ? 'wrap' : 'prep'),
        gear: { packed: gp.packedCount || 0, total: gp.total || 0 },
        env: { isPluginEnabled: _pluginEnabled, weatherData: wData || null }
      };
    }
    try {
      if (onTrail && typeof onTrail === 'object') params.onTrail = onTrail;
    } catch (_) {}
    return renderer.render(params);
  } catch (_) { return ''; }
}

// Wire the companion card inside the Active Trip body: the ▾/▸ toggle
// collapses it (same behaviour + persistence pattern as the Briefing card) and
// tapping the card opens the Trip Dialer full panel — never an interactive-
// looking card that does nothing.
function _wireCompanionCard(slotEl) {
  try {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var host = slotEl.querySelector('.atf-companion-host');
    var card = host && host.querySelector ? host.querySelector('[data-trip-dialer-companion="1"]') : null;
    if (!card) return;
    var toggle = card.querySelector ? card.querySelector('.br-card-toggle') : null;
    if (toggle && typeof toggle.addEventListener === 'function') {
      var apply = function (expanded) {
        if (typeof toggle.setAttribute === 'function') toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
        toggle.textContent = expanded ? '▾' : '▸';
        var children = card.children;
        for (var i = 0; i < children.length; i++) {
          var cl = children[i].classList;
          if (cl && (cl.contains('br-card-head') || cl.contains('br-card-sep'))) continue;
          children[i].style.display = expanded ? '' : 'none';
        }
      };
      var expanded = true;
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          expanded = window.localStorage.getItem('td_atf_companion_expanded') !== '0';
        }
      } catch (_) {}
      apply(expanded);
      toggle.addEventListener('click', function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        expanded = !expanded;
        try {
          if (typeof window !== 'undefined' && window.localStorage) {
            window.localStorage.setItem('td_atf_companion_expanded', expanded ? '1' : '0');
          }
        } catch (_) {}
        apply(expanded);
      });
    }
    var activate = function (ev) {
      if (ev && ev.target && ev.target.closest && ev.target.closest('.br-card-toggle')) return;
      // The door to the itinerary is its own control: one press, one action.
      if (ev && ev.target && ev.target.closest && ev.target.closest('[data-jump-tab]')) return;
      // The check-in press advances the trip through the route tab's CANONICAL
      // handler (one action, two surfaces) and then re-renders the card from
      // fresh state, because the card is the surface that states progress.
      var checkinEl = (ev && ev.target && ev.target.closest)
        ? ev.target.closest('[data-br-checkin]') : null;
      if (checkinEl) {
        if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        try {
          var routeBtn = slotEl.querySelector ? slotEl.querySelector('#atf-route-checkin') : null;
          if (routeBtn && typeof routeBtn.click === 'function') routeBtn.click();
          // The route tab's own button is not mounted on every surface (a
          // collapsed tab, a different AT section). The card's check-in then
          // runs through the ONE resolver both hosts share — the same store
          // write, never a dead press (user report 2026-12-06).
          else if (window.TripDialerCompanionCard && typeof window.TripDialerCompanionCard.runCheckin === 'function') {
            window.TripDialerCompanionCard.runCheckin();
          }
        } catch (_) { /* best-effort — never break the card */ }
        try {
          if (typeof slotEl.__atfCompanionRefresh === 'function') slotEl.__atfCompanionRefresh();
        } catch (_) {}
        return;
      }
      // The host renders its status controls INSIDE this card (All Stops, Open
      // map). They are real buttons with their own handlers, so the card's own
      // activation must not also fire — one press, one action.
      if (ev && ev.target && ev.target.closest
          && ev.target.closest('[data-jump-tab], [data-atf-open-map], .atf-status-doors button')) return;
      if (ev && ev.type === 'keydown' && ev.key !== 'Enter' && ev.key !== ' ') return;
      // An ON-TRAIL control (Weather / Water / SOS) wins over the card's own
      // activation, for the same nesting reason as the blocker below: each is a
      // real <button> inside this role="button" card. One resolver, shared with
      // the Briefing host (TripDialerCompanionCard.runTrailAction).
      var trailActionEl = ev && ev.target && ev.target.closest
        ? ev.target.closest('[data-br-trail-action]')
        : null;
      if (trailActionEl) {
        if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        try {
          if (window.TripDialerCompanionCard
              && typeof window.TripDialerCompanionCard.runTrailAction === 'function') {
            window.TripDialerCompanionCard.runTrailAction(trailActionEl.getAttribute('data-br-trail-action'));
          }
        } catch (_) { /* never break the card */ }
        return;
      }
      // A blocker's own action wins, and the card's activation does NOT also run.
      // The blocker is a real <button> NESTED inside this role="button" card, so
      // without this the activation below opened the Trip Dialer on top of the
      // editor the blocker promised — a control that opens something other than
      // what it names. One resolver, shared with the Briefing host.
      var blockerActionEl = ev && ev.target && ev.target.closest
        ? ev.target.closest('[data-br-blocker-action]')
        : null;
      if (blockerActionEl) {
        if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        try {
          if (window.TripDialerCompanionCard
              && typeof window.TripDialerCompanionCard.runBlockerAction === 'function') {
            window.TripDialerCompanionCard.runBlockerAction(blockerActionEl.getAttribute('data-br-blocker-action'));
          }
        } catch (_) { /* never break the card */ }
        return;
      }
      if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
      try {
        // On the trail the opener REFUSES this panel (user request 2026-12-06:
        // "never show the trip dialer right panel if we are in the active trip") —
        // the card is already sitting on the Active Trip view, so a sheet copy
        // beside it stated the same trip twice. This card's own controls
        // (check-in, doors, trail actions, blocker) are handled above and still
        // work; a press on its dead area is a no-op by design.
        if (typeof window.globalOpenWidgetFullPanel === 'function') window.globalOpenWidgetFullPanel('TripDialer');
        else if (typeof window.globalShowPanel === 'function') window.globalShowPanel('activetrip');
      } catch (_) { /* nav is best-effort — never break the panel */ }
    };
    if (typeof card.addEventListener === 'function') {
      card.addEventListener('click', activate);
      card.addEventListener('keydown', activate);
    }
  } catch (_) { /* best-effort */ }
}

// Canonical ▾/▸ collapse for the Active-Trip summary cards (Trip Status,
// Conditions). Same .br-card-toggle contract the Briefing companion card
// uses: hides every card child except the head and persists the state under a
// per-card key (missing key = expanded).
// The collapse logic is NOT here. `_wireAtfCardToggle` was a near-verbatim
// copy of the Briefing panel's own wirer, differing only in which head class it
// spared — and a second copy of this is exactly what every new card surface
// ends up writing. Both now delegate to the one owner, js/card-toggle.mjs.
// Do not re-inline it; import `wireCardToggle` instead.
function _wireAtfCardToggle(slotEl, cardSel, key) {
  wireCardToggle(slotEl, {
    card: cardSel,
    key: key,
    keep: '.atf-card-head, .br-card-sep'
  });
}

/**
 * The Conditions card's INNER disclosure (user request: the metric grid, the
 * sun chips and the hourly strip should collapse). Those three are the card's
 * detail; the now reading and the day pills above them are its answer.
 *
 * It is the same ▾/▸ vocabulary and the same missing-key-means-expanded rule
 * as the card control above, one level down — not a second collapse pattern.
 *
 * The state is a CLASS on the card and never an inline `display`, and that is
 * load-bearing: `_wireAtfCardToggle` writes `style.display` on EVERY direct
 * child of the card, so an inline hide here would be cleared the moment the
 * card itself was re-expanded — the grid back on screen while this control
 * still read "collapsed". One owner per hide.
 */
var ATF_COND_DETAIL_KEY = 'td_atf_cond_details_expanded';

function _wireAtfCondDetail(slotEl) {
  try {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var card = slotEl.querySelector('[data-atf-card="conditions"]');
    if (!card || typeof card.querySelector !== 'function') return;
    var btn = card.querySelector('.atf-cond-more');
    if (!btn) return;
    // COLLAPSED BY DEFAULT (user request). The detail is a SECOND, inner level
    // under the card: the readings a user came for are the metric grid, sun row
    // and hourly strip, and the region also carries the "Conditions detail"
    // caption row. Opening the card used to open the detail with it, so the card
    // arrived already tall. The STORED value still wins in both directions — the
    // key and its persistence are unchanged, only the answer for "no key yet"
    // flips from expanded to collapsed. The markup ships `aria-expanded="false"`
    // and a ▸ chevron to match, so the pre-hydration paint agrees with it.
    var expanded = false;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var stored = window.localStorage.getItem(ATF_COND_DETAIL_KEY);
        if (stored !== null) expanded = stored !== '0';
      }
    } catch (_) {}
    var apply = function (exp) {
      if (typeof btn.setAttribute === 'function') btn.setAttribute('aria-expanded', exp ? 'true' : 'false');
      var chev = (typeof btn.querySelector === 'function') ? btn.querySelector('.atf-cond-more-chev') : null;
      if (chev) chev.textContent = exp ? '▾' : '▸';
      if (card.classList && typeof card.classList.toggle === 'function') {
        card.classList.toggle('atf-cond-detail-collapsed', !exp);
      }
    };
    apply(expanded);
    if (typeof btn.addEventListener === 'function') {
      btn.addEventListener('click', function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        expanded = !expanded;
        try {
          if (typeof window !== 'undefined' && window.localStorage) {
            window.localStorage.setItem(ATF_COND_DETAIL_KEY, expanded ? '1' : '0');
          }
        } catch (_) { /* storage unavailable — state still applies in-memory */ }
        apply(expanded);
      });
    }
  } catch (_) { /* best-effort — a stub slot without a DOM never breaks the panel */ }
}

/**
 * Wire the Conditions card head's two tools: ↻ (refetch this trip's forecast
 * from the internet) and the forecast chart (open the Forecast full widget in
 * the right panel).
 *
 * ONE wiring pass for the head, not one per control: both buttons are re-drawn
 * by the same re-renders, so a second function would need the same three call
 * sites kept in step — and the next control added to this head would need a
 * fourth. The refresh half:
 *
 * It calls the SHARED fetch (`tdFetchRealForecast`) with forceRefresh=true, which
 * is the whole point: that seam throttles a repeat fetch for the same place
 * unless forced, so a refresh that did not force would answer from the previous
 * payload (the reported "refresh served cache"). It then broadcasts
 * `weather:updated`, which the late-fill listener below already repaints
 * `[data-atf-cond-slot]` from — so the repaint is not re-implemented here.
 *
 * Wired on mount AND after that re-render (which replaces the slot's innerHTML),
 * for the same reason the day pills and the two collapse controls are: a fresh
 * set of buttons carries no listeners.
 *
 * A click always reports an outcome. `tdFetchRealForecast` records
 * `window.__tdForecastError` on a fetch that produced nothing and clears it when
 * an answer lands, so the busy state is released on every path and a failure
 * says so — this card has no error strip of its own to carry it.
 *
 * The open-forecast half has no state to report: it either opens the panel
 * (the shell seam answers) or does nothing, and it deliberately says nothing —
 * a toast for a panel that failed to open would be a second, worse copy of a
 * failure the user can see for themselves.
 */
function _wireAtfCondHeadTools(slotEl) {
  try {
    if (!slotEl || typeof slotEl.querySelectorAll !== 'function') return;
    if (!slotEl._atfFeelExplainDelegated && typeof slotEl.addEventListener === 'function') {
      slotEl._atfFeelExplainDelegated = true;
      var openFeelExplain = function (btn, ev) {
        if (!btn) return;
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
        try {
          var raw = btn.getAttribute ? (btn.getAttribute('data-atf-feel-explain') || '') : '';
          var data = raw ? JSON.parse(decodeURIComponent(raw)) : null;
          if (data && window.WeatherFeelDisplay && typeof window.WeatherFeelDisplay.showRealFeelExplanation === 'function') {
            window.WeatherFeelDisplay.showRealFeelExplanation(data);
          }
        } catch (_) { /* best-effort */ }
      };
      slotEl.addEventListener('click', function (ev) {
        var t = ev && (ev.target || ev.srcElement);
        var btn = t && t.closest ? t.closest('[data-atf-feel-explain]') : null;
        if (btn) openFeelExplain(btn, ev);
      });
      slotEl.addEventListener('keydown', function (ev) {
        if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
        var t = ev.target || ev.srcElement;
        var btn = t && t.closest ? t.closest('[data-atf-feel-explain]') : null;
        if (btn) openFeelExplain(btn, ev);
      });
    }
    var openBtns = slotEl.querySelectorAll('[data-atf-cond-open]') || [];
    for (var o = 0; o < openBtns.length; o++) {
      (function (btn) {
        if (!btn || typeof btn.addEventListener !== 'function') return;
        btn.addEventListener('click', function (ev) {
          // Nested inside a clickable card, like the refresh control: without
          // this the panel opens AND the card's own activation fires.
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          if (typeof ev.preventDefault === 'function') ev.preventDefault();
          _atfOpenForecastPanel();
        });
      })(openBtns[o]);
    }
    var btns = slotEl.querySelectorAll('[data-atf-cond-refresh]') || [];
    for (var i = 0; i < btns.length; i++) {
      (function (btn) {
        if (!btn || typeof btn.addEventListener !== 'function') return;
        btn.addEventListener('click', function (ev) {
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          if (typeof ev.preventDefault === 'function') ev.preventDefault();
          // Already fetching: a second press must not stack two round-trips.
          if (btn.getAttribute('data-busy') === '1') return;
          var st = null;
          try {
            if (typeof window !== 'undefined' && typeof window.tdGetState === 'function') st = window.tdGetState();
          } catch (_) { st = null; }
          if (!st) {
            try {
              var raw = window.localStorage.getItem((typeof window.tdDraftKey === 'function')
        ? window.tdDraftKey()
        : ((window.AT_DRAFT_KEY) || 'td_shell_designer_draft'));
              st = raw ? JSON.parse(raw) : null;
            } catch (_) { st = null; }
          }
          if (!st || typeof window.tdFetchRealForecast !== 'function') {
            if (typeof window.globalShowToast === 'function') {
              window.globalShowToast(_t('widget.activeTrip.conditions.refreshUnavailable', 'Conditions cannot be refreshed right now.'), 'warning');
            }
            return;
          }
          btn.setAttribute('data-busy', '1');
          btn.setAttribute('aria-busy', 'true');
          // ONE settle path, so the spinner cannot outlive the fetch that set
          // it: the fetch either publishes data or records __tdForecastError.
          var release = function () {
            btn.setAttribute('data-busy', '0');
            btn.removeAttribute('aria-busy');
            var err = (typeof window !== 'undefined') ? window.__tdForecastError : null;
            if (typeof window.globalShowToast === 'function') {
              if (err) {
                window.globalShowToast(_t('widget.activeTrip.conditions.refreshFailed', 'Could not refresh conditions. Showing the last readings.'), 'error');
              } else if (window.__tdForecastFetched) {
                window.globalShowToast(_t('widget.activeTrip.conditions.refreshed', 'Conditions updated.'), 'success');
              }
            }
          };
          var settle = function () {
            // The fetch settles asynchronously; give it a turn, then report.
            try { window.setTimeout(release, 0); } catch (_) { release(); }
          };
          try {
            window.tdFetchRealForecast(null, st, true);
          } catch (_) { release(); return; }
          settle();
        });
      })(btns[i]);
    }
  } catch (_) { /* best-effort — never break the panel */ }
}

function _wireAtfCardToggles(slotEl) {
  _wireAtfCardToggle(slotEl, '[data-atf-card="status"]', 'td_atf_status_card_expanded');
  // The Quick Log card takes the same toggle (user request). Its own key, so a
  // user who keeps the moments open and dismisses the summary cards gets back
  // exactly what they set, per card.
  _wireAtfCardToggle(slotEl, '[data-atf-card="quicklog"]', 'td_atf_quicklog_card_expanded');
}

/**
 * Wire the per-day pill row (All / D1 / D2 …) inside the Live Conditions card.
 *
 * Called on mount AND again after the late-weather re-render below: that pass
 * replaces `[data-atf-cond-slot]`'s innerHTML, so the row it just drew is a
 * fresh set of buttons with no listeners — the pills kept rendering with the
 * right active state and a click did nothing (user report: "this doesn't
 * work"). The card's collapse toggle is re-wired for exactly the same reason
 * and lives next to this call.
 */
function _wireAtfDayPills(slotEl, props) {
  try {
    if (!slotEl || typeof slotEl.querySelectorAll !== 'function') return;
    var pills = slotEl.querySelectorAll('[data-atf-bday]') || [];
    pills.forEach(function (pill) {
      if (!pill || typeof pill.addEventListener !== 'function') return;
      pill.addEventListener('click', function () {
        var val = pill.getAttribute ? pill.getAttribute('data-atf-bday') : null;
        // null = All: the Conditions card then reads the whole trip window.
        slotEl.__atfBriefDay = (val === 'all' || val == null) ? null : parseInt(val, 10);
        if (typeof mountActiveTripFull === 'function') {
          mountActiveTripFull(slotEl, props);
        }
      });
    });
  } catch (_) { /* best-effort — a stub slot without a DOM never breaks the panel */ }
}

/**
 * The applied route's located stops, in the ONE shape the map seams take.
 *
 * The map server owns normalization (`pointValidation`/`openReadOnlyLocationsMap`
 * skip anything unusable), but a route can carry named stops with NO coordinates
 * (a hand-typed itinerary), and the status card must not offer a map that would
 * come up empty — hence the filter here as well.
 */
// A GeoJSON routeFeature → the [{lat, lon}] shape `projectRouteSvg` takes.
// Coordinates are [lon, lat, (elev)] in GeoJSON order; a malformed vertex is
// skipped rather than projected as NaN. Empty when there is no LineString.
function _atfRouteGeometryPoints(feature) {
  var coords = (feature && feature.geometry && Array.isArray(feature.geometry.coordinates))
    ? feature.geometry.coordinates : null;
  if (!coords) return [];
  var pts = [];
  for (var i = 0; i < coords.length; i++) {
    var c = coords[i];
    if (!Array.isArray(c) || c.length < 2) continue;
    var lon = Number(c[0]), lat = Number(c[1]);
    if (!isFinite(lat) || !isFinite(lon)) continue;
    pts.push({ lat: lat, lon: lon });
  }
  return pts;
}

function _atfRouteMapPoints(route) {
  var pts = [];
  var wps = (route && Array.isArray(route.waypoints)) ? route.waypoints : [];
  for (var i = 0; i < wps.length; i++) {
    var w = wps[i];
    if (!w) continue;
    if (typeof w.lat !== 'number' || typeof w.lon !== 'number') continue;
    if (isNaN(w.lat) || isNaN(w.lon)) continue;
    // The record is PASSED THROUGH, not rebuilt: a hand-written
    // `{lat, lon, name, type}` literal silently drops the POI identity
    // (`pointType` / `customPointType` / `routing:false`), which is what the
    // viewer's Stops/POIs split reads — so the trip's tagged places arrived as
    // anonymous numbered stops and the POI tab came up empty (same loss the
    // shared `openReadOnlyLocationsMap` seam had; user report: "Map view - view
    // only, on the POI tab or mapview the pois are not shown").
    pts.push(Object.assign({}, w, {
      lat: w.lat,
      lon: w.lon,
      name: w.name || w.label || ('Stop ' + (i + 1)),
      // Route ROLES, so the viewer's markers read ⛳/🏁/📍 instead of three
      // anonymous pins (the map's role rule is imported, not re-derived). A
      // POI is exempted by the PANEL, which owns the rule — a tagged place at
      // either end of the array stays a POI.
      type: i === 0 ? 'origin' : (i === wps.length - 1 ? 'dest' : 'waypt')
    }));
  }
  return pts;
}

/**
 * The Route & Stops thumbnail (user request): the trip's shape as a STATIC
 * picture, and the door to the full map.
 *
 * Geometry is NOT computed here — `RouteUiHelpers.projectRouteSvg` owns the
 * lat/lon → SVG projection for every other route preview in the app (Trip Map
 * card, Saved Routes, Journal), so this picture cannot draw a different route
 * than the map it opens. Fewer than two located stops yields nothing: one point
 * is a dot, not a route, and an empty picture would still advertise a door to a
 * map that comes up empty.
 *
 * It carries `data-atf-open-map`, so the ONE opener (`_wireAtfOpenMap` →
 * `_openAtfTripMap`) serves this door too — no second map path, no second
 * destination.
 */

/**
 * Open the trip's route on the canonical map in VIEW-ONLY mode (user request),
 * in the FULL map panel (user request: it used to land in the right rail).
 *
 * The opener is ActiveTripView's `globalOpenActiveTripMap` — the same seam the
 * deployed rail's MAP tool and the Trip Dialer use. It owns the trip's route
 * record, geocodes its coordinate-less stops first, and mounts the MapPanel
 * view-only with `{ push: true, fullscreen: true }`, so Back returns to the
 * trip and the reader gets the viewer contract rather than the editor.
 *
 * The fallback (no Active Trip view mounted — a preview/export harness) uses
 * the seam Favourites and Discovery use, `openReadOnlyLocationsMap`, and asks it
 * for the same full panel; the route's ID rides along so the viewer's ⋮ menu can
 * offer its "Plan a trip" handoff — the map is where the user reads the route,
 * not where they edit it.
 */
function _openAtfTripMap(draft) {
  try {
    if (typeof window === 'undefined') return;
    var d = draft || {};
    if (typeof window.globalOpenActiveTripMap === 'function') {
      var hasRoute = false;
      try {
        var data = (typeof window.globalGetActiveTripRoute === 'function') ? window.globalGetActiveTripRoute() : null;
        hasRoute = !!(data && ((Array.isArray(data.waypoints) && data.waypoints.length) || data.routeId));
      } catch (_) { hasRoute = false; }
      if (hasRoute) { window.globalOpenActiveTripMap(); return; }
    }
    var pts = _atfRouteMapPoints(_getRoute());
    if (pts.length < 2) return;
    var opened = false;
    if (window.mapLeaflet && typeof window.mapLeaflet.openReadOnlyLocationsMap === 'function') {
      opened = !!window.mapLeaflet.openReadOnlyLocationsMap(pts, {
        routeId: d.routeId || null,
        routeName: d.routeName || d.name || '',
        transportMode: d.transportMode || '',
        // The FULL panel — the shell's documented pre-mount force-expand.
        fullscreen: true
      });
    }
    if (!opened && typeof window.globalShowToast === 'function') {
      window.globalShowToast(_t('widget.activeTrip.status.openMapFailed', 'Map unavailable right now — try again in a moment.'), 'error');
    }
  } catch (_) { /* the map is a read-only nicety — never break the panel */ }
}

/** Wire the status card's "Open full map" button (one control, both panes). */
function _wireAtfOpenMap(slotEl, draft) {
  try {
    if (!slotEl || typeof slotEl.querySelectorAll !== 'function') return;
    var btns = slotEl.querySelectorAll('[data-atf-open-map]');
    if (!btns || !btns.length) return;
    btns.forEach(function (btn) {
      if (!btn || btn.getAttribute('data-atf-open-map-wired') !== null) return;
      btn.setAttribute('data-atf-open-map-wired', '');
      btn.addEventListener('click', function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        _openAtfTripMap(draft);
      });
    });
  } catch (_) { /* best-effort */ }
}

// ── Emergency SOS (user request) ────────────────────────────────────
// The footer SOS button reads the profile's emergency contact (same
// td_user_profile source as atHydrateHeroSos on the hero) and shows it —
// or a warning + setup shortcut when unset. The shortcut opens the
// Emergency Contact setup directly (the User Profile panel mounts with
// section:'emergency', which auto-opens the name/phone subpanel).
function _readEmergencyContact() {
var name = '';
var phone = '';
try {
  if (typeof window !== 'undefined' && window.localStorage) {
    var raw = window.localStorage.getItem('td_user_profile');
    if (raw) {
      var parsed = JSON.parse(raw) || {};
      name = String(parsed.emergencyName || '').trim();
      phone = String(parsed.emergencyPhone || '').trim();
    }
  }
} catch (_) {}
return { name: name, phone: phone };
}

function _openEmergencySetup() {
try {
  if (typeof window !== 'undefined' && window.globalRightInspector &&
      typeof window.globalRightInspector.mountPanel === 'function') {
    if (window.globalRightInspector.mountPanel('profile', { section: 'emergency' })) return;
  }
} catch (_) {}
if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
  window.globalShowToast(_t('widget.activeTrip.sos.setupUnavailable', '⚠️ Emergency setup unavailable — open User Profile → Emergency Contact.'), 'error');
}
}

// PR-TF.8 raw-coordinates wiring for the SOS dialog. Called from the
// gconfirm dialog's `onOpen(overlayEl)` hook once the card is in the DOM.
// Attaches the "Get my coordinates" (geolocation → DD/DMS/UTM/MGRS/altitude)
// and "Copy coordinates" handlers. All user-derived text is written via
// textContent (an output boundary), never interpolated into markup.
function _wireSosCoords(overlayEl) {
if (!overlayEl || typeof overlayEl.querySelector !== 'function') return;
var copyBtn = overlayEl.querySelector('#atf-sos-copy');
var C = (typeof window !== 'undefined' && window.CoordFormatter) || null;

function showToast(msg, type) {
  if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
    window.globalShowToast(msg, type || 'error');
  }
}

// Auto-fetch coordinates on dialog open — the "Get my coordinates" button
// was removed; geolocation runs immediately so the user sees DD/DMS/UTM/MGRS
// without an extra tap.
function _applyFix(fix) {
  try {
    if (!C || !fix) return;
    var b = C.bundle(fix.lat, fix.lon, {
      altitudeM: (typeof fix.altitudeM === 'number' && isFinite(fix.altitudeM)) ? fix.altitudeM : undefined
    });
    var dd = overlayEl.querySelector('[data-sos-dd]');
    var dms = overlayEl.querySelector('[data-sos-dms]');
    var utm = overlayEl.querySelector('[data-sos-utm]');
    var mgrs = overlayEl.querySelector('[data-sos-mgrs]');
    var alt = overlayEl.querySelector('[data-sos-alt]');
    if (dd) dd.textContent = b.dd;
    if (dms) dms.textContent = b.dms;
    if (utm) utm.textContent = (b.utm && b.utm.label) || '—';
    if (mgrs) mgrs.textContent = b.mgrs;
    if (alt) alt.textContent = b.altitude || '—';
  } catch (_) {}
}
function _fetchCoords() {
  var gpsApi = (typeof window !== 'undefined') ? window.TripDialedGps : null;
  if (gpsApi && typeof gpsApi.getFix === 'function') {
    gpsApi.getFix({ timeout: 12000 }).then(_applyFix).catch(function () {
      showToast(_t('widget.activeTrip.sos.unavailable', '⚠️ Location unavailable — enable location access and try again.'), 'error');
    });
    return;
  }
  if (typeof navigator === 'undefined' || !navigator.geolocation ||
      typeof navigator.geolocation.getCurrentPosition !== 'function') {
    return;
  }
  navigator.geolocation.getCurrentPosition(function (pos) {
    var coords = pos && pos.coords ? pos.coords : {};
    _applyFix({ lat: coords.latitude, lon: coords.longitude, altitudeM: coords.altitude });
  }, function () {
    showToast(_t('widget.activeTrip.sos.unavailable', '⚠️ Location unavailable — enable location access and try again.'), 'error');
  }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
}
_fetchCoords();

if (copyBtn) {
  var altLabel = _t('widget.activeTrip.sos.altitude', 'Altitude');
  copyBtn.addEventListener('click', function () {
    function read(sel, label) {
      var el = overlayEl.querySelector(sel);
      var v = el ? el.textContent : '';
      return (v && v !== '—') ? (label + ': ' + v) : null;
    }
    var parts = [
      read('[data-sos-dd]', 'DD'),
      read('[data-sos-dms]', 'DMS'),
      read('[data-sos-utm]', 'UTM'),
      read('[data-sos-mgrs]', 'MGRS'),
      read('[data-sos-alt]', altLabel)
    ].filter(Boolean);
    if (!parts.length) {
      showToast(_t('widget.activeTrip.sos.noCoords', 'Get your location first, then copy.'), 'error');
      return;
    }
    var text = parts.join('\n');
    var onCopied = function () { showToast(_t('widget.activeTrip.sos.copied', 'Coordinates copied'), 'success'); };
    var fallback = function () {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        onCopied();
      } catch (_) {
        showToast(_t('widget.activeTrip.sos.unavailable', '⚠️ Location unavailable — enable location access and try again.'), 'error');
      }
    };
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(text).then(onCopied, fallback);
      } else {
        fallback();
      }
    } catch (_) { fallback(); }
  });
}
}

// Emergency SOS action — shared with the Active Trip hero chip (user
// request): the hero's `sos-chip` triggers the exact same dialog/flow as
// this footer button. Exposed on window as runEmergencySosAction so the
// classic include-pipeline hero (ActiveTripView.mjs) can trigger it.
// The safety card IS the SOS dialog (user request 2026-11: "merge the safety
// card functionality with the emergency SOS and keep the emergency SOS and
// discard the safety card one"). One entry point, one artefact: the rows the
// separate sheet listed (trip, last check-in, planned return, progress) sit in
// the dialog above the contact, and the copy action hands over the whole
// message. The contact has its own row with a dial link below; coordinates
// have their four-format block when CoordFormatter is present.
function _atfSosCardRows(card) {
  var out = '';
  try {
    var lines = (card && Array.isArray(card.lines)) ? card.lines : [];
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (!line || !line.value) continue;
      if (line.key === 'contact') continue;
      if (String(line.key || '').indexOf('coordinates') === 0) continue;
      out += '<div class="atf-sos-line"><span class="atf-sos-label">' + _esc(line.label) + '</span>'
        + '<span class="atf-sos-value">' + _esc(line.value) + '</span></div>';
    }
  } catch (_) { out = ''; }
  return out;
}

function _wireSosCopyCard(overlayEl, card) {
  try {
    if (!overlayEl || typeof overlayEl.querySelector !== 'function') return;
    var btn = overlayEl.querySelector('#atf-sos-copy-card');
    if (!btn || typeof btn.addEventListener !== 'function') return;
    btn.addEventListener('click', function () {
      copyHelpText((card && card.smsText) || '', {
        onCopied: function (ok) {
          if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
            window.globalShowToast(
              ok ? _t('widget.activeTrip.sos.cardCopied', '✓ Safety card copied')
                : _t('widget.activeTrip.sos.cardCopyFailed', 'Could not copy the safety card'),
              ok ? 'success' : 'error');
          }
        }
      });
    });
  } catch (_) { /* the dialog must never fail to open over this */ }
}

var _runSosAction = function () {
  var contact = _readEmergencyContact();
  var safety = null;
  try { safety = _atHelpCard(); } catch (_) { safety = null; }
  var safetyRows = _atfSosCardRows(safety);
  var copyCardBtn = '<div class="atf-sos-copyrow"><button type="button" class="atf-sos-mini" id="atf-sos-copy-card">'
    + '<span class="atf-sos-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgCopy || '📋') + '</span> '
    + _esc(_t('widget.activeTrip.sos.copyCard', 'Copy safety card')) + '</button></div>';
  var safetyBlock = safetyRows ? ('<div class="atf-sos-body atf-sos-safety">' + safetyRows + '</div>') : '';
  var showDialog = (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function')
    ? window.globalShowConfirmDialogV2 : null;
  if (!showDialog) {
    if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
      if (contact.name || contact.phone) {
        window.globalShowToast(_t('widget.activeTrip.sos.contactToast', '🚨 {contact}').replace('{contact}', (contact.name || '') + (contact.phone ? ' · ' + contact.phone : '')), 'success');
      } else {
        window.globalShowToast(_t('widget.activeTrip.sos.noContactToast', '🚨 No emergency contact set — add one in your profile.'), 'error');
      }
    }
    return;
  }
  if (contact.name || contact.phone) {
    // Phone → sanitized tel: href (digits + leading + only).
    var telHref = 'tel:' + String(contact.phone).replace(/[^+\d]/g, '');
    var hasCoords = (typeof window !== 'undefined' && typeof window.CoordFormatter === 'object' && window.CoordFormatter && typeof window.CoordFormatter.bundle === 'function');
    if (hasCoords) {
      var quickCallHtml = '<div class="atf-sos-quick">'
        + '<span class="atf-sos-quick-lbl">' + _esc(_t('widget.activeTrip.sos.emergencyNumbers', 'Emergency numbers')) + '</span>'
        + '<a href="tel:112" aria-label="112">112</a>'
        + '<a href="tel:911" aria-label="911">911</a>'
        + '</div>';
      var coordsHtml = hasCoords ? ('<div class="atf-sos-coords">'
        + '<div class="atf-sos-coords-hdr">'
        + '<span class="atf-sos-coords-title">' + _esc(_t('widget.activeTrip.sos.rawCoords', 'Raw coordinates')) + '</span>'
        + '<span class="atf-sos-cta-row">'
        + '<button type="button" class="atf-sos-mini" id="atf-sos-copy">'
          + '<span class="atf-sos-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgCopy || '📋') + '</span> '
          + _esc(_t('widget.activeTrip.sos.copy', 'Copy')) + '</button>'
        + '</span>'
        + '</div>'
        + '<div class="atf-sos-grid">'
        + '<div class="atf-sos-box"><div class="atf-sos-box-lbl">DD</div><div class="atf-sos-box-val" data-sos-dd>—</div></div>'
        + '<div class="atf-sos-box"><div class="atf-sos-box-lbl">DMS</div><div class="atf-sos-box-val" data-sos-dms>—</div></div>'
        + '<div class="atf-sos-box"><div class="atf-sos-box-lbl">UTM</div><div class="atf-sos-box-val" data-sos-utm>—</div></div>'
        + '<div class="atf-sos-box"><div class="atf-sos-box-lbl">MGRS</div><div class="atf-sos-box-val" data-sos-mgrs>—</div></div>'
        + '</div>'
        + '<div class="atf-sos-alt"><span>' + _esc(_t('widget.activeTrip.sos.altitude', 'Altitude')) + '</span> <b data-sos-alt>—</b></div>'
        + '</div>') : '';
      var detailsHtml = '<details class="atf-sos-details">'
        + '<summary>' + _esc(_t('widget.activeTrip.sos.moreDetails', 'Coordinates & safety details')) + '</summary>'
        + '<div class="atf-sos-details-body">'
        + coordsHtml
        + '<div class="atf-sos-protocol"><b>' + _esc(_t('widget.activeTrip.sos.protocol', 'SOS protocol')) + ':</b> ' + _esc(_t('widget.activeTrip.sos.protocolBody', 'Whistle: 3 blasts every 30 s. Flash: 6 flashes every 60 s. Stay put unless in immediate danger; conserve phone battery.')) + '</div>'
        + safetyBlock
        + copyCardBtn
        + '</div></details>';
      var messageHtml2 = '<div class="atf-sos-body">'
        + quickCallHtml
        + '<div class="atf-sos-line"><span class="atf-sos-label">' + _t('widget.activeTrip.sos.contact', 'Contact') + '</span><span class="atf-sos-value">' + _esc(contact.name || '—') + '</span></div>'
        + '<div class="atf-sos-line"><span class="atf-sos-label">' + _t('widget.activeTrip.sos.phone', 'Phone') + '</span>'
        + (telHref
          ? '<a class="atf-sos-call" href="' + _esc(telHref) + '" rel="noopener noreferrer">' + _esc(contact.phone || '—') + '</a>'
          : '<span class="atf-sos-value">' + _esc(contact.phone || '—') + '</span>')
        + '</div>'
        + detailsHtml
        + '</div>';
      showDialog({
        title: _t('widget.activeTrip.sos.title', '🚨 Emergency SOS'),
        messageHtml: messageHtml2,
        confirmLabel: _t('widget.activeTrip.sos.edit', '✏️ Edit contact'),
        cancelLabel: _t('widget.activeTrip.sos.close', 'Close'),
        type: 'danger',
        onConfirm: _openEmergencySetup,
        onOpen: function (overlayEl) {
          _wireSosCoords(overlayEl);
          _wireSosCopyCard(overlayEl, safety);
        }
      });
    } else {
      showDialog({
        title: _t('widget.activeTrip.sos.noContactTitle', '🚨 No emergency contact set'),
        messageHtml: '<div class="atf-sos-warn"><span aria-hidden="true">⚠️</span><span>' + _t('widget.activeTrip.sos.noContactBody', 'No emergency contact is configured yet — add a name and phone so your trip card can show who to call in an emergency.') + '<br><span>' + _t('widget.activeTrip.sos.emergencyCall', 'In an emergency, call') + ' <a href="tel:112" class="atf-sos-tel">112</a> / <a href="tel:911" class="atf-sos-tel">911</a>.</span></span></div>',
        confirmLabel: _t('widget.activeTrip.sos.setupNow', 'Set up now'),
        cancelLabel: _t('widget.activeTrip.sos.close', 'Close'),
        type: 'warning',
        onConfirm: _openEmergencySetup
      });
    }
  }
};

// "I have a problem" — the Travel Helper triage flow, reached from this
// panel's footer (user request 2026-10-17: the Travel Helper card now starts
// hidden on the Active Trip canvas, so its two actions move onto the panel that
// is already open on the live steps).
//
// ONE OWNER: `TravelHelperPanel.runAction('triage')` holds the questionnaire
// state and renders it on the sheet's next mount, so this footer asks for the
// flow and then reveals the sheet — exactly what the Travel Helper card's own
// triage button does. A questionnaire copied into this widget would be the
// second place the questions could disagree with each other.
//
// `runAction('triage')` returns false when the catalogue has not loaded (an
// empty questionnaire is a dead end); the sheet still opens, because its advice
// list and its own empty state are real answers, and the reader is never left
// with a button that did nothing.
var _runTriageAction = function () {
  var opened = false;
  try {
    var panel = (typeof window !== 'undefined' && window.TravelHelperPanel) || null;
    if (panel && typeof panel.runAction === 'function') opened = panel.runAction('triage') === true;
  } catch (_) { opened = false; }

  var mounted = false;
  try {
    if (typeof window !== 'undefined' && window.globalRightInspector &&
        typeof window.globalRightInspector.mountPanel === 'function') {
      window.globalRightInspector.mountPanel('travelHelper');
      mounted = true;
    } else if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
      window.globalShowPanel('travelHelper');
      mounted = true;
    }
  } catch (_) { /* the inspector reports its own failures */ }

  // Nothing to show and no sheet opened is the one state that would read as a
  // dead button — say so instead of failing silently.
  if (!mounted && typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
    window.globalShowToast(_t('travelHelper.widget.unavailable', 'Advice is unavailable right now.'), 'error');
  }
  return opened;
};

// BOTH HALVES ARE PUBLISHED AT LOAD, NOT IN mountActiveTripFull.
//
// They used to be assigned inside the mount body, which made a SAFETY action
// depend on an unrelated panel's lifecycle: the four other surfaces that call
// this chain — the Travel Helper panel's hero button, the Briefing's trail-SOS
// row, the TripDialer companion card and the Active Trip hero chip — all guard
// on `typeof window.runEmergencySosAction === 'function'`, so until a user had
// opened the Active Trip panel once, that button was DEAD everywhere else (user
// report: "emergency SOS button is not working"). Nothing here touches the
// slot, the props or any mount state, so load is where it belongs.
// Pinned by ActiveTripFullWidget.tests.js, "the emergency seam is published at
// LOAD, not on mount" — which loads the module and deliberately does NOT mount.
if (typeof window !== 'undefined') {
  window.runEmergencySosAction = _runSosAction;
  // …and the EDIT half on its own seam, because "my emergency contact is
  // missing" and "dial my emergency contact" are different questions and only
  // the second one is an SOS. The briefing's readiness blocker names the first
  // (user: "if tapping here … Set an emergency contact it should open the
  // emergency contact edit"), and re-implementing `mountPanel('profile',
  // { section: 'emergency' })` there would be a second answer to where the
  // editor lives — including its toast fallback.
  window.atOpenEmergencySetup = _openEmergencySetup;
}

// ── Mount Function ─────────────────────────────────────────────────────────

function mountActiveTripFull(slotEl, props) {
  // A re-render replaces the pane's DOM; the Trip Route panel mounted in the
  // route tab carries a map, a ticker and listeners that must go with it.
  try {
    if (slotEl && typeof slotEl.querySelector === 'function' && typeof window !== 'undefined'
        && typeof window.unmountTripRouteFull === 'function') {
      var _prevRp = slotEl.querySelector('[data-atf-route-panel]');
      if (_prevRp && _prevRp.__trfMounted) window.unmountTripRouteFull(_prevRp);
    }
  } catch (_) {}
  if (!slotEl) return;
  props = props || {};
  _injectActiveTripStyles();
  // Clear any prior mount's live-status interval before re-rendering
  // (mirrors the HydrationTrackerFull __htfpCleanup pattern).
  if (typeof slotEl.__atfCleanup === 'function') { try { slotEl.__atfCleanup(); } catch (_) {} }

  var draft = props.draft || _getDraft();
  var state = props.state || _getTripState();
  // Plugin-gated tabs (user request): with the Gear Manager / Map /
  // Weather Forecast plugin off the matching tab disappears so the panel
  // never links to a surface its plugin doesn't provide. Briefing is the
  // base tab and always stays.
  var tabGearOn = _pluginEnabled('gearManager');
  var wxEnabled = _pluginEnabled('weather');
  var tabRouteOn = _pluginEnabled('map');
  // User request: "don't show the log my trip if the journal is not
  // available". With the Trip Journal plugin off there is no journal surface
  // to open — the active-trip CTA becomes FINISH TRIP (summary), matching
  // the AT canvas deploy row (same atIsPluginEnabled('journal') gate).
  var journalOn = _pluginEnabled('journal');
  // Hydration & Nutrition summary chips (💧 water · 🍎 kcal · 🧂 tabs) are
  // owned by the hydration plugin — hidden when it's disabled so the status
  // card never shows planner data for a surface the plugin doesn't provide
  // (user request).
  var hydrationOn = _pluginEnabled('hydration');
  // Journal quick-log tab: read the shared journal state for completion + moments.
  var _jState = null;
  var _jDayData = {};
  var _jMoments = [];
  // NO fabricated denominator: the fraction is only stated when the canonical
  // model has answered (a pre-load race leaves it at 0 and the ring reads "—",
  // never a made-up "0/9" for a journal that actually has ten sections).
  var _jCompleted = 0;
  var _jTotal = 0;
  // The first section the day still owes, as `{ id: 'sec-<num>', label }` —
  // what the completion ring opens the journal AT (null: no target).
  var _jFirstMissing = null;
  if (journalOn && typeof window !== 'undefined') {
    try {
      if (window.JournalService && typeof window.JournalService.readJournalState === 'function') {
        _jState = window.JournalService.readJournalState();
      } else if (window.localStorage) {
        var _raw = window.localStorage.getItem('td_active_trip_journal');
        if (_raw) _jState = JSON.parse(_raw);
      }
    } catch (_) {}
    if (_jState && _jState.days) {
      var _jDayKey = _jState.activeDay || 'D0';
      _jDayData = (_jState.days && _jState.days[_jDayKey]) || {};
      _jMoments = Array.isArray(_jDayData.moments) ? _jDayData.moments : [];
      // Section completion comes from the ONE canonical model
      // (JournalService.sectionStatusForDay) — NOT a local mirror of it. This
      // card used to carry its own eight hand-rolled predicates with its own
      // fixed denominator, so the SAME day reported one fraction here and
      // another in the journal (and neither knew about a plugin being off).
      // The canonical answer also names the sections, which is what lets the
      // ring open the journal AT the first one still missing.
      // `_jFirstMissing` stays null when the journal plugin bridge has not
      // loaded yet (or every section is done): no target, and the ring stays a
      // plain readout rather than sending the user somewhere arbitrary.
      try {
        var _jSvc = (typeof window !== 'undefined') ? window.JournalService : null;
        if (_jSvc && typeof _jSvc.sectionStatusForDay === 'function') {
          var _jStatus = _jSvc.sectionStatusForDay(_jDayData, function (gateId) {
            return _pluginEnabled(gateId);
          });
          _jCompleted = _jStatus.done;
          _jTotal = _jStatus.total;
          for (var _jsi = 0; _jsi < _jStatus.sections.length; _jsi++) {
            var _jsec = _jStatus.sections[_jsi];
            if (!_jsec.done) {
              // The anchor is the section's CANONICAL number (sec-<num>), the
              // same ids the editor's articles and the journal's own pills use.
              _jFirstMissing = { id: 'sec-' + _jsec.num, label: _jsec.label };
              break;
            }
          }
        }
      } catch (_) { /* pre-load race: report the default denominator, no target */ }
    }
  }
  var cs = _getConfirm();
  var wData = _getWeather();
  var route = _getRoute();
  var gear = _getGearPackChecklist();
  var lastResult = (typeof window !== 'undefined' && window.lastApiResult) ? window.lastApiResult : null;
  var score = (lastResult && typeof lastResult.score === 'number') ? lastResult.score : null;
  var alertCount = 0;
  try {
    var adv = (lastResult && (lastResult.advice || lastResult.forecastAlerts || lastResult.generalAlerts)) || [];
    if (Array.isArray(adv)) alertCount = adv.length;
  } catch (_) {}
  var tripName = (draft && (draft.name || draft.title || draft.destination)) ||
    (draft && draft.origin ? String(draft.origin) : 'My Trip');

  // When the trip name is raw coordinates that match the user's home location,
  // show the home's NAME (or the localized "Home base") instead of the
  // coordinate string — same logic as the Active Trip hero in
  // ActiveTripView.mjs, and the same rule: a coordinate pair is a place the user
  // can recognise by its NAME, so the name is what the card says.
  var _tripNameIsCoords = false;
  var _tripNameCoordMatch = tripName.match(/^(-?\d{1,2}\.?\d*)\s*,\s*(-?\d{1,3}\.?\d*)\s*$/);
  if (_tripNameCoordMatch) {
    var _tnLat = parseFloat(_tripNameCoordMatch[1]);
    var _tnLon = parseFloat(_tripNameCoordMatch[2]);
    if (!isNaN(_tnLat) && !isNaN(_tnLon)) {
      _tripNameIsCoords = true;
      try {
        if (typeof window !== 'undefined' && typeof window.tdResolveHomeLocation === 'function') {
          var _home = window.tdResolveHomeLocation();
          if (_home && typeof _home.lat === 'number' && typeof _home.lon === 'number' &&
              Math.abs(_home.lat - _tnLat) < 0.005 && Math.abs(_home.lon - _tnLon) < 0.005) {
            // The store owns the name (homeLabel with NO fallback, so the
            // caller's own localized word is the fallback — the store holds no
            // copy and must not answer in English inside a Spanish card).
            var _homeName = '';
            try {
              var _store = window.globalLocationStore;
              if (_store && typeof _store.homeLabel === 'function') {
                _homeName = String(_store.homeLabel() || '').trim();
              }
            } catch (_) { /* no store yet */ }
            tripName = _homeName || _t('location.homeBase', 'Home base');
          }
        }
      } catch (_) {}
    }
  }

  // Waypoint role badge — shows whether the displayed name is the trip's start,
  // destination, or an intermediate stop. Derived from which draft field won
  // the tripName priority chain.
  var _wpRole = 'start';
  var _wpRoleIco = '🚩';
  if (draft && draft.destination && !draft.name && !draft.title) {
    _wpRole = 'destination';
    _wpRoleIco = '🏁';
  } else if (draft && draft.name) {
    _wpRole = 'trip';
    _wpRoleIco = '🚀';
  }

  // Real Go/No-Go values (no fabricated telemetry):
  var cur = (wData && wData.current) ? wData.current : null;
  var weatherVal = cur
    ? ((cur.condition || '—') + (cur.rain != null ? ' (' + Math.round(cur.rain) + '%)' : ''))
    : 'Unavailable';
  var gearVal = gear.total > 0 ? gear.pct + '% Pkd' : 'Empty';
  var safetyVal = score != null ? score + '/100' : (alertCount > 0 ? alertCount + ' alert' + (alertCount !== 1 ? 's' : '') : '—');
  var prepDone = cs.weatherConfirmed && cs.packedComplete;
  var prepVal = prepDone ? _t('widget.activeTrip.status.prepReady', '✓ Ready') : _t('widget.activeTrip.status.prepProgress', '{n}/2 confirmed').replace('{n}', String((cs.weatherConfirmed ? 1 : 0) + (cs.packedComplete ? 1 : 0)));
  var goAction = prepDone ? _t('widget.activeTrip.status.allGo', 'All Go ✓') : _t('widget.activeTrip.status.preflightInProgress', 'Pre-flight in progress');
  // START TRIP launch CTA mirrors the AT canvas deploy button (user
  // request): GREEN (emerald) when there are no warnings — AMBER review
  // tint while BOTH pre-flight confirms are outstanding. Same condition as
  // atHydrateDeployBtn's showWarning (incomplete steps + both unconfirmed);
  // once either confirm is done the CTA is ready-green. Never applied in
  // active/complete (those states use the green LOG/FINISH CTA).
  var launchReview = state !== 'active' && state !== 'complete' &&
    !cs.weatherConfirmed && !cs.packedComplete;


  // Real route data (draft.routeId → SavedRoutesPanel) or the draft distance.
  var routeWps = [];
  var routeDist = null;
  // The calculated LINE, when the route has one. Stops are not a route:
  // a saved/calculated route keeps only its endpoints as waypoints while the
  // geometry holds the actual path, so drawing the stops gives a straight line
  // between two pins (user report).
  var routeFeature = (route && route.routeFeature) ? route.routeFeature : null;
  if (route && Array.isArray(route.waypoints)) {
    for (var rwi = 0; rwi < route.waypoints.length; rwi++) {
      var rwp = route.waypoints[rwi];
      if (!rwp) continue;
      routeWps.push({
        name: rwp.name || rwp.label || ('Stop ' + (rwi + 1)),
        dist: (typeof rwp.distance === 'number') ? rwp.distance : (typeof rwp.mile === 'number' ? rwp.mile : null),
        elev: (typeof rwp.elevation === 'number') ? rwp.elevation : null,
        lat: (typeof rwp.lat === 'number') ? rwp.lat : null,
        lon: (typeof rwp.lon === 'number') ? rwp.lon : null,
        // The stop's IDENTITY travels with it: the flags below (camp,
        // resupply) and the check-in bucket are keyed off these fields, and
        // dropping them here is why a typed camp stop rendered as a plain pin.
        id: (rwp.id != null && rwp.id !== '') ? rwp.id : null,
        type: rwp.type || rwp.waypointType || null,
        kind: rwp.kind || null,
        pointType: rwp.pointType || null,
        customPointType: rwp.customPointType || null,
        isCamp: rwp.isCamp === true,
        camp: rwp.camp === true,
        resupply: rwp.resupply === true || rwp.isResupply === true
      });
    }
    routeDist = (typeof route.distance === 'number') ? route.distance : null;
  }
  // Draft fallback — ALSO when a route is applied but carries no numeric
  // distance (the old `else if` only ran with no route at all, so a route
  // saved without a distance left every leg and the progress figure empty
  // while the designer already knew the number).
  // RT-4: the draft distance is stored as a STRING (the designer's distance
  // field is user-entered text). A strict `typeof === 'number'` check
  // silently dropped it. Coerce once; a genuinely non-numeric value still
  // yields no distance. Nothing here renders a route total — the Briefing
  // Route Map card owns that figure; this one feeds the per-leg maths and the
  // distance-covered progress line only.
  if (routeDist == null && draft && draft.distance != null && draft.distance !== '') {
    var _draftKm = (typeof draft.distance === 'number') ? draft.distance : parseFloat(draft.distance);
    if (isFinite(_draftKm) && _draftKm > 0) routeDist = _draftKm;
  }
  // A zero is not a measurement. A route record (or the designer's free-text
  // distance field) can hold 0 while the chain still has real coordinates, and
  // a 0 total made EVERY leg read "0,0 km" — the bug that shipped in the route
  // tab (user report 2026-11). Unknown is null, never 0: the haversine legs
  // below then measure the chain, and "to go" states a real figure.
  if (routeDist != null && !(routeDist > 0)) routeDist = null;
  // No route from the library — but a trip with a start and a destination HAS
  // stops: its own WHERE chain (start → stops → destination). This pane used to
  // read ONLY the saved route, so a hand-built trip — or one whose route was
  // calculated but never saved, which lives on the draft as `draft.route` —
  // showed "0/0" and an empty itinerary while the designer listed its stops
  // (user report: "if we have a start and destination but we don't have a
  // calculated route, this section still should work as we do have the
  // waypoints").
  //
  // The list comes from the SAME resolver every other Active-Trip surface reads
  // (`RouteUiHelpers.resolveActiveRoute`), so this pane, the hero band, the
  // check-in widget and the Trip Route card can never list different stops; its
  // rule order is the resolver's, not ours — the inline record a trip persisted
  // answers before the library association and before the chain. `synthesize`
  // is the opt-in that lets its itinerary branch answer for a manual trip.
  if (!routeWps.length) {
    try {
      var _RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
      if (_RH && typeof _RH.resolveActiveRoute === 'function') {
        var _resolved = _RH.resolveActiveRoute(draft, { synthesize: true });
        var _resolvedWps = (_resolved && Array.isArray(_resolved.waypoints)) ? _resolved.waypoints : [];
        // The resolver carries the inline/saved route's geometry alongside the
        // stops, so the thumbnail can draw the line this trip is actually on.
        if (_resolved && _resolved.routeFeature) routeFeature = _resolved.routeFeature;
        for (var _rwi2 = 0; _rwi2 < _resolvedWps.length; _rwi2++) {
          var _rw2 = _resolvedWps[_rwi2] || {};
          routeWps.push({
            name: _rw2.name || _rw2.label || ('Stop ' + (_rwi2 + 1)),
            // No calculated geometry behind this list, so no per-stop distance:
            // the draft's own distance is distributed across the legs below,
            // exactly as it already is for a route saved without distances.
            dist: (typeof _rw2.distance === 'number') ? _rw2.distance : null,
            elev: (typeof _rw2.elevation === 'number') ? _rw2.elevation : null,
            lat: (typeof _rw2.lat === 'number') ? _rw2.lat : null,
            lon: (typeof _rw2.lon === 'number') ? _rw2.lon : null,
            id: (_rw2.id != null && _rw2.id !== '') ? _rw2.id : null,
            type: _rw2.type || _rw2.waypointType || null,
            kind: _rw2.kind || null,
            pointType: _rw2.pointType || null,
            customPointType: _rw2.customPointType || null,
            isCamp: _rw2.isCamp === true,
            camp: _rw2.camp === true,
            resupply: _rw2.resupply === true || _rw2.isResupply === true
          });
        }
      }
    } catch (_) { /* best-effort — a trip with no placed point is a valid state */ }
  }
  // Stop ELEVATIONS the route does not carry on its waypoints. A calculated
  // route stores coordinates — and the height on each geometry vertex — but no
  // height per stop, which is why this card's gauge read "—" on a routed trip
  // whose Elevation Profile widget drew a full profile from the same route. The
  // shared profile seam is the ONE place that knows both shapes (geometry
  // z-values, else an imported route's own waypoint heights), so ask it — and
  // use its answer only when its stop list lines up with the located stops, so
  // one stop can never inherit another's height.
  try {
    var _EP = (typeof window !== 'undefined') ? window.ElevationProfile : null;
    if (_EP && typeof _EP.extractPoints === 'function' && typeof _EP.stopsAlongRoute === 'function') {
      var _profPts = _EP.extractPoints(route);
      var _locatedIdx = [];
      for (var _lwi = 0; _lwi < routeWps.length; _lwi++) {
        if (typeof routeWps[_lwi].lat === 'number' && typeof routeWps[_lwi].lon === 'number') _locatedIdx.push(_lwi);
      }
      if (_profPts && _profPts.length >= 2 && _locatedIdx.length) {
        var _profKm = (typeof route.distance === 'number' && route.distance > 0) ? route.distance : routeDist;
        var _profStops = _EP.stopsAlongRoute(route, _profPts, _profKm) || [];
        if (_profStops.length === _locatedIdx.length) {
          for (var _psi = 0; _psi < _profStops.length; _psi++) {
            var _pstop = _profStops[_psi];
            var _pwp = routeWps[_locatedIdx[_psi]];
            if (_pstop && _pstop.elev != null && _pwp && _pwp.elev == null) _pwp.elev = _pstop.elev;
          }
        }
      }
    }
  } catch (_) { /* malformed route — the gauge keeps its previous behaviour */ }

  // Fallback: when the ElevationProfile seam is unavailable or returned no
  // stop heights, interpolate from the route geometry's z-values directly.
  // A calculated route stores coordinates with elevation as the third element;
  // each located waypoint is matched to the nearest geometry vertex.
  try {
    if (route && route.routeFeature && route.routeFeature.geometry
        && Array.isArray(route.routeFeature.geometry.coordinates)) {
      var _coords = route.routeFeature.geometry.coordinates;
      if (_coords.length >= 2) {
        for (var _ewi = 0; _ewi < routeWps.length; _ewi++) {
          var _ewp = routeWps[_ewi];
          if (_ewp.elev != null) continue;
          if (typeof _ewp.lat !== 'number' || typeof _ewp.lon !== 'number') continue;
          var _bestIdx = 0, _bestDist = Infinity;
          for (var _eci = 0; _eci < _coords.length; _eci++) {
            var _ec = _coords[_eci];
            if (!_ec || _ec.length < 2) continue;
            var _dx = _ec[0] - _ewp.lon, _dy = _ec[1] - _ewp.lat;
            var _d2 = _dx * _dx + _dy * _dy;
            if (_d2 < _bestDist) { _bestDist = _d2; _bestIdx = _eci; }
          }
          var _near = _coords[_bestIdx];
          if (_near && _near.length >= 3 && typeof _near[2] === 'number' && isFinite(_near[2])) {
            _ewp.elev = Math.round(_near[2]);
          }
        }
      }
    }
  } catch (_) { /* geometry fallback is best-effort */ }

  // Recompute elevation diff after the fallback populated missing heights.
  baseElev = (routeWps[0] && routeWps[0].elev != null) ? routeWps[0].elev : null;
  elevDiff = (nextWp && nextWp.elev != null && baseElev != null) ? Math.round(nextWp.elev - baseElev) : null;
  elevDiffStr = elevDiff != null ? (elevDiff >= 0 ? '+' : '-') + _fmtElev(Math.abs(elevDiff)) : '';

  // Stop COUNT — never a distance and never geometry (user request: "keep the
  // Briefing Route Map card as the single place route geometry and distance
  // render, and strip the restated route facts out of the Active Trip panel").
  // This panel used to draw its OWN route preview (an SVG polyline, a fallback
  // empty state and a `📍 46.1 km · n waypoints` badge) beside the card, which
  // showed the user the same route twice — and the two could disagree, because
  // the card reads the draft's distance while the badge read the applied
  // route's. The count stays: how many stops the itinerary lists is this
  // panel's own answer, and its rows carry their own leg distances.
  // The panel's vocabulary is STOPS (user request), not the designer's
  // "waypoints" — its own keys, so a rename here can never move the designer's
  // copy with it.
  var routeStopsLabel = routeWps.length
    ? _t(routeWps.length === 1 ? 'widget.activeTrip.route.stopsOne' : 'widget.activeTrip.route.stopsMany', '{n} stops')
      .replace('{n}', String(routeWps.length))
    : '';

  // ── Active-leg companion: check-in progress + next waypoint ────────
  // Route-scoped bucket: the shared rule (RouteUiHelpers) so the AT hero band
  // and the check-in widget read the same key this panel writes.
  var _routeKey = (typeof window !== 'undefined' && window.RouteUiHelpers
      && typeof window.RouteUiHelpers.activeRouteKey === 'function')
    ? window.RouteUiHelpers.activeRouteKey(draft)
    : ((draft && draft.routeId) ? String(draft.routeId) : 'default');
  var _wpCheckins = [];
  if (typeof window !== 'undefined' && window.WaypointCheckins && window.localStorage) {
    try { _wpCheckins = window.WaypointCheckins.loadCheckins(window.localStorage, _routeKey); } catch (_) {}
  }
  var _checkedIds = {};
  for (var _ci = 0; _ci < _wpCheckins.length; _ci++) {
    if (_wpCheckins[_ci] && _wpCheckins[_ci].wpId) _checkedIds[_wpCheckins[_ci].wpId] = true;
  }
  // ONE stop is ONE check-in. A stored record can carry any of the three id
  // forms a surface has used for the same stop (`<routeKey>-<i>`, `wp-<i>`, or
  // the waypoint's own id), so counting RECORDS counted a stop twice — the
  // route tab read "2/3 stops" with a single ✓ in its timeline (user report
  // The lifecycle is READ here, never inferred: an aborted trip keeps every
  // record and every row, but it may not offer a check-in, project a return or
  // pretend it is still running (§3.12).
  var _atfLifecycle = 'none';
  try {
    if (typeof window !== 'undefined' && window.TripLifecycle
        && typeof window.TripLifecycle.state === 'function') {
      _atfLifecycle = String(window.TripLifecycle.state() || 'none');
    }
  } catch (_) { _atfLifecycle = 'none'; }
  var _atfAborted = _atfLifecycle === 'aborted';
  // 2026-11). Resolve every stop against all three forms and count STOPS.
  var _totalWps = routeWps.length;
  var _stopChecked = [];
  var _checkedCount = 0;
  var _visitedCanonical = [];
  for (var _csi = 0; _csi < _totalWps; _csi++) {
    var _csKey = (_routeKey ? _routeKey + '-' : '') + _csi;
    var _csCanon = 'wp-' + _csi;
    try {
      if (typeof window !== 'undefined' && window.WaypointCheckins
          && typeof window.WaypointCheckins.waypointId === 'function') {
        _csCanon = String(window.WaypointCheckins.waypointId(routeWps[_csi], _csi));
      }
    } catch (_) { /* canonical id is a nicety; the two legacy forms still count */ }
    var _csDone = !!(_checkedIds[_csKey] || _checkedIds['wp-' + _csi] || _checkedIds[_csCanon]);
    _stopChecked.push(_csDone);
    if (_csDone) { _checkedCount++; _visitedCanonical.push(String(_csCanon)); }
  }
  // A one-point plan is a round trip: the return is a ROLE, not a second stop,
  // so it is one more checkpoint in the projection and never a waypoint here.
  var _returnRoleId = (_totalWps === 1) ? 'wp-return' : null;
  if (_returnRoleId) {
    try {
      if (typeof window !== 'undefined' && window.WaypointCheckins
          && window.WaypointCheckins.RETURN_WP_ID) {
        _returnRoleId = String(window.WaypointCheckins.RETURN_WP_ID);
      }
    } catch (_) { /* the store's alias stays the default */ }
    if (_checkedIds[_returnRoleId] || _checkedIds['wp-return']) _visitedCanonical.push(_returnRoleId);
  }
  var _proj = null;
  try {
    _proj = buildTrailProgress({
      waypoints: routeWps,
      visitedIds: _visitedCanonical,
      returnWpId: _returnRoleId,
      finishedEarly: false
    });
    if (!_proj || !_proj.ok) _proj = null;
  } catch (_) { _proj = null; }
  var _progressPct = _proj
    ? _proj.percent
    : (_totalWps > 0 ? Math.round((_checkedCount / _totalWps) * 100) : 0);
  // The pointer is the projection's `next`. A round trip's next checkpoint is
  // the return ROLE, which is checked in at the origin (index 0). `-1` is a
  // real answer — nothing is left — and never a fallback to the last stop.
  var _currentWpIdx = -1;
  if (_proj && _proj.next) {
    _currentWpIdx = (_proj.next.role === 'return') ? 0 : _proj.next.index;
  } else if (!_proj) {
    for (var _wi = 0; _wi < _totalWps; _wi++) {
      if (!_stopChecked[_wi]) { _currentWpIdx = _wi; break; }
    }
  }
  // ONE next-stop index for the whole pane (user report 2026-11-20: the Trail
  // card's "Next:" row, the check-in CTA and the stop rows could name different
  // stops). Every surface in this pane reads this alias; none re-derives it.
  var _atNextIdx = (_currentWpIdx >= 0 && _currentWpIdx < _totalWps) ? _currentWpIdx : -1;
  // Leg distance (cumulative km from route start) — from the SHARED stats seam
  // (`RouteUiHelpers.computeRouteStats` → `legs`), the same array the Trip Route
  // pane and the route card print. This pane used to re-derive it with its own
  // haversine loop, so "km done / to go" could disagree with the panel beside it.
  var _legDistances = [];
  try {
    var _rhStats = (typeof window !== 'undefined' && window.RouteUiHelpers
        && typeof window.RouteUiHelpers.computeRouteStats === 'function')
      ? window.RouteUiHelpers.computeRouteStats(route || { waypoints: routeWps })
      : null;
    // Only legs that MEASURE something are adopted: a chain with neither
    // coordinates nor a distance comes back as all zeros, and the proportional
    // split below is the honest answer for it.
    if (_rhStats && Array.isArray(_rhStats.legs) && _rhStats.legs.length === _totalWps
        && _totalWps > 1 && Number(_rhStats.legs[_totalWps - 1]) > 0) {
      _legDistances = _rhStats.legs.slice();
    }
    if (routeDist == null && _rhStats && typeof _rhStats.dist === 'number'
        && isFinite(_rhStats.dist) && _rhStats.dist > 0) {
      routeDist = _rhStats.dist;
    }
  } catch (_) { _legDistances = []; }
  // Fallback when the seam cannot measure the chain (partial boot, no coords):
  // an even split over the authoritative distance, else nulls.
  if (_legDistances.length !== _totalWps) {
    _legDistances = [];
    for (var _di = 0; _di < _totalWps; _di++) {
      _legDistances.push((routeDist != null && _totalWps > 1)
        ? (routeDist / (_totalWps - 1)) * _di
        : (_di === 0 ? 0 : null));
    }
  }
  // Distance covered so far (progress, not route summary). When in transit
  // between a checked waypoint and the next target, estimate progress from
  // elapsed time so "km done" and the bar reflect movement instead of staying
  // pinned at the last checked stop.
  var _tripDoneKm = null;
  var _progressKmEst = null;
  var _progressIsEstimate = false;
  var _lastCheckedIdx = -1;
  if (_checkedCount > 0 && _totalWps > 0) {
    // Last checked waypoint in route order — the furthest CONFIRMED point. The
    // old count-1 guess was only right while check-ins arrived in order.
    for (var _lci = _totalWps - 1; _lci >= 0; _lci--) {
      if (_stopChecked[_lci]) { _lastCheckedIdx = _lci; break; }
    }
    if (_lastCheckedIdx >= 0 && _legDistances[_lastCheckedIdx] != null) _tripDoneKm = _legDistances[_lastCheckedIdx];
  }
  // ONE position model (audit 2026-11-21): the walk sits where the clock puts it
  // inside the leg it is walking, anchored on its last check-in — never ahead of
  // the next stop, never past it. That arithmetic lives in
  // `RouteUiHelpers.routeProgressEstimate`, so this pane, the Trip Route panel
  // and the companion card cannot place the walker at different kilometres.
  var _startMsEst = 0;
  try {
    _startMsEst = Number(window.localStorage && window.localStorage.getItem('mission_deployed_at')) || 0;
  } catch (_) { _startMsEst = 0; }
  if (!_startMsEst && draft && draft.startDate) {
    try {
      var _sdEst = new Date(draft.startDate);
      if (!isNaN(_sdEst.getTime())) _startMsEst = _sdEst.getTime();
    } catch (_) {}
  }
  var _progressEst = null;
  try {
    if (typeof window !== 'undefined' && window.RouteUiHelpers
        && typeof window.RouteUiHelpers.routeProgressEstimate === 'function') {
      _progressEst = window.RouteUiHelpers.routeProgressEstimate({
        legs: _legDistances,
        routeDist: routeDist,
        routeDuration: route && route.duration,
        waypoints: routeWps,
        checkins: _wpCheckins,
        lastDoneIdx: _lastCheckedIdx,
        wpId: function (wp, i) {
          var _w = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
          if (_w && typeof _w.waypointId === 'function') {
            try { return _w.waypointId(wp, i); } catch (_) {}
          }
          return (wp && wp.id != null) ? String(wp.id) : 'wp-' + i;
        },
        startMs: (state === 'active') ? _startMsEst : 0,
        nowMs: Date.now()
      });
    }
  } catch (_) { _progressEst = null; }
  if (_progressEst && isFinite(_progressEst.km)) {
    _progressKmEst = _progressEst.km;
    _progressIsEstimate = !!_progressEst.isEstimate;
  } else {
    _progressKmEst = (_tripDoneKm != null) ? _tripDoneKm : null;
    _progressIsEstimate = false;
  }

  // ── Trip-status summary (user request) ─────────────────────────────
  // Pre-deploy: countdown to startDate + itinerary meta chips. Active:
  // live elapsed time, next waypoint, route + hydration summaries — the
  // widget reads as a real mission status, not a static card.
  var startsInSecs = state === 'pre-deploy' ? _getStartsInSecs(draft) : null;
  var elapsedSecs = state === 'active' ? _getElapsedSecs() : null;
  var hydr = _getHydrationSummary(draft);
  // Whose share the totals are (user request: the per-member figures belong on
  // the trip's own detail surfaces too). Gated on the same hydration plugin as
  // the chips above, and a no-op for a solo trip.
  var statusMembersHtml = hydrationOn ? _hydrationMembersHtml(hydr) : '';
  // (No destination/origin labels here — user request: the Briefing Route Map
  // card is the only place a route's endpoints appear. The status card used to
  // open with 'Until departure · 🏁 <destination>', fall back to a '🏁 <end>'
  // chip when no other chip rendered, and subtitle a completed trip with the
  // destination — three restatements of what the card already says. What stays
  // is trip STATE: the countdown, the next waypoint, the check-in counter, the
  // stop count, hydration and gear.)
  var actLabel = _activityLabel(draft && draft.activity);
  var durLabel = '';
  try {
    if (typeof window !== 'undefined' && typeof window.tdFormatDuration === 'function'
      && draft && typeof draft.durationDays === 'number') {
      durLabel = window.tdFormatDuration(draft.durationDays);
    }
  } catch (_) {}
  // Trip Status chips speak in TRIP STATE, never in a route summary (user
  // request: the Briefing Route Map card is the single place route geometry
  // and distance render). The chip used to read `📍 46.1 km`, repeating the
  // card's own number — and the two could disagree, because this panel reads
  // the applied route / the draft while the card reads RouteUiHelpers'
  // canonical summary. The stop COUNT stays: how many waypoints the itinerary
  // lists is this panel's own answer.
  var stopsChip = routeWps.length
    ? '📍 ' + routeWps.length + ' ' + _t('widget.activeTrip.status.stops', 'stops')
    : '';
  // "Next waypoint": check-in aware for active trips once progress exists
  // (first unchecked target / in-transit destination), otherwise default to
  // the first stop after start.
  var roundTrip = (routeWps.length === 1);
  var nextWp = null;
  if (state === 'active' && !roundTrip && _currentWpIdx > 0 && _currentWpIdx < routeWps.length) {
    nextWp = routeWps[_currentWpIdx];
  } else if (routeWps.length > 1) {
    nextWp = routeWps[1];
  } else if (routeWps.length === 1) {
    nextWp = routeWps[0];
  }

  // The HEAD's place is the trip's name, never a leg of its route. A trip
  // built as Start → Finish without a name fell back to `draft.destination`,
  // so the card was titled "🏁 Finish" while its own check-in row asked to
  // "check in at Start" (user report). With no explicit trip name the title
  // states the CURRENT objective — the first stop not checked in yet — and
  // only the final stop wears the finish flag.
  var atfHeadName = tripName;
  var atfHeadIco = _wpRoleIco;
  if (!(draft && (draft.name || draft.title)) && routeWps.length) {
    var _objIdx = routeWps.length - 1;
    for (var _oji = 0; _oji < routeWps.length; _oji++) {
      if (!_stopChecked[_oji]) { _objIdx = _oji; break; }
    }
    var _objWp = routeWps[_objIdx];
    if (_objWp && _objWp.name) {
      atfHeadName = String(_objWp.name);
      atfHeadIco = (_objIdx === 0) ? '🚩' : ((_objIdx === routeWps.length - 1) ? '🏁' : '📍');
    }
  }

  // The title's place coordinates (optional — the door still opens on a name
  // alone): the route stop carrying the same name, else a coordinate label.
  var atfTitlePlace = { lat: null, lon: null };
  (function () {
    var want = _atfPlaceKey(atfHeadName);
    for (var _ti = 0; _ti < routeWps.length; _ti++) {
      var _rw = routeWps[_ti];
      if (!_rw || !_rw.name) continue;
      if (_atfPlaceKey(_rw.name) === want) { atfTitlePlace.lat = _rw.lat; atfTitlePlace.lon = _rw.lon; return; }
    }
    if (_tripNameCoordMatch) {
      var _la = parseFloat(_tripNameCoordMatch[1]);
      var _lo = parseFloat(_tripNameCoordMatch[2]);
      if (isFinite(_la) && isFinite(_lo)) { atfTitlePlace.lat = _la; atfTitlePlace.lon = _lo; }
    }
  })();

  var baseElev = (routeWps[0] && routeWps[0].elev != null) ? routeWps[0].elev : null;
  var elevDiff = (nextWp && nextWp.elev != null && baseElev != null) ? Math.round(nextWp.elev - baseElev) : null;
  // Elevation deltas honour the m/ft preference (same seam as every other
  // elevation label in this widget — RT-3). Without the bridge this is
  // `+400 m` / `-300 m`, exactly what the hardcoded version printed.
  var elevDiffStr = elevDiff != null ? (elevDiff >= 0 ? '+' : '-') + _fmtElev(Math.abs(elevDiff)) : '';

  var statusBig = '';
  var statusSub = '';
  // The inline "Next: <waypoint>" clause belongs to the COMPACT strip alone:
  // that strip is one line with no room for the merged Next Waypoint row, while
  // the full card prints the very same name a few pixels below the hero — and
  // one card must not state one fact twice (user request: one summary card).
  var statusSubNext = '';
  var statusChips = [];
  if (state === 'active') {
    var liveTxt = elapsedSecs != null ? _fmtClock(elapsedSecs) : '';
    statusBig = '⏱ ' + (liveTxt || _t('widget.activeTrip.status.liveNow', 'Live'));
    statusSub = _t('widget.activeTrip.status.onTrail', 'On trail');
    if (nextWp) {
      var _nextLabel = roundTrip
        ? _t('widget.activeTrip.status.returnTo', 'Return to')
        : _t('widget.activeTrip.status.next', 'Next');
      statusSubNext = _nextLabel + ': ' + nextWp.name;
      if (elevDiffStr) statusSubNext += ' (' + elevDiffStr + ')';
    }
    if (stopsChip) statusChips.push(stopsChip);
    if (hydrationOn && hydr && hydr.water) statusChips.push('💧 ' + hydr.water.toFixed(1) + 'L');
    if (hydrationOn && hydr && hydr.kcal) statusChips.push('🍎 ' + hydr.kcal.toLocaleString() + ' ' + _t('widget.activeTrip.status.kcal', 'kcal'));
    if (hydrationOn && hydr && hydr.electrolytes) statusChips.push('🧂 ' + hydr.electrolytes + ' ' + _t('widget.activeTrip.status.tabs', 'tabs'));
  } else if (state === 'complete') {
    statusBig = '🏁 ' + _t('widget.activeTrip.status.tripComplete', 'Trip complete');
    // No sub line: "Trip complete" says it, and the destination belongs to the
    // Briefing card (the sub node is omitted when this is empty).
    if (stopsChip) statusChips.push(stopsChip);
    if (durLabel) statusChips.push('⏱ ' + durLabel);
    if (hydrationOn && hydr && hydr.water) statusChips.push('💧 ' + hydr.water.toFixed(1) + 'L');
  } else {
    var startTxt = startsInSecs != null ? _fmtCountdown(startsInSecs) : '';
    statusBig = '⏳ ' + (startTxt || _t('widget.activeTrip.status.readyToDepart', 'Ready to depart'));
    statusSub = _t('widget.activeTrip.status.startsIn', 'Until departure');
    if (actLabel) statusChips.push('🥾 ' + actLabel);
    if (durLabel) statusChips.push('⏱ ' + durLabel);
    if (stopsChip) statusChips.push(stopsChip);
    if (gear.total > 0) statusChips.push('🎒 ' + gear.pct + '% ' + _t('widget.activeTrip.status.packed', 'packed'));
  }
  var statusChipsHtml = statusChips.map(function (c) {
    return '<span class="atf-status-chip">' + _esc(c) + '</span>';
  }).join('');

  // ── Next Waypoint — FOLDED INTO this card (user request: the active-trip
  // panes carry ONE summary card, not two). On trail only: pre-deploy has no
  // "next" to state, and the completed card is the trip-day recap. The gauge
  // shows the elevation DELTA to that stop (an absolute height means little
  // while walking), falling back to the stop's own height when the trailhead
  // carries none to subtract from.
  var statusNextHtml = (state === 'active' && nextWp)
    ? '<div class="atf-status-next" id="atf-status-next">' +
        // ONE row, not two. The caption and the door used to share a header row
        // ABOVE the stop name, which cost a whole row (19px + its margin) for a
        // caption and a button. The caption is a caption, so it now sits inline
        // with the thing it captions and the door takes the row's right side —
        // the header row disappears without deleting anything inside it.
        // The label stays real translated DOM text (never a ::before), so a
        // screen reader and any test reading the stop name both keep working.
        '<div class="atf-status-next-row">' +
          '<div class="atf-status-next-id">' +
            '<div class="atf-status-next-name">' +
              '<span class="atf-status-next-lbl">' +
                _esc(roundTrip
                  ? _t('widget.activeTrip.status.returnToStop', 'Return to')
                  : _t('widget.activeTrip.status.nextStop', 'Next Stop')) + '</span>' +
              _atfPlaceDoorHtml(nextWp.name, nextWp.lat, nextWp.lon) + '</div>' +
            // Only when there IS a distance: the old placeholder ("Next trail
            // target") restated the row's own label.
            (nextWp.dist != null
              ? '<div class="atf-status-next-sub">' + _esc(_fmtKm(nextWp.dist)) + ' '
                  + _esc(_t('widget.activeTrip.status.toPoint', 'to point')) + '</div>'
              : '') +
          '</div>' +
          // The gauge renders only when it has a reading: with no elevation on
          // the route at all, an "—" + "elevation" pair is noise, not a fact.
          ((elevDiffStr || nextWp.elev != null)
            ? '<div class="atf-status-next-elev">' +
                '<div class="atf-status-next-elev-val' + (elevDiff != null && elevDiff < 0 ? ' is-down' : '') + '">' +
                  _esc(elevDiffStr || _fmtElev(nextWp.elev)) + '</div>' +
                '<div class="atf-status-next-elev-lbl">' +
                  _esc(elevDiff != null
                    ? (elevDiff >= 0 ? _t('widget.activeTrip.status.elevGain', 'elevation gain') : _t('widget.activeTrip.status.elevLoss', 'elevation loss'))
                    : _t('widget.activeTrip.status.elevation', 'elevation')) + '</div>' +
              '</div>'
            : '') +
          // The door to the itinerary is a real control (it used to be a
          // click-handled <span>, unreachable by keyboard); offered only when
          // the Route tab actually exists. It now takes this row's right side
          // instead of a header row of its own. The count lives in the chips
          // above (📍 n stops), so the door does not restate it — one card, one
          // statement of one fact.
          (tabRouteOn ? '<button type="button" class="atf-status-next-link" data-jump-tab="route">' +
            _esc(_t('widget.activeTrip.status.allStops', 'All Stops')) + ' →</button>' : '') +
        '</div>' +
      '</div>'
    : '';
  // The compact Focus strip still gets the one-line clause (it renders no
  // merged row), so the Focus card never loses the next stop.
  var statusSubCompact = (statusSubNext ? (statusSub + ' · ' + statusSubNext) : statusSub);
  // Planned return + window progress (user request) — live trips only; the
  // pre-deploy card already carries the countdown + duration chips.
  var statusWin = (state === 'active' || state === 'complete') ? _atfWindowProgress(draft, state) : null;
  var statusWindowHtml = statusWin
    ? '<div class="atf-status-window">' +
        '<span class="atf-status-ret">' + _esc(_t('widget.activeTrip.status.plannedReturn', 'Return')) +
          ' <b>' + _esc(statusWin.label) + '</b></span>' +
        '<div class="atf-status-bar ' + _atfWinPaceClass(statusWin) + '" id="atf-status-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100"' +
          ' aria-valuenow="' + statusWin.pct + '" aria-valuetext="' + _esc(_atfWinBarLabel(statusWin)) + '"' +
          ' aria-label="' + _esc(_t('widget.activeTrip.status.windowProgress', 'Trip window progress')) + '">' +
          '<span class="atf-status-bar-fill" id="atf-status-bar-fill" style="width:' + statusWin.pct + '%;"></span>' +
          '<span class="atf-status-bar-ticks" id="atf-status-bar-ticks" aria-hidden="true">' + _atfWinTicksHtml(statusWin) + '</span>' +
        '</div>' +
        '<span class="atf-status-bar-lbl" id="atf-status-bar-lbl">' + _esc(_atfWinBarLabel(statusWin)) + '</span>' +
      '</div>'
    : '';
  // "Open full map" (user request): the trip's own route, on the canonical
  // READ-ONLY map canvas. Offered only when there is something to draw AND the
  // In-App Map plugin is on — the same gate as the route tab and the Trip Map
  // Preview host, so the button never links to a surface the plugin doesn't
  // provide. Two located waypoints are the floor: one point is a location, not
  // a route. The handoff itself lives in _openAtfTripMap below.
  var statusMapPoints = _atfRouteMapPoints(route);
  // The icon is the shared inline SVG (UL_ICONS.svgMap — the same glyph the
  // print export and the route importer draw for a route area), never a bare
  // 🗺 pictograph: U+1F5FA is text-default, so a text font cannot answer it and
  // the platform substitutes a box.
  var statusMapBtnHtml = (tabRouteOn && statusMapPoints.length >= 2)
    ? '<button type="button" class="atf-open-map-btn" data-atf-open-map="1">'
      + (((typeof window !== 'undefined' ? window.UL_ICONS : null) || {}).svgMap || '')
      + ' ' + _esc(_t('widget.activeTrip.status.openMap', 'Open full map'))
      + '</button>'
    : '';
  // ACTIVE trips render NO Trip Status card: the Trip Dialer companion right
  // below states the trail clock, the route position and the next stop, so the
  // two cards said the same three things (user report 2026-11: "in active trip
  // mode, both are showing quite the same"). What this panel alone owns — the
  // planned return, the elapsed share of the trip window, the chips and the
  // doors out — renders as a STRIP inside that same companion host, not as a
  // second card. Pre-deploy and complete keep the full card (countdown, chips,
  // Open map).
  var activeStatusHtml = (state === 'active')
    ? '<div class="atf-status-strip atf-status-card">' +
        // The live clock and its phase line keep their ids: the ticker in this
        // widget rewrites them every second, and a merged status surface still
        // owes the user the running mission clock.
        '<div class="atf-status-hero atf-status-hero--strip">' +
          '<div class="atf-status-big" id="atf-status-big">' + _esc(statusBig) + '</div>' +
          (statusSub ? '<div class="atf-status-sub" id="atf-status-sub">' + _esc(statusSub) + '</div>' : '') +
        '</div>' +
        statusWindowHtml +
        (statusChipsHtml ? '<div class="atf-status-chips" id="atf-status-chips">' + statusChipsHtml + '</div>' : '') +
        statusMembersHtml +
        '<div class="atf-status-doors">' +
          (tabRouteOn ? '<button type="button" class="atf-status-next-link" data-jump-tab="route">' + _esc(_t('widget.activeTrip.status.allStops', 'All Stops')) + ' →</button>' : '') +
          statusMapBtnHtml +
        '</div>' +
      '</div>'
    : '';
  var statusCardHtml = (state === 'active')
    ? ''
    : '<div class="atf-card" data-atf-card="status" style="--atf-acc:#10b981;">' +
      '<div class="atf-card-head">' +
        '<span class="atf-card-title"><span class="atf-chip">🧭</span> ' + _t('widget.activeTrip.status.title', 'Trip Status') + '</span>' +
        // Canonical ▾/▸ collapse toggle (same control + contract as the
        // Briefing companion card).
        '<button type="button" class="br-card-toggle" aria-expanded="true" aria-label="' + _esc(_t('widget.activeTrip.card.toggleAria', 'Collapse or expand this card')) + '" title="' + _esc(_t('widget.activeTrip.card.toggleTitle', 'Collapse/Expand')) + '">▾</button>' +
      '</div>' +
      '<div class="atf-status-hero">' +
        '<div class="atf-status-big" id="atf-status-big">' + _esc(statusBig) + '</div>' +
        (statusSub ? '<div class="atf-status-sub" id="atf-status-sub">' + _esc(statusSub) + '</div>' : '') +
        statusWindowHtml +
      '</div>' +
      (statusChipsHtml ? '<div class="atf-status-chips" id="atf-status-chips">' + statusChipsHtml + '</div>' : '') +
      statusMembersHtml +
      statusNextHtml +
      // "Open full map" is the card's FOOT action (user request): it acts on
      // the trip, not on the header, and the head keeps only the title + the
      // collapse toggle. Same control, same wiring (`data-atf-open-map`).
      (statusMapBtnHtml ? '<div class="atf-card-foot">' + statusMapBtnHtml + '</div>' : '') +
    '</div>';

  // State-aware badge + Conditions card (module helpers above).
  var atfBadge = _atfStateBadge(state);
  // Per-day briefing: the briefing pane can be narrowed to ONE trip day via
  // the All / D1 / D2 pill row; the Conditions card then reads that day's
  // hi/lo/wind/rain. null = all days (previous behaviour). The pills render
  // INSIDE that card now (see _atfConditionsCardHtml) — they narrow the card's
  // own readings, and a sibling row above it read like a tab-level filter.
  var briefDayIdx = null;
  try {
    if (typeof slotEl !== 'undefined' && slotEl && slotEl.__atfBriefDay != null) briefDayIdx = slotEl.__atfBriefDay;
  } catch (_) {}
  var condCardHtml = _atfConditionsCardHtml(draft, wData, state, briefDayIdx);
  var condCompactHtml = _atfConditionsCompactHtml(draft, wData, state);

  // Gear tab → real item groups with weights + packed state. The wiring's
  // updateGearMath() re-computes the metrics on interaction, so the initial
  // markup must already carry the real numbers. Each row also carries the
  // item NAME (data-name) so toggles persist through the canonical
  // td_gear_checklist + packedComplete-invalidation contract (mirrors
  // GearPackWidget's _writeChecklist / _invalidateGearConfirmation).
  var gearGroupsHtml = '';
  var gearTotalWt = gear.baseG + gear.wornG + gear.consG;
  var groupKeys = Object.keys(gear.groups);
  if (groupKeys.length === 0) {
    gearGroupsHtml = '<div style="font-size:11px; color:#94a3b8; line-height:1.5; padding:6px 2px;">' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.activeTrip.noGearItemsYet', 'No gear items yet — plan your pack in the Gear Pack step.')) || 'No gear items yet — plan your pack in the Gear Pack step.')) + '</div>';
  } else {
    for (var gki = 0; gki < groupKeys.length; gki++) {
      var gk = groupKeys[gki];
      var gItems = gear.groups[gk] || [];
      var gWt = 0;
      for (var gii = 0; gii < gItems.length; gii++) if (gItems[gii].packed) gWt += gItems[gii].wt;
      // Same owner as the packed list below (GearPackCore's `_catIcon`): a
      // header that claims "Clothing" while wearing a backpack contradicted the
      // rows underneath it, which draw each item's real visual.
      var allCatIco = '';
      try { allCatIco = _catIcon(gk) || ''; } catch (_) { allCatIco = ''; }
      gearGroupsHtml += '<div class="atf-gear-group">' +
        '<div class="atf-gear-group-hd"><span>' + (allCatIco ? allCatIco + ' ' : '') + _esc(gk) + '</span><span style="color:#64748b; font-size:10px;">' + _fmtWt(gWt) + ' packed</span></div>';
      for (var gij = 0; gij < gItems.length; gij++) {
        var gi = gItems[gij];
        var badgeTxt, badgeStyle;
        if (gi.badge === 'must') { badgeTxt = '⚠ REQUIRED'; badgeStyle = 'background:rgba(244,63,94,0.15); border:1px solid rgba(244,63,94,0.35); color:#fda4af; font-size:9px; font-weight:800; padding:1px 5px; border-radius:4px;'; }
        else if (gi.badge === 'auto') { badgeTxt = 'AUTO'; badgeStyle = 'background:rgba(245,158,11,0.15); border:1px solid rgba(245,158,11,0.35); color:#fde68a; font-size:9px; font-weight:800; padding:1px 5px; border-radius:4px;'; }
        else if (gi.type === 'worn') { badgeTxt = 'Worn'; badgeStyle = 'font-size:9.5px; color:#f59e0b; font-weight:700;'; }
        else if (gi.type === 'cons') { badgeTxt = 'Consumable'; badgeStyle = 'font-size:9.5px; color:#a855f7; font-weight:700;'; }
        else { badgeTxt = _fmtWt(gi.wt); badgeStyle = 'font-family:monospace; font-size:10px; color:#94a3b8;'; }
        gearGroupsHtml += '<div class="atf-gear-item" data-weight="' + gi.wt + '" data-type="' + gi.type + '" data-name="' + _esc(gi.name) + '">' +
          (gi.visual ? '<span class="atf-gear-ico" aria-hidden="true">' + gi.visual + '</span>' : '') +
          '<div class="atf-gear-main"><div class="atf-gear-chk' + (gi.packed ? ' checked' : '') + '"></div><span class="atf-gear-item-name">' + _esc(gi.name) + '</span></div>' +
          '<span style="' + badgeStyle + '">' + _esc(badgeTxt) + '</span>' +
          '</div>';
      }
      gearGroupsHtml += '</div>';
    }
  }

  // v2 Active state: status-first pack card with missing-items surfacing,
  // max-height scroll, and no Optimize button.
  var packedPct = gear.total > 0 ? Math.round((gear.packedCount / gear.total) * 100) : 0;
  var missingItems = gear.items.filter(function (it) { return it.badge === 'must' && !it.packed; });
  var packedItems = gear.items.filter(function (it) { return it.packed; });
  var missingItemsHtml = '';
  for (var mi = 0; mi < missingItems.length; mi++) {
    var mit = missingItems[mi];
    missingItemsHtml += '<div class="gp2-row gp2-missing-row">' +
      '<span class="ico">⚠️</span>' +
      '<span class="name">' + _esc(mit.name) + '</span>' +
      '<span class="badge badge-must">' + _esc(_t('widget.activeTrip.gear.badgeMust', 'MUST')) + '</span>' +
      '<span class="meta">' + _esc(_t('widget.activeTrip.gear.notPacked', 'NOT PACKED')) + '</span>' +
    '</div>';
  }
  var packedGroupsHtml = '';
  var packedGroupKeys = Object.keys(gear.groups).filter(function (k) {
    return gear.groups[k].some(function (it) { return it.packed; });
  });
  if (packedGroupKeys.length === 0 && packedItems.length === 0) {
    packedGroupsHtml = '<div class="gp2-empty">' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.activeTrip.noItemsPackedYet', 'No items packed yet — tap rows below to add them to your pack.')) || 'No items packed yet — tap rows below to add them to your pack.')) + '</div>';
  } else {
    for (var pgi = 0; pgi < packedGroupKeys.length; pgi++) {
      var pgk = packedGroupKeys[pgi];
      var pgItems = gear.groups[pgk].filter(function (it) { return it.packed; });
      // The GROUP'S OWN category icon, not a generic 🎒 on every header. It read
      // "bag" about six different things — and this pane already draws each
      // row's real `_itemVisual`, so a header claiming "Clothing" while wearing a
      // backpack contradicted the list underneath it. Same owner as the Gear
      // Pack card's category headers: GearPackCore's `_catIcon`.
      var groupCatIco = '';
      try { groupCatIco = _catIcon(pgk) || ''; } catch (_) { groupCatIco = ''; }
      packedGroupsHtml += '<div class="atf-gear-group">' +
        '<div class="atf-gear-group-hd"><span>' + (groupCatIco ? groupCatIco + ' ' : '') + _esc(pgk) + ' (' + pgItems.length + ')</span></div>';
      for (var pgi2 = 0; pgi2 < pgItems.length; pgi2++) {
        var pgiItem = pgItems[pgi2];
        // A CLASS, never an inline style string. The weight variant used to be
        // `style="atf-gear-wt"` — the class name INSIDE the style attribute,
        // which reads as no styling at all — because every variant here was one
        // interpolated CSS string and the fifth was a class wearing the wrong
        // clothes. All five live in the stylesheet now, where a printer, a dark
        // mode and a re-skin can reach them.
        var pgiBadgeTxt, pgiBadgeCls;
        if (pgiItem.badge === 'must') { pgiBadgeTxt = '⚠ REQUIRED'; pgiBadgeCls = 'atf-badge-req'; }
        else if (pgiItem.badge === 'auto') { pgiBadgeTxt = 'AUTO'; pgiBadgeCls = 'atf-badge-auto'; }
        else if (pgiItem.type === 'worn') { pgiBadgeTxt = 'Worn'; pgiBadgeCls = 'atf-badge-worn'; }
        else if (pgiItem.type === 'cons') { pgiBadgeTxt = 'Consumable'; pgiBadgeCls = 'atf-badge-cons'; }
        else { pgiBadgeTxt = _fmtWt(pgiItem.wt); pgiBadgeCls = 'atf-gear-wt'; }
        // A control, not a div: it packs and unpacks on activation, so it owes
        // the keyboard Enter/Space and an announced pressed state. It carried
        // `cursor:pointer` and nothing else, which is a mouse-only affordance
        // on the one row in this pane that writes.
        packedGroupsHtml += '<div class="atf-gear-item" role="button" tabindex="0" aria-pressed="' + (pgiItem.packed ? 'true' : 'false') + '"'
          + ' data-weight="' + pgiItem.wt + '" data-type="' + pgiItem.type + '" data-name="' + _esc(pgiItem.name) + '">' +
          (pgiItem.visual ? '<span class="atf-gear-ico" aria-hidden="true">' + pgiItem.visual + '</span>' : '') +
          '<div class="atf-gear-main"><div class="atf-gear-chk' + (pgiItem.packed ? ' checked' : '') + '"></div><span class="atf-gear-item-name">' + _esc(pgiItem.name) + '</span></div>' +
          '<span class="' + pgiBadgeCls + '">' + _esc(pgiBadgeTxt) + '</span>' +
        '</div>';
      }
      packedGroupsHtml += '</div>';
    }
  }

  /* One tile. Built here rather than pasted six times: the grid only holds
   * together if the tiles are IDENTICAL in shape, and a hand-copied row is how a
   * label stops being escaped, a tone class stops being applied, and the sixth
   * tile ends up a pixel narrower than the other five. The tone is a CLASS
   * (`green` / `red` / …), never an inline colour — same rule as the audit hero
   * above, and for the same reason: the number and its panel must not disagree
   * about what they are saying. */
  /* How many columns the metrics grid should use, from how many tiles it has.
   *
   * `ceil(n / 2)` is the most even TWO-row split there is: six tiles → 3 + 3,
   * seven → 4 + 3, eight → 4 + 4. A fixed column count cannot be even at both
   * six and seven, and the Dead Weight tile is conditional, so both happen in
   * normal use. Clamped to 2..4 so a future tile cannot squeeze the labels
   * below a readable width, and floored at 2 so a two-tile card is not one
   * enormous row. */
  var _gp2MetricCols = function (tilesHtml) {
    var n = (String(tilesHtml || '').match(/class="gp2-tile"/g) || []).length;
    if (n < 1) return 2;
    return Math.max(2, Math.min(4, Math.ceil(n / 2)));
  };

  var gearTile = function (id, label, value, tone) {
    return '<div class="gp2-tile"><div class="gp2-tile-lbl">' + _esc(label) + '</div>'
      + '<div class="gp2-tile-val ' + (tone || '') + '" id="' + id + '">' + _esc(value) + '</div></div>';
  };

  // Active-state dead weight pre-compute (feeds the tile + the summary, and
  // is re-computed by the toggle wiring on every click).
  //
  // The map is read through the pack's normalised seam (GearPackCore exports
  // _usedKeyMap/_usedKeyValue for exactly this): the decision is stored under
  // the CHECKLIST's spelling, so a raw `usedState[item.name]` lookup missed
  // every decorated key and this audit reported 0 g of dead weight while the
  // rows below it showed items marked unused.
  var activeUsedState = _usedKeyMap(_getUsedState());
  var activeDeadG = 0;
  var activeDeadCount = 0;
  for (var adi = 0; adi < gear.items.length; adi++) {
    var adiItem = gear.items[adi];
    if (!adiItem.packed) continue;
    if (_usedKeyValue(activeUsedState, adiItem.name) === false) {
      activeDeadG += adiItem.wt;
      activeDeadCount++;
    }
  }

  // Once the pack is FULL, the packing controls have nothing left to do: the
  // only open question on the trail is what was carried and never used. So the
  // pane leads with the Dead Weight Audit (its weight IS the headline number)
  // and demotes the now-settled pack status to one quiet line.
  //
  // While packing is INCOMPLETE nothing is reordered: there the open question
  // genuinely is "what is still missing", so the status block keeps the lead
  // position. (The "✓ Pack All" button this used to mention was removed at the
  // user's request — "Open Gear Pack" is the action row's only control now.)
  var packComplete = gear.total > 0 && packedPct >= 100;
  var dwHeadline = activeDeadG > 0
    ? _fmtWt(activeDeadG) + ' (' + activeDeadCount + ' ' + _t('widget.gearpack.dw.unused', 'unused') + ')'
    : '0 g · ' + _t('widget.gearpack.dw.none', 'No dead weight');
  // Tone is carried by the class (`.has-dead`), not by an inline background —
  // an inline `background` shorthand would override the gradient and there is
  // no second statement of this fact allowed (the same rule the pack count
  // broke on).
  var dwBorder = activeDeadG > 0 ? 'rgba(239,68,68,0.28)' : 'rgba(16,185,129,0.28)';
  var packStatusBlock =
      '<div class="gp2-status' + (packedPct < 100 ? ' warn' : '') + '">' +
        '<div class="gp2-pct' + (packedPct < 100 ? ' warn' : '') + '">' + packedPct + '%</div>' +
        '<div class="gp2-status-meta"><b>' + gear.packedCount + ' / ' + gear.total + ' items</b> packed for this trip<br>' + _fmtWt(gearTotalWt) + ' pack weight</div>' +
      '</div>';
  var packStatusQuiet =
      '<div class="gp2-status gp2-status--quiet">' +
        '<div class="gp2-status-meta"><b>' + gear.packedCount + ' / ' + gear.total + ' items</b> packed · ' + _fmtWt(gearTotalWt) + '</div>' +
      '</div>';
  // The audit hero. Its weight is the number the trip actually cares about
  // once packing is done, so it is sized as a hero rather than a caption.
  var dwBlock =
      '<div class="gp2-dw' + (activeDeadG > 0 ? ' has-dead' : '') + '" style="border-color:' + dwBorder + ';">' +
        '<div class="gp2-dw-head">' +
          '<span class="gp2-dw-title">⚖️ ' + _esc(_t('widget.gearpack.dw.title', 'Dead Weight Audit')) + '</span>' +
          '<span class="gp2-dw-val" id="atf-dw-status">' + dwHeadline + '</span>' +
        '</div>' +
        '<div class="gp2-dw-sub">' +
          (activeDeadG > 0
            ? _esc(_t('widget.gearpack.dw.hintUsed', 'Mark anything you carried but did not need — it comes off next trip’s list.'))
            : (packComplete
                ? _esc(_t('widget.gearpack.dw.hintEmpty', 'Nothing marked unused yet. Mark anything you carried but did not need and it comes off next trip’s list.'))
                : _esc(_t('widget.gearpack.dw.hintNoItems', 'Mark items you carried but did not need or use on trail to optimize your pack for next time.')))) +
        '</div>' +
      '</div>';

  /* The metric tiles, as a VALUE rather than part of the markup string — so the
     grid can state the split they need instead of the CSS guessing. Six tiles
     are 3 + 3 (even); the same six in a fixed 4-wide grid are 4 + 2 with two
     empty cells beside the last pair. */
  var activeMetricTiles =
      gearTile('atf-g-tot', _t('widget.activeTrip.gear.tileTotal', 'Total'), _fmtWt(gearTotalWt), 'accent') +
      gearTile('atf-g-base', _t('widget.activeTrip.gear.tileBase', 'Base'), _fmtWt(gear.baseG), 'green') +
      gearTile('atf-g-worn', _t('widget.activeTrip.gear.tileWorn', 'Worn'), _fmtWt(gear.wornG), '') +
      gearTile('atf-g-cons', _t('widget.activeTrip.gear.tileConsum', 'Consum.'), _fmtWt(gear.consG), 'purple') +
      // USED / UNUSED: the two halves of the audit, as COUNTS. The Dead Weight
      // tile answers the same question in grams ("how much did I regret
      // carrying"), and it only appears once something is flagged — so a reader
      // with nothing flagged had no way to see that the review was clean.
      // "0 unused" is that answer, and it is not the grams restated: three
      // unused socks and one unused tent are both "480 g".
      //
      // Counted from the SAME canonical map the grams come from, and "used" is
      // what is left after the flagged rows: an item nobody flagged is not a
      // claim that it was used, but it is not dead weight either.
      gearTile('atf-g-used', _t('widget.activeTrip.gear.tileUsed', 'Used'), String(gear.packedCount - activeDeadCount), 'green') +
      gearTile('atf-g-unused', _t('widget.activeTrip.gear.tileUnused', 'Unused'), String(activeDeadCount), activeDeadCount > 0 ? 'red' : '') +
      (activeDeadG > 0 ? gearTile('atf-g-dead', _t('widget.activeTrip.gear.tileDead', 'Dead Wt'), _fmtWt(activeDeadG), 'red') : '');

  var activeGearPaneHtml =
    '<div class="atf-gear-v2">' +
      (packComplete ? dwBlock + packStatusQuiet : packStatusBlock + dwBlock) +
      '<div class="gp2-metrics" style="--gp2-cols:' + _gp2MetricCols(activeMetricTiles) + '">' + activeMetricTiles +
      '</div>' +
      (missingItems.length > 0 ? '<div class="gp2-section missing">' + _esc(_t('widget.activeTrip.gear.missingRequired', 'Missing — REQUIRED')) + '</div>' + missingItemsHtml : '') +
      '<div class="gp2-list">' + (packedGroupsHtml || '<div class="gp2-empty">' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.activeTrip.noItemsPackedYet', 'No items packed yet — tap rows below to add them to your pack.')) || 'No items packed yet — tap rows below to add them to your pack.')) + '</div>') + '</div>' +
      '<div class="gp2-actions">' +
        // (No "✓ Pack All" button here: removed at the user's request. The
        // active pane is a summary — packing happens on the Gear Pack surface,
        // which "Open Gear Pack" below opens. The `#atf-pack-all` handler stays
        // wired for the pre-deploy pane's own Pack All button.)
        '<button type="button" class="gp2-btn gp2-btn-ghost" id="atf-open-gear-pack">🎒 '
        + _esc(_t('widget.activeTrip.gear.openPack', 'Open Gear Pack')) + '</button>' +
      '</div>' +
    '</div>';

  // Completed state: the checklist is closed — a read-only pack summary with
  // the trail's Dead Weight audit totals (no Pack All/Reset actions left).
  // Same normalised read as the active pane above.
  var usedState = _usedKeyMap(_getUsedState());
  var deadG = 0;
  var deadItemsCount = 0;
  for (var dgi = 0; dgi < gear.items.length; dgi++) {
    var dgiItem = gear.items[dgi];
    if (!dgiItem.packed) continue;
    if (_usedKeyValue(usedState, dgiItem.name) === false) {
      deadG += dgiItem.wt;
      deadItemsCount++;
    }
  }
  var completeGearPaneHtml = '<div class="atf-gear-v2">' +
      '<div class="gp2-status">' +
        '<div class="gp2-pct">' + Math.round(gear.pct) + '%</div>' +
        '<div class="gp2-status-meta"><b>' + gear.packedCount + ' / ' + gear.total + ' items</b> packed for this trip<br>' + _fmtWt(gearTotalWt) + ' pack weight</div>' +
      '</div>' +
      '<div class="gp2-metrics">' +
        '<div class="gp2-tile"><div class="gp2-tile-lbl">' + _esc(_t('widget.activeTrip.gear.tileTotal', 'Total')) + '</div><div class="gp2-tile-val accent">' + _fmtWt(gearTotalWt) + '</div></div>' +
        '<div class="gp2-tile"><div class="gp2-tile-lbl">' + _esc(_t('widget.activeTrip.gear.tileBase', 'Base')) + '</div><div class="gp2-tile-val green">' + _fmtWt(gear.baseG) + '</div></div>' +
        '<div class="gp2-tile"><div class="gp2-tile-lbl">' + _esc(_t('widget.activeTrip.gear.tileWorn', 'Worn')) + '</div><div class="gp2-tile-val">' + _fmtWt(gear.wornG) + '</div></div>' +
        '<div class="gp2-tile"><div class="gp2-tile-lbl">' + _esc(_t('widget.activeTrip.gear.tileConsum', 'Consum.')) + '</div><div class="gp2-tile-val purple">' + _fmtWt(gear.consG) + '</div></div>' +
        (deadG > 0 ? '<div class="gp2-tile"><div class="gp2-tile-lbl">' + _esc(_t('widget.activeTrip.gear.tileDead', 'Dead Wt')) + '</div><div class="gp2-tile-val red">' + _fmtWt(deadG) + '</div></div>' : '') +
      '</div>' +
      '<div class="gp2-list">' + packedGroupsHtml + '</div>' +
      '<div class="atf-wrap-box' + (deadG > 0 ? ' warn' : '') + '">' +
        '<b>' + _esc(_t('widget.activeTrip.status.tripComplete', 'Trip complete')) + '</b>' +
        '<span>' + _esc(_t('widget.activeTrip.gear.wrapLinePacked', 'Packed {packed} of {total} items')
          .replace('{packed}', String(gear.packedCount)).replace('{total}', String(gear.total))) + ' · '
          + (deadG > 0
            ? _esc(_t('widget.activeTrip.gear.wrapDead', '{count} marked unused ({wt})')
                .replace('{count}', String(deadItemsCount)).replace('{wt}', _fmtWt(deadG)))
            : _esc(_t('widget.activeTrip.gear.wrapClean', 'no items marked unused on trail'))) + '.</span>' +
      '</div>' +
      '<button type="button" class="atf-sub-btn" id="atf-complete-summary" style="flex:none;width:100%;">📊 ' + _esc(_t('widget.activeTrip.gear.openSummary', 'Open Trip Summary')) + '</button>' +
    '</div>';

  // Route pane → real waypoint rows (or a neutral empty state).
  var routeWpsHtml = '';
  if (routeWps.length === 0) {
    // Reached only when the trip has NO placed point at all (no start, no
    // destination, nothing between them) — a manual trip with a start and a
    // destination now lists its own chain above, so this copy no longer tells
    // the user to go load a saved route they may not want.
    routeWpsHtml = '<div class="atf-rt-empty">'
      + _esc(_t('widget.activeTrip.route.empty', 'No stops yet — add a start and a destination in the trip designer.')) + '</div>';
  } else {
    // The whole route's duration, read ONCE, so each leg's share is priced from
    // the same figure the Duration tile states (no second estimate here).
    var _routeDurSec = null;
    try {
      var _RHdur = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
      if (_RHdur && typeof _RHdur.routeDurationDisplay === 'function') {
        var _durDisp = _RHdur.routeDurationDisplay(route || {});
        if (_durDisp && typeof _durDisp.sec === 'number' && _durDisp.sec > 0) _routeDurSec = _durDisp.sec;
      }
    } catch (_) { _routeDurSec = null; }
    var _fmtLegTime = function (sec) {
      if (!(sec > 0)) return '';
      try {
        var H = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
        if (H && typeof H.fmtDuration === 'function') return H.fmtDuration(sec);
      } catch (_) { /* fall through */ }
      var h = Math.floor(sec / 3600);
      var m = Math.round((sec % 3600) / 60);
      return h > 0 ? (h + 'h ' + (m < 10 ? '0' : '') + m + 'm') : (m + 'm');
    };
    for (var wpi = 0; wpi < routeWps.length; wpi++) {
      var rw = routeWps[wpi];
      // Role-based markers only (real semantics, user request): start 🅰️,
      // final stop 🏁, every intermediate waypoint a neutral 📍 — never a
      // position-cycle that pretends a waypoint is 💧/⛺ when the route
      // carries no type metadata.
      var isLastWp = wpi === routeWps.length - 1;
      var ic = wpi === 0 ? '🚩' : (isLastWp ? '🏁' : '📍');
      var wpIcoCls = wpi === 0 ? ' atf-wp-ico--start' : (isLastWp ? ' atf-wp-ico--end' : ' atf-wp-ico--mid');
      // › BETWEEN stops (user request 2026-11-21): the badge and the time state
      // the LEG this row closes — the climb or descent from the previous stop
      // and how long that leg takes — not the running total from the trailhead.
      // A leg with no data stays silent; nothing is estimated from zero.
      var wpPrevElev = (wpi > 0 && routeWps[wpi - 1] && routeWps[wpi - 1].elev != null) ? routeWps[wpi - 1].elev : null;
      var dElev = (rw.elev != null && wpPrevElev != null && wpi > 0) ? Math.round(rw.elev - wpPrevElev) : null;
      var elevBadge = dElev != null ? ' <span class="atf-wp-delta' + (dElev >= 0 ? ' atf-wp-delta--up' : ' atf-wp-delta--down') + '">(' + (dElev >= 0 ? '+' : '') + dElev + ' m)</span>' : '';
      var wpPrevDist = (wpi > 0 && routeWps[wpi - 1] && routeWps[wpi - 1].dist != null) ? routeWps[wpi - 1].dist : null;
      var legKm = (rw.dist != null && wpPrevDist != null) ? Math.max(0, rw.dist - wpPrevDist) : null;
      var legTimeTxt = '';
      if (legKm != null && _routeDurSec && routeDist != null && routeDist > 0) {
        var _legTxt = _fmtLegTime(Math.round((legKm / routeDist) * _routeDurSec));
        if (_legTxt) legTimeTxt = '<span class="atf-wp-leg">~' + _esc(_legTxt) + '</span>';
      }
      var wpMeta = '';
      if (rw.dist != null) wpMeta += _fmtKm(rw.dist) + elevBadge;
      else if (elevBadge) wpMeta += elevBadge.trim();
      if (legTimeTxt) wpMeta += (wpMeta ? ' ' : '') + legTimeTxt;
      routeWpsHtml += '<div class="atf-wp-row"><div class="atf-wp-left"><span class="atf-wp-ico' + wpIcoCls + '">' + ic + '</span>' +
        '<div><strong>' + _esc(rw.name) + '</strong>' +
        (wpMeta ? '<div class="atf-wp-meta">' + wpMeta + '</div>' : '') +
        '</div></div>' +
        (rw.elev != null ? '<div class="atf-wp-elev-wrap"><div class="atf-wp-elev">' + Math.round(rw.elev) + ' m</div></div>' : '') +
        '</div>';
    }
  }

  function _atfOfflineReadinessHtml() {
    // Offline & freshness card is not shown in Active Trip; the footer shows a
    // simple "Ready offline" line instead when offline support is enabled.
    return '';
  }

  function _atfOfflineReadyFooterHtml() {
    try {
      if (typeof window !== 'undefined' && typeof window.isOfflineSupportAllowed === 'function' && !window.isOfflineSupportAllowed()) {
        return '';
      }
    } catch (_) { /* show by default if check unavailable */ }
    var label = _t('designer.offline.verdict.ready', 'Ready offline');
    return '<div class="atf-offline-ready" data-i18n="designer.offline.verdict.ready">' + _esc(label) + '</div>';
  }

  function _atfHydrateOfflineCard(rootEl) {
    try {
      if (!rootEl || typeof rootEl.querySelector !== 'function') return;
      var card = rootEl.querySelector('#td-canvas-offline');
      if (card) card.hidden = true;
    } catch (_) { /* never break the view */ }
  }

  // Compact card mode (Focus-grid slot on the depart/start step, user
  // request): head + Go/No-Go pillars + launch CTA, reusing the full
  // widget's classes/styles. The full tabbed panel is reserved for the
  // right inspector (which mounts without props.compact).
  if (props.compact) {
    var _roleLabel = _wpRole === 'destination' ? _t('widget.activeTrip.role.destination', 'Destination') : (_wpRole === 'trip' ? _t('widget.activeTrip.role.trip', 'Trip') : _t('widget.activeTrip.role.start', 'Start'));
    var compactHtml =
      '<div class="atf-widget atf-compact">' +
        '<div class="atf-head">' +
          '<div class="atf-title"><span class="emoji">' + atfHeadIco + '</span> ' + _atfPlaceDoorHtml(atfHeadName, atfTitlePlace.lat, atfTitlePlace.lon) + '</div>' +
          '<span class="atf-badge' + (atfBadge.cls ? ' ' + atfBadge.cls : '') + '"><span class="dot" aria-hidden="true"></span> ' + _esc(atfBadge.label) + '</span>' +
        '</div>' +
        '<div class="atf-body">' +
          // Trip status strip (user request): countdown / live elapsed +
          // next waypoint at a glance on the Focus card.
          '<div class="atf-status atf-status--compact">' +
            '<span class="atf-status-hero-sm">' + _esc(statusBig) + '</span>' +
            (statusSubCompact ? '<span class="atf-status-sub-sm">' + _esc(statusSubCompact) + '</span>' : '') +
          '</div>' +
          (wxEnabled ? condCompactHtml : '') +
          (state !== 'active' ? '<div class="atf-card" style="--atf-acc:#10b981;">' +
            '<div class="atf-card-head">' +
              '<span class="atf-card-title"><span class="atf-chip">🟢</span> <span data-i18n="widget.activeTrip.goNoGo.title">' + _esc(_t('widget.activeTrip.goNoGo.title', 'Pre-Trail Go / No-Go')) + '</span></span>' +
              '<span class="atf-card-action" style="color:#10b981;">' + _esc(goAction) + '</span>' +
            '</div>' +
            '<div class="atf-gonogo-grid">' +
              '<div class="atf-pillar" data-pillar="weather"><div class="atf-p-icon">' + ((window.UL_ICONS || {}).svgCloudSun || '') + '</div><div class="atf-p-title" data-i18n="widget.activeTrip.pillar.weather">' + _esc(_t('widget.activeTrip.pillar.weather', 'Weather')) + '</div><div class="atf-p-val">' + _esc(weatherVal) + '</div></div>' +
              '<div class="atf-pillar" data-pillar="gear"><div class="atf-p-icon">🎒</div><div class="atf-p-title" data-i18n="widget.activeTrip.pillar.gear">' + _esc(_t('widget.activeTrip.pillar.gear', 'Gear')) + '</div><div class="atf-p-val">' + _esc(gearVal) + '</div></div>' +
              '<div class="atf-pillar" data-pillar="safety"><div class="atf-p-icon">👥</div><div class="atf-p-title" data-i18n="widget.activeTrip.pillar.safety">' + _esc(_t('widget.activeTrip.pillar.safety', 'Safety')) + '</div><div class="atf-p-val">' + _esc(safetyVal) + '</div></div>' +
              '<div class="atf-pillar" data-pillar="prep"><div class="atf-p-icon">✅</div><div class="atf-p-title" data-i18n="widget.activeTrip.pillar.prep">' + _esc(_t('widget.activeTrip.pillar.prep', 'Prep')) + '</div><div class="atf-p-val">' + _esc(prepVal) + '</div></div>' +
            '</div>' +
          '</div>' : '') +
          _atfOfflineReadinessHtml() +
        '</div>' +
        '<div class="atf-footer">' +
          (state === 'active' ? '' : '<button type="button" class="atf-launch-btn' + (launchReview ? ' atf-launch-btn--review' : '') + '"' + (state === 'complete' ? ' style="display:none;"' : '') + '>' +
            (launchReview ? '⚠️ ' + _esc(_t('at.footer.startTripShort', 'START TRIP')) : '🚀 ' + _esc(_t('at.footer.startTripShort', 'START TRIP'))) +
          '</button>') +
          _atfOfflineReadyFooterHtml() +
        '</div>' +
      '</div>';
    slotEl.innerHTML = compactHtml;
    _wireAtfPlaceDoors(slotEl);
    var compactLaunch = slotEl.querySelector('.atf-launch-btn');
    if (compactLaunch) {
      compactLaunch.addEventListener('click', function () {
        _atfDeployOrReview();
      });
    }
    // Compact conditions strip review CTA (2026-09 audit pass): the Focus
    // card's Review button opens the same canonical dialog.
    try {
      var ccReview = slotEl.querySelector ? slotEl.querySelector('.atf-cc-review') : null;
      if (ccReview && ccReview.addEventListener && typeof window !== 'undefined' && typeof window.atReviewHazards === 'function') {
        ccReview.addEventListener('click', function () {
          try { window.atReviewHazards(); } catch (_) {}
        });
      }
    } catch (_) { /* best-effort */ }
    try { _atfHydrateOfflineCard(slotEl); } catch (_) {}
    return;
  }

  // Trip Dialer companion card (user request): the canonical readiness card
  // renders at the top of the briefing column in every trip state.
  var companionCardHtml = _companionCardHtml(draft, state, wData, {
    clock: statusBig,
    returnLabel: (statusWin && statusWin.label) || '',
    // The card states the projection on the same row as the plan; the value is
    // the trip's own (the card computes from the progress it prints), so only
    // the planned end is passed as context.
    plannedEndMs: (statusWin && statusWin.endMs) || 0,
    checkinLabel: _t('widget.activeTrip.companion.checkIn', 'Check in'),
    routeTab: tabRouteOn
  });
  // Does the companion card own the progress + next-stop rows? When it renders,
  // yes: the route tab then states only what the companion cannot (the route's
  // own measurement, the legs, the check-in action).
  var _companionOwnsProgress = !!companionCardHtml;

  var _roleLabelFull = _wpRole === 'destination' ? _t('widget.activeTrip.role.destination', 'Destination') : (_wpRole === 'trip' ? _t('widget.activeTrip.role.trip', 'Trip') : _t('widget.activeTrip.role.start', 'Start'));
  // Tabs Bar — plugin-gated (user request): tabs whose owning plugin is
  // disabled are omitted entirely, mirroring the stepper skipping the step and
  // the rail dropping the button.
  //
  // ONE tab is not a choice: when Gear and Route are both gated off the strip
  // was a single selected pill above the cards, saying "you are here" to a
  // reader who never had anywhere else to go (user request 2026-11: "if only 1
  // tab we can hide it"). The bar is therefore built only when at least two
  // tabs survive the plugin gates — the panes and their ids are untouched, so a
  // surface that still activates one of them by name keeps working.
  var tabsBarHtml = '';
  var _atfTabIco = function (name, fallback) {
    var ico = (typeof window !== 'undefined' && window.UL_ICONS && window.UL_ICONS[name]) ? window.UL_ICONS[name] : fallback;
    return '<span class="atf-tab-ico" aria-hidden="true">' + ico + '</span> ';
  };
  var _atfTabLabelText = function (s) {
    return String(s || '').replace(/^[\s\uFE0F\u200D\p{Extended_Pictographic}\p{Emoji_Presentation}]+/gu, '').trim();
  };
  var _atfBriefingLabel = _atfTabLabelText(state === 'active' ? _t('widget.activeTrip.tab.status', 'Status') : (state === 'complete' ? _t('widget.activeTrip.tab.summary', 'Summary') : _t('widget.activeTrip.tab.briefing', 'Briefing')));
  var _atfGearLabel = _atfTabLabelText(state === 'active' ? _t('widget.activeTrip.tab.deadWeight', 'Dead Weight') : (state === 'complete' ? _t('widget.activeTrip.tab.packReport', 'Pack Report') : _t('widget.activeTrip.tab.gearPack', 'Gear Pack')));
  var tabButtonsHtml = '<button type="button" class="atf-tab active" data-atf-tab="briefing">' + _atfTabIco('svgBarChart', '📊') + _esc(_atfBriefingLabel) + '</button>';
  // The Dead Weight tab is gone on trail (user request 2026-11: "hide or
  // remove Dead Weight"). The pane and its handlers stay in place for the
  // pre-deploy Gear Pack and the completed Pack Report, which still need that
  // markup; only the on-trail tab is withheld, so no active trip offers a
  // weight audit in the middle of a walk.
  if (tabGearOn && state !== 'active') {
    var _gearTabIcon = state === 'active' ? _atfTabIco('svgScale', '⚖️') : _atfTabIco('svgBackpack', '');
    tabButtonsHtml += '<button type="button" class="atf-tab" data-atf-tab="gear">' + _gearTabIcon + _esc(_atfGearLabel) + '</button>';
  }
  if (tabRouteOn) {
    tabButtonsHtml += '<button type="button" class="atf-tab" data-atf-tab="route">' + _atfTabIco('svgGlobe', '🌍') + _esc(_t('widget.activeTrip.tab.route', 'Route & Stops')) + '</button>';
  }
  // The Active Trip SIDE panel merges this row into its own Briefing /
  // Timeline strip (user request 2026-11): on trail the widget's Status tab
  // and the side Briefing tab said the same thing, so the bar is not rendered
  // there — the side strip carries Briefing, Timeline and Route & Stops, and
  // activates this pane through `__atfActivateTab`.
  var _atfEmbeddedActive = !!(props && props.embedded) && state === 'active';
  if (!_atfEmbeddedActive && (tabButtonsHtml.match(/data-atf-tab=/g) || []).length > 1) {
    tabsBarHtml = '<div class="atf-tabs-bar">' + tabButtonsHtml + '</div>';
  }
  var html =
    '<div class="atf-widget' + (props && props.embedded ? ' atf-embedded' : '') + '" data-atf-active-tab="briefing">' +
      
      // Header
      '<div class="atf-head">' +
        '<div class="atf-title"><span class="emoji">' + atfHeadIco + '</span> ' + _atfPlaceDoorHtml(atfHeadName, atfTitlePlace.lat, atfTitlePlace.lon) + '</div>' +
        '<span class="atf-badge' + (atfBadge.cls ? ' ' + atfBadge.cls : '') + '"><span class="dot" aria-hidden="true"></span> ' + _esc(atfBadge.label) + '</span>' +
      '</div>' +

      tabsBarHtml +

      // Body Panes
      '<div class="atf-body">' +
        '<div class="atf-card">' +

          // TAB 1: BRIEFING COMPOSITE
          '<div class="atf-tab-pane active" id="atf-pane-briefing">' +

          // Trip Status summary (user request): the first thing the user
          // sees is the mission status — countdown + itinerary meta before
          // launch, live elapsed + next waypoint + route/hydration
          // summaries while on trail.
          statusCardHtml +

          // Per-day pills (user request 2026-09): All / D1 / D2 … below
          // the tabs so a multi-day trip can be read day by day. Mirrors
          // the JournalFullWidget day pills; active pill narrows the
          // Conditions card to that day (see the pill wiring below).
          // Trip Dialer companion card (user request): the same readiness card
          // the Briefing side panel shows — phase pill, readiness bar, pillar
          // radar, top blocker and departs/crew/gear telemetry. It reads as the
          // pane's SUMMARY, so it sits ABOVE the Conditions card below rather
          // than after it (user request): "what's holding me back" belongs
          // before the readings it is holding you back from.
          // The strip rides INSIDE the companion card when that card renders
          // (it is handed to the renderer as `onTrailHtml`); it only stands
          // alone when there is no card to put it in (plugin off, no bridge).
          ((companionCardHtml || activeStatusHtml) ? '<div class="atf-companion-host">' + (companionCardHtml || activeStatusHtml) + '</div>' : '') +



          // NOTE: no separate "Next Waypoint" card here (user request) — it is
          // folded into the Trip Status card at the top of this pane, so the
          // active-trip panes carry ONE summary card instead of two.

          // Go / No-Go Radar (real values)
          (state !== 'active' ? '<div class="atf-card" style="--atf-acc:#10b981;">' +
            '<div class="atf-card-head">' +
              '<span class="atf-card-title"><span class="atf-chip">🟢</span> <span data-i18n="widget.activeTrip.goNoGo.title">' + _esc(_t('widget.activeTrip.goNoGo.title', 'Pre-Trail Go / No-Go')) + '</span></span>' +
              '<span class="atf-card-action" style="color:#10b981;">' + _esc(goAction) + '</span>' +
            '</div>' +
            '<div class="atf-gonogo-grid">' +
              '<div class="atf-pillar" data-pillar="weather"><div class="atf-p-icon">' + ((window.UL_ICONS || {}).svgCloudSun || '') + '</div><div class="atf-p-title" data-i18n="widget.activeTrip.pillar.weather">' + _esc(_t('widget.activeTrip.pillar.weather', 'Weather')) + '</div><div class="atf-p-val">' + _esc(weatherVal) + '</div></div>' +
              '<div class="atf-pillar" data-pillar="gear"><div class="atf-p-icon">🎒</div><div class="atf-p-title" data-i18n="widget.activeTrip.pillar.gear">' + _esc(_t('widget.activeTrip.pillar.gear', 'Gear')) + '</div><div class="atf-p-val" id="atf-p-gear-val">' + _esc(gearVal) + '</div></div>' +
              '<div class="atf-pillar" data-pillar="safety"><div class="atf-p-icon">👥</div><div class="atf-p-title" data-i18n="widget.activeTrip.pillar.safety">' + _esc(_t('widget.activeTrip.pillar.safety', 'Safety')) + '</div><div class="atf-p-val">' + _esc(safetyVal) + '</div></div>' +
              '<div class="atf-pillar" data-pillar="prep"><div class="atf-p-icon">✅</div><div class="atf-p-title" data-i18n="widget.activeTrip.pillar.prep">' + _esc(_t('widget.activeTrip.pillar.prep', 'Prep')) + '</div><div class="atf-p-val">' + _esc(prepVal) + '</div></div>' +
            '</div>' +
            '<div class="atf-info-box" id="atf-pillar-info-box"></div>' +
          '</div>' : '') +

          // NO route-map card here, deliberately (user request). The route's
          // GEOMETRY and its TOTAL distance render in exactly ONE place — the
          // Focus-grid Trip Route widget (`slot-trip-route-at`, its own live
          // Leaflet preview + stats) — so this column draws no SVG preview with
          // its own distance badge. Nothing is left unreachable by its removal:
          // the itinerary is this widget's own 🌍 Route & Waypoints tab (one tap
          // in the tab strip above, and the status card's Next Waypoint row jumps
          // there), and the full map is the rail's Map panel.
          // Quick Log card (user request): the journal quick-log tab pane
          // became a card in the Briefing column, directly above My Notes —
          // the completion ring + moments + add-moment input stay live
          // there instead of hiding behind a second tab.
          // data-atf-card names the card for its own harnesses/tests (the Trip
          // Status card does the same) — a `.atf-card` lookup alone can land on
          // a wrapper and read the wrong head.
          // Accent: PURPLE (user request). Token-first with the hex as the
          // fallback, because `--atf-acc` is consumed through `color-mix()` by
          // the chip, the top bar, the hover ring and every accent-text — an
          // unresolved `var()` inside `color-mix()` is invalid at computed-value
          // time, so a bare token reference would silently drop all of them in a
          // context that has no `:root`.
          // Head: title + the canonical ▾/▸ collapse toggle — the SAME control,
          // aria contract and persistence pattern as Trip Status / Conditions
          // (`_wireAtfCardToggle`, per-card key `td_atf_quicklog_card_expanded`).
          (journalOn ? '<div class="atf-card" data-atf-card="quicklog" style="--atf-acc:var(--accent-purple, #a855f7); padding:12px 14px;">' +
            '<div class="atf-card-head">' +
              '<span class="atf-card-title"><span class="atf-chip">📓</span> ' + _esc(_t('widget.activeTrip.journal.quickLog', 'Quick Log')) + '</span>' +
              '<button type="button" class="br-card-toggle" aria-expanded="true" aria-label="' + _esc(_t('widget.activeTrip.card.toggleAria', 'Collapse or expand this card')) + '" title="' + _esc(_t('widget.activeTrip.card.toggleTitle', 'Collapse/Expand')) + '">▾</button>' +
            '</div>' +

            // GROUP 1 — the day's MOMENTS, its own labelled block. The label
            // carries the count, so the group says what it is and how much.
            //
            // The moments LEAD (user request: "swap the journal section for the
            // moments section (the order)"): logging one is the action taken over
            // and over on the trail, while the journal ring below it is the day's
            // SUMMARY — read, not written, and one tap away through its own CTA.
            // Only the ORDER changed: each group keeps its own contents, so
            // neither subject was re-worded to fit the swap.
            '<div class="atf-ql-group">' +
              '<div class="atf-ql-glabel">' + _esc(_t('widget.activeTrip.quickLog.momentsGroup', 'Moments')) + ' (' + _jMoments.length + ')</div>' +
              '<div id="atf-ql-moments" class="atf-ql-moments">' +
                (_jMoments.length === 0
                  ? '<div class="atf-ql-empty">' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.activeTrip.noMomentsYet', 'No moments yet. Add one below.')) || 'No moments yet. Add one below.')) + '</div>'
                  : (function () {
                      var h = '';
                      var start = Math.max(0, _jMoments.length - 5);
                      for (var qi = start; qi < _jMoments.length; qi++) {
                        var qm = _jMoments[qi];
                        h += '<div class="atf-ql-moment">' +
                          '<span class="atf-ql-moment-ico">' + _esc(qm.icon || '📍') + '</span>' +
                          '<span class="atf-ql-moment-text">' + _esc(qm.text || '') + '</span>' +
                          '<span class="atf-ql-moment-time">' + _esc(_atfMomentWhen(qm)) + '</span>' +
                        '</div>';
                      }
                      return h;
                    })()) +
              '</div>' +
              // Add moment input
              '<div class="atf-ql-addrow">' +
                '<input type="text" id="atf-ql-input" class="atf-ql-input" placeholder="' + ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.activeTrip.logMoment', 'Log a moment...')) || 'Log a moment...') + '" />' +
                '<button type="button" id="atf-ql-add" class="atf-ql-add">+ ' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('common.add', 'Add')) || 'Add')) + '</button>' +
              '</div>' +
            '</div>' +

            // GROUP 2 — the JOURNAL's own completion. The ring states the ONE
            // fraction (nothing else repeats it), the subline states what is
            // still missing, and the CTA that opens the journal sits WITH the ring
            // inside this group — the group boundary, not the position in the
            // card, is what keeps the CTA from reading as the moments' own.
            '<div class="atf-ql-group">' +
              '<div class="atf-ql-glabel">' + _esc(_t('widget.activeTrip.quickLog.journalGroup', 'Journal')) + '</div>' +
              '<div class="atf-ql-jrow">' +
                // The ring is the ONE place the fraction appears (above), and it
                // is the whole point of it: a real button that opens the journal
                // at the first section still missing, so "6/9" is not a number
                // the user has to hunt for a way to fix. No target (nothing
                // missing, or the journal bridge is not up yet) → it stays a
                // readout: a plain div, never a button that opens nothing.
                (_jFirstMissing
                  ? '<button type="button" class="atf-ql-ring atf-ql-ring--action" id="atf-ql-ring"'
                    + ' aria-label="' + _esc(_t('widget.activeTrip.quickLog.ringOpen', 'Open the journal')) + '"'
                    + ' title="' + _esc(_t('widget.activeTrip.quickLog.ringOpen', 'Open the journal')) + '">'
                  : '<div class="atf-ql-ring">') +
                  '<svg viewBox="0 0 36 36" aria-hidden="true" focusable="false">' +
                    '<circle cx="18" cy="18" r="15.9" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="2.5"/>' +
                    '<circle cx="18" cy="18" r="15.9" fill="none" stroke="' + (_jTotal > 0 && _jCompleted === _jTotal ? '#10b981' : '#06b6d4') + '" stroke-width="2.5" stroke-dasharray="' + (_jTotal > 0 ? (_jCompleted / _jTotal * 100) : 0) + ' 100" stroke-linecap="round"/>' +
                  '</svg>' +
                  '<div class="atf-ql-ring-val">' + (_jTotal > 0 ? (_jCompleted + '/' + _jTotal) : '—') + '</div>' +
                (_jFirstMissing ? '</button>' : '</div>') +
                '<div class="atf-ql-jtxt">' +
                  '<div class="atf-ql-jtitle">' + _esc(_t('widget.activeTrip.journal.dayReadiness', 'Day Readiness')) + '</div>' +
                  '<div class="atf-ql-jsub">' +
                    (_jTotal === 0 ? _esc(_t('widget.activeTrip.journal.sectionsLoading', 'Journal sections loading…'))
                      : (_jCompleted === _jTotal ? _esc(_t('widget.activeTrip.journal.allSectionsLogged', 'All sections logged ✓'))
                        : (_jCompleted > 0
                          ? _esc(_t('widget.activeTrip.journal.sectionsRemaining', '{n} sections remaining').replace('{n}', String(_jTotal - _jCompleted)))
                          : _esc(_t('widget.activeTrip.journal.startLogging', 'Start logging your day'))))) +
                  '</div>' +
                '</div>' +
              '</div>' +
              '<button type="button" id="atf-ql-open-journal" class="atf-ql-cta">' +
                '<span aria-hidden="true">' + ((window.UL_ICONS || {}).svgBook || '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path></svg>') + '</span> ' +
                _esc(_t('widget.activeTrip.journal.openFull', 'Open Full Journal')) + ' →</button>' +
            '</div>' +

          '</div>' : '') +
        '</div>' +

        // TAB 2: INTERACTIVE GEAR PACK / DEAD WEIGHT AUDIT
        '<div class="atf-tab-pane" id="atf-pane-gear">' +
          (state === 'active'
            ? activeGearPaneHtml
            : (state === 'complete'
              ? completeGearPaneHtml
              : (
              '<div class="atf-gear-metrics">' +
                '<div class="atf-gear-box"><div class="lbl">Total Pack</div><div class="val" id="atf-g-tot" style="color:#06b6d4;">' + _fmtWt(gearTotalWt) + '</div></div>' +
                '<div class="atf-gear-box"><div class="lbl">Base Wt</div><div class="val" id="atf-g-base" style="color:#10b981;">' + _fmtWt(gear.baseG) + '</div></div>' +
                '<div class="atf-gear-box"><div class="lbl">Worn</div><div class="val" id="atf-g-worn" style="color:#f59e0b;">' + _fmtWt(gear.wornG) + '</div></div>' +
                '<div class="atf-gear-box"><div class="lbl">Consumables</div><div class="val" id="atf-g-cons" style="color:#a855f7;">' + _fmtWt(gear.consG) + '</div></div>' +
              '</div>' +

              '<div style="background:rgba(0,0,0,0.4); border:1px solid rgba(255,255,255,0.08); border-radius:8px; padding:8px 12px; display:flex; flex-direction:column; gap:6px;">' +
                '<div style="display:flex; justify-content:space-between; align-items:center; font-size:11px;">' +
                  '<span style="font-weight:700; color:#fff;">' + _esc(_t('widget.activeTrip.gear.packVerification', 'Pack Verification')) + '</span>' +
                  '<span style="font-weight:800; color:#10b981;" id="atf-gear-pack-status">' + gear.pct + '% Packed (' + gear.packedCount + '/' + gear.total + ')</span>' +
                '</div>' +
                '<div class="atf-gear-progress-track"><div class="atf-gear-progress-fill" id="atf-gear-prog-fill" style="width:' + gear.pct + '%;"></div></div>' +
              '</div>' +
              gearGroupsHtml +
              '<div style="display:flex; gap:8px; margin-top:4px;">' +
                '<button type="button" class="atf-sub-btn" id="atf-pack-all">✓ ' + _esc(_t('widget.activeTrip.gear.packAllItems', 'Pack All Items')) + '</button>' +
                '<button type="button" class="atf-sub-btn" id="atf-reset-pack">⟳ Reset</button>' +
              '</div>'
            ))) +
        '</div>' +

        // TAB 3: ROUTE ACTIVE LEG COMPANION (progress + next waypoint + check-in)
        // TAB 3: THE GEAR CHECKLIST — the Gear Pack card, mounted (not copied).
        // The pane is a HOST: it owns no rows, no model and no copy of the
        // strategy projection, because a second copy of those is a surface that
        // can describe a different pack than the card in the slot.
        // Gated with the tab: an unreachable pane is dead markup carrying a
        // unique id and a mount hook for a surface no control can open.
        (tabGearOn ? '<div class="atf-tab-pane" id="atf-pane-gearcheck">' +
          '<div class="atf-gear-check-host" data-atf-gear-check="1"></div>' +
        '</div>' : '') +

        '<div class="atf-tab-pane" id="atf-pane-route">' +
          // The Route & Stops tab renders the Trip Route panel (user request
          // 2026-11-21): one component for both hosts, never a second copy of
          // the map/legend/status/stop-rows UI. The panel mounts with an id
          // prefix so the inspector's own instance can be open at the same time;
          // the tab keeps only the trail chronology, which the panel does not
          // carry.
          '<div class="atf-route-panel-host" data-atf-route-panel="1"></div>' +
          (state === 'active' ? (
            // A trip with NO placed point has nothing to progress through: it
            // gets the SAME empty state the itinerary branch shows instead of a
            // bare "0/0 stops" bar with no way forward (user report: "this
            // section still should work as we do have the waypoints" — when
            // there are none, it says so).
            _totalWps === 0 ? routeWpsHtml : (
            // ── Active state: progress + next stop + check-in ────
            (function () {
              var _rtWin = null;
              try { _rtWin = _atfWindowProgress(draft, state); } catch (_) { _rtWin = null; }
              var _plannedStartLbl = (_rtWin && _rtWin.startMs) ? _atfReturnLabel(_rtWin.startMs) : '';
              var _plannedReturnLbl = (_rtWin && _rtWin.endMs) ? _atfReturnLabel(_rtWin.endMs) : '';
              var _isRound = !!roundTrip;
              // For a quick/round trip (single point = start & return), treat the
              // first check-in as "departed/start checked in" and keep "return" as
              // the next planned step instead of showing an immediate "route complete".
              var _rtDeparted = _isRound && _checkedCount > 0;
              // Completion is the projection's terminal checkpoint (§3.8), never
              // "no unchecked pointer remains" — a round trip whose return is
              // recorded is done, and one whose last outbound stop is ticked is
              // not.
              var _rtComplete = !!(_proj && _proj.complete);
              var _rtPct = _proj
                ? _proj.percent
                : (_isRound
                  ? ((_rtDeparted ? 1 : 0) / 2) * 100
                  : (_totalWps > 0 ? Math.round((_checkedCount / _totalWps) * 100) : _progressPct));
              if (!_isRound && routeDist != null && routeDist > 0 && _progressKmEst != null) {
                _rtPct = Math.max(0, Math.min(100, Math.round((_progressKmEst / routeDist) * 100)));
              }
              var _rtCountLabel = _isRound
                ? (_rtComplete
                  ? _t('widget.activeTrip.route.routeComplete', 'Route complete')
                  : (_rtDeparted
                    ? _t('widget.activeTrip.route.departedReturnPending', 'Departed · return pending')
                    : _t('widget.activeTrip.route.departureCheckinPending', 'Departure check-in pending')))
                : _t('widget.activeTrip.route.stopsCount', '{done}/{total} stops').replace('{done}', String(_checkedCount)).replace('{total}', String(_totalWps))
                  // The label and the bar are ONE fact. "2/3 stops" beside a 67%
                  // bar contradicted itself whenever the two measures disagreed;
                  // the measured share is appended where it exists, so the
                  // number in the label and the width of the bar cannot diverge.
                  + (routeDist != null && routeDist > 0 ? ' · ' + _rtPct + '%' : '');
              // Total gain / loss for the whole route — stated once, in the
              // progress card, and only from a real measurement: the route's own
              // ascent/descent, else the elevation samples the profile seam
              // already extracts for this same route. No profile, no line.
              var _rtGain = null, _rtLoss = null;
              try {
                if (route && typeof route.ascent === 'number' && isFinite(route.ascent)) _rtGain = route.ascent;
                if (route && typeof route.descent === 'number' && isFinite(route.descent)) _rtLoss = route.descent;
                if (_rtGain == null && _rtLoss == null && typeof window !== 'undefined' && window.ElevationProfile
                    && typeof window.ElevationProfile.extractPoints === 'function') {
                  var _eProfPts = window.ElevationProfile.extractPoints(route);
                  if (_eProfPts && _eProfPts.length > 1) {
                    var _eGain = 0, _eLoss = 0;
                    for (var _epi = 1; _epi < _eProfPts.length; _epi++) {
                      var _ePrev = _eProfPts[_epi - 1] && _eProfPts[_epi - 1].elev;
                      var _eNow = _eProfPts[_epi] && _eProfPts[_epi].elev;
                      if (typeof _ePrev !== 'number' || typeof _eNow !== 'number') continue;
                      var _eDelta = _eNow - _ePrev;
                      if (_eDelta > 0) _eGain += _eDelta; else _eLoss -= _eDelta;
                    }
                    if (_eGain > 0 || _eLoss > 0) { _rtGain = Math.round(_eGain); _rtLoss = Math.round(_eLoss); }
                  }
                }
              } catch (_) { _rtGain = null; _rtLoss = null; }
              var _planRows = '';
              if (_isRound && routeWps[0]) {
                _planRows = '<div class="atf-rt-plan">' +
                  '<div class="atf-rt-planrow"><span aria-hidden="true">🚩</span><div class="atf-rt-planbody"><div class="atf-rt-planlbl">' + _esc(_t('widget.activeTrip.route.plannedStart', 'Planned start / check-in')) + '</div><div class="atf-rt-planval">' + _esc(routeWps[0].name) + '</div>' + (_plannedStartLbl ? '<div class="atf-rt-planmeta">' + _esc(_plannedStartLbl) + '</div>' : '') + (_rtDeparted ? '<div class="atf-rt-plandone">✓ ' + _esc(_t('widget.activeTrip.route.checkedInDeparted', 'Checked in · departed')) + '</div>' : '') + '</div></div>' +
                  '<div class="atf-rt-planrow"><span aria-hidden="true">🏁</span><div class="atf-rt-planbody"><div class="atf-rt-planlbl">' + _esc(_t('widget.activeTrip.route.plannedReturn', 'Planned return')) + '</div><div class="atf-rt-planval">' + _esc(_t('widget.activeTrip.status.returnTo', 'Return to')) + ' ' + _esc(routeWps[0].name) + '</div>' + (_plannedReturnLbl ? '<div class="atf-rt-planmeta">' + _esc(_plannedReturnLbl) + '</div>' : '') + '</div></div>' +
                '</div>';
              }
              // (A one-way trip used to restate its start and return here, and
              // the timeline below states both on the rows where they belong.
              // Removed: one fact, one place.)
              // ONE progress row on screen. The Trip Dialer companion card is
              // the single source for progress and the next stop when it is
              // rendered (user request 2026-11), so this pane then drops BOTH
              // of its restatements: the bar with its label, and the next-stop
              // header. What survives is the route's own measurement (gain /
              // loss), the per-leg detail below, and the check-in ACTION.
              // Trail chronology — the Trail tab's own content (§4.1 of the
              // on-trail audit): what happened, in order, composed from the
              // stores that own the facts. It states no progress and answers no
              // "where am I" of its own: the projection supplies next/complete,
              // so the list cannot disagree with the bar above it.
              var _trailHtml = '';
              var _trailProj = _atfReturnProjection(draft, state, routeDist, _progressKmEst, (_rtWin && _rtWin.endMs) || 0);
              try {
                var _tlWC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
                var _tlStore = (typeof window !== 'undefined') ? window.localStorage : null;
                var _tlCheckins = (_tlWC && typeof _tlWC.loadCheckins === 'function' && _tlStore)
                  ? (_tlWC.loadCheckins(_tlStore, _routeKey) || []) : [];
                var _tlBreaks = (_tlWC && typeof _tlWC.loadBreaks === 'function' && _tlStore)
                  ? (_tlWC.loadBreaks(_tlStore, _routeKey) || []) : [];
                var _tlNextWp = (_currentWpIdx >= 0 && _currentWpIdx < _totalWps) ? routeWps[_currentWpIdx] : null;
                var _tlNextId = '';
                try {
                  _tlNextId = (_tlNextWp && _tlWC && typeof _tlWC.waypointId === 'function')
                    ? String(_tlWC.waypointId(_tlNextWp, _currentWpIdx)) : ('wp-' + _currentWpIdx);
                } catch (_) { _tlNextId = 'wp-' + _currentWpIdx; }
                var _tl = buildTrailTimeline({
                  waypoints: routeWps,
                  checkins: _tlCheckins,
                  breaks: _tlBreaks,
                  // The synthetic return role is not in `routeWps`; without its
                  // name a return check-in was an "Arrived " row with no
                  // place (user report 2026-11).
                  returnId: (_tlWC && _tlWC.RETURN_WP_ID) ? String(_tlWC.RETURN_WP_ID) : 'wp-return',
                  returnName: _isRound ? String(draft.destination || draft.origin || '') : '',
                  progress: {
                    next: _tlNextWp ? { id: _tlNextId, name: _tlNextWp.name, role: 'stop', index: _currentWpIdx } : null,
                    complete: _rtPct >= 100 && !_isRound
                  }
                });
                var _tlRows = '';
                var _tlClock = function (ms) {
                  try { return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }
                  catch (_) { return ''; }
                };
                for (var _ti = 0; _ti < _tl.past.length; _ti++) {
                  var _tr = _tl.past[_ti];
                  var _trIco = _atfTlIco(
                    _tr.kind === 'break' ? 'svgCoffee' : (_tr.kind === 'camp-in' ? 'svgCamp' : (_tr.kind === 'camp-out' ? 'svgSunrise' : (_tr.kind === 'return' ? 'svgFlag' : 'svgPin'))),
                    _tr.kind === 'break' ? '#fbbf24' : (_tr.kind === 'camp-in' ? '#a78bfa' : (_tr.kind === 'camp-out' ? '#f59e0b' : (_tr.kind === 'return' ? '#34d399' : '#38bdf8'))));
                  var _trLbl;
                  if (_tr.kind === 'break') {
                    _trLbl = _tr.minutes != null
                      ? _t('at.trail.break', 'Break · {n} min', { n: _tr.minutes })
                      : _t('at.trail.breakOpen', 'On break');
                  } else if (_tr.kind === 'camp-in') {
                    _trLbl = _t('at.trail.campIn', 'Camped at {name}', { name: _tr.name || '' });
                  } else if (_tr.kind === 'camp-out') {
                    _trLbl = _t('at.trail.campOut', 'Broke camp');
                  } else if (_tr.kind === 'return') {
                    _trLbl = _t('at.trail.returned', 'Returned to {name}', { name: _tr.name || '' });
                  } else {
                    _trLbl = _t('at.trail.arrived', 'Arrived {name}', { name: _tr.name || '' });
                  }
                  // Every past row exposes its own correction, so a toast is
                  // never the only way back from a mis-tap (§3.13). The
                  // selectors are the record's own, carried by the projection.
                  // A check-in also offers its TIME: a clock that drifted or a
                  // stop logged from the car park is corrected in place
                  // (updateCheckin keeps the record), never deleted and
                  // re-recorded into a different arrival.
                  var _trActs = '';
                  var _trUndo = '';
                  if (_tr.kind === 'break' && _tr.startedAt != null) {
                    _trUndo = '<button type="button" class="atf-tl-undo" data-atf-tl-undo="break"' +
                      ' data-atf-tl-undo-at="' + _esc(String(_tr.startedAt)) + '"' +
                      ' aria-label="' + _esc(_t('at.trail.undoBreakAria', 'Undo this break')) + '"' +
                      ' title="' + _esc(_t('at.trail.undoBreakAria', 'Undo this break')) + '">' +
                      _esc(_t('at.trail.undo', 'Undo')) + '</button>';
                  } else if (_tr.wpId != null && _tr.timestamp != null) {
                    _trActs = '<button type="button" class="atf-tl-undo" data-atf-tl-edit="checkin"' +
                      ' data-atf-tl-edit-wp="' + _esc(String(_tr.wpId)) + '"' +
                      ' data-atf-tl-edit-at="' + _esc(String(_tr.timestamp)) + '"' +
                      ' aria-label="' + _esc(_t('at.trail.editTimeAria', 'Fix the time of this check-in')) + '"' +
                      ' title="' + _esc(_t('at.trail.editTimeAria', 'Fix the time of this check-in')) + '">' +
                      _esc(_t('at.trail.editTime', 'Fix time')) + '</button>';
                    _trUndo = '<button type="button" class="atf-tl-undo" data-atf-tl-undo="checkin"' +
                      ' data-atf-tl-undo-wp="' + _esc(String(_tr.wpId)) + '"' +
                      ' data-atf-tl-undo-at="' + _esc(String(_tr.timestamp)) + '"' +
                      ' aria-label="' + _esc(_t('at.trail.undoAria', 'Undo this check-in')) + '"' +
                      ' title="' + _esc(_t('at.trail.undoAria', 'Undo this check-in')) + '">' +
                      _esc(_t('at.trail.undo', 'Undo')) + '</button>';
                  }
                  _tlRows += '<div class="atf-tl-row">' +
                    '<div class="atf-tl-rail"><div class="atf-tl-dot atf-tl-dot--done"></div>' +
                      ((_ti < _tl.past.length - 1 || _tl.next) ? '<div class="atf-tl-line atf-tl-line--done"></div>' : '') +
                    '</div>' +
                    '<div class="atf-tl-body"><div class="atf-tl-head">' +
                      _trIco +
                      // The time is its own element so the correction can put
                      // the input where the number is, without re-rendering a
                      // list the user is reading.
                      '<span class="atf-tl-name"><span data-atf-tl-time>' + _esc(_tlClock(_tr.at)) + '</span> · ' + _esc(_trLbl) + '</span>' +
                      ((_trActs || _trUndo) ? '<span class="atf-tl-acts">' + _trActs + _trUndo + '</span>' : '') +
                    '</div></div>' +
                  '</div>';
                }
                if (_tl.next) {
                  var _tlReturnId = (_tlWC && _tlWC.RETURN_WP_ID) ? String(_tlWC.RETURN_WP_ID) : 'wp-return';
                  var _tlNextIsReturn = !!(
                    (_tl.next && (_tl.next.role === 'return' || String(_tl.next.id || '') === _tlReturnId))
                    || (_isRound && _rtDeparted && _tlNextWp && routeWps && routeWps[0] && _tlNextWp === routeWps[0])
                  );
                  var _tlNextName = _tlNextIsReturn
                    ? _t('widget.activeTrip.status.returnTo', 'Return to') + ' ' + String(_tl.next.name || '')
                    : _t('at.trail.next', 'Next: {name}', { name: _tl.next.name });
                  var _tlNextIco = _tlNextIsReturn ? _atfTlIco('svgFlag', '#22d3ee') : _atfTlIco('svgRoute', '#22d3ee');
                  var _tlNextMeta = '';
                  if (_tlNextIsReturn) {
                    var _tlNextMetaLbl = '';
                    try {
                      if (typeof _plannedReturnLbl !== 'undefined' && _plannedReturnLbl) _tlNextMetaLbl = _plannedReturnLbl;
                      else if (_rtWin && _rtWin.endMs && typeof _atfReturnLabel === 'function') _tlNextMetaLbl = _atfReturnLabel(_rtWin.endMs) || '';
                    } catch (_) { _tlNextMetaLbl = ''; }
                    if (_tlNextMetaLbl) {
                      _tlNextMeta = '<div class="atf-tl-meta">' + _esc(_tlNextMetaLbl) + '</div>';
                    }
                  }
                  _tlRows += '<div class="atf-tl-row">' +
                    '<div class="atf-tl-rail"><div class="atf-tl-dot atf-tl-dot--current"></div></div>' +
                    '<div class="atf-tl-body"><div class="atf-tl-head">' +
                      _tlNextIco +
                      '<span class="atf-tl-name atf-tl-name--current">' + _esc(_tlNextName) + '</span>' +
                    '</div>' + _tlNextMeta + '</div>' +
                  '</div>';
                }
                // The projected return, on the chronology's AHEAD side: the
                // plan's promise and the number that says whether it still
                // holds, stated once, above the rows that explain it.
                if (_trailProj && _trailProj.label && !_tl.complete && !_atfAborted) {
                  _tlRows += '<div class="atf-tl-row">' +
                    '<div class="atf-tl-rail"><div class="atf-tl-dot atf-tl-dot--ahead"></div></div>' +
                    '<div class="atf-tl-body"><div class="atf-tl-head">' +
                      _atfTlIco('svgFlag', '#fbbf24') +
                      '<span class="atf-tl-name">' + _esc(_t('at.trail.projectedReturn', 'Projected return {time}', { time: _trailProj.label })) +
                        ' · ' + _esc(_atfReturnDeltaText(_trailProj)) + '</span>' +
                    '</div></div>' +
                  '</div>';
                }
                // An abort ends the chronology where it happened and keeps
                // every earlier row: nothing is rolled back, nothing is rounded
                // up to a completion the walker did not make.
                if (_atfAborted) {
                  _tlRows += '<div class="atf-tl-row">' +
                    '<div class="atf-tl-rail"><div class="atf-tl-dot atf-tl-dot--ahead"></div></div>' +
                    '<div class="atf-tl-body"><div class="atf-tl-head">' +
                      _atfTlIco('svgFlag', '#ef4444') +
                      '<span class="atf-tl-name">' + _esc(_t('at.trail.aborted', 'Trip aborted · finished early')) + '</span>' +
                    '</div></div>' +
                  '</div>';
                } else if (_tl.complete) {
                  _tlRows += '<div class="atf-tl-row">' +
                    '<div class="atf-tl-rail"><div class="atf-tl-dot atf-tl-dot--done"></div></div>' +
                    '<div class="atf-tl-body"><div class="atf-tl-head">' +
                      _atfTlIco('svgFlag', '#34d399') +
                      '<span class="atf-tl-name atf-tl-name--done">' + _esc(_t('at.trail.complete', 'Route complete')) + '</span>' +
                    '</div></div>' +
                  '</div>';
                }
                // Two exits, neither of them a primary CTA: stop where you are
                // (behind the shared confirm, reversible) or reopen a trip you
                // already stopped. Both live at the foot of the chronology,
                // below the facts they would end.
                var _tlFoot = '';
                if (_atfAborted) {
                  _tlFoot = '<div class="atf-tl-foot">' +
                    '<button type="button" class="atf-tl-undo" data-atf-reopen="1"' +
                      ' aria-label="' + _esc(_t('at.trail.reopenAria', 'Reopen this trip with the same records')) + '"' +
                      ' title="' + _esc(_t('at.trail.reopenAria', 'Reopen this trip with the same records')) + '">' +
                      _esc(_t('at.trail.reopen', 'Reopen trip')) + '</button>' +
                  '</div>';
                } else if (_tlCheckins.length) {
                  _tlFoot = '<div class="atf-tl-foot">' +
                    '<button type="button" class="atf-tl-undo atf-tl-stop" data-atf-abort="1"' +
                      ' aria-label="' + _esc(_t('at.trail.abortAria', 'Stop trip — every record is kept')) + '"' +
                      ' title="' + _esc(_t('at.trail.abortAria', 'Stop trip — every record is kept')) + '">' +
                      _esc(_t('at.trail.abort', 'Stop trip')) + '</button>' +
                  '</div>';
                }
                if (_tlRows || _tlFoot) {
                  _trailHtml = '<div class="atf-rt-card atf-rt-card--trail" hidden>' +
                    '<div class="atf-rt-head"><span class="atf-rt-title">' + _esc(_t('at.trail.title', 'Trail')) + '</span></div>' +
                    '<div class="atf-tl">' + _tlRows + '</div>' + _tlFoot +
                  '</div>';
                }
              } catch (_) { _trailHtml = ''; }
              // Progress, totals, the next-stop card AND the trail chronology
              // are not this pane's furniture any more (user request
              // 2026-11-21: the Route & Stops tab should be the panel, not a
              // second card above it). The panel owns the route; the timeline
              // owns the log. The card is still BUILT (its rows are the
              // projection this tab used to read) but not shown: hiding it is
              // the whole change, so nothing that consumed its markup loses it.
              return _trailHtml;
            })() +

            // Stop timeline (stops, not "waypoints" — the panel's own
            // vocabulary; see routeStopsLabel above)
            '<div class="atf-tl">' +
              (function () {
                var _tml = '';
                // A LOGGED BREAK IS A PLACE IN THIS ITINERARY (user request:
                // "show a running break on the trail step and trip timeline
                // too"). It gets its own node directly after the stop the user
                // is standing at, because that is WHERE the pause is happening
                // — a strip above the list would state it somewhere it did not
                // occur. ONE read: `WaypointCheckins.activeTripBreak`, the same
                // one the hero, the mission clock and the roadmap step use.
                var _brk = null;
                try {
                  if (state === 'active' && typeof window !== 'undefined' && window.localStorage
                      && window.WaypointCheckins
                      && typeof window.WaypointCheckins.activeTripBreak === 'function') {
                    _brk = window.WaypointCheckins.activeTripBreak(window.localStorage, draft) || null;
                  }
                } catch (_) { _brk = null; }
                var _brkPlaced = false;
                var _brkRow = function (withLine) {
                  return '<div class="atf-tl-row">' +
                    '<div class="atf-tl-rail">' +
                      '<div class="atf-tl-dot atf-tl-dot--open"></div>' +
                      (withLine ? '<div class="atf-tl-line atf-tl-line--break"></div>' : '') +
                    '</div>' +
                    '<div class="atf-tl-body">' +
                      '<div class="atf-tl-head">' +
                        _atfTlIco('svgCoffee', '#fbbf24') +
                        '<span class="atf-tl-breakname">' + _esc(_t('widget.activeTrip.route.onBreak', 'On break')) + '</span>' +
                      '</div>' +
                      '<div class="atf-tl-breakmeta">' +
                        _esc(_brk.mins > 0
                          ? _t('widget.activeTrip.route.onBreakSinceFor', 'since {time} · {n} min',
                            { time: _brk.clock, n: _brk.mins })
                          : _t('widget.activeTrip.route.onBreakSince', 'since {time}', { time: _brk.clock })) +
                      '</div>' +
                    '</div>' +
                  '</div>';
                };
                var _WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
                var _startWpIdNow = (_WC && typeof _WC.waypointId === 'function' && routeWps[0]) ? _WC.waypointId(routeWps[0], 0) : 'wp-0';
                var _returnWpIdNow = (_WC && _WC.RETURN_WP_ID) ? String(_WC.RETURN_WP_ID) : 'wp-return';
                var _itSched = null;
                try {
                  var _TIS = (typeof window !== 'undefined') ? window.TripItinerarySchedule : null;
                  if (_TIS && typeof _TIS.readTripItinerarySchedule === 'function') _itSched = _TIS.readTripItinerarySchedule(draft);
                  else if (draft && draft.itinerarySchedule && typeof draft.itinerarySchedule === 'object' && !Array.isArray(draft.itinerarySchedule)) _itSched = draft.itinerarySchedule;
                } catch (_) { _itSched = null; }
                var _schedStop = function (wpId, idx, name) {
                  if (!_itSched || !Array.isArray(_itSched.stops)) return null;
                  var _sid = (wpId == null) ? '' : String(wpId);
                  var _nm = (name == null) ? '' : String(name).trim().toLowerCase();
                  for (var _ssi = 0; _ssi < _itSched.stops.length; _ssi++) {
                    var _ss = _itSched.stops[_ssi]; if (!_ss) continue;
                    if (_sid && String(_ss.waypointId || '') === _sid) return _ss;
                  }
                  for (var _ssj = 0; _ssj < _itSched.stops.length; _ssj++) {
                    var _ss2 = _itSched.stops[_ssj]; if (!_ss2) continue;
                    if (typeof _ss2.index === 'number' && _ss2.index === idx) return _ss2;
                  }
                  if (_nm) {
                    for (var _ssk = 0; _ssk < _itSched.stops.length; _ssk++) {
                      var _ss3 = _itSched.stops[_ssk]; if (!_ss3) continue;
                      if (String(_ss3.name || '').trim().toLowerCase() === _nm) return _ss3;
                    }
                  }
                  return null;
                };
                var _schedCamp = function (wpId, name) {
                  if (!_itSched || !Array.isArray(_itSched.overnightCamps)) return null;
                  var _cid = (wpId == null) ? '' : String(wpId);
                  var _cnm = (name == null) ? '' : String(name).trim().toLowerCase();
                  for (var _cci = 0; _cci < _itSched.overnightCamps.length; _cci++) {
                    var _cc = _itSched.overnightCamps[_cci]; if (!_cc) continue;
                    if (_cid && String(_cc.waypointId || '') === _cid) return _cc;
                  }
                  if (_cnm) {
                    for (var _ccj = 0; _ccj < _itSched.overnightCamps.length; _ccj++) {
                      var _cc2 = _itSched.overnightCamps[_ccj]; if (!_cc2) continue;
                      if (String(_cc2.name || '').trim().toLowerCase() === _cnm) return _cc2;
                    }
                  }
                  return null;
                };
                var _fmtSched = function (v) {
                  var _sv = (v == null) ? '' : String(v).trim(); if (!_sv) return '';
                  try {
                    if (_TIS && typeof _TIS.formatScheduleDateTime === 'function') return _TIS.formatScheduleDateTime(_sv) || '';
                  } catch (_) {}
                  var _d = new Date(_sv);
                  if (!isNaN(_d.getTime())) {
                    try { return _d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch (_) {}
                  }
                  var _m = /^(\d{1,2}):(\d{2})/.exec(_sv);
                  return _m ? (( _m[1].length === 1 ? '0' : '') + _m[1] + ':' + _m[2]) : '';
                };
                var _resupplyIdSet = {};
                try {
                  if (_WC && typeof _WC.resupplyStopIds === 'function' && window.localStorage) {
                    var _ridsNow = _WC.resupplyStopIds(window.localStorage, _routeKey) || [];
                    for (var _rsi = 0; _rsi < _ridsNow.length; _rsi++) _resupplyIdSet[String(_ridsNow[_rsi])] = true;
                  }
                } catch (_) {}
                var _campIdSet = {};
                try {
                  if (_WC && typeof _WC.campStopIds === 'function' && window.localStorage) {
                    var _cidsNow = _WC.campStopIds(window.localStorage, _routeKey) || [];
                    for (var _csi = 0; _csi < _cidsNow.length; _csi++) _campIdSet[String(_cidsNow[_csi])] = true;
                  }
                } catch (_) {}
                var _rtWinNow = null;
                try { _rtWinNow = _atfWindowProgress(draft, state); } catch (_) { _rtWinNow = null; }
                // `_isRound` is a LOCAL of the check-in card's IIFE above, so
                // reading it here threw `ReferenceError: _isRound is not
                // defined` — while building a started trip's route timeline,
                // which aborted the whole mount and left the right sidebar
                // empty apart from the offline card (user report 2026-11-13).
                // The round-trip FACT is the function-scope `roundTrip`; a
                // one-point route IS the round trip.
                var _isRoundNow = !!roundTrip;
                if (_isRoundNow && _totalWps === 1) {
                  var _tw0 = routeWps[0] || {};
                  var _departedNow = !!_checkedIds[String(_startWpIdNow)] || _checkedCount > 0;
                  var _returnDoneNow = !!_checkedIds[String(_returnWpIdNow)];
                  var _startPlanned = (_rtWinNow && _rtWinNow.startMs) ? _atfReturnLabel(_rtWinNow.startMs) : '';
                  var _returnPlanned = (_rtWinNow && _rtWinNow.endMs) ? _atfReturnLabel(_rtWinNow.endMs) : '';
                  try {
                    var _ssStart = _schedStop(_startWpIdNow, 0, _tw0.name);
                    var _ssRet = _schedStop(_returnWpIdNow, null, _tw0.name) || _schedStop('wp-return', null, _tw0.name);
                    if (_ssStart && _ssStart.plannedDepartureAt) _startPlanned = _fmtSched(_ssStart.plannedDepartureAt) || _startPlanned;
                    if (_ssRet && (_ssRet.plannedArrivalAt || _ssRet.plannedDepartureAt)) _returnPlanned = _fmtSched(_ssRet.plannedArrivalAt || _ssRet.plannedDepartureAt) || _returnPlanned;
                  } catch (_) {}
                  var _overnightDerived = false;
                  try { _overnightDerived = _isOvernightPlan(draft) || (Number(draft && draft.durationDays) > 1); } catch (_) { _overnightDerived = false; }
                  var _steps = [
                    {
                      ico: '🚩',
                      name: _t('widget.activeTrip.route.plannedStart', 'Planned start / check-in') + ': ' + (_tw0.name || ''),
                      meta: _startPlanned,
                      done: _departedNow,
                      current: !_departedNow && !_returnDoneNow
                    },
                    {
                      ico: '🏁',
                      name: _t('widget.activeTrip.status.returnTo', 'Return to') + ' ' + (_tw0.name || ''),
                      meta: _returnPlanned,
                      done: _returnDoneNow,
                      current: _departedNow && !_returnDoneNow
                    }
                  ];
                  if (_overnightDerived && !( _itSched && Array.isArray(_itSched.overnightCamps) && _itSched.overnightCamps.length )) {
                    try {
                      var _campMeta = '';
                      if (_returnPlanned) _campMeta = (_t('widget.activeTrip.route.plannedReturnShort', 'Return') || 'Return') + ': ' + _returnPlanned;
                      _steps.splice(1, 0, {
                        ico: '⛺',
                        name: _t('widget.activeTrip.route.camp', 'Camp') + ' · ' + (_t('widget.activeTrip.route.overnightDerived', 'Overnight (from duration & start)') || 'Overnight (from duration & start)'),
                        meta: _campMeta,
                        done: _departedNow && !_returnDoneNow ? false : (_returnDoneNow ? true : false),
                        current: _departedNow && !_returnDoneNow
                      });
                    } catch (_) {}
                  }
                  // Hide redundant 1-stop round-trip timeline (planned start/check-in + return).
                  if (_steps.length !== 2) {
                  for (var _ri = 0; _ri < _steps.length; _ri++) {
                    var _rs = _steps[_ri];
                    var _rsLast = _ri === _steps.length - 1;
                    var _rsState = _rs.done ? 'done' : (_rs.current ? 'current' : 'pending');
                    _tml += '<div class="atf-tl-row">' +
                      '<div class="atf-tl-rail">' +
                        '<div class="atf-tl-dot' + (_rsState === 'done' ? ' atf-tl-dot--done' : (_rsState === 'current' ? ' atf-tl-dot--current' : '')) + '"></div>' +
                        (!_rsLast ? '<div class="atf-tl-line' + (_rs.done ? ' atf-tl-line--done' : '') + '"></div>' : '') +
                      '</div>' +
                      '<div class="atf-tl-body">' +
                        '<div class="atf-tl-head">' +
                          _atfTlIco(_rs.ico, _rs.current ? '#22d3ee' : (_rs.done ? '#94a3b8' : '')) +
                          '<span class="atf-tl-name' + (_rsState === 'current' ? ' atf-tl-name--current' : (_rsState === 'done' ? ' atf-tl-name--done' : '')) + '">' + _esc(_rs.name) + '</span>' +
                          (_rs.done ? '<span class="atf-tl-check">✓</span>' : '') +
                        '</div>' +
                        (_rs.meta ? '<div class="atf-tl-meta">' + _esc(_rs.meta) + '</div>' : '') +
                      '</div>' +
                    '</div>';
                    // Show active break on the current/active leg (departure -> return).
                    if (_brk && !_brkPlaced && _ri === (_departedNow ? 1 : 0)) {
                      _tml += _brkRow(!_rsLast);
                      _brkPlaced = true;
                    }
                  }
                  }
                } else {
                  var _routeDurSec = (route && typeof route.duration === 'number' && isFinite(route.duration) && route.duration > 0) ? route.duration : 0;
                  if (!_routeDurSec && routeDist != null && routeDist > 0) _routeDurSec = (routeDist / 4.5) * 3600; // rough walking fallback
                  for (var _ti = 0; _ti < _totalWps; _ti++) {
                    var _tw = routeWps[_ti];
                    var _isFirst = _ti === 0;
                    var _isLastT = _ti === _totalWps - 1;
                    var _isCurrent = _ti === _currentWpIdx;
                    var _twId = (_WC && typeof _WC.waypointId === 'function') ? _WC.waypointId(_tw, _ti) : ('wp-' + _ti);
                    // DONE means a RECORD, never position (user report
                    // 2026-11-20): a stop ahead of the pointer was painted as
                    // reached, so the rows could say "Start done" while the CTA
                    // still asked for it. The hero and the route card only ever
                    // claim a stop the store holds a check-in for.
                    var _isDone = !!(_checkedIds[(_routeKey ? _routeKey + '-' : '') + _ti] || _checkedIds['wp-' + _ti] || _checkedIds[String(_twId)]);
                    var _stopState = _isDone ? 'done' : (_isCurrent ? 'current' : 'pending');
                    var _ico = _isFirst ? '🚩' : (_isLastT ? '🏁' : '📍');
                    var _dist = '';
                    // The start row carries "Start: <time>", not "0,0 km":
                    // zero kilometres travelled before you set off is not a leg,
                    // and printing it made the first stop look unmeasured.
                    if (_ti > 0 && _legDistances[_ti] != null) {
                      if (_legDistances[_ti - 1] != null) _dist = _fmtKm(Math.max(0, _legDistances[_ti] - _legDistances[_ti - 1]));
                      else _dist = _fmtKm(_legDistances[_ti]);
                    }
                    var _metaParts = [];
                    if (_dist) _metaParts.push(_dist);
                    if (_tw.elev != null) _metaParts.push(Math.round(_tw.elev) + ' m');
                    var _schedTw = null;
                    try { _schedTw = _schedStop(_twId, _ti, _tw && _tw.name); } catch (_) { _schedTw = null; }
                    var _schedDep = _schedTw ? _fmtSched(_schedTw.plannedDepartureAt) : '';
                    var _schedArr = _schedTw ? _fmtSched(_schedTw.plannedArrivalAt) : '';
                    if (_isFirst) {
                      if (_schedDep) _metaParts.push(_t('widget.activeTrip.route.plannedStartShort', 'Start') + ': ' + _schedDep);
                      else if (_rtWinNow && _rtWinNow.startMs) _metaParts.push(_t('widget.activeTrip.route.plannedStartShort', 'Start') + ': ' + _atfReturnLabel(_rtWinNow.startMs));
                    }
                    if (_isLastT) {
                      if (_schedArr || _schedDep) _metaParts.push(_t('widget.activeTrip.route.plannedReturnShort', 'Return') + ': ' + (_schedArr || _schedDep));
                      else if (_rtWinNow && _rtWinNow.endMs) _metaParts.push(_t('widget.activeTrip.route.plannedReturnShort', 'Return') + ': ' + _atfReturnLabel(_rtWinNow.endMs));
                    }
                    if (!_isFirst && !_isLastT) {
                      if (_schedDep) _metaParts.push((_t('widget.activeTrip.route.departure', 'Departure') || 'Departure') + ': ' + _schedDep);
                      if (_schedArr) _metaParts.push((_t('widget.activeTrip.route.arrival', 'Arrival') || 'Arrival') + ': ' + _schedArr);
                    }
                    // Best-effort ETA for intermediate stops when start time and
                    // route travel time/distance are known and no explicit schedule.
                    if (!_isFirst && !_isLastT && !_schedDep && !_schedArr && _rtWinNow && _rtWinNow.startMs && _routeDurSec > 0 && routeDist != null && routeDist > 0 && _legDistances[_ti] != null) {
                      try {
                        var _fracTi = Math.max(0, Math.min(1, _legDistances[_ti] / routeDist));
                        var _etaTi = _rtWinNow.startMs + _fracTi * _routeDurSec * 1000;
                        _metaParts.push('ETA ~ ' + _atfReturnLabel(_etaTi));
                      } catch (_) {}
                    }
                    var _schedCampTw = null;
                    try { _schedCampTw = _schedCamp(_twId, _tw && _tw.name); } catch (_) { _schedCampTw = null; }
                    var _campNote = '';
                    if (_schedCampTw && (_schedCampTw.plannedArriveBy || _schedCampTw.plannedDepartAt)) {
                      var _campTimes = [];
                      if (_schedCampTw.plannedArriveBy) _campTimes.push((_t('widget.activeTrip.route.pitchBy', 'Pitch by') || 'Pitch by') + ' ' + _fmtSched(_schedCampTw.plannedArriveBy));
                      if (_schedCampTw.plannedDepartAt) _campTimes.push((_t('widget.activeTrip.route.departure', 'Departure') || 'Departure') + ' ' + _fmtSched(_schedCampTw.plannedDepartAt));
                      if (_campTimes.length) _campNote = _campTimes.join(' · ');
                    }
                    var _wpFlags = _atfWaypointFlags(_tw, {
                      resupplyIds: _resupplyIdSet, campIds: _campIdSet,
                      wpId: _twId, idx: _ti, campNote: _campNote
                    });
                    // The user's own marks (user request: mark ANY stop as a
                    // camp or a resupply point from here). The button reports
                    // the STORED mark; the chip beside the name reports what
                    // the classifier knows — a typed camp keeps its chip even
                    // while the user's own mark is off.
                    var _twIds = [String(_twId), 'wp-' + _ti];
                    if (_tw && _tw.id != null) _twIds.push(String(_tw.id));
                    var _isCampMarked = false;
                    var _isResupplyMarked = false;
                    for (var _mi = 0; _mi < _twIds.length; _mi++) {
                      if (_campIdSet[_twIds[_mi]]) _isCampMarked = true;
                      if (_resupplyIdSet[_twIds[_mi]]) _isResupplyMarked = true;
                    }
                    var _markBtn = function (kind, on, icon, label, ariaLbl) {
                      return '<button type="button" class="atf-mark atf-mark-opt' + (on ? ' is-on' : '') + '"'
                        + ' data-atf-mark="' + kind + '" data-atf-mark-idx="' + _ti + '"'
                        + ' data-atf-mark-id="' + _esc(String(_twId)) + '"'
                        + ' aria-pressed="' + (on ? 'true' : 'false') + '"'
                        + ' aria-label="' + _esc(ariaLbl) + '">'
                        + _atfTlIco(icon) + ' ' + _esc(label)
                        + '</button>';
                    };
                    var _markPopId = 'atf-mark-pop-' + _ti;
                    var _markRow = '<div class="atf-mark-row">'
                      + '<button type="button" class="atf-mark-menu-btn"'
                        + ' data-atf-mark-menu="1" data-atf-mark-menu-idx="' + _ti + '"'
                        + ' data-atf-mark-menu-id="' + _esc(String(_twId)) + '"'
                        + ' aria-haspopup="true" aria-expanded="false" aria-controls="' + _markPopId + '"'
                        + ' aria-label="' + _esc(_t('widget.activeTrip.route.stopActionsAria', 'Stop actions for {name}', { name: (_tw && _tw.name) || '' })) + '">⋯</button>'
                      + '<div class="atf-mark-pop" id="' + _markPopId + '" data-atf-mark-pop="' + _ti + '"'
                        + ' role="group" aria-label="' + _esc(_t('widget.activeTrip.route.stopActions', 'Stop actions')) + '" hidden>'
                        + _markBtn('camp', _isCampMarked, 'svgCamp',
                          _t('widget.activeTrip.route.camp', 'Camp'),
                          _t('widget.activeTrip.route.markCampAria', 'Mark {name} as a camp', { name: (_tw && _tw.name) || '' }))
                        + _markBtn('resupply', _isResupplyMarked, 'svgBox',
                          _t('widget.activeTrip.route.resupply', 'Resupply'),
                          _t('widget.activeTrip.route.markResupplyAria', 'Mark {name} as a resupply stop', { name: (_tw && _tw.name) || '' }))
                      + '</div>'
                      + '</div>';
                    _tml += '<div class="atf-tl-row">' +
                      '<div class="atf-tl-rail">' +
                        '<div class="atf-tl-dot' + (_stopState === 'done' ? ' atf-tl-dot--done' : (_stopState === 'current' ? ' atf-tl-dot--current' : '')) + '"></div>' +
                        (_ti < _totalWps - 1 ? '<div class="atf-tl-line' + (_isDone ? ' atf-tl-line--done' : '') + '"></div>' : '') +
                      '</div>' +
                      '<div class="atf-tl-body">' +
                        '<div class="atf-tl-head">' +
                          _atfTlIco(_ico, _isFirst ? '#38bdf8' : (_isLastT ? '#fbbf24' : '#94a3b8')) +
                          '<span class="atf-tl-name' + (_stopState === 'current' ? ' atf-tl-name--current' : (_stopState === 'done' ? ' atf-tl-name--done' : '')) + '">' + _esc(_tw.name) + '</span>' +
                          (_isDone ? '<span class="atf-tl-check">✓</span>' : '') +
                          '<span class="atf-wp-flags" data-atf-flags="' + _ti + '">' + _atfWpFlagsHtml(_wpFlags) + '</span>' +
                        '</div>' +
                        (_metaParts.length ? '<div class="atf-tl-meta">' + _esc(_metaParts.join(' · ')) + '</div>' : '') +
                        _markRow +
                      '</div>' +
                    '</div>';
                    // The pause sits at the CURRENT stop — including the case
                    // where that stop is the last one (the line is then omitted,
                    // because nothing follows it).
                    if (_brk && !_brkPlaced && _ti === _currentWpIdx) {
                      _tml += _brkRow(_ti < _totalWps - 1);
                      _brkPlaced = true;
                    }
                  }
                }
                // Every stop is checked in (no current stop): the pause still
                // happened, so it closes the timeline rather than vanishing.
                if (_brk && !_brkPlaced) _tml += _brkRow(false);
                // COMPLETED breaks are part of the itinerary too (user request:
                // "include when the user takes breaks"). They are closed
                // records, so each states its own window and length — a pause
                // the user logged should not vanish the moment it ends.
                var _pastBreaks = [];
                try {
                  if (state === 'active' && typeof window !== 'undefined' && window.localStorage
                      && window.WaypointCheckins && typeof window.WaypointCheckins.loadBreaks === 'function') {
                    _pastBreaks = (window.WaypointCheckins.loadBreaks(window.localStorage, _routeKey) || [])
                      .filter(function (b) { return b && typeof b.startedAt === 'number' && typeof b.endedAt === 'number'; });
                  }
                } catch (_) { _pastBreaks = []; }
                for (var _pbi = 0; _pbi < _pastBreaks.length; _pbi++) {
                  var _pb = _pastBreaks[_pbi];
                  var _pbMins = Math.max(0, Math.round((_pb.endedAt - _pb.startedAt) / 60000));
                  var _pbFrom = '';
                  var _pbTo = '';
                  try {
                    _pbFrom = new Date(_pb.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                    _pbTo = new Date(_pb.endedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                  } catch (_) { _pbFrom = ''; _pbTo = ''; }
                  var _pbMeta = (_pbFrom && _pbTo)
                    ? (_pbFrom + ' → ' + _pbTo + ' · ' + _pbMins + ' min')
                    : (_pbMins + ' min');
                  _tml += '<div class="atf-tl-row">' +
                    '<div class="atf-tl-rail">' +
                      '<div class="atf-tl-dot atf-tl-dot--break"></div>' +
                    '</div>' +
                    '<div class="atf-tl-body">' +
                      '<div class="atf-tl-head">' +
                        _atfTlIco('svgCoffee', '#fbbf24') +
                        '<span class="atf-tl-breakspan">' + _esc(_t('widget.activeTrip.route.breaks', 'Breaks')) + '</span>' +
                      '</div>' +
                      '<div class="atf-tl-meta">' + _esc(_pbMeta) + '</div>' +
                    '</div>' +
                  '</div>';
                }
                return _tml;
              })() +
            '</div>'

            )
          ) : (
            // ── Pre-deploy / Complete: full route itinerary ──────────
            '<div class="atf-rt-itinerary">' +
              '<span class="atf-rt-itinerary-ico">' + ((window.UL_ICONS || {}).svgMap || '') + '</span>' +
              '<div>' +
                (routeStopsLabel ? '<div class="atf-rt-itinerary-title">' + _esc(routeStopsLabel) + '</div>' : '') +
                '<div class="atf-rt-itinerary-sub">' +
                  (state === 'complete' ? 'Trip complete' : 'Full route itinerary') +
                '</div>' +
              '</div>' +
            '</div>' +
            routeWpsHtml
          )) +
        '</div>' +

        // (TAB 4 removed — conditions, hazards + notes live in the briefing
        // pane above; weather detail stays in the forecast surfaces.)

        '</div>' + // close atf-card wrapper

        _atfOfflineReadinessHtml() +

      '</div>' +

            // Footer CTA (state-aware, user request): pre-deploy → START TRIP
      // (deploys); active → LOG MY TRIP (opens the Journal panel — the
      // trail step keeps the user in place after launching) or FINISH TRIP
      // when the journal plugin is off (no journal surface to open);
      // complete → hidden (the trip is over).
      (function(){
        var travelHelperOn = typeof _pluginEnabled === 'function' ? _pluginEnabled('travelHelper') : true;
        var safety = travelHelperOn
          ? '<div style="display:flex; gap:8px;">' +
              '<button type="button" class="atf-sub-btn" id="atf-problem-btn" aria-label="' + _esc(_t('travelHelper.panel.triageStartA11y', 'I have a problem — answer two or three questions and we will show you what to do')) + '">' +
                '<span aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><circle cx="12" cy="12" r="9"></circle><path d="M12 8v8M8 12h8"></path></svg></span>' +
                '<span data-i18n="travelHelper.panel.triageStart">' + _esc(_t('travelHelper.panel.triageStart', 'I have a problem')) + '</span>' +
              '</button>' +
              '<button type="button" class="atf-sub-btn" id="atf-sos-btn">'
                + '<span class="atf-sos-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgAlert || '🚨') + '</span> '
                + _esc(_t('at.footer.sos', 'Emergency SOS')) + '</button>' +

            '</div>'
          : '';
        // Live exits are the panel's footer and the Trail card's Stop trip.
        return '<div class="atf-footer">' + safety +
        (state === 'active' ? '' : '<button type="button" class="atf-launch-btn' + (launchReview ? ' atf-launch-btn--review' : '') + '"' + (state === 'complete' ? ' style="display:none;"' : '') + '>' +
          '<span>' + (launchReview ? '⚠️' : '🚀') + '</span>' +
          '<span>' + _esc(_t('at.footer.startTrip', 'START TRIP · LAUNCH TIMER')) + '</span>' +
        '</button>') +
        _atfOfflineReadyFooterHtml() +
        '</div>' +
        '</div>';
      })()


  slotEl.innerHTML = html;
  try { _atfHydrateOfflineCard(slotEl); } catch (_) {}
  _wireAtfPlaceDoors(slotEl);

  // Trip Dialer companion card: collapse toggle + open-the-dialer tap.
  _wireCompanionCard(slotEl);
  // Trip Status + Conditions cards: canonical ▾/▸ collapse (persisted).
  _wireAtfCardToggles(slotEl);
  _wireAtfOpenMap(slotEl, draft);

  // ── Wiring Interactions ──────────────────────────────────────────────────

  // Canonical demo badge (user request): the solar "Demo data" pill opens
  // the shared demo-data dialog → API-key deep link. Delegated on the slot
  // so re-renders stay wired; Enter/Space honor the role=button contract.
  function _openDemoDialog() {
    if (typeof window === 'undefined') return;
    if (typeof window.DemoDataDialog === 'object' && typeof window.DemoDataDialog.open === 'function') {
      try {
        window.DemoDataDialog.open({
          providerKey: 'openweather',
          icon: '🌤️',
          accent: '#38bdf8',
          accent2: '#0e7490',
          accentSoft: 'rgba(56,189,248,0.14)',
          accentBorder: 'rgba(56,189,248,0.4)',
          titleKey: 'widget.demoData.dialog.title',
          titleFallback: 'Demo data',
          bodyKey: 'widget.demoData.dialog.body',
          bodyFallback: 'This is a preview, not live data, because an API key isn\u2019t connected yet. Add your free key to unlock real conditions at your destination.',
          actionKey: 'widget.demoData.dialog.action.apiKey',
          actionFallback: 'Add API key',
          dismissKey: 'widget.demoData.dialog.dismiss',
          dismissFallback: 'Maybe later'
        });
        return;
      } catch (_) { /* fall through */ }
    }
    if (typeof window !== 'undefined' && typeof window.globalOpenWeatherApiKeyConfig === 'function') {
      try { window.globalOpenWeatherApiKeyConfig(); return; } catch (_) {}
    }
    if (typeof window !== 'undefined' && window.DemoDataDialog &&
        typeof window.DemoDataDialog.openApiKeyConfig === 'function') {
      try { window.DemoDataDialog.openApiKeyConfig('openweather'); } catch (_) {}
    }
  }
  var demoBadgeEl = slotEl.querySelector('[data-gp-action="demo-api-keys"]');
  if (demoBadgeEl && demoBadgeEl.addEventListener) {
    demoBadgeEl.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      if (ev && ev.preventDefault) ev.preventDefault();
      _openDemoDialog();
    });
    demoBadgeEl.addEventListener('keydown', function (ev) {
      if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
      if (ev.preventDefault) ev.preventDefault();
      _openDemoDialog();
    });
  }

  /* The Route & Stops tab's surface is the Trip Route panel itself (user
   * request 2026-11-21). One component, two hosts: mounted with an id prefix so
   * the inspector's own copy can coexist, and torn down when the tab is left —
   * the panel owns a Leaflet map, a 30s ticker and window listeners. */
  function _atfRoutePanelHost(root) {
    try { return (root && root.querySelector) ? root.querySelector('[data-atf-route-panel]') : null; }
    catch (_) { return null; }
  }
  function _mountAtfRoutePanel(root) {
    try {
      var host = _atfRoutePanelHost(root);
      if (!host || typeof window === 'undefined' || typeof window.mountTripRouteFull !== 'function') return false;
      if (host.__trfMounted) return true;
      window.mountTripRouteFull(host, { embedded: true, idPrefix: 'atfrt-' });
      host.__trfMounted = true;
      if (root) root.__atfRoutePanelHost = host;
      return true;
    } catch (_) { return false; }
  }
  function _unmountAtfRoutePanel(root) {
    try {
      var host = (root && root.__atfRoutePanelHost) || _atfRoutePanelHost(root);
      if (host && typeof window !== 'undefined' && typeof window.unmountTripRouteFull === 'function') {
        window.unmountTripRouteFull(host);
        host.__trfMounted = false;
      }
      if (root) root.__atfRoutePanelHost = null;
    } catch (_) {}
  }

  // Tabs switching — ONE activator, used by the bar's clicks and by the side
  // panel's merged Route & Stops tab (the bar is not rendered when embedded on
  // trail, so a DOM click would have nothing to hit).
  var tabs = slotEl.querySelectorAll('.atf-tab');
  var panes = slotEl.querySelectorAll('.atf-tab-pane');
  var _activateAtfTab = function (target) {
    tabs.forEach(function (t) {
      var on = t.getAttribute('data-atf-tab') === target;
      if (on) t.classList.add('active');
      else t.classList.remove('active');
      if (t.setAttribute) t.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    panes.forEach(function (p) { p.classList.remove('active'); });
    var pane = slotEl.querySelector('#atf-pane-' + target);
    if (pane) pane.classList.add('active');
    // The active tab is stated ON the root, so the head can step aside while the
    // Route & Stops pane (the Trip Route panel, which carries its own title) is
    // the one on screen. One attribute, set by this one activator.
    try {
      var widgetRoot = slotEl.querySelector ? slotEl.querySelector('.atf-widget') : null;
      if (widgetRoot && typeof widgetRoot.setAttribute === 'function') {
        widgetRoot.setAttribute('data-atf-active-tab', String(target));
      }
    } catch (_) { /* a stub host without the root keeps its own markup */ }
    // The checklist pane mounts ITS widget on first activation, not at render:
    // the gear card is a full widget with its own model, and painting one
    // behind a tab nobody opened costs the pack's whole projection for a
    // surface that is not on screen. Mounting again later is cheap and keeps
    // the card in step with the pack after a mutation elsewhere.
    if (target === 'gearcheck') _mountAtfGearChecklist(slotEl);
    // The route pane's surface is a widget of its own: mount it when the pane
    // becomes visible, tear it down when it stops being visible.
    if (target === 'route') _mountAtfRoutePanel(slotEl);
    else _unmountAtfRoutePanel(slotEl);
  };
  tabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      _activateAtfTab(tab.getAttribute('data-atf-tab'));
    });
  });
  // The side panel's Route & Stops tab owns the press but this widget owns the
  // pane — one activation path, no second copy of the tab state.
  slotEl.__atfActivateTab = _activateAtfTab;

  /* Mount the Gear Pack card into the checklist tab's host.
   *
   * The card is the widget's own render (`props.summaryV2` asks for the
   * trip-specific v2 card), so this tab and the dashboard slot are the same code
   * reading the same seams. `props.compact` because the pane is a column of a
   * panel, not a dashboard tile; no confirm CTA, because this panel has its own
   * stepper for that and two of them on one screen is one too many.
   *
   * Returns what the mount said, so a caller (and a test) can tell "no widget
   * loaded yet" from "mounted" — a silent no-op here would look exactly like an
   * empty tab. */
  function _mountAtfGearChecklist(root) {
    try {
      var host = root && root.querySelector ? root.querySelector('[data-atf-gear-check]') : null;
      if (!host) return false;
      if (typeof window === 'undefined' || typeof window.mountGearPackWidget !== 'function') return false;
      window.mountGearPackWidget(host, { summaryV2: true, compact: true, showConfirm: false });
      return true;
    } catch (_) { return false; }
  }
  // Mount it when the pane is ALREADY the active one (a panel opened straight to
  // this tab, or a re-render that kept the tab), so the pane is never empty.
  try {
    var activeGearCheck = slotEl.querySelector('#atf-pane-gearcheck.active');
    if (activeGearCheck) _mountAtfGearChecklist(slotEl);
  } catch (_) {}

  // Jump tab link
  var jumpTab = slotEl.querySelector('[data-jump-tab]');
  if (jumpTab) {
    jumpTab.addEventListener('click', function () {
      var t = slotEl.querySelector('[data-atf-tab="route"]');
      if (t && typeof t.click === 'function') { t.click(); return; }
      // On trail the widget is EMBEDDED: the side strip owns the Route & Stops
      // tab and this widget renders no tab bar, so there is no button to click
      // (user report 2026-11-17: "All Stops" did nothing). Hand the press to the
      // side strip's one activator; use this widget's own pane switch only when
      // that seam is absent.
      if (typeof window !== 'undefined' && typeof window.atShowActiveTripRouteTab === 'function') {
        window.atShowActiveTripRouteTab();
        return;
      }
      if (slotEl && typeof slotEl.__atfActivateTab === 'function') slotEl.__atfActivateTab('route');
    });
  }

  // Per-day briefing pills (user request 2026-09): picking a day re-mounts
  // the panel with that day's Conditions card (mirrors the journal-full
  // day pills' remount wiring). The active index lives on the slot so the
  // weather-fill re-render below can respect it — and so the pills it redraws
  // Live Conditions card (and its day pills) removed (user request).

  // ── Route tab: mark a stop as a camp / resupply point ─────────────
  // The press persists through the store's own toggle + save, then the row's
  // chips are re-derived from the same classifier the timeline rendered with,
  // so the button and the chip can never disagree.
  //
  // These are ROUTE actions, not map-plugin actions (user request 2026-11-17):
  // the side strip now always offers Route & Stops, so with the map plugin off
  // the pane was readable but its buttons were inert — a check-in nobody had
  // wired. They run whenever the route HAS stops; the map plugin still owns
  // only the map surfaces (preview card, status map links).
  var atfRouteViewOn = routeWps.length > 0;
  if (atfRouteViewOn) {
    // ── Route tab: undo one chronology record (§3.13) ─────────────────
    // The store has owned `removeCheckin` / `removeBreak` since the correction
    // API landed, but nothing called them, so a tap on the wrong stop was
    // permanent. The store's own operations are the only writer here; this
    // handler decides only HOW MUCH it asks first:
    //   · the newest record is the common mis-tap, so it undoes on one press;
    //   · an older record rewrites the history every derived number reads, so
    //     the button arms and names the cost, and a second press performs it.
    // After the write the widget re-renders from the stores, so progress, the
    // next stop, pace and the chronology cannot keep a stale answer.
    var atfUndoArmed = '';
    // Re-render from the stores so every derived number recomputes; the tab the
    // user was reading is put back, because a correction is not a navigation.
    var _atfRerenderKeepingTab = function () {
      var tab = '';
      try {
        var act = slotEl.querySelector ? slotEl.querySelector('.atf-tab.active') : null;
        if (act && act.getAttribute) tab = String(act.getAttribute('data-atf-tab') || '');
      } catch (_) { tab = ''; }
      mountActiveTripFull(slotEl, props);
      if (tab && typeof slotEl.__atfActivateTab === 'function') slotEl.__atfActivateTab(tab);
    };
    var _atfUndoTrailRecord = function (btn, ev) {
      try {
        if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
        var store = (typeof window !== 'undefined') ? window.localStorage : null;
        if (!WC || !store) return;
        var uKind = String(btn.getAttribute('data-atf-tl-undo') || '');
        var uAt = Number(btn.getAttribute('data-atf-tl-undo-at'));
        var uWpId = String(btn.getAttribute('data-atf-tl-undo-wp') || '');
        if (!isFinite(uAt) || uAt <= 0) return;
        var uIsBreak = uKind === 'break';
        if (uIsBreak) {
          if (typeof WC.loadBreaks !== 'function' || typeof WC.saveBreaks !== 'function'
              || typeof WC.removeBreak !== 'function') return;
        } else if (typeof WC.loadCheckins !== 'function' || typeof WC.saveCheckins !== 'function'
            || typeof WC.removeCheckin !== 'function' || !uWpId) return;
        var uList = uIsBreak
          ? (WC.loadBreaks(store) || [])
          : (WC.loadCheckins(store, _routeKey) || []);
        var uLatest = 0;
        for (var ui = 0; ui < uList.length; ui++) {
          var ur = uList[ui];
          if (!ur) continue;
          if (uIsBreak && String(ur.routeKey == null ? 'default' : ur.routeKey)
              !== String(_routeKey == null ? 'default' : _routeKey)) continue;
          var ut = Number(uIsBreak ? ur.startedAt : ur.timestamp);
          if (isFinite(ut) && ut > uLatest) uLatest = ut;
        }
        var uKey = uKind + '|' + uAt + '|' + uWpId;
        if (uAt < uLatest && atfUndoArmed !== uKey) {
          atfUndoArmed = uKey;
          var uWarn = _t('at.trail.undoConfirmAria', 'Press again to undo — progress and pace will be recalculated');
          if (btn.setAttribute) {
            btn.setAttribute('data-atf-tl-undo-armed', 'true');
            btn.setAttribute('aria-label', uWarn);
            btn.setAttribute('title', uWarn);
          }
          if (btn.textContent != null) btn.textContent = _t('at.trail.undoConfirm', 'Undo?');
          return;
        }
        atfUndoArmed = '';
        if (uIsBreak) {
          var uRec = null;
          for (var ubi = 0; ubi < uList.length; ubi++) {
            if (uList[ubi] && Number(uList[ubi].startedAt) === uAt) { uRec = uList[ubi]; break; }
          }
          var uSel = { startedAt: uAt };
          if (uRec && uRec.routeKey != null) uSel.routeKey = uRec.routeKey;
          WC.saveBreaks(WC.removeBreak(uList, uSel), store);
          try {
            if (typeof window.globalShowToast === 'function') {
              window.globalShowToast(_t('at.trail.undoBreakDone', 'Break removed'), 'success');
            }
          } catch (_) { /* the write stands even when the toast seam is absent */ }
        } else {
          WC.saveCheckins(WC.removeCheckin(uList, { wpId: uWpId, timestamp: uAt }), store);
          // A finished trip whose return record just vanished must leave the
          // lifecycle too, or "complete" outlives the fact that completed it.
          try {
            var uIsReturn = (WC.RETURN_WP_ID != null) && String(uWpId) === String(WC.RETURN_WP_ID);
            var LC = (typeof window !== 'undefined') ? window.TripLifecycle : null;
            if (uIsReturn && LC && typeof LC.state === 'function' && typeof LC.reopen === 'function') {
              var lcState = LC.state();
              if (lcState && (lcState.completed || lcState.aborted)) LC.reopen();
            }
          } catch (_) { /* the correction stands even if the lifecycle seam is absent */ }
          try {
            if (typeof window.globalShowToast === 'function') {
              window.globalShowToast(_t('at.trail.undoDone', 'Check-in removed'), 'success');
            }
          } catch (_) { /* the write stands even when the toast seam is absent */ }
        }
        _atfRerenderKeepingTab();
      } catch (_) { /* a correction press never breaks the panel */ }
    };

    // ── Route tab: correct a check-in's time in place (§3.13) ──────────
    // A wrong clock is an ordinary event (a record logged from the car park, a
    // device clock that drifted). The row's own time becomes the input, so the
    // user edits the number they are looking at; the write goes through
    // updateCheckin, which keeps the record's identity — the chronology shows
    // a corrected arrival, not a gap where a real one happened.
    var _atfEditTrailTime = function (btn, ev) {
      try {
        if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        var wpId = String(btn.getAttribute('data-atf-tl-edit-wp') || '');
        var at = Number(btn.getAttribute('data-atf-tl-edit-at'));
        if (!wpId || !isFinite(at) || at <= 0) return;
        var row = (btn.closest && btn.closest('.atf-tl-row')) || null;
        var host = (row && row.querySelector) ? row.querySelector('[data-atf-tl-time]') : null;
        if (!host || typeof document === 'undefined' || typeof document.createElement !== 'function') return;
        var d = new Date(at);
        var hh = ('0' + d.getHours()).slice(-2);
        var mm = ('0' + d.getMinutes()).slice(-2);
        var inp = document.createElement('input');
        inp.type = 'time';
        inp.className = 'atf-tl-time-input';
        inp.value = hh + ':' + mm;
        if (inp.setAttribute) {
          inp.setAttribute('data-atf-tl-edit-wp', wpId);
          inp.setAttribute('data-atf-tl-edit-at', String(at));
          inp.setAttribute('aria-label', _t('at.trail.editTimeAria', 'Fix the time of this check-in'));
        }
        if (host.textContent != null) host.textContent = '';
        host.appendChild(inp);
        if (typeof inp.focus === 'function') { try { inp.focus(); } catch (_) { /* focus is a nicety */ } }
      } catch (_) { /* the row keeps its time if the editor cannot open */ }
    };
    // ── Route tab: stop the trip, or reopen it (§3.12) ────────────────
    // An abort is a lifecycle transition, not a delete: the store keeps every
    // check-in, break and mark, the percentage stays at what was actually
    // reached, and the trip is stamped `finished early`. It is never inferred
    // from lateness, darkness or a hazard, and it asks first through the app's
    // shared confirmation dialog.
    var _atfAbortTrip = function () {
      var LC = (typeof window !== 'undefined') ? window.TripLifecycle : null;
      if (!LC || typeof LC.abort !== 'function') return;
      var doAbort = function () {
        try { LC.abort(Date.now()); } catch (_) { return; }
        try {
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast(_t('at.trail.abortDone', 'Trip stopped — every record is kept'), 'success');
          }
        } catch (_) {}
        _atfRerenderKeepingTab();
      };
      if (typeof window.globalShowConfirmDialogV2 === 'function') {
        window.globalShowConfirmDialogV2({
          title: _t('at.trail.abortTitle', 'Stop this trip?'),
          message: _t('at.trail.abortBody', 'The trip ends where you are. Every check-in, break and mark is kept, progress stays at what you actually reached, and you can reopen it.'),
          confirmLabel: _t('at.trail.abortConfirm', 'Stop trip'),
          cancelLabel: _t('at.trail.abortCancel', 'Keep going'),
          icon: '⛔',
          type: 'danger',
          onConfirm: doAbort
        });
        return;
      }
      // No dialog seam (headless host): still one explicit press, never a
      // guess from the clock or the weather.
      doAbort();
    };
    var _atfReopenTrip = function () {
      var LC = (typeof window !== 'undefined') ? window.TripLifecycle : null;
      if (!LC || typeof LC.reopen !== 'function') return;
      try { LC.reopen(); } catch (_) { return; }
      try {
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast(_t('at.trail.reopenDone', 'Trip reopened'), 'success');
        }
      } catch (_) {}
      _atfRerenderKeepingTab();
    };
    var _atfCommitTrailTime = function (input) {
      try {
        var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
        var store = (typeof window !== 'undefined') ? window.localStorage : null;
        if (!WC || !store || typeof WC.updateCheckin !== 'function'
            || typeof WC.saveCheckins !== 'function' || typeof WC.loadCheckins !== 'function') return;
        var wpId = String(input.getAttribute('data-atf-tl-edit-wp') || '');
        var oldAt = Number(input.getAttribute('data-atf-tl-edit-at'));
        var m = /^(\d{1,2}):(\d{2})$/.exec(String(input.value == null ? '' : input.value));
        if (!wpId || !isFinite(oldAt) || !m) return;
        // The corrected clock is the same LOCAL day the record was made on.
        var d = new Date(oldAt);
        d.setHours(Number(m[1]), Number(m[2]), 0, 0);
        var nextAt = d.getTime();
        if (!isFinite(nextAt)) return;
        // An arrival cannot be moved into the future: that is not a
        // correction, and every derived number would claim a walk nobody made.
        if (nextAt > Date.now()) {
          try {
            if (typeof window.globalShowToast === 'function') {
              window.globalShowToast(_t('at.trail.editTimeFuture', 'That time is in the future — an arrival cannot be moved ahead'), 'error');
            }
          } catch (_) {}
          _atfRerenderKeepingTab();
          return;
        }
        var list = WC.loadCheckins(store, _routeKey) || [];
        WC.saveCheckins(WC.updateCheckin(list, { wpId: wpId, timestamp: oldAt }, { timestamp: nextAt }), store);
        try {
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast(_t('at.trail.editTimeDone', 'Time corrected'), 'success');
          }
        } catch (_) {}
        _atfRerenderKeepingTab();
      } catch (_) { /* a correction press never breaks the panel */ }
    };
    var routePaneEl = slotEl.querySelector ? slotEl.querySelector('#atf-pane-route') : null;
    if (routePaneEl && routePaneEl.addEventListener) {
      // The inline time editor commits on change and abandons on Escape — the
      // same two keys any time field uses, and neither needs a dialog.
      routePaneEl.addEventListener('change', function (ev) {
        var ct = ev && (ev.target || ev.srcElement);
        if (!ct || !ct.getAttribute || !ct.getAttribute('data-atf-tl-edit-wp')) return;
        _atfCommitTrailTime(ct);
      });
      routePaneEl.addEventListener('keydown', function (ev) {
        if (!ev || ev.key !== 'Escape') return;
        // Escape closes any open stop menu first; the inline time editor keeps
        // its own Escape contract below.
        var _escPops = routePaneEl.querySelectorAll ? routePaneEl.querySelectorAll('[data-atf-mark-pop]') : [];
        for (var _epi = 0; _epi < _escPops.length; _epi++) {
          if (_escPops[_epi].setAttribute) _escPops[_epi].setAttribute('hidden', '');
        }
        var _escTriggers = routePaneEl.querySelectorAll ? routePaneEl.querySelectorAll('[data-atf-mark-menu]') : [];
        for (var _eti = 0; _eti < _escTriggers.length; _eti++) {
          if (_escTriggers[_eti].setAttribute) _escTriggers[_eti].setAttribute('aria-expanded', 'false');
        }
        var kt = ev.target || ev.srcElement;
        if (!kt || !kt.getAttribute || !kt.getAttribute('data-atf-tl-edit-wp')) return;
        if (typeof ev.preventDefault === 'function') ev.preventDefault();
        _atfRerenderKeepingTab();
      });
      routePaneEl.addEventListener('click', function (ev) {
        try {
          var _mt = ev && (ev.target || ev.srcElement);
          var _abBtn = _mt && _mt.closest ? _mt.closest('[data-atf-abort]') : null;
          if (_abBtn) { _atfAbortTrip(); return; }
          var _reBtn = _mt && _mt.closest ? _mt.closest('[data-atf-reopen]') : null;
          if (_reBtn) { _atfReopenTrip(); return; }
          var _eBtn = _mt && _mt.closest ? _mt.closest('[data-atf-tl-edit]') : null;
          if (_eBtn) { _atfEditTrailTime(_eBtn, ev); return; }
          var _uBtn = _mt && _mt.closest ? _mt.closest('[data-atf-tl-undo]') : null;
          if (_uBtn) { _atfUndoTrailRecord(_uBtn, ev); return; }
          // ONE menu per stop (user request 2026-11-20): the trigger opens the
          // popover that holds the two mark options, and opening one closes
          // every other menu in the pane so two rows cannot both claim focus.
          var _mkBtn = _mt && _mt.closest ? _mt.closest('[data-atf-mark-menu]') : null;
          if (_mkBtn) {
            if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
            if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
            var _mkRow = _mkBtn.closest ? _mkBtn.closest('.atf-mark-row') : null;
            var _mkPop = (_mkRow && _mkRow.querySelector) ? _mkRow.querySelector('[data-atf-mark-pop]') : null;
            if (!_mkPop) return;
            var _mkOpen = !!(_mkPop.hasAttribute && _mkPop.hasAttribute('hidden'));
            var _mkPops = routePaneEl.querySelectorAll ? routePaneEl.querySelectorAll('[data-atf-mark-pop]') : [];
            for (var _mpi = 0; _mpi < _mkPops.length; _mpi++) {
              if (_mkPops[_mpi] === _mkPop) continue;
              if (_mkPops[_mpi].setAttribute) _mkPops[_mpi].setAttribute('hidden', '');
            }
            var _mkTriggers = routePaneEl.querySelectorAll ? routePaneEl.querySelectorAll('[data-atf-mark-menu]') : [];
            for (var _mti = 0; _mti < _mkTriggers.length; _mti++) {
              if (_mkTriggers[_mti] === _mkBtn) continue;
              if (_mkTriggers[_mti].setAttribute) _mkTriggers[_mti].setAttribute('aria-expanded', 'false');
            }
            if (_mkOpen) {
              if (_mkPop.removeAttribute) _mkPop.removeAttribute('hidden');
              if (_mkBtn.setAttribute) _mkBtn.setAttribute('aria-expanded', 'true');
            } else {
              if (_mkPop.setAttribute) _mkPop.setAttribute('hidden', '');
              if (_mkBtn.setAttribute) _mkBtn.setAttribute('aria-expanded', 'false');
            }
            return;
          }
          // Take a break / End break: the store owns the write, this pane only
          // reports the state it reads back (user request 2026-11-20).
          var _bkBtn = _mt && _mt.closest ? _mt.closest('[data-atf-break]') : null;
          if (_bkBtn) {
            if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
            if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
            var _bkW = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
            if (!_bkW || !window.localStorage) return;
            var _bOpen = null;
            try {
              _bOpen = (typeof _bkW.activeTripBreak === 'function')
                ? _bkW.activeTripBreak(window.localStorage, draft) : null;
            } catch (_) { _bOpen = null; }
            var _bState = null;
            try {
              _bState = (_bOpen && typeof _bkW.endTripBreak === 'function')
                ? _bkW.endTripBreak(window.localStorage, draft)
                : (typeof _bkW.toggleTripBreak === 'function' ? _bkW.toggleTripBreak(window.localStorage, draft) : null);
            } catch (_) { _bState = null; }
            if (!_bState && typeof window.globalShowToast === 'function') {
              window.globalShowToast(_t('widget.activeTrip.route.breakFail', 'Could not update the break'), 'warning');
            }
            _atfRerenderKeepingTab();
            return;
          }
          var _mBtn = _mt && _mt.closest ? _mt.closest('[data-atf-mark]') : null;
          if (!_mBtn) return;
          if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          var _mWC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
          if (!_mWC || !window.localStorage) return;
          var _mKind = String(_mBtn.getAttribute('data-atf-mark') || '');
          var _mIdx = parseInt(_mBtn.getAttribute('data-atf-mark-idx'), 10);
          var _mWpId = String(_mBtn.getAttribute('data-atf-mark-id') || '');
          if (!_mWpId || isNaN(_mIdx) || _mIdx < 0 || _mIdx >= routeWps.length) return;
          var _mIsCamp = _mKind === 'camp';
          var _mLoad = _mIsCamp ? _mWC.loadCampStops : _mWC.loadResupplyStops;
          var _mSave = _mIsCamp ? _mWC.saveCampStops : _mWC.saveResupplyStops;
          var _mToggle = _mIsCamp ? _mWC.toggleCampStop : _mWC.toggleResupplyStop;
          var _mIs = _mIsCamp ? _mWC.isCampStop : _mWC.isResupplyStop;
          if (typeof _mLoad !== 'function' || typeof _mSave !== 'function' || typeof _mToggle !== 'function') return;
          var _mNext = _mToggle(_mLoad(window.localStorage) || [], _routeKey, _mWpId);
          _mSave(_mNext, window.localStorage);
          var _mOn = (typeof _mIs === 'function') ? !!_mIs(_mNext, _routeKey, _mWpId) : false;
          if (_mBtn.setAttribute) _mBtn.setAttribute('aria-pressed', _mOn ? 'true' : 'false');
          if (_mBtn.classList && typeof _mBtn.classList.toggle === 'function') _mBtn.classList.toggle('is-on', _mOn);
          var _mRow = (_mBtn.closest && _mBtn.closest('.atf-tl-row')) || null;
          var _mBox = _mRow && _mRow.querySelector ? _mRow.querySelector('[data-atf-flags]') : null;
          if (_mBox && typeof _mBox.innerHTML !== 'undefined') {
            var _mCampSet = {};
            var _mResSet = {};
            var _mCids = (typeof _mWC.campStopIds === 'function') ? (_mWC.campStopIds(window.localStorage, _routeKey) || []) : [];
            for (var _mci = 0; _mci < _mCids.length; _mci++) _mCampSet[String(_mCids[_mci])] = true;
            var _mRids = (typeof _mWC.resupplyStopIds === 'function') ? (_mWC.resupplyStopIds(window.localStorage, _routeKey) || []) : [];
            for (var _mri = 0; _mri < _mRids.length; _mri++) _mResSet[String(_mRids[_mri])] = true;
            _mBox.innerHTML = _atfWpFlagsHtml(_atfWaypointFlags(routeWps[_mIdx], {
              resupplyIds: _mResSet, campIds: _mCampSet, wpId: _mWpId, idx: _mIdx
            }));
          }
          // The option press closes the menu it came from: the row's chips and
          // the option's own pressed state already state the new fact.
          var _mPop = (_mBtn.closest && _mBtn.closest('[data-atf-mark-pop]')) || null;
          if (_mPop) {
            if (_mPop.setAttribute) _mPop.setAttribute('hidden', '');
            var _mTrigger = (_mRow && _mRow.querySelector) ? _mRow.querySelector('[data-atf-mark-menu]') : null;
            if (_mTrigger && _mTrigger.setAttribute) _mTrigger.setAttribute('aria-expanded', 'false');
          }
        } catch (_) { /* a mark press never breaks the panel */ }
      });
    }
  }

  // ── Route tab: check-in button ─────────────────────────────────────
  if (atfRouteViewOn) {
    var checkinBtn = slotEl.querySelector('#atf-route-checkin');
    var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    // Declared ONCE for the press and for the repaint below (which also runs
    // when another surface checks in), so both re-read the loop state the same
    // way.
    var _isRoundTrip = !!roundTrip && _totalWps === 1;
    var startWpId = (WC && typeof WC.waypointId === 'function')
      ? WC.waypointId(routeWps[0], 0)
      : 'wp-0';
    var returnWpId = (WC && WC.RETURN_WP_ID) ? String(WC.RETURN_WP_ID) : 'wp-return';
    if (checkinBtn && checkinBtn.addEventListener) {
      checkinBtn.addEventListener('click', function () {
        var wpIdx = parseInt(checkinBtn.getAttribute('data-atf-wp-idx'), 10);
        if (isNaN(wpIdx) || wpIdx < 0 || wpIdx >= routeWps.length) return;
        var wp = routeWps[wpIdx];
        // ONE writer (`WaypointCheckins.checkIn`): the store owns the canonical
        // id, the loop's return rule, the coordinates and the announcement, so
        // this press moves the hero band, the Trip Route card and the Trip
        // Dialer through the same record instead of a per-surface copy (user
        // request 2026-11-20).
        var _res = (WC && typeof WC.checkIn === 'function')
          ? WC.checkIn(window.localStorage, null, {
            waypoints: routeWps,
            index: wpIdx,
            routeKey: _routeKey,
            roundTrip: _isRoundTrip,
            totalWps: _totalWps
          })
          : { ok: false };
        var _recordReturn = !!(_res && _res.returned);
        // Toast
        try {
          if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
            var _toastName = _recordReturn
              ? (_t('widget.activeTrip.status.returnTo', 'Return to') + ' ' + ((wp && wp.name) || ''))
              : ((wp ? wp.name : 'Stop ' + (wpIdx + 1)));
            window.globalShowToast(_t('widget.activeTrip.status.checkedInToast', '✅ Checked in: {name}').replace('{name}', String(_toastName || '')), 'success');
          }
        } catch (_) {}
        _paintRouteProgress();
      });
      // In-place repaint: refresh progress bar + next waypoint without a full
      // re-mount. It is the SAME function the store's announcement runs, so a
      // check-in pressed here and one pressed on the Trip Route card reach
      // identical state (user request 2026-11-20).
      var _paintRouteProgress = function () {
        try {
          var _freshCheckins = (WC && window.localStorage) ? (WC.loadCheckins(window.localStorage, _routeKey) || []) : [];
          var _newChecked = {};
          for (var _ci2 = 0; _ci2 < _freshCheckins.length; _ci2++) {
            if (_freshCheckins[_ci2] && _freshCheckins[_ci2].wpId) _newChecked[String(_freshCheckins[_ci2].wpId)] = true;
          }
          var _newCount = Object.keys(_newChecked).length;
          var _newPct = _totalWps > 0 ? Math.round((_newCount / _totalWps) * 100) : 0;
          // Quick/round trip: first check-in means "departed/start checked in";
          // keep return as the next planned step until explicit return check-in.
          var _departed = _isRoundTrip ? !!_newChecked[String(startWpId)] : (_newCount > 0);
          var _returnLogged = _isRoundTrip ? !!_newChecked[String(returnWpId)] : false;
          // The trip-window bar is the WINDOW's bar: a check-in adds a tick and
          // can flip the pace tint, but it must not overwrite the clock with
          // the stops-done fraction (that put "40% elapsed" on a 10% window).
          // The stops-done number is the Route tab's counter below.
          var _winNow = _atfWindowProgress(draft, state);
          if (_winNow) {
            var _pFill = slotEl.querySelector('#atf-status-bar-fill');
            if (_pFill && _pFill.style) _pFill.style.width = _winNow.pct + '%';
            var _pBar = slotEl.querySelector('#atf-status-bar');
            if (_pBar && _pBar.setAttribute) {
              _pBar.setAttribute('aria-valuenow', String(_winNow.pct));
              _pBar.setAttribute('aria-valuetext', _atfWinBarLabel(_winNow));
              _pBar.className = 'atf-status-bar ' + _atfWinPaceClass(_winNow);
            }
            var _pTicks = slotEl.querySelector('#atf-status-bar-ticks');
            if (_pTicks && _pTicks.innerHTML !== undefined) _pTicks.innerHTML = _atfWinTicksHtml(_winNow);
            var _pLbl = slotEl.querySelector('#atf-status-bar-lbl');
            if (_pLbl) _pLbl.textContent = _atfWinBarLabel(_winNow);
          }
          // Update next waypoint row
          var _nextIdx = -1;
          if (_isRoundTrip) {
            _nextIdx = 0;
          } else {
            for (var _nwi = 0; _nwi < _totalWps; _nwi++) {
              var _nwId = (_routeKey ? _routeKey + '-' : '') + _nwi;
              if (!_newChecked[_nwId] && !_newChecked['wp-' + _nwi]) { _nextIdx = _nwi; break; }
            }
            // -1 is a real answer: nothing is left. The old fallback pointed at
            // the last waypoint so the pane always had a "next" — which meant a
            // fully checked route still read "Next: <destination>" and offered
            // a check-in for it, and "Route complete" was unreachable.
          }
          var _nextNameEl = slotEl.querySelector('#atf-status-next-name');
          if (_nextNameEl) {
            _nextNameEl.textContent = (_nextIdx >= 0 && routeWps[_nextIdx]) ? routeWps[_nextIdx].name : '';
          }
          var _subEl = slotEl.querySelector('#atf-status-sub');
          if (_subEl) {
            if (_nextIdx >= 0 && routeWps[_nextIdx]) {
              _subEl.textContent = _isRoundTrip
                ? (_returnLogged
                  ? _t('widget.activeTrip.route.routeComplete', 'Route complete')
                  : (_t('widget.activeTrip.status.returnTo', 'Return to') + ': ' + routeWps[_nextIdx].name))
                : (_t('widget.activeTrip.route.next', 'Next') + ': ' + routeWps[_nextIdx].name);
            } else {
              _subEl.textContent = _t('widget.activeTrip.route.routeComplete', 'Route complete');
            }
          }
          // Check in button: update to next waypoint or hide if all checked
          // The route pane's own counter is the SAME fact as the card's bar
          // above — stops done of stops total — so an in-place check-in moves
          // both. Leaving it stale would put two numbers for one fact on one
          // screen.
          var _routeLbl = slotEl.querySelector('#atf-route-progress-lbl');
          if (_routeLbl) {
            if (_isRoundTrip) {
              _routeLbl.textContent = _returnLogged
                ? _t('widget.activeTrip.route.routeComplete', 'Route complete')
                : (_departed
                  ? _t('widget.activeTrip.route.departedReturnPending', 'Departed · return pending')
                  : _t('widget.activeTrip.route.departureCheckinPending', 'Departure check-in pending'));
            } else {
              _routeLbl.textContent = _t('widget.activeTrip.route.stopsCount', '{done}/{total} stops')
                .replace('{done}', String(_newCount)).replace('{total}', String(_totalWps));
            }
          }
          var _checkinBtn = slotEl.querySelector('#atf-route-checkin');
          if (_checkinBtn) {
            if (_isRoundTrip) {
              _checkinBtn.setAttribute('data-atf-wp-idx', _nextIdx >= 0 ? _nextIdx : 0);
              if (_returnLogged) {
                _checkinBtn.textContent = '✅ ' + _t('widget.activeTrip.route.routeComplete', 'Route complete');
                _checkinBtn.disabled = true;
              } else {
                _checkinBtn.textContent = '✅ ' + (_departed
                  ? _t('widget.activeTrip.route.checkInReturn', 'Check In Return')
                  : _t('widget.activeTrip.route.checkInStart', 'Check In at Start'));
                _checkinBtn.disabled = false;
              }
            } else if (_nextIdx >= 0 && routeWps[_nextIdx]) {
              _checkinBtn.setAttribute('data-atf-wp-idx', _nextIdx);
              _checkinBtn.disabled = false;
              var _isDestNext = (_nextIdx === _totalWps - 1);
              _checkinBtn.textContent = '✅ ' + (_isDestNext
                ? _t('widget.activeTrip.route.checkInDestination', 'Check In Destination')
                : _t('widget.activeTrip.route.checkIn', 'Check In')) + ': ' + routeWps[_nextIdx].name;
            } else {
              _checkinBtn.textContent = '✅ ' + _t('widget.activeTrip.route.complete', 'Route complete');
              _checkinBtn.disabled = true;
            }
          }
        } catch (_) {}
      };
      // A check-in from ANY surface moves this pane too: the store announces
      // every write, so the panel re-reads instead of keeping the progress and
      // next stop it mounted with until the tab is reopened.
      try {
        var _atfCheckinEvent = (WC && WC.EVENT) ? WC.EVENT : 'td:waypoint-checkin';
        window.addEventListener(_atfCheckinEvent, _paintRouteProgress);
        var _prevCheckinCleanup = (typeof slotEl.__atfCleanup === 'function') ? slotEl.__atfCleanup : null;
        slotEl.__atfCleanup = function () {
          try { window.removeEventListener(_atfCheckinEvent, _paintRouteProgress); } catch (_) {}
          if (typeof _prevCheckinCleanup === 'function') { try { _prevCheckinCleanup(); } catch (_) {} }
          slotEl.__atfCleanup = null;
        };
      } catch (_) {}
    }
  }

  // ── Quick Log tab: add moment + open full journal ───────────────────
  if (journalOn) {
    var qlInput = slotEl.querySelector('#atf-ql-input');
    var qlAddBtn = slotEl.querySelector('#atf-ql-add');
    var qlOpenBtn = slotEl.querySelector('#atf-ql-open-journal');

    function _qlAddMoment() {
      if (!qlInput) return;
      var text = (qlInput.value || '').trim();
      if (!text) return;
      // Read fresh state to avoid stale closures
      var freshState = null;
      try {
        if (window.JournalService && typeof window.JournalService.readJournalState === 'function') {
          freshState = window.JournalService.readJournalState();
        } else if (window.localStorage) {
          var raw = window.localStorage.getItem('td_active_trip_journal');
          if (raw) freshState = JSON.parse(raw);
        }
      } catch (_) {}
      if (!freshState || !freshState.days) return;
      var now = new Date();
      var nowTs = now.getTime();
      var dayKey = freshState.activeDay || 'D0';
      // Place the moment on the calendar day it happened (trip start = D0),
      // so a quick log added after midnight lands on D1, not the active day.
      try {
        var _qlDraft = _getDraft();
        var _startMs = Date.parse(_qlDraft && _qlDraft.startDate || '');
        if (isFinite(_startMs)) {
          var _start = new Date(_startMs);
          var _base = new Date(_start.getFullYear(), _start.getMonth(), _start.getDate()).getTime();
          var _dayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
          var _idx = Math.floor((_dayMs - _base) / 86400000);
          if (isFinite(_idx) && _idx >= 0) {
            if (_idx > 13) _idx = 13;
            dayKey = 'D' + _idx;
          }
        }
      } catch (_) { /* keep active day fallback */ }
      if (!freshState.days[dayKey]) freshState.days[dayKey] = {};
      var dd = freshState.days[dayKey];
      if (!Array.isArray(dd.moments)) dd.moments = [];
      var timeStr = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
      var newMoment = { id: 'ql-' + nowTs, ts: nowTs, time: timeStr, icon: '📍', text: text };
      dd.moments.push(newMoment);
      // Persist
      try {
        if (window.JournalService && typeof window.JournalService.saveJournalState === 'function') {
          window.JournalService.saveJournalState(freshState);
        } else if (window.localStorage) {
          freshState.version = freshState.version || 1;
          window.localStorage.setItem('td_active_trip_journal', JSON.stringify(freshState));
        }
      } catch (_) {}
      // Dispatch event so the companion updates
      try { window.dispatchEvent(new CustomEvent('journal:saved', { detail: { day: dayKey, data: dd } })); } catch (_) {}
      qlInput.value = '';
      // In-place update only when the saved moment belongs to the day this
      // quick-log is showing; a moment logged after midnight lands on D1.
      if (dayKey !== _jDayKey) return;
      // In-place update: add the new moment to the list without full re-mount
      try {
        var momentsEl = slotEl.querySelector('#atf-ql-moments');
        if (momentsEl) {
          // Remove "No moments yet" empty state if present
          var emptyEl = momentsEl.querySelector('.atf-ql-empty');
          if (emptyEl) emptyEl.remove();
          // Add the new moment row
          var momentDiv = document.createElement('div');
          momentDiv.className = 'atf-ql-moment';
          momentDiv.innerHTML =
            '<span class="atf-ql-moment-ico">' + _esc(newMoment.icon || '📍') + '</span>' +
            '<span class="atf-ql-moment-text">' + _esc(newMoment.text || '') + '</span>' +
            '<span class="atf-ql-moment-time">' + _esc(_atfMomentWhen(newMoment)) + '</span>';
          momentsEl.appendChild(momentDiv);
          // Update MOMENTS' OWN label count. Resolved from the moments list's
          // own group, never as "the card's first .atf-ql-glabel": the card now
          // leads with the moments group, so a first-match lookup happens to
          // land right today and would silently rewrite the JOURNAL's label the
          // moment the order changes back — which is exactly what it did before
          // the swap (adding a moment relabelled the journal group). The term
          // comes from the same i18n key the label was rendered with, so
          // logging a moment cannot leave an English label in a Spanish card.
          var gLabel = (momentsEl.parentNode && momentsEl.parentNode.querySelector)
            ? momentsEl.parentNode.querySelector('.atf-ql-glabel')
            : null;
          if (gLabel) {
            var count = momentsEl.querySelectorAll('.atf-ql-moment').length;
            gLabel.textContent = _t('widget.activeTrip.quickLog.momentsGroup', 'Moments')
              + ' (' + count + ')';
          }
        }
      } catch (_) {}
    }

    if (qlAddBtn && qlAddBtn.addEventListener) {
      qlAddBtn.addEventListener('click', _qlAddMoment);
    }
    if (qlInput && qlInput.addEventListener) {
      qlInput.addEventListener('keydown', function (e) {
        if (e && e.key === 'Enter') { e.preventDefault(); _qlAddMoment(); }
      });
    }
    // ONE opener for the Quick Log's two journal controls (the ring and the
    // CTA): same canonical globalShowPanel path (it routes to the inline journal
    // side panel or the journal FullWidget bridge), same `opener` for focus
    // restoration. The ring passes `jumpSec` — the panel forwards its props
    // straight to mountJournalFull, which scrolls to that section — while the
    // CTA opens the journal as a whole ("Open Full Journal", not "go here").
    // globalRightInspector.openPanel is NOT part of that API, so never rely on it.
    var _qlOpenJournal = function (jumpSec) {
      var props = { tool: true, opener: qlOpenBtn };
      if (jumpSec) props.jumpSec = jumpSec;
      if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
        try { window.globalShowPanel('journal', props); return; } catch (_) {}
      }
      if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        try { window.globalRightInspector.mountPanel('journal', props); } catch (_) {}
      }
    };
    if (qlOpenBtn && qlOpenBtn.addEventListener) {
      qlOpenBtn.addEventListener('click', function () { _qlOpenJournal(null); });
    }
    var qlRingBtn = slotEl.querySelector('#atf-ql-ring');
    if (qlRingBtn && qlRingBtn.addEventListener) {
      qlRingBtn.addEventListener('click', function () {
        _qlOpenJournal(_jFirstMissing ? _jFirstMissing.id : null);
      });
    }
  }

  // Go/No-Go Pillar Tooltips (real values — no fabricated telemetry)
  var pillarTexts = {
    weather: '🌤️ Weather: ' + weatherVal + (cur && cur.wind != null ? '. Wind ' + Math.round(cur.wind) + ' km/h.' : ''),
    gear: '🎒 Gear: ' + gear.packedCount + '/' + gear.total + ' items packed (' + gear.pct + '%). Total pack ' + _fmtWt(gearTotalWt) + '.',
    safety: '👥 Safety: ' + (score != null ? 'Readiness score ' + score + '/100.' : (alertCount > 0 ? alertCount + ' trip ' + (alertCount === 1 ? 'alert' : 'alerts') + ' active.' : 'No trip alerts.')),
    prep: '✅ Prep: ' + (cs.weatherConfirmed ? 'Weather briefing confirmed.' : 'Weather briefing pending.') + ' ' + (cs.packedComplete ? 'Gear checklist confirmed.' : 'Gear checklist pending.')
  };

  var infoBox = slotEl.querySelector('#atf-pillar-info-box');
  var pillars = slotEl.querySelectorAll('.atf-pillar');
  pillars.forEach(function (pil) {
    pil.addEventListener('click', function () {
      var key = pil.getAttribute('data-pillar');
      if (infoBox && pillarTexts[key]) {
        infoBox.textContent = pillarTexts[key];
        infoBox.style.display = 'block';
      }
    });
  });

  // Interactive Gear Checklist Math + PERSISTENCE (user request: toggles
  // here are real pack mutations — write through td_gear_checklist and
  // invalidate packedComplete, mirroring GearPackWidget so the two surfaces
  // never disagree).
  var gearItems = slotEl.querySelectorAll('.atf-gear-item');
  var packStatus = slotEl.querySelector('#atf-gear-pack-status');
  var progFill = slotEl.querySelector('#atf-gear-prog-fill');
  var pillarGearVal = slotEl.querySelector('#atf-p-gear-val');
  var gTot = slotEl.querySelector('#atf-g-tot');
  var gBase = slotEl.querySelector('#atf-g-base');
  var gWorn = slotEl.querySelector('#atf-g-worn');
  var gCons = slotEl.querySelector('#atf-g-cons');

  function gearRowName(row) {
    try { return String(row.getAttribute('data-name') || ''); } catch (_) { return ''; }
  }

  function updateGearMath() {
    var total = gearItems.length;
    var packed = 0;
    var baseG = 0;
    var wornG = 0;
    var consG = 0;

    gearItems.forEach(function (row) {
      var chk = row.querySelector('.atf-gear-chk');
      var wt = parseFloat(row.getAttribute('data-weight')) || 0;
      var type = row.getAttribute('data-type');
      var isChecked = chk && chk.classList.contains('checked');

      if (isChecked) {
        packed++;
        if (type === 'worn') wornG += wt;
        else if (type === 'cons') consG += wt;
        else baseG += wt;
      }
    });

    var totalG = baseG + wornG + consG;
    // The stated completion is the canonical checklist pair; the DOM walk above
    // still owns the WEIGHTS (it reads what the rows carry). A row toggle writes
    // `td_gear_checklist`, so the seam answers with the new tick on this tick.
    var _pair = _gearChecklistPair();
    var pct = _pair ? _pair.pct : (total > 0 ? Math.round((packed / total) * 100) : 0);
    var pairPacked = _pair ? _pair.packed : packed;
    var pairTotal = _pair ? _pair.total : total;

    if (packStatus) packStatus.textContent = pct + '% Packed (' + pairPacked + '/' + pairTotal + ')';
    if (progFill) progFill.style.width = pct + '%';
    if (pillarGearVal) pillarGearVal.textContent = pct + '% Pkd';

    if (gTot) gTot.textContent = _fmtWt(totalG);
    if (gBase) gBase.textContent = _fmtWt(baseG);
    if (gWorn) gWorn.textContent = _fmtWt(wornG);
    if (gCons) gCons.textContent = _fmtWt(consG);
  }

  function setRowChecked(row, checked, persist) {
    var chk = row.querySelector('.atf-gear-chk');
    if (!chk) return;
    if (checked) chk.classList.add('checked');
    else chk.classList.remove('checked');
    if (persist) {
      var name = gearRowName(row);
      if (name) _persistGearUpdateThroughCore((function () { var o = {}; o[name] = checked; return o; })());
    }
  }

  gearItems.forEach(function (row) {
    var toggleRow = function (event) {
      if (event && event.target && event.target.closest) {
        // The used/unused toggle lives INSIDE this row and stops propagation, but
        // the guard is stated here too: a control that packs must not fire
        // because a different control inside it was pressed.
        if (event.target.closest('[data-atf-dw-toggle]')) return;
      }
      var chk = row.querySelector('.atf-gear-chk');
      if (!chk) return;
      var nowChecked = !chk.classList.contains('checked');
      setRowChecked(row, nowChecked, true);
      if (row.setAttribute) row.setAttribute('aria-pressed', nowChecked ? 'true' : 'false');
      updateGearMath();
      // SAY what happened. The row wrote the checklist and every tile on this
      // card re-rendered, which is exactly the moment a silent write reads as a
      // broken one: the reader cannot tell a row that toggled from a row whose
      // neighbour toggled. The message names the ITEM, because "Packed" alone
      // on a list of nineteen rows is an answer without a subject.
      var itemName = gearRowName(row);
      try {
        if (typeof window.globalShowToast === 'function' && itemName) {
          window.globalShowToast(
            (nowChecked ? '\u{1F392} ' : '\u{1F4CB} ') + _t('widget.activeTrip.gear.packedToast', 'Packed') + ' · ' + itemName,
            nowChecked
              ? _t('widget.activeTrip.gear.packedHint', 'It counts toward this trip\u2019s base weight.')
              : _t('widget.activeTrip.gear.unpackedHint', 'It is out of the bag, and off this trip\u2019s weight.'));
        }
      } catch (_) { /* a toast must never cost the write that already landed */ }
    };
    row.addEventListener('click', toggleRow);
    // `role="button"` owes the keyboard the same affordance a mouse gets.
    row.addEventListener('keydown', function (event) {
      if (!event) return;
      if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return;
      if (event.preventDefault) event.preventDefault();
      toggleRow(event);
    });
  });

  var packAllBtn = slotEl.querySelector('#atf-pack-all');
  if (packAllBtn) {
    packAllBtn.addEventListener('click', function () {
      var all = {};
      gearItems.forEach(function (row) {
        var name = gearRowName(row);
        setRowChecked(row, true, false);
        if (name) all[name] = true;
      });
      if (Object.keys(all).length) _persistGearUpdateThroughCore(all);
      updateGearMath();
    });
  }

  // "Open Gear Pack", not "Reset". This button used to CLEAR every packed row
  // from under the reader — a destructive write behind a 24px ghost button, on
  // a card whose whole job is to show what is packed, and one press from the
  // Pack All beside it. The card is a summary; the place to change the pack is
  // the pack, so the control now says where that is and opens it. Unpacking is
  // not lost: the Gear Pack surface's own Unpack All, and this card's Edit Pack
  // modal, both still do it — deliberately, not by omission.
  var openPackBtn = slotEl.querySelector('#atf-open-gear-pack');
  if (openPackBtn) {
    openPackBtn.addEventListener('click', function () {
      // The button IS the opener, so the modal's close can put focus back here
      // instead of stranding it on a removed node.
      _atfOpenGearPackPanel(openPackBtn);
    });
  }

  // Active state: inject dead-weight toggle buttons into each packed row and
  // wire them. The shared packedGroupsHtml stays toggle-free so the complete
  // state (which reuses it) never advertises actions it does not honour.
  //
  // The control's FIRST paint reads the canonical map, exactly as the click
  // handler does. It used to stamp every row "✓ used" / unpressed, so a row the
  // user had already marked unused came back claiming it was used until tapped
  // — the row and the audit hero above it contradicting each other on load.
  if (state === 'active') {
    var usedAtPaint = _usedKeyMap(_getUsedState());
    var packedRows = slotEl.querySelectorAll('.atf-gear-item');
    packedRows.forEach(function (row) {
      var chk = row.querySelector('.atf-gear-chk');
      if (!chk || !chk.classList.contains('checked')) return;
      var name = row.getAttribute('data-name') || '';
      if (!name) return;
      var unusedNow = _usedKeyValue(usedAtPaint, name) === false;
      // The row's OWN icon is already in the markup (the pack's `_itemVisual`),
      // so the injection never stamps a glyph over it — it only dims it when the
      // item is marked unused. It used to insert a 🎒 in front of every packed
      // row, which is how fifteen different items all claimed to be backpacks.
      var icon = row.querySelector('.atf-gear-ico');
      if (icon && icon.classList && typeof icon.classList.toggle === 'function') {
        icon.classList.toggle('is-unused', unusedNow);
      }
      // The NAME span, by its own class. This used to reach for `div > span` —
      // and the ROW ITSELF is a div, so that selector matched the item's ICON
      // first, renamed it `atf-gear-name` (a `flex:1` rule meant for text) and
      // tinted it red. So the glyph stretched to fill the row's free space
      // instead of fitting its own, and the name it was meant to mark never
      // changed colour at all. Tone is a class, like the icon's.
      var nameSpan = row.querySelector('.atf-gear-item-name');
      if (nameSpan && nameSpan.classList && typeof nameSpan.classList.toggle === 'function') {
        nameSpan.classList.toggle('is-unused', unusedNow);
      }
      var btn = document.createElement ? document.createElement('button') : null;
      if (btn) {
        btn.type = 'button';
        btn.setAttribute('data-atf-dw-toggle', '');
        btn.setAttribute('data-atf-dw-name', name);
        // `.atf-dw-toggle` is the class this widget's own stylesheet owns.
        btn.className = 'atf-dw-toggle ' + (unusedNow ? 'unused' : 'used');
        btn.setAttribute('aria-pressed', unusedNow ? 'true' : 'false');
        btn.setAttribute('aria-label', unusedNow
          ? ('Mark ' + name + ' as used (currently marked unused)')
          : ('Mark ' + name + ' as unused (dead weight)'));
        btn.title = 'Mark as used / unused';
        btn.textContent = unusedNow ? '✗ unused' : '✓ used';
        row.appendChild(btn);
      }
    });
  }

  // A closet photo can 404 after it was saved. The rows now draw the pack's own
  // visual, so this pane can carry a broken image too — and a broken-image box
  // on the row the user is deciding whether they needed is worse than the
  // item's own glyph. The SAME contract the Gear Pack card and the Gear
  // Optimizer apply, read off the same `data-visual-fallback` the resolver
  // writes. `error` does not bubble, so this is capture-phase and introduces no
  // inline `onerror` (AGENTS.md §3.6); bound to the SLOT, not to the rows,
  // because the gear pane re-renders on every mount.
  if (slotEl && typeof slotEl.addEventListener === 'function') {
    slotEl.addEventListener('error', function (ev) {
      var img = ev && ev.target;
      if (!img || !img.getAttribute || img.getAttribute('data-visual-fallback') == null) return;
      var fallback = img.getAttribute('data-visual-fallback') || '📦';
      // Remember the URL for this page load: a shop CDN that refuses a
      // hotlink answers every repaint the same way, and each try logged an
      // OpaqueResponseBlocking error (user report 2026-12-13). `_itemVisual`
      // draws the glyph at once for a remembered URL.
      try { _rememberBrokenPhoto(img.getAttribute && img.getAttribute('src')); } catch (_) {}
      var host = img.parentNode;
      if (!host) return;
      if (typeof img.remove === 'function') img.remove();
      else if (typeof host.removeChild === 'function') host.removeChild(img);
      host.textContent = fallback;
    }, true);
  }

  // Active state: dead weight toggles wiring
  if (state === 'active') {
    var dwBtns = slotEl.querySelectorAll('[data-atf-dw-toggle]');
    dwBtns.forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        var itemName = btn.getAttribute('data-atf-dw-name') || '';
        // The canonical transition: GearPackCore owns the flip (and its
        // persisted shape), so this row and the Gear Pack's dead-weight list
        // cannot land on different states for the same item.
        var isNowUnused = _toggleUsedState(itemName);

        btn.classList.toggle('unused', isNowUnused);
        btn.classList.toggle('used', !isNowUnused);
        btn.textContent = isNowUnused ? '✗ unused' : '✓ used';
        btn.setAttribute('aria-pressed', isNowUnused ? 'true' : 'false');
        btn.setAttribute('aria-label', isNowUnused
          ? ('Mark ' + itemName + ' as used (currently marked unused)')
          : ('Mark ' + itemName + ' as unused (dead weight)'));

        var rowItem = btn.closest ? btn.closest('.atf-gear-item') : null;
        if (rowItem) {
          var nameSpan = rowItem.querySelector('.atf-gear-item-name');
          if (nameSpan && nameSpan.classList && typeof nameSpan.classList.toggle === 'function') {
            nameSpan.classList.toggle('is-unused', isNowUnused);
          }
          // The icon is the ITEM's (photo or its own glyph); marking it dead
          // dims it rather than replacing it with a warning sign, because a row
          // that stops being a parka the moment you did not need it is a row
          // that lies about what is in the bag.
          var iconSpan = rowItem.querySelector('span.atf-gear-ico');
          if (iconSpan && iconSpan.classList && typeof iconSpan.classList.toggle === 'function') {
            iconSpan.classList.toggle('is-unused', isNowUnused);
          }
        }

        // Re-derive the totals from the canonical map AFTER the flip. Same
        // answer the handler's own mutated snapshot gave — but sourced from the
        // one owner, so a concurrent write from the Gear Pack cannot leave
        // this row's total describing a state that no longer exists.
        var usedAfter = _usedKeyMap(_getUsedState());
        var dG = 0;
        var dCount = 0;
        for (var i = 0; i < gear.items.length; i++) {
          var itm = gear.items[i];
          if (itm.packed && _usedKeyValue(usedAfter, itm.name) === false) {
            dG += itm.wt;
            dCount++;
          }
        }
        // The USED / UNUSED COUNTS move with the grams, or the tile pair would
        // answer yesterday's question: a flip that takes dead weight to 0 g must
        // also take "2 unused" to "0" and hand those two items back to Used.
        var usedCountEl = slotEl.querySelector('#atf-g-used');
        if (usedCountEl) usedCountEl.textContent = String(Math.max(0, gear.packedCount - dCount));
        var unusedCountEl = slotEl.querySelector('#atf-g-unused');
        if (unusedCountEl) {
          unusedCountEl.textContent = String(dCount);
          unusedCountEl.classList.toggle('red', dCount > 0);
          unusedCountEl.classList.toggle('green', dCount <= 0);
        }
        var dwValEl = slotEl.querySelector('#atf-g-dead');
        if (dwValEl) {
          dwValEl.textContent = dG > 0 ? _fmtWt(dG) : '0 g';
          dwValEl.classList.toggle('red', dG > 0);
          dwValEl.classList.toggle('green', dG <= 0);
        }
        var dwStatusEl = slotEl.querySelector('#atf-dw-status');
        if (dwStatusEl) {
          dwStatusEl.textContent = dG > 0 ? (_fmtWt(dG) + ' (' + dCount + ' ' + _t('widget.gearpack.dw.unused', 'unused') + ')') : ('0 g · ' + _t('widget.gearpack.dw.none', 'No dead weight'));
          // TONE IS THE CLASS'S, never an inline colour: the audit block was
          // re-tinted from JS while its background was set from a template
          // string, so the number and the panel could disagree. One owner —
          // the `.has-dead` class — now decides both.
          dwStatusEl.classList.toggle('red', dG > 0);
          dwStatusEl.classList.toggle('green', dG <= 0);
          var dwBlockEl = dwStatusEl.closest ? dwStatusEl.closest('.gp2-dw') : null;
          if (dwBlockEl) dwBlockEl.classList.toggle('has-dead', dG > 0);
        }
        if (typeof window.atHydrateHeroTools === 'function') {
          try { window.atHydrateHeroTools(document.getElementById('shell-canvas')); } catch (_) {}
        }
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast(isNowUnused ? _t('widget.activeTrip.gear.markedUnusedToast', '⚖️ Marked unused (dead weight)') : _t('widget.activeTrip.gear.markedUsedToast', '✓ Marked used'), itemName);
        }
      });
    });
  }

  // Launch Trip CTA Action — state-aware (user request): pre-deploy taps
  // deploy the trip; ACTIVE taps LOG MY TRIP → open the Journal panel (or
  // FINISH TRIP → summary when the journal plugin is off — user request:
  // don't show LOG MY TRIP without a journal); complete stays hidden.
  var launchBtn = slotEl.querySelector('.atf-launch-btn');
  if (launchBtn) {
    launchBtn.addEventListener('click', function () {
      _atfDeployOrReview();
    });
  }

  var sosBtn = slotEl.querySelector('#atf-sos-btn');
  if (sosBtn) {
    sosBtn.addEventListener('click', _runSosAction);
  }

  // "I have a problem" (user request 2026-10-17): runs the Travel Helper
  // panel's triage flow and reveals the sheet it renders in. The card that
  // used to carry this sits hidden on the canvas now, so the panel footer is
  // the surface that has to offer it.
  var problemBtn = slotEl.querySelector('#atf-problem-btn');
  if (problemBtn) {
    problemBtn.addEventListener('click', _runTriageAction);
  }


  // Live status ticker (user request): the countdown (pre-deploy) / elapsed
  // (active) hero keeps ticking every 30s while the panel is open, so the
  // widget reads as a live mission status. Cleaned up on unmount / re-mount.
  var statusBigEl = slotEl.querySelector ? slotEl.querySelector('#atf-status-big') : null;
  var _atClockMode = 'total'; // 'total' | 'lap'
  function _atTripStartMs() {
    try {
      var d = (draft && (draft.tripStartAt || draft.startDate || draft.start)) || null;
      if (!d) return 0;
      var ms = (typeof d === 'number') ? d : Date.parse(String(d));
      return (typeof ms === 'number' && isFinite(ms)) ? ms : 0;
    } catch (_) { return 0; }
  }
  function _atRouteKey() {
    try { return String((draft && (draft.routeId || draft.routeKey || draft.id)) || 'default'); } catch (_) { return 'default'; }
  }
  // THE LAP CLOCK IS THE TRIP'S OWN (js/trip-lap-timer.mjs). The old reading
  // took the latest check-in/break stamp as the boundary, so a BREAK RESTARTED
  // the lap instead of pausing it (user request 2026-12-11: "when we start the
  // trip the lap starts running, when the user checks in a location we also
  // reset the lap and keep it running, if take a break the lap is paused"). The
  // module derives the lap from start + check-in boundaries and SUBTRACTS the
  // breaks, so a rest costs the lap nothing and a check-in is the only reset.
  function _atLapTimer() {
    try { return (typeof window !== 'undefined' && window.TripLapTimer) || null; } catch (_) { return null; }
  }
  function _atLapSnapshot() {
    var TLT = _atLapTimer();
    if (!TLT || typeof TLT.tripLapSnapshot !== 'function') return null;
    try { return TLT.tripLapSnapshot(draft) || null; } catch (_) { return null; }
  }
  function _atLapBoundaryMs() {
    var best = _atTripStartMs();
    var key = _atRouteKey();
    try {
      var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
      if (WC && typeof WC.loadCheckins === 'function') {
        var list = WC.loadCheckins(window.localStorage, key) || [];
        for (var i = 0; i < list.length; i++) {
          var ts = list[i] && list[i].timestamp;
          if (typeof ts === 'number' && isFinite(ts) && ts > best) best = ts;
        }
      }
      if (WC && typeof WC.loadBreaks === 'function') {
        var breaks = WC.loadBreaks(window.localStorage, key) || [];
        for (var j = 0; j < breaks.length; j++) {
          var b = breaks[j] || {};
          if (typeof b.startedAt === 'number' && isFinite(b.startedAt) && b.startedAt > best) best = b.startedAt;
          if (typeof b.endedAt === 'number' && isFinite(b.endedAt) && b.endedAt > best) best = b.endedAt;
        }
      }
    } catch (_) {}
    return best;
  }
  function _atLapElapsedSecs() {
    // The module's answer first: one lap clock for the hero, the log and the
    // stored section. The derivation below is the standalone fallback for a
    // sandbox that never loaded it.
    var snap = _atLapSnapshot();
    if (snap && snap.ok) return Math.max(0, Math.floor((Number(snap.lapMs) || 0) / 1000));
    var b = _atLapBoundaryMs();
    if (!(b > 0)) return _getElapsedSecs();
    var secs = Math.floor((Date.now() - b) / 1000);
    return secs >= 0 ? secs : 0;
  }
  function _atClockText() {
    var nextSecs = state === 'active'
      ? (_atClockMode === 'lap' ? _atLapElapsedSecs() : _getElapsedSecs())
      : _getStartsInSecs(draft);
    var txt = nextSecs != null
      ? (state === 'active' ? _fmtClock(nextSecs) : _fmtCountdown(nextSecs))
      : '';
    if (state !== 'active') return '⏳ ' + (txt || _t('widget.activeTrip.status.readyToDepart', 'Ready to depart'));
    // A paused lap SAYS so: a frozen number with no reason reads like a broken
    // clock, and the pause is the one thing the walker can act on.
    var lapSnap = (_atClockMode === 'lap') ? _atLapSnapshot() : null;
    if (lapSnap && lapSnap.ok && lapSnap.paused) {
      return '⏸ ' + (txt || _t('widget.activeTrip.lap.paused', 'Paused')) + ' · ' + _t('widget.activeTrip.lap.pausedTag', 'paused');
    }
    var prefix = _atClockMode === 'lap' ? '◷ ' : '⏱ ';
    return prefix + (txt || _t('widget.activeTrip.status.liveNow', 'Live'));
  }
  function _atRenderClock() {
    if (!statusBigEl) return;
    var nextBig = _atClockText();
    var valEl = statusBigEl.querySelector ? statusBigEl.querySelector('[data-at-clock-value]') : null;
    if (valEl) valEl.textContent = String(nextBig).replace(/^[^ ]+\s*/, '');
    else statusBigEl.textContent = nextBig;
    statusBigEl.setAttribute('data-at-clock-mode', _atClockMode);
    // The ROW carries the mode its clock is showing. In lap mode the big clock
    // already states the lap, so the counter beside it repeated the same
    // number — the row's mode class hides it (BriefingPanel.css), instead of a
    // per-tick inline style reaching into a sibling's layout.
    var topRow = statusBigEl.parentNode;
    if (topRow && topRow.classList && typeof topRow.classList.toggle === 'function') {
      topRow.classList.toggle('br-ot-lap-mode', _atClockMode === 'lap');
    }
  }
  // ONE lap log for the hero, the modal and the stored record. The module's
  // rows carry the reason a lap began (`start` / `checkin`) and the place it
  // began at; the fallback below is the old boundary list, kept for a surface
  // that has not published the module.
  function _atLapRows() {
    var snap = _atLapSnapshot();
    if (snap && snap.ok && snap.laps.length) return snap.laps;
    // A trip whose check-ins were cleared still states its laps in the record.
    try {
      var TG = (typeof window !== 'undefined') ? window.TripGate : null;
      var stored = TG && typeof TG.readGateSection === 'function' ? TG.readGateSection(draft, 'laps') : null;
      if (stored && Array.isArray(stored.laps) && stored.laps.length) return stored.laps;
    } catch (_) { /* no stored log — derive below */ }
    return [];
  }
  function _atResolveWaypointPlace(place) {
    var raw = String(place || '').trim();
    if (!raw) return '';
    var low = raw.toLowerCase();
    var wps = [];
    var saved = null;
    try {
      saved = (typeof window !== 'undefined' && window.RouteUiHelpers
        && typeof window.RouteUiHelpers.findSavedRoute === 'function' && draft && draft.routeId)
        ? window.RouteUiHelpers.findSavedRoute(draft.routeId) : null;
      wps = (saved && Array.isArray(saved.waypoints)) ? saved.waypoints
        : ((draft && Array.isArray(draft.waypoints)) ? draft.waypoints : []);
    } catch (_) { wps = []; saved = null; }

    // Special return/home token used by check-ins.
    if (low === 'wp-return' || low === 'return' || low === 'wp-home' || low === 'home') {
      var origin = (draft && (draft.originName || draft.originLabel || draft.origin || draft.startName || draft.startLabel)) || (saved && (saved.originName || saved.originLabel || saved.origin)) || '';
      if (origin && typeof origin === 'object') origin = origin.name || origin.label || origin.address || '';
      origin = String(origin || '').trim();
      if (origin) return _t('widget.activeTrip.lap.returnTo', 'Return to {place}', { place: origin });
      var dest = (draft && (draft.destinationName || draft.destinationLabel || draft.destination || draft.destName || draft.dest)) || (saved && (saved.destinationName || saved.destinationLabel || saved.destination)) || '';
      if (dest && typeof dest === 'object') dest = dest.name || dest.label || dest.address || '';
      dest = String(dest || '').trim();
      if (dest) return _t('widget.activeTrip.lap.returnTo', 'Return to {place}', { place: dest });
      return _t('widget.activeTrip.lap.return', 'Return');
    }

    var wp = null;
    for (var i = 0; i < wps.length; i++) {
      var w = wps[i] || {};
      var wid = String(w.id || w.wpId || w.uid || w.key || '').trim();
      if (wid && wid.toLowerCase() === low) { wp = w; break; }
    }
    if (!wp) {
      var m = /^wp-(\d+)$/i.exec(raw);
      if (m) {
        var idx = parseInt(m[1], 10);
        if (idx >= 0 && idx < wps.length) wp = wps[idx];
      }
    }
    // Some routes store start/end as synthetic waypoints; also try destination.
    if (!wp && (low === 'wp-dest' || low === 'destination' || low === 'dest')) {
      var dname = (draft && (draft.destinationName || draft.destinationLabel || draft.destName)) || (saved && (saved.destinationName || saved.destinationLabel)) || '';
      if (dname && typeof dname === 'object') dname = dname.name || dname.label || dname.address || '';
      dname = String(dname || '').trim();
      if (dname) return dname;
      if (draft && draft.destination && typeof draft.destination === 'object') wp = draft.destination;
    }

    if (!wp) {
      // If it already looks human (not wp-id), keep it.
      if (!/^wp-[a-z0-9_-]+$/i.test(raw)) return raw;
      // Last resort: show coordinates from draft destination/origin if ids match common names.
      return raw;
    }
    var name = String(wp.name || wp.label || wp.title || wp.address || '').trim();
    if (name) return name;
    var lat = (wp.lat != null ? wp.lat : (wp.latitude != null ? wp.latitude : (Array.isArray(wp.coords) ? wp.coords[0] : (wp.location && wp.location.lat))));
    var lon = (wp.lon != null ? wp.lon : (wp.lng != null ? wp.lng : (wp.longitude != null ? wp.longitude : (Array.isArray(wp.coords) ? wp.coords[1] : (wp.location && (wp.location.lng != null ? wp.location.lng : wp.location.lon))))));
    if (typeof lat === 'number' && typeof lon === 'number' && isFinite(lat) && isFinite(lon)) {
      return lat.toFixed(5) + ', ' + lon.toFixed(5);
    }
    return raw;
  }

  function _atLapReasonLabel(lap) {
    var place = _atResolveWaypointPlace(lap && lap.place ? String(lap.place) : '');
    if (lap && lap.reason === 'start') return _t('widget.activeTrip.lap.start', 'Trip start');
    return place
      ? _t('widget.activeTrip.lap.checkinAt', 'Check-in · {place}', { place: place })
      : _t('widget.activeTrip.lap.checkin', 'Check-in');
  }
  function _atPublishLaps() {
    var TLT = _atLapTimer();
    if (!TLT || typeof TLT.persistTripLaps !== 'function') return null;
    try { return TLT.persistTripLaps(draft) || null; } catch (_) { return null; }
  }
  function _atLapLogs() {
    var key = _atRouteKey();
    var start = _atTripStartMs();
    var logs = [];
    if (start > 0) logs.push({ type: 'start', at: start, label: _t('widget.activeTrip.lap.start', 'Trip start') });
    try {
      var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
      if (WC && typeof WC.loadCheckins === 'function') {
        var checks = WC.loadCheckins(window.localStorage, key) || [];
        for (var i = 0; i < checks.length; i++) {
          var c = checks[i] || {};
          if (typeof c.timestamp === 'number') {
            logs.push({ type: 'checkin', at: c.timestamp, label: _t('widget.activeTrip.lap.checkin', 'Check-in') + (c.name ? (' · ' + c.name) : (c.wpId ? (' · ' + c.wpId) : '')) });
          }
        }
      }
      if (WC && typeof WC.loadBreaks === 'function') {
        var breaks = WC.loadBreaks(window.localStorage, key) || [];
        for (var j = 0; j < breaks.length; j++) {
          var b = breaks[j] || {};
          if (typeof b.startedAt === 'number') logs.push({ type: 'break-start', at: b.startedAt, label: _t('widget.activeTrip.lap.breakStart', 'Break start') });
          if (typeof b.endedAt === 'number') logs.push({ type: 'break-end', at: b.endedAt, label: _t('widget.activeTrip.lap.breakEnd', 'Break end') });
        }
      }
    } catch (_) {}
    logs.sort(function (a, b) { return a.at - b.at; });
    return logs;
  }
  // THE LAP LIST (user request 2026-12-11): "elapsed time and laps (and reason
  // for resetting lap) is written as part of the trip … so we can export it or
  // store it and show it later". Each row states the lap, what STARTED it (the
  // trip's start or the check-in that reset it, named), when it began and how
  // long it ran with the breaks removed. Before showing, the log is published
  // into the trip record, so opening the list IS the save.
  function _atShowLapLogs() {
    var rows = _atLapRows();
    _atPublishLaps();
    var snap = _atLapSnapshot();
    var pausedNow = !!(snap && snap.ok && snap.paused);
    var items = [];
    for (var i = 0; i < rows.length; i++) {
      var lap = rows[i] || {};
      var when = '';
      try { when = new Date(Number(lap.startedAt) || 0).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch (_) { when = ''; }
      var ms = Number(lap.ms) || 0;
      var isCurrent = i === rows.length - 1;
      items.push('<li class="atf-lap-row" style="display:grid;grid-template-columns:28px minmax(0,1fr) auto;align-items:center;gap:10px;padding:10px ' + (isCurrent ? '8px' : '0') + ';border-bottom:1px solid rgba(148,163,184,.12);' + (isCurrent ? 'background:rgba(6,182,212,.06);border-radius:10px;margin:0 -8px;' : '') + '">'
        + '<span class="atf-lap-n" style="width:24px;height:24px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;font:700 11px/1 Inter,system-ui,sans-serif;color:var(--text-secondary,#94a3b8);background:rgba(148,163,184,.10);">' + _esc(String(i + 1)) + '</span>'
        + '<span class="atf-lap-main" style="min-width:0;display:flex;flex-direction:column;gap:2px;">'
        + '<span class="atf-lap-why" style="font:700 13px/1.25 Inter,system-ui,sans-serif;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _esc(_atLapReasonLabel(lap)) + '</span>'
        + '<span class="atf-lap-meta" style="font:600 11px/1.2 Inter,system-ui,sans-serif;color:var(--text-tertiary,#94a3b8);">' + _esc(when) + (isCurrent ? ' · ' + _esc(_t('widget.activeTrip.lap.current', 'Current')) : '') + (isCurrent && pausedNow ? ' · ' + _esc(_t('widget.activeTrip.lap.pausedTag', 'paused')) : '') + '</span>'
        + '</span>'
        + '<span class="atf-lap-time" style="font:800 14px/1 Sora,Inter,system-ui,sans-serif;color:var(--text-primary,#f8fafc);font-variant-numeric:tabular-nums;white-space:nowrap;">' + _esc(_fmtClock(Math.max(0, Math.floor(ms / 1000)))) + '</span>'
        + '</li>');
    }
    var content = items.length
      ? '<ol class="atf-lap-list" style="list-style:none;margin:0;padding:0;">' + items.join('') + '</ol>'
      : '<p class="atf-lap-empty" style="margin:8px 0 0;font:500 13px/1.5 Inter,system-ui,sans-serif;color:var(--text-secondary,#94a3b8);">' + _esc(_t('widget.activeTrip.lap.none', 'No laps yet.')) + '</p>';
    if (snap && snap.ok) {
      content += '<div class="atf-lap-total" style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:14px;padding-top:12px;border-top:1px solid rgba(148,163,184,.18);">'
        + '<span style="font:600 12px/1.4 Inter,system-ui,sans-serif;color:var(--text-secondary,#94a3b8);">' + _esc(_t('widget.activeTrip.lap.totalWalking', 'Elapsed walking time (breaks removed)')) + '</span>'
        + '<strong style="font:800 14px/1 Sora,Inter,system-ui,sans-serif;color:var(--text-primary,#f8fafc);font-variant-numeric:tabular-nums;">' + _esc(_fmtClock(Math.max(0, Math.floor((Number(snap.totalMs) || 0) / 1000)))) + '</strong>'
        + '</div>';
    }
    if (typeof window.globalShowModal === 'function') {
      window.globalShowModal({
        title: _t('widget.activeTrip.lap.logsTitle', 'Lap logs'),
        content: content,
        buttons: [{ label: _t('common.close', 'Close'), value: 'close' }]
      });
      return;
    }
    // Fallback: lightweight modal when no global modal host is available.
    try {
      var old = document.getElementById('atf-lap-logs-modal');
      if (old && old.parentNode) old.parentNode.removeChild(old);
      var wrap = document.createElement('div');
      wrap.id = 'atf-lap-logs-modal';
      wrap.style.cssText = 'position:fixed;inset:0;z-index:10050;display:flex;align-items:center;justify-content:center;background:rgba(2,6,23,.56);padding:16px;';
      wrap.innerHTML = '<div role="dialog" aria-modal="true" aria-label="' + _esc(_t('widget.activeTrip.lap.logsTitle', 'Lap logs')) + '" style="max-width:min(520px,100%);width:100%;max-height:min(80vh,720px);overflow:auto;background:var(--surface-1,#0f172a);color:var(--text-primary,#f8fafc);border:1px solid rgba(255,255,255,.12);border-radius:14px;padding:16px;box-shadow:0 20px 60px rgba(0,0,0,.45)">'
        + '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px;">'
        + '<strong style="font:800 16px/1.2 Sora,Inter,system-ui,sans-serif;color:var(--text-primary,#f8fafc)">' + _esc(_t('widget.activeTrip.lap.logsTitle', 'Lap logs')) + '</strong>'
        + '<button type="button" data-at-lap-close="1" aria-label="' + _esc(_t('common.close', 'Close')) + '" style="border:0;background:transparent;color:var(--text-secondary,#94a3b8);font:700 18px/1 Inter,system-ui;cursor:pointer;padding:4px 8px;">×</button>'
        + '</div>' + content + '</div>';
      wrap.addEventListener('click', function (e) {
        if (!e) return;
        if (e.target === wrap || (e.target && e.target.closest && e.target.closest('[data-at-lap-close]'))) {
          if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
        }
      });
      document.body.appendChild(wrap);
      return;
    } catch (_) {}
  }
  if (statusBigEl && (state === 'active' || state === 'pre-deploy')) {
    statusBigEl.style.cursor = 'pointer';
    statusBigEl.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      if (ev && ev.target && ev.target.closest && ev.target.closest('[data-at-lap-logs]')) return;
      if (state !== 'active') return;
      _atClockMode = (_atClockMode === 'lap') ? 'total' : 'lap';
      _atRenderClock();
    });
    // The LAPS door is part of the clock for everyone (user request
    // 2026-12-11): the lap log is the trip's own record, not a developer probe,
    // so the control that opens it may not depend on an identity flag. A host
    // card that already rendered the button is left alone.
    try {
      if (statusBigEl.parentNode && !statusBigEl.parentNode.querySelector('[data-at-lap-logs]')) {
        var lapBtn = document.createElement('button');
        lapBtn.type = 'button';
        lapBtn.className = 'atf-lap-logs-btn';
        lapBtn.setAttribute('data-at-lap-logs', '1');
        lapBtn.textContent = _t('widget.activeTrip.lap.logsTitle', 'Laps');
        lapBtn.title = _t('widget.activeTrip.lap.logsTitle', 'Lap logs');
        lapBtn.setAttribute('aria-label', _t('widget.activeTrip.lap.logsTitle', 'Lap logs'));
        lapBtn.addEventListener('click', function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); _atShowLapLogs(); });
        statusBigEl.parentNode.insertBefore(lapBtn, statusBigEl.nextSibling);
      }
      try { if (typeof window !== 'undefined') window.globalShowLapLogs = _atShowLapLogs; } catch (_) {}
    } catch (_) {}
    _atRenderClock();
    // THE LAP IS THE TRIP'S, SO THE TRIP KEEPS IT: a check-in resets the lap and
    // a break pauses it, and both events re-publish the log into the trip record
    // (one writer, the gate's `laps` section). Publishing on the events rather
    // than on the ticker keeps a stationary walker from rewriting the draft
    // every second for the same numbers.
    _atPublishLaps();
    // Cache the progress DOM and only recompute window progress every 5s.
    // The old 1s tick read localStorage, resolved the saved route and rewrote
    // the ticks HTML every second even when the numbers were unchanged.
    var _winPaintAt = 0;
    var _barFillEl = slotEl.querySelector ? slotEl.querySelector('#atf-status-bar-fill') : null;
    var _barEl = slotEl.querySelector ? slotEl.querySelector('#atf-status-bar') : null;
    var _ticksEl = slotEl.querySelector ? slotEl.querySelector('#atf-status-bar-ticks') : null;
    var _barLblEl = slotEl.querySelector ? slotEl.querySelector('#atf-status-bar-lbl') : null;
    var _lastTicksHtml = null;
    var _lastBarLabel = null;
    var _lastBarPct = -1;
    var lapRefresh = function () { try { _atPublishLaps(); _atRenderClock(); _winPaintAt = 0; } catch (_) {} };
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      try { window.addEventListener('td:waypoint-checkin', lapRefresh); } catch (_) {}
      try { window.addEventListener('td:trip-break', lapRefresh); } catch (_) {}
    }
    // 1s cadence for the clock; progress/daylight repaint at most every 5s.
    var ticker = setInterval(function () {
      _atRenderClock();
      if (state !== 'active') return;
      var nowMs = Date.now();
      if (nowMs - _winPaintAt < 5000) return;
      _winPaintAt = nowMs;
      // Remaining-daylight countdown keeps ticking too (user request 2026-09
      // audit): re-query each paint — a late weather fill can replace the chip.
      try {
        var dlChip = slotEl.querySelector ? slotEl.querySelector('#atf-daylight-chip') : null;
        if (dlChip) {
          var setMs = _atfSunsetMs(_getWeather());
          if (setMs != null) {
            var dlSt = _atfDaylightChipState(setMs);
            var dlCls = 'atf-sun-chip atf-daylight-chip' + (dlSt.cls ? ' ' + dlSt.cls : '');
            if (dlChip.className !== dlCls) dlChip.className = dlCls;
            if (dlChip.textContent !== dlSt.text) dlChip.textContent = dlSt.text;
          }
        }
      } catch (_) { /* best-effort */ }
      // Trip-window progress bar ticks with the same clock (user request).
      try {
        var wp = _atfWindowProgress(draft, state);
        if (wp && _barFillEl && _barFillEl.style && _lastBarPct !== wp.pct) {
          _barFillEl.style.width = wp.pct + '%';
          _lastBarPct = wp.pct;
        }
        if (wp && _barEl && _barEl.setAttribute && _barEl.getAttribute('aria-valuenow') !== String(wp.pct)) {
          _barEl.setAttribute('aria-valuenow', String(wp.pct));
          _barEl.setAttribute('aria-valuetext', _atfWinBarLabel(wp));
          _barEl.className = 'atf-status-bar ' + _atfWinPaceClass(wp);
        }
        if (wp && _ticksEl && _ticksEl.innerHTML !== undefined) {
          var th = _atfWinTicksHtml(wp);
          if (th !== _lastTicksHtml) { _ticksEl.innerHTML = th; _lastTicksHtml = th; }
        }
        if (wp && _barLblEl) {
          var bl = _atfWinBarLabel(wp);
          if (bl !== _lastBarLabel) { _barLblEl.textContent = bl; _lastBarLabel = bl; }
        }
      } catch (_) { /* best-effort */ }
    }, 1000);
    slotEl.__atfCleanup = function () {
      clearInterval(ticker);
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        try { window.removeEventListener('td:waypoint-checkin', lapRefresh); } catch (_) {}
        try { window.removeEventListener('td:trip-break', lapRefresh); } catch (_) {}
      }
      slotEl.__atfCleanup = null;
    };
  }

  // Conditions-card hazard review CTA (user request): opens the SAME
  // canonical review dialog as the AT hero — the panel can never disagree
  // with the hero's hazard gate.
  var reviewBtn = slotEl.querySelector ? slotEl.querySelector('#atf-review-hazards-btn') : null;
  if (reviewBtn && reviewBtn.addEventListener && typeof window !== 'undefined' && typeof window.atReviewHazards === 'function') {
    reviewBtn.addEventListener('click', function () {
      try { window.atReviewHazards(); } catch (_) {}
    });
  }

  // Completed trip → Open Trip Summary shortcut (finish flow stays
  // reachable). User request: it must open the SAME Trip Details modal Trip
  // History shows for the finished trip — the canonical seam
  // atOpenWrapSummaryDetails (ActiveTripView) does exactly that; the legacy
  // summary panel stays as the fallback when that seam is unavailable.
  var summaryBtn = slotEl.querySelector ? slotEl.querySelector('#atf-complete-summary') : null;
  if (summaryBtn && summaryBtn.addEventListener && typeof window !== 'undefined') {
    summaryBtn.addEventListener('click', function () {
      try {
        if (typeof window.atOpenWrapSummaryDetails === 'function') {
          window.atOpenWrapSummaryDetails();
        } else if (typeof window.globalShowPanel === 'function') {
          window.globalShowPanel('summary');
        }
      } catch (_) {}
    });
  }


  // Live Conditions card removed (user request); no conditions slot or late-fill repaint.

  // Trip Dialer companion card re-render on a same-tab draft write (user
  // report: the trip start was updated but the card kept the OLD departure).
  // The card is rendered ONCE at mount from the draft/state read above, and
  // `storage` never fires in the tab that wrote the draft, so without this
  // the only way to see a new start here was to close and reopen the panel.
  // Same signal the Briefing host watches; the render is re-read, not cached.
  try {
    var compHost = (slotEl.querySelector && typeof slotEl.querySelector === 'function')
      ? slotEl.querySelector('.atf-companion-host') : null;
    if (compHost && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      var compListener = function () {
        try {
          if (!compHost || typeof compHost.innerHTML === 'undefined') return;
          var _cd = _getDraft() || {};
          var _cst = _getTripState();
          var _cwin = _atfWindowProgress(_cd, _cst);
          var _cel = _getElapsedSecs();
          var fresh = _companionCardHtml(_cd, _cst, _getWeather(), {
            clock: (_cel != null) ? ('⏱ ' + _fmtClock(_cel)) : '',
            returnLabel: (_cwin && _cwin.label) || '',
            checkinLabel: _t('widget.activeTrip.companion.checkIn', 'Check in'),
            routeTab: tabRouteOn
          });
          // No renderer / disabled plugin ⇒ leave the host exactly as it is;
          // blanking it would delete a card the user is currently reading.
          if (!fresh) return;
          compHost.innerHTML = fresh;
          // innerHTML drops the card's toggle + activation listeners, so the
          // re-render is followed by the same wiring the mount performed.
          _wireCompanionCard(slotEl);
        } catch (_) { /* best-effort — a failed re-render never breaks the panel */ }
      };
      window.addEventListener('at:draft_saved', compListener);
      window.addEventListener('td:trip-changed', compListener);
      // A check-in pressed on the CARD re-renders through this same path, so
      // the clock, progress and next stop move together.
      slotEl.__atfCompanionRefresh = compListener;
      var _prevCompCleanup = (typeof slotEl.__atfCleanup === 'function') ? slotEl.__atfCleanup : null;
      slotEl.__atfCleanup = function () {
        if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
          try { window.removeEventListener('at:draft_saved', compListener); } catch (_) {}
          try { window.removeEventListener('td:trip-changed', compListener); } catch (_) {}
        }
        if (typeof _prevCompCleanup === 'function') { try { _prevCompCleanup(); } catch (_) {} }
        slotEl.__atfCleanup = null;
      };
    }
  } catch (_) { /* best-effort — slot may be absent in stubs */ }
}

function unmountActiveTripFull(slotEl) {
  try {
    if (slotEl && typeof slotEl.querySelector === 'function' && typeof window !== 'undefined'
        && typeof window.unmountTripRouteFull === 'function') {
      var _rp = slotEl.querySelector('[data-atf-route-panel]');
      if (_rp && _rp.__trfMounted) window.unmountTripRouteFull(_rp);
    }
  } catch (_) {}
  if (!slotEl) return;
  if (typeof slotEl.__atfCleanup === 'function') { try { slotEl.__atfCleanup(); } catch (_) {} }
  slotEl.innerHTML = '';
}

var TEMPLATE = '<div id="at-insp-activetrip"></div>';

var ActiveTripPanel = {
  id: 'active',
  mount: function (slotEl, props) {
    return mountActiveTripFull(slotEl, Object.assign({}, props, { compact: false }));
  },
  unmount: function (slotEl) {
    return unmountActiveTripFull(slotEl);
  },
  refresh: function (slotEl, props) {
    return mountActiveTripFull(slotEl, Object.assign({}, props, { compact: false }));
  }
};

if (typeof window !== 'undefined') {
  window.ActiveTripFullTemplate = TEMPLATE;
  window.mountActiveTripFull = mountActiveTripFull;
  window.unmountActiveTripFull = unmountActiveTripFull;
  window.mountActiveTripFullWidget = mountActiveTripFull;
  window.unmountActiveTripFullWidget = unmountActiveTripFull;
  window.ActiveTripPanel = ActiveTripPanel;

  if (window.globalRightInspector && typeof window.globalRightInspector.registerPanel === 'function') {
    try { window.globalRightInspector.registerPanel('active', ActiveTripPanel); } catch (_) {}
  }

  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('ActiveTripFull', {
      name: 'Active Trip',
      category: 'trips',
      icon: '🚀',
      mount: mountActiveTripFull,
      unmount: unmountActiveTripFull
    });
  }
}

export { mountActiveTripFull, unmountActiveTripFull, ActiveTripPanel, TEMPLATE };

// ── Offline safety card (audit §3.14 tier 0) ─────────────────────────────
// The SOS dialog shows the contact and the coordinates; this adds the artefact
// a walker can read out or copy when there is no signal. Nothing is transmitted.
function _atHelpCard() {
  var draft = {};
  try {
    // The host's store, not a bare global: in a browser these are the same
    // object, but only the window one exists in every mount (tests, embeds).
    var store = (typeof window !== 'undefined' && window.localStorage) ? window.localStorage
      : ((typeof localStorage !== 'undefined') ? localStorage : null);
    var raw = store ? store.getItem('td_shell_designer_draft') : null;
    draft = raw ? (JSON.parse(raw) || {}) : {};
  } catch (_) { draft = {}; }
  var contact = {};
  try {
    var rd = (typeof window !== 'undefined')
      ? (window.readEmergencyContact || window.getEmergencyContact || window.loadEmergencyContact)
      : null;
    if (typeof rd === 'function') contact = rd() || {};
    else if (typeof window !== 'undefined' && window.Profile && window.Profile.emergencyContact) {
      contact = window.Profile.emergencyContact || {};
    }
  } catch (_) { contact = {}; }
  var loc = null;
  try {
    if (typeof window !== 'undefined' && typeof window.atCurrentLocation === 'function') {
      loc = window.atCurrentLocation(draft);
    }
  } catch (_) { loc = null; }
  var last = loc && loc.lastArrival;
  return buildSafetyCard({
    tripName: draft.tripName || [draft.origin, draft.destination].filter(Boolean).join(' \u2192 '),
    lastArrival: last ? { name: last.name } : null,
    coords: (last && typeof last.lat === 'number' && typeof last.lon === 'number')
      ? { lat: last.lat, lon: last.lon } : null,
    progress: loc ? (loc.arrivedCount + ' / ' + loc.total + ' stops') : '',
    plannedReturn: draft.plannedReturnLabel || '',
    contact: contact
  });
}

// The separate safety-card trigger is gone (user request 2026-11): its content
// lives in the SOS dialog above, so there is one safety surface and no second
// entry point that could drift from it.
