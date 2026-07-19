/**
 * LunarForecastPanel — P5.4 / P.1 PR-N — inspector-slot adapter for Lunar Forecast.
 * ===================================================================================
 *
 * Renders the moon forecast into the inspector slot, mirroring the dashboard
 * mockup's #sheet-lunar:
 *   - Condensed: current-phase card (icon, phase + illumination%, moonrise/set
 *     hint) + a 10-night illumination strip + best dark-sky windows.
 *   - Full: same current-phase card + a 20-day phase calendar strip + a
 *     dark-sky callout listing the next New-Moon windows.
 *
 * All values are derived from a synodic-month model (reference new moon
 * 2024-01-11T11:57Z, period 29.53059 days) so the panel is self-contained and
 * needs no server round-trip — the full dialog (globalOpenLunarForecastInline)
 * provides the location-accurate moonrise/moonset times.
 *
 * P.1: Removed auto-call to globalOpenLunarForecastInline (opens in the
 * permanently hidden #setup-view). Content now renders in the inspector slot.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js, src/panels/panel-content.tests.js
 */

var LUNAR_FORECAST_PANEL_ID = 'lunar';

var _LUNAR_MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
var _LUNAR_REF_NEW_MOON = Date.UTC(2024, 0, 11, 11, 57, 0); // 2024-01-11T11:57Z
var _LUNAR_SYNODIC_MS = 29.53059 * 24 * 3600 * 1000;

/** Fractional age (0..1) of the moon at a given epoch ms. 0 = new, 0.5 = full. */
function _lunarFrac(ms) {
  var f = ((ms - _LUNAR_REF_NEW_MOON) % _LUNAR_SYNODIC_MS) / _LUNAR_SYNODIC_MS;
  if (f < 0) f += 1;
  return f;
}

/** Illumination percent (0..100) for a fractional age. */
function _lunarIllum(frac) {
  return Math.round((1 - Math.cos(2 * Math.PI * frac)) / 2 * 100);
}

/** Phase name for a fractional age. */
function _lunarPhaseName(frac) {
  var names = ['New Moon', 'Waxing Crescent', 'First Quarter', 'Waxing Gibbous',
    'Full Moon', 'Waning Gibbous', 'Last Quarter', 'Waning Crescent'];
  return names[Math.round(frac * 8) % 8];
}

/** Emoji glyph for a fractional age. */
function _lunarGlyph(frac) {
  var glyphs = ['🌑', '🌒', '🌓', '🌔', '🌕', '🌖', '🌗', '🌘'];
  return glyphs[Math.round(frac * 8) % 8];
}

/** Short CSS-ish phase class name for the mini strip cells. */
function _lunarCellClass(frac) {
  var classes = ['new', 'wax-cres', 'first-q', 'wax-gib', 'full', 'wan-gib', 'last-q', 'wan-cres'];
  return classes[Math.round(frac * 8) % 8];
}

/** Background tint for a strip cell based on illumination. */
function _lunarCellBg(illum) {
  // brighter = lighter fill; new-moon = dark accent.
  var a = 0.10 + (illum / 100) * 0.55;
  return 'rgba(226,232,240,' + a.toFixed(2) + ')';
}

/**
 * Compute the next N New-Moon dates from now (best dark-sky windows).
 * @returns {Array<Date>}
 */
function _lunarNextNewMoons(count) {
  var out = [];
  var cyclesSince = (Date.now() - _LUNAR_REF_NEW_MOON) / _LUNAR_SYNODIC_MS;
  var nextCycle = Math.ceil(cyclesSince);
  for (var i = 0; i < count; i++) {
    out.push(new Date(_LUNAR_REF_NEW_MOON + (nextCycle + i) * _LUNAR_SYNODIC_MS));
  }
  return out;
}

/** Next full-moon date from now. */
function _lunarNextFullMoon() {
  var cyclesSince = (Date.now() - _LUNAR_REF_NEW_MOON) / _LUNAR_SYNODIC_MS;
  var cycleFrac = cyclesSince - Math.floor(cyclesSince);
  var nextFullCycle = Math.floor(cyclesSince) + (cycleFrac > 0.5 ? 1.5 : 0.5);
  return new Date(_LUNAR_REF_NEW_MOON + nextFullCycle * _LUNAR_SYNODIC_MS);
}

