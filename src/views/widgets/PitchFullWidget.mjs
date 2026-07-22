/**
 * PitchFullWidget.mjs — Pitch Guide inspector panel.
 * Extracted from ActiveTripView.mjs AT_INSPECTOR_PITCH_TEMPLATE + hydration.
 */
(function () {
  'use strict';
  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="pitch" id="at-insp-pitch" role="region" aria-labelledby="at-insp-pitch-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\uD83C\uDFD5\uFE0F</span>' +
        '<span class="at-insp-panel-title" id="at-insp-pitch-title">Pitch Guide</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-pitch-badge">Campsite</span>' +
      '</div>' +
      '<div class="at-insp-pitch-hero">' +
        '<div class="at-insp-pitch-ico" aria-hidden="true">\u26F0\uFE0F</div>' +
        '<div class="at-insp-pitch-summary">' +
          '<div class="at-insp-pitch-elev" data-bind="at-insp-pitch-elev">-- m</div>' +
          '<div class="at-insp-pitch-exposure" data-bind="at-insp-pitch-exposure">Wind exposure: --</div>' +
        '</div>' +
      '</div>' +
      '<div class="at-insp-pitch-tips" id="at-insp-pitch-tips">' +
        '<div class="at-insp-pitch-tip">' +
          '<span class="ti" aria-hidden="true">\uD83E\uDDED</span>' +
          '<div class="tb"><div class="tl" data-bind="at-insp-pitch-orient">Tent orientation</div><div class="ts" data-bind="at-insp-pitch-orient-tip">Face door away from prevailing wind. Align narrow profile to gusts.</div></div>' +
        '</div>' +
        '<div class="at-insp-pitch-tip">' +
          '<span class="ti" aria-hidden="true">\uD83C\uDF32</span>' +
          '<div class="tb"><div class="tl" data-bind="at-insp-pitch-shield">Wind shield</div><div class="ts" data-bind="at-insp-pitch-shield-tip">Natural barriers: trees, boulders, or ridge lines. Avoid dead branches overhead.</div></div>' +
        '</div>' +
        '<div class="at-insp-pitch-tip">' +
          '<span class="ti" aria-hidden="true">\uD83E\uDEA8</span>' +
          '<div class="tb"><div class="tl" data-bind="at-insp-pitch-ground">Ground type</div><div class="ts" data-bind="at-insp-pitch-ground-tip">Clear loose rocks. Avoid depressions that pool water. Look for level, soft soil.</div></div>' +
        '</div>' +
        '<div class="at-insp-pitch-tip">' +
          '<span class="ti" aria-hidden="true">\uD83D\uDD29</span>' +
          '<div class="tb"><div class="tl" data-bind="at-insp-pitch-staking">Staking</div><div class="ts" data-bind="at-insp-pitch-staking-tip">Use 6\u20138 stakes in firm ground. Angle stakes 45\u00B0 away from tent for max hold.</div></div>' +
        '</div>' +
      '</div>' +
      '<div class="at-insp-pitch-note" id="at-insp-pitch-note">' +
        '<span>\u2139\uFE0F</span>' +
        '<span>Real terrain analysis + wind cross-reference coming in a future update. Tips above are general best-practice guidance.</span>' +
      '</div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  function mountPitchFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    var draft = props.draft;
    if (!draft && typeof window !== 'undefined' && window.atReadTripDraft) {
      try { draft = window.atReadTripDraft(); } catch (_) {}
    }
    if (!draft) return;

    var elevation = draft.elevation || draft.campElevation || '--';
    var exposure = draft.windExposure || (draft.intensity === 'high' ? 'High' : 'Moderate');
    setBind(slotEl, 'at-insp-pitch-elev', typeof elevation === 'number' ? elevation + ' m' : elevation);
    setBind(slotEl, 'at-insp-pitch-exposure', 'Wind exposure: ' + exposure);
    setBind(slotEl, 'at-insp-pitch-badge', 'Campsite');
  }

  function unmountPitchFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.PitchFullTemplate = TEMPLATE;
    window.mountPitchFull = mountPitchFull;
    window.unmountPitchFull = unmountPitchFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('PitchFull', {
        mount: mountPitchFull,
        unmount: unmountPitchFull
      });
    }
  }
})();
