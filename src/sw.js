/**
 * src/sw.js — App-shell + map-tile offline service worker (PR-TF.2 slice 1).
 * =========================================================================
 * Module worker (registered with { type: 'module' }) that imports the pure
 * cache classifier from /js/offline-cache.mjs — the SAME tested source the
 * unit tests exercise, so the worker itself stays thin glue.
 *
 * Strategy (see js/offline-cache.mjs for the full policy):
 *   - /api/*  → network-only (auth/session data never cached)
 *   - tiles   → cache-first + background fill (map works offline once seen)
 *   - static  → stale-while-revalidate (fresh first, cached fallback)
 *   - shell   → network-first (offline reload still boots the app)
 *   - the shell's root-level ESM entries (/src/utils/*.mjs) → static, but ONLY
 *     outside dev (see "Shell modules" below)
 *   - non-GET → untouched
 *
 * Versioning: bump VERSION to invalidate old caches on activate. Security
 * surface is minimal by design: same-origin scope, no secrets, no message
 * channel. PR-TF.19 adds push plumbing: the server push provider (VAPID +
 * subscriptions route) remains a provider decision — see the audit doc —
 * but the worker is push-ready, and push notifications display through
 * showNotification so they work even when the tab is backgrounded.
 */

import { strategyFor, CACHE_VERSION, TILE_CACHE, IMAGE_CACHE, isImageContentType, isHtmlContentType, safeNotificationUrl, SHELL_MODULE_PATHS, SHELL_BACKDROP_ASSETS } from '/js/offline-cache.mjs';

// Version + tile cache name come from the shared module so page-context
// warm/check helpers can open the REAL tile cache by name (offline-map
// proposal §0.4). A service worker has no `window`, so this is the single
// source of truth for the version.
// EVERY BUILD GETS ITS OWN SHELL. `/js/widgets/*.mjs` and the shell document are
// served stale-while-revalidate, so a cache name keyed only on CACHE_VERSION
// kept answering the FIRST build of that version: a rebuilt card still drew the
// previous water and food figures (user report 2026-12-12). The build prepends
// `__TD_BUILD_STAMP__` (see the sw.js copy rule in vite.config.mjs); it also
// changes this script's bytes, which is the ONLY thing that makes an installed
// worker install again. Cache names then move with the build, and activate drops
// the previous ones. Tiles and photos keep CACHE_VERSION on purpose: a map the
// user has already seen must survive a rebuild.
const BUILD_STAMP = (typeof __TD_BUILD_STAMP__ !== 'undefined') ? String(__TD_BUILD_STAMP__) : 'dev';
const CACHE_ID = CACHE_VERSION + '-' + BUILD_STAMP;
const SHELL_CACHE = 'td-shell-' + CACHE_ID;
const STATIC_CACHE = 'td-static-' + CACHE_ID;

/** The shell DOCUMENT: the worker's own scope root, resolved against the
 *  worker's URL so it stays correct if the app is ever served from a subpath.
 *  This is the URL an offline boot navigates to, and it is cached at install
 *  (see precacheShellDocument) — a navigation response is otherwise only
 *  stored once a CONTROLLED navigation happens, and the very first visit is
 *  served by a page this worker never saw, because that page registered it. */
const SHELL_DOCUMENT_PATH = './';

// ── Shell modules: cache the shipped /src/ entries, but never in dev ────
// The shell emits `<script type="module" src="src/utils/Config.mjs">` VERBATIM
// (src/utils/GlobalCore.html), so the browser requests /src/utils/Config.mjs and
// — through Config.mjs's own `./Theme.mjs` import — /src/utils/Theme.mjs. Outside
// dev those URLs are BUILD OUTPUT (public/src/utils, mounted by
// server/bootstrap/middleware.mjs as byte-identical copies); inside dev the same
// URLs are LIVE modules from the Vite middleware, which is exactly the traffic
// DEV_SERVER_PATH_PREFIXES exists to keep out of the cache (a cached dev module
// strands the module graph, breaks HMR and surfaces as "A ServiceWorker
// intercepted the request and encountered an unexpected error").
//
// So the worker MEASURES the mode instead of guessing from the URL: a dev server
// answers its HMR client with JavaScript, production never does (404, or the
// app's HTML fallback — neither passes the JavaScript content-type test).
// Unknown (a probe that could not complete) stays OFF and is retried on
// activate, so a transient failure heals within the same worker generation
// rather than silently caching dev modules for as long as it lives.
let shellModuleCaching = false;
let shellModuleModeKnown = false;

/** The worker's own origin + path, so a cache key and a probe are absolute
 *  URLs (the Cache API keys entries by URL, and the page requests these paths
 *  absolute). Falls back to the path itself if the global is unusable. */
function shellModuleUrl(path) {
  try {
    if (self.location && self.location.href) return new URL(path, self.location.href).href;
  } catch (_) { /* fall through to the relative form */ }
  return path;
}

/** true = dev server, false = not, null = could not tell. */
async function probeDevServer() {
  try {
    const res = await fetch(new Request(shellModuleUrl('/@vite/client'), { cache: 'no-store', mode: 'same-origin' }));
    if (!res) return null;
    return !!(res.ok && /(?:java|ecma)script/i.test(res.headers.get('content-type') || ''));
  } catch (_) {
    return null;
  }
}

