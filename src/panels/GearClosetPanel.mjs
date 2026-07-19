/**
 * GearClosetPanel — PR-G.1 — inspector-slot adapter for Gear Closet.
 * ===================================================================
 *
 * Renders gear closet inventory into the inspector slot.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  function _buildHtml(props) {
    var html = '<div style="padding:16px 20px 8px">'
      + '<div style="font-size:22px;margin-bottom:6px">📦</div>'
      + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Gear Closet</div>'
      + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Manage your equipment inventory</div></div>';
    html += '<div style="padding:32px 20px;text-align:center;color:#94a3b8;font-size:12px">'
      + 'Manage your packed items, base weight, and category lists.</div>';
    html += '<button type="button" style="display:block;width:calc(100% - 40px);margin:12px 20px;'
      + 'padding:10px;border:1px solid rgba(6,182,212,.3);border-radius:8px;background:rgba(6,182,212,.08);'
      + 'color:#06b6d4;font-size:12px;font-weight:700;cursor:pointer;text-align:center" '
      + 'id="gear-closet-panel-open-full">Open Gear Closet</button>';
    return html;
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    slotEl.innerHTML = _buildHtml(props);
    var cta = slotEl.querySelector('#gear-closet-panel-open-full');
    if (cta) {
      cta.addEventListener('click', function () {
        try {
          if (typeof window.globalOpenGearClosetInline === 'function') {
            window.globalOpenGearClosetInline();
          }
        } catch (err) { console.warn('[GearClosetPanel] open-full click threw:', err); }
      });
    }
  }

  var GearClosetPanel = {
    mount: mount,
    unmount: function() {},
    refresh: mount,
    getContent: function(props) { return _buildHtml(props); }
  };

  if (typeof window !== 'undefined') {
    window.GearClosetPanel = GearClosetPanel;
  }
})();
