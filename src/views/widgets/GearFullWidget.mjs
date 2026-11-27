/**
 * GearFullWidget.mjs — Gear Checklist inspector panel.
 * Extracted from ActiveTripView.mjs AT_INSPECTOR_GEAR_TEMPLATE + hydration.
 */

  'use strict';
  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="gear" id="at-insp-gear" role="region" aria-labelledby="at-insp-gear-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\uD83C\uDF92</span>' +
        '<span class="at-insp-panel-title" id="at-insp-gear-title">Gear Checklist</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-gear-badge">--/--</span>' +
      '</div>' +
      '<div class="at-insp-gear-list" id="at-insp-gear-list" data-bind="at-insp-gear-list">' +
        '<div class="at-insp-gear-empty">No gear data loaded</div>' +
      '</div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  // Gear names come from the closet (user/import data), so they are text at
  // this boundary — never markup. The list used to concatenate them straight
  // into innerHTML, which let a gear name like `<img onerror=...>` run.
  function _esc(str) {
    if (typeof str !== 'string') return String(str == null ? '' : str);
    return str.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  /** The CANONICAL checklist pair — `window.gearPackChecklistProgress`
   *  (GearPackCore, published by GearPackWidget), the same read the rail badge,
   *  the AT CTA and the Gear Pack / Gear Weight cards use. `null` when the
   *  bridge is not loaded, so this panel can fall back to its own list rather
   *  than stating a fraction nobody can move. Never a private tally: the
   *  retired count walked `appDataStore.getGearList()` and read an
   *  `item.packed` field the checklist never sets, so the badge could only ever
   *  read "0/N" while the pack was in fact packed. */
  function _checklistPair() {
    try {
      if (typeof window !== 'undefined' && typeof window.gearPackChecklistProgress === 'function') {
        var p = window.gearPackChecklistProgress();
        if (p && p.total !== undefined && p.total !== null) {
          return { packed: Math.max(0, Number(p.packed) || 0), total: Math.max(0, Number(p.total) || 0) };
        }
      }
    } catch (_) {}
    return null;
  }

  /** Re-render the gear checklist from the store without a full mount.
   *  Shared by mount() and the Phase 3 keyed-store subscription callback
   *  (reactive badge system). Only the list container + badge are
   *  touched, so the inspector chrome and any listeners survive. */
  function _renderGearList(slotEl) {
    if (!slotEl) return;
    var gearList = null;
    try {
      if (typeof window !== 'undefined' && window.appDataStore && window.appDataStore.getGearList) {
        gearList = window.appDataStore.getGearList();
      }
    } catch (_) {}
    var gearListEl = slotEl.querySelector('#at-insp-gear-list');
    if (gearListEl) {
      if (gearList && gearList.length > 0) {
        var packed = 0;
        var html = '';
        for (var i = 0; i < gearList.length; i++) {
          var g = gearList[i];
          if (g && g.packed) packed++;
          var gName = _esc(g ? (g.name || 'Item') : 'Item');
          var gWt = _esc((g && g.weight != null) ? (typeof g.weight === 'number' ? g.weight + 'g' : g.weight) : '--');
          html += '<div class="at-insp-gear-item"><span class="nm">' + gName + '</span><span class="wt">' + gWt + '</span></div>';
        }
        gearListEl.innerHTML = html;
        // The badge states the checklist's completion from the one seam; the
        // list keeps its own rows (name + weight) and only supplies the
        // fallback pair when the bridge is absent (a pre-boot page).
        var pair = _checklistPair();
        var badgePacked = pair ? pair.packed : packed;
        var badgeTotal = pair ? pair.total : gearList.length;
        setBind(slotEl, 'at-insp-gear-badge', badgeTotal > 0 ? badgePacked + '/' + badgeTotal : '--/--');
      } else {
        var _gearEmpty = (typeof window !== 'undefined' && window.globalT && window.globalT('widget.gear.noDataLoaded', 'No gear data loaded')) || 'No gear data loaded';
        if (_gearEmpty === 'widget.gear.noDataLoaded') _gearEmpty = 'No gear data loaded';
        gearListEl.innerHTML = '<div class="at-insp-gear-empty">' + _gearEmpty + '</div>';
        setBind(slotEl, 'at-insp-gear-badge', '--/--');
      }
    }
  }

  function mountGearFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    var draft = props.draft;
    if (!draft && typeof window !== 'undefined' && window.atReadTripDraft) {
      try { draft = window.atReadTripDraft(); } catch (_) {}
    }
    _renderGearList(slotEl);

    // ── Phase 3 (reactive badge system): reactive gear checklist ────
    // When gear data changes (closet add/import/delete, optimizer), the
    // store announces 'gear' and we re-render the list in place. Subscribed
    // once per slot; unmount detaches.
    if (typeof window !== 'undefined' && window.appDataStore &&
        typeof window.appDataStore.subscribe === 'function' && !slotEl._storeUnsub) {
      try {
        slotEl._storeUnsub = window.appDataStore.subscribe('gear', function () {
          _renderGearList(slotEl);
        });
      } catch (_) { /* best-effort */ }
    }
  }

  function unmountGearFull(slotEl) {
    if (slotEl) {
      if (slotEl._storeUnsub && typeof slotEl._storeUnsub === 'function') {
        try { slotEl._storeUnsub(); } catch (_) { /* best-effort */ }
        slotEl._storeUnsub = null;
      }
      slotEl.innerHTML = '';
    }
  }

  if (typeof window !== 'undefined') {
    window.GearFullTemplate = TEMPLATE;
    window.mountGearFull = mountGearFull;
    window.unmountGearFull = unmountGearFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('GearFull', {
        mount: mountGearFull,
        unmount: unmountGearFull
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { TEMPLATE, mountGearFull, unmountGearFull };