/** A module answer must BE JavaScript before it is pinned into the cache:
 *  production serves these URLs from a mount that pins the type, but a
 *  misconfigured or mid-deploy origin could answer 200 with an HTML page — and
 *  a cached HTML body for a module URL is a boot failure that outlives the
 *  glitch (the browser refuses it: `nosniff`). Same precedent as the tile path,
 *  which verifies image/* before storing anything. */
function isJavaScriptContentType(value) {
  return typeof value === 'string' && /(?:java|ecma)script/i.test(value);
}

/** Store the shell's root-level ESM entries so the FIRST offline boot works.
 *  Every step is bounded and quiet: an install must never fail (and must never
 *  hang) because one small file was unreachable or the cache was unusable. */
async function precacheShellModules() {
  const cache = await openCache(STATIC_CACHE);
  if (!cache) return;
  for (const path of SHELL_MODULE_PATHS) {
    try {
      const url = shellModuleUrl(path);
      const res = await fetch(new Request(url, { cache: 'no-store' }));
      if (res && res.ok && isJavaScriptContentType(res.headers.get('content-type'))) {
        putQuietly(cache, url, res.clone());
      }
    } catch (_) { /* leave it to the next online load (static is SWR) */ }
  }
}

/** Store the shell DOCUMENT so the FIRST offline boot works, with no prior
 *  navigation to learn it from: the page that registered this worker was never
 *  controlled by it, so SHELL_CACHE used to be empty until the user happened to
 *  navigate again online — and an offline reload met the minimal "You're
 *  offline" page even with every module it needs already cached.
 *
 *  Verified like every other cached answer (`isHtmlContentType`): '/' is
 *  session-gated, so a JSON/plain body answered for it must never become the
 *  offline boot page. Bounded and quiet — install must not fail or hang
 *  because the document was unreachable, and the next online navigation fills
 *  the cache the normal way.
 *
 *  Returns the document's TEXT (or '') so the graph warm below can read what
 *  the shell actually asks for, from the same fetch. */
async function precacheShellDocument() {
  const cache = await openCache(SHELL_CACHE);
  if (!cache) return '';
  try {
    const url = shellModuleUrl(SHELL_DOCUMENT_PATH);
    const res = await fetch(new Request(url, { cache: 'no-store', mode: 'same-origin' }));
    if (res && res.ok && isHtmlContentType(res.headers.get('content-type'))) {
      const copy = res.clone();
      const body = typeof res.text === 'function' ? await res.text() : '';
      putQuietly(cache, url, copy);
      return body;
    }
  } catch (_) { /* leave it to the next online navigation (shell is network-first) */ }
  return '';
}

// ── Shell graph: the modules/styles/fonts a cold start needs ───────────
//
// THE BUG THIS FIXES (user report: "the app works offline but I restart the
// app and no server is running, it doesn't work at all"). Static assets are
// stale-while-revalidate, which only caches a response to a request this worker
// CONTROLLED — and the page that registers the worker is not controlled, so a
// normal visit left the cache with the document and the three root-level
// modules and NOTHING else. An offline restart then got the shell HTML and an
// empty module graph: the shell's CONFIG global never arrived and no widget
// mounted. The
// graph is therefore warmed at install (and on the first controlled navigation
// below, which is the signed-out-install case: '/' answers the landing page then
// and carries no references).
//
// Only same-origin build output is walked — `/src/` stays out, because that URL
// namespace is the one the classifier reserves for the shell's root-level
// entries and the authenticated presenter route. Every fetched body must match
// what it claims to be before it is pinned (an HTML error page stored under a
// module URL is a boot failure the browser refuses, with `nosniff`), and every
// step is bounded and quiet: a crawl that fails costs the graph, never install.
const SHELL_GRAPH_MAX_FILES = 400;             // the shipped graph is ~190 files
const SHELL_GRAPH_MAX_BYTES = 64 * 1024 * 1024;
const SHELL_GRAPH_CONCURRENCY = 4;
const SHELL_GRAPH_PATH_RE = /^\/(?:js|styles|fragments|assets|vendor|img)\//;
const SHELL_GRAPH_EXT_RE = /\.(?:mjs|js|css|json|html|svg|png|jpe?g|webp|ico|woff2?|ttf|otf)$/i;
const SHELL_GRAPH_SCRIPT_RE = /\.(?:mjs|js)$/i;

/** A quoted graph path inside a served body — a `<script src>`/`<link href>`,
 *  a static `import`/`export … from`, a dynamic `import()`. The crawl does not
 *  try to parse the language: a path that is merely MENTIONED is fetched
 *  (bounded), and one that does not answer as the file it claims to be is
 *  discarded. `/src/` and every other prefix are refused here.
 *
 *  Specs are resolved against the body's own URL, because the shell does not
 *  write them all root-absolute: the built document says `src="js/api.service.mjs"`
 *  and `href="styles/theme.css"`, and a module may import `./sibling.mjs`. A
 *  root-only reader missed those — the first cold start booted the shell with
 *  no API service and no theme, which looks exactly like "the app doesn't work". */
