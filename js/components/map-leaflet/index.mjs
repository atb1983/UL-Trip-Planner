/**
 * index.mjs — shared map seam stack (entry point).
 * =================================================
 *
 * ONE import for the shell's module block:
 *
 *   import '/js/components/map-leaflet/index.mjs';
 *
 * The shell's module block evaluates after the classic include of
 * src/components/mapLeaflet.js (a classic <script> runs at parse time; a
 * module block is deferred), so the map core object already exists here. It
 * also evaluates before the inline components in that block, which is what
 * lets the Trip Map Preview card resolve the preview markup seam at its
 * module-eval time. The host creates
 * `window.mapLeaflet`; every module below EXTENDS that same object in place
 * with the members it owns, so the public map surface is exactly what it was
 * before the god-file split (see the host's header for the full list).
 *
 * Why a stack of modules instead of one:
 *   routes.mjs      pure route geometry (latlngs, polyline, steps)
 *   tile-cache.mjs  tile math + REAL-cache coverage/warm/delete + route bbox
 *   overlays.mjs    Open-Meteo rain · RainViewer radar · GPS trail ·
 *                   sight lines · stale-route-overlay cleanup
 *   exporters.mjs   GPX builder/download + PDF raster basemap
 *   preview.mjs     canonical preview host/boot/expand/collapse + mini map
 *
 * Each seam is a real ESM module (named exports, relative imports between
 * siblings), so it can be read, reason-about and moved independently while
 * the legacy surfaces keep consuming the one `window.mapLeaflet` object.
 *
 * Load-order contract: every module throws if `window.mapLeaflet` is missing.
 * That is deliberate — the fix is to keep this import in the module block
 * (never move the classic include after it), not to guard the seams into
 * silence and ship a map missing half its API.
 *
 * Test harness: src/components/mapLeaflet.tests.js loads the classic host and
 * this stack through scripts/map-leaflet-test-stack.cjs (the same pattern the
 * trip designer uses for its ESM graph).
 */

import './routes.mjs';
import './tile-cache.mjs';
import './overlays.mjs';
import './exporters.mjs';
import './preview.mjs';
