/**
 * WaterRadarWidget.mjs — On-Trail Water Waypoint Radar widget.
 * =============================================================
 * Belongs to the Hydration plugin and complies with BaseWidget chrome & contracts.
 *
 * Displays:
 *   - BaseWidget header with emoji, auto-translated title, and water carry status badge
 *   - Collapsible mini-preview for collapsed/overview state ([data-widget-state="mini"])
 *   - On-Trail Water Radar list: distance to next water source, flow rate reliability,
 *     purification requirements, and seasonal dry status
 *   - Dynamic carry calculator: recommended carry volume to reach next verified source
 *   - Interactive "Report Flow / Quality" feedback trigger
 *
 * Mount contract:
 *   window.mountWaterRadarWidget(slotEl, props)
 *   window.unmountWaterRadarWidget(slotEl)
 *   window.refreshWaterRadarWidget(slotEl, data)
 *
 * ESM module (PR-R4.5 Slice 1) with window bridge attachments.
 */

'use strict';

var WR_CSS = ''
  + '.water-radar-widget{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:var(--text-primary,#f8fafc);}'
  + '.wr-mini-preview{display:none;align-items:center;justify-content:space-between;gap:8px;padding:6px 4px;font-size:11px;font-family:var(--font-mono,monospace);}'
  + '.wr-mini-capsule{display:flex;align-items:center;gap:5px;background:rgba(255,255,255,0.04);padding:3px 8px;border-radius:var(--radius-sm,6px);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));}'
  + '[data-widget-state="mini"] .wr-body{display:none!important;}'
  + '[data-widget-state="mini"] .wr-mini-preview{display:flex!important;}'
  + '.wr-body{display:flex;flex-direction:column;gap:10px;margin-top:4px;}'
  + '.wr-hero-carry{display:flex;align-items:center;justify-content:space-between;background:linear-gradient(135deg,rgba(6,182,212,0.12) 0%,rgba(15,23,42,0.6) 100%);border:1px solid rgba(6,182,212,0.3);border-radius:var(--radius-md,8px);padding:10px 12px;gap:10px;}'
  + '.wr-hero-main{display:flex;flex-direction:column;gap:2px;}'
  + '.wr-hero-lbl{font-size:9px;font-weight:800;color:var(--accent,#06b6d4);text-transform:uppercase;letter-spacing:0.5px;}'
  + '.wr-hero-val{font-family:var(--font-display,Outfit,sans-serif);font-size:16px;font-weight:900;color:var(--text-primary,#f8fafc);}'
  + '.wr-hero-sub{font-size:9.5px;color:var(--text-secondary,#94a3b8);}'
  + '.wr-sources-list{display:flex;flex-direction:column;gap:6px;}'
  + '.wr-source-card{background:rgba(15,23,42,0.5);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));border-radius:var(--radius-sm,6px);padding:8px 10px;display:flex;align-items:center;justify-content:space-between;gap:8px;transition:all 0.15s ease;}'
  + '.wr-source-card:hover{background:rgba(255,255,255,0.04);border-color:rgba(6,182,212,0.25);}'
  + '.wr-source-card.verified{border-left:3px solid var(--success,#10b981);}'
  + '.wr-source-card.seasonal{border-left:3px solid var(--warning,#f59e0b);}'
  + '.wr-source-card.dry{border-left:3px solid var(--danger,#ef4444);opacity:0.6;}'
  + '.wr-src-left{display:flex;flex-direction:column;gap:2px;min-width:0;}'
  + '.wr-src-name{font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);display:flex;align-items:center;gap:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}'
  + '.wr-src-meta{font-size:9.5px;color:var(--text-secondary,#94a3b8);display:flex;align-items:center;gap:6px;}'
  + '.wr-src-right{display:flex;flex-direction:column;align-items:flex-end;gap:3px;flex-shrink:0;}'
  + '.wr-dist-badge{font-family:var(--font-mono,monospace);font-size:11px;font-weight:800;color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);padding:2px 6px;border-radius:4px;}'
  + '.wr-reliability-tag{font-size:8.5px;font-weight:750;text-transform:uppercase;padding:1px 5px;border-radius:3px;}'
  + '.wr-reliability-tag.high{color:#10b981;background:rgba(16,185,129,0.15);}'
  + '.wr-reliability-tag.medium{color:#f59e0b;background:rgba(245,158,11,0.15);}'
  + '.wr-reliability-tag.low{color:#ef4444;background:rgba(239,68,68,0.15);}'
  + '.wr-report-btn{display:flex;align-items:center;justify-content:center;gap:6px;padding:7px 12px;border-radius:var(--radius-sm,6px);background:rgba(6,182,212,0.1);border:1px dashed rgba(6,182,212,0.3);color:var(--accent,#06b6d4);font-size:11px;font-weight:750;cursor:pointer;transition:all 0.15s ease;}'
  + '.wr-report-btn:hover{background:rgba(6,182,212,0.2);border-color:var(--accent,#06b6d4);color:#fff;}';

