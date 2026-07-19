/**
 * SetLocationPanel — PR-P.3 — inspector-slot adapter for Set Location.
 * ======================================================================
 *
 * Renders set location configuration into the inspector slot.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  function _buildHtml(props) {
    var html = '<div class="sheet-condensed">'
      + '<div style="padding:16px 20px 8px">'
      + '<div style="font-size:22px;margin-bottom:6px">📍</div>'
      + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Set Location</div>'
      + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Configure your home base location</div></div>'
      + '<div style="padding:32px 20px;text-align:center;color:#94a3b8;font-size:12px">'
      + 'Configure location coordinates for precise daylight and sunrise/sunset updates.</div>'
      + '</div>'
      + '<div class="sheet-full-only">'
      + '<div style="padding:24px 20px 8px"><div style="font-size:22px;margin-bottom:6px">📍</div>'
      + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Set Location</div>'
      + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Full location configuration — expanded mode</div></div>'
      + '<div style="padding:12px 20px;color:#94a3b8;font-size:12px;line-height:1.6">'
      + '<p>Your home location powers sunrise/sunset calculations, weather widgets, '
      + 'lunar phase tracking, and celestial event forecasts.</p>'
      + '<p style="margin-top:8px">Click the location badge on the dashboard hero or use the map to set precise coordinates.</p>'
      + '</div></div>';
    return html;
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    slotEl.innerHTML = _buildHtml(props);
  }

  var SetLocationPanel = {
    mount: mount,
    unmount: function() {},
    refresh: mount,
    getContent: function(props) { return _buildHtml(props); }
  };

  if (typeof window !== 'undefined') {
    window.SetLocationPanel = SetLocationPanel;
  }
})();