function shellGraphRefs(body, basePath) {
  const refs = [];
  if (typeof body !== 'string' || !body) return refs;
  let base;
  try {
    base = new URL(shellModuleUrl(basePath || '/'));
  } catch (_) {
    return refs;
  }
  // Any quoted path that ENDS in a cacheable extension. A module's own import
  // may not carry a prefix dir at all (`./nested/b.mjs`), so the SPEC is kept
  // loose and the RESOLVED pathname is what has to fall inside the graph.
  const re = /["']((?:\.{1,2}\/|\/)?[^"'\s]+\.(?:mjs|js|css|json|html|svg|png|jpe?g|webp|ico|woff2?|ttf|otf)(?:[?#][^"'\s]*)?)["']/g;
  let match = re.exec(body);
  while (match) {
    try {
      const resolved = new URL(match[1], base.href);
      if (resolved.origin === base.origin
          && SHELL_GRAPH_PATH_RE.test(resolved.pathname)
          && SHELL_GRAPH_EXT_RE.test(resolved.pathname)) {
        refs.push(resolved.pathname);
      }
    } catch (_) { /* a spec that does not parse is not a graph member */ }
    match = re.exec(body);
  }
  return refs;
}

/** The fetched body has to BE the file the shell asked for. Same rule (and same
 *  reason) as the document and artwork precaches: a mid-deploy or error answer
 *  pinned under a module URL outlives the glitch. */
function shellGraphBodyMatches(path, contentType) {
  const type = typeof contentType === 'string' ? contentType : '';
  if (SHELL_GRAPH_SCRIPT_RE.test(path)) return isJavaScriptContentType(type);
  if (/\.css$/i.test(path)) return /^(?:text|application)\/css\b/i.test(type);
  if (/\.json$/i.test(path)) return /^(?:application|text)\/json\b/i.test(type);
  if (/\.html$/i.test(path)) return isHtmlContentType(type);
  if (/\.(?:woff2?|ttf|otf)$/i.test(path)) return /^(?:font|application\/font|application\/octet-stream)\b/i.test(type);
  return isImageContentType(type);
}

/** Warm the shell's boot graph into STATIC_CACHE, starting from a document body
 *  (or any HTML body — a controlled navigation is just as good a seed). Once per
 *  worker generation: a second navigation has nothing new to add. */
let shellGraphWarmed = false;
async function warmShellGraph(seedBody, seedPath) {
  if (shellGraphWarmed) return;
  shellGraphWarmed = true;
  const cache = await openCache(STATIC_CACHE);
  if (!cache) return;
  const seen = new Set();
  const queue = shellGraphRefs(seedBody, seedPath || '/');
  let files = 0;
  let bytes = 0;
  async function take() {
    while (queue.length > 0 && files < SHELL_GRAPH_MAX_FILES && bytes < SHELL_GRAPH_MAX_BYTES) {
      const path = queue.shift();
      if (seen.has(path)) continue;
      seen.add(path);
      const url = shellModuleUrl(path);
      try {
        const res = await fetch(new Request(url, { cache: 'no-store', mode: 'same-origin' }));
        if (!res || !res.ok) continue;
        if (!shellGraphBodyMatches(path, res.headers.get('content-type'))) continue;
        const copy = res.clone();
        const body = typeof res.text === 'function' ? await res.text() : '';
        putQuietly(cache, url, copy);
        files += 1;
        bytes += body.length;
        if (SHELL_GRAPH_SCRIPT_RE.test(path)) shellGraphRefs(body, path).forEach((ref) => queue.push(ref));
      } catch (_) { /* one unreachable file costs one file, never the warm */ }
    }
  }
  const lanes = [];
  for (let i = 0; i < SHELL_GRAPH_CONCURRENCY; i += 1) lanes.push(take());
  await Promise.all(lanes);
}

/** Store the app's image-based backdrop artwork (see SHELL_BACKDROP_ASSETS)
 *  so the FIRST offline run still paints the user's chosen background.
 *
 *  Same rule and same reason as the module precache: static requests are
 *  stale-while-revalidate, so an asset is only in the cache after a CONTROLLED
 *  fetch — and the load that registered this worker was not controlled. A few
 *  small same-origin images are cheap to hold; the artwork is verified as an
 *  image before it is stored (a 404/HTML answer for an asset path must never
 *  become the body an <img>/CSS background is served), and every step is
 *  bounded and quiet so install can neither fail nor hang on it. */
async function precacheBackdropArtwork() {
  const cache = await openCache(STATIC_CACHE);
  if (!cache) return;
  for (const path of SHELL_BACKDROP_ASSETS) {
    try {
      const url = shellModuleUrl(path);
      const res = await fetch(new Request(url, { cache: 'no-store', mode: 'same-origin' }));
      if (res && res.ok && isImageContentType(res.headers.get('content-type'))) {
        putQuietly(cache, url, res.clone());
      }
    } catch (_) { /* leave it to the next online load (static is SWR) */ }
  }
}

/** Resolve (once) whether the shell modules may be cached here. Called from
 *  install (the normal path) and activate (the retry), so the decision and the
 *  precache it triggers live in one place. */
