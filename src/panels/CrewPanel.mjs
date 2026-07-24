/**
 * CrewPanel — Adventure Crew & Roster (clean visual reskin).
 * ========================================================
 * Visual crew panel with avatar images:
 *   - Leader (index 0) with golden crown + glow
 *   - Companion explorers with cyan accents
 *   - Pet partners with purple accents
 *   - Active/standby orb toggles
 *   - Click card -> right inspector for editing
 *   - Search + inline add in full view
 *
 * Avatar source: window._EXPLORER_IMAGES / window._DOG_IMAGES
 * NO `import` statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _crewWeight(m) {
    if (typeof m.packWeight === 'number') return m.packWeight;
    if (typeof m.weight === 'number') return m.weight;
    return 4.2;
  }

  function _crewInitials(name) {
    if (!name) return '?';
    var parts = String(name).trim().split(/\s+/);
    if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  }

  function _getAvatarUrl(isPet, idx, imgUrl) {
    if (imgUrl) return imgUrl;
    try {
      var arr = isPet
        ? (window._DOG_IMAGES || window.AVATAR_ASSETS && window.AVATAR_ASSETS.dogs || [])
        : (window._EXPLORER_IMAGES || window.AVATAR_ASSETS && window.AVATAR_ASSETS.explorers || []);
      if (arr.length) return arr[idx % arr.length].url || arr[idx % arr.length];
    } catch (_) {}
    return '';
  }

  function _readExplorers() {
    var members = [];
    try {
      var raw = window.localStorage && window.localStorage.getItem('crew_explorers_list');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) members = parsed;
      }
    } catch (_) {}
    if (!members.length) {
      members = [
        { id: 'exp-1', name: 'Alex Rivera', role: 'Trip Leader', icon: '👑', weight: 74, packWeight: 4.8, tripsTogether: 12, isActive: true },
        { id: 'exp-2', name: 'Elena Torres', role: 'Navigator', icon: '🧭', weight: 62, packWeight: 3.9, tripsTogether: 8, isActive: true },
        { id: 'exp-3', name: 'Marc Vance', role: 'First Aid', icon: '⛑️', weight: 81, packWeight: 4.5, tripsTogether: 5, isActive: true },
        { id: 'exp-4', name: 'Sofia Chen', role: 'Photographer', icon: '📷', weight: 58, packWeight: 3.5, tripsTogether: 9, isActive: false }
      ];
    }
    return members;
  }

  function _readPartners() {
    var partners = [];
    try {
      var raw = window.localStorage && window.localStorage.getItem('crew_partners_list');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) partners = parsed;
      }
    } catch (_) {}
    if (!partners.length) {
      partners = [
        { id: 'prt-1', name: 'Kona', species: 'Trail Dog', icon: '🐕', weight: 24, packWeight: 1.2, isActive: true, notes: 'Carries own kibble & folding bowl' }
      ];
    }
    return partners;
  }

  function _saveRoster(explorers, partners) {
    try {
      if (window.localStorage) {
        window.localStorage.setItem('crew_explorers_list', JSON.stringify(explorers));
        window.localStorage.setItem('crew_partners_list', JSON.stringify(partners));
      }
    } catch (_) {}
  }

  function _buildCrewStyle() {
    return '<style>'
      + '@keyframes crewIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}}'
      + '.crew-card{display:flex;align-items:center;gap:12px;padding:10px 12px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;cursor:pointer;transition:all 0.15s;animation:crewIn 0.3s ease-out backwards}'
      + '.crew-card:hover{border-color:rgba(6,182,212,0.35);transform:translateY(-1px);box-shadow:0 4px 14px rgba(0,0,0,0.2)}'
      + '.crew-card.is-pet-card{border-color:rgba(167,139,250,0.15)}'
      + '.crew-card.is-pet-card:hover{border-color:rgba(167,139,250,0.4)}'
      + '.crew-card.is-inactive{opacity:0.5;filter:grayscale(0.5)}'
      + '.crew-avatar{width:44px;height:44px;border-radius:50%;background-size:cover;background-position:center;border:2px solid rgba(255,255,255,0.15);flex-shrink:0;position:relative;box-shadow:0 2px 8px rgba(0,0,0,0.3)}'
      + '.crew-card.is-leader .crew-avatar{border-color:rgba(241,196,15,0.6);box-shadow:0 0 12px rgba(241,196,15,0.3),0 2px 8px rgba(0,0,0,0.3)}'
      + '.crew-card.is-pet-card .crew-avatar{border-color:rgba(167,139,250,0.5);box-shadow:0 2px 8px rgba(167,139,250,0.2)}'
      + '.avatar-emoji{position:absolute;bottom:-2px;right:-2px;width:18px;height:18px;border-radius:50%;background:rgba(0,0,0,0.8);border:2px solid rgba(255,255,255,0.3);display:flex;align-items:center;justify-content:center;font-size:9px;line-height:1;backdrop-filter:blur(4px)}'
      + '.crew-info{flex:1;min-width:0}'
      + '.crew-name{font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
      + '.crew-role{font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:1px}'
      + '.crew-card.is-leader .crew-role{color:#f59e0b;font-weight:700}'
      + '.crew-card.is-pet-card .crew-role{color:#a78bfa}'
      + '.crew-meta{display:flex;align-items:center;gap:8px;flex-shrink:0}'
      + '.crew-weight{font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);font-family:\'Outfit\',sans-serif}'
      + '.crew-card.is-leader .crew-weight{color:#fbbf24}'
      + '.crew-card.is-pet-card .crew-weight{color:#a78bfa}'
      + '.orb-toggle{width:18px;height:18px;border-radius:50%;border:2px solid rgba(255,255,255,0.2);cursor:pointer;transition:all 0.2s;flex-shrink:0}'
      + '.orb-toggle.on{background:#10b981;border-color:#10b981}'
      + '.orb-toggle.off{background:transparent;border-color:rgba(255,255,255,0.15)}'
      + '.orb-toggle:hover{transform:scale(1.15)}'
      + '.leader-badge{display:inline-block;background:linear-gradient(135deg,#fbbf24,#f59e0b);color:#000;font-size:7px;font-weight:900;padding:2px 5px;border-radius:3px;letter-spacing:0.5px;margin-left:4px;vertical-align:middle}'
      + '.crew-section-title{font-size:9px;font-weight:800;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin:10px 0 4px;padding:0 14px}'
      + '.crew-add-row{display:flex;gap:6px;margin-top:8px;padding:8px;background:rgba(255,255,255,0.02);border:1px dashed rgba(255,255,255,0.1);border-radius:8px}'
      + '.crew-add-input{flex:1;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);border-radius:6px;padding:6px 8px;color:var(--text-primary,#f8fafc);font-size:11px;font-family:inherit;outline:none;min-width:0}'
      + '.crew-add-input:focus{border-color:rgba(6,182,212,0.5)}'
      + '.crew-add-input::placeholder{color:var(--text-tertiary,#64748b)}'
      + '.crew-sm-btn{padding:6px 10px;border-radius:6px;font-size:10px;font-weight:700;border:1px solid transparent;cursor:pointer;transition:all 0.15s;white-space:nowrap;font-family:inherit}'
      + '.crew-sm-btn.primary{background:rgba(6,182,212,0.15);border-color:rgba(6,182,212,0.4);color:var(--accent,#06b6d4)}'
      + '.crew-sm-btn.pet{background:rgba(167,139,250,0.15);border-color:rgba(167,139,250,0.4);color:#a78bfa}'
      + '</style>';
  }

  function _buildAvatarHtml(member, idx, isPet) {
    var avatarUrl = _getAvatarUrl(isPet, idx, member.imgUrl);
    var avatarStyle = avatarUrl
      ? 'background-image:url(' + _esc(avatarUrl) + ');'
      : 'background:linear-gradient(135deg,' + (isPet ? '#a78bfa,#7c3aed' : '#06b6d4,#3b82f6') + ');';
    var emoji = member.icon || (isPet ? '🐕' : '👤');
    return '<div class="crew-avatar" style="' + avatarStyle + '">'
      + '<div class="avatar-emoji">' + _esc(emoji) + '</div>'
      + '</div>';
  }

  function _buildCardHtml(member, idx, isPet) {
    var isLeader = !isPet && idx === 0;
    var isActive = member.isActive !== false;
    var delay = (idx * 35) + 'ms';

    return '<div class="crew-card ' + (isLeader ? 'is-leader ' : '') + (isPet ? 'is-pet-card ' : '') + (isActive ? '' : 'is-inactive ') + 'crew-item-clickable" data-idx="' + idx + '" data-pet="' + (isPet ? '1' : '0') + '" style="animation-delay:' + delay + ';">'
      + _buildAvatarHtml(member, idx, isPet)
      + '<div class="crew-info">'
      + '<div class="crew-name">' + _esc(member.name) + (isLeader ? ' <span class="leader-badge">LEAD</span>' : '') + '</div>'
      + '<div class="crew-role">' + _esc(isLeader ? 'Trip Leader' : (isPet ? 'Trail Partner' : (member.role || 'Explorer'))) + '</div>'
      + '</div>'
      + '<div class="crew-meta">'
      + '<div class="crew-weight">' + _crewWeight(member).toFixed(1) + ' kg</div>'
      + '<div class="orb-toggle ' + (isActive ? 'on' : 'off') + '" data-id="' + _esc(member.id) + '" data-pet="' + (isPet ? '1' : '0') + '" title="Toggle active"></div>'
      + '</div>'
      + '</div>';
  }

  function _buildDetailHtml(member, isPet) {
    var name = member.name || 'Crew Member';
    var avatarUrl = _getAvatarUrl(!!isPet, 0, member.imgUrl);
    var bgStyle = avatarUrl
      ? 'background-image:url(' + _esc(avatarUrl) + ');background-size:cover;background-position:center;'
      : 'background:linear-gradient(135deg,' + (isPet ? '#a78bfa,#7c3aed' : '#06b6d4,#3b82f6') + ');';

    return '<div style="padding:18px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">'
      + '<div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));">'
      +   '<div style="width:48px;height:48px;border-radius:50%;' + bgStyle + 'border:2px solid ' + (isPet ? 'rgba(167,139,250,0.5)' : 'rgba(6,182,212,0.4)') + ';display:flex;align-items:center;justify-content:center;font-size:20px;box-shadow:0 2px 10px rgba(0,0,0,0.3);">' + (avatarUrl ? '' : _esc(member.icon || (isPet ? '🐕' : '👤'))) + '</div>'
      +   '<div>'
      +     '<div style="font-family:\'Outfit\',sans-serif;font-size:16px;font-weight:800;color:var(--text-primary,#f8fafc);">' + _esc(name) + '</div>'
      +     '<div style="font-size:11px;color:' + (isPet ? '#a78bfa' : 'var(--accent,#06b6d4)') + ';font-weight:700;margin-top:2px;">' + _esc(isPet ? 'Trail Partner' : (member.role || 'Explorer')) + '</div>'
      +   '</div>'
      + '</div>'
      + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:14px;">'
      +   '<div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:8px;padding:8px;text-align:center;"><div style="font-size:16px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + _crewWeight(member).toFixed(1) + ' kg</div><div style="font-size:9px;color:var(--text-secondary,#94a3b8);">Pack Weight</div></div>'
      +   '<div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:8px;padding:8px;text-align:center;"><div style="font-size:16px;font-weight:800;color:var(--accent,#06b6d4);font-family:\'Outfit\',sans-serif;">' + (member.tripsTogether || 1) + '</div><div style="font-size:9px;color:var(--text-secondary,#94a3b8);">Trips Together</div></div>'
      + '</div>'
      + '<div style="display:flex;flex-direction:column;gap:8px;font-size:12px;color:var(--text-secondary,#94a3b8);line-height:1.5;">'
      +   '<p><strong style="color:var(--text-primary,#f8fafc)">Body Weight:</strong> ' + (member.bodyWeight || member.weight || 70) + ' kg</p>'
      +   '<p><strong style="color:var(--text-primary,#f8fafc)">Notes:</strong> ' + _esc(member.notes || 'No special notes.') + '</p>'
      + '</div>'
      + '</div>';
  }

  function _buildEditFormHtml(member, isPet, idx) {
    var avatarUrl = _getAvatarUrl(isPet, idx, member.imgUrl);
    var name = _esc(member.name || '');
    var role = _esc(isPet ? (member.species || member.role || 'Trail Partner') : (member.role || 'Explorer'));
    var weight = (member.weight || 70);
    var packWeight = _crewWeight(member).toFixed(1);
    var notes = _esc(member.notes || '');

    return '<div style="padding:18px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">'
      + '<div style="display:flex;align-items:center;gap:12px;margin-bottom:16px;padding-bottom:12px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));">'
      +   '<div style="width:56px;height:56px;border-radius:50%;background-size:cover;background-position:center;border:2px solid ' + (isPet ? 'rgba(167,139,250,0.5)' : 'rgba(6,182,212,0.4)') + ';box-shadow:0 2px 10px rgba(0,0,0,0.3);" id="edit-avatar-preview"></div>'
      +   '<div>'
      +     '<div style="font-family:\'Outfit\',sans-serif;font-size:16px;font-weight:800;color:var(--text-primary,#f8fafc);">Edit Member</div>'
      +     '<div style="font-size:11px;color:' + (isPet ? '#a78bfa' : 'var(--accent,#06b6d4)') + ';font-weight:700;margin-top:2px;">' + (isPet ? 'Trail Partner' : 'Explorer') + '</div>'
      +   '</div>'
      + '</div>'
      + '<div style="display:flex;flex-direction:column;gap:10px;">'
      +   '<div><label style="font-size:9px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.5px;display:block;margin-bottom:4px;">Name</label><input type="text" id="edit-name" value="' + name + '" style="width:100%;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);border-radius:6px;padding:7px 10px;color:var(--text-primary,#f8fafc);font-size:12px;font-family:inherit;outline:none;" /></div>'
      +   '<div><label style="font-size:9px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.5px;display:block;margin-bottom:4px;">Role / Species</label><input type="text" id="edit-role" value="' + role + '" style="width:100%;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);border-radius:6px;padding:7px 10px;color:var(--text-primary,#f8fafc);font-size:12px;font-family:inherit;outline:none;" /></div>'
      +   '<div><label style="font-size:9px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.5px;display:block;margin-bottom:4px;">Avatar Image URL</label><input type="text" id="edit-avatar-url" value="' + _esc(avatarUrl) + '" placeholder="https://..." style="width:100%;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);border-radius:6px;padding:7px 10px;color:var(--text-primary,#f8fafc);font-size:12px;font-family:inherit;outline:none;" /></div>'
      +   '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">'
      +     '<div><label style="font-size:9px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.5px;display:block;margin-bottom:4px;">Body Weight (kg)</label><input type="number" id="edit-weight" value="' + weight + '" style="width:100%;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);border-radius:6px;padding:7px 10px;color:var(--text-primary,#f8fafc);font-size:12px;font-family:inherit;outline:none;" /></div>'
      +     '<div><label style="font-size:9px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.5px;display:block;margin-bottom:4px;">Pack Weight (kg)</label><input type="number" id="edit-pack" value="' + packWeight + '" step="0.1" style="width:100%;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);border-radius:6px;padding:7px 10px;color:var(--text-primary,#f8fafc);font-size:12px;font-family:inherit;outline:none;" /></div>'
      +   '</div>'
      +   '<div><label style="font-size:9px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.5px;display:block;margin-bottom:4px;">Notes</label><textarea id="edit-notes" rows="2" style="width:100%;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);border-radius:6px;padding:7px 10px;color:var(--text-primary,#f8fafc);font-size:12px;font-family:inherit;outline:none;resize:vertical;">' + notes + '</textarea></div>'
      + '</div>'
      + '<div style="display:flex;gap:8px;margin-top:14px;padding-top:12px;border-top:1px solid var(--border-mockup,rgba(255,255,255,0.08));">'
      +   '<button type="button" id="edit-save" style="flex:1;padding:9px;border-radius:6px;font-size:12px;font-weight:700;border:1px solid rgba(16,185,129,0.4);background:rgba(16,185,129,0.15);color:#10b981;cursor:pointer;font-family:inherit;">Save</button>'
      +   '<button type="button" id="edit-delete" style="padding:9px 12px;border-radius:6px;font-size:12px;font-weight:700;border:1px solid rgba(239,68,68,0.3);background:rgba(239,68,68,0.1);color:#ef4444;cursor:pointer;font-family:inherit;">Delete</button>'
      + '</div>'
      + '</div>';
  }

  function _openEditSubpanel(member, isPet, idx) {
    if (!member) return;
    var html = _buildEditFormHtml(member, isPet, idx);
    if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
      window.globalRightInspector.openSubPanel('crew-edit', {
        title: 'Edit ' + member.name,
        icon: isPet ? '🐕' : '✏️',
        props: { html: html, member: member, isPet: isPet, idx: idx }
      });

      // Wire edit form buttons after subpanel renders
      setTimeout(function () {
        var saveBtn = document.getElementById('edit-save');
        var delBtn = document.getElementById('edit-delete');
        if (saveBtn) {
          saveBtn.addEventListener('click', function () {
            var nameEl = document.getElementById('edit-name');
            var roleEl = document.getElementById('edit-role');
            var avatarEl = document.getElementById('edit-avatar-url');
            var weightEl = document.getElementById('edit-weight');
            var packEl = document.getElementById('edit-pack');
            var notesEl = document.getElementById('edit-notes');
            if (!nameEl || !nameEl.value.trim()) {
              if (typeof window.globalShowToast === 'function') window.globalShowToast('Name is required.', 'error');
              return;
            }
            var list = isPet ? _readPartners() : _readExplorers();
            var target = list[idx];
            if (!target) return;
            target.name = nameEl.value.trim();
            target.role = roleEl ? roleEl.value.trim() : target.role;
            if (avatarEl && avatarEl.value.trim()) target.imgUrl = avatarEl.value.trim();
            if (weightEl) target.weight = parseFloat(weightEl.value) || target.weight;
            if (packEl) target.packWeight = parseFloat(packEl.value) || target.packWeight;
            if (notesEl) target.notes = notesEl.value.trim();
            _saveRoster(_readExplorers(), _readPartners());
            mount(slotEl, props);
            if (typeof window.globalRightInspector && typeof window.globalRightInspector.close === 'function') window.globalRightInspector.close();
          });
        }
        if (delBtn) {
          delBtn.addEventListener('click', function () {
            var list = isPet ? _readPartners() : _readExplorers();
            list.splice(idx, 1);
            _saveRoster(_readExplorers(), _readPartners());
            mount(slotEl, props);
            if (typeof window.globalRightInspector && typeof window.globalRightInspector.close === 'function') window.globalRightInspector.close();
          });
        }
      }, 50);
    }
  }

  function _buildBigAvatarHtml(member, idx, isPet) {
    var avatarUrl = _getAvatarUrl(isPet, idx, member.imgUrl);
    var avatarStyle = avatarUrl
      ? 'background-image:url(' + _esc(avatarUrl) + ');'
      : 'background:linear-gradient(135deg,' + (isPet ? '#a78bfa,#7c3aed' : '#06b6d4,#3b82f6') + ');';
    var emoji = member.icon || (isPet ? '🐕' : '👤');
    var isLeader = !isPet && idx === 0;
    var size = 72;

    return '<div class="crew-big-avatar crew-item-clickable" data-idx="' + idx + '" data-pet="' + (isPet ? '1' : '0') + '" style="width:' + size + 'px;height:' + size + 'px;border-radius:50%;' + avatarStyle + 'background-size:cover;background-position:center;border:3px solid ' + (isLeader ? 'rgba(241,196,15,0.7)' : (isPet ? 'rgba(167,139,250,0.5)' : 'rgba(6,182,212,0.35)')) + ';box-shadow:0 4px 16px rgba(0,0,0,0.35);cursor:pointer;transition:all 0.2s;flex-shrink:0;position:relative;" onmouseover="this.style.transform=\'translateY(-3px)\';this.style.boxShadow=\'0 8px 24px rgba(0,0,0,0.4)\'" onmouseout="this.style.transform=\'\';this.style.boxShadow=\'0 4px 16px rgba(0,0,0,0.35)\'">'
      + '<div style="position:absolute;bottom:-2px;right:-2px;width:24px;height:24px;border-radius:50%;background:rgba(0,0,0,0.8);border:2px solid rgba(255,255,255,0.3);display:flex;align-items:center;justify-content:center;font-size:12px;line-height:1;backdrop-filter:blur(4px);">' + _esc(emoji) + '</div>'
      + (isLeader ? '<div style="position:absolute;top:-10px;left:50%;transform:translateX(-50%);font-size:16px;filter:drop-shadow(0 2px 3px rgba(241,196,15,0.6));">👑</div>' : '')
      + '</div>';
  }

  function _buildHtml(props) {
    var explorers = _readExplorers();
    var partners = _readPartners();
    var activeExplorers = explorers.filter(function (e) { return e.isActive !== false; });
    var activePartners = partners.filter(function (p) { return p.isActive !== false; });
    var allActive = activeExplorers.concat(activePartners);
    var totalPackW = 0;
    for (var i = 0; i < allActive.length; i++) totalPackW += _crewWeight(allActive[i]);

    var html = _buildCrewStyle();

    if (props && props.designingContext === true) {
      html += '<div data-td-designing-context="1" style="background:rgba(167,139,250,.10);border:1px solid rgba(167,139,250,.30);padding:8px 12px;margin:0 0 10px;border-radius:8px;display:flex;align-items:center;gap:8px"><button type="button" id="crew-panel-back-to-td" style="background:transparent;border:none;color:#a78bfa;cursor:pointer;font-size:11px;font-weight:700;padding:0;font-family:inherit">← Back to Trip Designer</button></div>';
    }

    html += '<div class="sheet-condensed" style="font-family:\'Inter\',sans-serif;">';

    // Header
    html += '<div style="padding:14px 16px 10px;position:relative;">'
      + '<div style="position:absolute;top:12px;right:16px;font-size:9px;color:var(--text-tertiary,#64748b);font-weight:600;">👥 Crew</div>'
      + '<div style="font-size:22px;margin-bottom:4px">👥</div>'
      + '<div style="font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif">Adventure Crew</div>'
      + '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:2px">' + activeExplorers.length + ' explorers · ' + activePartners.length + ' pet' + (activePartners.length !== 1 ? 's' : '') + ' · ' + allActive.length + ' active</div>'
      + '</div>';

    // Compact stats
    html += '<div style="padding:0 14px 10px;"><div style="display:flex;gap:6px;">'
      + '<div style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:8px;text-align:center;"><div style="font-size:16px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + allActive.length + '</div><div style="font-size:8px;color:var(--text-secondary,#94a3b8);">Active</div></div>'
      + '<div style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:8px;text-align:center;"><div style="font-size:16px;font-weight:800;color:var(--accent,#06b6d4);font-family:\'Outfit\',sans-serif;">' + totalPackW.toFixed(1) + '<span style="font-size:10px;font-weight:600;">kg</span></div><div style="font-size:8px;color:var(--text-secondary,#94a3b8);">Pack</div></div>'
      + '</div></div>';

    // Explorers
    html += '<div class="crew-section-title">Explorers</div>';
    html += '<div style="display:flex;flex-direction:column;gap:4px;padding:0 10px;">';
    for (var e = 0; e < explorers.length; e++) {
      html += _buildCardHtml(explorers[e], e, false);
    }
    html += '</div>';

    // Partners
    if (partners.length) {
      html += '<div class="crew-section-title">Trail Partners</div>';
      html += '<div style="display:flex;flex-direction:column;gap:4px;padding:0 10px;">';
      for (var p = 0; p < partners.length; p++) {
        html += _buildCardHtml(partners[p], p, true);
      }
      html += '</div>';
    }

    html += '</div>';

    // CTA
    html += '<button type="button" style="display:flex;align-items:center;justify-content:center;gap:6px;width:calc(100% - 24px);margin:0 12px 12px;padding:8px;border:1px solid rgba(6,182,212,0.3);border-radius:6px;background:rgba(6,182,212,0.08);color:var(--accent,#06b6d4);font-size:11px;font-weight:700;cursor:pointer;transition:all 0.15s;" id="crew-panel-open-full"><span style="font-size:12px">⛶</span> Open Crew Manager</button>';

    // ── Full-only view ──
    html += '<div class="sheet-full-only" style="padding:16px;font-family:\'Inter\',sans-serif;">';

    // Big horizontal avatar lineup
    html += '<div style="margin-bottom:12px;"><div style="font-size:9px;font-weight:800;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:10px;">Crew Lineup</div>';
    html += '<div style="display:flex;align-items:flex-end;gap:14px;overflow-x:auto;padding:8px 4px;">';
    for (var b = 0; b < explorers.length; b++) {
      html += '<div style="display:flex;flex-direction:column;align-items:center;gap:4px;">'
        + _buildBigAvatarHtml(explorers[b], b, false)
        + '<div style="font-size:10px;font-weight:700;color:var(--text-primary,#f8fafc);white-space:nowrap;max-width:72px;overflow:hidden;text-overflow:ellipsis;">' + _esc(explorers[b].name) + '</div>'
        + '<div style="font-size:9px;color:#f59e0b;font-weight:600;">' + _esc(b === 0 ? 'Leader' : 'Explorer') + '</div>'
        + '</div>';
    }
    for (var bp = 0; bp < partners.length; bp++) {
      html += '<div style="display:flex;flex-direction:column;align-items:center;gap:4px;">'
        + _buildBigAvatarHtml(partners[bp], bp, true)
        + '<div style="font-size:10px;font-weight:700;color:var(--text-primary,#f8fafc);white-space:nowrap;max-width:72px;overflow:hidden;text-overflow:ellipsis;">' + _esc(partners[bp].name) + '</div>'
        + '<div style="font-size:9px;color:#a78bfa;font-weight:600;">Trail Partner</div>'
        + '</div>';
    }
    html += '</div></div>';

    // Add row full — better distributed
    html += '<div style="display:flex;gap:6px;margin-top:10px;padding:8px;background:rgba(255,255,255,0.02);border:1px dashed rgba(255,255,255,0.1);border-radius:8px;">'
      + '<input type="text" class="crew-add-input" id="crew-add-name-full" placeholder="Name…" maxlength="30" style="flex:2;" />'
      + '<input type="text" class="crew-add-input" id="crew-add-role-full" placeholder="Role…" maxlength="20" style="flex:1;" />'
      + '<button type="button" class="crew-sm-btn primary" id="crew-add-explorer-full" style="flex:1;">+ Human</button>'
      + '<button type="button" class="crew-sm-btn pet" id="crew-add-pet-full" style="flex:1;">+ Pet</button>'
      + '</div>';

    html += '</div>';
    return html;
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    var explorers = _readExplorers();
    var partners = _readPartners();
    slotEl.innerHTML = _buildHtml(props);

    var backBtn = slotEl.querySelector('#crew-panel-back-to-td');
    if (backBtn) {
      backBtn.addEventListener('click', function () {
        try {
          if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') window.globalRightInspector.close();
          if (window.globalShellMode && typeof window.globalShellMode.set === 'function') window.globalShellMode.set('designing');
        } catch (_) {}
      });
    }

    var ctaBtn = slotEl.querySelector('#crew-panel-open-full');
    if (ctaBtn) {
      ctaBtn.addEventListener('click', function () {
        try {
          var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
          if (wrapper) wrapper.classList.add('fullscreen');
        } catch (_) {}
      });
    }

    // Big avatar click -> edit subpanel
    var bigAvatars = slotEl.querySelectorAll('.crew-big-avatar');
    for (var ba = 0; ba < bigAvatars.length; ba++) {
      (function (el) {
        el.addEventListener('click', function () {
          var idx = parseInt(el.getAttribute('data-idx'), 10);
          var isPet = el.getAttribute('data-pet') === '1';
          var list = isPet ? partners : explorers;
          if (!isNaN(idx) && list[idx]) {
            _openEditSubpanel(list[idx], !!isPet, idx);
          }
        });
      })(bigAvatars[ba]);
    }

    // Orb toggle
    var orbs = slotEl.querySelectorAll('.orb-toggle');
    for (var o = 0; o < orbs.length; o++) {
      (function (orb) {
        orb.addEventListener('click', function (ev) {
          ev.stopPropagation();
          var id = orb.getAttribute('data-id');
          var isPet = orb.getAttribute('data-pet') === '1';
          var list = isPet ? partners : explorers;
          var target = null;
          for (var i = 0; i < list.length; i++) {
            if (list[i].id === id) { target = list[i]; break; }
          }
          if (!target) return;
          if (target.isActive !== false) {
            var activeList = isPet
              ? partners.filter(function (p) { return p.isActive !== false; })
              : explorers.filter(function (e) { return e.isActive !== false; });
            if (activeList.length <= 1) {
              if (typeof window.globalShowToast === 'function') window.globalShowToast('At least one member must remain active.', 'error');
              return;
            }
          }
          target.isActive = !target.isActive;
          _saveRoster(explorers, partners);
          mount(slotEl, props);
        });
      })(orbs[o]);
    }

    // Card click -> detail subpanel in right inspector
    var clickables = slotEl.querySelectorAll('.crew-item-clickable');
    for (var c = 0; c < clickables.length; c++) {
      (function (el) {
        el.addEventListener('click', function (ev) {
          if (ev.target && ev.target.closest('.orb-toggle')) return;
          var idx = parseInt(el.getAttribute('data-idx'), 10);
          var isPet = el.getAttribute('data-pet') === '1';
          var list = isPet ? partners : explorers;
          if (!isNaN(idx) && list[idx]) {
            _openDetail(list[idx], !!isPet);
          }
        });
      })(clickables[c]);
    }

    function _openDetail(member, isPet) {
      if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
        window.globalRightInspector.openSubPanel('crew-detail', {
          title: member.name,
          icon: isPet ? '🐕' : '👤',
          props: { html: _buildDetailHtml(member, isPet), member: member, isPet: isPet }
        });
      }
    }

    // Add member
    function doAddMember(isPet) {
      var suffix = slotEl.querySelector('.sheet-full-only') ? '-full' : '';
      var nameInput = slotEl.querySelector('#crew-add-name' + suffix);
      var roleInput = slotEl.querySelector('#crew-add-role' + suffix);
      var name = nameInput ? nameInput.value.trim() : '';
      var role = roleInput ? roleInput.value.trim() : '';
      if (!name) {
        if (typeof window.globalShowToast === 'function') window.globalShowToast('Please enter a name.', 'error');
        return;
      }
      var list = isPet ? partners : explorers;
      var newMember = {
        id: (isPet ? 'prt-' : 'exp-') + Date.now(),
        name: name,
        role: role || (isPet ? 'Trail Partner' : 'Explorer'),
        icon: isPet ? '🐕' : '👤',
        weight: isPet ? 22 : 70,
        packWeight: isPet ? 1.5 : 4.0,
        tripsTogether: 1,
        isActive: true
      };
      list.push(newMember);
      _saveRoster(explorers, partners);
      mount(slotEl, props);
    }

    var addBtns = slotEl.querySelectorAll('#crew-add-explorer, #crew-add-explorer-full');
    for (var ab = 0; ab < addBtns.length; ab++) {
      addBtns[ab].addEventListener('click', function () { doAddMember(false); });
    }
    var petBtns = slotEl.querySelectorAll('#crew-add-pet, #crew-add-pet-full');
    for (var pb = 0; pb < petBtns.length; pb++) {
      petBtns[pb].addEventListener('click', function () { doAddMember(true); });
    }
  }

  var CrewPanel = {
    mount: mount,
    unmount: function () {},
    refresh: mount,
    getContent: function (props) { return _buildHtml(props); }
  };

  if (typeof window !== 'undefined') {
    window.CrewPanel = CrewPanel;
  }
})();
