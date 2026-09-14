/**
 * surface.mjs — the ONE place the map seam modules touch window.mapLeaflet.
 * =========================================================================
 *
 * The classic host (src/components/mapLeaflet.js) creates `window.mapLeaflet`
 * at parse time; the seam modules in this directory EXTEND that same object
 * after the shell's module block runs, so every consumer keeps reading one
 * surface (see the host header for the full member list).
 *
 * Two rules live here so no seam has to restate them:
 *
 *   1. `mapSurface()` fails LOUDLY when the surface is missing. That can only
 *      happen if the host include is moved below the module block; the fix is
 *      the include order, never a local guard that would silently ship a map
 *      with half its API missing.
 *
 *   2. `provide()` only extends the surface the CORE created, and never
 *      replaces a member that is already defined there. The host stamps its
 *      object with a non-enumerable `__mapLeafletCore` marker; a page or test
 *      sandbox that installs its own `window.mapLeaflet` stub carries no
 *      marker, so the seams leave it completely alone (a stub keeps winning —
 *      the documented contract in the map suites, and the reason a partial
 *      stub does not suddenly grow a real preview renderer that then needs
 *      core members the stub never had).
 */

/** The live surface object. Throws when the host include has not run. */
export function mapSurface() {
  const surface = typeof window !== 'undefined' ? window.mapLeaflet : null;
  if (!surface) {
    throw new Error('[map-leaflet] window.mapLeaflet is missing — the classic '
      + 'src/components/mapLeaflet.js include must run BEFORE the shell module '
      + 'block (and before js/components/map-leaflet/index.mjs). Fix the include '
      + 'order in src/views/index-shell.html; do not guard around it, because a '
      + 'silently reduced map surface is worse than a loud failure.');
  }
  return surface;
}

/**
 * Add one seam's members to the CORE surface, skipping any name that is already
 * defined (see rule 2 above). Returns the surface for call-site convenience.
 */
export function provide(members) {
  const surface = mapSurface();
  if (surface.__mapLeafletCore !== true) return surface;   // a stub owns this surface
  for (const key of Object.keys(members)) {
    if (surface[key] === undefined) surface[key] = members[key];
  }
  return surface;
}
