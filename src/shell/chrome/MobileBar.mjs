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
const TDMB_BAR_ID = 'td-mobile-bar';
const TDMB_SHEET_ID = 'td-mobile-sheet';
const TDMB_CSS_ID = 'td-mobile-bar-css';
const TDMB_MAX_TABS = 4;
// One retry loop at a time while the rail has not mounted yet.
let _tdmbRetrying = false;
// Swipe state: one listener set for the whole document, phone widths only.
let _tdmbSwipeWired = false;
let _tdmbFromEdge = false;

function _tdmbT(key, fallback) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var v = window.globalT(key);
      if (v && v !== key) return v;
    }
  } catch (_) { /* the dictionary is optional */ }
  return fallback;
}

// An output boundary is an output boundary: the rail's labels reach this file as
// DOM text and the bar writes them back as markup, so a label holding `&`, `<`
// or a quote breaks the row it sits in (or the attribute beside it). One escaper
// for both positions, so "text" and "attribute" cannot drift apart.
function _tdmbEsc(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function _tdmbRailTabs() {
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

function _tdmbPressRailTab(id) {
  var rail = (typeof document !== 'undefined') ? document.getElementById('shell-rail') : null;
  if (!rail || !id) return;
  var btn = rail.querySelector('.rail-tab[data-tab="' + String(id).replace(/"/g, '\\"') + '"]');
  if (btn && typeof btn.click === 'function') btn.click();
}

function _tdmbEnsureCss() {
  if (typeof document === 'undefined' || document.getElementById(TDMB_CSS_ID)) return;
  var style = document.createElement('style');
  style.id = TDMB_CSS_ID;
  style.textContent = [
    '#td-mobile-bar{display:none}',
    '#td-mobile-sheet{display:none}',
    '#td-mobile-edge{display:none}',
    /* THE RAIL IS THE PHONE'S BAR. It mounts its own bottom bar at 640px and
       below (Rail.html, "the bar is the navigation"), so this older mirror must
       step aside: two fixed bars sat on the same bottom edge and this one, at a
       higher z-index, covered the rail — including its More sheet. The class is
       set only while the rail is on screen, so a shell with no rail still gets
       this bar. */
    'body.tdmb-yield #td-mobile-bar{display:none !important}',
    'body.tdmb-yield #td-mobile-edge{display:none !important}',
    '@media (max-width:640px){',
    /* THE HANDLE. A gesture cannot be discovered, so the drawer keeps a visible
       door: a slim tab on the left edge, at any scroll position, that opens the
       same list. It sits under the bar (9000) and under both sheets. */
    '#td-mobile-edge{display:flex;position:fixed;left:0;top:50%;transform:translateY(-50%);',
    'z-index:8980;align-items:center;justify-content:center;width:22px;height:64px;padding:0;',
    'border:1px solid rgba(148,163,184,.28);border-left:0;border-radius:0 10px 10px 0;',
    'background:rgba(15,23,42,.92);color:#cbd5e1;font:700 15px/1 Inter,system-ui,sans-serif;',
    'box-shadow:2px 0 10px rgba(0,0,0,.35);cursor:pointer}',
    '#td-mobile-edge[hidden]{display:none !important}',
    '#td-mobile-edge:focus-visible{outline:2px solid #22d3ee;outline-offset:-2px}',
    '}',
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

function _tdmbRender() {
  var bar = document.getElementById(TDMB_BAR_ID);
  if (!bar) return;
  var tabs = _tdmbRailTabs();
  var shown = tabs.filter(function (t) { return !t.overflow; }).slice(0, TDMB_MAX_TABS);
  var html = '<button type="button" class="tdmb-btn" id="tdmb-menu" aria-haspopup="dialog" aria-expanded="false" '
    + 'aria-controls="' + TDMB_SHEET_ID + '" title="' + _tdmbEsc(_tdmbT('sidebar.more', 'All sections')) + '">'
    + '<span class="tdmb-ico" aria-hidden="true">\u2630</span>'
    + '<span class="tdmb-label">' + _tdmbEsc(_tdmbT('sidebar.moreLabel', 'Menu')) + '</span></button>';
  for (var i = 0; i < shown.length; i++) {
    html += '<button type="button" class="tdmb-btn" data-tdmb-tab="' + _tdmbEsc(shown[i].id) + '"'
      + (shown[i].active ? ' aria-current="page"' : '')
      + ' aria-label="' + _tdmbEsc(shown[i].label) + '">'
      + '<span class="tdmb-ico" aria-hidden="true">' + shown[i].icon + '</span>'
      + '<span class="tdmb-label">' + _tdmbEsc(shown[i].label) + '</span></button>';
  }
  html += '<button type="button" class="tdmb-btn" id="tdmb-panel" title="' + _tdmbEsc(_tdmbT('sidebar.panel', 'Panel')) + '">'
    + '<span class="tdmb-ico" aria-hidden="true">\u25A4</span>'
    + '<span class="tdmb-label">' + _tdmbEsc(_tdmbT('sidebar.panelLabel', 'Panel')) + '</span></button>';
  if (bar.getAttribute('data-tdmb-sig') === html) return;
  bar.setAttribute('data-tdmb-sig', html);
  bar.innerHTML = html;
  _tdmbWire();
}

function _tdmbSetSheetOpen(open) {
  var sheet = document.getElementById(TDMB_SHEET_ID);
  var trigger = document.getElementById('tdmb-menu');
  if (!sheet || !trigger) return;
  if (open) sheet.removeAttribute('hidden');
  else sheet.setAttribute('hidden', '');
  trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
  // The handle and the drawer must never both be on screen: the handle opens
  // the drawer, so while it is open the handle would only cover the sheet.
  var edge = document.getElementById('td-mobile-edge');
  if (edge) {
    if (open) edge.setAttribute('hidden', '');
    else edge.removeAttribute('hidden');
  }
}

function _tdmbRenderSheet() {
  var sheet = document.getElementById(TDMB_SHEET_ID);
  if (!sheet) return;
  var tabs = _tdmbRailTabs();
  var items = '';
  for (var i = 0; i < tabs.length; i++) {
    items += '<li><button type="button" class="tdms-item" data-tdms-tab="' + _tdmbEsc(tabs[i].id) + '"'
      + (tabs[i].active ? ' aria-current="page"' : '') + '>'
      + '<span class="tdms-ico" aria-hidden="true">' + tabs[i].icon + '</span>'
      + '<span>' + _tdmbEsc(tabs[i].label) + '</span></button></li>';
  }
  sheet.innerHTML = '<div class="tdms-backdrop" data-tdms-close></div>'
    + '<div class="tdms-panel" role="dialog" aria-modal="true" aria-labelledby="tdms-title">'
    + '<div class="tdms-head"><span class="tdms-title" id="tdms-title">'
    + _tdmbEsc(_tdmbT('sidebar.moreTitle', 'All sections')) + '</span>'
    + '<button type="button" class="tdms-close" data-tdms-close aria-label="'
    + _tdmbEsc(_tdmbT('sidebar.moreClose', 'Close menu')) + '"><span aria-hidden="true">\u2715</span></button></div>'
    + '<ul style="list-style:none;margin:0;padding:0">' + items + '</ul></div>';
}

function _tdmbTogglePanel() {
  // ACTIVE TRIP FIRST. That view's side panel is not the inspector: it is a
  // column of the canvas (`#at-canvas-grid > .at-canvas-side`), collapsed by
  // the class `side-collapsed` when nothing is open. On a phone there was no
  // tab reachable to open it (user report 2026-12-12: "on mobile [the side
  // panel] should be shown when tapping Panel"), so Panel opens it here.
  var grid = (typeof document !== 'undefined') ? document.getElementById('at-canvas-grid') : null;
  if (grid && typeof grid.classList === 'object') {
    var open = grid.classList.contains('td-side-open');
    if (open) {
      grid.classList.remove('td-side-open');
      grid.classList.add('side-collapsed');
    } else {
      grid.classList.remove('side-collapsed');
      grid.classList.add('td-side-open');
      // A column with nothing mounted shows the briefing, which is what the
      // desktop column shows before a tab is pressed.
      var shown = false;
      var panels = grid.querySelectorAll('.at-canvas-side .at-side-panel');
      for (var i = 0; i < panels.length; i++) {
        var disp = '';
        try { disp = window.getComputedStyle(panels[i]).display; } catch (_) { disp = panels[i].style.display; }
        if (disp && disp !== 'none') { shown = true; break; }
      }
      if (!shown) {
        var brief = grid.querySelector('.at-side-briefing');
        if (brief) { brief.style.display = ''; }
      }
      var side = grid.querySelector('.at-canvas-side');
      if (side && typeof side.scrollIntoView === 'function') {
        try { side.scrollIntoView({ block: 'start' }); } catch (_) {}
      }
    }
    return;
  }
  var insp = (typeof window !== 'undefined') ? window.globalRightInspector : null;
  var inspEl = (typeof document !== 'undefined') ? document.getElementById('shell-inspector') : null;
  var inspOpen = !!(inspEl && inspEl.classList && inspEl.classList.contains('inspector-open'));
  // THE MAP'S OWN SIDEBAR. Inside the Map panel the places list is a column
  // beside the map; at phone width it was cut off. While that panel is open,
  // Panel brings the column forward as a sheet instead of closing the panel
  // (user request 2026-12-12).
  var mpSide = (typeof document !== 'undefined') ? document.getElementById('mp-sidebar') : null;
  if (mpSide && inspOpen) {
    var mpBody = mpSide.closest ? mpSide.closest('.mp-body') : null;
    if (!mpBody && mpSide.parentNode) mpBody = mpSide.parentNode;
    if (mpBody && mpBody.classList) {
      mpBody.classList.toggle('mp-phone-panel');
      return;
    }
  }
  if (!insp) return;
  var open = inspOpen;
  if (open) {
    try { insp.close(); } catch (_) {}
    return;
  }
  var tabs = _tdmbRailTabs();
  var active = null;
  for (var i = 0; i < tabs.length; i++) if (tabs[i].active) active = tabs[i];
  var id = (active && active.id) || (tabs[0] && tabs[0].id);
  if (!id) return;
  // The same path a rail press takes: the tab mounts its own panel.
  _tdmbPressRailTab(id);
}

function _tdmbWire() {
  var bar = document.getElementById(TDMB_BAR_ID);
  if (!bar || bar.getAttribute('data-tdmb-wired') === '1') return;
  bar.setAttribute('data-tdmb-wired', '1');
  bar.addEventListener('click', function (event) {
    var t = event && event.target;
    if (!t || typeof t.closest !== 'function') return;
    if (t.closest('#tdmb-menu')) {
      _tdmbRenderSheet();
      _tdmbSetSheetOpen(document.getElementById(TDMB_SHEET_ID).hasAttribute('hidden'));
      return;
    }
    if (t.closest('#tdmb-panel')) { _tdmbTogglePanel(); return; }
    var tabBtn = t.closest('[data-tdmb-tab]');
    if (tabBtn) _tdmbPressRailTab(tabBtn.getAttribute('data-tdmb-tab'));
  });
  var sheet = document.getElementById(TDMB_SHEET_ID);
  if (sheet) {
    sheet.addEventListener('click', function (event) {
      var t = event && event.target;
      if (!t || typeof t.closest !== 'function') return;
      if (t.closest('[data-tdms-close]')) { _tdmbSetSheetOpen(false); return; }
      var row = t.closest('[data-tdms-tab]');
      if (!row) return;
      var id = row.getAttribute('data-tdms-tab');
      _tdmbSetSheetOpen(false);
      _tdmbPressRailTab(id);
    });
    sheet.addEventListener('keydown', function (event) {
      if (event && event.key === 'Escape') { _tdmbSetSheetOpen(false); }
    });
  }
}

/**
 * Swipe the drawer, the way a phone expects: in from the LEFT edge opens it,
 * a leftward flick closes it. The gesture is bounded so it cannot eat a
 * vertical scroll (48px) or a small hand movement (60px), and it only runs at
 * phone width. Nothing else on the page is intercepted.
 */
function _tdmbWireSwipes() {
  if (_tdmbSwipeWired || typeof document === 'undefined') return;
  if (typeof document.addEventListener !== 'function') return;
  _tdmbSwipeWired = true;
  var sx = 0;
  var sy = 0;
  var tracking = false;
  document.addEventListener('touchstart', function (event) {
    if (!event.touches || event.touches.length !== 1) { tracking = false; return; }
    var t = event.touches[0];
    sx = t.clientX;
    sy = t.clientY;
    _tdmbFromEdge = t.clientX <= 24;
    tracking = true;
  }, { passive: true });
  document.addEventListener('touchend', function (event) {
    if (!tracking) return;
    tracking = false;
    var t = event.changedTouches && event.changedTouches[0];
    if (!t) return;
    var dx = t.clientX - sx;
    var dy = t.clientY - sy;
    if (Math.abs(dy) > 48 || Math.abs(dx) < 60) return;
    try {
      if (typeof window === 'undefined' || !window.matchMedia) return;
      if (!window.matchMedia('(max-width: 640px)').matches) return;
    } catch (_) { return; }
    var sheet = document.getElementById(TDMB_SHEET_ID);
    var open = !!(sheet && !sheet.hasAttribute('hidden'));
    if (dx > 0 && _tdmbFromEdge && !open) {
      _tdmbRenderSheet();
      _tdmbSetSheetOpen(true);
    } else if (dx < 0 && open) {
      _tdmbSetSheetOpen(false);
    }
  }, { passive: true });
}

/** True while the shell rail is on screen — it is the phone's navigation then,
 *  and this bar must not paint a second one over it. A rail the user hid
 *  (`display:none`) does not count: its own edge tab is the way back. */
function _tdmbRailOwnsThePhone() {
  try {
    if (typeof document === 'undefined') return false;
    var rail = document.getElementById('shell-rail');
    if (!rail) return false;
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      var display = window.getComputedStyle(rail).display;
      if (display === 'none') return false;
    }
    return true;
  } catch (_) { return false; }
}

/** Yield this bar to the rail (or take the phone back when the rail is gone). */
function _tdmbSyncOwnership() {
  try {
    if (typeof document === 'undefined' || !document.body || !document.body.classList) return;
    document.body.classList.toggle('tdmb-yield', _tdmbRailOwnsThePhone());
  } catch (_) { /* styling is an enhancement */ }
}

/**
 * Mount the phone bar. Idempotent: a second call only re-renders.
 */
export function globalMountMobileBar() {
  if (typeof document === 'undefined' || !document.body) return;
  _tdmbEnsureCss();
  var bar = document.getElementById(TDMB_BAR_ID);
  if (!bar) {
    bar = document.createElement('nav');
    bar.id = TDMB_BAR_ID;
    bar.setAttribute('aria-label', _tdmbT('sidebar.mobileNav', 'Sections'));
    document.body.appendChild(bar);
  }
  if (!document.getElementById('td-mobile-edge')) {
    var edge = document.createElement('button');
    edge.type = 'button';
    edge.id = 'td-mobile-edge';
    edge.setAttribute('aria-haspopup', 'dialog');
    edge.setAttribute('aria-controls', TDMB_SHEET_ID);
    edge.setAttribute('aria-label', _tdmbT('sidebar.openSections', 'Open sections'));
    edge.setAttribute('title', _tdmbT('sidebar.openSections', 'Open sections'));
    edge.innerHTML = '<span aria-hidden="true">\u203A</span>';
    edge.addEventListener('click', function () {
      _tdmbRenderSheet();
      _tdmbSetSheetOpen(true);
    });
    document.body.appendChild(edge);
  }
  if (!document.getElementById(TDMB_SHEET_ID)) {
    var sheet = document.createElement('div');
    sheet.id = TDMB_SHEET_ID;
    sheet.setAttribute('hidden', '');
    document.body.appendChild(sheet);
  }
  // Whether this bar paints at all is settled before the first render, then
  // re-checked while the rail mounts (it can arrive after this module).
  _tdmbSyncOwnership();
  // The bar mirrors the rail, so it follows it: a tab press anywhere moves
  // the highlight, and the rail can re-render a tab list at any time.
  _tdmbRender();
  _tdmbWireSwipes();
  try {
    var rail = document.getElementById('shell-rail');
    if (rail && typeof MutationObserver === 'function' && !rail.getAttribute('data-tdmb-watch')) {
      rail.setAttribute('data-tdmb-watch', '1');
      var pending = false;
      new MutationObserver(function () {
        if (pending) return;
        pending = true;
        setTimeout(function () { pending = false; _tdmbSyncOwnership(); _tdmbRender(); }, 80);
      }).observe(rail, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-selected', 'style', 'class'] });
    }
  } catch (_) { /* observation is an enhancement */ }
  // The rail can mount after this one (the shell registry mounts slots in its
  // own order). Until it exists the bar has only Menu and Panel, so retry a
  // few times rather than staying empty on the phone.
  if (!document.getElementById('shell-rail') && !_tdmbRetrying) {
    _tdmbRetrying = true;
    var tries = 0;
    var timer = setInterval(function () {
      tries++;
      _tdmbSyncOwnership();
      _tdmbRender();
      if (document.getElementById('shell-rail') || tries > 12) {
        clearInterval(timer);
        _tdmbRetrying = false;
      }
    }, 1000);
  }
}

// NO GLOBAL IS PUBLISHED (the page's own TripDialed manifest requires every
// registered symbol to carry an owner and a removal target — this bar needs
// neither, because it mounts itself). The module is included once, so one
// boot call is enough.
if (typeof window !== 'undefined') {
  var _tdmbBoot = function () { try { globalMountMobileBar(); } catch (_) {} };
  if (document.readyState === 'complete' || document.readyState === 'interactive') _tdmbBoot();
  else document.addEventListener('DOMContentLoaded', _tdmbBoot, { once: true });
}