function _lunarDateLabel(d) {
  return _LUNAR_MONTHS[d.getMonth()] + ' ' + d.getDate();
}

/** Range label for a dark-sky window centred on a new moon (±2 nights). */
function _lunarWindowLabel(newMoon) {
  var start = new Date(newMoon.getTime() - 2 * 86400000);
  var end = new Date(newMoon.getTime() + 2 * 86400000);
  if (start.getMonth() === end.getMonth()) {
    return _LUNAR_MONTHS[start.getMonth()] + ' ' + start.getDate() + '\u2013' + end.getDate();
  }
  return _lunarDateLabel(start) + ' \u2013 ' + _lunarDateLabel(end);
}

/**
 * Build the panel body HTML string. Extracted from mount() so `getContent()`
 * (called by `globalShowPanel('lunar')`) can return the same markup without
 * mutating any DOM node.
 * @param {object} [props]
 * @returns {string} HTML markup
 */
function _lunarForecastPanelBuildBodyHtml(props) {
  var now = Date.now();
  var frac = _lunarFrac(now);
  var illum = _lunarIllum(frac);
  var phase = _lunarPhaseName(frac);
  var glyph = _lunarGlyph(frac);
  var nextFull = _lunarNextFullMoon();
  var newMoons = _lunarNextNewMoons(2);

  // Night-hiking hint: bright moon = good visibility but washes out stars.
  var hint = illum >= 60
    ? '\u2713 Good for night hiking \u00b7 bright moonlight'
    : (illum <= 20
      ? '\u2713 Dark skies \u00b7 ideal for stargazing'
      : 'Partial moonlight \u00b7 mixed visibility');

  // Current-phase card (shared between condensed + full).
  function phaseCard() {
    return '<div class="lunar-current" style="display:flex;align-items:center;gap:14px;padding:14px 20px;">'
      + '<div class="lunar-current-icon" aria-hidden="true" style="font-size:40px;line-height:1;">' + glyph + '</div>'
      + '<div class="lunar-current-info" style="min-width:0;">'
      + '<div class="lunar-current-phase" style="font-size:15px;font-weight:800;color:#f8fafc;">' + phase + ' \u00b7 ' + illum + '%</div>'
      + '<div class="lunar-current-meta" style="font-size:12px;color:#94a3b8;margin-top:2px;">Next full moon \u00b7 ' + _lunarDateLabel(nextFull) + '</div>'
      + '<div class="lunar-current-meta hint" style="font-size:12px;color:#22d3ee;margin-top:2px;">' + hint + '</div>'
      + '</div></div>';
  }

  // Illumination strip for the next `days` nights.
  function illumStrip(days) {
    var s = '<div class="lunar-mini" aria-hidden="true" style="display:flex;gap:4px;flex-wrap:wrap;padding:2px 0;">';
    for (var i = 0; i < days; i++) {
      var d = new Date(now + i * 86400000);
      var f = _lunarFrac(d.getTime());
      var il = _lunarIllum(f);
      s += '<div class="lunar-cell ' + _lunarCellClass(f) + '" title="' + _lunarDateLabel(d) + ' \u00b7 ' + _lunarPhaseName(f) + ' \u00b7 ' + il + '%" '
        + 'style="flex:0 0 auto;width:26px;height:30px;border-radius:6px;display:flex;align-items:center;justify-content:center;'
        + 'font-size:11px;font-weight:700;color:' + (il > 55 ? '#0f172a' : '#e2e8f0') + ';background:' + _lunarCellBg(il) + ';">'
        + d.getDate() + '</div>';
    }
    s += '</div>';
    return s;
  }

  // ── Condensed view ──
  var html = '<div class="sheet-condensed">';
  html += phaseCard();
  html += '<div class="mini-section" style="margin-top:8px;"><div class="mini-h"><span>Illumination \u00b7 next 10 nights</span></div>'
    + illumStrip(10) + '</div>';
  html += '<div class="mini-section"><div class="mini-h"><span>Best dark-sky windows</span></div>'
    + '<div class="lunar-callout" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:2px;">'
    + '<span class="lunar-good-day" style="font-size:12px;background:rgba(6,182,212,0.10);border:1px solid rgba(6,182,212,0.25);color:#67e8f9;padding:4px 10px;border-radius:999px;">🌑 ' + _lunarWindowLabel(newMoons[0]) + '</span>'
    + '<span class="lunar-good-day" style="font-size:12px;background:rgba(6,182,212,0.10);border:1px solid rgba(6,182,212,0.25);color:#67e8f9;padding:4px 10px;border-radius:999px;">🌑 ' + _lunarWindowLabel(newMoons[1]) + '</span>'
    + '</div></div>';
  html += '<button type="button" style="display:block;width:calc(100% - 40px);margin:12px 20px;'
    + 'padding:10px;border:1px solid rgba(6,182,212,.3);border-radius:8px;background:rgba(6,182,212,.08);'
    + 'color:#06b6d4;font-size:12px;font-weight:700;cursor:pointer;text-align:center" '
    + 'id="lunar-panel-open-full">Open Full Forecast</button>'
    + '</div>';

  // ── Full-only view ──
  html += '<div class="sheet-full-only">';
  html += '<div style="display:flex;justify-content:space-between;align-items:center;padding:20px 20px 8px;gap:8px;flex-wrap:wrap;">'
    + '<h3 style="margin:0;color:#f8fafc;font-size:16px;">🌙 Lunar Forecast · <span style="color:#94a3b8;font-weight:600;">next 20 nights</span></h3>'
    + '</div>';
  html += phaseCard();
  html += '<div style="padding:8px 20px;"><div style="font-size:10px;font-weight:800;color:#94a3b8;text-transform:uppercase;letter-spacing:1px;margin-bottom:8px;">Moon phase calendar</div>'
    + illumStrip(20) + '</div>';
  html += '<div style="padding:8px 20px 16px;"><div class="lunar-callout" style="background:rgba(6,182,212,0.06);border:1px solid rgba(6,182,212,0.18);border-radius:10px;padding:12px 14px;">'
    + '<div class="lunar-callout-label" style="font-size:11px;font-weight:800;color:#94a3b8;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:6px;">Best dark-sky days</div>'
    + '<div style="display:flex;gap:8px;flex-wrap:wrap;">'
    + '<span class="lunar-good-day" style="font-size:12px;color:#67e8f9;">🌑 ' + _lunarWindowLabel(newMoons[0]) + ' · New Moon week</span>'
    + '<span class="lunar-good-day" style="font-size:12px;color:#67e8f9;">🌑 ' + _lunarWindowLabel(newMoons[1]) + ' · New Moon week</span>'
    + '</div></div></div>';
  html += '<div style="padding:0 20px 16px;color:#94a3b8;font-size:12px;line-height:1.6">'
    + '<p>Click "Open Full Forecast" for the complete lunar calendar with location-accurate '
    + 'moonrise/moonset times, eclipse predictions, and a 60-day phase diagram.</p>'
    + '</div>';
  html += '</div>';
  return html;
}

