/**
 * activity-icons.mjs — THE activity glyphs and tints.
 * =============================================================================
 * One activity is drawn in many places: the Trip Designer's activity grid, the
 * ✨ Triggers rows, the saved-routes list, the trip history rows, the print
 * export. Each of them used to carry its own copy — an inline `<svg>` here, an
 * emoji there — so the same "hike" was a 🥾, a ⛰️, a 🏔️ and two different
 * mountain paths depending on the surface (user request: "make the stroke svgs
 * and tint for those activities canonical, and replace the old way to show the
 * activities (with emojis). put it in a single place, so we have 1 source of
 * truth").
 *
 * This module is that place, and it is the ONLY one:
 *   • `ACTIVITY_ICON_PATHS` — the stroke paths, in the app's `ul-ico-svg`
 *     vocabulary (24px box, currentColor stroke), keyed by the designer's ids.
 *   • `ACTIVITY_TINTS` — the same five colours the designer grid paints, so a
 *     tinted glyph elsewhere matches the tile the user picked.
 *   • `activityIconKey` — the ONE id normaliser (`walking` → `walk`,
 *     `cycling` → `cycle`, `trail` → `run`, …). Every surface asks this, so a
 *     route id and a designer id resolve to the same drawing.
 *
 * Publishing: `globalThis.ActivityIcons` carries the same functions for the
 * classic/global seams the designer modules already read (they are ES modules
 * too, but they are also evaluated standalone by their harnesses — a global
 * read keeps those honest instead of throwing on a stripped import). The shell
 * imports this module before `mount.mjs`, so the global always exists first.
 *
 * No emoji is exported, on purpose: an emoji is a font glyph with no tint and
 * no stroke, which is exactly the drift this file removes.
 */

var STROKE_ATTRS = 'class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none"'
  + ' stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'
  + ' aria-hidden="true" focusable="false"';

/** The five activities, as stroke paths (the designer grid's own drawings). */
export const ACTIVITY_ICON_PATHS = {
  custom: '<path d="M12 20h9"></path><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"></path>',
  walk: '<circle cx="13" cy="4.5" r="1.8"></circle><path d="M9 20l2.2-5.2 2.3-2.3 2 2.2L17 20"></path><path d="M11.2 14.8 9.5 13l.8-3.2 3.1-1.5 2.3 1.7"></path>',
  hike: '<path d="M2 19h20"></path><path d="M9.5 18.5 14 9l4.5 9.5"></path><path d="M4.5 18.5 8 12l1.6 2.7"></path>',
  cycle: '<circle cx="6.5" cy="17" r="3.2"></circle><circle cx="17.5" cy="17" r="3.2"></circle><path d="M6.5 17l4-7h3l2 3.5h2"></path><path d="M10.5 10l2 7"></path><path d="M14.5 10l1.2 3.5"></path><circle cx="14.8" cy="6.2" r="1.2"></circle>',
  run: '<circle cx="14.5" cy="4.5" r="1.7"></circle><path d="M8 20l3.2-4.6 2.7-1.5 2.2 2.1"></path><path d="M11.2 15.4 9.8 12.8l2.7-2.8 3.2 1.2"></path><path d="M16.1 16l2.9 3"></path>'
};

/** The grid's tint per activity — the colour of the tile the user picked. */
export const ACTIVITY_TINTS = {
  custom: '#a78bfa',
  walk: '#22d3ee',
  hike: '#34d399',
  cycle: '#f59e0b',
  run: '#fb7185'
};

// Every spelling an activity arrives under. The designer sends walk/hike/cycle/
// run/custom; saved routes and imports send walking/hiking/cycling/running; a
// historical record can carry a word ("trail run") that only matches by stem.
var ALIASES = {
  walk: 'walk', walking: 'walk', stroll: 'walk',
  hike: 'hike', hiking: 'hike', trek: 'hike', trekking: 'hike',
  cycle: 'cycle', cycling: 'cycle', bike: 'cycle', biking: 'cycle', bicycle: 'cycle',
  run: 'run', running: 'run', jog: 'run', trail: 'run',
  custom: 'custom'
};

/**
 * The canonical icon id for any activity spelling.
 *
 * Exact alias first, then a STEM match in the same order (so "trail running"
 * resolves to `run`), then the trip's default glyph (`hike`) — the one every
 * surface already used when it could not classify the activity.
 */
export function activityIconKey(id) {
  var raw = String(id == null ? '' : id).toLowerCase().trim();
  if (!raw) return 'hike';
  if (ALIASES[raw]) return ALIASES[raw];
  var compact = raw.replace(/[^a-z]/g, '');
  if (ALIASES[compact]) return ALIASES[compact];
  var keys = Object.keys(ALIASES);
  for (var i = 0; i < keys.length; i++) {
    if (raw.indexOf(keys[i]) !== -1) return ALIASES[keys[i]];
  }
  return 'hike';
}

/** The tinted colour for an activity (always a real colour, never ''). */
export function activityTint(id) {
  return ACTIVITY_TINTS[activityIconKey(id)] || ACTIVITY_TINTS.hike;
}

/**
 * The stroke `<svg>` for an activity. `aria-hidden` by default: every caller
 * paints it beside a name, so the name is the accessible content.
 */
export function activityIconSvg(id) {
  var key = activityIconKey(id);
  return '<svg ' + STROKE_ATTRS + '>' + (ACTIVITY_ICON_PATHS[key] || ACTIVITY_ICON_PATHS.hike) + '</svg>';
}

/** The same glyph inside a span tinted for that activity. */
export function activityIconHtml(id) {
  return '<span class="act-ico" aria-hidden="true" style="color:' + activityTint(id) + '">'
    + activityIconSvg(id) + '</span>';
}

var API = {
  ACTIVITY_ICON_PATHS: ACTIVITY_ICON_PATHS,
  ACTIVITY_TINTS: ACTIVITY_TINTS,
  key: activityIconKey,
  tint: activityTint,
  svg: activityIconSvg,
  html: activityIconHtml
};

export default API;

// The global seam: designer modules, panels and widgets all read the activity
// drawing from here rather than from their own copies of it.
if (typeof globalThis !== 'undefined') globalThis.ActivityIcons = API;
