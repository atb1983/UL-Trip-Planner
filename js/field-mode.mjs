/**
 * field-mode.mjs — FM-2 — the phone companion surface.
 * ====================================================================
 *
 * Implements the "Field Mode" screen set from
 * `docs/04-ops/FIELD_MODE_PLAN.md` §3: ONE phone surface with four tabs
 * (Next / Route / Log / Pack) that reads the owners the desktop views
 * already established and writes nothing of its own.
 *
 * Contract (why this file is small):
 *   - No new storage key, no new engine, no second copy of the plan.
 *     "Next" reads `window.atTimelineNextIntake` (ActiveTripView's seam),
 *     "Pack" reads `window.gearPackChecklistProgress` (GearPackCore's
 *     seam), "Log" reads `window.hnpConsumptionStore.getConsumptionCount`,
 *     and a log press writes through `hnpConsumptionStore.setConsumption`.
 *     Route is a launcher: the map panel owns the route.
 *   - It mounts only while `globalShellMode.currentMode === 'field'`, which
 *     `ShellMode.check()` resolves on phone-sized viewports (≤480px). Every
 *     other mode is untouched.
 *   - DOM is built with createElement/textContent: no user value reaches an
 *     HTML string (AGENTS §3.6).
 *
 * Published for tests/inspection through `TripDialed.register`, the
 * sanctioned publish mechanism — no new `window.*` global.
 *
 * Tests: src/shell/shell.tests.js (field-mode group)
 */

const ROOT_ATTR = 'data-field-mode-root';

const TABS = [
  { id: 'next', icon: '🧭', labelKey: 'field.tab.next', label: 'Next' },
  { id: 'route', icon: '🥾', labelKey: 'field.tab.route', label: 'Route' },
  { id: 'log', icon: '📝', labelKey: 'field.tab.log', label: 'Log' },
  { id: 'pack', icon: '🎒', labelKey: 'field.tab.pack', label: 'Pack' },
];

let _activeTab = 'next';
let _observer = null;

// ─── small helpers ───────────────────────────────────────────────────

function _locale() {
  try {
    return window.localStorage.getItem('td_locale') === 'es' ? 'es' : 'en';
  } catch (_) { return 'en'; }
}

/** Flat-catalogue lookup with the English literal as the floor. */
function _t(key, fallback) {
  try {
    const entry = window.i18nDict && window.i18nDict[key];
    if (entry) {
      const value = entry[_locale()];
      if (value) return value;
      if (entry.en) return entry.en;
    }
  } catch (_) { /* dict not loaded yet — use the floor */ }
  return fallback;
}

function _el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function _todayISO() {
  const now = new Date();
  return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0')
    + '-' + String(now.getDate()).padStart(2, '0');
}

function _clock(ms) {
  try {
    return new Date(ms).toLocaleTimeString(_locale() === 'es' ? 'es-ES' : 'en-US', {
      hour: '2-digit', minute: '2-digit',
    });
  } catch (_) { return ''; }
}

function _nextIntakes(limit) {
  try {
    if (typeof window.atTimelineNextIntake !== 'function') return [];
    return window.atTimelineNextIntake(Date.now(), limit) || [];
  } catch (_) { return []; }
}

function _packProgress() {
  try {
    const fn = window.gearPackChecklistProgress;
    const progress = typeof fn === 'function' ? fn() : null;
    if (progress && isFinite(progress.total)) {
      return { packed: Number(progress.packed) || 0, total: Number(progress.total) || 0 };
    }
  } catch (_) { /* gear pack not mounted */ }
  return { packed: 0, total: 0 };
}

function _logCount() {
  try {
    const store = window.hnpConsumptionStore;
    if (store && typeof store.getConsumptionCount === 'function') {
      const count = store.getConsumptionCount(_todayISO()) || {};
      return { consumed: Number(count.consumed) || 0, total: Number(count.total) || 0 };
    }
  } catch (_) { /* consumption store not loaded */ }
  return { consumed: 0, total: 0 };
}

function _hasTrip() {
  if (_nextIntakes(1).length) return true;
  if (_packProgress().total > 0) return true;
  return _logCount().total > 0;
}

function _openPanel(panelId) {
  try {
    if (typeof window.globalShowPanel === 'function') {
      window.globalShowPanel(panelId);
      return;
    }
  } catch (_) { /* inspector not mounted */ }
}

function _action(label, onClick, quiet) {
  const button = _el('button', 'field-action' + (quiet ? ' field-action--quiet' : ''), label);
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
}