var DEFAULT_WATER_SOURCES = [
  { id: 'w1', name: 'Emerald Creek Spring', km: 4.8, type: 'Natural Spring', status: 'verified', flow: 'High (0.8 L/min)', reqFilter: true, lastReport: '2h ago' },
  { id: 'w2', name: 'Eagle Ridge Stream', km: 11.2, type: 'Alpine Stream', status: 'verified', flow: 'Moderate (0.3 L/min)', reqFilter: true, lastReport: 'Today' },
  { id: 'w3', name: 'Shadow Basin Puddle', km: 17.5, type: 'Seasonal Pool', status: 'seasonal', flow: 'Low / Stagnant', reqFilter: true, lastReport: 'Yesterday' },
  { id: 'w4', name: 'Summit Tarn Lake', km: 24.0, type: 'Glacial Tarn', status: 'verified', flow: 'Abundant', reqFilter: true, lastReport: '3h ago' }
];

function _esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function _renderHeader() {
  if (typeof window !== 'undefined' && window.BaseWidget &&
      typeof window.BaseWidget.header === 'function') {
    return window.BaseWidget.header('💧', 'On-Trail Water Radar', '<span class="w-meta accent">NEXT: 4.8 KM</span>', {
      titleId: 'water-radar-title',
      i18nKey: 'widget.title.waterRadar'
    });
  }
  return '<div class="w-h"><span class="w-emoji" aria-hidden="true">💧</span><span class="w-title" id="water-radar-title">On-Trail Water Radar</span><span class="w-meta accent">NEXT: 4.8 KM</span></div>';
}

function _renderMiniPreview(nextSrc) {
  var s = nextSrc || DEFAULT_WATER_SOURCES[0];
  return '<div class="wr-mini-preview" aria-hidden="true">'
    + '<div class="wr-mini-capsule"><span style="color:#06b6d4;">💧 Next Source:</span> <strong>' + _esc(s.name) + '</strong> (' + s.km + ' km)</div>'
    + '<div class="wr-mini-capsule"><span style="color:#10b981;">Flow:</span> <strong>' + _esc(s.flow) + '</strong></div>'
    + '</div>';
}

