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
 * Data: the canonical Gear Pack projection from GearPackCore. The base widget
 * owns the interactive checklist; this panel delegates to it and only reads
 * the shared projection for its badge and PDF export.
 *
 * The panel-head badge states the CANONICAL checklist pair — the same
 * `GearPackCore.gearPackChecklistProgress()` the pack card's badge, its mini
 * preview and the Gear Weight card's `Confirm gear packed (x/y)` button read.
 *
 * Mount: window.mountGearPackFull(slotEl, props)
 *   props: forwarded to the base widget (locale etc.)
 */

// The ONE canonical Gear Pack list and checklist reader. Every item/export
// read in this panel asks GearPackCore for the same planned ∪ owned-closet ∪
// ghost-packed projection — narrowed to the rows the pack list DREW
// (`gearPackDrawnSubjectSet`, published by that list's mount) — so the
// inspector cannot drift from the card: the projection is the list's input,
// and the subject is its contents.
import { _getGearItems, _getPackedState, _packedKeySet, _packedKeyHas, _normGearName, _esc, gearPackChecklistProgress, gearPackDrawnSubjectSet, gearPackPackedExtraRows } from '/js/widgets/GearPackCore.mjs';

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

  // ── Canonical Gear Pack readers ─────────────────────────────────────

  // GearPackCore._getGearItems is the canonical pack projection: the active
  // plan unioned with the owned closet, deduped by normalized name. This
  // panel must not rebuild that cascade from local plan or repository state.
  function _getItems() {
    try {
      var items = _getGearItems();
      if (!Array.isArray(items)) return [];
      // The PACKED rows among the published extras (plan-derived Water Carry /
      // Food Rations / Electrolyte Tabs): plan ∪ closet ∪ ghosts holds none of
      // them — they have no ghost by design — so a packed derived row was
      // counted by this panel's badge yet had no row to render.
      try {
        var extraRows = gearPackPackedExtraRows(items);
        for (var xi = 0; xi < extraRows.length; xi++) items.push(extraRows[xi]);
      } catch (_) {}
      // …then narrowed to the SAME rows the pack list drew. `_getGearItems()` is
      // the plan ∪ the whole owned closet — the pack list's INPUT, not its
      // subject: the auto modes keep only the user's own rows plus the engine's
      // picks, so exporting the projection printed the closet under a page
      // headed "GEAR CHECKLIST" (user report: "I see the same issue when I try
      // to export the trip as PDF … the gear checklist is different than the
      // gear closet"). The list's mount publishes the drawn set; `null` means no
      // pack list has rendered yet, and then the projection stands as before.
      try {
        var drawnSet = gearPackDrawnSubjectSet();
        if (drawnSet) {
          items = items.filter(function (it) {
            return !!(it && drawnSet[_normGearName(it.name || it.item || it._name || '')]);
          });
        }
      } catch (_) {}
      return items;
    } catch (_) {
      return [];
    }
  }

  function _getPacked() {
    try { return _getPackedState() || {}; } catch (_) { return {}; }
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
    var packedKeys = _packedKeySet(packed);
    var total = 0, done = 0;
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!item) continue;
      var name = item.name || item.item || '';
      if (!name) continue;
      total++;
      if (_packedKeyHas(packedKeys, name)) done++;
    }
    return { done: done, total: total };
  }

  // An EMPTY checklist has no fraction to state: the badge falls back to the
  // template's own placeholder instead of a vacant "0/0" (the same rule the
  // pack card's badge, its mini preview and the Gear Weight card follow).
  function _pairText(c) {
    return c.total > 0 ? (c.done + '/' + c.total) : '--/--';
  }

  // `globalT(key, fallback)` does NOT promise the fallback — the shell's resolver
  // hands back the KEY when a locale lacks it, and a truthy key sails past `||`,
  // so a missing entry rendered this panel's aria-label as
  // `widget.gearpack.exportPdfAria`. A key is not a translation.
  function _tGpFull(key, fallback) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
        var v = window.globalT(key);
        if (v && v !== key) return v;
      }
      if (typeof window !== 'undefined' && window.i18nDict) {
        var entry = window.i18nDict[key];
        if (typeof entry === 'string' && entry) return entry;
        if (entry && typeof entry === 'object') {
          var loc = 'en';
          try { loc = (window.localStorage && window.localStorage.getItem('td_locale')) || 'en'; } catch (_) {}
          if (entry[loc]) return entry[loc];
          if (entry.en) return entry.en;
        }
      }
    } catch (_) {}
    return fallback;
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
          '<button type="button" class="gp-export-pdf-btn" data-gp-export-pdf aria-label="' + _esc(_tGpFull('widget.gearpack.exportPdfAria', 'Export this pack list as a PDF')) + '" title="' + _esc(_tGpFull('widget.gearpack.exportPdfAria', 'Export this pack list as a PDF')) + '"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M6 9V4h12v5"></path><rect x="3" y="9" width="18" height="7" rx="2"></rect><path d="M6 16h12v4H6z"></path></svg></button>' +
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
  // the same renderer the composed trip summary pack uses. It consumes the
  // SAME canonical Gear Pack projection as the panel and base widget, never
  // a second plan/closet cascade that could export a different list.
  //
  // It also carries the Pack Load Map (user request 2026-10: "pack load map
  // needs to be exportable to PDF … i.e. when we export the gear summary pdf"):
  // the list says WHAT is packed and the map says WHERE it goes, so `loadMap:
  // true` resolves the map's own payload (its renderer, its stylesheet) and adds
  // it as a second page. `true` rather than a payload so this surface needs no
  // import of the map module, and an empty pack adds no page at all.
  function _readPackGear() {
    var items = _getItems();
    return items.length ? items : [];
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
          opened = window.PrintExport.openGearPdf(gear || [], { loadMap: true });
        }
        if (!opened && typeof window !== 'undefined' && typeof window.print === 'function') {
          try { window.print(); } catch (_) {}
        }
        if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
          try { window.globalShowToast(_tGpFull('widget.gearpack.pdfHint', 'Use the print dialog to save as PDF.').replace(/^🖨️\s*/, ''), 'info'); } catch (_) {}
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
