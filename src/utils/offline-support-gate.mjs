/**
 * src/utils/offline-support-gate.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Shared check for whether offline features are allowed.
 * Reads from NetworkMonitor.getMode().allowOfflineSupport (default: true).
 *
 * Used by: tile cache, outbox flush, cached-rpc, OfflineMapAction,
 *          trip designer offline card.
 */

function isOfflineSupportAllowed() {
  try {
    if (typeof window !== 'undefined' && window.NetworkMonitor && typeof window.NetworkMonitor.getMode === 'function') {
      var mode = window.NetworkMonitor.getMode();
      return mode.allowOfflineSupport !== false;
    }
  } catch (_) { /* fall through */ }
  return true; // default: allowed
}

if (typeof window !== 'undefined') {
  window.isOfflineSupportAllowed = isOfflineSupportAllowed;
}

export { isOfflineSupportAllowed };
