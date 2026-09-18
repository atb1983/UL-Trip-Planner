/**
 * src/shell/chrome/CommandPalette.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Global search / command palette (PR-TF.25) — a keyboard-invokable
 * "⌘/Ctrl+K" palette to jump to panels, recent trips, and quick actions by
 * name without reaching for the rail or menus.
 *
 * Design:
 *   - Opens on ⌘K / Ctrl+K (document-level listener, self-mounted idempotent).
 *   - Searchable overlay listing three groups:
 *       • ⚡ Actions (new trip, preferences, view active trip)
 *       • 🧭 Panels (opened via the canonical `globalShowPanel` seam)
 *       • 📜 Recent trips (from `window.journalRepo`, the same accessor
 *         GlobalPdf and History use; jump → opens the trip-history panel)
 *   - Arrow keys move the active row, Enter executes, Esc closes, Home/End
 *     jump the list. The input is autofocused; typing filters results.
 *   - a11y: role="dialog" aria-modal, escaped user content, `aria-selected`
 *     on the active row, and the input cleared on open/close.
 *
 * Integration: inlined into the shell module block (index-shell.html, in the
 * chrome stack) and wires itself at load. The whole module is an IIFE — no
 * top-level names leak into the shared module scope (AGENTS.md §4.1; two
 * inlined modules declaring the same top-level helper, e.g. `_esc`, would be
 * a module redeclaration error). It reuses the sanctioned `globalShowPanel`
 * seam and the `window.globalT` i18n bridge (§5.5).
 *
 * Tests: src/shell/chrome/CommandPalette.tests.js
 */

(function () {
  'use strict';

// ── i18n (same globalT bridge as the footer chrome; EN fallback) ─────────
function _cmdT(key, fallback) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      const v = window.globalT(key);
      if (v && v !== key) return v;
    }
  } catch (_) { /* best-effort */ }
  return fallback;
}

// ── Search index ─────────────────────────────────────────────────────────
// Curated set of panelIds `globalShowPanel` can resolve (incl. the FullWidget
// bridge + aliases). Label/i18n resolve through _cmdT at render time.
const CMD_PANELS = [
  { id: 'journal',   icon: '📓', k: 'shell.cmd.panel.journal',   fallback: 'Journal' },
  { id: 'map',       icon: '🗺️', k: 'shell.cmd.panel.map',       fallback: 'Map & Route' },
  { id: 'briefing',  icon: '🧭', k: 'shell.cmd.panel.briefing',  fallback: 'Briefing' },
  { id: 'summary',   icon: '📊', k: 'shell.cmd.panel.summary',   fallback: 'Summary' },
  { id: 'weather',   icon: '🌤️', k: 'shell.cmd.panel.weather',   fallback: 'Weather' },
  { id: 'gear-closet', icon: '🎒', k: 'shell.cmd.panel.gear',     fallback: 'Gear Closet' },
  { id: 'gear-optimizer', icon: '🧠', k: 'shell.cmd.panel.optimizer', fallback: 'Gear Optimizer' },
  { id: 'history',   icon: '📜', k: 'shell.cmd.panel.history',   fallback: 'Trip History' },
  { id: 'favourites', icon: '⭐', k: 'shell.cmd.panel.favs',      fallback: 'Favourites' },
  { id: 'crew',      icon: '👥', k: 'shell.cmd.panel.crew',      fallback: 'Crew' },
  { id: 'profile',   icon: '👤', k: 'shell.cmd.panel.profile',   fallback: 'Profile' },
  { id: 'preferences', icon: '⚙️', k: 'shell.cmd.panel.prefs',    fallback: 'Preferences' },
  { id: 'celestial', icon: '🌙', k: 'shell.cmd.panel.celestial', fallback: 'Sky & Celestial' },
  { id: 'nearby-trails', icon: '📍', k: 'shell.cmd.panel.nearby-trails', fallback: 'Nearby Trails POIs' },
  { id: 'saved-routes', icon: '🚏', k: 'shell.cmd.panel.routes',  fallback: 'Saved Routes' },
];

const CMD_ACTIONS = [
  { id: 'new-trip', icon: '➕', k: 'shell.cmd.action.newTrip', fallback: 'New trip', run() { try {
    const go = () => { if (window.globalShellMode && typeof window.globalShellMode.set === 'function') window.globalShellMode.set('designing'); };
    if (typeof window.globalConfirmTripCreation === 'function') window.globalConfirmTripCreation(go); else go();
  } catch (_) {} } },
  { id: 'prefs', icon: '⚙️', k: 'shell.cmd.action.prefs', fallback: 'Preferences', run() { try { if (typeof window.globalOpenPreferencesModal === 'function') window.globalOpenPreferencesModal(); } catch (_) {} } },
  { id: 'active-trip', icon: '🏔️', k: 'shell.cmd.action.activeTrip', fallback: 'Active trip', run() { try { if (window.globalShellMode && typeof window.globalShellMode.set === 'function') window.globalShellMode.set('deployed'); } catch (_) {} } },
];

