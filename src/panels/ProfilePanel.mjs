/**
 * ProfilePanel — PR-P.3 — inspector-slot adapter for Profile.
 * =============================================================
 *
 * Renders user profile settings into the inspector slot.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  function _buildHtml(props) {
    var html = '<div class="sheet-condensed">'
      + '<div style="padding:16px 20px 8px">'
      + '<div style="font-size:22px;margin-bottom:6px">👤</div>'
      + '<div style="font-size:14px;font-weight:800;color:#f8fafc">User Profile</div>'
      + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Manage user profile settings</div></div>'
      + '<div style="padding:32px 20px;text-align:center;color:#94a3b8;font-size:12px">'
      + 'Update your name, bio, level, and preferences.</div>'
      + '<button type="button" style="display:block;width:calc(100% - 40px);margin:12px 20px;'
      + 'padding:10px;border:1px solid rgba(6,182,212,.3);border-radius:8px;background:rgba(6,182,212,.08);'
      + 'color:#06b6d4;font-size:12px;font-weight:700;cursor:pointer;text-align:center" '
      + 'id="profile-panel-open-full">Open Profile settings</button>'
      + '</div>'
      + '<div class="sheet-full-only">'
      + '<div style="padding:24px 20px 8px"><div style="font-size:22px;margin-bottom:6px">👤</div>'
      + '<div style="font-size:14px;font-weight:800;color:#f8fafc">User Profile</div>'
      + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Full profile view — expanded mode</div></div>'
      + '<div style="padding:12px 20px;color:#94a3b8;font-size:12px;line-height:1.6">'
      + '<p>Your profile stores name, bio, experience level, and avatar preferences. '
      + 'It syncs across the Trip Designer, Packing, and Journal views.</p>'
      + '<p style="margin-top:8px">Click "Open Profile settings" to edit your details in the full modal.</p>'
      + '</div></div>';
    return html;
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    slotEl.innerHTML = _buildHtml(props);
    var cta = slotEl.querySelector('#profile-panel-open-full');
    if (cta) {
      cta.addEventListener('click', function () {
        try {
          if (typeof window.globalOpenProfileModal === 'function') {
            window.globalOpenProfileModal();
          }
        } catch (err) { console.warn('[ProfilePanel] open-full click threw:', err); }
      });
    }
  }

  var ProfilePanel = {
    mount: mount,
    unmount: function() {},
    refresh: mount,
    getContent: function(props) { return _buildHtml(props); }
  };

  if (typeof window !== 'undefined') {
    window.ProfilePanel = ProfilePanel;
  }
})();
