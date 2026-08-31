/**
 * js/rainviewer.mjs — RainViewer Weather Maps API (PR-TF.7)
 * =========================================================
 * Pure, unit-tested helpers for the RainViewer free Weather Maps API
 * (personal/educational use — see docs/trail-features-completeness-audit.md).
 *
 *   Manifest: https://api.rainviewer.com/public/weather-maps.json
 *   Tile URL: {host}{path}/{size}/{z}/{x}/{y}/{color}/{options}.png
 *
 * Only the past-radar product is used (2 hours, 10-minute frames). The
 * API discontinued nowcast/satellite in Jan 2026; max tile zoom is 7.
 *
 * GAS include-pipeline safe (no ESM statements): attaches `window.RainViewer`
 * when loaded as a classic script, and mirrors the public API for Node tests
 * via the `module.exports` guard below.
 */
(function () {
  'use strict';

  var MANIFEST_URL = 'https://api.rainviewer.com/public/weather-maps.json';
  // Universal Blue is the only color scheme remaining after the 2026
  // transition; 1_1 = smoothed (blur) + snow shown in separate colors.
  var TILE_COLOR = '2';
  var TILE_OPTIONS = '1_1';
  var MAX_ZOOM = 7;

  /**
   * Validate + normalize a manifest JSON payload.
   * Returns { host, frames: [{time, path}...] } or null when malformed.
   * Frames are sorted newest-first; only `radar.past` entries with a
   * usable `time` and a non-empty `path` are kept.
   */
  function parseManifest(json) {
    if (!json || typeof json !== 'object') return null;
    var host = typeof json.host === 'string' ? json.host : '';
    var past = json.radar && Array.isArray(json.radar.past) ? json.radar.past : [];
    var frames = [];
    for (var i = 0; i < past.length; i++) {
      var f = past[i];
      if (!f || typeof f !== 'object') continue;
      var time = Number(f.time);
      var path = typeof f.path === 'string' ? f.path : '';
      if (!isFinite(time) || time <= 0 || !path) continue;
      frames.push({ time: time, path: path });
    }
    if (!host || frames.length === 0) return null;
    frames.sort(function (a, b) { return b.time - a.time; });
    return { host: host, frames: frames };
  }

  /**
   * Latest usable radar frame (newest `radar.past` entry).
   * Returns { time, path } or null.
   */
  function latestFrame(manifest) {
    var parsed = parseManifest(manifest);
    return parsed ? parsed.frames[0] : null;
  }

  /**
   * Full Leaflet tile-layer URL template for a frame.
   * `frame` = { host, path } or { time, path } with the host passed as the
   * second argument. Accepts either a parsed manifest (host + frames) with
   * the frame from latestFrame(), or an explicit { host, path } object.
   * Regression: latestFrame() returns { time, path } WITHOUT the host (the
   * RainViewer manifest keeps host at the top level) — callers must supply
   * it, or the template silently resolves to '' and the overlay reports
   * "Radar unavailable".
   */
  function tileUrlTemplate(frame, size, manifestHost) {
    if (!frame) return '';
    var host = frame.host || manifestHost || '';
    var path = frame.path || '';
    if (!host || !path) return '';
    var s = size === 512 ? '512' : '256';
    return host + path + '/' + s + '/{z}/{x}/{y}/' + TILE_COLOR + '/' + TILE_OPTIONS + '.png';
  }

  var api = {
    MANIFEST_URL: MANIFEST_URL,
    MAX_ZOOM: MAX_ZOOM,
    parseManifest: parseManifest,
    latestFrame: latestFrame,
    tileUrlTemplate: tileUrlTemplate,
  };

  if (typeof window !== 'undefined') {
    // Sanctioned bridge (scripts/window-namespace-repo-baseline.json): the
    // classic-script mapLeaflet/MapPanel seam reads window.RainViewer.
    window.RainViewer = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})();