async function resolveShellModuleMode() {
  if (shellModuleModeKnown) return shellModuleCaching;
  const dev = await probeDevServer();
  if (dev === null) return false; // unknown → keep them out of the cache
  shellModuleCaching = !dev;
  shellModuleModeKnown = true;
  if (shellModuleCaching) {
    await precacheShellModules();
    // …the backdrop artwork (same-origin build output, and the one ambient
    // asset a first offline run would otherwise miss)…
    await precacheBackdropArtwork();
    // …and the document itself. Not a dev-server URL, but the SAME measured
    // question decides it: behind Vite the shell is a live transform, and
    // pinning that into the cache is the stale-dev-shell trap the module
    // bypass exists to avoid.
    const documentBody = await precacheShellDocument();
    // …and everything that document asks for (see "Shell graph" above), so the
    // FIRST offline run is not a shell with an empty module graph.
    await warmShellGraph(documentBody);
  }
  return shellModuleCaching;
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    await resolveShellModuleMode();
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((k) => k.startsWith('td-') && !k.endsWith(CACHE_VERSION))
      .map((k) => caches.delete(k)));
    // No-op after a successful install (the question is already answered); this
    // is the retry for an install that could not tell, so a transient failure
    // heals within the same generation instead of lasting its whole life.
    await resolveShellModuleMode();
    await self.clients.claim();
  })());
});

// ── Offline outbox: Background Sync relay (offline-app §9.5) ───────────
// The outbox registers a 'td-outbox-flush' sync tag when items are queued
// (page side, navigator.serviceWorker.ready). When the browser decides
// connectivity is back — even if the tab is closed — the worker wakes,
// finds a client, and asks it to run OfflineOutbox.flush(). The page
// listens for the 'td-outbox-flush' message (wired in index-shell next to
// the outbox include). No data crosses the worker; the replay runs in the
// page's authenticated context through the normal RPC allowlist.
self.addEventListener('sync', (event) => {
  if (event.tag !== 'td-outbox-flush') return;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of all) {
      try { client.postMessage({ type: 'td-outbox-flush' }); } catch (_) {}
    }
  })());
});

// ── PR-TF.19: push plumbing ────────────────────────────────────────────
// Push payloads are `{ title, body, tag?, icon?, url? }` (server push
// provider pending — see audit doc PR-TF.19). Titles/bodies come from
// server-side alert producers and are escaped by the renderer via
// showNotification's structured options (never HTML).
const NOTIFICATION_ICON = 'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2064%2064%22%20role%3D%22img%22%3E%3Crect%20width%3D%2264%22%20height%3D%2264%22%20rx%3D%2212%22%20fill%3D%22%231d4ed8%22%2F%3E%3Ccircle%20cx%3D%2248%22%20cy%3D%2216%22%20r%3D%226%22%20fill%3D%22%23ffd700%22%2F%3E%3Cpath%20d%3D%22M40%2012L60%2052L22%2052Z%22%20fill%3D%22white%22%20opacity%3D%220.65%22%2F%3E%3Cpath%20d%3D%22M18%2024L38%2052L4%2052Z%22%20fill%3D%22white%22%2F%3E%3C/svg%3E';

self.addEventListener('push', (event) => {
  let data = {};
  try { data = (event.data && event.data.json()) || {}; } catch (_) {}
  const title = String(data.title || 'Trip Dialed').slice(0, 80);
  const options = {
    body: String(data.body || '').slice(0, 300),
    icon: data.icon || NOTIFICATION_ICON,
    badge: data.badge || NOTIFICATION_ICON,
    tag: String(data.tag || 'push').slice(0, 64),
    data: { url: safeNotificationUrl(data.url) },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = safeNotificationUrl(event.notification.data && event.notification.data.url);
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of all) {
      if ('focus' in client) {
        if (client.url !== url && typeof client.navigate === 'function') {
          try { await client.navigate(url); } catch (_) {}
        }
        await client.focus();
        return;
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(url);
  })());
});

// ── Cache primitives ───────────────────────────────────────────────────
// Every strategy below is TOTAL: it always settles respondWith with a real
// Response. A rejected respondWith is what the browser reports as
// "A ServiceWorker intercepted the request and encountered an unexpected
// error" (blink: ServiceWorkerResponseError::kPromiseRejected) and the request
// fails outright — so a cache-layer failure (quota exhaustion from the offline
// warm, private mode, a renamed cache) has to degrade to the network, never to
// a dead request.

/** Open a cache, or null when the Cache API is unusable in this context. */
async function openCache(cacheName) {
  try {
    if (typeof caches === 'undefined' || !caches.open) return null;
    return await caches.open(cacheName);
  } catch (err) {
    return null;
  }
}

/** Read a cached entry, or null. `cache.match` rejects on request shapes the
 *  Cache API refuses; that must not take the request down with it. */
async function matchQuietly(cache, request) {
  if (!cache) return null;
  try {
    return await cache.match(request);
  } catch (err) {
    return null;
  }
}

/** Store a response without ever letting the write reject into the fetch
 *  event: a full tile cache (QuotaExceededError) is routine during an offline
 *  warm and must not surface as a failed map tile. */
function putQuietly(cache, request, response) {
  if (!cache || !response) return;
  try {
    const write = cache.put(request, response);
    if (write && typeof write.catch === 'function') write.catch(() => {});
  } catch (err) { /* unsupported request/response shape — skip the write */ }
}

/** A status line copied onto a rebuilt response must be one the Response
 *  constructor accepts (ASCII, no CR/LF). A misbehaving tile host must not be
 *  able to make the rebuild THROW — that would fall into the opaque fallback
 *  below and hand the caller a response it cannot use, i.e. the same bug. */
function safeStatusText(value) {
  const text = typeof value === 'string' ? value : '';
  return /^[\x20-\x7e]*$/.test(text) ? text : '';
}

