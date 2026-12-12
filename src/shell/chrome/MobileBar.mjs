/**
 * MobileBar.mjs — the phone's own navigation bar.
 *
 * Why this exists (user reports 2026-12-12, twice): on a phone there was "no
 * way to see the sidebar" and no bar at the bottom at all. The rail does
 * become a horizontal bar in CSS, but only when every shell variant keeps the
 * phone grid; a view that reflows the shell, or a sidebar preference that
 * hides the rail, left a phone with no navigation and no way back.
 *
 * So the phone gets its OWN bar, built here, in the body — not in a grid row
 * and not inside the rail. It is a second surface over the same routing:
 *
 *   ☰   opens the drawer: every section the rail rendered, from the rail
 *       itself, so a disabled plugin is missing from both and a press
 *       delegates to that tab's own click handler.
 *   ▤   opens or closes the right panel for the section in view.
 *   …   up to four section buttons, taken from the rail, each pressing the
 *       real rail tab.
 *
 * Rules it keeps: no new global (one idempotent mount), CSS decides the width
 * at which it shows, labels come from each tab's own aria-label (already
 * localised), and every control is 44px.
 */
const BAR_ID = 'td-mobile-bar';
const SHEET_ID = 'td-mobile-sheet';
const CSS_ID = 'td-mobile-bar-css';
const MAX_TABS = 4;

function _t(key, fallback) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var v = window.globalT(key);
      if (v && v !== key) return v;
    }
  } catch (_) { /* the dictionary is optional */ }
  return fallback;
}

function _railTabs() {
  var rail = (typeof document !== 'undefined') ? document.getElementById('shell-rail') : null;
  if (!rail) return [];
  var out = [];
  var all = rail.querySelectorAll('.rail-tab[data-tab]');
  for (var i = 0; i < all.length; i++) {
    var btn = all[i];
    // A row the rail marked as overflow is still a real destination: the
    // drawer lists it, the bar just cannot hold it.
    var labelEl = btn.querySelector('.rail-tab-label');
    var label = (labelEl && labelEl.textContent ? labelEl.textContent : '').trim()
      || btn.getAttribute('aria-label') || '';
    var ico = btn.querySelector('.rail-tab-ico-img, .rail-tab-ico, span[aria-hidden="true"]');
    out.push({
      id: btn.getAttribute('data-tab'),
      label: label,
      icon: ico && ico.tagName === 'IMG' ? '<img src="' + ico.getAttribute('src') + '" alt="">' : (ico ? ico.innerHTML : ''),
      overflow: btn.getAttribute('data-rail-overflow') === '1'
        || (btn.parentNode && btn.parentNode.getAttribute('data-rail-overflow') === '1'),
      active: btn.getAttribute('aria-selected') === 'true',
      button: btn
    });
  }
  return out;
}

