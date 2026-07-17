/**
 * HistoryPanel — P5.4 / P.1 PR-N — inspector-slot adapter for Trip History.
 * ==========================================================================
 *
 * Renders recent trips from TripLogsRepository into the inspector slot.
 * Shows a list of past trips + a CTA to open the full panel.
 *
 * P.1: Removed auto-call to globalChangeStep('trip-logs') (opens in the
 * permanently hidden #setup-view). Content now renders in the inspector slot.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js
 */

var HISTORY_PANEL_ID = 'history';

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

function historyPanelMount(slotEl, props) {
  if (!slotEl) return;
  var html = '<div style="padding:16px 20px 8px">'
    + '<div style="font-size:22px;margin-bottom:6px">📜</div>'
    + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Trip History</div>'
    + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Past trips and logs</div></div>';
  // Read from TripLogsRepository if available.
  var trips = [];
  try {
    var repo = window.TripLogsRepository;
    if (repo && typeof repo.getAll === 'function') {
      var all = repo.getAll();
      if (Array.isArray(all)) {
        all.sort(function (a, b) {
          return (b.endTs || b.startTs || b.date || 0) - (a.endTs || a.startTs || a.date || 0);
        });
        trips = all;
      }
    }
  } catch (_) { /* fall through */ }
  // Fallback: localStorage cache.
  if (!trips.length) {
    try {
      var raw = window.localStorage && window.localStorage.getItem('trip_dialed_pastLogs_cache');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) trips = parsed;
      }
    } catch (_) { /* fall through */ }
  }
  if (trips.length) {
    for (var i = 0; i < Math.min(trips.length, 10); i++) {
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
  slotEl.innerHTML = html;
}

function historyPanelUnmount() { /* no-op */ }
function historyPanelRefresh(slotEl, props) { historyPanelMount(slotEl, props); }

var HistoryPanel = {
  mount: historyPanelMount,
  unmount: historyPanelUnmount,
  refresh: historyPanelRefresh
};

if (typeof window !== 'undefined') {
  window.HistoryPanel = HistoryPanel;
}
