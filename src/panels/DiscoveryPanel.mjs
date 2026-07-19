/**
 * DiscoveryPanel — PR-P.3 — inspector-slot adapter for Discovery.
 * ================================================================
 *
 * Renders discovery sheet into the inspector slot.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  function _buildHtml(props) {
    var html = '<div class="sheet-condensed">'
      + '<div style="padding:16px 20px 8px">'
      + '<div style="font-size:22px;margin-bottom:6px">🧭</div>'
      + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Discovery</div>'
      + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Explore destinations and gear recommendations</div></div>'
      + '<div style="padding:32px 20px;text-align:center;color:#94a3b8;font-size:12px">'
      + 'Explore adventure routes and recommendations based on weather patterns.</div>'
      + '</div>'
      + '<div class="sheet-full-only">'
      + '<div style="padding:24px 20px 8px"><div style="font-size:22px;margin-bottom:6px">🧭</div>'
      + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Discovery</div>'
      + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Full discovery view — expanded mode</div></div>'
      + '<div style="padding:12px 20px;color:#94a3b8;font-size:12px;line-height:1.6">'
      + '<p>Browse trending trails, seasonal recommendations, and weather-optimized route suggestions. '
      + 'The Discovery feed pulls live data from community trip logs and local condition reports.</p>'
      + '<p style="margin-top:8px">Use the map rail tab or favourites to save destinations for later planning.</p>'
      + '</div></div>';
    return html;
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    slotEl.innerHTML = _buildHtml(props);
  }

  var DiscoveryPanel = {
    mount: mount,
    unmount: function() {},
    refresh: mount,
    getContent: function(props) { return _buildHtml(props); }
  };

  if (typeof window !== 'undefined') {
    window.DiscoveryPanel = DiscoveryPanel;
  }
})();
