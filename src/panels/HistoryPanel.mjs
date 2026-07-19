/**
 * HistoryPanel — P5.4 / P.1 PR-N — inspector-slot adapter for Trip History.
 * ==========================================================================
 *
 * Renders recent trips from TripLogsRepository into the inspector slot.
 * Shows a list of past trips.
 *
 * P.1: Removed auto-call to globalChangeStep('trip-logs') (opens in the
 * permanently hidden #setup-view). Content now renders in the inspector slot.
 *
 * A.4: Unified with the other panel adapters — extract
 * `_historyPanelBuildBodyHtml()` so `mount()` and `getContent()` both reuse
 * the same HTML builder. Closes the missing-getContent gap.
 *
 * A.4 closeout: removed the "Open Full History" CTA — unlike the other 7
 * panels (CrewEditor, MapView, CelestialDialog, LunarDialog, PreferencesDialog,
 * etc.), HistoryPanel does NOT have a separate full-view destination. The
 * inspector slot IS the full view. Adding a CTA that called globalShowPanel
 * ('trip-history') would loop back to the same panel (a no-op), and no
 * globalOpenPastTripsInline exists. The other panels' CTAs work because
 * they each have a dedicated modal/dialog opener; this one doesn't.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js, src/panels/panel-content.tests.js
 */

var HISTORY_PANEL_ID = 'trip-history';

function _escH(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function _formatWhenH(ts) {
  if (typeof ts !== 'number' || !isFinite(ts)) return '';
  try {
    var d = new Date(ts * (ts > 1e11 ? 1 : 1000));
    var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    return months[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
  } catch (_) { return ''; }
}

/**
 * Read trips from TripLogsRepository (preferred) or localStorage cache
 * (fallback). Pure function so `getContent()` can reuse without side effects.
 * @returns {Array}
 */
function _historyPanelReadTrips() {
  var trips = [];
  // Primary: TripLogsRepository (MongoDB-refreshed).
  try {
    var repo = window.TripLogsRepository;
    if (repo && typeof repo.getAll === 'function') {
      var all = repo.getAll();
      if (Array.isArray(all)) {
        all.sort(function (a, b) {
          return (b.endTs || a.startTs || a.date || 0) - (a.endTs || a.startTs || a.date || 0);
        });
        trips = all;
      }
    }
  } catch (_) { /* fall through to cache */ }
  // Fallback: localStorage cache (pre-Repository data).
  if (!trips.length) {
    try {
      var raw = window.localStorage && window.localStorage.getItem('trip_dialed_pastLogs_cache');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) trips = parsed;
      }
    } catch (_) { /* fall through — empty array */ }
  }
  return trips;
}

/**
 * Build the panel body HTML string. Extracted from mount() so `getContent()`
 * (called by `globalShowPanel('trip-history')` / globalShowPanel('history'))
 * can return the same markup without mutating any DOM node.
 * @param {object} [props]
 * @returns {string} HTML markup
 */
function _historyPanelBuildBodyHtml(props) {
  var trips = _historyPanelReadTrips();
  // ── Condensed view ──
  var html = '<div class="sheet-condensed">'
    + '<div style="padding:16px 20px 8px">'
    + '<div style="font-size:22px;margin-bottom:6px">📜</div>'
    + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Trip History</div>'
    + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Past trips and logs</div></div>';
  if (trips.length) {
    for (var i = 0; i < Math.min(trips.length, 4); i++) {
      var t = trips[i];
      var name = t.name || t.locationName || 'Trip';
      var when = _formatWhenH(t.endTs || t.startTs || t.date);
      var km = (typeof t.km === 'number') ? t.km : (typeof t.distanceKm === 'number' ? t.distanceKm : null);
      var sub = [];
      if (when) sub.push('📅 ' + when);
      if (km !== null) sub.push(Math.round(km) + ' km');
      html += '<div style="padding:10px 20px;border-bottom:1px solid rgba(255,255,255,.06)">'
        + '<div style="font-size:13px;font-weight:700;color:#f8fafc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">'
        + _escH(name) + '</div>';
      if (sub.length) html += '<div style="font-size:11px;color:#94a3b8">' + sub.join(' · ') + '</div>';
      html += '</div>';
    }
  } else {
    html += '<div style="padding:32px 20px;text-align:center;color:#94a3b8;font-size:12px">'
      + 'No trips recorded yet.<br>Plan and complete a trip to see your history.</div>';
  }
  html += '</div>';
  // ── Full-only view ──
  html += '<div class="sheet-full-only">'
    + '<div style="padding:24px 20px 8px"><div style="font-size:22px;margin-bottom:6px">📜</div>'
    + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Trip History</div>'
    + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Full trip log — expanded mode</div></div>';
  if (trips.length) {
    html += '<div style="padding:8px 20px">';
    for (var j = 0; j < Math.min(trips.length, 20); j++) {
      var tf = trips[j];
      var nf = tf.name || tf.locationName || 'Trip';
      var wf = _formatWhenH(tf.endTs || tf.startTs || tf.date);
      var kf = (typeof tf.km === 'number') ? tf.km : (typeof tf.distanceKm === 'number' ? tf.distanceKm : null);
      var sf = [];
      if (wf) sf.push('📅 ' + wf);
      if (kf !== null) sf.push(Math.round(kf) + ' km');
      html += '<div style="padding:6px 0;border-bottom:1px solid rgba(255,255,255,.04);display:flex;justify-content:space-between;align-items:center">'
        + '<span style="font-size:13px;font-weight:700;color:#f8fafc">' + _escH(nf) + '</span>';
      if (sf.length) html += '<span style="font-size:11px;color:#94a3b8">' + sf.join(' · ') + '</span>';
      html += '</div>';
    }
    html += '</div>';
  } else {
    html += '<div style="padding:12px 20px;color:#94a3b8;font-size:12px;line-height:1.6">'
      + '<p>Your trip history logs every completed mission with distance, elevation, '
      + 'gear weight, crew, and journal entries.</p>'
      + '</div>';
  }
  html += '</div>';
  return html;
}

/**
 * Mount the Trip History panel into the inspector slot.
 * @param {HTMLElement} slotEl
 * @param {object} [props]
 */
function historyPanelMount(slotEl, props) {
  if (!slotEl) return;
  slotEl.innerHTML = _historyPanelBuildBodyHtml(props);
}

function historyPanelUnmount() { /* no-op */ }
function historyPanelRefresh(slotEl, props) { historyPanelMount(slotEl, props); }

var HistoryPanel = {
  mount: historyPanelMount,
  unmount: historyPanelUnmount,
  refresh: historyPanelRefresh,
  // A.4 — unified with the other 7 panel adapters. Same HTML as mount(),
  // no DOM mutation. Closes the missing-getContent gap that broke
  // globalShowPanel('trip-history') modal fallback.
  getContent: function (props) { return _historyPanelBuildBodyHtml(props); }
};

if (typeof window !== 'undefined') {
  window.HistoryPanel = HistoryPanel;
}