function _recentTrips() {
  const out = [];
  try {
    const repo = (typeof window !== 'undefined' && window.journalRepo) ? window.journalRepo : null;
    const logs = (repo && typeof repo.getAll === 'function') ? repo.getAll() : [];
    for (let i = 0; i < Math.min(logs.length, 6); i++) {
      const log = logs[i] || {};
      const mp = log.missionParams || {};
      const title = log.title || mp.locationLabel || mp.origin || mp.destination;
      if (title) out.push({ id: 'trip-' + i, icon: '📜', title: String(title), sub: (mp.activity ? String(mp.activity) : ''), tripIndex: i });
    }
  } catch (_) { /* repo read failure — degrade to actions+panels only */ }
  return out;
}

// ── Overlay state ────────────────────────────────────────────────────────
let _paletteOpen = false;
let _paletteEl = null;
let _paletteInput = null;
let _paletteResults = [];
let _paletteItems = [];   // the matching items for the active query
let _paletteActive = 0;

function _esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// Build the searchable items for the current query.
function _refineItems(query) {
  const q = (query || '').trim().toLowerCase();
  const panels = CMD_PANELS.map((p) => ({ kind: 'panel', id: p.id, icon: p.icon, label: _cmdT(p.k, p.fallback), sub: 'panel', run: p.id }));
  const actions = CMD_ACTIONS.map((a) => ({ kind: 'action', id: a.id, icon: a.icon, label: _cmdT(a.k, a.fallback), sub: 'action', run: a.run }));
  const trips = _recentTrips().map((t) => ({ kind: 'trip', id: t.id, icon: t.icon, label: t.title, sub: t.sub || 'trip', run: t.id }));
  const all = panels.concat(actions, trips);
  _paletteItems = q ? all.filter((it) => (it.label.toLowerCase().indexOf(q) !== -1) || (it.sub && it.sub.toLowerCase().indexOf(q) !== -1)) : all;
  _paletteActive = 0;
}

function _executeItem(it) {
  if (!it) { _closePalette(); return; }
  try {
    if (it.kind === 'panel') {
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel(it.run);
    } else if (it.kind === 'action') {
      it.run();
    } else if (it.kind === 'trip') {
      // Jump to the trip-history panel (deep-view of a specific log is a
      // natural follow-up; this keeps the palette conservative).
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('history');
    }
  } catch (_) { /* action failure must never break the palette */ }
  _closePalette();
}

function _renderResults() {
  const list = _paletteEl && _paletteEl.querySelector('.cmd-palette-list');
  if (!list) return;
  if (!_paletteItems.length) {
    list.innerHTML = '<div class="cmd-palette-empty">' + _esc(_cmdT('shell.cmd.noResults', 'No results')) + '</div>';
    _paletteResults = [];
    return;
  }
  let html = '';
  for (let i = 0; i < _paletteItems.length; i++) {
    const it = _paletteItems[i];
    const group = it.kind === 'action' ? '⚡' : it.kind === 'trip' ? '📜' : '🧭';
    html += '<div class="cmd-palette-row' + (i === _paletteActive ? ' is-active' : '') + '" data-idx="' + i + '" role="option" aria-selected="' + (i === _paletteActive) + '">'
      + '<span class="cmd-palette-ico" aria-hidden="true">' + _esc(it.icon) + '</span>'
      + '<span class="cmd-palette-label">' + _esc(it.label) + '</span>'
      + (it.sub && it.kind !== 'panel' ? '<span class="cmd-palette-sub">' + _esc(group) + ' ' + _esc(it.sub) + '</span>' : '<span class="cmd-palette-sub">' + _esc(group) + '</span>')
      + '</div>';
  }
  list.innerHTML = html;
  _paletteResults = list.querySelectorAll('.cmd-palette-row');
  for (let i = 0; i < _paletteResults.length; i++) {
    (function (row, idx) {
      row.addEventListener('click', function () { _paletteActive = idx; _executeItem(_paletteItems[idx]); });
      row.addEventListener('mousemove', function () { if (_paletteActive !== idx) { _paletteActive = idx; _renderResults(); } });
    })(_paletteResults[i], i);
  }
  _scrollActiveIntoView();
}

