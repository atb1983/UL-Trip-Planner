/**
 * SkytimePanel — PR-P.3 — inspector-slot adapter for Skytime Line.
 * ===================================================================
 *
 * Renders skytime line into the inspector slot.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  function _buildHtml(props) {
    var html = '<div style="padding:16px 20px 8px">'
      + '<div style="font-size:22px;margin-bottom:6px">🌇</div>'
      + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Skytime Line</div>'
      + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Daylight and twilight transitions</div></div>';
    html += '<div style="padding:32px 20px;text-align:center;color:#94a3b8;font-size:12px">'
      + 'Visual timeline of daylight, golden hour, and civil/astronomical twilight.</div>';
    return html;
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    slotEl.innerHTML = _buildHtml(props);
  }

  var SkytimePanel = {
    mount: mount,
    unmount: function() {},
    refresh: mount,
    getContent: function(props) { return _buildHtml(props); }
  };

  if (typeof window !== 'undefined') {
    window.SkytimePanel = SkytimePanel;
  }
})();