async function cacheFirst(request, cacheName) {
  const cache = await openCache(cacheName);
  const hit = await matchQuietly(cache, request);
  if (hit) return hit;
  try {
    // Verify a tile is a REAL image before caching it. Tile hosts send
    // `Access-Control-Allow-Origin: *`, so a CORS-mode fetch returns a
    // readable response we can validate (ok + a content-type that starts
    // with image/ via the tested isImageContentType helper). NEVER cache
    // opaque/unverifiable
    // responses: OSM returns HTML pages for over-zoom / rate-limit
    // requests, and caching those poisoned the tile cache — Chrome's
    // OpaqueResponseBlocking blocked them on every later load (repeated
    // identical ORB errors for the same tile URLs). Verified-image entries
    // only.
    //
    // `credentials: 'omit'` + `referrerPolicy: 'origin'` are the same pair the
    // page-side warm sends (js/components/map-leaflet/tile-cache.mjs): OSM's
    // tile usage policy requires a valid Referer and answers a request without
    // one with 403, and a worker-initiated fetch has no document referrer of its
    // own. Without the policy the probe was refused, the fallback below met the
    // same answer, and the map reported a dead tile for a host that serves it.
    const corsReq = new Request(request.url, {
      mode: 'cors',
      credentials: 'omit',
      referrerPolicy: 'origin',
    });
    const res = await fetch(corsReq);
    if (!res.ok || !isImageContentType(res.headers.get('content-type'))) {
      // A non-image answer is an error page (over-zoom, rate limit, a dead
      // mirror). Handing that BODY back to an <img> is the second half of the
      // ORB trap: the caller is a no-cors image request, so a readable HTML
      // body is blocked and the console reports it as a service-worker
      // failure. Answer with a STATUS and no body instead — the <img> fails
      // cleanly, the console names the status, nothing is cached. An upstream
      // error status (429, 5xx) is passed through as-is; a 200 that is not an
      // image is reported as 502 Bad Gateway, because that is what it is.
      return new Response(null, {
        status: (!res.ok && res.status) ? res.status : 502,
        statusText: safeStatusText(res.statusText),
      });
    }
    // Rebuild the tile as a `new Response()` (type 'default'), which is a valid
    // answer for EVERY request mode: every Leaflet tile request is a no-cors
    // <img>, and a `cors` response may not answer a no-cors request. The
    // rebuilt body is also what gets stored, so a cached tile is always a
    // verified image rather than an opaque blob.
    const fresh = new Response(await res.arrayBuffer(), {
      status: res.status,
      statusText: safeStatusText(res.statusText),
      headers: { 'Content-Type': res.headers.get('content-type') },
    });
    putQuietly(cache, request, fresh.clone());
    return fresh;
  } catch (err) {
    // CORS fetch failed (host without CORS headers, or offline). Fall back
    // to a plain no-cors fetch so the tile still displays, but do NOT cache
    // it — an unverifiable opaque response could be an HTML error page.
    try {
      const res = await fetch(request);
      return res;
    } catch (err2) {
      return new Response('', { status: 504, statusText: 'Offline (tile not cached)' });
    }
  }
}

/**
 * How many product PHOTOS the device cache keeps. Entry count, not bytes: a
 * photo request from a retail CDN answers OPAQUE (the host sends no CORS
 * headers), and an opaque response's size cannot be read. 240 covers a closet
 * several times over while staying far below any storage quota.
 */
const IMAGE_CACHE_MAX_ENTRIES = 240;

/** Drop the oldest photos once the cache is over its entry budget. Insertion
 *  order is the Cache API's enumeration order, so the first keys are the
 *  oldest. Never allowed to fail the request that triggered it. */
function trimImageCache(cache) {
  if (!cache || typeof cache.keys !== 'function') return;
  try {
    const job = (async () => {
      try {
        const keys = await cache.keys();
        const over = keys.length - IMAGE_CACHE_MAX_ENTRIES;
        for (let i = 0; i < over; i++) {
          try { await cache.delete(keys[i]); } catch (err) { /* skip this one */ }
        }
      } catch (err) { /* keys() unsupported — leave the cache alone */ }
    })();
    if (job && typeof job.catch === 'function') job.catch(() => {});
  } catch (err) { /* pruning must never take a photo down */ }
}

/**
 * Cache-first for a PRODUCT PHOTO (a gear closet item's remote picture).
 *
 * A retailer CDN sends no CORS headers, so the image request's response is
 * OPAQUE — unreadable, but the only shape that host will ever produce, and the
 * Cache API does store it. That is the difference from `cacheFirst` below: a
 * tile is verified through a CORS re-fetch (its hosts allow it), while a photo
 * cannot be. The entry is kept honest by the PAGE instead: an <img> that fails
 * to paint posts `td-evict-image` (see the message listener), so a cached error
 * page cannot outlive one failed render. A READABLE answer (a host that does
 * send CORS) must still be a real image before it is stored.
 *
 * TOTAL like every other strategy: a cache failure or an offline fetch settles
 * with a status, never with a rejected respondWith.
 */
