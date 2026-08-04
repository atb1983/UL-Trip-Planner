/**
 * CelestialFullWidget.mjs — Celestial & Sky inspector panel.
 * Extracted from ActiveTripView.mjs AT_INSPECTOR_CELESTIAL_TEMPLATE + hydration.
 */

  'use strict';
  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="celestial" id="at-insp-celestial" role="region" aria-labelledby="at-insp-celestial-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\uD83D\uDD2D</span>' +
        '<span class="at-insp-panel-title" id="at-insp-celestial-title">Celestial &amp; Sky</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-celestial-badge">--</span>' +
      '</div>' +
      '<div class="at-insp-celestial-tiles" id="at-insp-celestial-tiles">' +
        '<div class="ov-tile" role="button" tabindex="0" id="at-insp-celestial-lunar-tile">' +
          '<span class="ti" aria-hidden="true">\uD83C\uDF12</span>' +
          '<span class="tk" data-bind="at-insp-celestial-lunar-label">Lunar</span>' +
          '<span class="tv" data-bind="at-insp-celestial-lunar-value">--</span>' +
        '</div>' +
        '<div class="ov-tile" role="button" tabindex="0" id="at-insp-celestial-sun-tile">' +
          '<span class="ti" aria-hidden="true">\u2600\uFE0F</span>' +
          '<span class="tk" data-bind="at-insp-celestial-sun-label">Sun</span>' +
          '<span class="tv" data-bind="at-insp-celestial-sun-value">--</span>' +
        '</div>' +
        '<div class="ov-tile" role="button" tabindex="0" id="at-insp-celestial-star-tile">' +
          '<span class="ti" aria-hidden="true">\uD83D\uDD2D</span>' +
          '<span class="tk" data-bind="at-insp-celestial-star-label">Celestial</span>' +
          '<span class="tv" data-bind="at-insp-celestial-star-value">Stargaze --</span>' +
        '</div>' +
      '</div>' +
      '<div class="at-insp-celestial-times" id="at-insp-celestial-times">' +
        '<div class="at-insp-celestial-timecell"><div class="k">Sunrise</div><div class="v" data-bind="at-insp-celestial-sunrise">--</div></div>' +
        '<div class="at-insp-celestial-timecell"><div class="k">Sunset</div><div class="v" data-bind="at-insp-celestial-sunset">--</div></div>' +
      '</div>' +
      '<div class="at-insp-celestial-note" id="at-insp-celestial-note" data-bind="at-insp-celestial-note">' +
        '<strong data-bind="at-insp-celestial-note-title">Best night:</strong>' +
        '<span data-bind="at-insp-celestial-note-body">Loading celestial data\u2026</span>' +
      '</div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  function mountCelestialFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    var draft = props.draft;
    if (!draft && typeof window !== 'undefined' && window.atReadTripDraft) {
      try { draft = window.atReadTripDraft(); } catch (_) {}
    }
    if (!draft || !draft.startDate) return;

    var lunar = null;
    if (typeof window !== 'undefined' && window.atComputeLunarPhase) {
      try { lunar = window.atComputeLunarPhase(draft); } catch (_) {}
    }
    if (lunar) {
      setBind(slotEl, 'at-insp-celestial-lunar-value', lunar.phaseName + ' \u00B7 ' + lunar.illumination + '%');
      setBind(slotEl, 'at-insp-celestial-badge', '\uD83C\uDF12 ' + lunar.phaseName);
    }

    var m = new Date(draft.startDate).getMonth();
    var sunrise = '06:00', sunset = '19:30';
    if (m === 11 || m === 0 || m === 1) { sunrise = '07:30'; sunset = '16:45'; }
    else if (m === 10 || m === 2) { sunrise = '06:45'; sunset = '17:30'; }
    else if (m === 4 || m === 8) { sunrise = '06:00'; sunset = '19:30'; }
    else if (m === 5 || m === 6 || m === 7) { sunrise = '05:30'; sunset = '19:30'; }
    setBind(slotEl, 'at-insp-celestial-sunrise', sunrise);
    setBind(slotEl, 'at-insp-celestial-sunset', sunset);
    setBind(slotEl, 'at-insp-celestial-sun-value', sunrise + '\u2013' + sunset);

    if (lunar) {
      if (lunar.phaseName === 'New Moon') {
        setBind(slotEl, 'at-insp-celestial-star-value', 'Stargaze tonight');
        setBind(slotEl, 'at-insp-celestial-note-title', 'Perfect night:');
        setBind(slotEl, 'at-insp-celestial-note-body', 'New moon means the darkest skies for stargazing. Best viewing after midnight.');
      } else if (lunar.phaseName === 'Full Moon') {
        setBind(slotEl, 'at-insp-celestial-star-value', 'Moonlit hike');
        setBind(slotEl, 'at-insp-celestial-note-title', 'Moonlit hiking:');
        var peakDay = new Date(draft.startDate).getDate() + 1;
        setBind(slotEl, 'at-insp-celestial-note-body', 'Full moon provides natural light for night hiking. Peak: ' + peakDay + 'th.');
      } else {
        setBind(slotEl, 'at-insp-celestial-star-value', 'Stargaze soon');
        setBind(slotEl, 'at-insp-celestial-note-title', 'Best night:');
        setBind(slotEl, 'at-insp-celestial-note-body', 'Waning/waning crescent nights offer dark skies. Check lunar phase before heading out.');
      }
    }
  }

  function unmountCelestialFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.CelestialFullTemplate = TEMPLATE;
    window.mountCelestialFull = mountCelestialFull;
    window.unmountCelestialFull = unmountCelestialFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('CelestialFull', {
        mount: mountCelestialFull,
        unmount: unmountCelestialFull
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { TEMPLATE, mountCelestialFull, unmountCelestialFull };
