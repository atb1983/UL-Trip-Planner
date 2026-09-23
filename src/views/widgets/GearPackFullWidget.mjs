/**
 * GearPackFullWidget.mjs — inspector full version of the Gear Pack widget.
 * =========================================================================
 *
 * Full inspector panel for the weather-driven gear pack (GearPackWidget).
 * Reuses the base widget's mount for the complete interactive checklist
 * (weather context, forecast pills, progress bar, MUST/AUTO badges, pack
 * toggles, pack-all, Open Gear Closet link) presented inside the standard
 * `at-insp-panel` chrome. The base widget's nested `.at-card` chrome is
 * visually neutralized within the panel so the content reads as one
 * continuous surface; the panel head carries the title + packed badge.
 *
 * Data cascade (identical to the base widget):
 *   1. window.lastApiResult.totalList — trip-specific gear with packed state
 *   2. window.__tdWeatherService — live weather for forecast pills
 *   3. Trip draft (td_shell_designer_draft) — temp/conditions for MUST/AUTO
 *   4. window.GearRepository.getAll() — fallback gear list
 *
 * The panel-head badge states the CANONICAL checklist pair — the same
 * `GearPackCore.gearPackChecklistProgress()` the pack card's badge, its mini
 * preview and the Gear Weight card's `Confirm gear packed (x/y)` button read.
 *
 * Mount: window.mountGearPackFull(slotEl, props)
 *   props: forwarded to the base widget (locale etc.)
 */

