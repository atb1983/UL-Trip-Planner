/**
 * ProfilePanel — PR-P.3 — inspector-slot adapter for Profile.
 * =============================================================
 *
 * Renders user profile settings into the inspector slot.
 * Reads live identity data from the canonical auth caches
 * (window.__userIdentity → window.currentUser → localStorage.td_user_profile)
 * and displays name, avatar initial, tier badges, bio, and level.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /**
   * Resolve user identity from the same canonical sources as
   * ChromeMounts.mjs#_resolveUserIdentity. Returns displayName,
   * initial, avatarUrl, isPro, isDeveloper, email, bio, level.
   */
  function _readProfile() {
    var out = {
      displayName: 'Guest',
      initial: '?',
      avatarUrl: '',
      isPro: false,
      isDeveloper: false,
      email: '',
      bio: '',
      level: 'Beginner'
    };
    try {
      if (typeof window === 'undefined') return out;

      // Priority 1: __userIdentity (canonical auth cache)
      var src = null;
      if (typeof window.__userIdentity === 'object' && window.__userIdentity) {
        src = window.__userIdentity;
      } else if (window.currentUser) {
        src = window.currentUser;
      }
      if (src) {
        if (src.displayName || src.name) out.displayName = String(src.displayName || src.name);
        if (src.initial) out.initial = String(src.initial).charAt(0).toUpperCase();
        else if (out.displayName !== 'Guest') out.initial = out.displayName.charAt(0).toUpperCase();
        out.avatarUrl = src.avatarUrl || src.photoURL || src.photo || '';
        out.isPro = !!(src.isPro || src.tier === 'pro');
        out.isDeveloper = !!src.isDeveloper;
        if (src.email) out.email = String(src.email);
      }

      // Tier / Dev canonical overrides
      if (typeof window.globalGetUserTier === 'function' && window.globalGetUserTier() === 'pro') {
        out.isPro = true;
      }
      if (typeof window.globalIsUserDeveloper === 'function' && window.globalIsUserDeveloper()) {
        out.isDeveloper = true;
      }

      // Priority 3: localStorage.td_user_profile (bio + level + name fallback)
      try {
        var raw = window.localStorage && window.localStorage.getItem('td_user_profile');
        if (raw) {
          var parsed = JSON.parse(raw);
          if (parsed) {
            if (!out.displayName || out.displayName === 'Guest') {
              if (parsed.name) { out.displayName = String(parsed.name); out.initial = out.displayName.charAt(0).toUpperCase(); }
            }
            if (parsed.bio) out.bio = String(parsed.bio);
            if (parsed.level) out.level = String(parsed.level);
            if (parsed.email && !out.email) out.email = String(parsed.email);
          }
        }
      } catch (_) { /* fall through */ }
    } catch (_) { /* best-effort */ }
    return out;
  }

  function _buildHtml(props) {
    var p = _readProfile();
    var tierLabel = p.isPro ? 'PRO' : (p.isDeveloper ? 'DEV' : 'Basic');
    var tierColor = p.isPro ? '#06b6d4' : (p.isDeveloper ? '#a78bfa' : '#94a3b8');

    // ── Condensed view ──
    var html = '<div class="sheet-condensed">'
      + '<div style="padding:16px 20px 8px">'
      + '<div style="font-size:22px;margin-bottom:6px">👤</div>'
      + '<div style="font-size:14px;font-weight:800;color:#f8fafc">User Profile</div>'
      + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Manage user profile settings</div></div>';

    // Avatar + name row
    html += '<div style="padding:12px 20px;display:flex;align-items:center;gap:12px;border-bottom:1px solid rgba(255,255,255,.06)">'
      + '<div style="flex-shrink:0;width:48px;height:48px;border-radius:50%;background:linear-gradient(135deg,rgba(6,182,212,.25),rgba(167,139,250,.15));'
      + 'display:flex;align-items:center;justify-content:center;font-size:22px;font-weight:800;color:#f8fafc;position:relative">'
      + _esc(p.initial)
      + (p.isPro ? '<span style="position:absolute;bottom:-3px;right:-6px;background:#06b6d4;color:#000;font-size:8px;font-weight:900;padding:1px 5px;border-radius:999px;letter-spacing:.3px">PRO</span>' : '')
      + (p.isDeveloper ? '<span style="position:absolute;bottom:-3px;right:' + (p.isPro ? '26px' : '-6px') + ';background:#a78bfa;color:#000;font-size:8px;font-weight:900;padding:1px 5px;border-radius:999px;letter-spacing:.3px">DEV</span>' : '')
      + '</div>'
      + '<div style="flex:1;min-width:0">'
      + '<div style="font-size:14px;font-weight:800;color:#f8fafc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + _esc(p.displayName) + '</div>'
      + '<div style="font-size:10px;color:#94a3b8;margin-top:2px">' + _esc(p.email || 'No email linked') + '</div>'
      + '<div style="display:flex;gap:8px;margin-top:4px">'
      + '<span style="display:inline-flex;align-items:center;gap:3px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08);padding:2px 8px;border-radius:999px;font-size:9px;font-weight:700;color:' + tierColor + '">' + _esc(tierLabel) + '</span>'
      + '<span style="font-size:10px;color:#94a3b8">' + _esc(p.level) + '</span>'
      + '</div></div></div>';

    // Bio snippet
    if (p.bio) {
      html += '<div style="padding:10px 20px;color:#94a3b8;font-size:11px;line-height:1.5;border-bottom:1px solid rgba(255,255,255,.04)">'
        + '<span style="color:#64748b;font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.5px">Bio</span><br>'
        + _esc(p.bio.length > 120 ? p.bio.slice(0, 117) + '...' : p.bio)
        + '</div>';
    }

    html += '<button type="button" style="display:block;width:calc(100% - 40px);margin:12px 20px;'
      + 'padding:10px;border:1px solid rgba(6,182,212,.3);border-radius:8px;background:rgba(6,182,212,.08);'
      + 'color:#06b6d4;font-size:12px;font-weight:700;cursor:pointer;text-align:center" '
      + 'id="profile-panel-open-full">Open Profile Settings</button>'
      + '</div>';

    // ── Full-only view ──
    html += '<div class="sheet-full-only">'
      + '<div style="padding:24px 20px 8px"><div style="font-size:22px;margin-bottom:6px">👤</div>'
      + '<div style="font-size:14px;font-weight:800;color:#f8fafc">User Profile</div>'
      + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Full profile view — expanded mode</div></div>';

    // Stats grid
    html += '<div style="padding:12px 20px;display:grid;grid-template-columns:1fr 1fr;gap:8px">'
      + '<div style="background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.06);border-radius:8px;padding:10px;text-align:center">'
      + '<div style="font-size:18px;font-weight:800;color:#f8fafc">' + _esc(p.initial) + '</div>'
      + '<div style="font-size:9px;color:#64748b;margin-top:2px">Initial</div></div>'
      + '<div style="background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.06);border-radius:8px;padding:10px;text-align:center">'
      + '<div style="font-size:14px;font-weight:800;color:' + tierColor + '">' + _esc(tierLabel) + '</div>'
      + '<div style="font-size:9px;color:#64748b;margin-top:2px">Tier</div></div>'
      + '<div style="background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.06);border-radius:8px;padding:10px;text-align:center">'
      + '<div style="font-size:14px;font-weight:800;color:#f8fafc">' + _esc(p.level) + '</div>'
      + '<div style="font-size:9px;color:#64748b;margin-top:2px">Experience</div></div>'
      + '<div style="background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.06);border-radius:8px;padding:10px;text-align:center">'
      + '<div style="font-size:14px;font-weight:800;color:#f8fafc">' + (p.avatarUrl ? 'Set' : 'None') + '</div>'
      + '<div style="font-size:9px;color:#64748b;margin-top:2px">Avatar</div></div>'
      + '</div>';

    // Full detail rows
    html += '<div style="padding:8px 20px">';
    var fields = [
      ['Display Name', p.displayName],
      ['Email', p.email || '—'],
      ['Experience Level', p.level],
      ['Tier', tierLabel],
      ['Avatar', p.avatarUrl ? 'Custom image set' : 'Default initial']
    ];
    for (var i = 0; i < fields.length; i++) {
      html += '<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.04)">'
        + '<span style="font-size:11px;color:#64748b">' + _esc(fields[i][0]) + '</span>'
        + '<span style="font-size:12px;font-weight:600;color:#f8fafc;text-align:right;max-width:60%">' + _esc(fields[i][1]) + '</span></div>';
    }
    if (p.bio) {
      html += '<div style="margin-top:10px;padding:10px;background:rgba(255,255,255,.02);border:1px solid rgba(255,255,255,.04);border-radius:8px">'
        + '<div style="font-size:9px;color:#64748b;font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:4px">Bio</div>'
        + '<div style="font-size:11px;color:#94a3b8;line-height:1.5">' + _esc(p.bio) + '</div></div>';
    }
    html += '</div>';

    html += '<div style="padding:12px 20px;color:#94a3b8;font-size:11px;line-height:1.6">'
      + '<p>Click "Open Profile Settings" to edit your name, bio, experience level, avatar, and notification preferences in the full modal.</p>'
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