function _card(titleText) {
  const card = _el('section', 'field-card');
  card.appendChild(_el('h2', 'field-card-title', titleText));
  return card;
}

// ─── tab bodies ──────────────────────────────────────────────────────

function _emptyCard() {
  const card = _el('section', 'field-card field-empty');
  card.appendChild(_el('h2', 'field-empty-title', _t('field.empty.title', 'No trip in motion')));
  card.appendChild(_el('p', 'field-empty-body', _t('field.empty.body',
    'Field mode follows an active trip. Plan one from the dashboard to see what comes next.')));
  card.appendChild(_action(_t('field.empty.cta', 'Go to dashboard'), () => {
    try {
      if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
        window.globalShellMode.set('dashboard');
      }
    } catch (_) { /* mode singleton missing */ }
  }));
  return card;
}

function _renderNext() {
  const card = _card(_t('field.next.title', 'Next on the trail'));
  const intakes = _nextIntakes(3);
  if (!intakes.length) {
    card.appendChild(_el('p', 'field-meta', _t('field.empty.body',
      'Field mode follows an active trip. Plan one from the dashboard to see what comes next.')));
    return card;
  }
  intakes.forEach((intake) => {
    const row = _el('div', 'field-row');
    row.appendChild(_el('span', 'field-row-time', _clock(intake.at)));
    row.appendChild(_el('span', 'field-row-label', intake.label || ''));
    if (intake.amountMl > 0) {
      row.appendChild(_el('span', 'field-row-amount', intake.amountMl + ' ml'));
    }
    // The log press writes through the ONE consumption owner, the same call
    // the tracker panel makes — field mode keeps no copy of "done".
    row.appendChild(_action(_t('field.next.logIt', 'Log it'), () => {
      try {
        const store = window.hnpConsumptionStore;
        if (store && typeof store.setConsumption === 'function' && intake.key) {
          store.setConsumption(_todayISO(), intake.key, true);
        }
      } catch (_) { /* store unavailable */ }
      _refresh();
    }));
    card.appendChild(row);
  });
  return card;
}

function _renderRoute() {
  const card = _card(_t('field.tab.route', 'Route'));
  card.appendChild(_el('p', 'field-meta', _t('field.route.hint',
    'The route, waypoints and saved routes open from the map panel.')));
  card.appendChild(_action(_t('field.route.open', 'Open route map'), () => _openPanel('map')));
  return card;
}

function _renderLog() {
  const card = _card(_t('field.log.title', "Today's log"));
  const count = _logCount();
  const meta = _el('p', 'field-meta', count.consumed + ' / ' + count.total + ' '
    + _t('field.log.items', 'items logged today'));
  card.appendChild(meta);
  card.appendChild(_action(_t('field.log.open', 'Open journal'), () => _openPanel('journal'), true));
  return card;
}

function _renderPack() {
  const card = _card(_t('field.pack.title', 'Pack progress'));
  const progress = _packProgress();
  const bar = _el('div', 'field-progress');
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', String(progress.total));
  bar.setAttribute('aria-valuenow', String(progress.packed));
  bar.setAttribute('aria-label', _t('field.pack.title', 'Pack progress'));
  const fill = _el('span', 'field-progress-fill');
  const pct = progress.total > 0 ? Math.round((progress.packed / progress.total) * 100) : 0;
  fill.style.width = pct + '%';
  bar.appendChild(fill);
  card.appendChild(bar);
  card.appendChild(_el('p', 'field-meta', progress.packed + ' / ' + progress.total + ' '
    + _t('field.pack.packed', 'packed')));
  card.appendChild(_action(_t('field.pack.open', 'Open pack checklist'),
    () => _openPanel('gear-checklist'), true));
  return card;
}

function _renderTab(tabId) {
  switch (tabId) {
    case 'route': return _renderRoute();
    case 'log': return _renderLog();
    case 'pack': return _renderPack();
    default: return _renderNext();
  }
}

function _tabsBar() {
  const bar = _el('nav', 'field-tabs');
  bar.setAttribute('role', 'tablist');
  bar.setAttribute('aria-label', _t('field.title', 'Field Mode'));
  TABS.forEach((tab) => {
    const button = _el('button', 'field-tab');
    button.type = 'button';
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', tab.id === _activeTab ? 'true' : 'false');
    button.setAttribute('data-field-tab', tab.id);
    button.appendChild(_el('span', 'field-tab-icon', tab.icon));
    const label = _el('span', 'field-tab-label', _t(tab.labelKey, tab.label));
    label.setAttribute('aria-hidden', 'true');
    button.appendChild(label);
    // Accessible name comes from the visible label plus the icon-free text;
    // aria-label keeps the emoji out of the announced name.
    button.setAttribute('aria-label', _t(tab.labelKey, tab.label));
    button.addEventListener('click', () => {
      if (_activeTab === tab.id) return;
      _activeTab = tab.id;
      _render();
    });
    bar.appendChild(button);
  });
  return bar;
}

