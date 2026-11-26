/**
 * CelestialWidget.mjs — active trip Celestial & Sky overview card.
 * =========================================================================
 * Compact version of CelestialFullWidget. Shows lunar phase, sun times,
 * and stargaze rating at a glance.
 *
 * The constellation catalogue, moonlight grade and sun-time resolution live
 * in the shared `CelestialCatalogue` service so this card and the inspector
 * panel can never disagree (see that module's header for the boundary with
 * the Celestial Outlook panel).
 *
 * Mount contract:
 *   window.mountCelestialWidget(slotEl, props) → fills slot.innerHTML
 *   window.unmountCelestialWidget(slotEl) → clears slot
 */

import { CelestialCatalogue } from '/js/services/CelestialCatalogue.mjs';

  'use strict';
  var TEMPLATE =
    window.BaseWidget.container(
      window.BaseWidget.header('🔭', 'Celestial & Sky', null, {
        titleId: 'celestial-title',
        metaHtml: '<span class="w-meta accent" data-bind="ov-celestial-badge">--</span>',
        i18nKey: 'widget.title.celestial'
      }) +
      '<div class="ov-celestial-tiles">' +
        '<div class="ov-tile"><span class="ti" aria-hidden="true">\uD83C\uDF12</span><span class="tk">Lunar</span><span class="tv" data-bind="ov-celestial-lunar">--</span></div>' +
        '<div class="ov-tile"><span class="ti" aria-hidden="true">\u2600\uFE0F</span><span class="tk">Sun</span><span class="tv" data-bind="ov-celestial-sun">--</span></div>' +
        '<div class="ov-tile"><span class="ti" aria-hidden="true">\uD83D\uDD2D</span><span class="tk">Stargaze</span><span class="tv" data-bind="ov-celestial-star">--</span></div>' +
      '</div>' +
      // User request: constellation & visibility summary line — which
      // constellations are up for the trip month + a moonlight grade.
      '<div class="ov-celestial-const" data-bind="ov-celestial-const">' + (((typeof window !== 'undefined' && window.globalT && window.globalT('widget.celestial.loadingConstellations', 'Loading constellations…')) || 'Loading constellations…')) + '</div>' +
      // Mini version (data-widget-state="mini") — compact stat row shown
      // when the widget is collapsed via the ⋯ menu. Hidden by default.
      '<div class="widget-mini-preview celestial-mini">' +
        '<span class="mp-ico" aria-hidden="true">\uD83C\uDF12</span>' +
        '<span class="mp-k">' + (((typeof window !== 'undefined' && window.globalT && window.globalT('widget.celestial.miniLunar', 'Lunar')) || 'Lunar')) + '</span><span class="mp-v" data-bind="ov-mp-celestial-lunar">--</span>' +
        '<span class="mp-sep" aria-hidden="true">·</span>' +
        '<span class="mp-ico" aria-hidden="true">\u2600\uFE0F</span>' +
        '<span class="mp-v" data-bind="ov-mp-celestial-sun">--</span>' +
        '<span class="mp-sep" aria-hidden="true">·</span>' +
        '<span class="mp-ico" aria-hidden="true">\uD83D\uDD2D</span>' +
        '<span class="mp-v" data-bind="ov-mp-celestial-star">--</span>' +
      '</div>' +
      '<button type="button" class="ov-open-link" id="ov-celestial-expand">' + (((typeof window !== 'undefined' && window.globalT && window.globalT('widget.celestial.openDetail', 'Open celestial detail')) || 'Open celestial detail')) + ' <span class="arw" aria-hidden="true">\u2192</span></button>',
      'celestial-widget',
      { labelledBy: 'celestial-title' }
    );

  function setBind(slotEl, key, value) {
    if (value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = value; } catch (_) {}
  }

  function mountCelestialWidget(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    var draft = props.draft;
    if (!draft && typeof window !== 'undefined' && window.atReadTripDraft) {
      try { draft = window.atReadTripDraft(); } catch (_) {}
    }
    if (!draft) return;
    var lunar = null;
    if (typeof window !== 'undefined' && window.atComputeLunarPhase) {
      try { lunar = window.atComputeLunarPhase(draft); } catch (_) {}
    }
    if (lunar) {
      setBind(slotEl, 'ov-celestial-lunar', lunar.phaseName + ' \u00B7 ' + lunar.illumination + '%');
      setBind(slotEl, 'ov-celestial-badge', '\uD83C\uDF12 ' + lunar.phaseName);
      setBind(slotEl, 'ov-mp-celestial-lunar', lunar.phaseName + ' ' + lunar.illumination + '%');
    }
    var startDate = draft.startDate ? new Date(draft.startDate) : null;
    // Real sky data (same sources as the Celestial Outlook panel) when
    // available, else the shared mid-latitude month table.
    var sunTimes = CelestialCatalogue.resolveSunTimes(startDate);
    setBind(slotEl, 'ov-celestial-sun', sunTimes.sunrise + '\u2013' + sunTimes.sunset);
    setBind(slotEl, 'ov-mp-celestial-sun', sunTimes.sunrise + '\u2013' + sunTimes.sunset);
    // Constellations & visibility summary (user request): top constellation
    // for the trip month + moonlight grade — same catalogue + grading as
    // the full panel so the card and inspector never disagree.
    try {
      var names = CelestialCatalogue.constellationsForMonth(startDate ? startDate.getMonth() : null);
      var illum = (lunar && lunar.illumination != null) ? lunar.illumination : null;
      var grade = CelestialCatalogue.constGrade(illum);
      var icon = CelestialCatalogue.constByName(names[0]).icon;
      setBind(slotEl, 'ov-celestial-const', icon + ' ' + names.join(' \u00B7 ') + ' \u2014 ' + grade.label);
      setBind(slotEl, 'ov-mp-celestial-star', (lunar && lunar.phaseName === 'New Moon' ? 'Best \u2605\u2605\u2605' : (lunar && lunar.phaseName === 'Full Moon' ? 'Moonlit' : 'Good')));
    } catch (_) {}
    if (lunar && lunar.phaseName === 'New Moon') {
      setBind(slotEl, 'ov-celestial-star', 'Excellent \u2605\u2605\u2605');
    } else if (lunar && lunar.phaseName === 'Full Moon') {
      setBind(slotEl, 'ov-celestial-star', 'Moonlit \u2605\u2605');
    } else {
      setBind(slotEl, 'ov-celestial-star', 'Good \u2605\u2605\u2606');
    }
    setBind(slotEl, 'ov-mp-celestial-star', (lunar && lunar.phaseName === 'New Moon' ? 'Best \u2605\u2605\u2605' : (lunar && lunar.phaseName === 'Full Moon' ? 'Moonlit' : 'Good')));
    var expand = slotEl.querySelector('#ov-celestial-expand');
    if (expand && !expand.getAttribute('data-wired')) {
      expand.setAttribute('data-wired', '');
      expand.addEventListener('click', function () {
        try { if (typeof window.globalShowPanel === 'function') window.globalShowPanel('celestial'); } catch (_) {}
      });
    }
  }

  function unmountCelestialWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountCelestialWidget = mountCelestialWidget;
    window.unmountCelestialWidget = unmountCelestialWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('Celestial', {
        mount: mountCelestialWidget,
        unmount: unmountCelestialWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountCelestialWidget, unmountCelestialWidget };
