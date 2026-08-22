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
      // User request: a dedicated constellation & visibility section —
      // which constellations are up for the trip's month + how well the
      // moonlight lets you see them.
      '<div class="at-insp-celestial-const">' +
        '<div class="at-insp-celestial-const-head">' +
          '<span class="at-insp-celestial-const-title">\uD83D\uDD2D Constellations &amp; Visibility</span>' +
          '<span class="at-insp-celestial-const-grade" data-bind="at-insp-celestial-const-grade">--</span>' +
        '</div>' +
        '<div class="at-insp-celestial-const-list" id="at-insp-celestial-const-list">' +
          '<div class="at-insp-celestial-const-row"><span>Loading constellations\u2026</span></div>' +
        '</div>' +
        '<div class="at-insp-celestial-const-note" data-bind="at-insp-celestial-const-note">--</div>' +
      '</div>' +
      '<div class="at-insp-celestial-note" id="at-insp-celestial-note" data-bind="at-insp-celestial-note">' +
        '<strong data-bind="at-insp-celestial-note-title">Best night:</strong>' +
        '<span data-bind="at-insp-celestial-note-body">Loading celestial data\u2026</span>' +
      '</div>' +
    '</div>';

  // ── Constellation catalogue (northern-hemisphere month → prominents) ──
  // Month key = 0-based (Jan = 0). Each entry: name, icon, a bright-star
  // highlight for the desc. Used to render the constellation & visibility
  // section in the full panel and the compact card summary.
  var CONSTELLATIONS = [
    { name: 'Orion', icon: '\uD83D\uDD2D', highlight: 'Betelgeuse · Rigel' },
    { name: 'Gemini', icon: '\u2728', highlight: 'Castor & Pollux' },
    { name: 'Taurus', icon: '\uD83D\uDC02', highlight: 'Aldebaran · Pleiades' },
    { name: 'Canis Major', icon: '\uD83D\uDC15', highlight: 'Sirius — brightest star' },
    { name: 'Auriga', icon: '\u2B50', highlight: 'Capella · twin kids' },
    { name: 'Leo', icon: '\uD83E\uDD81', highlight: 'Regulus · Sickle' },
    { name: 'Virgo', icon: '\uD83C\uDF0D', highlight: 'Spica · Virgo Cluster' },
    { name: 'Bo\u00F6tes', icon: '\uD83E\uDDD9', highlight: 'Arcturus' },
    { name: 'Ursa Major', icon: '\uD83D\uDC3B', highlight: 'Big Dipper · Dubhe' },
    { name: 'Cygnus', icon: '\uD83E\uDD89', highlight: 'Deneb · Northern Cross' },
    { name: 'Lyra', icon: '\uD83C\uDFB5', highlight: 'Vega' },
    { name: 'Aquila', icon: '\uD83E\uDD85', highlight: 'Altair' },
    { name: 'Scorpius', icon: '\uD83E\uDD82', highlight: 'Antares' },
    { name: 'Sagittarius', icon: '\uD83C\uDF0C', highlight: 'Galactic centre' },
    { name: 'Pegasus', icon: '\uD83D\uDC34', highlight: 'Great Square' },
    { name: 'Andromeda', icon: '\uD83C\uDF00', highlight: 'Andromeda Galaxy' },
    { name: 'Cassiopeia', icon: '\uD83D\uDC26', highlight: 'W asterism' },
    { name: 'Perseus', icon: '\u2694\uFE0F', highlight: 'Double Cluster' },
    { name: 'Pisces', icon: '\uD83D\uDC1F', highlight: 'Vernal equinox' },
  ];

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

  // Moonlight → constellation visibility grade (user request: each
  // constellation shows how visible it is for the trip night).
  function _constGrade(illumination) {
    if (illumination == null) return { label: 'Unknown', cls: 'unknown' };
    if (illumination <= 15) return { label: 'Excellent', cls: 'excellent' };
    if (illumination <= 45) return { label: 'Good', cls: 'good' };
    if (illumination <= 75) return { label: 'Moonlit', cls: 'moonlit' };
    return { label: 'Washed out', cls: 'washed' };
  }

  function _constByName(name) {
    for (var ci = 0; ci < CONSTELLATIONS.length; ci++) {
      if (CONSTELLATIONS[ci].name === name) return CONSTELLATIONS[ci];
    }
    return { name: name, icon: '\uD83D\uDD2D', highlight: '' };
  }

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
      var names = CONSTELLATIONS_BY_MONTH[cMonth] || CONSTELLATIONS_BY_MONTH[5];
      var illum = (lunar && lunar.illumination != null) ? lunar.illumination : null;
      var grade = _constGrade(illum);
      var rows = '';
      for (var cri = 0; cri < names.length; cri++) {
        var cObj = _constByName(names[cri]);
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
      if (gradeEl && gradeEl.style) gradeEl.style.color =
        grade.cls === 'excellent' ? 'var(--success,#10b981)' :
        (grade.cls === 'good' ? 'var(--text-accent,#22d3ee)' :
        (grade.cls === 'moonlit' ? 'var(--warning,#f59e0b)' : 'var(--text-tertiary,#64748b)'));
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