/**
 * Whether the worker may intercept a product photo at all.
 *
 * The worker fetches the photo itself, so the load is governed by THIS worker's
 * policy (its script response's CSP) rather than the page's permissive
 * `img-src https:`. A browser that refuses the worker's fetch for a host would
 * turn a photo that loads today into a broken one — so the first refusal while
 * the device is ONLINE disables the whole strategy: every later photo is left to
 * the browser (native `<img>`, page policy, exactly as before this cache).
 * Offline photos already in the cache keep working in the next session.
 *
 * That refusal is a POLICY answer and the policy now says yes: `/sw.js` is served
 * with the worker-scoped CSP (`applyCspHeaders(res, env, { workerPhotoFetch:
 * true })` in server/security-baseline.js), whose `connect-src` carries
 * `https:` so a retailer CDN the app cannot enumerate can actually be fetched.
 * Without it every product photo came back `504 Offline (photo not cached)` in
 * 0 ms while online (user report 2026-12-09) — the fallback below only stopped
 * the bleeding after the first batch had already failed. Keep the flag: it is
 * what keeps a policy regression from breaking pictures rather than caching
 * them.
 */
let photoCachingUsable = true;

async function cacheFirstImage(request) {
  const cache = await openCache(IMAGE_CACHE);
  const hit = await matchQuietly(cache, request);
  if (hit) return hit;
  let res;
  try {
    res = await fetch(request);
  } catch (err) {
    try {
      // `navigator` is the worker global's own binding (and `self.navigator` in a
      // real worker); a refusal while ONLINE means the policy, not the network.
      const nav = (typeof navigator !== 'undefined' && navigator)
        || (self && self.navigator) || null;
      if (nav && nav.onLine !== false) photoCachingUsable = false;
    } catch (probeErr) { /* keep caching; the next request re-tests */ }
    // Offline (or refused) with nothing cached: the <img> fails cleanly and the
    // page shows the item's glyph rather than a stalled paint.
    return new Response('', { status: 504, statusText: 'Offline (photo not cached)' });
  }
  let isOpaque = false;
  try { isOpaque = !!(res && res.type === 'opaque'); } catch (err) { isOpaque = false; }
  if (isOpaque) {
    // The host sends no CORS headers — this is the normal retail CDN case. The
    // body is unreadable, so it is stored as the browser gave it and the PAGE
    // evicts it if the <img> cannot paint it.
    try { putQuietly(cache, request, res.clone()); } catch (err) { /* skip */ }
    trimImageCache(cache);
    return res;
  }
  // A readable answer (the host does allow CORS) has to BE an image: an HTML
  // error page must never be handed to an <img> (ORB blocks it, and caching it
  // would make the block permanent) — answer with a status and no body.
  let contentType = '';
  try { contentType = res.headers.get('content-type'); } catch (err) { contentType = ''; }
  const isImage = res.ok === true && isImageContentType(contentType);
  if (!isImage) {
    let status = 502;
    try { if (res && res.ok !== true && res.status) status = res.status; } catch (err) { status = 502; }
    try {
      return new Response(null, { status: status, statusText: safeStatusText(res && res.statusText) });
    } catch (err) {
      return new Response('', { status: 502, statusText: 'Bad Gateway' });
    }
  }
  // Rebuild as a 'default' response: the <img> that asked is no-cors, and a
  // 'cors' response may not answer one. The stored copy is the same verified
  // image, so a cached photo is always a real one.
  try {
    const fresh = new Response(await res.arrayBuffer(), {
      status: 200,
      headers: { 'Content-Type': contentType },
    });
    putQuietly(cache, request, fresh.clone());
    trimImageCache(cache);
    return fresh;
  } catch (err) {
    return res;
  }
}

/** The page's verdict on a photo it could not paint: forget it, so the next
 *  load asks the network instead of a cached entry known not to decode. */
self.addEventListener('message', (event) => {
  const data = event && event.data;
  if (!data || data.type !== 'td-evict-image' || typeof data.url !== 'string' || !data.url) return;
  const job = (async () => {
    const cache = await openCache(IMAGE_CACHE);
    if (!cache) return;
    try { await cache.delete(data.url); } catch (err) { /* nothing to evict */ }
  })();
  if (event && typeof event.waitUntil === 'function') event.waitUntil(job);
  else if (job && typeof job.catch === 'function') job.catch(() => {});
});

/** How long a static asset waits for the network before the CACHED copy (or an
 *  explicit 504) answers instead. Chrome aborts a fetch event whose response has
 *  not started after ~30 s and reports it as "A ServiceWorker intercepted the
 *  request and encountered an unexpected error" at the `respondWith` line — a
 *  message about the WORKER that is really about a slow origin. A sleeping
 *  instance (this app's host idles down) can take longer than that to boot, so a
 *  2 KB SVG behind it looked like a worker bug: settings.briefing.svg reported it
 *  while every other asset loaded. Waiting is not free — the page gets nothing
 *  from a request that outlives the event either — so the worker answers inside
 *  its own budget and lets the late response fill the cache for next time. */
const STATIC_NETWORK_TIMEOUT_MS = 8000;

/** Budget for an UNCACHED static miss. The 8 s budget exists so a CACHED copy
 *  can answer while the origin sleeps; with no cached copy there is nothing to
 *  fall back to, and cutting at 8 s turned a booting/sleeping origin (Render
 *  cold start) into failed module loads: the worker returned its constructed
 *  504, which Firefox reports as "Failed to load ''" at the respondWith line
 *  because a constructed Response has an empty URL. Give an uncached asset
 *  most of the browser's ~30 s fetch-event window instead. */
