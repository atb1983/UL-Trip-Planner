/**
 * SkylineFullWidget.mjs — Extended Skyline inspector panel.
 * =========================================================
 * Shows detailed sky events, transit times, and viewing conditions.
 *
 * Audit fix (docs/skyline-panel-ux-audit.md — C3 / P0): this surface was a
 * decorative stub that rendered hard-coded English strings and two fake
 * event cards. It now binds the canonical SkyDataService payload (sunrise,
 * sunset, golden hour, moon phase/illumination, moonrise/moonset) with a
 * location-aware viewing condition. When no service is available it falls
 * back to a single "Open Skytime panel" CTA rather than shipping fake data.
 *
 * i18n (audit P2/P3): every user-facing label is routed through the shared
 * `_sharedPanel` t() resolver. Time labels reuse the existing `panel.sky.*`
 * keys; widget-specific copy uses `widget.skyfull.*` keys (EN + ES in the
 * i18n dictionary). Falls back to English when the resolver is absent.
 *
 * Conventions (PR-R4.5): real ESM module with explicit exports; window
 * bridges kept for legacy consumers.
 */

  'use strict';

  import { SkyDataService } from '/js/services/SkyDataService.mjs';

  // i18n resolver — uses the shared panel translator when present, else the
  // dictionary's English fallback. `_t(key, fallback)` mirrors S.t().
  function _t(key, fallback) {
    try {
      if (typeof window !== 'undefined' && window._sharedPanel &&
          typeof window._sharedPanel.t === 'function') {
        return window._sharedPanel.t(key, fallback);
      }
      if (typeof window !== 'undefined' && window.i18nDict && window.i18nDict[key]) {
        var locale = 'en';
        try {
          var s = window.localStorage && window.localStorage.getItem('td_locale');
          if (s === 'en' || s === 'es') locale = s;
        } catch (_) {}
        return window.i18nDict[key][locale] || window.i18nDict[key].en || fallback;
      }
    } catch (_) {}
    return fallback || key;
  }

  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="skyline" id="at-insp-skyline" role="region" aria-labelledby="at-insp-skyline-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\uD83C\uDF0C</span>' +
        '<span class="at-insp-panel-title" id="at-insp-skyline-title">' + _t('widget.skyfull.title', 'Sky Timeline') + '</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-skyline-badge">--</span>' +
      '</div>' +
      '<div class="at-insp-skyline-hero">' +
        '<span class="at-insp-skyline-icon" aria-hidden="true">\uD83C\uDF03</span>' +
        '<div>' +
          '<div class="at-insp-skyline-cond" data-bind="at-insp-skyline-cond">--</div>' +
          '<div class="at-insp-skyline-sub" data-bind="at-insp-skyline-sub">--</div>' +
        '</div>' +
      '</div>' +
      '<div class="at-insp-skyline-times">' +
        '<div class="at-insp-skyline-timecell"><div class="k">' + _t('panel.sky.sunrise', 'Sunrise') + '</div><div class="v" data-bind="at-insp-skyline-rise">--</div></div>' +
        '<div class="at-insp-skyline-timecell"><div class="k">' + _t('panel.sky.sunset', 'Sunset') + '</div><div class="v" data-bind="at-insp-skyline-set">--</div></div>' +
        '<div class="at-insp-skyline-timecell"><div class="k">' + _t('panel.sky.goldenHour', 'Golden Hour') + '</div><div class="v" data-bind="at-insp-skyline-golden">--</div></div>' +
        '<div class="at-insp-skyline-timecell"><div class="k">' + _t('panel.sky.moonrise', 'Moonrise') + '</div><div class="v" data-bind="at-insp-skyline-moonrise">--</div></div>' +
        '<div class="at-insp-skyline-timecell"><div class="k">' + _t('panel.sky.moonset', 'Moonset') + '</div><div class="v" data-bind="at-insp-skyline-moonset">--</div></div>' +
      '</div>' +
      '<div class="at-insp-skyline-events">' +
        '<div class="at-insp-skyline-events-title">' + _t('widget.skyfull.eventsTitle', 'Sky Events') + '</div>' +
        '<div class="at-insp-skyline-events-list" id="at-insp-skyline-events-list"></div>' +
      '</div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  function _moonEmoji(phase) {
    var map = {
      'New Moon': '\uD83C\uDF11', 'Waxing Crescent': '\uD83C\uDF12',
      'First Quarter': '\uD83C\uDF13', 'Waxing Gibbous': '\uD83C\uDF14',
      'Full Moon': '\uD83C\uDF15', 'Waning Gibbous': '\uD83C\uDF16',
      'Last Quarter': '\uD83C\uDF17', 'Waning Crescent': '\uD83C\uDF18'
    };
    return map[phase] || '\uD83C\uDF19';
  }

  function mountSkylineFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};

    // Prefer the caller-provided payload; otherwise fetch the canonical
    // SkyDataService payload (same single source of truth as the Skytime
    // panel and dashboard widget). Falls back to a collapsed CTA.
    var sky = props.sky || null;
    var svc = (typeof SkyDataService !== 'undefined' && SkyDataService) || null;
    if (!sky && svc && typeof svc.readSkyData === 'function') {
      try { sky = svc.readSkyData(); } catch (_) { sky = null; }
    }

    // Collapse path — no service / no payload: do not ship fake data.
    if (!sky) {
      slotEl.innerHTML = '<div class="at-insp-panel" data-panel-name="skyline" id="at-insp-skyline" role="region" aria-labelledby="at-insp-skyline-title">' +
        '<div class="at-insp-panel-head"><span class="at-insp-panel-icon" aria-hidden="true">\uD83C\uDF0C</span>' +
        '<span class="at-insp-panel-title">' + _t('widget.skyfull.title', 'Sky Timeline') + '</span></div>' +
        '<div class="at-insp-skyline-hero"><span class="at-insp-skyline-icon" aria-hidden="true">\uD83C\uDF03</span>' +
        '<div><div class="at-insp-skyline-sub">' + _t('widget.skyfull.collapsedCta', 'Open the Skytime panel for sunrise, sunset, golden hour and moon data.') + '</div></div></div>' +
        '</div>';
      return;
    }

    slotEl.innerHTML = TEMPLATE;

    var rise = sky.sunrise || '--';
    var set = sky.sunset || '--';
    var golden = sky.goldenHour || '--';
    var moonrise = sky.moonrise || '--';
    var moonset = sky.moonset || '--';
    var moonPhase = sky.moonPhase || '--';
    var illumin = sky.moonIllum || 0;

    setBind(slotEl, 'at-insp-skyline-rise', rise);
    setBind(slotEl, 'at-insp-skyline-set', set);
    setBind(slotEl, 'at-insp-skyline-golden', golden);
    setBind(slotEl, 'at-insp-skyline-moonrise', moonrise);
    setBind(slotEl, 'at-insp-skyline-moonset', moonset);

    // Location-aware viewing condition (moon-phase driven, like the panel).
    var viewingCond, viewingSub;
    if (illumin > 80) { viewingCond = _t('widget.skyfull.condReduced', 'Reduced (bright moon)'); viewingSub = _t('widget.skyfull.condReducedSub', 'Moon glare washes out faint targets.'); }
    else if (illumin < 20) { viewingCond = _t('widget.skyfull.condExcellent', 'Excellent (new moon)'); viewingSub = _t('widget.skyfull.condExcellentSub', 'Dark skies — ideal for stargazing.'); }
    else { viewingCond = _t('widget.skyfull.condGood', 'Good viewing'); viewingSub = _t('widget.skyfull.condGoodSub', 'Moderate moon — fair for night sky.'); }
    if (sky.hasHome) viewingSub += ' · ' + (sky.homeName || 'home') + ' ' + _t('widget.skyfull.times', 'times');
    setBind(slotEl, 'at-insp-skyline-cond', viewingCond);
    setBind(slotEl, 'at-insp-skyline-sub', viewingSub);

    // Real events from the payload.
    var events = [];
    if (rise !== '--') events.push({ icon: '\uD83C\uDF05', name: _t('panel.sky.sunrise', 'Sunrise'), time: rise });
    if (golden !== '--') events.push({ icon: '✨', name: _t('panel.sky.goldenHour', 'Golden Hour'), time: golden });
    if (set !== '--') events.push({ icon: '\uD83C\uDF07', name: _t('panel.sky.sunset', 'Sunset'), time: set });
    if (moonrise !== '--') events.push({ icon: _moonEmoji(moonPhase), name: _t('panel.sky.moonrise', 'Moonrise'), time: moonrise });
    if (moonset !== '--') events.push({ icon: '\uD83C\uDF18', name: _t('panel.sky.moonset', 'Moonset'), time: moonset });
    // Dark-sky stargazing window around a new moon.
    if (illumin < 20) events.push({ icon: '\uD83D\uDD2D', name: _t('widget.skyfull.stargazingWindow', 'Stargazing Window'), time: _t('widget.skyfull.bestAfterSunset', 'Best after sunset') });

    var badgeText = events.length === 1 ? _t('widget.skyfull.oneEvent', '1 event') : events.length + ' ' + _t('widget.skyfull.events', 'events');
    setBind(slotEl, 'at-insp-skyline-badge', badgeText);
    if (sky.moonPhase !== '--') setBind(slotEl, 'at-insp-skyline-badge', _moonEmoji(moonPhase) + ' ' + illumin + '%');

    var eventsList = slotEl.querySelector('#at-insp-skyline-events-list');
    if (eventsList) {
      eventsList.innerHTML = events.map(function (ev) {
        return '<div class="at-insp-skyline-event"><span class="se-icon">' + ev.icon + '</span><div><span class="se-name">' + ev.name + '</span><span class="se-time">' + ev.time + '</span></div></div>';
      }).join('');
    }
  }

  function unmountSkylineFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.SkylineFullTemplate = TEMPLATE;
    window.mountSkylineFull = mountSkylineFull;
    window.unmountSkylineFull = unmountSkylineFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('SkylineFull', { mount: mountSkylineFull, unmount: unmountSkylineFull });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { TEMPLATE, mountSkylineFull, unmountSkylineFull };