/**
 * Mount the Lunar Forecast panel into the inspector slot.
 * @param {HTMLElement} slotEl
 * @param {object} [props]
 */
function lunarForecastPanelMount(slotEl, props) {
  if (!slotEl) return;
  slotEl.innerHTML = _lunarForecastPanelBuildBodyHtml(props);
  var cta = slotEl.querySelector('#lunar-panel-open-full');
  if (cta) {
    cta.addEventListener('click', function () {
      // A.7 — call the real full-view opener directly. The previous
      // A.5 fallback `globalShowPanel('lunar')` was itself a self-loop
      // (the panel ID matches the registerPanel ID) and is dead code in
      // production (the opener always loads via ModalsController.html).
      try {
        if (typeof window.globalOpenLunarForecastInline === 'function') {
          window.globalOpenLunarForecastInline();
        }
      } catch (err) { console.warn('[LunarForecastPanel] open-full click threw:', err); }
    });
  }
}

function lunarForecastPanelUnmount() { /* no-op */ }
function lunarForecastPanelRefresh(slotEl, props) { lunarForecastPanelMount(slotEl, props); }

var LunarForecastPanel = {
  mount: lunarForecastPanelMount,
  unmount: lunarForecastPanelUnmount,
  refresh: lunarForecastPanelRefresh,
  // A.1 — unified pattern. Same HTML as mount(), just no DOM mutation.
  getContent: function (props) { return _lunarForecastPanelBuildBodyHtml(props); }
};

if (typeof window !== 'undefined') {
  window.LunarForecastPanel = LunarForecastPanel;
}
