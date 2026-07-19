/**
 * CelestialOutlookPanel — P5.3 / P.1 PR-N — inspector-slot adapter for Celestial Outlook.
 * ==========================================================================================
 *
 * Renders astronomical events summary into the inspector slot. Shows sunrise,
 * sunset, golden hour, moon phase when available + a CTA to open the full dialog.
 *
 * P.1: Removed auto-call to globalChangeStep('astro-events') (opens in the
 * permanently hidden #setup-view). Content now renders in the inspector slot.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js
 */

var CELESTIAL_PANEL_ID = 'celestial';

function _escCele(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Build the panel body HTML string. Extracted from mount() so `getContent()`
 * (called by `globalShowPanel('celestial')`) can return the same markup
 * without mutating any DOM node.
 * @param {object} [props]
 * @returns {string} HTML markup
 */
function _celestialPanelBuildBodyHtml(props) {
  // Read celestial data
  var sunrise = null, sunset = null, goldenHour = null, moonPhase = null;
  try {
    var svc = window.AstroEventsService;
    if (svc && typeof svc.getSunTimes === 'function') {
      var times = svc.getSunTimes();
      if (times) { sunrise = times.sunrise; sunset = times.sunset; goldenHour = times.goldenHour; }
    }
  } catch (_) { /* fall through */ }
  try {
    var raw = window.localStorage && window.localStorage.getItem('td_astro_events');
    if (raw) {
      var data = JSON.parse(raw);
      if (data) {
        if (!sunrise && data.sunrise) sunrise = data.sunrise;
        if (!sunset && data.sunset) sunset = data.sunset;
        if (!moonPhase && data.moonPhase) moonPhase = data.moonPhase;
      }
    }
  } catch (_) { /* fall through */ }
  var rows = [];
  if (sunrise) rows.push(['☀️ Sunrise', sunrise]);
  if (sunset) rows.push(['🌅 Sunset', sunset]);
  if (goldenHour) rows.push(['✨ Golden Hour', goldenHour]);
  if (moonPhase) rows.push(['🌙 Moon Phase', moonPhase]);
  // ── Condensed view ──
  var html = '<div class="sheet-condensed">'
    + '<div style="padding:16px 20px 8px">'
    + '<div style="font-size:22px;margin-bottom:6px">🌌</div>'
    + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Celestial Outlook</div>'
    + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Astronomical events</div></div>';
  if (rows.length) {
    html += '<div style="padding:8px 20px">';
    for (var i = 0; i < Math.min(rows.length, 4); i++) {
      html += '<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.04)">'
        + '<span style="font-size:12px;color:#94a3b8">' + rows[i][0] + '</span>'
        + '<span style="font-size:13px;font-weight:600;color:#f8fafc">' + _escCele(rows[i][1]) + '</span></div>';
    }
    html += '</div>';
  } else {
    html += '<div style="padding:32px 20px;text-align:center;color:#94a3b8;font-size:12px">'
      + 'Set your home location to see<br>sunrise, sunset, and celestial events.</div>';
  }
  html += '<button type="button" style="display:block;width:calc(100% - 40px);margin:12px 20px;'
    + 'padding:10px;border:1px solid rgba(6,182,212,.3);border-radius:8px;background:rgba(6,182,212,.08);'
    + 'color:#06b6d4;font-size:12px;font-weight:700;cursor:pointer;text-align:center" '
    + 'id="celestial-panel-open-full">Open Full Outlook</button>'
    + '</div>';
  // ── Full-only view ──
  html += '<div class="sheet-full-only">'
    + '<div style="padding:24px 20px 8px"><div style="font-size:22px;margin-bottom:6px">🌌</div>'
    + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Celestial Outlook</div>'
    + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Full astronomical view — expanded mode</div></div>';
  if (rows.length) {
    html += '<div style="padding:8px 20px">';
    for (var j = 0; j < rows.length; j++) {
      html += '<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.04)">'
        + '<span style="font-size:12px;color:#94a3b8">' + rows[j][0] + '</span>'
        + '<span style="font-size:13px;font-weight:600;color:#f8fafc">' + _escCele(rows[j][1]) + '</span></div>';
    }
    html += '</div>';
    html += '<div style="padding:12px 20px;color:#94a3b8;font-size:12px;line-height:1.6;margin-top:8px">'
      + '<p>Click "Open Full Outlook" for the complete celestial dialog with sun path, '
      + 'moon calendar, meteor showers, and planet visibility charts.</p>'
      + '</div>';
  } else {
    html += '<div style="padding:12px 20px;color:#94a3b8;font-size:12px;line-height:1.6">'
      + '<p>Set your home location to activate sunrise, sunset, golden hour, '
      + 'and moon phase calculations. The Celestial Outlook syncs with your coordinates.</p>'
      + '</div>';
  }
  html += '</div>';
  return html;
}

/**
 * Mount the Celestial Outlook panel into the inspector slot.
 * @param {HTMLElement} slotEl
 * @param {object} [props]
 */
function celestialPanelMount(slotEl, props) {
  if (!slotEl) return;
  slotEl.innerHTML = _celestialPanelBuildBodyHtml(props);
  var cta = slotEl.querySelector('#celestial-panel-open-full');
  if (cta) {
    cta.addEventListener('click', function () {
      // A.7 — call the real full-view opener directly. The previous
      // A.5 fallback `globalShowPanel('celestial')` was itself a self-loop
      // (the panel ID matches the registerPanel ID) and is dead code in
      // production (the opener always loads via ModalsController.html).
      try {
        if (typeof window.globalOpenAstroEventsInline === 'function') {
          window.globalOpenAstroEventsInline();
        }
      } catch (err) { console.warn('[CelestialOutlookPanel] open-full click threw:', err); }
    });
  }
}

function celestialPanelUnmount() { /* no-op */ }
function celestialPanelRefresh(slotEl, props) { celestialPanelMount(slotEl, props); }var CelestialOutlookPanel = { mount: celestialPanelMount, unmount: celestialPanelUnmount, refresh: celestialPanelRefresh, getContent: function (props) { return _celestialPanelBuildBodyHtml(props); } };

if (typeof window !== 'undefined') {
  window.CelestialOutlookPanel = CelestialOutlookPanel;
}
