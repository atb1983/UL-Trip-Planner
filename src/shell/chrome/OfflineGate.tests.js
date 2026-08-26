/**
 * src/shell/chrome/OfflineGate.tests.js
 * ─────────────────────────────────────────────────────────────────────────
 * Unit tests for the shell offline gate (src/shell/chrome/OfflineGate.mjs):
 * boot-offline detection, online/offline transitions, the Retry probe,
 * dismiss semantics (no nagging within one offline period), and the
 * no-clobber guard for an already-open user dialog. Runs the module source
 * in a vm sandbox with a stub ConnectionMonitor + globalShowConfirmDialogV2
 * (same harness pattern as src/services/ConnectionMonitor.tests.js).
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const MODULE_SRC = fs.readFileSync(path.join(__dirname, 'OfflineGate.mjs'), 'utf8');

let passed = 0;
let failed = 0;

function it(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      console.log('  ✅ ' + name);
      passed++;
    })
    .catch((e) => {
      console.error('  ❌ ' + name + ': ' + (e && e.message ? e.message : String(e)));
      failed++;
    });
}

function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }

// ── Sandbox ───────────────────────────────────────────────────────────────

function makeSandbox(opts) {
  const o = opts || {};
  const dialogs = [];           // every globalShowConfirmDialogV2 call
  const toasts = [];            // every globalShowToast call
  const monitor = {
    _status: o.initialStatus !== undefined ? o.initialStatus : 'online',
    _snap: null,
    _subs: [],
    _reportCalls: [],
    _refreshCalls: 0,
    getSnapshot() { return { status: this._status, lastError: null, ...(this._snap || {}) }; },
    onChange(fn) { this._subs.push(fn); return () => {}; },
    reportError(dto) { this._reportCalls.push(dto); this._status = dto ? this._status : (o.navigatorOnline !== false ? 'online' : 'offline'); },
    refresh() { this._refreshCalls++; },
    _emit(status) { this._status = status; this._subs.forEach((fn) => { try { fn({ status }); } catch (_) {} }); },
  };

  // Mock document: getElementById is the only surface the module touches
  // (the gconfirm-overlay no-clobber check).
  const documentMock = {
    _overlay: null,
    readyState: 'complete',
    addEventListener() {},
    removeEventListener() {},
    getElementById(id) { return id === 'gconfirm-overlay' ? this._overlay : null; },
  };

  const sandbox = {
    console: { log: () => {}, warn: () => {}, error: () => {}, info: () => {}, debug: () => {} },
    console,
    Date, Promise, JSON, Math, setTimeout, clearTimeout,
    navigator: {},
    document: documentMock,
    fetch: o.fetch || (() => Promise.resolve({ ok: true })),
    globalT: o.globalT || (() => null),
    globalShowToast(msg, type) { toasts.push({ msg, type }); },
    globalShowConfirmDialogV2(opts) {
      const rec = {
        opts,
        closed: false,
        confirmed: false,
        close() { rec.closed = true; documentMock._overlay = null; },
        confirm() { rec.confirmed = true; if (typeof opts.onConfirm === 'function') opts.onConfirm(); },
      };
      dialogs.push(rec);
      documentMock._overlay = { id: 'gconfirm-overlay' };
      return rec;
    },
    globalGetActiveDocument() { return documentMock; },
  };
  Object.defineProperty(sandbox.navigator, 'onLine', {
    get() { return o.navigatorOnline !== false; },
    configurable: true,
  });
  sandbox.window = sandbox;
  sandbox.window.ConnectionMonitor = monitor;
  sandbox.globalThis = sandbox;
  sandbox.__dialogs = dialogs;
  sandbox.__toasts = toasts;
  sandbox.__monitor = monitor;
  sandbox.__doc = documentMock;
  vm.createContext(sandbox);
  vm.runInContext(MODULE_SRC, sandbox); // self-boots via globalInitOfflineGate()
  return sandbox;
}

function waitFor(predicate, ms) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    (function tick() {
      if (predicate()) return resolve();
      if (Date.now() - start > ms) return reject(new Error('waitFor timed out'));
      setTimeout(tick, 5);
    })();
  });
}

(async function run() {
  console.log('src/shell/chrome/OfflineGate.tests.js — running assertions\n');

  // 1. Boot while offline → dialog opens with localized labels + warning type.
  await it('boot offline → retry dialog opens (EN labels, warning type)', () => {
    const sb = makeSandbox({ initialStatus: 'offline', navigatorOnline: false });
    assert(sb.__dialogs.length === 1, 'dialog opened at boot when offline (got ' + sb.__dialogs.length + ')');
    const rec = sb.__dialogs[0];
    assert(rec.opts.title === "You're offline", 'title is "You\'re offline" (got ' + rec.opts.title + ')');
    assert(rec.opts.confirmLabel.indexOf('Retry') !== -1, 'confirm label is Retry (got ' + rec.opts.confirmLabel + ')');
    assert(rec.opts.cancelLabel === 'Continue offline', 'cancel label is Continue offline (got ' + rec.opts.cancelLabel + ')');
    assert(rec.opts.type === 'warning', 'dialog type is warning (got ' + rec.opts.type + ')');
    assert(rec.opts.iconHtml === '📡', 'dialog carries the signal icon');
    assert(rec.opts.message.indexOf('safe') !== -1, 'message reassures local data is safe');
  });

  // 2. Boot online → no dialog.
  await it('boot online → no dialog', () => {
    const sb = makeSandbox({ initialStatus: 'online' });
    assert(sb.__dialogs.length === 0, 'no dialog when booting online');
  });

  // 3. Online → offline transition → dialog opens.
  await it('online→offline transition opens the dialog', () => {
    const sb = makeSandbox({ initialStatus: 'online' });
    sb.__monitor._emit('offline');
    assert(sb.__dialogs.length === 1, 'dialog opened on the offline transition');
  });

  // 4. Offline → online transition → dialog closes (and stays closed).
  await it('offline→online transition closes the dialog', () => {
    const sb = makeSandbox({ initialStatus: 'offline', navigatorOnline: false });
    assert(sb.__dialogs.length === 1, 'dialog open while offline');
    sb.__monitor._emit('online');
    assert(sb.__dialogs[0].closed === true, 'dialog closed when back online');
  });

  // 5. Retry while still offline → dialog reopens + warning toast.
  await it('retry with failed probe → dialog reopens + toast', async () => {
    const sb = makeSandbox({
      initialStatus: 'offline',
      navigatorOnline: false,
      fetch: () => Promise.reject(new Error('network down')),
    });
    assert(sb.__dialogs.length === 1, 'dialog open while offline');
    sb.__dialogs[0].confirm(); // Retry
    await waitFor(() => sb.__dialogs.length === 2, 500);
    assert(sb.__dialogs[1].closed === false, 'dialog reopened after failed retry');
    assert(sb.__toasts.length === 1 && sb.__toasts[0].type === 'warning',
      'warning toast fired on failed retry (got ' + sb.__toasts.length + ')');
  });

  // 6. Retry with a healthy probe → dialog stays closed + monitor refreshed.
  await it('retry with healthy probe → dialog closed + monitor nudged', async () => {
    const sb = makeSandbox({
      initialStatus: 'offline',
      navigatorOnline: false,
      fetch: (url) => Promise.resolve({ ok: url.indexOf('/api/health/live') !== -1 }),
    });
    sb.__dialogs[0].confirm();
    await waitFor(() => sb.__dialogs[0].closed === true, 500);
    assert(sb.__dialogs.length === 1, 'no dialog reopened after successful probe');
    assert(sb.__monitor._reportCalls.length === 1 && sb.__monitor._reportCalls[0] === null,
      'monitor.reportError(null) clears the stale error + refreshes');
  });

  // 7. Retry closes first, probes, and reopens only when still offline.
  await it('retry closes the dialog before probing', async () => {
    const sb = makeSandbox({
      initialStatus: 'offline',
      navigatorOnline: false,
      fetch: () => new Promise(() => {}), // never settles — dialog must be closed meanwhile
    });
    sb.__dialogs[0].confirm();
    assert(sb.__dialogs[0].closed === true, 'dialog closed immediately on Retry');
  });

  // 8. Dismiss (cancel) → no re-show while staying offline; re-shows after a
  //    fresh offline→online→offline cycle.
  await it('dismiss does not nag; re-shows on the next offline period', () => {
    const sb = makeSandbox({ initialStatus: 'offline', navigatorOnline: false });
    sb.__dialogs[0].close(); // user clicks "Continue offline"
    // No events fire while offline — nothing reopens (epoch unchanged).
    assert(sb.__dialogs.length === 1, 'no re-show while staying offline');
    // offline → online → offline: a NEW period reopens it.
    sb.__monitor._emit('online');
    assert(sb.__dialogs[0].closed === true, 'online transition closes');
    sb.__monitor._emit('offline');
    assert(sb.__dialogs.length === 2 && sb.__dialogs[1].closed === false,
      'fresh offline period reopens the dialog');
  });

  // 9. No-clobber: an already-open user dialog (gconfirm overlay) blocks the
  //    auto-open — the offline gate never steals focus from user dialogs.
  await it('does not clobber an already-open user dialog', () => {
    const sb = makeSandbox({ initialStatus: 'online' });
    sb.__doc._overlay = { id: 'gconfirm-overlay' }; // user dialog open
    sb.__monitor._emit('offline');
    assert(sb.__dialogs.length === 0, 'offline gate defers to the user dialog');
  });

  // 10. Spanish labels flow through globalT.
  await it('localized labels (ES) via globalT', () => {
    const sb = makeSandbox({
      initialStatus: 'offline',
      navigatorOnline: false,
      globalT: (key) => ({
        'shell.offline.title': 'Sin conexión',
        'shell.offline.retry': '↻ Reintentar',
        'shell.offline.dismiss': 'Continuar sin conexión',
      })[key] || null,
    });
    const rec = sb.__dialogs[0];
    assert(rec.opts.title === 'Sin conexión', 'ES title (got ' + rec.opts.title + ')');
    assert(rec.opts.confirmLabel.indexOf('Reintentar') !== -1, 'ES retry label');
    assert(rec.opts.cancelLabel === 'Continuar sin conexión', 'ES dismiss label');
  });

  // 11. Stale-retry guard: a probe result after the user went online is
  //     ignored (no dialog reopen / no toast).
  await it('stale retry result is ignored after reconnecting', async () => {
    let resolveFetch;
    const sb = makeSandbox({
      initialStatus: 'offline',
      navigatorOnline: false,
      fetch: () => new Promise((res) => { resolveFetch = res; }),
    });
    sb.__dialogs[0].confirm(); // Retry — probe in flight
    sb.__monitor._emit('online'); // user reconnects before the probe settles
    resolveFetch({ ok: false }); // the (now stale) probe would say offline
    await waitFor(() => sb.__dialogs.length === 1, 300);
    assert(sb.__dialogs.length === 1 && sb.__dialogs[0].closed === true,
      'stale probe result ignored — dialog stays closed');
    assert(sb.__toasts.length === 0, 'no toast from a stale probe');
  });

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed > 0) process.exit(1);
})();
