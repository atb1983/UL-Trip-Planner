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

  function mountGearFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    var draft = props.draft;
    if (!draft && typeof window !== 'undefined' && window.atReadTripDraft) {
      try { draft = window.atReadTripDraft(); } catch (_) {}
    }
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
          var gName = g ? (g.name || 'Item') : 'Item';
          var gWt = (g && g.weight != null) ? (typeof g.weight === 'number' ? g.weight + 'g' : g.weight) : '--';
          html += '<div class="at-insp-gear-item"><span class="nm">' + gName + '</span><span class="wt">' + gWt + '</span></div>';
        }
        gearListEl.innerHTML = html;
        setBind(slotEl, 'at-insp-gear-badge', packed + '/' + gearList.length);
      } else {
        gearListEl.innerHTML = '<div class="at-insp-gear-empty">No gear data loaded</div>';
        setBind(slotEl, 'at-insp-gear-badge', '--/--');
      }
    }
  }

  function unmountGearFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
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
