/**
 * CelestialFullWidget.mjs — Celestial & Sky inspector panel.
 * Extracted from ActiveTripView.mjs AT_INSPECTOR_CELESTIAL_TEMPLATE + hydration.
 *
 * The constellation catalogue, moonlight grade and sun-time resolution live in
 * the shared `CelestialCatalogue` service, so this panel and the compact
 * Celestial & Sky card always render the same catalogue + grading.
 */

import { CelestialCatalogue } from '/js/services/CelestialCatalogue.mjs';

  'use strict';
  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="celestial" id="at-insp-celestial" role="region" aria-labelledby="at-insp-celestial-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">🔭</span>' +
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
      // User request: a dedicated constellation & visibility section —
      // which constellations are up for the trip's month + how well the
      // moonlight lets you see them.
      '<div class="at-insp-celestial-const">' +
        '<div class="at-insp-celestial-const-head">' +
          '<span class="at-insp-celestial-const-title">\uD83D\uDD2D Constellations &amp; Visibility</span>' +
          '<span class="at-insp-celestial-const-grade" data-bind="at-insp-celestial-const-grade">--</span>' +
        '</div>' +
        '<div class="at-insp-celestial-const-list" id="at-insp-celestial-const-list">' +
          '<div class="at-insp-celestial-const-row"><span>' + (((typeof window !== 'undefined' && window.globalT && window.globalT('widget.celestial.loadingConstellations', 'Loading constellations…')) || 'Loading constellations…')) + '</span></div>' +
        '</div>' +
        '<div class="at-insp-celestial-const-note" data-bind="at-insp-celestial-const-note">--</div>' +
      '</div>' +
      '<div class="at-insp-celestial-note" id="at-insp-celestial-note" data-bind="at-insp-celestial-note">' +
        '<strong data-bind="at-insp-celestial-note-title">Best night:</strong>' +
        '<span data-bind="at-insp-celestial-note-body">' + (((typeof window !== 'undefined' && window.globalT && window.globalT('widget.celestial.loadingData', 'Loading celestial data…')) || 'Loading celestial data…')) + '</span>' +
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

    // ── Constellations & visibility (user request) ────────────────
    try {
      var cMonth = new Date(draft.startDate).getMonth();
      var names = CelestialCatalogue.constellationsForMonth(cMonth);
      var illum = (lunar && lunar.illumination != null) ? lunar.illumination : null;
      var grade = CelestialCatalogue.constGrade(illum);
      var rows = '';
      for (var cri = 0; cri < names.length; cri++) {
        var cObj = CelestialCatalogue.constByName(names[cri]);
        rows += '<div class="at-insp-celestial-const-row">'
          + '<span class="ci" aria-hidden="true">' + cObj.icon + '</span>'
          + '<span class="cn">' + cObj.name + '</span>'
          + '<span class="ch">' + cObj.highlight + '</span>'
          + '<span class="cg ' + grade.cls + '">' + grade.label + '</span>'
          + '</div>';
      }
      var listEl = slotEl.querySelector('#at-insp-celestial-const-list');
      if (listEl && typeof listEl.innerHTML !== 'undefined') listEl.innerHTML = rows;
      setBind(slotEl, 'at-insp-celestial-const-grade', grade.label);
      var gradeEl = slotEl.querySelector('[data-bind="at-insp-celestial-const-grade"]');
      if (gradeEl && gradeEl.style) gradeEl.style.color = CelestialCatalogue.constGradeColor(grade.cls);
      setBind(slotEl, 'at-insp-celestial-const-note',
        illum == null
          ? 'Moonlight unknown — check the lunar phase for a viewing grade.'
          : (grade.cls === 'excellent'
            ? 'Dark skies: ideal night for deep-sky targets like the ' + names[0] + ' region.'
            : (grade.cls === 'good'
              ? 'Good contrast — bright stars and the main constellations shine through.'
              : (grade.cls === 'moonlit'
                ? 'Bright moonlight: only the brightest stars remain visible. Focus on the moon itself.'
                : 'Washed-out sky: moonlight hides all but the brightest stars.'))));
    } catch (_) { /* constellation section is best-effort */ }

    var sunTimes = CelestialCatalogue.resolveSunTimes(new Date(draft.startDate));
    setBind(slotEl, 'at-insp-celestial-sunrise', sunTimes.sunrise);
    setBind(slotEl, 'at-insp-celestial-sunset', sunTimes.sunset);
    setBind(slotEl, 'at-insp-celestial-sun-value', sunTimes.sunrise + '\u2013' + sunTimes.sunset);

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
