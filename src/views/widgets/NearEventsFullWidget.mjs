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
      '<div style="padding:16px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">' +
        '<div style="display:flex;align-items:center;gap:10px;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));">' +
          '<span style="font-size:20px;">🔭</span>' +
          '<div style="flex:1;min-width:0;">' +
            '<div style="font-family:\'Sora\',sans-serif;font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);">Near Events</div>' +
            '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:1px;" data-bind="nef-sub">Celestial events, sun times, and seasonal markers</div>' +
          '</div>' +
        '</div>' +
        '<div id="nef-list" style="display:flex;flex-direction:column;gap:6px;">' +
          '<div style="text-align:center;padding:20px 0;font-size:11px;color:var(--text-tertiary,#64748b);">Loading events...</div>' +
        '</div>' +
        '<div id="nef-obs" style="margin-top:12px;display:none;">' +
          '<div style="font-size:8px;font-weight:800;letter-spacing:1px;text-transform:uppercase;color:var(--text-tertiary,#64748b);margin-bottom:6px;">Observation targets</div>' +
          '<div id="nef-obs-list" style="display:flex;flex-direction:column;gap:6px;"></div>' +
        '</div>' +
        '<button type="button" id="nef-open-celestial" style="display:flex;align-items:center;justify-content:center;gap:6px;width:100%;margin-top:12px;padding:9px 12px;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.35);border-radius:10px;color:var(--accent,#06b6d4);font-family:\'Inter\',sans-serif;font-size:10.5px;font-weight:800;letter-spacing:0.4px;cursor:pointer;transition:background .15s ease;" aria-label="Open full celestial outlook">🔭 ' + _esc(_t('widget.nearEvents.openCelestial', 'Open Celestial Outlook')) + ' →</button>' +
      '</div>';

    slotEl.innerHTML = html;

    // Open the full Celestial Outlook as a modal full-panel view (user
    // request 2026-09): globalShowPanel('celestial') routes through the
    // shared panel registry → CelestialOutlookPanel.getContent() →
    // globalShowSharedModal, so the rich outlook opens over the current
    // surface instead of swapping the rail panel underneath this one.
    var openCelestialBtn = slotEl.querySelector ? slotEl.querySelector('#nef-open-celestial') : null;
    if (openCelestialBtn && openCelestialBtn.addEventListener) {
      openCelestialBtn.addEventListener('click', function () {
        if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
          try { window.globalShowPanel('celestial'); } catch (_) {}
        }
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
    try {
      if (typeof window !== 'undefined' && window.API && typeof window.API.rpc === 'function') {
        var loc = getLocation();
        weatherPromise = Promise.resolve(
          window.cachedRpc('getCurrentWeather', { lat: loc.lat, lon: loc.lon, name: loc.name || '' }, 'live', false)
        ).then(function (res) {
          if (res === null || typeof res !== 'object' || res.error) return null;
          return res;
        }).catch(function () { return null; });
      }
    } catch (_) {}

    var astroPromise = Promise.resolve(null);
    try {
      if (typeof window !== 'undefined' && window.API && typeof window.API.rpc === 'function') {
        var loc2 = getLocation();
        astroPromise = Promise.resolve(
          window.cachedRpc('getAstroEventsData', { lat: loc2.lat, lon: loc2.lon, name: loc2.name || '' }, 'live', false)
        ).then(function (res) {
          if (res === null || typeof res !== 'object' || res.error) return null;
          return res;
        }).catch(function () { return null; });
      }
    } catch (_) {}

    Promise.all([weatherPromise, astroPromise]).then(function (results) {
      var weather = results[0];
      var astro = results[1];

      if (weather) {
        if (weather.sunrise) {
          var sunriseBest = goldenWindow(weather.sunrise, -30);
          events.push({
            name: 'Sunrise',
            emoji: '🌅',
            type: 'sun',
            urgency: 'today',
            daysUntil: 0,
            time: formatTime(weather.sunrise),
            bestTime: sunriseBest,
            date: parseTime(weather.sunrise),
            desc: 'Morning sun rises' + (sunriseBest ? ' · Best light ' + sunriseBest : ''),
            detail: 'Sunrise at ' + formatTime(weather.sunrise) + (sunriseBest ? '. Golden hour begins around ' + sunriseBest + ' — ideal for photography and wildlife viewing.' : '. Golden hour begins shortly after — ideal for photography and wildlife viewing.')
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
            desc: 'Evening sun sets' + (sunsetBest ? ' · Best light ' + sunsetBest : ''),
            detail: 'Sunset at ' + formatTime(weather.sunset) + (sunsetBest ? '. Evening golden hour runs ' + sunsetBest + ' — warm light for landscapes.' : '. Evening golden hour offers warm light for landscapes.')
          });
          // Golden hour (evening) row so the widget hero's "Golden Hour
          // (evening)" card maps to a matching highlighted row here.
          events.push({
            name: 'Golden Hour (evening)',
            emoji: '🌇',
            type: 'golden',
            urgency: 'today',
            daysUntil: 0,
            time: formatTime(weather.sunset),
            bestTime: sunsetBest,
            date: parseTime(weather.sunset),
            desc: 'Warm golden light' + (sunsetBest ? ' · Best ' + sunsetBest : ''),
            detail: sunsetBest ? 'Best golden-hour window: ' + sunsetBest + '. Warm light for landscapes and portraits.' : 'Evening golden hour offers warm light for landscapes.'
          });
        }
        if (weather.sunrise) {
          var ghMornBest = goldenWindow(weather.sunrise, -30);
          events.push({
            name: 'Golden Hour (morning)',
            emoji: '🌄',
            type: 'golden',
            urgency: 'today',
            daysUntil: 0,
            time: formatTime(weather.sunrise),
            bestTime: ghMornBest,
            date: parseTime(weather.sunrise),
            desc: 'Morning golden light' + (ghMornBest ? ' · Best ' + ghMornBest : ''),
            detail: ghMornBest ? 'Best golden-hour window: ' + ghMornBest + '. Ideal for photography and wildlife viewing.' : 'Golden hour begins shortly after sunrise.'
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
        var meLabel = meDays === 0 ? _t('widget.nearEvents.today', 'Today')
          : _t('widget.nearEvents.inDays', 'In {n} days').replace('{n}', meDays);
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

      // Significance first: rare events lead even when they are weeks away;
      // proximity remains the tie-breaker within each category.
      events.sort(function (a, b) {
        var pa = CATEGORY_PRIORITY[a.type] != null ? CATEGORY_PRIORITY[a.type] : 99;
        var pb = CATEGORY_PRIORITY[b.type] != null ? CATEGORY_PRIORITY[b.type] : 99;
        if (pa !== pb) return pa - pb;
        return (a.daysUntil || 0) - (b.daysUntil || 0);
      });

      events = events.slice(0, 8);

      var enriched = null;
      try {
        if (typeof window !== 'undefined' && window.AstroEventsService &&
            typeof window.AstroEventsService.getEnrichedSkyData === 'function') {
          var loc = getLocation();
          enriched = window.AstroEventsService.getEnrichedSkyData(loc);
        }
      } catch (_) {}

      var listEl = slotEl.querySelector('#nef-list');
      if (listEl) {
        if (events.length === 0) {
          listEl.innerHTML = '<div style="text-align:center;padding:20px 0;font-size:11px;color:var(--text-tertiary,#64748b);">No upcoming events</div>';
        } else {
          var html = '';
          for (var j = 0; j < events.length; j++) {
            var ev = events[j];
            var visScore = null;
            try {
              if (enriched && typeof window !== 'undefined' && window.ObservationMath &&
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
            var visHtml = '';
            if (visScore) {
              var band = visScore.band || 'moderate';
              visHtml = '<div style="display:inline-flex;align-items:center;gap:4px;margin-top:3px;">' +
                '<span style="font-size:7.5px;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.6px;font-weight:800;">Visibility</span>' +
                '<div style="width:36px;height:3px;background:rgba(255,255,255,0.08);border-radius:2px;overflow:hidden;">' +
                  '<div style="width:' + visScore.score + '%;height:100%;border-radius:2px;background:' +
                    (band === 'excellent' ? 'linear-gradient(90deg,#10b981,#34d399)' :
                     band === 'good' ? 'linear-gradient(90deg,#22d3ee,#67e8f9)' :
                     band === 'moderate' ? 'linear-gradient(90deg,#f59e0b,#fbbf24)' :
                     'linear-gradient(90deg,#ef4444,#f87171)') + '"></div>' +
                '</div>' +
                '<span style="font-size:8px;font-weight:800;color:var(--text-secondary,#94a3b8);min-width:22px;text-align:right;">' + visScore.score + '%</span>' +
              '</div>';
            }
            var isSel = selectedEvent && ev.name === selectedEvent;
            var dayBadge = ev.daysUntil === 0 ? _t('widget.nearEvents.today', 'Today') : (ev.daysUntil === 1 ? _t('widget.nearEvents.tomorrow', 'Tomorrow') : ev.daysUntil + 'd');
            // Kit action identity (names the reminder/calendar event): the
            // day label + event name, e.g. "Today · Sunrise".
            var itemLabel = ((ev.daysUntil === 0 ? _t('widget.nearEvents.today', 'Today') : _fmtDate(ev.date)) || '') + ' · ' + String(ev.name || '');
            var itemSub = String(ev.bestTime ? 'Best viewing: ' + ev.bestTime : (ev.detail || ev.desc || ''));
            var dateLine = (ev.daysUntil >= 1 && ev.dateText) ? '<div style="font-size:9.5px;font-weight:700;color:var(--text-tertiary,#64748b);line-height:1.4;margin-top:1px;">📅 ' + _esc(ev.dateText) + '</div>' : '';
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
            html += '<div data-nef-row="' + _esc(ev.name) + '" data-nef-idx="' + j + '">' +
              '<button type="button" class="row-head fcf-haz-item" aria-expanded="false" data-fcf-haz-toggle="1"' +
                ' data-fcf-haz-name="' + _esc(itemLabel) + '"' +
                ' data-fcf-haz-at="' + _esc(ev.atMs || '') + '"' +
                ' data-fcf-haz-sub="' + _esc(itemSub) + '"' +
                ' style="display:flex;align-items:flex-start;gap:10px;padding:10px 12px;background:' + (isSel ? 'rgba(6,182,212,0.14)' : 'rgba(255,255,255,0.03)') + ';border:1px solid ' + (isSel ? 'var(--accent,#06b6d4)' : 'var(--border-mockup,rgba(255,255,255,0.08))') + ';border-radius:10px;' + (isSel ? 'box-shadow:0 0 0 1px rgba(6,182,212,0.35), 0 0 18px rgba(6,182,212,0.18);' : '') + ';width:auto;box-sizing:border-box;text-align:left;">' +
              '<span style="font-size:18px;line-height:1;flex-shrink:0;">' + ev.emoji + '</span>' +
              '<div style="flex:1;min-width:0;">' +
                '<div style="display:flex;align-items:center;gap:6px;margin-bottom:2px;flex-wrap:wrap;">' +
                  '<span style="font-size:11px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Sora\',sans-serif;">' + _esc(ev.name) + '</span>' +
                  (ev.time ? '<span style="font-size:10px;color:var(--text-secondary,#94a3b8);">' + _esc(ev.time) + '</span>' : '') +
                  (ev.bestTime ? '<span style="font-size:9px;font-weight:700;color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);padding:1px 6px;border-radius:999px;">✨ ' + _esc(ev.bestTime) + '</span>' : '') +
                '</div>' +
                dateLine +
                (ev.desc ? '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);line-height:1.5;">' + _esc(ev.desc) + '</div>' : '') +
                (ev.detail ? '<div style="font-size:9.5px;color:var(--text-tertiary,#64748b);line-height:1.4;margin-top:2px;">' + _esc(ev.detail) + '</div>' : '') +
                visHtml +
                '</div>' +
              '</button>' +
              // Canonical tap-to-reveal action row (WeatherHazardCard kit):
              // hidden until the row above is tapped (aria-expanded), then
              // Remind (when notifications are available) + Add to calendar
              // render with the same chrome as the weather hazard cards.
              '<div class="fcf-haz-actions" role="group" aria-label="' + _esc(ev.name + ' actions') + '">' +
                (showRemind
                  ? '<button type="button" class="fcf-haz-act" data-fcf-haz-remind="1">🔔 ' + _esc(actionLabels.remind) + '</button>'
                  : '') +
                '<button type="button" class="fcf-haz-act" data-fcf-haz-cal="1">📅 ' + _esc(actionLabels.cal) + '</button>' +
              '</div>' +
            '</div>';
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

      // Observation targets (catalog-based recommendations).
      var obsContainer = slotEl.querySelector('#nef-obs');
      var obsListEl2 = slotEl.querySelector('#nef-obs-list');
      if (obsContainer && obsListEl2) {
        try {
          var obsRecs2 = [];
          if (typeof window !== 'undefined' && window.ObservationMath &&
              typeof window.ObservationMath.buildObservationRecommendations === 'function') {
            var loc3 = getLocation();
            var enriched2 = null;
            if (typeof window !== 'undefined' && window.AstroEventsService &&
                typeof window.AstroEventsService.getEnrichedSkyData === 'function') {
              enriched2 = window.AstroEventsService.getEnrichedSkyData(loc3);
            }
            obsRecs2 = window.ObservationMath.buildObservationRecommendations({
              lat: loc3.lat,
              lon: loc3.lon,
              preset: 'naked-eye',
              enriched: enriched2,
              limit: 5
            });
          }
          if (obsRecs2.length > 0) {
            obsContainer.style.display = 'block';
            var obsHtml2 = '';
            for (var k = 0; k < obsRecs2.length; k++) {
              var ob2 = obsRecs2[k];
              var vis2 = ob2.visibilityScore || {};
              var band2 = vis2.band || 'moderate';
              var score2 = vis2.score != null ? vis2.score : 0;
              var typeLabel2 = ob2.type === 'planet' ? 'Planet' : (ob2.type === 'galaxy' ? 'Galaxy' : (ob2.type === 'nebula' ? 'Nebula' : (ob2.type === 'star' ? 'Star' : ob2.type)));
              var meta2 = [];
              if (ob2._alt != null) meta2.push('Alt ' + Math.round(ob2._alt) + '°');
              if (ob2._az != null) meta2.push('Az ' + Math.round(ob2._az) + '°');
              if (ob2.magnitude != null) meta2.push(ob2.magnitude + ' mag');
              if (ob2._airmass != null && ob2._airmass < 99) meta2.push('Airmass ' + ob2._airmass.toFixed(1));
              meta2.push(typeLabel2 + (ob2.constellation ? ' · ' + ob2.constellation : ''));
              obsHtml2 += '<div style="display:flex;align-items:flex-start;gap:10px;padding:10px 12px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:10px;">' +
                '<span style="font-size:18px;line-height:1;flex-shrink:0;">' + (ob2.emoji || '✨') + '</span>' +
                '<div style="flex:1;min-width:0;">' +
                  '<div style="display:flex;align-items:center;gap:6px;margin-bottom:2px;">' +
                    '<span style="font-size:11px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Sora\',sans-serif;">' + _esc(ob2.displayName || ob2.name) + '</span>' +
                  '</div>' +
                  '<div style="font-size:9px;color:var(--text-tertiary,#64748b);line-height:1.4;">' + _esc(meta2.join(' · ')) + '</div>' +
                  '<div style="display:inline-flex;align-items:center;gap:4px;margin-top:3px;">' +
                    '<span style="font-size:7.5px;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.6px;font-weight:800;">Visibility</span>' +
                    '<div style="width:36px;height:3px;background:rgba(255,255,255,0.08);border-radius:2px;overflow:hidden;">' +
                      '<div style="width:' + score2 + '%;height:100%;border-radius:2px;background:' +
                        (band2 === 'excellent' ? 'linear-gradient(90deg,#10b981,#34d399)' :
                         band2 === 'good' ? 'linear-gradient(90deg,#22d3ee,#67e8f9)' :
                         band2 === 'moderate' ? 'linear-gradient(90deg,#f59e0b,#fbbf24)' :
                         'linear-gradient(90deg,#ef4444,#f87171)') + '"></div>' +
                    '</div>' +
                    '<span style="font-size:8px;font-weight:800;color:var(--text-secondary,#94a3b8);min-width:22px;text-align:right;">' + score2 + '%</span>' +
                  '</div>' +
                '</div>' +
              '</div>';
            }
            obsListEl2.innerHTML = obsHtml2;
          } else {
            obsContainer.style.display = 'none';
          }
        } catch (_) {
          if (obsContainer) obsContainer.style.display = 'none';
        }
      }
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

  // ── Category registry (priority + filter keys) — mirrors the widget ──
  var CATEGORY_PRIORITY = {
    eclipse: 10, moon: 20, meteor: 30, sun: 40, golden: 50, season: 60, planet: 70, neo: 80
  };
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