// The ONE checklist pair (the checklist's own entries ∪ the plan ∪ ghost-packed
// rows) — never this panel's item list, which is the plan's list and the closet
// fallback. Counting that privately made the badge a second tally.
import { gearPackChecklistProgress } from '/js/widgets/GearPackCore.mjs';

  'use strict';

  var _bodyEl = null;
  var _badgeObserver = null; // MutationObserver keeping the panel badge in sync

  // ── i18n helpers (mirrors SupportFull/SupportWidget) ─────────────────

  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    var dict = window.i18nDict;
    return rootHtml.replace(
      /<([a-zA-Z][a-zA-Z0-9]*)([^>]*?)data-i18n=\"([^\"]+)\"([^>]*)>([\s\S]*?)<\/\1>/gi,
      function (_m, tag, b, key, a, inner) {
        var value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
        return '<' + tag + b + a + '>' + value + '</' + tag + '>';
      }
    );
  }

  function detectLocale() {
    if (typeof window === 'undefined') return 'en';
    try {
      var s = window.localStorage && window.localStorage.getItem('td_locale');
      if (s === 'en' || s === 'es') return s;
    } catch (_) {}
    if (typeof navigator !== 'undefined' && navigator && navigator.language) {
      var l = String(navigator.language).slice(0, 2).toLowerCase();
      if (l === 'en' || l === 'es') return l;
    }
    return 'en';
  }

  // ── Data helpers (mirrors the base widget's small accessors) ─────────

  function _getItems() {
    if (typeof window === 'undefined') return [];
    try {
      if (window.lastApiResult && Array.isArray(window.lastApiResult.totalList)) {
        return window.lastApiResult.totalList.slice();
      }
    } catch (_) {}
    try {
      if (window.GearRepository && typeof window.GearRepository.getAll === 'function') {
        var all = window.GearRepository.getAll();
        if (Array.isArray(all) && all.length > 0) return all;
      }
    } catch (_) {}
    return [];
  }

  function _getPacked() {
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_gear_checklist');
      if (raw !== null && raw !== undefined) {
        var packedLive = JSON.parse(raw);
        // Heal legacy ARRAY-shaped checklists (old toggle stringified a raw
        // array; JSON.stringify drops string-keyed props). Normalize to
        // {name:true} so renders + toggles behave; next toggle writes an object.
        if (Array.isArray(packedLive)) {
          var packedLiveMap = {};
          for (var pli = 0; pli < packedLive.length; pli++) {
            if (packedLive[pli]) packedLiveMap[packedLive[pli]] = true;
          }
          return packedLiveMap;
        }
        if (packedLive && typeof packedLive === 'object') return packedLive;
      }
    } catch (_) {}
    try {
      if (window.lastApiResult && typeof window.lastApiResult.getPackedItems === 'function') {
        var packedFnResult = window.lastApiResult.getPackedItems();
        if (packedFnResult && typeof packedFnResult === 'object') return packedFnResult;
      }
    } catch (_) {}
    try {
      if (window.lastApiResult && window.lastApiResult.packedItems) {
        var packedList = window.lastApiResult.packedItems;
        if (Array.isArray(packedList)) {
          var packedLookup = {};
          for (var pki = 0; pki < packedList.length; pki++) {
            if (packedList[pki]) packedLookup[packedList[pki]] = true;
          }
          return packedLookup;
        }
        if (packedList && typeof packedList === 'object') return packedList;
      }
    } catch (_) {}
    return {};
  }

  // The panel-head badge's pair. `gearPackChecklistProgress()` is the only
  // answer to "how packed is this pack" — see the header comment. On the
  // Active Trip, where `window.lastApiResult` is nulled, the retired local
  // count read the CLOSET (`_getItems()`'s fallback) and reported a fraction
  // no action on the panel could move. The local list walk stays as a
  // fail-soft fallback for a harness that loads this file without GearPackCore
  // (the import is stripped there), never as a second opinion beside the seam.
  function _countPacked() {
    try {
      if (typeof gearPackChecklistProgress === 'function') {
        var pair = gearPackChecklistProgress();
        if (pair && pair.total !== undefined && pair.total !== null) {
          return {
            done: Math.max(0, Number(pair.packed) || 0),
            total: Math.max(0, Number(pair.total) || 0)
          };
        }
      }
    } catch (_) {}
    var items = _getItems();
    var packed = _getPacked();
    var total = 0, done = 0;
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!item) continue;
      var name = item.name || item.item || '';
      if (!name) continue;
      total++;
      if (packed[name] === true) done++;
    }
    return { done: done, total: total };
  }

  // An EMPTY checklist has no fraction to state: the badge falls back to the
  // template's own placeholder instead of a vacant "0/0" (the same rule the
  // pack card's badge, its mini preview and the Gear Weight card follow).
  function _pairText(c) {
    return c.total > 0 ? (c.done + '/' + c.total) : '--/--';
  }

  // ── Mount ────────────────────────────────────────────────────────────

  function mountGearPackFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};

    var html =
      '<div class="at-insp-panel" data-panel-name="gearPack" id="at-insp-gear-pack" role="region" aria-labelledby="at-insp-gear-pack-title">' +
        '<div class="at-insp-panel-head">' +
          '<span class="at-insp-panel-icon" aria-hidden="true">🎒</span>' +
          '<span class="at-insp-panel-title" id="at-insp-gear-pack-title" data-i18n="widget.title.gearPack">Gear Pack</span>' +
          '<span class="at-insp-panel-badge" data-bind="at-insp-gear-pack-badge">--/--</span>' +
          '<button type="button" class="gp-export-pdf-btn" data-gp-export-pdf aria-label="Export Gear Pack as PDF" title="Export Gear Pack as PDF">🖨️</button>' +
        '</div>' +
        '<div class="at-insp-gear-pack-body" id="at-insp-gear-pack-body"></div>' +
      '</div>';

    slotEl.innerHTML = applyI18n(html, props.locale || detectLocale());
    _bodyEl = slotEl.querySelector('#at-insp-gear-pack-body');

    var badge = slotEl.querySelector('[data-bind="at-insp-gear-pack-badge"]');
    if (badge) badge.textContent = _pairText(_countPacked());
    _wirePdfExport(slotEl);

    if (_bodyEl && typeof window.mountGearPackWidget === 'function') {
      window.mountGearPackWidget(_bodyEl, props);
      // The base widget re-renders _bodyEl on every pack toggle, but the
      // panel-head badge lives outside it — keep the badge in sync.
      _wireBadgeSync(slotEl);
    } else if (_bodyEl) {
      _bodyEl.innerHTML = applyI18n('<div class="at-insp-gear-empty" data-i18n="widget.gearPackFull.empty">Gear data unavailable</div>', props.locale || detectLocale());
    }
  }

  // Export PDF (user request 2026-09): the gear pack plugin's own export —
  // ONE page through the shared PrintExport.buildGearPageHtml/openGearPdf,
  // the same renderer the composed trip summary pack uses. Reads the same
  // packed gear list the base widget renders (trip totalList first, then
  // the closet fallback) so the PDF always matches what the user sees.
  function _readPackGear() {
    try {
      if (typeof window !== 'undefined' && window.lastApiResult && Array.isArray(window.lastApiResult.totalList) && window.lastApiResult.totalList.length) {
        return window.lastApiResult.totalList;
      }
      if (typeof window !== 'undefined' && window.GearRepository && typeof window.GearRepository.getAll === 'function') {
        var all = window.GearRepository.getAll();
        if (Array.isArray(all)) return all;
      }
    } catch (_) {}
    return null;
  }

  function _wirePdfExport(slotEl) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var btn = slotEl.querySelector('[data-gp-export-pdf]');
    if (!btn || typeof btn.addEventListener !== 'function') return;
    btn.addEventListener('click', function (ev) {
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      try {
        var gear = _readPackGear();
        var opened = false;
        if (typeof window !== 'undefined' && window.PrintExport && typeof window.PrintExport.openGearPdf === 'function') {
          opened = window.PrintExport.openGearPdf(gear || []);
        }
        if (!opened && typeof window !== 'undefined' && typeof window.print === 'function') {
          try { window.print(); } catch (_) {}
        }
        if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
          try { window.globalShowToast('🖨️ Use the print dialog to save as PDF.', 'info'); } catch (_) {}
        }
      } catch (_) { /* cosmetic */ }
    });
  }

  // Watch _bodyEl for base-widget re-renders and refresh the packed badge.
  function _wireBadgeSync(slotEl) {
    if (!_bodyEl || typeof MutationObserver === 'undefined') return;
    var badge = slotEl.querySelector('[data-bind="at-insp-gear-pack-badge"]');
    if (!badge) return;
    try {
      // Drop any observer from a previous mount before wiring a new one.
      if (_badgeObserver) { _badgeObserver.disconnect(); _badgeObserver = null; }
      var obs = new MutationObserver(function () {
        if (badge) badge.textContent = _pairText(_countPacked());
      });
      obs.observe(_bodyEl, { childList: true, subtree: true, characterData: true });
      // Keep a ref so unmount can disconnect it (module-scoped, no window pollution).
      _badgeObserver = obs;
    } catch (_) {}
  }

  function unmountGearPackFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
    _bodyEl = null;
    try {
      if (_badgeObserver) { _badgeObserver.disconnect(); _badgeObserver = null; }
    } catch (_) {}
  }

  // ── Neutralize the base widget's nested card chrome inside the panel ──
  if (typeof document !== 'undefined' && !document.getElementById('gp-full-styles')) {
    var style = document.createElement('style');
    style.id = 'gp-full-styles';
    style.textContent =
      '.at-insp-gear-pack-body .at-card {' +
        'background: transparent; border: none; padding: 0; box-shadow: none;' +
        'backdrop-filter: none; -webkit-backdrop-filter: none;' +
      '} ' +
      '.at-insp-gear-pack-body .at-card:hover {' +
        'transform: none; border-color: transparent; box-shadow: none;' +
      '} ' +
      '.at-insp-gear-pack-body .gp-main-header { display: none; } ' +
      '.at-insp-gear-pack-body .gp-pin-row { margin-top: 4px; } ' +
      '.at-insp-gear-empty { text-align:center; padding:20px; font-size:12px; color:var(--text-tertiary,#64748b); }';
    document.head.appendChild(style);
  }

  if (typeof window !== 'undefined') {
    window.mountGearPackFull = mountGearPackFull;
    window.unmountGearPackFull = unmountGearPackFull;
    // Shared gear-list reader (user request): other surfaces, such as the
    // active trip composed PDF export, can reuse the SAME packed-gear
    // resolution the gear pack widget uses instead of duplicating it.
    window._gpReadPackGear = _readPackGear;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('GearPackFull', { mount: mountGearPackFull, unmount: unmountGearPackFull });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountGearPackFull, unmountGearPackFull };
