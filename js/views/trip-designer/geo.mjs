/* geo.mjs — TripDesigner helpers (split from misc.mjs).
 * Functions attach to globalThis; shared state lives in ./state.mjs.
 */

globalThis.tdExtractCustomEmoji = function tdExtractCustomEmoji(name) {
  if (!name) return '✏️';
  // Match the first grapheme cluster that looks like an emoji
  // (any codepoint >= 0x1F000, or a small set of common mid-range
  // emoji blocks like ⚙️✔️✏️). Conservative — if no match, return ✏️.
  var m = String(name).match(/^([\u{1F000}-\u{1FFFF}\u{2300}-\u{27BF}]+)/u);
  return (m && m[1]) ? m[1] : '✏️';
};;

globalThis.tdRoundDistanceKm = function tdRoundDistanceKm(km) {
  if (typeof km !== 'number' || !isFinite(km) || km <= 0) return km;
  return Math.max(5, Math.round(km / 5) * 5);
};;

// A LABEL for a distance, not the distance itself. A measured route length
// arrives as a float (3.404870598488586 km) and a chip caption has no use for
// fifteen digits (user report 2026-11-27: "fix the format, in this case
// 3.4km"): one decimal, and no trailing ".0" so a round number stays round.
// Arithmetic keeps the raw value — this only decides what a reader sees.
globalThis.tdFormatDistanceKm = function tdFormatDistanceKm(km) {
  if (km == null || km === '') return '';
  var n = (typeof km === 'number') ? km : Number(km);
  if (!isFinite(n) || n < 0) return '';
  var rounded = Math.round(n * 10) / 10;
  return String(rounded);
};;

globalThis.tdIsJunkWaypointName = function tdIsJunkWaypointName(name) {
  return typeof name === 'string' && /waypoint\s*\d/i.test(name);
};;

globalThis.tdComputeHaversineDistance = function tdComputeHaversineDistance(lat1, lon1, lat2, lon2) {
  var R = 6371; // Earth's mean radius in km
  var dLat = (lat2 - lat1) * Math.PI / 180;
  var dLon = (lon2 - lon1) * Math.PI / 180;
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
};;