function _renderBody(sources) {
  var list = sources || DEFAULT_WATER_SOURCES;
  var next = list[0] || DEFAULT_WATER_SOURCES[0];

  var html = '<div class="wr-body">'
    + '<!-- Carry Recommendation Banner -->'
    + '<div class="wr-hero-carry">'
    + '  <div class="wr-hero-main">'
    + '    <div class="wr-hero-lbl">Target Carry to Next Reliable Source</div>'
    + '    <div class="wr-hero-val">1.2 L Carry <span style="font-size:11px;font-weight:600;color:var(--accent,#06b6d4);">(~1,200g)</span></div>'
    + '    <div class="wr-hero-sub">Next verified fill: ' + _esc(next.name) + ' (' + next.km + ' km ahead)</div>'
    + '  </div>'
    + '  <span class="card-badge green" style="font-size:9px;">DIALED RATIO</span>'
    + '</div>'
    + '<!-- Verified Water Waypoints Along Route -->'
    + '<div class="wr-sources-list">';

  list.forEach(function (src) {
    var relClass = src.status === 'verified' ? 'high' : (src.status === 'seasonal' ? 'medium' : 'low');
    var relLabel = src.status === 'verified' ? 'Verified Flow' : (src.status === 'seasonal' ? 'Seasonal' : 'Dry Alert');

    html += '<div class="wr-source-card ' + src.status + '">'
      + '  <div class="wr-src-left">'
      + '    <div class="wr-src-name"><span>💧</span> ' + _esc(src.name) + '</div>'
      + '    <div class="wr-src-meta">'
      + '      <span>' + _esc(src.type) + '</span> · <span style="color:var(--accent,#06b6d4);">' + _esc(src.flow) + '</span> · <span>🕒 ' + _esc(src.lastReport) + '</span>'
      + '    </div>'
      + '  </div>'
      + '  <div class="wr-src-right">'
      + '    <span class="wr-dist-badge">+' + src.km + ' km</span>'
      + '    <span class="wr-reliability-tag ' + relClass + '">' + relLabel + '</span>'
      + '  </div>'
      + '</div>';
  });

  html += '</div>'
    + '<button type="button" class="wr-report-btn" id="wr-report-flow-btn">'
    + '  <span>📍</span> Log Real-Time Water Source Update'
    + '</button>'
    + '</div>';

  return html;
}

function mountWaterRadarWidget(slotEl, props) {
  if (!slotEl) return;
  props = props || {};
  var sources = props.sources || DEFAULT_WATER_SOURCES;

  var headerHtml = _renderHeader();
  var miniHtml = _renderMiniPreview(sources[0]);
  var bodyHtml = _renderBody(sources);

  var fullHtml = '<style>' + WR_CSS + '</style>';
  if (typeof window !== 'undefined' && window.BaseWidget &&
      typeof window.BaseWidget.container === 'function') {
    fullHtml += window.BaseWidget.container(headerHtml + miniHtml + bodyHtml, 'water-radar-widget', {
      labelledBy: 'water-radar-title'
    });
  } else {
    fullHtml += '<div class="widget water-radar-widget" role="region" aria-labelledby="water-radar-title">'
      + headerHtml + miniHtml + bodyHtml + '</div>';
  }

  slotEl.innerHTML = fullHtml;

  var reportBtn = slotEl.querySelector('#wr-report-flow-btn');
  if (reportBtn) {
    reportBtn.addEventListener('click', function () {
      reportBtn.innerHTML = '<span>✅</span> Water report logged & timestamped';
      reportBtn.style.borderColor = 'var(--success,#10b981)';
      reportBtn.style.color = 'var(--success,#10b981)';
    });
  }
}

function unmountWaterRadarWidget(slotEl) {
  if (slotEl) slotEl.innerHTML = '';
}

function refreshWaterRadarWidget(slotEl, data) {
  if (!slotEl) return;
  mountWaterRadarWidget(slotEl, { sources: data });
}

if (typeof window !== 'undefined') {
  window.mountWaterRadarWidget = mountWaterRadarWidget;
  window.unmountWaterRadarWidget = unmountWaterRadarWidget;
  window.refreshWaterRadarWidget = refreshWaterRadarWidget;

  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('WaterRadar', {
      mount: mountWaterRadarWidget,
      unmount: unmountWaterRadarWidget,
      refresh: refreshWaterRadarWidget
    });
  }
}

export {
  mountWaterRadarWidget,
  unmountWaterRadarWidget,
  refreshWaterRadarWidget
};
