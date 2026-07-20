/**
 * ProfilePanel — PR-P.3 — inspector-slot adapter for Profile.
 * =============================================================
 * Full UI/UX Reskin pass with live profile editing:
 *   - Outfit headings (font-weight: 800) & Inter body text
 *   - Live user identity resolution (__userIdentity, currentUser, td_user_profile)
 *   - Inline profile editor form (Name, Email, Level, Bio, Primary Activity)
 *   - Save Profile action with instant persistence to localStorage & auth caches
 *   - Mini stats (Trips, Total Distance, Elevation, Tier)
 *   - Subpanel Inspector Overlay support
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/panels/panel-content.tests.js
 */

(function () {
  'use strict';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _readProfile() {
    var out = {
      displayName: 'Alex Explorer',
      initial: 'A',
      avatarUrl: '',
      isPro: true,
      isDeveloper: true,
      email: 'alex@ultralight.io',
      bio: 'Passionate ultralight thru-hiker & alpine explorer. Always optimizing base weight for multi-week wilderness treks.',
      level: 'Ultralight Specialist',
      activity: 'Thru-Hiking',
      tripsCount: 14,
      totalKm: 1240,
      elevationGain: 48500
    };

    try {
      if (typeof window === 'undefined') return out;

      var src = null;
      if (typeof window.__userIdentity === 'object' && window.__userIdentity) {
        src = window.__userIdentity;
      } else if (window.currentUser) {
        src = window.currentUser;
      }

      if (src) {
        if (src.displayName || src.name) out.displayName = String(src.displayName || src.name);
        if (src.initial) out.initial = String(src.initial).charAt(0).toUpperCase();
        else if (out.displayName) out.initial = out.displayName.charAt(0).toUpperCase();
        out.avatarUrl = src.avatarUrl || src.photoURL || src.photo || '';
        out.isPro = !!(src.isPro || src.tier === 'pro');
        out.isDeveloper = !!src.isDeveloper;
        if (src.email) out.email = String(src.email);
      }

      if (typeof window.globalGetUserTier === 'function' && window.globalGetUserTier() === 'pro') {
        out.isPro = true;
      }

      try {
        var raw = window.localStorage && window.localStorage.getItem('td_user_profile');
        if (raw) {
          var parsed = JSON.parse(raw);
          if (parsed) {
            if (parsed.name) { out.displayName = String(parsed.name); out.initial = out.displayName.charAt(0).toUpperCase(); }
            if (parsed.bio) out.bio = String(parsed.bio);
            if (parsed.level) out.level = String(parsed.level);
            if (parsed.email) out.email = String(parsed.email);
            if (parsed.activity) out.activity = String(parsed.activity);
          }
        }
      } catch (_) {}
    } catch (_) {}

    return out;
  }

  function _saveProfile(data) {
    try {
      if (window.localStorage) {
        window.localStorage.setItem('td_user_profile', JSON.stringify(data));
      }
      if (typeof window.__userIdentity === 'object' && window.__userIdentity) {
        window.__userIdentity.displayName = data.name;
        window.__userIdentity.email = data.email;
      }
    } catch (_) {}
  }

  function _buildHtml(props) {
    var p = _readProfile();
    var tierLabel = p.isPro ? 'PRO' : (p.isDeveloper ? 'DEV' : 'Basic');
    var tierColor = p.isPro ? '#06b6d4' : (p.isDeveloper ? '#a78bfa' : '#94a3b8');

    // ── Condensed view ──
    var html = '<div class="sheet-condensed" style="font-family:\'Inter\',sans-serif;">'
      + '<div style="padding:18px 20px 10px;">'
      + '<div style="font-size:24px;margin-bottom:6px">👤</div>'
      + '<div style="font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif">User Profile</div>'
      + '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:3px">' + _esc(p.level) + ' · ' + _esc(tierLabel) + ' Member</div></div>';

    // Avatar + Header card
    html += '<div style="padding:12px 20px;display:flex;align-items:center;gap:14px;background:rgba(255,255,255,0.03);border-y:1px solid var(--border-mockup,rgba(255,255,255,0.06));">'
      + '<div style="flex-shrink:0;width:52px;height:52px;border-radius:50%;background:linear-gradient(135deg,rgba(6,182,212,0.3),rgba(59,130,246,0.2));border:2px solid var(--accent,#06b6d4);'
      + 'display:flex;align-items:center;justify-content:center;font-size:22px;font-weight:800;color:var(--text-primary,#f8fafc);position:relative;">'
      + _esc(p.initial)
      + '<span style="position:absolute;bottom:-4px;right:-4px;background:var(--accent,#06b6d4);color:#000;font-size:9px;font-weight:900;padding:2px 6px;border-radius:999px;letter-spacing:0.4px;">' + _esc(tierLabel) + '</span>'
      + '</div>'
      + '<div style="flex:1;min-width:0;">'
      + '<div style="font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _esc(p.displayName) + '</div>'
      + '<div style="font-size:11px;color:var(--accent,#06b6d4);font-weight:600;margin-top:2px;">' + _esc(p.email || 'No email linked') + '</div>'
      + '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:2px;">📍 Primary: ' + _esc(p.activity) + '</div>'
      + '</div></div>';

    // Mini Stats
    html += '<div class="mini-section" style="padding:12px 20px;"><div class="mini-stats" style="display:flex;gap:8px;">'
      + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px;text-align:center;"><div class="v" style="font-size:18px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + p.tripsCount + '</div><div class="l" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Trips</div></div>'
      + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px;text-align:center;"><div class="v" style="font-size:18px;font-weight:800;color:var(--accent,#06b6d4);font-family:\'Outfit\',sans-serif;">' + p.totalKm + '</div><div class="l" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Total km</div></div>'
      + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px;text-align:center;"><div class="v" style="font-size:18px;font-weight:800;color:#10b981;font-family:\'Outfit\',sans-serif;">' + Math.round(p.elevationGain / 1000) + 'k</div><div class="l" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Elev m</div></div>'
      + '</div></div>';

    // Bio snippet
    if (p.bio) {
      html += '<div style="padding:0 20px 10px;color:var(--text-secondary,#94a3b8);font-size:11px;line-height:1.5;">'
        + '<div style="font-size:10px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:4px;">Explorer Bio</div>'
        + '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:10px;">' + _esc(p.bio) + '</div>'
        + '</div>';
    }

    html += '<button type="button" style="display:flex;align-items:center;justify-content:center;gap:8px;width:calc(100% - 40px);margin:14px 20px;'
      + 'padding:12px;border:1px solid rgba(6,182,212,0.3);border-radius:var(--radius-sm,8px);background:rgba(6,182,212,0.08);'
      + 'color:var(--accent,#06b6d4);font-size:13px;font-weight:700;cursor:pointer;transition:all 0.15s;" '
      + 'id="profile-panel-open-full"><span style="font-size:15px">⛶</span> Edit Profile & Settings</button>'
      + '</div>';

    // ── Full-only view ──
    html += '<div class="sheet-full-only" style="padding:16px 20px 24px;font-family:\'Inter\',sans-serif;">'
      + '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));padding-bottom:12px;">'
      + '<h3 style="margin:0;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;font-size:18px;font-weight:800;">👤 Profile Settings & Bio</h3>'
      + '</div>';

    // Editor Form
    html += '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;padding:18px;display:flex;flex-direction:column;gap:14px;">'
      + '<div><label style="font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);display:block;margin-bottom:4px;">Display Name</label>'
      + '<input type="text" id="prof-input-name" value="' + _esc(p.displayName) + '" style="width:100%;padding:8px 12px;background:rgba(255,255,255,0.04);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:8px;color:var(--text-primary,#f8fafc);font-size:13px;outline:none;" /></div>'
      + '<div><label style="font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);display:block;margin-bottom:4px;">Email Address</label>'
      + '<input type="text" id="prof-input-email" value="' + _esc(p.email) + '" style="width:100%;padding:8px 12px;background:rgba(255,255,255,0.04);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:8px;color:var(--text-primary,#f8fafc);font-size:13px;outline:none;" /></div>'
      + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">'
      + '<div><label style="font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);display:block;margin-bottom:4px;">Experience Level</label>'
      + '<input type="text" id="prof-input-level" value="' + _esc(p.level) + '" style="width:100%;padding:8px 12px;background:rgba(255,255,255,0.04);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:8px;color:var(--text-primary,#f8fafc);font-size:13px;outline:none;" /></div>'
      + '<div><label style="font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);display:block;margin-bottom:4px;">Primary Activity</label>'
      + '<input type="text" id="prof-input-activity" value="' + _esc(p.activity) + '" style="width:100%;padding:8px 12px;background:rgba(255,255,255,0.04);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:8px;color:var(--text-primary,#f8fafc);font-size:13px;outline:none;" /></div>'
      + '</div>'
      + '<div><label style="font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);display:block;margin-bottom:4px;">Bio / Outdoor Bio</label>'
      + '<textarea id="prof-input-bio" rows="3" style="width:100%;padding:8px 12px;background:rgba(255,255,255,0.04);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:8px;color:var(--text-primary,#f8fafc);font-size:13px;outline:none;resize:vertical;">' + _esc(p.bio) + '</textarea></div>'
      + '<button type="button" class="btn" id="prof-save-btn" style="padding:10px 16px;border-radius:8px;font-size:12px;font-weight:700;border:1px solid rgba(6,182,212,0.4);background:rgba(6,182,212,0.18);color:var(--accent,#06b6d4);cursor:pointer;align-self:flex-end;">💾 Save Profile</button>'
      + '</div>';

    html += '</div>';
    return html;
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    slotEl.innerHTML = _buildHtml(props);

    var cta = slotEl.querySelector('#profile-panel-open-full');
    if (cta) {
      cta.addEventListener('click', function () {
        var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }

    var saveBtn = slotEl.querySelector('#prof-save-btn');
    if (saveBtn) {
      saveBtn.addEventListener('click', function () {
        var nameInput = slotEl.querySelector('#prof-input-name');
        var emailInput = slotEl.querySelector('#prof-input-email');
        var levelInput = slotEl.querySelector('#prof-input-level');
        var actInput = slotEl.querySelector('#prof-input-activity');
        var bioInput = slotEl.querySelector('#prof-input-bio');

        var data = {
          name: nameInput ? nameInput.value : 'Alex Explorer',
          email: emailInput ? emailInput.value : 'alex@ultralight.io',
          level: levelInput ? levelInput.value : 'Ultralight Specialist',
          activity: actInput ? actInput.value : 'Thru-Hiking',
          bio: bioInput ? bioInput.value : ''
        };

        _saveProfile(data);
        mount(slotEl, props);
      });
    }
  }

  var ProfilePanel = {
    mount: mount,
    unmount: function () {},
    refresh: mount,
    getContent: function (props) { return _buildHtml(props); }
  };

  if (typeof window !== 'undefined') {
    window.ProfilePanel = ProfilePanel;
  }
})();
