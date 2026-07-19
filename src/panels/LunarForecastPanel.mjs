/**
 * LunarForecastPanel — P5.4 / P.1 PR-N — inspector-slot adapter for Lunar Forecast.
 * ===================================================================================
 *
 * Renders moon phase and lunar events into the inspector slot.
 * Shows current phase, illumination, next full/new moon + a CTA to open full panel.
 *
 * P.1: Removed auto-call to globalOpenLunarForecastInline (opens in the
 * permanently hidden #setup-view). Content now renders in the inspector slot.
 *
 * A.1: Unified with the other panel adapters — extract `_lunarForecastPanelBuildBodyHtml()`
 * so `mount()` and `getContent()` both reuse the same HTML builder. Mirrors
 * CelestialOutlookPanel / PreferencesPanel / FavouritesPanel / CrewPanel pattern.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js
 */

var LUNAR_FORECAST_PANEL_ID = 'lunar';

/**
 * Build the panel body HTML string. Extracted from mount() so `getContent()`
 * (called by `globalShowPanel('lunar')`) can return the same markup without
 * mutating any DOM node.
 * @param {object} [props]
 * @returns {string} HTML markup
 */
function _lunarForecastPanelBuildBodyHtml(props) {
  // Compute lunar phase
  var phaseName = null;
  var illumination = null;
  try {
    var now = new Date();
    var refNewMoon = new Date('2024-01-11T11:57:00Z').getTime();
    var synodic = 29.53059 * 24 * 3600 * 1000;
    var frac = ((now.getTime() - refNewMoon) % synodic) / synodic;
    if (frac < 0) frac += 1;
    var names = ['New Moon', 'Waxing Crescent', 'First Quarter', 'Waxing Gibbous',
      'Full Moon', 'Waning Gibbous', 'Last Quarter', 'Waning Crescent'];
    var idx = Math.round(frac * 8) % 8;
    phaseName = names[idx];
    illumination = Math.round((1 - Math.cos(2 * Math.PI * frac)) / 2 * 100);
  } catch (_) { /* fall through */ }
  var rows = [];
  if (phaseName) rows.push(['🌑 Phase', phaseName]);
  if (illumination !== null) rows.push(['💡 Illumination', illumination + '%']);
  try {
    var refNM = new Date('2024-01-11T11:57:00Z').getTime();
    var syn = 29.53059 * 24 * 3600 * 1000;
    var nowMs = Date.now();
    var cyclesSince = (nowMs - refNM) / syn;
    var cycleFrac = cyclesSince - Math.floor(cyclesSince);
    var nextFullCycle = Math.floor(cyclesSince) + (cycleFrac > 0.5 ? 1.5 : 0.5);
    var nextFull = refNM + nextFullCycle * syn;
    var fullDate = new Date(nextFull);
    var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    rows.push(['🌕 Next Full Moon', months[fullDate.getMonth()] + ' ' + fullDate.getDate()]);
  } catch (_) { /* fall through */ }
  // ── Condensed view ──
  var html = '<div class="sheet-condensed">'
    + '<div style="padding:16px 20px 8px">'
    + '<div style="font-size:22px;margin-bottom:6px">🌙</div>'
    + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Lunar Forecast</div>'
    + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Moon phases and events</div></div>';
  if (rows.length) {
    html += '<div style="padding:8px 20px">';
    for (var i = 0; i < Math.min(rows.length, 3); i++) {
      html += '<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.04)">'
        + '<span style="font-size:12px;color:#94a3b8">' + rows[i][0] + '</span>'
        + '<span style="font-size:13px;font-weight:600;color:#f8fafc">' + rows[i][1] + '</span></div>';
    }
    html += '</div>';
  } else {
    html += '<div style="padding:32px 20px;text-align:center;color:#94a3b8;font-size:12px">'
      + 'Lunar data unavailable.</div>';
  }
  html += '<button type="button" style="display:block;width:calc(100% - 40px);margin:12px 20px;'
    + 'padding:10px;border:1px solid rgba(6,182,212,.3);border-radius:8px;background:rgba(6,182,212,.08);'
    + 'color:#06b6d4;font-size:12px;font-weight:700;cursor:pointer;text-align:center" '
    + 'id="lunar-panel-open-full">Open Full Forecast</button>'
    + '</div>';
  // ── Full-only view ──
  html += '<div class="sheet-full-only">'
    + '<div style="padding:24px 20px 8px"><div style="font-size:22px;margin-bottom:6px">🌙</div>'
    + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Lunar Forecast</div>'
    + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Full lunar view — expanded mode</div></div>';
  if (rows.length) {
    html += '<div style="padding:8px 20px">';
    for (var j = 0; j < rows.length; j++) {
      html += '<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.04)">'
        + '<span style="font-size:12px;color:#94a3b8">' + rows[j][0] + '</span>'
        + '<span style="font-size:13px;font-weight:600;color:#f8fafc">' + rows[j][1] + '</span></div>';
    }
    html += '</div>';
    html += '<div style="padding:12px 20px;color:#94a3b8;font-size:12px;line-height:1.6;margin-top:8px">'
      + '<p>Click "Open Full Forecast" for the complete lunar calendar with phase diagrams, '
      + 'moonrise/moonset times, eclipse predictions, and dark-sky windows for stargazing.</p>'
      + '</div>';
  } else {
    html += '<div style="padding:12px 20px;color:#94a3b8;font-size:12px;line-height:1.6">'
      + '<p>The lunar forecast calculates current phase, illumination percentage, '
      + 'and upcoming full/new moon dates based on astronomical models.</p>'
      + '</div>';
  }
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