const STATIC_COLD_MISS_TIMEOUT_MS = 25000;

/** How long a cached SHELL DOCUMENT waits for the network before the cached copy
 *  answers instead. The shell document is ~14 MB: it is the slowest thing the
 *  origin can send, and it is the one request whose failure means "no app".
 *  Network-first with no budget therefore meant that a hanging origin had no
 *  offline boot at all — the cached shell was only ever reached when `fetch`
 *  REJECTED, and a request that hangs neither rejects nor answers. The cached
 *  shell is strictly better than nothing, so it answers inside this budget and
 *  the late response still replaces it. */
const SHELL_NETWORK_TIMEOUT_MS = 3000;

/** True when the browser itself says there is no network right now.
 *
 *  `navigator.onLine === false` is the browser's own claim that a request cannot
 *  succeed, and it is the one case where waiting has no upside: a cached copy is
 *  the answer, and the revalidation still runs behind it. (`true` proves
 *  nothing — a captive portal reports online — so it is never a reason to skip
 *  the network.) */
function isOfflineNow() {
  try { return typeof navigator !== 'undefined' && !!navigator && navigator.onLine === false; }
  catch (_) { return false; }
}

/** Store a background/late answer without blocking the response in flight. */
function refreshQuietly(cache, request, pending) {
  let p = pending;
  if (!p) { try { p = fetch(request); } catch (_) { return; } }
  if (!p) return;
  Promise.resolve(p)
    .then((late) => { if (late && late.ok) putQuietly(cache, request, late.clone()); })
    .catch(() => {});
}

