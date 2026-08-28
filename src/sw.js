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
 *   - non-GET → untouched
 *
 * Versioning: bump VERSION to invalidate old caches on activate. Security
 * surface is minimal by design: same-origin scope, no secrets, no message
 * channel, no push.
 */

import { strategyFor } from '/js/offline-cache.mjs';

const VERSION = '2026-08-1';
const SHELL_CACHE = 'td-shell-' + VERSION;
const STATIC_CACHE = 'td-static-' + VERSION;
const TILE_CACHE = 'td-tiles-' + VERSION;

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((k) => k.startsWith('td-') && !k.endsWith(VERSION))
      .map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  try {
    const res = await fetch(request);
    if (res && res.ok) cache.put(request, res.clone());
    return res;
  } catch (err) {
    return new Response('', { status: 504, statusText: 'Offline (tile not cached)' });
  }
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  try {
    const res = await fetch(request);
    if (res && res.ok) cache.put(request, res.clone());
    return res;
  } catch (err) {
    if (hit) return hit;
    return new Response('', { status: 504, statusText: 'Offline' });
  }
}

async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(request);
    if (res && res.ok) cache.put(request, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(request);
    if (hit) return hit;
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
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return; // never touch POST/DELETE (API/auth)
  const strategy = strategyFor(req.mode, req.url, req.destination);
  if (strategy === 'network-only') return;
  if (strategy === 'tiles') {
    event.respondWith(cacheFirst(req, TILE_CACHE));
  } else if (strategy === 'static') {
    event.respondWith(staleWhileRevalidate(req, STATIC_CACHE));
  } else {
    event.respondWith(networkFirst(req, SHELL_CACHE));
  }
});
