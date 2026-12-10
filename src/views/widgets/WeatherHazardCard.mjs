/**
 * WeatherHazardCard.mjs — SHARED hazard action card (fcf-haz-card).
 * ====================================================================
 *
 * One hazard-card kit used by BOTH weather surfaces (user request):
 *   - the compact dashboard Forecast widget (Today view hazard list)
 *   - the Forecast Detail panel (per-day hazards section)
 *
 * Everything the card needs lives here so neither widget re-implements the
 * chrome, the Remind / Add-to-calendar actions, or the delegated wiring:
 *
 *   WEATHER_HAZARD_CARD_CSS  — the fcf-haz-* card styles (each widget embeds
 *                              the string into its own self-contained sheet)
 *   weatherHazardListHtml    — markup for one hazard's action card(s)
 *   wireWeatherHazardCards   — ONE delegated listener per host (toggle the
 *                              action row, Remind me via NotificationCenter,
 *                              Add to calendar via globalExecuteCalendarAdd
 *                              with an ICS download fallback)
 *   hazardFireMs             — resolve a hazard's "around HH:MM" to epoch ms
 *                              from the owning forecast day
 *   hazardRemindersAvailable — notifications plugin gate (same rule the
 *                              reminder buttons render under everywhere)
 *
 * Pure module: NO imports, NO window.* writes at module scope. Consumers own
 * their i18n and pass the resolved labels in (the widget keys live in the
 * widget.* namespace of the shared TD_ATTR_BRIDGE_DICT catalog).
 *
 * NO `export default` — named exports only, imported by the forecast
 * widgets as `/js/widgets/WeatherHazardCard.mjs` (mirrored by the build).
 */

  'use strict';

  // ── Shared hazard-card CSS ────────────────────────────────────
  // The card chrome + list stack. Severity colors: yellow = caution,
  // red = severe. Consumers keep their own section shell / heading styles.
  export const WEATHER_HAZARD_CARD_CSS = ''
    + '.fcf-haz-list{display:flex;flex-direction:column;gap:7px;margin-top:0;}'
    + '.fcf-haz-list[hidden]{display:none;}'
    + '.fcf-haz-card{border-radius:10px;background:rgba(245,158,11,0.11);border:1px solid rgba(245,158,11,0.35);overflow:hidden;}'
    + '.fcf-haz-card.red{background:rgba(239,68,68,0.13);border-color:rgba(239,68,68,0.45);box-shadow:0 0 16px rgba(239,68,68,0.15);}'
    + '.fcf-haz-item{display:flex;align-items:flex-start;gap:8px;width:100%;margin:0;padding:10px 12px;border:0;background:none;color:var(--text-primary,#f8fafc);font-family:inherit;font-size:11.5px;font-weight:800;line-height:1.35;cursor:pointer;text-align:left;transition:filter 0.15s ease;}'
    + '.fcf-haz-item:hover{filter:brightness(1.15);}'
    + '.fcf-haz-item:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:-2px;}'
    + '.fcf-haz-sev{flex-shrink:0;font:850 10px var(--font-mono,monospace);letter-spacing:0.04em;text-transform:uppercase;padding:2px 6px;margin-top:1px;border-radius:5px;background:rgba(245,158,11,0.25);color:#f59e0b;white-space:nowrap;}'
    + '.fcf-haz-card.red .fcf-haz-sev{background:rgba(239,68,68,0.25);color:#ef4444;}'
    + '.fcf-haz-ico{flex-shrink:0;font-size:15px;line-height:1.2;margin-top:1px;filter:drop-shadow(0 0 5px rgba(0,0,0,0.3));}'
    + '.fcf-haz-txt{flex:1;min-width:0;}'
    // Graded embedded values (user request): the °C / km/h / % figures inside
    // the copy are colored by the same scales the forecast cards use — temp
    // grades (≤0 freezing … >30 hot) and the WT_HAZ warn/severe thresholds
    // for wind (≥40 / ≥45) and rain (≥60 / ≥80) — so a Heatwave card's 39°C
    // reads hot-red while a Freezing low card's -2°C reads ice-blue.
    + '.fcf-hz-val{white-space:nowrap;font-weight:850;}'
    + '.fcf-hz-grade-freezing{color:#7dd3fc}.fcf-hz-grade-cold{color:#60a5fa}.fcf-hz-grade-mild{color:#cbd5e1}.fcf-hz-grade-warm{color:#fbbf24}.fcf-hz-grade-hot{color:#f87171}.fcf-hz-grade-warn{color:#fbbf24}.fcf-hz-grade-severe{color:#f87171}'
    + '.fcf-haz-time{flex-shrink:0;font:700 10px var(--font-mono,monospace);color:var(--text-secondary,#94a3b8);margin-top:2px;white-space:nowrap;}'
    + '.fcf-haz-actions{display:none;gap:6px;padding:2px 12px 10px 40px;}'
    // Reveal rule is a plain sibling relation (not scoped to .fcf-haz-card):
    // hosts that reuse the kit WITHOUT the hazard card wrapper (Celestial Outlook
    // event rows) get the same tap-to-reveal behavior — the actions div is
    // always the adjacent sibling of its toggle item.
    + '.fcf-haz-item[aria-expanded="true"] + .fcf-haz-actions{display:flex;flex-wrap:wrap;}'
    + '.fcf-haz-act{display:inline-flex;align-items:center;gap:5px;flex-shrink:0;margin:0;padding:4px 10px;border-radius:999px;border:1px solid rgba(255,255,255,0.18);background:rgba(0,0,0,0.25);color:var(--text-secondary,#94a3b8);font-size:10px;font-weight:800;cursor:pointer;width:auto;box-sizing:border-box;transition:all 0.15s ease;}'
    + '.fcf-haz-act .ul-ico-svg,.fcf-haz-act svg{width:12px;height:12px;stroke:currentColor;fill:none;flex-shrink:0;}'
    + '.fcf-haz-act:hover{background:rgba(255,255,255,0.1);color:var(--text-primary,#f8fafc);}'
    + '.fcf-haz-act.scheduled{color:var(--success,#10b981);border-color:rgba(16,185,129,0.4);}';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /** Strip any provider markup from a hazard text (plain copy for attrs). */
  export function hazardTextPlain(text) {
    return String(text == null ? '' : text).replace(/<[^>]+>/g, '');
  }

  // Color grade for an embedded °C / km/h / % figure (user request: "color
  // grade the degrees too"). Temps reuse the forecast temp scale (≤0
  // freezing … >30 hot); wind and rain reuse the WT_HAZ severity thresholds
  // (wind ≥40 warn / ≥45 severe; rain ≥60 warn / ≥80 severe) so the number's
  // color always agrees with the card's red/yellow severity chip.
  function _hazGradeClass(value, unit) {
    if (unit === '°C') {
      if (value <= 0) return 'freezing';
      if (value <= 10) return 'cold';
      if (value <= 20) return 'mild';
      if (value <= 30) return 'warm';
      return 'hot';
    }
    if (unit === 'km/h') {
      if (value < 40) return 'mild';
      if (value < 45) return 'warn';
      return 'severe';
    }
    if (unit === '%') {
      if (value < 60) return 'mild';
      if (value < 80) return 'warn';
      return 'severe';
    }
    return 'mild';
  }

  /**
   * Escaped card copy with every embedded value wrapped in its graded span
   * (e.g. "Heatwave up to <span class=fcf-hz-val …>39°C</span> around 17:00").
   * All non-value copy stays escaped; values are digits + a unit, so this is
   * safe at the innerHTML boundary.
   */
  export function hazardTextMarkup(text) {
    var parts = String(hazardTextPlain(text)).split(/(-?\d+(?:\.\d+)?(?:\s*km\/h|°C|%))/g);
    var out = '';
    for (var i = 0; i < parts.length; i++) {
      var seg = parts[i];
      if (!seg) continue;
      var m = String(seg).match(/^(-?\d+(?:\.\d+)?)\s*(km\/h|°C|%)$/);
      if (m) {
        // '48 km/h' keeps its space INSIDE the graded token so the nowrap
        // value + unit never break across lines.
        out += '<span class="fcf-hz-val fcf-hz-grade-' + _hazGradeClass(parseFloat(m[1]), m[2]) + '">'
          + _esc(m[1]) + (m[2] === 'km/h' ? ' ' : '') + _esc(m[2]) + '</span>';
      } else {
        out += _esc(seg);
      }
    }
    return out;
  }

  // Scenario icon for a hazard row (user request: "if heatwave can we add a
  // heatwave icon… cover other scenarios like cold, windy etc"). Prefers the
  // hazard's own ico (forecastDayHazard ships 🥵/🥶/💨/🌧️), then infers one
  // from the copy so callers passing bare { text, time } still get an icon.
  function _hazIco(hz, plainTxt) {
    var ico = hz && hz.ico ? String(hz.ico) : '';
    if (ico && ico !== '⚠️') return ico;
    var t = String(plainTxt || '').toLowerCase();
    if (t.indexOf('heat') !== -1) return '🥵';
    if (t.indexOf('freez') !== -1 || t.indexOf('cold') !== -1) return '🥶';
    if (t.indexOf('gust') !== -1 || t.indexOf('wind') !== -1) return '💨';
    if (t.indexOf('snow') !== -1) return '❄️';
    if (t.indexOf('thunder') !== -1 || t.indexOf('storm') !== -1) return '⛈️';
    if (t.indexOf('rain') !== -1) return '🌧️';
    return '⚠️';
  }

  /**
   * Resolve a hazard's fire time ("HH:MM…") to epoch ms from the forecast
   * day's own date. Returns '' when the day or time can't be pinned — the
   * reminder action then falls back to "in one hour".
   */
  export function hazardFireMs(day, timeStr) {
    var base = null;
    if (day && typeof day.dt === 'number') base = new Date(day.dt * 1000);
    else if (day && day.dateISO) { try { base = new Date(day.dateISO); } catch (_) {} }
    if (!base || isNaN(base.getTime())) return '';
    var m = String(timeStr || '').match(/^(\d{2}):(\d{2})/);
    if (!m) return '';
    var d = new Date(base.getFullYear(), base.getMonth(), base.getDate(),
      parseInt(m[1], 10), parseInt(m[2], 10), 0);
    return String(d.getTime());
  }

  /** Notifications plugin gate: center present + plugin not disabled. */
  export function hazardRemindersAvailable() {
    try {
      if (typeof window === 'undefined') return false;
      if (!window.NotificationCenter || typeof window.NotificationCenter.scheduleEvent !== 'function') return false;
      var v = window.localStorage && window.localStorage.getItem('plugin_notifications');
      return v !== 'false';
    } catch (_) { return false; }
  }

  /**
   * Visible body copy for a hazard row: the canonical text minus its trailing
   * clock phrase ("around 20:00" / "near 06:00") when the row ALSO shows a
   * dedicated .fcf-haz-time chip — the time must not be printed twice (user
   * request). Without a chip time the full copy stays intact. Only strips a
   * sentence-final "around|near HH:MM", never a time inside the claim.
   */
  function _hazBodyText(text, time) {
    var plain = hazardTextPlain(text);
    if (time) {
      plain = String(plain).replace(/\s*(?:around|near)\s+\d{1,2}:\d{2}\s*$/i, '').trim();
    }
    return plain;
  }

  /**
   * Build the innerHTML of one `.fcf-haz-list`: one action card per hazard.
   *
   * @param {object} hazard — forecastDayHazard result:
   *        { severity: 'red'|'yellow'|null, hazards: [{ ico, text, time }] }
   *        (ico is optional — bare { text, time } entries infer one from
   *        the copy: 🥵 heat / 🥶 cold / 💨 wind / 🌧️ rain …)
   * @param {object} ctx — { name (day label for the event), atMsFor(hz) →
   *        fire-time ms, showRemind (bool), labels: { severe, caution,
   *        remind, cal, reminderSet, eventAdded, eventFailed, icsSaved,
   *        icsFailed, noTime, idPrefix, titlePrefix, icon } }
   * @returns {string} cards only (no .fcf-haz-list wrapper — callers place
   *          them into their own list container).
   */
  export function weatherHazardListHtml(hazard, ctx) {
    if (!hazard || !Array.isArray(hazard.hazards) || !hazard.hazards.length) return '';
    ctx = ctx || {};
    var labels = ctx.labels || {};
    var severity = hazard.severity === 'red' ? 'red' : 'yellow';
    var sevWord = severity === 'red'
      ? (labels.severe || 'Severe')
      : (labels.caution || 'Caution');
    var html = '';
    for (var j = 0; j < hazard.hazards.length; j++) {
      var hz = hazard.hazards[j];
      if (!hz) continue;
      var txt = hazardTextPlain(hz.text);
      if (!txt) continue;
      // The full copy (incl. the time phrase) stays on the data attrs — it
      // names the reminder/calendar event; only the VISIBLE text drops the
      // phrase the time chip already carries.
      var name = ((ctx.name || '') + ' · ' + txt);
      var atMs = (typeof ctx.atMsFor === 'function') ? String(ctx.atMsFor(hz) || '') : '';
      var cardSev = hz.displaySeverity || hz.severity || severity;
      var cardSevClass = (cardSev === 'red') ? 'red' : 'yellow';
      var cardSevWord = (cardSevClass === 'red')
        ? (labels.severe || 'Severe')
        : (labels.caution || 'Caution');
      var noteHtml = hz.note ? ('<span class="fcf-haz-note" style="display:block;font-size:10px;font-weight:600;opacity:0.85;margin-top:2px;">' + _esc(hz.note) + '</span>') : '';
      var actionsOpen = !!ctx.actionsOpen;
      html += '<div class="fcf-haz-card ' + cardSevClass + (hz.outsideTrip ? ' outside-trip' : '') + '">' +
        '<button type="button" class="fcf-haz-item" aria-expanded="' + (actionsOpen ? 'true' : 'false') + '" data-fcf-haz-toggle="1"' +
        ' data-fcf-haz-name="' + _esc(name) + '"' +
        ' data-fcf-haz-at="' + _esc(atMs) + '"' +
        ' data-fcf-haz-sub="' + _esc(txt) + '">' +
        '<span class="fcf-haz-sev">' + _esc(cardSevWord) + '</span>' +
        '<span class="fcf-haz-ico" aria-hidden="true">' + _hazIco(hz, txt) + '</span>' +
        '<span class="fcf-haz-txt">' + hazardTextMarkup(_hazBodyText(hz.text, hz.time)) + noteHtml + '</span>' +
        (hz.time ? '<span class="fcf-haz-time">' + _esc(String(hz.time)) + '</span>' : '') +
        '</button>' +
        '<div class="fcf-haz-actions" role="group" aria-label="' + _esc(txt + ' actions') + '">' +
        (ctx.showRemind
          ? '<button type="button" class="fcf-haz-act" data-fcf-haz-remind="1"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 7-3 7h18s-3 0-3-7"></path><path d="M13.7 21a2 2 0 0 1-3.4 0"></path></svg><span>' + _esc(labels.remind || 'Remind me') + '</span></button>'
          : '') +
        '<button type="button" class="fcf-haz-act" data-fcf-haz-cal="1"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3.5" y="5" width="17" height="15.5" rx="2"></rect><path d="M3.5 10h17"></path><path d="M8 3v4"></path><path d="M16 3v4"></path></svg><span>' + _esc(labels.calGoogle || labels.cal || 'Add to Google Calendar') + '</span></button>' +
        (ctx.showInternalCal
          ? '<button type="button" class="fcf-haz-act" data-fcf-haz-cal-internal="1"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3.5" y="5" width="17" height="15.5" rx="2"></rect><path d="M3.5 10h17"></path><path d="M8 3v4"></path><path d="M16 3v4"></path><path d="M12 14v4"></path><path d="M10 16h4"></path></svg><span>' + _esc(labels.calInternal || 'Add to calendar') + '</span></button>'
          : '') +
        '</div></div>';
    }
    return html;
  }

  // The action row (.fcf-haz-actions) is a SIBLING of the toggle row
  // (.fcf-haz-item) inside each .fcf-haz-card — the hazard data attributes
  // live on the item. closest('.fcf-haz-item') from an action button walks
  // UP the tree and never finds a sibling, so action buttons must resolve
  // through the owning card instead (user report: "add to calendar doesn't
  // work" — fixed by walking card → sibling item).
  function _hazItemForAction(node) {
    var card = node && typeof node.closest === 'function' ? node.closest('.fcf-haz-card') : null;
    return (card && typeof card.querySelector === 'function') ? card.querySelector('.fcf-haz-item') : null;
  }

  function _toast(message, level) {
    if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
      window.globalShowToast(message, level || 'success');
    }
  }

  // Remind action: schedule through NotificationCenter (the same seam the
  // timeline widgets use). Flips the button to a ✓ scheduled state.
  function _scheduleReminder(item, button, labels) {
    var nc = typeof window !== 'undefined' ? window.NotificationCenter : null;
    if (!nc || typeof nc.scheduleEvent !== 'function') {
      _toast(labels.reminderFailed || 'Reminders are not available right now', 'warning');
      return;
    }
    var atMs = Number(item.getAttribute && item.getAttribute('data-fcf-haz-at'));
    var name = (item.getAttribute && item.getAttribute('data-fcf-haz-name')) || 'Hazard alert';
    var sub = (item.getAttribute && item.getAttribute('data-fcf-haz-sub')) || '';
    // Host-ownable schedule id + event title (Celestial Outlook reuses this kit
    // for celestial events, whose reminders must not be titled "Weather
    // hazard:"): titlePrefix labels the event kind, idPrefix keeps the
    // schedule ids in the host's own namespace so both hosts' ids stay
    // unique even when a name collides. Defaults preserve weather behavior.
    var idPrefix = labels.idPrefix || 'forecast-hazard|';
    var titlePrefix = labels.titlePrefix != null ? labels.titlePrefix : 'Weather hazard: ';
    var scheduled = nc.scheduleEvent({
      id: idPrefix + name,
      atMs: isFinite(atMs) ? atMs : Date.now() + 3600000,
      title: titlePrefix + name,
      body: sub,
      icon: labels.icon || '⚠️'
    });
    // scheduleEvent returns false when the center rejected the schedule
    // (past time, tier/plugin/pref gate, storage failure). Silent for the
    // weather hosts' established behavior; hosts that pass a
    // `reminderFailed` label get an honest toast instead of a dead button.
    if (!scheduled) {
      if (labels.reminderFailed) _toast(labels.reminderFailed, 'warning');
      return;
    }
    if (button.classList) button.classList.add('scheduled');
    button.textContent = '✓ ' + (labels.reminderSet || 'Reminder set');
  }

  // Add-to-calendar: canonical Google Calendar seam with an ICS download
  // fallback (same pattern as CelestialOutlookPanel / timeline widgets).
  function _addToGoogleCalendar(item, labels) {
    var name = (item.getAttribute && item.getAttribute('data-fcf-haz-name')) || 'Weather hazard';
    var atMs = Number(item.getAttribute && item.getAttribute('data-fcf-haz-at'));
    if (!isFinite(atMs)) {
      _toast(labels.noTime || 'Hazard time unavailable — try another day', 'warning');
      return;
    }
    var description = (item.getAttribute && item.getAttribute('data-fcf-haz-sub')) || '';
    try {
      if (typeof window !== 'undefined' && typeof window.globalExecuteCalendarAdd === 'function') {
        window.globalExecuteCalendarAdd(null, name, new Date(atMs).toISOString(), {
          type: 'weather', description: description, location: ''
        });
        _toast(labels.eventAdded || 'Event added to calendar', 'success');
      } else {
        _downloadIcs(name, atMs, description, labels);
      }
    } catch (_) {
      _toast(labels.eventFailed || 'Failed to add event to calendar', 'error');
    }
  }

  // Add to internal Trip Dialed calendar (PlannedTrips).
  function _addToInternalCalendar(item, labels) {
    var PT = (typeof window !== 'undefined' && window.PlannedTrips) ? window.PlannedTrips : null;
    if (!PT || typeof PT.save !== 'function') {
      _toast(labels.calInternalUnavailable || 'Calendar is not available right now', 'warning');
      return;
    }
    var name = (item.getAttribute && item.getAttribute('data-fcf-haz-name')) || 'Weather hazard';
    var atMs = Number(item.getAttribute && item.getAttribute('data-fcf-haz-at'));
    if (!isFinite(atMs)) {
      _toast(labels.noTime || 'Hazard time unavailable — try another day', 'warning');
      return;
    }
    var evDate = new Date(atMs);
    var y = evDate.getFullYear();
    var m = String(evDate.getMonth() + 1).padStart(2, '0');
    var d = String(evDate.getDate()).padStart(2, '0');
    var iso = y + '-' + m + '-' + d;
    try {
      var existing = (typeof PT.list === 'function') ? PT.list() : [];
      for (var i = 0; i < existing.length; i++) {
        var ex = existing[i];
        if (ex && ex.startDate === iso && String(ex.name || '') === String(name)) {
          _toast(labels.calInternalAdded || 'Added to calendar', 'info');
          return;
        }
      }
    } catch (_) {}
    var saved = PT.save({
      name: name,
      startDate: iso,
      endDate: iso,
      type: 'trip',
      description: (item.getAttribute && item.getAttribute('data-fcf-haz-sub')) || 'Weather hazard from Trip Dialed'
    });
    if (saved) _toast(labels.calInternalAdded || 'Added to calendar', 'success');
    else _toast(labels.calInternalUnavailable || 'Calendar is not available right now', 'warning');
  }

  function _downloadIcs(name, atMs, description, labels) {
    try {
      var dt = new Date(atMs);
      var pad = function (n) { return n < 10 ? '0' + n : n; };
      var dtStr = dt.getFullYear() + pad(dt.getMonth() + 1) + pad(dt.getDate()) + 'T' + pad(dt.getHours()) + pad(dt.getMinutes()) + '00';
      var desc = description ? '\nDESCRIPTION:' + String(description).replace(/\n/g, '\\n') : '';
      var ics = 'BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nDTSTART:' + dtStr + '\nSUMMARY:' + String(name).replace(/[\r\n]/g, ' ') + desc + '\nEND:VEVENT\nEND:VCALENDAR';
      var blob = new Blob([ics], { type: 'text/calendar' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = String(name).replace(/[^a-z0-9]/gi, '_') + '.ics';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      _toast(labels.icsSaved || 'Calendar event downloaded', 'success');
    } catch (_) {
      _toast(labels.icsFailed || 'Failed to create calendar event', 'error');
    }
  }

  /**
   * Wire one delegated click handler per host element (the widget slot). The
   * handler survives re-renders (no per-card listeners); the LATEST labels
   * are read off the host at click time so a refresh keeps localization
   * current without stacking a second listener.
   *
   * Clicks: card row toggles its action row; actions delegate to Remind /
   * Add-to-calendar (resolve the data item through the owning card).
   */
  export function wireWeatherHazardCards(hostEl, labels) {
    if (!hostEl || typeof hostEl.addEventListener !== 'function') return;
    hostEl.__fcfHazardCardLabels = labels || null;
    if (hostEl.__fcfHazardCardsWired) return;
    hostEl.__fcfHazardCardsWired = true;
    hostEl.addEventListener('click', function (ev) {
      var lab = hostEl.__fcfHazardCardLabels || {};
      var target = ev && ev.target;
      if (!target || typeof target.closest !== 'function') return;
      var toggle = target.closest('[data-fcf-haz-toggle]');
      if (toggle) {
        if (ev.preventDefault) ev.preventDefault();
        if (ev.stopPropagation) ev.stopPropagation();
        var open = toggle.getAttribute('aria-expanded') === 'true';
        toggle.setAttribute('aria-expanded', open ? 'false' : 'true');
        return;
      }
      var remind = target.closest('[data-fcf-haz-remind]');
      if (remind) {
        if (ev.preventDefault) ev.preventDefault();
        if (ev.stopPropagation) ev.stopPropagation();
        var item = _hazItemForAction(remind);
        if (item) _scheduleReminder(item, remind, lab);
        return;
      }
      var cal = target.closest('[data-fcf-haz-cal]');
      if (cal) {
        if (ev.preventDefault) ev.preventDefault();
        if (ev.stopPropagation) ev.stopPropagation();
        var item2 = _hazItemForAction(cal);
        if (item2) _addToGoogleCalendar(item2, lab);
        return;
      }
      var calInternal = target.closest('[data-fcf-haz-cal-internal]');
      if (calInternal) {
        if (ev.preventDefault) ev.preventDefault();
        if (ev.stopPropagation) ev.stopPropagation();
        var item3 = _hazItemForAction(calInternal);
        if (item3) _addToInternalCalendar(item3, lab);
      }
    });
  }