async function staleWhileRevalidate(request, cacheName, budgetMs) {
  const cache = await openCache(cacheName);
  const hit = await matchQuietly(cache, request);
  const budget = typeof budgetMs === 'number' ? budgetMs
    : (hit ? STATIC_NETWORK_TIMEOUT_MS : STATIC_COLD_MISS_TIMEOUT_MS);
  // Offline: the cached copy IS the answer, on the next tick. Waiting the budget
  // to discover what the browser already said turned an offline reload into an
  // 8 s stall per asset.
  if (hit && isOfflineNow()) {
    refreshQuietly(cache, request);
    return hit;
  }
  let timer = null;
  try {
    // `network` keeps running when the budget wins (see below); Promise.race
    // attaches a handler to it either way, so a late rejection is handled and
    // never surfaces as an unhandled rejection.
    const network = fetch(request);
    const res = await Promise.race([
      network,
      new Promise((resolve) => { timer = setTimeout(() => resolve(null), budget); }),
    ]);
    const cacheable = (r) => !!(r && r.ok && !isHtmlContentType(r.headers.get('content-type')));
    if (res === null) {
      // Out of time: answer with what we can actually serve NOW. The late
      // response is still stored (when it is a real, ok answer), so the next
      // load of this asset is a cache hit rather than another 8 s wait.
      network.then((late) => { if (cacheable(late)) putQuietly(cache, request, late.clone()); }).catch(() => {});
      if (hit) return hit;
      return new Response('', { status: 504, statusText: 'Asset timeout' });
    }
    if (res && res.ok) {
      // Never cache an HTML fallback as a script/style/asset. A missing module
      // that the server answers with the SPA HTML (200 text/html) would
      // otherwise be stored and served on every later load as JavaScript, which
      // the browser rejects with NS_ERROR_CORRUPTED_CONTENT.
      if (cacheable(res)) putQuietly(cache, request, res.clone());
      return res;
    }
    // Server outage/5xx: prefer a cached asset over an error page/body (a 503
    // HTML page would break a JS/CSS module load). Keep the real error when no
    // cached copy exists.
    if (res && res.status >= 500 && hit) return hit;
    return res;
  } catch (err) {
    if (hit) return hit;
    return new Response('', { status: 504, statusText: 'Offline' });
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

async function networkFirst(request, cacheName, budgetMs) {
  const cache = await openCache(cacheName);
  const hit = await matchQuietly(cache, request);
  const budget = typeof budgetMs === 'number' ? budgetMs : SHELL_NETWORK_TIMEOUT_MS;
  // Offline: boot from the cached document now and revalidate behind it.
  if (hit && isOfflineNow()) {
    refreshQuietly(cache, request);
    return hit;
  }
  let timer = null;
  try {
    const network = fetch(request);
    // A cached document still asks the network (a newer shell may be there), but
    // only for a budget: with no budget a hanging origin answered nothing at all.
    // An uncached navigation waits for the real document — the budget is a
    // fallback for a copy we hold, not a way to give up on a first visit.
    const res = hit
      ? await Promise.race([
        network,
        new Promise((resolve) => { timer = setTimeout(() => resolve(null), budget); }),
      ])
      : await network;
    if (res === null) {
      refreshQuietly(cache, request, network);
      return hit;
    }
    if (res && res.ok) {
      putQuietly(cache, request, res.clone());
      // A controlled navigation is the second (and for a signed-out install the
      // only) chance to learn the graph: '/' answered the landing page at
      // install and carried no references, while this document is the shell.
      if (shellModuleCaching && !shellGraphWarmed && isHtmlContentType(res.headers.get('content-type'))) {
        const warmed = res.clone();
        warmed.text().then((body) => warmShellGraph(body)).catch(() => {});
      }
      return res;
    }
    // A server outage/DB-down page (e.g. 503 "Reconnecting to your data") is a
    // response, not a network error — but for a navigation it should not strand
    // a user who already has a cached shell (hike/no-signal/server degraded).
    // Fall back to the cached shell when available; keep the real error when no
    // cached shell exists so a genuine first-visit failure stays visible.
    if (res && res.status >= 500) {
      if (hit) return hit;
      if (request.mode === 'navigate' || request.destination === 'document') {
        const shell = await matchQuietly(cache, shellModuleUrl(SHELL_DOCUMENT_PATH));
        if (shell) return shell;
      }
    }
    return res;
  } catch (err) {
    if (hit) return hit;
    // An app-shell fallback: the boot URL is precached under the scope root, so
    // a navigation to `/index.html`, a deep link or any other path the worker
    // never saw offline still boots the app instead of the offline page.
    if (request.mode === 'navigate' || request.destination === 'document') {
      const shell = await matchQuietly(cache, shellModuleUrl(SHELL_DOCUMENT_PATH));
      if (shell) return shell;
    }
    // Last resort: a minimal offline page so the reload isn't a dead end.
    return new Response(
      '<!doctype html><html><head><meta charset="utf-8"><title>Offline</title></head>' +
      '<body style="font-family:system-ui;display:grid;place-items:center;height:100vh;margin:0;background:#0b1220;color:#f8fafc;">' +
      '<div style="text-align:center;max-width:28rem;padding:2rem;">' +
      '<div style="font-size:2.4rem;">📡</div><h1 style="margin:.4rem 0;">You&#39;re offline</h1>' +
      '<p style="color:#94a3b8;">Trip Dialed cached this page for offline use, but the latest version hasn&#39;t been seen yet. Reconnect and reload to continue.</p>' +
      '</div></body></html>',
      { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

/**
 * While the dev-vs-production verdict is UNKNOWN, a shell module is answered by
 * the cache if it is there and by the network if it is not — never stored.
 *
 * The verdict is module state, so a worker the browser restarted (a relaunched
 * app, an evicted worker) starts with `shellModuleCaching = false` and no
 * install/activate to re-measure it. Classification alone then makes
 * '/src/utils/Config.mjs' network-only, and with no server running the shell
  *  loses the shell's CONFIG / MAP_CONFIG globals — the whole app, not one file.
 *  The cache
 * is the durable form of that verdict: only a production install ever pins
 * these URLs, so a hit is production build output. A miss stays out of the
 * cache, which is what keeps a dev server's live modules out of it.
 */
async function shellModuleWhileUnknown(request) {
  const cache = await openCache(STATIC_CACHE);
  const hit = await matchQuietly(cache, request);
  if (hit) {
    // One cheap probe settles the verdict for the rest of this generation, so
    // the server's fresh copy wins again on the next request.
    probeDevServer().then((dev) => {
      if (dev === null) return;
      shellModuleModeKnown = true;
      shellModuleCaching = !dev;
    }).catch(() => {});
    return hit;
  }
  return fetch(request);
}

/**
 * Never let a fetch event end without a response. Each strategy above is
 * already total, so this is the second layer: if anything unforeseen rejects
 * (a future edit, a browser that refuses a cache call), the request still
 * completes — through the network when possible, otherwise as an explicit 504
 * instead of the browser's opaque "ServiceWorker ... unexpected error".
 */
function settleWithResponse(strategy, req) {
  return Promise.resolve(strategy).catch(() =>
    Promise.resolve()
      .then(() => fetch(req))
      .catch(() => new Response('', { status: 504, statusText: 'Offline' })));
}

/** True when the request URL is one of the shell's root-level ESM entries. */
function isShellModuleRequest(url) {
  try {
    return SHELL_MODULE_PATHS.indexOf(new URL(url).pathname) !== -1;
  } catch (_) {
    return false;
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return; // never touch POST/DELETE (API/auth)
  // A restarted worker forgets the install-time verdict (see
  // shellModuleWhileUnknown): while it is unknown, a shell module is served
  // from the cache when it is there, so a relaunched app still boots.
  if (!shellModuleModeKnown && isShellModuleRequest(req.url)) {
    event.respondWith(settleWithResponse(shellModuleWhileUnknown(req), req));
    return;
  }
  // `shellModules` is the ONE piece of state the classifier cannot derive from
  // the URL: the same /src/utils/*.mjs path is a shipped artifact in production
  // and a live dev module behind the Vite middleware. It is true only after the
  // install probe established there is no dev server (see above).
  const strategy = strategyFor(req.mode, req.url, req.destination, undefined, { shellModules: shellModuleCaching });
  if (strategy === 'network-only') return;
  if (strategy === 'tiles') {
    event.respondWith(settleWithResponse(cacheFirst(req, TILE_CACHE), req));
  } else if (strategy === 'images') {
    // Left to the browser once the worker's own fetch has been refused (see
    // photoCachingUsable): a native image load is governed by the page's
    // `img-src`, so a photo that works today keeps working.
    if (photoCachingUsable) event.respondWith(settleWithResponse(cacheFirstImage(req), req));
  } else if (strategy === 'static') {
    event.respondWith(settleWithResponse(staleWhileRevalidate(req, STATIC_CACHE), req));
  } else {
    event.respondWith(settleWithResponse(networkFirst(req, SHELL_CACHE), req));
  }
});
