/**
 * src/shell/chrome/OfflineGate.tests.js
 * ─────────────────────────────────────────────────────────────────────────
 * Unit tests for the shell offline gate (src/shell/chrome/OfflineGate.mjs):
 * boot-offline detection, online/offline transitions, the Retry probe,
 * dismiss semantics (no nagging within one offline period), and the
 * dismiss-latch reset on reconnect. The gate now renders a dismissible
 * offline-mode banner (offline-app proposal §0.4/§3.1) instead of the old
 * blocking modal, so the harness mocks a minimal DOM (createElement +
 * appendChild + querySelector + addEventListener) and asserts banner
 * visibility/state. Runs the module source in a vm sandbox with a stub
 * ConnectionMonitor (same harness pattern as src/services/ConnectionMonitor.tests.js).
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

// ── Minimal DOM mock ─────────────────────────────────────────────────────
function matches(el, sel) {
  if (!sel) return false;
  if (sel.charAt(0) === '.') {
    const cls = sel.slice(1);
    return (' ' + (el.className || '') + ' ').indexOf(' ' + cls + ' ') !== -1;
  }
  if (sel.charAt(0) === '#') return el.id === sel.slice(1);
  if (sel.charAt(0) === '[') {
    const m = sel.match(/^\[([\w-]+)\]$/);
    return !!m && el.getAttribute(m[1]) !== null;
  }
  return (el.tagName || '').toUpperCase() === sel.toUpperCase();
}

function querySel(root, sel) {
  if (matches(root, sel)) return root;
  for (const c of root.children) {
    const hit = querySel(c, sel);
    if (hit) return hit;
  }
  return null;
}

function makeEl(tag, doc) {
  const el = {
    tagName: String(tag).toUpperCase(),
    id: '',
    className: '',
    hidden: false,
    isConnected: false,
    children: [],
    parentNode: null,
    _doc: doc,
    _attrs: {},
    _listeners: {},
    style: {},
    textContent: '',
    setAttribute(k, v) { this._attrs[k] = String(v); },
    getAttribute(k) { return this._attrs[k] !== undefined ? this._attrs[k] : null; },
    appendChild(c) {
      c.parentNode = this;
      c.isConnected = true;
      this.children.push(c);
      return c;
    },
    addEventListener(type, fn) {
      (this._listeners[type] = this._listeners[type] || []).push(fn);
    },
    click() {
      (this._listeners['click'] || []).forEach((fn) => { try { fn({ target: this }); } catch (_) {} });
    },
    querySelector(sel) { return querySel(this, sel); },
  };
  // innerHTML is a write-only seam: the module sets static markup on the
  // banner then queries its known children — mirror the fixed structure.
  Object.defineProperty(el, 'innerHTML', {
    set(html) {
      const mk = (t, cls) => { const e = makeEl(t, this._doc); if (cls) e.className = cls; this.appendChild(e); return e; };
      if (this.id === 'offline-mode-banner') {
        const inner = mk('div', 'offline-mode-banner-inner');
        mk('span', 'offline-mode-banner-icon');
        const copy = mk('div', 'offline-mode-banner-copy');
        copy.appendChild(mk('span', 'offline-mode-banner-title'));
        copy.appendChild(mk('span', 'offline-mode-banner-msg'));
        const actions = mk('div', 'offline-mode-banner-actions');
        actions.appendChild(mk('button', 'offline-mode-banner-retry'));
        actions.appendChild(mk('button', 'offline-mode-banner-dismiss'));
      }
    },
    get() { return ''; },
  });
  return el;
}

// ── Sandbox ───────────────────────────────────────────────────────────────

function makeSandbox(opts) {
  const o = opts || {};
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

  const body = makeEl('body', null);
  const documentMock = {
    readyState: 'complete',
    body,
    addEventListener() {},
    removeEventListener() {},
    getElementById() { return null; },
    createElement(tag) { return makeEl(tag, documentMock); },
  };
  body._doc = documentMock;

  const sandbox = {
    console: { log: () => {}, warn: () => {}, error: () => {}, info: () => {}, debug: () => {} },
    console,
    Date, Promise, JSON, Math, setTimeout, clearTimeout,
    navigator: {},
    document: documentMock,
    fetch: o.fetch || (() => Promise.resolve({ ok: true })),
    globalT: o.globalT || (() => null),
    globalShowToast(msg, type) { toasts.push({ msg, type }); },
  };
  Object.defineProperty(sandbox.navigator, 'onLine', {
    get() { return o.navigatorOnline !== false; },
    configurable: true,
  });
  sandbox.window = sandbox;
  sandbox.window.ConnectionMonitor = monitor;
  sandbox.globalThis = sandbox;
  sandbox.__toasts = toasts;
  sandbox.__monitor = monitor;
  sandbox.__doc = documentMock;
  vm.createContext(sandbox);
  vm.runInContext(MODULE_SRC, sandbox); // self-boots via globalInitOfflineGate()
  return sandbox;
}

function findBanner(sb) {
  return sb.__doc.body.children.find((c) => c.id === 'offline-mode-banner') || null;
}
function bannerHidden(sb) {
  const b = findBanner(sb);
  return !b || b.hidden === true;
}
function bannerEl(sb, cls) {
  const b = findBanner(sb);
  return b ? b.querySelector(cls) : null;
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

  // 1. Boot while offline → banner injected + visible with localized copy.
  await it('boot offline → offline-mode banner shows (EN copy)', () => {
    const sb = makeSandbox({ initialStatus: 'offline', navigatorOnline: false });
    const banner = findBanner(sb);
    assert(banner, 'banner element injected into the document body');
    assert(banner.hidden === false, 'banner visible at boot while offline');
    assert(banner.getAttribute('role') === 'status', 'banner is a status region (aria)');
    const title = bannerEl(sb, '.offline-mode-banner-title');
    assert(title && title.textContent === "You're offline", 'banner title localized (got ' + (title && title.textContent) + ')');
    const retry = bannerEl(sb, '.offline-mode-banner-retry');
    assert(retry && retry.textContent.indexOf('Retry') !== -1, 'retry button labeled');
    const dismiss = bannerEl(sb, '.offline-mode-banner-dismiss');
    assert(dismiss && dismiss.getAttribute('aria-label') !== null, 'dismiss button has an accessible name');
    assert(sb.__toasts.length === 0, 'no toast at boot (banner is non-blocking)');
  });

  // 2. Boot online → no banner.
  await it('boot online → no banner element', () => {
    const sb = makeSandbox({ initialStatus: 'online' });
    assert(findBanner(sb) === null, 'no banner when booting online');
  });

  // 3. Online → offline transition → banner appears.
  await it('online→offline transition shows the banner', () => {
    const sb = makeSandbox({ initialStatus: 'online' });
    assert(findBanner(sb) === null, 'no banner while online');
    sb.__monitor._emit('offline');
    assert(findBanner(sb) !== null && findBanner(sb).hidden === false, 'banner shown on the offline transition');
  });

  // 4. Offline → online transition → banner hides.
  await it('offline→online transition hides the banner', () => {
    const sb = makeSandbox({ initialStatus: 'offline', navigatorOnline: false });
    assert(findBanner(sb).hidden === false, 'banner visible while offline');
    sb.__monitor._emit('online');
    assert(findBanner(sb).hidden === true, 'banner hidden when back online');
  });

  // 5. Retry while still offline → banner reopens + warning toast.
  await it('retry with failed probe → banner reopens + toast', async () => {
    const sb = makeSandbox({
      initialStatus: 'offline',
      navigatorOnline: false,
      fetch: () => Promise.reject(new Error('network down')),
    });
    bannerEl(sb, '.offline-mode-banner-retry').click(); // Retry
    await waitFor(() => findBanner(sb).hidden === false && sb.__toasts.length === 1, 500);
    assert(findBanner(sb).hidden === false, 'banner reopened after failed retry');
    assert(sb.__toasts.length === 1 && sb.__toasts[0].type === 'warning',
      'warning toast fired on failed retry (got ' + sb.__toasts.length + ')');
  });

  // 6. Retry with a healthy probe → banner stays hidden + monitor nudged.
  await it('retry with healthy probe → banner hidden + monitor nudged', async () => {
    const sb = makeSandbox({
      initialStatus: 'offline',
      navigatorOnline: false,
      fetch: (url) => Promise.resolve({ ok: url.indexOf('/api/health/live') !== -1 }),
    });
    bannerEl(sb, '.offline-mode-banner-retry').click();
    await waitFor(() => findBanner(sb).hidden === true, 500);
    assert(findBanner(sb).hidden === true, 'banner hidden after successful probe');
    assert(sb.__toasts.length === 0, 'no toast when the probe succeeds');
    assert(sb.__monitor._reportCalls.length === 1 && sb.__monitor._reportCalls[0] === null,
      'monitor.reportError(null) clears the stale error + refreshes');
  });

  // 7. Retry hides the banner immediately before probing.
  await it('retry hides the banner before probing', async () => {
    const sb = makeSandbox({
      initialStatus: 'offline',
      navigatorOnline: false,
      fetch: () => new Promise(() => {}), // never settles — banner must hide meanwhile
    });
    bannerEl(sb, '.offline-mode-banner-retry').click();
    assert(findBanner(sb).hidden === true, 'banner hidden immediately on Retry');
  });

  // 8. Dismiss (×) → no re-show while staying offline; re-shows after a
  //    fresh offline→online→offline cycle (dismiss latch resets on reconnect).
  await it('dismiss does not nag; re-shows on the next offline period', () => {
    const sb = makeSandbox({ initialStatus: 'offline', navigatorOnline: false });
    bannerEl(sb, '.offline-mode-banner-dismiss').click(); // user dismisses
    assert(findBanner(sb).hidden === true, 'banner hidden after dismiss');
    // No events fire while offline — nothing reopens (epoch unchanged).
    sb.__monitor._emit('offline'); // duplicate offline snapshot — still no nag
    assert(findBanner(sb).hidden === true, 'no re-show while staying offline');
    // offline → online → offline: a NEW period reopens it.
    sb.__monitor._emit('online');
    assert(findBanner(sb).hidden === true, 'online transition hides (already hidden)');
    sb.__monitor._emit('offline');
    assert(findBanner(sb).hidden === false, 'fresh offline period reopens the banner');
  });

  // 9. Spanish copy flows through globalT.
  await it('localized copy (ES) via globalT', () => {
    const sb = makeSandbox({
      initialStatus: 'offline',
      navigatorOnline: false,
      globalT: (key) => ({
        'shell.offline.title': 'Sin conexión',
        'shell.offline.retry': '↻ Reintentar',
        'shell.offline.dismissAria': 'Descartar aviso sin conexión',
      })[key] || null,
    });
    const title = bannerEl(sb, '.offline-mode-banner-title');
    assert(title && title.textContent === 'Sin conexión', 'ES title (got ' + (title && title.textContent) + ')');
    const retry = bannerEl(sb, '.offline-mode-banner-retry');
    assert(retry && retry.textContent.indexOf('Reintentar') !== -1, 'ES retry label');
  });

  // 10. Stale-retry guard: a probe result after the user went online is
  //     ignored (no banner reopen / no toast).
  await it('stale retry result is ignored after reconnecting', async () => {
    let resolveFetch;
    const sb = makeSandbox({
      initialStatus: 'offline',
      navigatorOnline: false,
      fetch: () => new Promise((res) => { resolveFetch = res; }),
    });
    bannerEl(sb, '.offline-mode-banner-retry').click(); // Retry — probe in flight
    sb.__monitor._emit('online'); // user reconnects before the probe settles
    resolveFetch({ ok: false }); // the (now stale) probe would say offline
    await waitFor(() => findBanner(sb).hidden === true, 300);
    assert(findBanner(sb).hidden === true, 'stale probe result ignored — banner stays hidden');
    assert(sb.__toasts.length === 0, 'no toast from a stale probe');
  });

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed > 0) process.exit(1);
})();