// ─── mount / refresh ─────────────────────────────────────────────────

function _build() {
  const root = _el('section', 'field-shell');
  root.setAttribute(ROOT_ATTR, '1');
  const head = _el('header', 'field-head');
  head.appendChild(_el('h1', 'field-title', _t('field.title', 'Field Mode')));
  head.appendChild(_action(_t('field.exit', 'Exit field mode'), () => {
    try {
      if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
        window.globalShellMode.set('dashboard');
      }
    } catch (_) { /* mode singleton missing */ }
  }, true));
  root.appendChild(head);
  const body = _el('div', 'field-body');
  body.appendChild(_hasTrip() ? _renderTab(_activeTab) : _emptyCard());
  root.appendChild(body);
  root.appendChild(_tabsBar());
  return root;
}

function _render() {
  const canvas = document.getElementById('shell-canvas');
  if (!canvas) return;
  const existing = canvas.querySelector('[' + ROOT_ATTR + ']');
  const next = _build();
  if (existing) {
    existing.replaceWith(next);
  } else {
    canvas.textContent = '';
    canvas.appendChild(next);
  }
}

function _isFieldMode() {
  try {
    return !!(window.globalShellMode && window.globalShellMode.currentMode === 'field');
  } catch (_) { return false; }
}

/** Mount the field surface into `#shell-canvas` (idempotent per mode). */
export function mountFieldMode(canvas) {
  if (!canvas || typeof document === 'undefined') return false;
  canvas.textContent = '';
  canvas.appendChild(_build());
  _watch(canvas);
  return true;
}

/** Re-render the current tab from its owners (after a log press). */
export function refreshFieldMode() {
  if (_isFieldMode()) _render();
}

// The canvas is also the dashboard/active-trip mount point. If anything else
// mounts over the field surface (the dashboard i18n re-mount, a late router
// pass), the contract is that field mode still owns the phone viewport — so
// re-assert instead of leaving a desktop grid on a 375px screen.
function _watch(canvas) {
  _unwatch();
  if (typeof MutationObserver !== 'function') return;
  _observer = new MutationObserver(() => {
    if (!_isFieldMode()) return;
    if (!canvas.querySelector('[' + ROOT_ATTR + ']')) {
      canvas.textContent = '';
      canvas.appendChild(_build());
    }
  });
  _observer.observe(canvas, { childList: true });
}

function _unwatch() {
  if (_observer) {
    try { _observer.disconnect(); } catch (_) { /* already gone */ }
    _observer = null;
  }
}

function _boot() {
  if (typeof document === 'undefined') return;
  if (!_isFieldMode()) return;
  const canvas = document.getElementById('shell-canvas');
  if (canvas && !canvas.querySelector('[' + ROOT_ATTR + ']')) mountFieldMode(canvas);
}

function _start() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  try {
    if (window.globalShellMode && typeof window.globalShellMode.onChange === 'function') {
      window.globalShellMode.onChange((mode) => {
        const canvas = document.getElementById('shell-canvas');
        if (!canvas) return;
        if (mode === 'field') {
          mountFieldMode(canvas);
          return;
        }
        _unwatch();
        if (!canvas.querySelector('[' + ROOT_ATTR + ']')) return;
        canvas.textContent = '';
        // Leaving field mode lands on the dashboard, which is the mode's only
        // exit today (the exit button sets it), so the dashboard mount is the
        // correct restore — not a guess at whatever was on screen before.
        try {
          if (typeof window.globalMountDashboardView === 'function') {
            window.globalMountDashboardView(canvas);
          }
        } catch (_) { /* dashboard module not loaded on this page */ }
      });
    }
  } catch (_) { /* shell mode singleton missing — nothing to subscribe to */ }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', _boot, { once: true });
  } else {
    _boot();
  }
  // `globalShellMode.init()` runs inside the shell bootstrap, which waits for
  // fonts.ready — i.e. AFTER this module evaluates. Re-check across that
  // window; `_boot()` is idempotent and bails unless the mode is field.
  [0, 300, 1200].forEach((delay) => {
    try { setTimeout(_boot, delay); } catch (_) { /* timers unavailable */ }
  });
  try {
    window.addEventListener('load', _boot, { once: true });
  } catch (_) { /* no window event target */ }
}

_start();
