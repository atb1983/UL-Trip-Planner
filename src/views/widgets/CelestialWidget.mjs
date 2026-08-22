/**
 * CelestialWidget.mjs — active trip Celestial & Sky overview card.
 * =========================================================================
 * Compact version of CelestialFullWidget. Shows lunar phase, sun times,
 * and stargaze rating at a glance.
 *
 * Mount contract:
 *   window.mountCelestialWidget(slotEl, props) → fills slot.innerHTML
 *   window.unmountCelestialWidget(slotEl) → clears slot
 */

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
      '<div class="ov-celestial-const" data-bind="ov-celestial-const">Loading constellations\u2026</div>' +
      // Mini version (data-widget-state="mini") — compact stat row shown
      // when the widget is collapsed via the ⋯ menu. Hidden by default.
      '<div class="widget-mini-preview celestial-mini">' +
        '<span class="mp-ico" aria-hidden="true">\uD83C\uDF12</span>' +
        '<span class="mp-k">Lunar</span><span class="mp-v" data-bind="ov-mp-celestial-lunar">--</span>' +
        '<span class="mp-sep" aria-hidden="true">·</span>' +
        '<span class="mp-ico" aria-hidden="true">\u2600\uFE0F</span>' +
        '<span class="mp-v" data-bind="ov-mp-celestial-sun">--</span>' +
        '<span class="mp-sep" aria-hidden="true">·</span>' +
        '<span class="mp-ico" aria-hidden="true">\uD83D\uDD2D</span>' +
        '<span class="mp-v" data-bind="ov-mp-celestial-star">--</span>' +
      '</div>' +
      '<button type="button" class="ov-open-link" id="ov-celestial-expand">Open celestial detail <span class="arw" aria-hidden="true">\u2192</span></button>',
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
    var m = draft.startDate ? new Date(draft.startDate).getMonth() : 6;
    var sunrise = '06:00', sunset = '19:30';
    if (m === 11 || m === 0 || m === 1) { sunrise = '07:30'; sunset = '16:45'; }
    else if (m === 10 || m === 2) { sunrise = '06:45'; sunset = '17:30'; }
    else if (m === 4 || m === 8) { sunrise = '06:00'; sunset = '19:30'; }
    else if (m === 5 || m === 6 || m === 7) { sunrise = '05:30'; sunset = '19:30'; }
    setBind(slotEl, 'ov-celestial-sun', sunrise + '\u2013' + sunset);
    setBind(slotEl, 'ov-mp-celestial-sun', sunrise + '\u2013' + sunset);
    // Constellations & visibility summary (user request): top constellation
    // for the trip month + moonlight grade — same catalogue + grading as
    // the full panel so the card and inspector never disagree.
    try {
      var names = CONSTELLATIONS_BY_MONTH[m] || CONSTELLATIONS_BY_MONTH[5];
      var illum = (lunar && lunar.illumination != null) ? lunar.illumination : null;
      var grade = _constGrade(illum);
      var icon = _constByName(names[0]).icon;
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

  // ── Constellation catalogue (shared with CelestialFullWidget) ─────
  // Month (0-based) → constellation names up that night (northern mid-lat).
  var CONSTELLATIONS_BY_MONTH = [
    ['Orion', 'Gemini', 'Taurus', 'Canis Major'],          // Jan
    ['Orion', 'Auriga', 'Gemini', 'Canis Major'],          // Feb
    ['Gemini', 'Leo', 'Auriga', 'Canis Major'],            // Mar
    ['Leo', 'Virgo', 'Ursa Major', 'Bo\u00F6tes'],          // Apr
    ['Virgo', 'Bo\u00F6tes', 'Leo', 'Ursa Major'],          // May
    ['Bo\u00F6tes', 'Cygnus', 'Lyra', 'Scorpius'],          // Jun
    ['Cygnus', 'Lyra', 'Aquila', 'Scorpius'],              // Jul
    ['Lyra', 'Aquila', 'Cygnus', 'Sagittarius'],           // Aug
    ['Pegasus', 'Andromeda', 'Aquila', 'Sagittarius'],     // Sep
    ['Pegasus', 'Andromeda', 'Cassiopeia', 'Perseus'],     // Oct
    ['Perseus', 'Cassiopeia', 'Pegasus', 'Andromeda'],     // Nov
    ['Orion', 'Taurus', 'Perseus', 'Cassiopeia'],          // Dec
  ];

  function _constByName(name) {
    var icons = {
      'Orion': '\uD83D\uDD2D', 'Gemini': '\u2728', 'Taurus': '\uD83D\uDC02',
      'Canis Major': '\uD83D\uDC15', 'Auriga': '\u2B50', 'Leo': '\uD83E\uDD81',
      'Virgo': '\uD83C\uDF0D', 'Bo\u00F6tes': '\uD83E\uDDD9', 'Ursa Major': '\uD83D\uDC3B',
      'Cygnus': '\uD83E\uDD89', 'Lyra': '\uD83C\uDFB5', 'Aquila': '\uD83E\uDD85',
      'Scorpius': '\uD83E\uDD82', 'Sagittarius': '\uD83C\uDF0C', 'Pegasus': '\uD83D\uDC34',
      'Andromeda': '\uD83C\uDF00', 'Cassiopeia': '\uD83D\uDC26', 'Perseus': '\u2694\uFE0F',
      'Pisces': '\uD83D\uDC1F'
    };
    return { icon: icons[name] || '\uD83D\uDD2D' };
  }

  function _constGrade(illumination) {
    if (illumination == null) return { label: 'Unknown' };
    if (illumination <= 15) return { label: 'Excellent' };
    if (illumination <= 45) return { label: 'Good' };
    if (illumination <= 75) return { label: 'Moonlit' };
    return { label: 'Washed out' };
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