function _pressRailTab(id) {
  var rail = (typeof document !== 'undefined') ? document.getElementById('shell-rail') : null;
  if (!rail || !id) return;
  var btn = rail.querySelector('.rail-tab[data-tab="' + String(id).replace(/"/g, '\\"') + '"]');
  if (btn && typeof btn.click === 'function') btn.click();
}

function _ensureCss() {
  if (typeof document === 'undefined' || document.getElementById(CSS_ID)) return;
  var style = document.createElement('style');
  style.id = CSS_ID;
  style.textContent = [
    '#td-mobile-bar{display:none}',
    '#td-mobile-sheet{display:none}',
    '@media (max-width:640px){',
    // The bar is the navigation on a phone: fixed to the viewport, above the
    // canvas and below a panel, with the home indicator reserved.
    '#td-mobile-bar{display:flex;position:fixed;left:0;right:0;bottom:0;z-index:9000;',
    'align-items:stretch;gap:2px;margin:0;padding:0 max(2px,env(safe-area-inset-right)) env(safe-area-inset-bottom) max(2px,env(safe-area-inset-left));',
    'min-height:calc(56px + env(safe-area-inset-bottom));background:#0b1220;',
    'border-top:1px solid rgba(148,163,184,.22);box-shadow:0 -8px 24px rgba(0,0,0,.35)}',
    '#td-mobile-bar .tdmb-btn{flex:1 1 0;min-width:44px;min-height:52px;display:flex;flex-direction:column;',
    'align-items:center;justify-content:center;gap:3px;padding:6px 2px;border:0;border-radius:10px;',
    'background:transparent;color:#94a3b8;font:800 10px/1 Inter,system-ui,sans-serif;cursor:pointer}',
    '#td-mobile-bar .tdmb-btn[aria-current="page"],#td-mobile-bar .tdmb-btn[aria-expanded="true"]{color:#22d3ee;background:rgba(34,211,238,.12)}',
    '#td-mobile-bar .tdmb-ico{font-size:17px;line-height:1;display:flex;align-items:center;justify-content:center;height:18px}',
    '#td-mobile-bar .tdmb-ico img{width:18px;height:18px;object-fit:contain}',
    '#td-mobile-bar .tdmb-label{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    // The drawer: a bottom sheet over the bar.
    '#td-mobile-sheet{display:block;position:fixed;inset:0;z-index:9600}',
    '#td-mobile-sheet[hidden]{display:none}',
    '#td-mobile-sheet .tdms-backdrop{position:absolute;inset:0;background:rgba(3,7,18,.6)}',
    '#td-mobile-sheet .tdms-panel{position:absolute;left:0;right:0;bottom:0;max-height:min(72dvh,540px);',
    'overflow-y:auto;padding:8px 10px calc(10px + env(safe-area-inset-bottom));background:#0f172a;',
    'border-top:1px solid rgba(148,163,184,.24);border-radius:16px 16px 0 0;box-shadow:0 -12px 32px rgba(0,0,0,.45)}',
    '#td-mobile-sheet .tdms-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 6px 10px}',
    '#td-mobile-sheet .tdms-title{font:800 12px/1 Inter,system-ui,sans-serif;letter-spacing:.4px;text-transform:uppercase;color:#e2e8f0}',
    '#td-mobile-sheet .tdms-close{min-width:44px;min-height:44px;border:1px solid rgba(148,163,184,.28);border-radius:10px;background:rgba(255,255,255,.05);color:#cbd5e1;font-size:16px}',
    '#td-mobile-sheet .tdms-item{display:flex;align-items:center;gap:12px;width:100%;min-height:48px;padding:8px 10px;',
    'border:0;border-radius:10px;background:transparent;color:#e2e8f0;font:700 14px/1.2 Inter,system-ui,sans-serif;text-align:left}',
    '#td-mobile-sheet .tdms-item[aria-current="page"]{background:rgba(34,211,238,.14);color:#22d3ee}',
    '#td-mobile-sheet .tdms-ico{display:flex;width:20px;height:20px;align-items:center;justify-content:center}',
    '#td-mobile-sheet .tdms-ico img{width:18px;height:18px;object-fit:contain}',
    '}'
  ].join('\n');
  (document.head || document.documentElement).appendChild(style);
}

function _render() {
  var bar = document.getElementById(BAR_ID);
  if (!bar) return;
  var tabs = _railTabs();
  var shown = tabs.filter(function (t) { return !t.overflow; }).slice(0, MAX_TABS);
  var html = '<button type="button" class="tdmb-btn" id="tdmb-menu" aria-haspopup="dialog" aria-expanded="false" '
    + 'aria-controls="' + SHEET_ID + '" title="' + _t('sidebar.more', 'All sections') + '">'
    + '<span class="tdmb-ico" aria-hidden="true">\u2630</span>'
    + '<span class="tdmb-label">' + _t('sidebar.moreLabel', 'Menu') + '</span></button>';
  for (var i = 0; i < shown.length; i++) {
    html += '<button type="button" class="tdmb-btn" data-tdmb-tab="' + shown[i].id + '"'
      + (shown[i].active ? ' aria-current="page"' : '')
      + ' aria-label="' + String(shown[i].label).replace(/"/g, '&quot;') + '">'
      + '<span class="tdmb-ico" aria-hidden="true">' + shown[i].icon + '</span>'
      + '<span class="tdmb-label">' + shown[i].label + '</span></button>';
  }
  html += '<button type="button" class="tdmb-btn" id="tdmb-panel" title="' + _t('sidebar.panel', 'Panel') + '">'
    + '<span class="tdmb-ico" aria-hidden="true">\u25A4</span>'
    + '<span class="tdmb-label">' + _t('sidebar.panelLabel', 'Panel') + '</span></button>';
  if (bar.getAttribute('data-tdmb-sig') === html) return;
  bar.setAttribute('data-tdmb-sig', html);
  bar.innerHTML = html;
  _wire();
}

function _setSheetOpen(open) {
  var sheet = document.getElementById(SHEET_ID);
  var trigger = document.getElementById('tdmb-menu');
  if (!sheet || !trigger) return;
  if (open) sheet.removeAttribute('hidden');
  else sheet.setAttribute('hidden', '');
  trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function _renderSheet() {
  var sheet = document.getElementById(SHEET_ID);
  if (!sheet) return;
  var tabs = _railTabs();
  var items = '';
  for (var i = 0; i < tabs.length; i++) {
    items += '<li><button type="button" class="tdms-item" data-tdms-tab="' + tabs[i].id + '"'
      + (tabs[i].active ? ' aria-current="page"' : '') + '>'
      + '<span class="tdms-ico" aria-hidden="true">' + tabs[i].icon + '</span>'
      + '<span>' + tabs[i].label + '</span></button></li>';
  }
  sheet.innerHTML = '<div class="tdms-backdrop" data-tdms-close></div>'
    + '<div class="tdms-panel" role="dialog" aria-modal="true" aria-labelledby="tdms-title">'
    + '<div class="tdms-head"><span class="tdms-title" id="tdms-title">'
    + _t('sidebar.moreTitle', 'All sections') + '</span>'
    + '<button type="button" class="tdms-close" data-tdms-close aria-label="'
    + _t('sidebar.moreClose', 'Close menu') + '"><span aria-hidden="true">\u2715</span></button></div>'
    + '<ul style="list-style:none;margin:0;padding:0">' + items + '</ul></div>';
}

function _togglePanel() {
  var insp = (typeof window !== 'undefined') ? window.globalRightInspector : null;
  if (!insp) return;
  var open = false;
  try {
    var el = document.getElementById('shell-inspector');
    open = !!(el && el.classList && el.classList.contains('inspector-open'));
  } catch (_) { open = false; }
  if (open) {
    try { insp.close(); } catch (_) {}
    return;
  }
  var tabs = _railTabs();
  var active = null;
  for (var i = 0; i < tabs.length; i++) if (tabs[i].active) active = tabs[i];
  var id = (active && active.id) || (tabs[0] && tabs[0].id);
  if (!id) return;
  // The same path a rail press takes: the tab mounts its own panel.
  _pressRailTab(id);
}

function _wire() {
  var bar = document.getElementById(BAR_ID);
  if (!bar || bar.getAttribute('data-tdmb-wired') === '1') return;
  bar.setAttribute('data-tdmb-wired', '1');
  bar.addEventListener('click', function (event) {
    var t = event && event.target;
    if (!t || typeof t.closest !== 'function') return;
    if (t.closest('#tdmb-menu')) {
      _renderSheet();
      _setSheetOpen(document.getElementById(SHEET_ID).hasAttribute('hidden'));
      return;
    }
    if (t.closest('#tdmb-panel')) { _togglePanel(); return; }
    var tabBtn = t.closest('[data-tdmb-tab]');
    if (tabBtn) _pressRailTab(tabBtn.getAttribute('data-tdmb-tab'));
  });
  var sheet = document.getElementById(SHEET_ID);
  if (sheet) {
    sheet.addEventListener('click', function (event) {
      var t = event && event.target;
      if (!t || typeof t.closest !== 'function') return;
      if (t.closest('[data-tdms-close]')) { _setSheetOpen(false); return; }
      var row = t.closest('[data-tdms-tab]');
      if (!row) return;
      var id = row.getAttribute('data-tdms-tab');
      _setSheetOpen(false);
      _pressRailTab(id);
    });
    sheet.addEventListener('keydown', function (event) {
      if (event && event.key === 'Escape') { _setSheetOpen(false); }
    });
  }
}

/**
 * Mount the phone bar. Idempotent: a second call only re-renders.
 */
export function globalMountMobileBar() {
  if (typeof document === 'undefined' || !document.body) return;
  _ensureCss();
  var bar = document.getElementById(BAR_ID);
  if (!bar) {
    bar = document.createElement('nav');
    bar.id = BAR_ID;
    bar.setAttribute('aria-label', _t('sidebar.mobileNav', 'Sections'));
    document.body.appendChild(bar);
  }
  if (!document.getElementById(SHEET_ID)) {
    var sheet = document.createElement('div');
    sheet.id = SHEET_ID;
    sheet.setAttribute('hidden', '');
    document.body.appendChild(sheet);
  }
  // The bar mirrors the rail, so it follows it: a tab press anywhere moves
  // the highlight, and the rail can re-render a tab list at any time.
  _render();
  try {
    var rail = document.getElementById('shell-rail');
    if (rail && typeof MutationObserver === 'function' && !rail.getAttribute('data-tdmb-watch')) {
      rail.setAttribute('data-tdmb-watch', '1');
      var pending = false;
      new MutationObserver(function () {
        if (pending) return;
        pending = true;
        setTimeout(function () { pending = false; _render(); }, 80);
      }).observe(rail, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-selected'] });
    }
  } catch (_) { /* observation is an enhancement */ }
}

if (typeof window !== 'undefined') {
  if (window.globalShellRegistry && typeof window.globalShellRegistry.register === 'function') {
    window.globalShellRegistry.register('mobilebar', function () { globalMountMobileBar(); });
  }
  if (typeof window.TripDialed !== 'undefined' && window.TripDialed && typeof window.TripDialed.register === 'function') {
    window.TripDialed.register('globalMountMobileBar', globalMountMobileBar);
  }
  // Mount after the rail exists, and again when the shell says it is ready.
  var _boot = function () { try { globalMountMobileBar(); } catch (_) {} };
  if (document.readyState === 'complete' || document.readyState === 'interactive') _boot();
  else document.addEventListener('DOMContentLoaded', _boot, { once: true });
}