function _scrollActiveIntoView() {
  if (_paletteResults && _paletteResults[_paletteActive] && _paletteResults[_paletteActive].scrollIntoView) {
    try { _paletteResults[_paletteActive].scrollIntoView({ block: 'nearest' }); } catch (_) {}
  }
}

function _closePalette() {
  if (!_paletteEl) return;
  _paletteOpen = false;
  if (_paletteEl.parentNode) _paletteEl.parentNode.removeChild(_paletteEl);
  _paletteEl = null; _paletteInput = null; _paletteResults = []; _paletteItems = []; _paletteActive = 0;
}

function _onInputKeydown(ev) {
  if (!_paletteItems.length) return;
  const k = ev.key;
  if (k === 'ArrowDown') { ev.preventDefault(); _paletteActive = (_paletteActive + 1) % _paletteItems.length; _renderResults(); }
  else if (k === 'ArrowUp') { ev.preventDefault(); _paletteActive = (_paletteActive - 1 + _paletteItems.length) % _paletteItems.length; _renderResults(); }
  else if (k === 'Home') { ev.preventDefault(); _paletteActive = 0; _renderResults(); }
  else if (k === 'End') { ev.preventDefault(); _paletteActive = _paletteItems.length - 1; _renderResults(); }
  else if (k === 'Enter') { ev.preventDefault(); if (_paletteItems[_paletteActive]) _executeItem(_paletteItems[_paletteActive]); }
  else if (k === 'Escape') { ev.preventDefault(); _closePalette(); }
}

function _buildOverlay() {
  if (_paletteEl) return _paletteEl;
  const el = document.createElement('div');
  el.className = 'cmd-palette-overlay';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', _esc(_cmdT('shell.cmd.title', 'Command palette')));
  el.innerHTML =
    '<div class="cmd-palette">'
    + '<div class="cmd-palette-inputwrap"><span class="cmd-palette-search-ico" aria-hidden="true">🔎</span>'
    + '<input class="cmd-palette-input" type="search" placeholder="' + _esc(_cmdT('shell.cmd.placeholder', 'Search trips, panels, actions…')) + '" aria-label="' + _esc(_cmdT('shell.cmd.searchLabel', 'Search')) + '" autocomplete="off" role="combobox" aria-expanded="true" aria-controls="cmd-palette-listbox">'
    + '<span class="cmd-palette-esc">ESC</span>'
    + '</div>'
    + '<div class="cmd-palette-list" id="cmd-palette-listbox" role="listbox"></div>'
    + '</div>';
  document.body.appendChild(el);
  _paletteEl = el;
  _paletteInput = el.querySelector('.cmd-palette-input');
  _paletteInput.addEventListener('input', function () { _refineItems(_paletteInput.value); _renderResults(); });
  _paletteInput.addEventListener('keydown', _onInputKeydown);
  // Click on the dark backdrop closes.
  el.addEventListener('click', function (ev) { if (ev.target === el) _closePalette(); });
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') { ev.stopPropagation(); _closePalette(); } }, { once: true });
  return el;
}

function globalOpenCommandPalette() {
  if (_paletteOpen) { if (_paletteInput) _paletteInput.focus(); return; }
  if (typeof document === 'undefined') return;
  _paletteOpen = true;
  const el = _buildOverlay();
  _refineItems('');
  _renderResults();
  if (_paletteInput) {
    setTimeout(function () { try { _paletteInput.focus(); } catch (_) {} }, 10);
  }
  return true;
}

// ── Self-mount: ⌘K / Ctrl+K opens the palette ────────────────────────────
let _cmdWired = false;
function globalInitCommandPalette() {
  if (_cmdWired || typeof document === 'undefined') return true;
  _cmdWired = true;
  document.addEventListener('keydown', function (ev) {
    if (!ev || (!ev.metaKey && !ev.ctrlKey)) return;
    if ((ev.key || '').toLowerCase() !== 'k') return;
    const t = ev.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    ev.preventDefault();
    ev.stopPropagation();
    globalOpenCommandPalette();
  });
  return true;
}

// Expose for tests (module-scope in the shell block; CommonJS for Node).
if (typeof window !== 'undefined') {
  // No window.* pollution — see header note.
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    globalOpenCommandPalette,
    globalInitCommandPalette,
    _refineItems,
    _paletteItems: () => _paletteItems,
    _esc,
  };
}

// Wire at module load (shell module block executes after the doc parses).
globalInitCommandPalette();

})();