// js/cross-tab-sync.mjs — one tab's conversation with the others.
// =========================================================================
//
// Two tabs are not two users. Every tab hydrates the same account into its own
// device mirrors and writes through the same account, so a delete in one tab
// left the other tab painting the row until it was next foregrounded — and the
// user's next action there operated on a list that no longer exists. Blocking a
// second tab was considered and rejected: read-only tabs are legitimate, and
// detection is racy (no reliable signal for "another instance is open").
//
// So the tabs coordinate instead. Nothing is shared and nothing is locked:
//   • `js/api.service.mjs` announces `td:domain-mutated` after a mutation the
//     SERVER accepted (its own method→domain map mirrors
//     `server/rpc/sync-revisions.js`, so one vocabulary describes a change);
//   • this module relays that announcement to the other tabs as
//     `td:domain-changed` (BroadcastChannel, with a `storage` fallback);
//   • `appDataStore` maps the domain to its registered hydrate and revalidates
//     it, which is the same path a foreground pass takes — so the owning
//     store's tombstones, mutation epoch and announcements stay in charge.
//
// The relay is deliberately one-way per event: the tab that made the change has
// already applied it locally, and re-emitting it there would refresh a surface
// against its own in-flight write.
//
// No window global: the events are the whole interface (the same shape the
// saved-route writers already use), which keeps this module out of the
// window-namespace inventory.

export const CROSS_TAB_CHANNEL = 'td-sync';
export const CROSS_TAB_STORAGE_KEY = 'td_sync_signal';
export const CROSS_TAB_MUTATED_EVENT = 'td:domain-mutated';
export const CROSS_TAB_CHANGED_EVENT = 'td:domain-changed';
const MESSAGE_TYPE = 'domain-changed';

/**
 * Start the relay on `win`. Idempotent per window is the caller's business; the
 * module starts it once at eval (see the bottom) and returns a teardown so a
 * test — or a shell that swaps documents — can stop it.
 *
 * @param {Window} [win] the window to relay on (defaults to the real one)
 * @returns {function} teardown
 */
/** The running relay's teardown (one per page), so it can be stopped. */
let _teardown = null;

export function startCrossTabSync(win) {
  const w = win || (typeof window !== 'undefined' ? window : null);
  if (!w || typeof w.addEventListener !== 'function') return function () {};

  // BroadcastChannel is the direct path; the `storage` event is the fallback
  // for a browser that does not expose it, and it is written ONLY on that path
  // so a tab never receives the same change twice.
  let channel = null;
  try {
    if (typeof w.BroadcastChannel === 'function') channel = new w.BroadcastChannel(CROSS_TAB_CHANNEL);
  } catch (_) { channel = null; }

  const announceToThisTab = function (domain) {
    if (!domain) return;
    try {
      if (typeof w.CustomEvent !== 'function' || typeof w.dispatchEvent !== 'function') return;
      w.dispatchEvent(new w.CustomEvent(CROSS_TAB_CHANGED_EVENT, {
        detail: { domain: domain, source: 'cross-tab' },
      }));
    } catch (_) { /* a listener must never break the relay */ }
  };

  const accept = function (payload) {
    if (!payload || payload.type !== MESSAGE_TYPE) return;
    if (typeof payload.domain !== 'string' || !payload.domain) return;
    announceToThisTab(payload.domain);
  };

  const onLocalMutation = function (event) {
    const detail = event && event.detail;
    const domain = detail && detail.domain;
    if (typeof domain !== 'string' || !domain) return;
    const payload = { type: MESSAGE_TYPE, domain: domain, at: Date.now() };
    if (channel) {
      try { channel.postMessage(payload); return; } catch (_) { /* fall through to storage */ }
    }
    try {
      if (w.localStorage) w.localStorage.setItem(CROSS_TAB_STORAGE_KEY, JSON.stringify(payload));
    } catch (_) { /* private mode: the other tabs simply do not hear this one */ }
  };

  const onChannelMessage = function (event) { accept(event && event.data); };

  const onStorage = function (event) {
    if (!event || event.key !== CROSS_TAB_STORAGE_KEY || !event.newValue) return;
    let parsed = null;
    try { parsed = JSON.parse(event.newValue); } catch (_) { return; }
    accept(parsed);
  };

  w.addEventListener(CROSS_TAB_MUTATED_EVENT, onLocalMutation);
  w.addEventListener('storage', onStorage);
  if (channel) {
    try { channel.addEventListener('message', onChannelMessage); }
    catch (_) { channel.onmessage = onChannelMessage; }
  }

  _teardown = function stopCrossTabSync() {
    try { w.removeEventListener(CROSS_TAB_MUTATED_EVENT, onLocalMutation); } catch (_) {}
    try { w.removeEventListener('storage', onStorage); } catch (_) {}
    if (channel) { try { channel.close(); } catch (_) {} }
  };
  return _teardown;
}

/** Stop the page's relay (tests, or a shell that swaps documents). */
export function stopCrossTabSync() {
  if (typeof _teardown === 'function') {
    const stop = _teardown;
    _teardown = null;
    stop();
  }
}

if (typeof window !== 'undefined') {
  try { startCrossTabSync(window); } catch (_) { /* the app works without tab coordination */ }
}
