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
    var html = '<div class="sheet-condensed">'
      + '<div style="padding:16px 20px 8px">'
      + '<div style="font-size:22px;margin-bottom:6px">🌇</div>'
      + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Skytime Line</div>'
      + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Daylight and twilight transitions</div></div>'
      + '<div style="padding:32px 20px;text-align:center;color:#94a3b8;font-size:12px">'
      + 'Visual timeline of daylight, golden hour, and civil/astronomical twilight.</div>'
      + '</div>'
      + '<div class="sheet-full-only">'
      + '<div style="padding:24px 20px 8px"><div style="font-size:22px;margin-bottom:6px">🌇</div>'
      + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Skytime Line</div>'
      + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Full daylight timeline — expanded mode</div></div>'
      + '<div style="padding:12px 20px;color:#94a3b8;font-size:12px;line-height:1.6">'
      + '<p>The Skytime Line shows a 24-hour timeline of sun elevation, golden hour, '
      + 'civil twilight, nautical twilight, and astronomical twilight for your selected location and date.</p>'
      + '<p style="margin-top:8px">Set your home location to activate the live timeline with accurate dawn/dusk transitions.</p>'
      + '</div></div>';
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
