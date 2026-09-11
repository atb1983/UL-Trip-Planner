/**
 * NearEventsFullWidget.mjs — Extended Near Events inspector panel.
 * Shows detailed upcoming events with expanded descriptions.
 */

  'use strict';

  // Canonical tap-to-reveal action-card kit (user request 2026-09): the
  // per-event Add to calendar / Remind me actions reuse the SAME
  // fcf-haz-card chrome, delegated wiring and calendar/reminder seams as
  // the weather hazard cards — no bespoke .nef-act buttons anymore.
  import { WEATHER_HAZARD_CARD_CSS, wireWeatherHazardCards, hazardRemindersAvailable } from '/js/widgets/WeatherHazardCard.mjs';

  // Canonical escape helper (same module-scope `_esc` pattern as the
  // sibling widgets) — event names/descriptions are interpolated into
  // innerHTML at the output boundary.
  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  function _visBarHtml(score, band) {
    if (score == null) return '';
    var grad = band === 'excellent' ? 'linear-gradient(90deg,#10b981,#34d399)'
      : band === 'good' ? 'linear-gradient(90deg,#22d3ee,#67e8f9)'
      : band === 'moderate' ? 'linear-gradient(90deg,#f59e0b,#fbbf24)'
      : 'linear-gradient(90deg,#ef4444,#f87171)';
    return '<div style="display:inline-flex;align-items:center;gap:4px;margin-top:3px;">' +
      '<span style="font-size:7.5px;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.6px;font-weight:800;">Visibility</span>' +
      '<div style="width:36px;height:3px;background:rgba(255,255,255,0.08);border-radius:2px;overflow:hidden;">' +
        '<div style="width:' + score + '%;height:100%;border-radius:2px;background:' + grad + ';"></div>' +
      '</div>' +
      '<span style="font-size:8px;font-weight:800;color:var(--text-secondary,#94a3b8);min-width:22px;text-align:right;">' + score + '%</span>' +
    '</div>';
  }

  // Event types where a "visibility %" score is not meaningful: sunrise /
  // sunset are times, seasonal markers are calendar dates, and satellite
  // passes have their own peak/direction data. Every other type is an
  // observing target, so the score bar only renders when applicable
  // (user request: unify rows, show visibility only where it means something).
  var _NEF_NON_OBSERVING_TYPES = ['season', 'sun', 'satellite'];

  /**
   * Canonical single "when" line for a Near Events row: date + clock time in
   * one place for every event type. Previously sun rows carried their clock
   * time beside the title while other rows showed only a date below it, so the
   * same information landed in a different spot per type. Only an explicit
   * `time` field is used — deriving a clock from `date` would surface synthetic
   * anchors (moon events use local noon) as if they were event times.
   * Returns '' when the event has no date at all.
   */
  function _nefWhenText(ev) {
    if (!ev) return '';
    var dateText = ev.dateText || '';
    if (!dateText) {
      var d = ev.date instanceof Date ? ev.date : (ev.date ? new Date(ev.date) : null);
      if (d && !isNaN(d.getTime())) dateText = _fmtDate(d);
    }
    var parts = [];
    if (dateText) parts.push(dateText);
    if (ev.time) parts.push(String(ev.time));
    return parts.join(' · ');
  }

  /**
   * ONE row builder for the single Near Events list (user request): timeline
   * events and tonight's observation targets both render through this function,
   * so each row has the same shape — an expandable `<button class="row-head
   * fcf-haz-item">` head carrying the unified when line, plus the canonical
   * WeatherHazardCard action row rendered INSIDE the same `data-nef-row`
   * wrapper. The collapse/expand behaviour is unchanged: the head keeps
   * `data-fcf-haz-toggle`/`aria-expanded` and the one shared delegated wiring
   * pass (wireWeatherHazardCards) toggles the sibling `.fcf-haz-actions`.
   *
   * @param {object} row { name, emoji, itemLabel, itemSub, atMs, whenText,
   *   dayBadge, desc, detail, visHtml, extraHtml, bestTime, selected }
   * @param {number} idx stable data-nef-idx for action binding
   * @param {object} opts { showRemind, labels, actionsLabel }
   */
  function _nefRowHtml(row, idx, opts) {
    var isSel = !!row.selected;
    return '<div data-nef-row="' + _esc(row.name) + '" data-nef-idx="' + idx + '">' +
      '<button type="button" class="row-head fcf-haz-item" aria-expanded="false" data-fcf-haz-toggle="1"' +
        ' data-fcf-haz-name="' + _esc(row.itemLabel) + '"' +
        ' data-fcf-haz-at="' + _esc(row.atMs || '') + '"' +
        ' data-fcf-haz-sub="' + _esc(row.itemSub) + '"' +
        ' style="display:flex;align-items:flex-start;gap:10px;padding:10px 12px;background:' + (isSel ? 'rgba(6,182,212,0.14)' : 'rgba(255,255,255,0.03)') + ';border:1px solid ' + (isSel ? 'var(--accent,#06b6d4)' : 'var(--border-mockup,rgba(255,255,255,0.08))') + ';border-radius:10px;' + (isSel ? 'box-shadow:0 0 0 1px rgba(6,182,212,0.35), 0 0 18px rgba(6,182,212,0.18);' : '') + ';width:100%;box-sizing:border-box;text-align:left;">' +
      '<span style="font-size:18px;line-height:1;flex-shrink:0;">' + row.emoji + '</span>' +
      '<div style="flex:1;min-width:0;">' +
        '<div style="display:flex;align-items:center;gap:6px;margin-bottom:2px;flex-wrap:wrap;">' +
          '<span style="font-size:11px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:var(--font-display,\'Sora\',sans-serif);">' + _esc(row.name) + '</span>' +
          (row.bestTime ? '<span style="font-size:9px;font-weight:700;color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);padding:1px 6px;border-radius:999px;">✨ ' + _esc(row.bestTime) + '</span>' : '') +
          (row.dayBadge ? '<span style="margin-left:auto;font-size:9px;font-weight:800;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:.5px;white-space:nowrap;">' + _esc(row.dayBadge) + '</span>' : '') +
        '</div>' +
        (row.whenText ? '<div style="font-size:9.5px;font-weight:700;color:var(--text-tertiary,#64748b);line-height:1.4;margin-top:1px;">📅 ' + _esc(row.whenText) + '</div>' : '') +
        (row.desc ? '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);line-height:1.5;">' + _esc(row.desc) + '</div>' : '') +
        (row.detail ? '<div style="font-size:9.5px;color:var(--text-tertiary,#64748b);line-height:1.4;margin-top:2px;">' + _esc(row.detail) + '</div>' : '') +
        (row.visHtml || '') +
        (row.extraHtml || '') +
        '</div>' +
      '</button>' +
      '<div class="fcf-haz-actions" role="group" aria-label="' + _esc(row.name + ' ' + (opts.actionsLabel || '')) + '">' +
        (opts.showRemind
          ? '<button type="button" class="fcf-haz-act" data-fcf-haz-remind="1">🔔 ' + _esc(opts.labels.remind) + '</button>'
          : '') +
        '<button type="button" class="fcf-haz-act" data-fcf-haz-cal="1">📅 ' + _esc(opts.labels.cal) + '</button>' +
      '</div>' +
    '</div>';
  }

  /**
   * Tonight's catalog-based observation targets (naked-eye preset). Returns []
   * when the ObservationMath bridge or catalog is unavailable.
   */
  function _nefObservationTargets(fetchLoc) {
    try {
      if (typeof window !== 'undefined' && window.ObservationMath &&
          typeof window.ObservationMath.buildObservationRecommendations === 'function') {
        var loc = fetchLoc || getLocation();
        var enriched = null;
        if (window.AstroEventsService && typeof window.AstroEventsService.getEnrichedSkyData === 'function') {
          enriched = window.AstroEventsService.getEnrichedSkyData(loc);
        }
        var recs = window.ObservationMath.buildObservationRecommendations({
          lat: loc.lat,
          lon: loc.lon,
          preset: 'naked-eye',
          enriched: enriched,
          limit: 5
        });
        return (recs && recs.length) ? recs : [];
      }
    } catch (_) { /* recommendations are best-effort */ }
    return [];
  }

  /**
   * Reminder/calendar fire time for a tonight target: the peak-altitude
   * timestamp for Sun/Moon/planets (same altitude curve the row draws), else
   * the midpoint of the astronomical night window. '' when no time can be
   * derived — the kit then reports "Event time unavailable".
   */
  function _nefObsAtMs(ob, fetchLoc) {
    try {
      if (typeof window === 'undefined' || !window.ObservationMath) return '';
      var lat = Number(fetchLoc && fetchLoc.lat);
      var lon = Number(fetchLoc && fetchLoc.lon);
      if (!isFinite(lat) || !isFinite(lon)) return '';
      if ((ob.type === 'sun' || ob.type === 'moon' || ob.type === 'planet') &&
          typeof window.ObservationMath.getPlanetAltitudeCurve === 'function') {
        var curve = window.ObservationMath.getPlanetAltitudeCurve(ob.name, lat, lon, new Date());
        if (curve && curve.maxAt) return String(curve.maxAt);
      }
      if (typeof window.ObservationMath.getNightWindow === 'function') {
        var win = window.ObservationMath.getNightWindow(lat, lon, new Date());
        if (win && win.samples && win.samples.length) {
          var first = win.samples[0].t;
          var last = win.samples[win.samples.length - 1].t;
          return String(Math.round((first + last) / 2));
        }
      }
    } catch (_) { /* fall through to no time */ }
    return '';
  }

  /** Observation-target row model — the same fields the timeline rows provide. */
  function _nefObsRowModel(ob, fetchLoc) {
    var vis = ob.visibilityScore || {};
    var band = vis.band || 'moderate';
    var score = vis.score != null ? vis.score : 0;
    var typeLabel = ob.type === 'sun' ? 'Sun' : (ob.type === 'moon' ? 'Moon' : (ob.type === 'planet' ? 'Planet' : (ob.type === 'galaxy' ? 'Galaxy' : (ob.type === 'nebula' ? 'Nebula' : (ob.type === 'star' ? 'Star' : ob.type)))));
    var meta = [];
    if (ob._alt != null) meta.push('Alt ' + Math.round(ob._alt) + '°');
    if (ob._az != null) meta.push('Az ' + Math.round(ob._az) + '°');
    if (ob.magnitude != null) meta.push(ob.magnitude + ' mag');
    if (ob._airmass != null && ob._airmass < 99) meta.push('Airmass ' + ob._airmass.toFixed(1));
    if (ob.type === 'sun' || ob.type === 'moon' || ob.type === 'planet') {
      if (ob.ra != null) meta.push('RA ' + _formatRA(ob.ra));
      if (ob.dec != null) meta.push('Dec ' + _formatDec(ob.dec));
      if (ob.angularSize != null) meta.push('Ø ' + ob.angularSize + '″');
    }
    meta.push(typeLabel + (ob.constellation ? ' · ' + ob.constellation : ''));
    var curveHtml = _planetCurveHtml(ob, fetchLoc);
    var name = ob.displayName || ob.name;
    return {
      name: name,
      emoji: ob.emoji || '✨',
      itemLabel: _t('widget.nearEvents.tonight', 'Tonight') + ' · ' + name,
      itemSub: meta.join(' · '),
      atMs: _nefObsAtMs(ob, fetchLoc),
      whenText: _t('widget.nearEvents.tonight', 'Tonight'),
      dayBadge: '',
      desc: '',
      detail: meta.join(' · '),
      visHtml: _visBarHtml(score, band),
      extraHtml: curveHtml ? '<div style="margin-top:4px;">' + curveHtml + '</div>' : '',
      bestTime: '',
      selected: false
    };
  }

  function mountNearEventsFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    var selectedEvent = String(props.selected || '');
    slotEl._neSelected = selectedEvent;

    // Shared kit labels (i18n resolved at mount; the delegated wiring reads
    // the host-stored snapshot per click, so a refresh keeps it current).
    // idPrefix/titlePrefix/icon keep celestial schedules in this surface's
    // own namespace instead of the weather-hazard defaults.
    var actionLabels = {
      remind: _t('widget.nearEvents.remind', 'Remind me'),
      cal: _t('widget.nearEvents.addCalendar', 'Add to calendar'),
      reminderSet: _t('widget.nearEvents.reminderSetShort', 'Reminder set'),
      reminderFailed: _t('widget.nearEvents.reminderFailed', 'Reminder could not be set'),
      eventAdded: _t('widget.nearEvents.toastEventAdded', 'Event added to calendar'),
      eventFailed: _t('widget.nearEvents.toastEventFailed', 'Failed to add event to calendar'),
      icsSaved: _t('widget.nearEvents.toastIcsSaved', 'Calendar event downloaded'),
      icsFailed: _t('widget.nearEvents.toastIcsFailed', 'Failed to create calendar event'),
      noTime: _t('widget.nearEvents.toastNoTime', 'Event time unavailable'),
      idPrefix: 'near-event|',
      titlePrefix: '',
      icon: '🔭'
    };
    var showRemind = hazardRemindersAvailable();

    var html =
      // Self-contained sheet: the kit styles (.fcf-haz-actions / .fcf-haz-act)
      // must ship wherever the canonical action cards render — each host
      // embeds the shared string into its own markup.
      '<style>' + WEATHER_HAZARD_CARD_CSS + '</style>' +
      '<div style="padding:16px;color:var(--text-primary,#f8fafc);">' +
        '<div style="display:flex;align-items:center;gap:10px;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));">' +
          '<span style="font-size:20px;">🔭</span>' +
          '<div style="flex:1;min-width:0;">' +
            '<div style="font-family:var(--font-display,\'Sora\',sans-serif);font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);">Near Events</div>' +
            '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:1px;" data-bind="nef-sub">Celestial events, sun times, and seasonal markers</div>' +
          '</div>' +
        '</div>' +
        '<div id="nef-light-windows" style="display:flex;gap:8px;margin-bottom:10px;"></div>' +
        // ONE list (user request): timeline events and tonight's observation
        // targets share #nef-list (the old separate #nef-obs block is gone),
        // separated by an in-list section header.
        '<div id="nef-list" style="display:flex;flex-direction:column;gap:6px;">' +
          '<div style="text-align:center;padding:20px 0;font-size:11px;color:var(--text-tertiary,#64748b);">Loading events...</div>' +
        '</div>' +
        '<button type="button" id="nef-open-celestial" style="display:flex;align-items:center;justify-content:center;gap:6px;width:100%;margin-top:12px;padding:9px 12px;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.35);border-radius:10px;color:var(--accent,#06b6d4);font-size:10.5px;font-weight:800;letter-spacing:0.4px;cursor:pointer;transition:background .15s ease;" aria-label="Open full celestial outlook">🔭 ' + _esc(_t('widget.nearEvents.openCelestial', 'Open Celestial Outlook')) + ' →</button>' +
      '</div>';

    slotEl.innerHTML = html;

    // Open the canonical CelestialFull widget, then promote its sheet to
    // fullscreen. Do not use globalShowPanel('celestial') here: that opens
    // the condensed Celestial Outlook rail panel instead of this full view.
    var openCelestialBtn = slotEl.querySelector ? slotEl.querySelector('#nef-open-celestial') : null;
    if (openCelestialBtn && openCelestialBtn.addEventListener) {
      openCelestialBtn.addEventListener('click', function () {
        if (typeof window === 'undefined') return;
        try {
          if (typeof window.globalOpenWidgetFullPanel === 'function') {
            window.globalOpenWidgetFullPanel('Celestial');
          }
          var doc = typeof document !== 'undefined' ? document : null;
          var wrapper = doc ? doc.querySelector('.rail-sheet-wrapper') : null;
          if (wrapper && wrapper.classList) wrapper.classList.add('fullscreen');
        } catch (_) {}
      });
    }

    var events = [];
    var now = new Date();

    var season = getSeasonInfo(now);
    if (season.next) {
      var days = daysUntil(season.next.date);
      events.push({
        name: season.next.name,
        emoji: season.next.emoji,
        type: 'season',
        urgency: days <= 0 ? 'today' : (days === 1 ? 'tomorrow' : 'future'),
        daysUntil: days,
        date: season.next.date,
        dateText: _fmtDate(season.next.date),
        // desc is intentionally empty: the trailing day badge already carries
        // the "Today / Tomorrow / Nd" label (dedupe — user request 2026-09).
        desc: '',
        detail: 'The ' + season.next.name.toLowerCase() + ' marks a key transition in the solar cycle. Expect changes in daylight duration and weather patterns.'
      });
    }

    var weatherPromise = Promise.resolve(null);
    var _cachedLoc = null;
    try {
      if (typeof window !== 'undefined' && window.API && typeof window.API.rpc === 'function') {
        _cachedLoc = getLocation();
        weatherPromise = Promise.resolve(
          window.cachedRpc('getCurrentWeather', { lat: _cachedLoc.lat, lon: _cachedLoc.lon, name: _cachedLoc.name || '' }, 'live', false)
        ).then(function (res) {
          if (res === null || typeof res !== 'object' || res.error) return null;
          return res;
        }).catch(function () { return null; });
      }
    } catch (_) {}

    var astroPromise = Promise.resolve(null);
    try {
      if (typeof window !== 'undefined' && window.API && typeof window.API.rpc === 'function') {
        if (!_cachedLoc) _cachedLoc = getLocation();
        astroPromise = Promise.resolve(
          window.cachedRpc('getAstroEventsData', { lat: _cachedLoc.lat, lon: _cachedLoc.lon, name: _cachedLoc.name || '' }, 'live', false)
        ).then(function (res) {
          if (res === null || typeof res !== 'object' || res.error) return null;
          return res;
        }).catch(function () { return null; });
      }
    } catch (_) {}

    // Starlink re-entries + next passes (server CelesTrak/SGP4; degrade
    // silently to the cached snapshot or nothing).
    var starlinkPromise = Promise.resolve(null);
    try {
      if (typeof window !== 'undefined' && window.StarlinkDataService &&
          typeof window.StarlinkDataService.getStarlinkData === 'function') {
        if (!_cachedLoc) _cachedLoc = getLocation();
        starlinkPromise = Promise.resolve(
          window.StarlinkDataService.getStarlinkData({ lat: _cachedLoc.lat, lon: _cachedLoc.lon })
        ).catch(function () { return null; });
      }
    } catch (_) {}

    Promise.all([weatherPromise, astroPromise, starlinkPromise]).then(function (results) {
      var weather = results[0];
      var astro = results[1];
      var starlink = results[2];

      if (weather) {
        var sunriseBest = null;
        if (weather.sunrise) {
          sunriseBest = goldenWindow(weather.sunrise, -30);
          events.push({
            name: 'Sunrise',
            emoji: '🌅',
            type: 'sun',
            urgency: 'today',
            daysUntil: 0,
            time: formatTime(weather.sunrise),
            bestTime: sunriseBest,
            date: parseTime(weather.sunrise),
            desc: 'Morning sun rises' + (sunriseBest ? ' · Golden hour ' + sunriseBest : ''),
            detail: 'Ideal for photography and wildlife viewing.'
          });
        }
        if (weather.sunset) {
          var sunsetBest = goldenWindow(weather.sunset, 30);
          events.push({
            name: 'Sunset',
            emoji: '🌇',
            type: 'sun',
            urgency: 'today',
            daysUntil: 0,
            time: formatTime(weather.sunset),
            bestTime: sunsetBest,
            date: parseTime(weather.sunset),
            desc: 'Evening sun sets' + (sunsetBest ? ' · Golden hour ' + sunsetBest : ''),
            detail: 'Warm light for landscapes and portraits.'
          });
        }
      }

      if (astro && astro.events && Array.isArray(astro.events)) {
        var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        for (var i = 0; i < astro.events.length; i++) {
          var ev = astro.events[i];
          var evDate = new Date(ev.date);
          if (isNaN(evDate.getTime())) continue;
          var days = Math.ceil((evDate - today) / (1000 * 60 * 60 * 24));
          if (days < 0 || days > 180) continue;

          var typeEmoji = '✨';
          if (ev.type === 'meteor') typeEmoji = '🌠';
          else if (ev.type === 'eclipse') typeEmoji = '🌑';
          else if (ev.type === 'neo') typeEmoji = '☄️';
          else if (ev.type === 'planet') typeEmoji = '🪐';
          else if (ev.type === 'moon') typeEmoji = '🌙';

          var urgency = days === 0 ? 'today' : (days === 1 ? 'tomorrow' : 'future');
          events.push({
            name: ev.name,
            emoji: typeEmoji,
            type: ev.type,
            urgency: urgency,
            daysUntil: days,
            date: evDate,
            dateText: _fmtDate(evDate),
            // desc empty: the day badge carries the label (dedupe).
            desc: '',
            detail: ev.zhr ? 'ZHR: ' + ev.zhr + '. ' : ''
          });
        }
      }

      // Starlink re-entry candidates + next passes — surfaced as satellite
      // events alongside meteors/eclipses (the category filter applies).
      if (starlink && starlink.fleet) {
        var slReEntries = (starlink.reEntries && Array.isArray(starlink.reEntries)) ? starlink.reEntries : [];
        for (var sri = 0; sri < slReEntries.length; sri++) {
          var re = slReEntries[sri];
          var reDays = 0;
          events.push({
            name: re.name + ' re-entry',
            emoji: '🔥',
            type: 'satellite',
            urgency: 'today',
            daysUntil: reDays,
            date: new Date(),
            dateText: _fmtDate(new Date()),
            desc: '',
            detail: _t('widget.nearEvents.starlinkReentryDetail', 'Deorbiting — re-entry fireball possible. Watch the horizon.') + (re.epoch ? ' · ' + String(re.epoch).slice(0, 10) : '')
          });
        }
        var slPasses = (starlink.passes && Array.isArray(starlink.passes.passes)) ? starlink.passes.passes : [];
        for (var spi = 0; spi < slPasses.length; spi++) {
          var pass = slPasses[spi];
          var passDate = new Date(pass.timeMs || pass.time);
          if (isNaN(passDate.getTime())) continue;
          var passDays = daysUntil(passDate);
          events.push({
            name: pass.name + ' pass',
            emoji: '🛰️',
            type: 'satellite',
            urgency: passDays <= 0 ? 'today' : (passDays === 1 ? 'tomorrow' : 'future'),
            daysUntil: passDays,
            date: passDate,
            dateText: _fmtDate(passDate),
            time: formatTime(passDate),
            desc: '',
            detail: _t('widget.nearEvents.starlinkPassDetail', 'Passes over your location — {d} peak, visible about {m} min.').replace('{d}', pass.maxElev + '°').replace('{m}', String(pass.durationMin || 0))
          });
        }
      }

      // Full & new moon phases in the 7-day window (computed locally).
      // Skip a computed moon date that already has an API moon event
      // (e.g. Supermoon on a full-moon day) to avoid duplicate cards.
      var moonEvents = getMoonEvents(now, 7);
      for (var mi = 0; mi < moonEvents.length; mi++) {
        var me = moonEvents[mi];
        var meDays = daysUntil(me.date);
        var dup = false;
        for (var di = 0; di < events.length; di++) {
          if (events[di].type === 'moon' && events[di].daysUntil === meDays) { dup = true; break; }
        }
        if (dup) continue;
        events.push({
          name: me.name,
          emoji: me.emoji,
          type: 'moon',
          urgency: meDays <= 0 ? 'today' : (meDays === 1 ? 'tomorrow' : 'future'),
          daysUntil: meDays,
          date: me.date,
          dateText: _fmtDate(me.date),
          // desc empty: the day badge carries the label (dedupe).
          desc: '',
          detail: me.name + ' — great for night hikes and dark-sky planning.'
        });
      }

      // Category visibility filter (ne_cat_* localStorage keys, default on)
      events = events.filter(function (ev) {
        return isCategoryEnabled(ev.type);
      });

      // Chronological order: earliest event first.  Within the same
      // day, events with a concrete clock time sort before all-day
      // placeholders.  Category priority is intentionally dropped so
      // the list reads as a timeline rather than a significance ranking.
      events.sort(function (a, b) {
        var da = typeof a.daysUntil === 'number' ? a.daysUntil : 999;
        var db = typeof b.daysUntil === 'number' ? b.daysUntil : 999;
        if (da !== db) return da - db;
        // Same day — push events with a known time before all-day ones,
        // then sort by clock time ascending.
        var ta = a.date instanceof Date && !isNaN(a.date.getTime()) ? a.date.getTime() : 0;
        var tb = b.date instanceof Date && !isNaN(b.date.getTime()) ? b.date.getTime() : 0;
        return ta - tb;
      });

      events = events.slice(0, 8);

      var enriched = null;
      try {
        if (typeof window !== 'undefined' && window.AstroEventsService &&
            typeof window.AstroEventsService.getEnrichedSkyData === 'function') {
          if (!_cachedLoc) _cachedLoc = getLocation();
          enriched = window.AstroEventsService.getEnrichedSkyData(_cachedLoc);
        }
      } catch (_) {}

      // Light windows (golden/blue hour durations) from enrichedSky.
      var lightWindowsHtml = '';
      try {
        if (typeof window !== 'undefined' && window.AstroEventsService &&
            typeof window.AstroEventsService.computeHourDurations === 'function' && enriched) {
          var durations = window.AstroEventsService.computeHourDurations(enriched);
          if (durations) {
            var goldenTotal = (durations.goldenHours && durations.goldenHours.morningMinutes || 0) + (durations.goldenHours && durations.goldenHours.eveningMinutes || 0);
            var blueTotal = (durations.blueHours && durations.blueHours.morningMinutes || 0) + (durations.blueHours && durations.blueHours.eveningMinutes || 0);
            if (goldenTotal > 0 || blueTotal > 0) {
              lightWindowsHtml = '<div style="display:flex;gap:6px;margin-bottom:10px;flex-wrap:wrap;">';
              if (goldenTotal > 0) {
                lightWindowsHtml += '<span style="font-size:9px;font-weight:700;color:var(--text-primary,#f8fafc);background:rgba(251,191,36,0.12);border:1px solid rgba(251,191,36,0.3);padding:3px 8px;border-radius:999px;">✨ Golden hour ' + goldenTotal + ' min</span>';
              }
              if (blueTotal > 0) {
                lightWindowsHtml += '<span style="font-size:9px;font-weight:700;color:var(--text-primary,#f8fafc);background:rgba(96,165,250,0.12);border:1px solid rgba(96,165,250,0.3);padding:3px 8px;border-radius:999px;">🔵 Blue hour ' + blueTotal + ' min</span>';
              }
              lightWindowsHtml += '</div>';
            }
          }
        }
      } catch (_) {}

      // Tonight's observation targets: rendered INTO the single #nef-list
      // (user request) instead of the old separate #nef-obs block.
      var obsRecs2 = _nefObservationTargets(_cachedLoc);

      var listEl = slotEl.querySelector('#nef-list');
      if (listEl) {
        var lightWinEl = slotEl.querySelector('#nef-light-windows');
        if (lightWinEl) lightWinEl.innerHTML = lightWindowsHtml;
        if (events.length === 0 && obsRecs2.length === 0) {
          listEl.innerHTML = '<div style="text-align:center;padding:20px 0;font-size:11px;color:var(--text-tertiary,#64748b);">No upcoming events</div>';
        } else {
          var html = '';
          // Stable row index spans BOTH groups (timeline + observation rows)
          // so the action cards stay uniquely bound in the single list.
          var rowIdx = 0;
          var rowOpts = {
            showRemind: showRemind,
            labels: actionLabels,
            actionsLabel: _t('widget.nearEvents.rowActions', 'actions')
          };
          for (var j = 0; j < events.length; j++) {
            var ev = events[j];
            // Visibility applies to observing targets only — a sunrise or a
            // seasonal marker has no "visibility %" (see _NEF_NON_OBSERVING_TYPES).
            var visApplicable = _NEF_NON_OBSERVING_TYPES.indexOf(ev.type) === -1;
            var visScore = null;
            try {
              if (visApplicable && enriched && typeof window !== 'undefined' && window.ObservationMath &&
                  typeof window.ObservationMath.computeVisibilityScore === 'function') {
                var moonAlt = (enriched.moon && typeof enriched.moon.altitude === 'number') ? enriched.moon.altitude : 0;
                var moonIllum = (enriched.moon && typeof enriched.moon.illumination === 'number') ? enriched.moon.illumination : 0;
                visScore = window.ObservationMath.computeVisibilityScore({
                  altDeg: 55,
                  cloudCoverPct: (enriched.conditions && typeof enriched.conditions.cloudCoverPct === 'number') ? enriched.conditions.cloudCoverPct : 0,
                  humidityPct: (enriched.conditions && typeof enriched.conditions.humidityPct === 'number') ? enriched.conditions.humidityPct : 0,
                  bortleClass: (enriched.conditions && typeof enriched.conditions.bortleClass === 'number') ? enriched.conditions.bortleClass : 5,
                  moonIllumPct: moonIllum,
                  moonAltDeg: moonAlt
                });
              }
            } catch (_) {}
            var visHtml = visApplicable ? _visBarHtml(visScore ? visScore.score : null, visScore ? visScore.band : null) : '';
            var isSel = selectedEvent && ev.name === selectedEvent;
            var dayBadge = typeof ev.daysUntil === 'number'
              ? (ev.daysUntil === 0 ? _t('widget.nearEvents.today', 'Today') : (ev.daysUntil === 1 ? _t('widget.nearEvents.tomorrow', 'Tomorrow') : ev.daysUntil + 'd'))
              : '';
            // Kit action identity (names the reminder/calendar event): the
            // day label + event name, e.g. "Today · Sunrise".
            var itemLabel = ((ev.daysUntil === 0 ? _t('widget.nearEvents.today', 'Today') : _fmtDate(ev.date)) || '') + ' · ' + String(ev.name || '');
            var itemSub = String(ev.bestTime ? 'Best viewing: ' + ev.bestTime : (ev.detail || ev.desc || ''));
            // Unified "when" line (user request): the date — plus the clock
            // time when one is known — renders in the same spot on every row,
            // regardless of event type. Rendered by _nefRowHtml.
            var whenText = _nefWhenText(ev);
            // Event fire time (epoch ms) for the canonical kit's reminder +
            // calendar actions: event date + clock time when one exists (sun
            // rows carry "HH:MM"; dated events default to local midnight).
            var evBase = ev.date instanceof Date ? ev.date : (ev.date ? new Date(ev.date) : null);
            if (evBase && !isNaN(evBase.getTime())) {
              var evClock = parseTime(ev.time);
              if (evClock && !isNaN(evClock.getTime())) {
                ev.atMs = String(new Date(evBase.getFullYear(), evBase.getMonth(), evBase.getDate(),
                  evClock.getHours(), evClock.getMinutes(), 0, 0).getTime());
              } else {
                ev.atMs = String(new Date(evBase.getFullYear(), evBase.getMonth(), evBase.getDate(), 0, 0, 0, 0).getTime());
              }
            } else {
              ev.atMs = '';
            }
            // Single source for the row markup (head + action row inside the
            // same data-nef-row wrapper) — shared with tonight's targets below.
            html += _nefRowHtml({
              name: ev.name,
              emoji: ev.emoji,
              itemLabel: itemLabel,
              itemSub: itemSub,
              atMs: ev.atMs,
              whenText: whenText,
              dayBadge: dayBadge,
              desc: ev.desc,
              detail: ev.detail,
              visHtml: visHtml,
              extraHtml: '',
              bestTime: ev.bestTime,
              selected: isSel
            }, rowIdx++, rowOpts);
          }
          // Tonight's observation targets continue the SAME list (user
          // request): an in-list section header, then rows built by the same
          // _nefRowHtml — expandable, with the actions inside the row wrapper.
          if (obsRecs2.length > 0) {
            html += '<div style="font-size:8px;font-weight:800;letter-spacing:1px;text-transform:uppercase;color:var(--text-tertiary,#64748b);margin:8px 0 2px;">'
              + _esc(_t('widget.nearEvents.obsTargets', 'Observation targets')) + '</div>';
            for (var oi = 0; oi < obsRecs2.length; oi++) {
              html += _nefRowHtml(_nefObsRowModel(obsRecs2[oi], _cachedLoc), rowIdx++, rowOpts);
            }
          }
          listEl.innerHTML = html;
          // Canonical shared wiring (WeatherHazardCard kit): ONE delegated
          // listener per mount handles row toggles + both actions — Remind
          // schedules through NotificationCenter, calendar uses
          // globalExecuteCalendarAdd with an ICS download fallback (the
          // same seams the weather cards use). No per-row listeners.
          wireWeatherHazardCards(slotEl, actionLabels);
          // Bring the selected event into view (user request: tapping an
          // event opens the full panel with that event highlighted).
          if (selectedEvent && listEl.querySelector) {
            var selRow = listEl.querySelector('[data-nef-row="' + _esc(selectedEvent) + '"]');
            if (selRow && typeof selRow.scrollIntoView === 'function') {
              try { selRow.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (_) {}
            }
          }
        }
      }

      // (Observation targets are rendered into #nef-list above — the old
      // separate #nef-obs / #nef-obs-list container was removed on request.)
    });
  }

  function unmountNearEventsFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  function getLocation() {
    try {
      if (typeof window !== 'undefined' && window.appDataStore && window.appDataStore.getHomeLocation) {
        var loc = window.appDataStore.getHomeLocation();
        if (loc && loc.lat != null && loc.lon != null) return loc;
      }
    } catch (_) {}
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem('user_location_coords');
        if (raw) {
          var parsed = JSON.parse(raw);
          if (parsed && typeof parsed.lat === 'number' && typeof parsed.lon === 'number') return parsed;
        }
      }
    } catch (_) {}
    return { lat: 40.41, lon: -3.70, name: 'Current Location' };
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

  // Small i18n lookup for dynamic strings built after mount.
  function _t(key, fallback) {
    try {
      if (typeof window !== 'undefined' && window.i18nDict && window.i18nDict[key]) {
        var v = window.i18nDict[key][detectLocale()] || window.i18nDict[key].en;
        if (v != null && v !== '') return v;
      }
    } catch (_) {}
    return fallback || key;
  }

  // Short calendar label for an event date (e.g. "Sep 12").
  function _fmtDate(d) {
    if (!d) return '';
    var dt = d instanceof Date ? d : new Date(d);
    if (isNaN(dt.getTime())) return '';
    try {
      var s = dt.toLocaleDateString(detectLocale() === 'es' ? 'es-ES' : 'en-US', { month: 'short', day: 'numeric' });
      return s;
    } catch (_) { return String(dt.getMonth() + 1) + '/' + dt.getDate(); }
  }

  // Format RA in decimal degrees to "HHh MMm SSs".
  /**
   * Compact inline SVG altitude curve for a major solar-system object
   * over tonight (mirrors the NearEventsWidget helper so both surfaces
   * show the same curve). Uses ObservationMath.getPlanetAltitudeCurve.
   * Returns '' when unavailable or the body is not sun/moon/planet.
   */
  function _planetCurveHtml(ob, fetchLoc) {
    try {
      if (!ob || (ob.type !== 'sun' && ob.type !== 'moon' && ob.type !== 'planet')) return '';
      if (typeof window === 'undefined' || !window.ObservationMath ||
          typeof window.ObservationMath.getPlanetAltitudeCurve !== 'function') return '';
      var lat = Number(fetchLoc.lat);
      var lon = Number(fetchLoc.lon);
      if (!isFinite(lat) || !isFinite(lon)) return '';
      var curve = window.ObservationMath.getPlanetAltitudeCurve(ob.name, lat, lon, new Date());
      if (!curve || !curve.points || curve.points.length < 2) return '';
      var W = 96, H = 26, pad = 2;
      var alts = [];
      for (var i = 0; i < curve.points.length; i++) alts.push(curve.points[i].alt);
      var min = Math.min.apply(null, alts), max = Math.max.apply(null, alts);
      if (max - min < 2) { min -= 5; max += 5; }
      var span = (max - min) || 1;
      var pts = [];
      var steps = Math.max(2, Math.min(curve.points.length - 1, 48));
      for (var s = 0; s <= steps; s++) {
        var idx = Math.round(s * (curve.points.length - 1) / steps);
        var x = pad + (s / steps) * (W - 2 * pad);
        var y = H - pad - ((curve.points[idx].alt - min) / span) * (H - 2 * pad);
        pts.push(x.toFixed(1) + ',' + y.toFixed(1));
      }
      var horizonY = H - pad - ((0 - min) / span) * (H - 2 * pad);
      var peakLabel = '▲' + Math.round(curve.maxAlt) + '°';
      return '<div class="ne-planet-curve" title="' + _esc(ob.name + ' tonight · peak ' + curve.maxAlt + '°') + '" aria-label="' + _esc(ob.name + ' altitude curve, peak ' + curve.maxAlt + '°') + '" role="img">'
        + '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true">'
        +   '<line x1="0" y1="' + horizonY.toFixed(1) + '" x2="' + W + '" y2="' + horizonY.toFixed(1) + '" stroke="rgba(255,255,255,0.25)" stroke-width="1" stroke-dasharray="3 3"/>'
        +   '<polyline points="' + pts.join(' ') + '" fill="none" stroke="#38bdf8" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/>'
        +   '<circle cx="' + pts[pts.length - 1].split(',')[0] + '" cy="' + pts[pts.length - 1].split(',')[1] + '" r="2" fill="#38bdf8"/>'
        + '</svg>'
        + '<span class="ne-planet-curve-peak">' + peakLabel + '</span>'
        + '</div>';
    } catch (_) {
      return '';
    }
  }

  function _formatRA(raDeg) {
    if (raDeg == null || isNaN(raDeg)) return '—';
    var ra = ((raDeg % 360) + 360) % 360;
    var h = Math.floor(ra / 15);
    var m = Math.floor((ra / 15 - h) * 60);
    var s = Math.floor(((ra / 15 - h) * 60 - m) * 60);
    return h + 'h ' + m + 'm ' + s + 's';
  }

  // Format Dec in decimal degrees to "+DD° MM′ SS″".
  function _formatDec(decDeg) {
    if (decDeg == null || isNaN(decDeg)) return '—';
    var sign = decDeg >= 0 ? '+' : '-';
    var d = Math.abs(decDeg);
    var deg = Math.floor(d);
    var min = Math.floor((d - deg) * 60);
    var sec = Math.floor(((d - deg) * 60 - min) * 60);
    return sign + deg + '° ' + min + '′ ' + sec + '″';
  }

  function getSeasonInfo(date) {
    var m = date.getMonth();
    var y = date.getFullYear();
    var seasons = [
      { name: 'Spring Equinox', date: new Date(y, 2, 20), emoji: '🌱' },
      { name: 'Summer Solstice', date: new Date(y, 5, 20), emoji: '☀️' },
      { name: 'Autumn Equinox', date: new Date(y, 8, 22), emoji: '🍂' },
      { name: 'Winter Solstice', date: new Date(y, 11, 21), emoji: '❄️' }
    ];
    var current = null;
    var next = null;
    for (var i = 0; i < seasons.length; i++) {
      if (seasons[i].date <= date) current = seasons[i];
      if (!next && seasons[i].date > date) next = seasons[i];
    }
    if (!next) next = seasons[0];
    next.date = new Date(next.date.getFullYear() + 1, next.date.getMonth(), next.date.getDate());
    return { current: current, next: next };
  }

  function daysUntil(targetDate) {
    var now = new Date();
    now.setHours(0, 0, 0, 0);
    var target = new Date(targetDate);
    target.setHours(0, 0, 0, 0);
    return Math.max(0, Math.ceil((target - now) / (1000 * 60 * 60 * 24)));
  }

  // Parse a time value that may be a full ISO datetime OR a bare "HH:MM"
  // clock string (the weather provider hands sun times as "HH:MM").
  function parseTime(value) {
    if (!value) return null;
    try {
      if (typeof value === 'string' && /^\d{1,2}:\d{2}(:\d{2})?$/.test(value.trim())) {
        var parts = value.trim().split(':');
        var base = new Date();
        base.setHours(Number(parts[0]), Number(parts[1]), parts.length > 2 ? Number(parts[2]) : 0, 0);
        return base;
      }
      var d = new Date(value);
      if (isNaN(d.getTime())) return null;
      return d;
    } catch (_) { return null; }
  }

  function formatTime(isoStr) {
    var d = parseTime(isoStr);
    if (!d) return null;
    try {
      var h = d.getHours();
      var m = d.getMinutes();
      var ampm = h >= 12 ? 'PM' : 'AM';
      h = h % 12 || 12;
      return h + ':' + (m < 10 ? '0' : '') + m + ' ' + ampm;
    } catch (_) { return null; }
  }

  // Best-light window for sun events: offset minutes around the sun time,
  // rendered as "19:45 – 20:15 PM" when the anchor parses.
  function goldenWindow(value, offsetMin) {
    var d = parseTime(value);
    if (!d) return '';
    var s = new Date(d.getTime());
    s.setMinutes(s.getMinutes() + offsetMin);
    var e = new Date(d.getTime());
    e.setMinutes(e.getMinutes() - offsetMin);
    var lo = offsetMin < 0 ? s : d;
    var hi = offsetMin < 0 ? d : e;
    return formatTime(lo) + ' – ' + formatTime(hi);
  }

  function isCategoryEnabled(catKey) {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return true;
      return window.localStorage.getItem('ne_cat_' + catKey) !== 'false';
    } catch (_) { return true; }
  }
  function getMoonEvents(startDate, daysAhead) {
    var SYNODIC = 29.530588853;
    var KNOWN_FULL = Date.UTC(2000, 0, 21, 4, 40);
    var out = [];
    for (var i = 0; i <= daysAhead; i++) {
      var d = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i, 12, 0, 0);
      var elapsed = (d.getTime() - KNOWN_FULL) / 86400000;
      var phase = (((elapsed % SYNODIC) + SYNODIC) % SYNODIC) / SYNODIC;
      // The reference epoch is Full Moon; normalize to 0 = New Moon.
      phase = (phase + 0.5) % 1;
      if (phase < 0.025 || phase > 0.975) {
        out.push({ name: _t('widget.nearEvents.newMoon', 'New Moon'), emoji: '🌑', type: 'moon', date: d });
      } else if (Math.abs(phase - 0.5) < 0.025) {
        out.push({ name: _t('widget.nearEvents.fullMoon', 'Full Moon'), emoji: '🌕', type: 'moon', date: d });
      }
    }
    return out;
  }

  if (typeof window !== 'undefined') {
    window.NearEventsFullTemplate = null;
    window.mountNearEventsFull = mountNearEventsFull;
    window.unmountNearEventsFull = unmountNearEventsFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('NearEventsFull', { mount: mountNearEventsFull, unmount: unmountNearEventsFull });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountNearEventsFull, unmountNearEventsFull };
