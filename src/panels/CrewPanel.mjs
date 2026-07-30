/**
 * CrewPanel — Adventure Crew & Roster (v2 mockup-based redesign).
 * ==================================================================
 * Phase 138 PR-N: Full rewrite based on crew_manager_full_mockup.html.
 *
 * Features:
 *   - Grid view (big cards like mockup) + Table view toggle
 *   - Arrow buttons (↑ ↓) for reordering
 *   - Weight slider for body weight (1–300 kg)
 *   - Pet size chips (small/medium/large) + slider
 *   - No pack weight (removed per user request)
 *   - Image URL input + "🎲 Random" button (Unsplash → initials fallback)
 *   - Emoji badge picker
 *   - Slide-in edit sub-panel via globalRightInspector
 *   - MongoDB persistence (API.rpc) with localStorage fallback
 *   - No import roster (removed per user request)
 *
 * Mount contract:
 *   CrewPanel = { mount(slotEl, props), unmount(slotEl) }
 *   Registered as 'crew' in index-shell.html → InspectorSlot
 */

(function () {
  'use strict';

  // ═══ Constants ═════════════════════════════════════════════════════════

  var STORAGE_KEY_EXPLORERS = 'crew_explorers_list';
  var STORAGE_KEY_PARTNERS = 'crew_partners_list';
  var VIEW_MODE_KEY = 'td_crew_view_mode';

  var PET_SIZES = ['small', 'medium', 'large'];
  var PET_SIZE_LABELS = { small: 'Small (<15kg)', medium: 'Medium (15–30kg)', large: 'Large (>30kg)' };

  var RANDOM_IMAGES = [
    'https://images.unsplash.com/photo-1506794778202-cad84cf45f15?w=300&h=300&fit=crop&crop=face',
    'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=300&h=300&fit=crop&crop=face',
    'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=300&h=300&fit=crop&crop=face',
    'https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=300&h=300&fit=crop&crop=face',
    'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=300&h=300&fit=crop&crop=face',
    'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=300&h=300&fit=crop&crop=face',
    'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=300&h=300&fit=crop&crop=face',
    'https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?w=300&h=300&fit=crop&crop=face',
  ];

  var RANDOM_DOGS = [
    'https://images.unsplash.com/photo-1583511655857-b6948de363d1?w=300&h=300&fit=crop&crop=face',
    'https://images.unsplash.com/photo-1552053831-71594a27632d?w=300&h=300&fit=crop&crop=face',
    'https://images.unsplash.com/photo-1537151608828-ea2b11777ee8?w=300&h=300&fit=crop&crop=face',
    'https://images.unsplash.com/photo-1561037404-61cd46aa615b?w=300&h=300&fit=crop&crop=face',
  ];

  var EMOJI_OPTIONS = ['👤','👑','🧭','⛑️','📷','🎒','🏕️','🔥','🧗','🚵','🎣','🗺️','🩺','🔧','📡','🐕','🐕‍🦺','🐩','🐾','🐶','🦮'];

  // ═══ Helpers ════════════════════════════════════════════════════════════

  function _esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _escAttr(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;')
      .replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function _initials(name) {
    if (!name) return '?';
    var parts = String(name).trim().split(/\s+/);
    if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  }

  function _uid(prefix) {
    return (prefix || 'exp-') + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
  }

  // ═══ Data layer ════════════════════════════════════════════════════════

  var _allMembers = [];
  var _slotEl = null;
  var _props = null;
  var _initialLoadDone = false;

  function _readLocalExplorers() {
    try {
      var raw = window.localStorage && window.localStorage.getItem(STORAGE_KEY_EXPLORERS);
      if (raw) { var parsed = JSON.parse(raw); if (Array.isArray(parsed)) return parsed; }
    } catch (_) {}
    return [];
  }

  function _readLocalPartners() {
    try {
      var raw = window.localStorage && window.localStorage.getItem(STORAGE_KEY_PARTNERS);
      if (raw) { var parsed = JSON.parse(raw); if (Array.isArray(parsed)) return parsed; }
    } catch (_) {}
    return [];
  }

  function _saveLocal(explorers, partners) {
    try {
      if (window.localStorage) {
        window.localStorage.setItem(STORAGE_KEY_EXPLORERS, JSON.stringify(explorers));
        window.localStorage.setItem(STORAGE_KEY_PARTNERS, JSON.stringify(partners));
      }
    } catch (_) {}
  }

  function _defaultExplorers() {
    return [
      { memberId: 'exp-1', type: 'explorer', name: 'Alex Rivera', role: 'Trip Leader', emoji: '👑', weight: 74, isActive: true, sortOrder: 0 },
      { memberId: 'exp-2', type: 'explorer', name: 'Elena Torres', role: 'Navigator', emoji: '🧭', weight: 62, isActive: true, sortOrder: 1 },
      { memberId: 'exp-3', type: 'explorer', name: 'Marc Vance', role: 'First Aid', emoji: '⛑️', weight: 81, isActive: true, sortOrder: 2 },
      { memberId: 'exp-4', type: 'explorer', name: 'Sofia Chen', role: 'Photographer', emoji: '📷', weight: 58, isActive: false, sortOrder: 3 },
    ];
  }

  function _defaultPartners() {
    return [
      { memberId: 'prt-1', type: 'partner', name: 'Kona', role: 'Trail Dog', emoji: '🐕', weight: 24, petSize: 'large', isActive: true, sortOrder: 0, notes: 'Carries own kibble & folding bowl' },
    ];
  }

  function _loadFromLocalWithDefaults() {
    var explorers = _readLocalExplorers();
    var partners = _readLocalPartners();
    if (!explorers.length) explorers = _defaultExplorers();
    if (!partners.length) partners = _defaultPartners();
    _allMembers = explorers.concat(partners).sort(function (a, b) { return (a.sortOrder || 0) - (b.sortOrder || 0); });
    _initialLoadDone = true;
  }

  function _loadMembers(callback) {
    if (window.API && typeof window.API.rpc === 'function') {
      window.API.rpc('getCrewMembers').then(function (members) {
        if (members && members.length) {
          _allMembers = members;
          // Persist server data to localStorage as cache
          _saveLocal(
            _allMembers.filter(function (m) { return m.type === 'explorer'; }),
            _allMembers.filter(function (m) { return m.type === 'partner'; })
          );
          _initialLoadDone = true;
          // BUGFIX: trigger re-render so server data actually appears in the UI
          _softRefresh();
          if (callback) callback();
        } else {
          _loadFromLocalWithDefaults();
          if (callback) callback();
        }
      }).catch(function () {
        _loadFromLocalWithDefaults();
        if (callback) callback();
      });
    } else {
      _loadFromLocalWithDefaults();
      if (callback) callback();
    }
  }

  function _persistMember(member, callback) {
    _saveToLocal(member);
    if (window.API && typeof window.API.rpc === 'function') {
      window.API.rpc('saveCrewMember', member).then(function () {
        if (callback) callback(true);
      }).catch(function () {
        if (callback) callback(true);  // localStorage save succeeded, don't block UI
      });
    } else {
      if (callback) callback(true);
    }
  }

  function _deleteServerMember(memberId, callback) {
    if (window.API && typeof window.API.rpc === 'function') {
      window.API.rpc('deleteCrewMember', memberId).then(function () {
        if (callback) callback(true);
      }).catch(function () {
        if (callback) callback(true);
      });
    } else {
      if (callback) callback(true);
    }
  }

  function _persistOrder(callback) {
    var ids = _allMembers.map(function (m) { return m.memberId; });
    if (window.API && typeof window.API.rpc === 'function') {
      window.API.rpc('reorderCrewMembers', ids).then(function () {
        if (callback) callback();
      }).catch(function () { if (callback) callback(); });
    } else {
      if (callback) callback();
    }
  }

  function _saveToLocal(member) {
    var explorers = _readLocalExplorers();
    var partners = _readLocalPartners();
    var list = member.type === 'partner' ? partners : explorers;
    var idx = -1;
    for (var i = 0; i < list.length; i++) { if (list[i].memberId === member.memberId) { idx = i; break; } }
    if (idx >= 0) { list[idx] = member; } else { list.push(member); }
    _saveLocal(explorers, partners);
  }

  function _explorers() { return _allMembers.filter(function (m) { return m.type === 'explorer'; }); }
  function _partners() { return _allMembers.filter(function (m) { return m.type === 'partner'; }); }
  function _activeCount() { return _allMembers.filter(function (m) { return m.isActive !== false; }).length; }
  function _getViewMode() { try { return window.localStorage && window.localStorage.getItem(VIEW_MODE_KEY) || 'grid'; } catch (_) { return 'grid'; } }
  function _setViewMode(mode) { try { if (window.localStorage) window.localStorage.setItem(VIEW_MODE_KEY, mode); } catch (_) {} }

  // ═══ CSS ════════════════════════════════════════════════════════════════

  function _injectCss() {
    // CSS is now loaded via src/panels/CrewPanel.css (inlined in index-shell.html)
    // The CSS file includes all cv2-* classes, @keyframes, and media queries
  }

  // ═══ Build HTML ═════════════════════════════════════════════════════════

  function _buildCardHtml(member, explorerIdx) {
    var isPet = member.type === 'partner';
    // BUGFIX: use explorer sub-array index so leader badge survives reordering
    var isLeader = !isPet && explorerIdx === 0;
    var isActive = member.isActive !== false;
    var avatarUrl = member.imgUrl || '';
    var avatarStyle = avatarUrl
      ? 'background-image:url(' + _escAttr(avatarUrl) + ');'
      : 'background:linear-gradient(135deg,' + (isPet ? '#a78bfa,#7c3aed' : '#06b6d4,#3b82f6') + ');';
    var initials = avatarUrl ? '' : _initials(member.name);
    var idx = _allMembers.indexOf(member);

    return '<div class="cv2-card' + (isPet ? ' is-pet' : '') + (isLeader ? ' is-leader' : '') + (isActive ? '' : ' is-inactive') + '" data-idx="' + idx + '" data-member-id="' + _escAttr(member.memberId) + '" style="animation-delay:' + (idx * 40) + 'ms">' +
      (isLeader ? '<div class="cv2-crown" aria-hidden="true">👑</div>' : '') +
      '<div class="cv2-active-ring' + (isActive ? ' on' : '') + '" title="' + (isActive ? 'Active' : 'Away') + '" role="switch" aria-checked="' + isActive + '" data-action="toggle" data-member-id="' + _escAttr(member.memberId) + '" tabindex="0"></div>' +
      '<div class="cv2-reorder">' +
        (idx > 0 ? '<button class="cv2-arrow" data-action="up" data-idx="' + idx + '" title="Move up">↑</button>' : '') +
        (idx < _allMembers.length - 1 ? '<button class="cv2-arrow" data-action="down" data-idx="' + idx + '" title="Move down">↓</button>' : '') +
      '</div>' +
      '<div class="cv2-avatar" style="' + avatarStyle + '" data-action="edit" data-idx="' + idx + '">' +
        (avatarUrl ? '' : '<span>' + _esc(initials) + '</span>') +
        '<div class="cv2-emoji-badge" aria-hidden="true">' + _esc(member.emoji || (isPet ? '🐕' : '👤')) + '</div>' +
      '</div>' +
      '<div class="cv2-name">' + _esc(member.name) + '</div>' +
      '<div class="cv2-role">' + _esc(isLeader ? 'Trip Leader' : (member.role || (isPet ? 'Trail Partner' : 'Explorer'))) + '</div>' +
      (isPet && member.petSize ? '<div class="cv2-pet-size">' + _esc(member.petSize) + '</div>' : '') +
      '<div class="cv2-weight">' + (member.weight || 75).toFixed(1) + ' kg</div>' +
      '<button class="cv2-delete-btn" data-action="delete" data-idx="' + idx + '" title="Delete">🗑</button>' +
      '</div>';
  }

  function _buildGridView() {
    var explorers = _explorers();
    var partners = _partners();
    var html = '';

    if (explorers.length) {
      html += '<div class="cv2-section-title">🧍 Explorers</div>';
      html += '<div class="crew-v2-grid crew-v2-grid-explorers">';
      for (var i = 0; i < explorers.length; i++) {
        html += _buildCardHtml(explorers[i], i);
      }
      html += '</div>';
    }

    if (partners.length) {
      html += '<div class="cv2-section-title">🐾 Trail Partners</div>';
      html += '<div class="crew-v2-grid crew-v2-grid-partners">';
      for (var j = 0; j < partners.length; j++) {
        html += _buildCardHtml(partners[j], -1);
      }
      html += '</div>';
    }

    return html;
  }

  function _buildTableView() {
    var html = '<table class="cv2-table"><thead><tr>' +
      '<th></th><th>Member</th><th>Role</th><th>Weight</th><th>Active</th><th></th>' +
      '</tr></thead><tbody>';

    for (var i = 0; i < _allMembers.length; i++) {
      var m = _allMembers[i];
      var isPet = m.type === 'partner';
      var isActive = m.isActive !== false;
      var avatarUrl = m.imgUrl || '';
      var avatarStyle = avatarUrl
        ? 'background-image:url(' + _escAttr(avatarUrl) + ');'
        : 'background:linear-gradient(135deg,' + (isPet ? '#a78bfa,#7c3aed' : '#06b6d4,#3b82f6') + ');';
      var initials = avatarUrl ? '' : _initials(m.name);

      html += '<tr class="' + (isActive ? '' : 'cv2-card is-inactive') + '">' +
        '<td class="cv2-tbl-btn-cell">' +
          (i > 0 ? '<button class="cv2-tbl-arrow" data-action="up" data-idx="' + i + '">↑</button>' : '<span class="cv2-spacer"></span>') +
          (i < _allMembers.length - 1 ? '<button class="cv2-tbl-arrow cv2-tbl-arrow-ml" data-action="down" data-idx="' + i + '">↓</button>' : '') +
        '</td>' +
        '<td>' +
          '<span class="cv2-tbl-avatar" style="' + avatarStyle + '">' + (avatarUrl ? '' : '<span class="cv2-appearance">' + _esc(initials) + '</span>') + '</span>' +
          '<span class="cv2-tbl-td-text" data-action="edit" data-idx="' + i + '">' + _esc(m.name) + '</span>' +
          (isPet && m.petSize ? ' <span class="cv2-pet-size">' + _esc(m.petSize) + '</span>' : '') +
        '</td>' +
        '<td class="cv2-tbl-td-role">' + _esc(m.role || (isPet ? 'Trail Partner' : 'Explorer')) + '</td>' +
        '<td class="cv2-tbl-td-weight">' + (m.weight || 75).toFixed(1) + ' kg</td>' +
        '<td><div class="cv2-active-ring' + (isActive ? ' on' : '') + ' cv2-tbl-active-ring-static" role="switch" aria-checked="' + isActive + '" data-action="toggle" data-member-id="' + _escAttr(m.memberId) + '" tabindex="0"></div></td>' +
        '<td><button class="cv2-tbl-del" data-action="delete" data-idx="' + i + '">🗑</button></td>' +
        '</tr>';
    }

    html += '</tbody></table>';
    return html;
  }

  function _buildHtml(props) {
    _injectCss();
    var viewMode = _getViewMode();
    var activeCount = _activeCount();
    var totalWeight = 0;
    for (var i = 0; i < _allMembers.length; i++) {
      if (_allMembers[i].isActive !== false) totalWeight += (_allMembers[i].weight || 75);
    }
    var leader = _explorers()[0];

    var html = '<div class="crew-v2-root">';

    // ═══ CONDENSED VIEW ══════════════════════════════════════════════
    html += '<div class="sheet-condensed">';

    // Hero card
    html += '<div class="cv2-hero">' +
      '<div class="cv2-hero-glyph" aria-hidden="true">👥</div>' +
      '<div style="flex:1;min-width:0;">' +
      '<div class="cv2-hero-title">Adventure Crew</div>' +
      '<div class="cv2-hero-stats">' +
      '<span><strong>' + activeCount + '</strong> active</span>' +
      '<span class="cv2-hero-sep">·</span>' +
      '<span><strong>' + _explorers().length + '</strong> explorers</span>' +
      '<span class="cv2-hero-sep">·</span>' +
      '<span><strong>' + totalWeight.toFixed(1) + '</strong> kg</span>' +
      '</div>' +
      '</div>' +
      '</div>'

    html += '</div>';

    html += '<button type="button" class="panel-open-full-btn" id="crew-panel-open-full">' +
      '<span class="panel-ico">⛶</span> Open Crew Manager</button>';

    // ═══ FULL VIEW ═════════════════════════════════════════════════
    html += '<div class="sheet-full-only cv2-full-view-pad">';

    // Hero card
    html += '<div class="cv2-hero cv2-hero--full">' +
      '<div class="cv2-hero-glyph" aria-hidden="true">👥</div>' +
      '<div style="flex:1;min-width:0;">' +
      '<div class="cv2-hero-title">Adventure Crew</div>' +
      '<div class="cv2-hero-stats">' +
      '<span><strong>' + activeCount + '</strong> active</span>' +
      '<span class="cv2-hero-sep">·</span>' +
      '<span><strong>' + _explorers().length + '</strong> explorers</span>' +
      '<span class="cv2-hero-sep">·</span>' +
      '<span><strong>' + _partners().length + '</strong> pet' + (_partners().length !== 1 ? 's' : '') + '</span>' +
      '</div>' +
      '<div class="cv2-hero-meta">' +
      '<span>Total weight <strong>' + totalWeight.toFixed(1) + ' kg</strong></span>' +
      '<span class="cv2-hero-sep">·</span>' +
      '<span>Leader ' + (leader ? '<strong>👑 ' + _esc(leader.name) + '</strong>' : '<strong>—</strong>') + '</span>' +
      '</div>' +
      '</div>' +
      '<div class="cv2-hero-ring" aria-label="' + activeCount + ' active members">' +
      '<svg viewBox="0 0 56 56">' +
      '<circle cx="28" cy="28" r="24" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="4"/>' +
      '<circle cx="28" cy="28" r="24" fill="none" stroke="var(--accent,#06b6d4)" stroke-width="4" stroke-linecap="round" stroke-dasharray="150.72" stroke-dashoffset="' + (150.72 - (activeCount / Math.max(_allMembers.length, 1)) * 150.72) + '" style="transition:stroke-dashoffset 1s ease-out"/>' +
      '</svg>' +
      '<div class="cv2-hero-ring-val">' + activeCount + '/' + _allMembers.length + '</div>' +
      '</div>' +
      '</div>';

    // View toggle below hero
    html += '<div style="display:flex;align-items:center;justify-content:flex-end;margin-bottom:16px;gap:10px;">' +
      '<div class="panel-view-toggle">' +
        '<button class="panel-view-chip' + (viewMode === 'grid' ? ' active' : '') + '" data-view="grid">🃏 Grid</button>' +
        '<button class="panel-view-chip' + (viewMode === 'table' ? ' active' : '') + '" data-view="table">📋 Table</button>' +
      '</div>' +
      '</div>';

    if (viewMode === 'table') {
      html += _buildTableView();
    } else {
      html += _buildGridView();
    }

    html += '<div class="cv2-action-row">' +
      '<button class="cv2-btn cv2-btn-primary" id="crew-add-btn" type="button"><span>＋</span> Add to Crew</button>' +
      '</div>';

    html += '</div>';
    html += '</div>';

    return html;
  }

  // ═══ Edit form ═════════════════════════════════════════════════════════

  function _buildEditForm(member) {
    var isNew = !member;
    var m = member || { type: 'explorer', memberId: '', name: '', role: '', emoji: '👤', imgUrl: '', weight: 75, petSize: 'medium', notes: '', isActive: true };
    var isPet = m.type === 'partner';
    var avatarUrl = m.imgUrl || '';
    var avatarStyle = avatarUrl
      ? 'background-image:url(' + _escAttr(avatarUrl) + ');background-size:cover;background-position:center;'
      : 'background:linear-gradient(135deg,' + (isPet ? '#a78bfa,#7c3aed' : '#06b6d4,#3b82f6') + ');';
    var initials = avatarUrl ? '' : _initials(m.name || '?');

    var html = '<div class="cv2-form-root">' +

      // Type toggle
      '<div class="cv2-form-type-grid">' +
        '<button id="edit-type-explorer" data-edit-type="explorer" class="cv2-form-type-btn ' + (isPet ? 'cv2-form-type-btn--inactive' : 'cv2-form-type-btn--active') + '">🧍 Human</button>' +
        '<button id="edit-type-partner" data-edit-type="partner" class="cv2-form-type-btn ' + (isPet ? 'cv2-form-type-btn--pet-active' : 'cv2-form-type-btn--inactive') + '">🐾 Pet</button>' +
      '</div>' +

      // Avatar with pencil overlay → toggles Image URL section
      '<div style="text-align:center;margin:14px 0 6px">' +
        '<div class="cv2-avatar-edit-wrap" style="width:80px;height:80px;margin:0 auto;position:relative;display:inline-block">' +
          '<div id="edit-avatar-preview" style="width:80px;height:80px;border-radius:50%;' + avatarStyle + 'border:2px solid ' + (isPet ? 'rgba(167,139,250,0.40)' : 'rgba(6,182,212,0.35)') + ';box-shadow:0 10px 24px rgba(0,0,0,0.45),0 0 24px rgba(6,182,212,0.08);display:grid;place-items:center;font-size:30px">' +
            (avatarUrl ? '' : '<span>' + _esc(initials) + '</span>') +
          '</div>' +
          '<button class="cv2-avatar-pencil" data-edit-toggle="edit-img-section" aria-label="Change image" type="button">✏️</button>' +
        '</div>' +
      '</div>' +

      // Image URL — collapsed by default
      '<div id="edit-img-section" class="cv2-edit-collapsible collapsed" style="margin-bottom:10px">' +
        '<div class="cv2-form-field"><label class="cv2-form-label">Image URL</label>' +
          '<div class="cv2-form-input-wrap">' +
            '<input type="text" id="edit-img-url" value="' + _escAttr(m.imgUrl || '') + '" placeholder="https://..." class="cv2-form-input" style="flex:1;min-width:0">' +
            '<button id="edit-random-img" class="cv2-form-rand-btn" type="button">🎲 Random</button>' +
          '</div>' +
        '</div>' +
      '</div>' +

      // Emoji display with pencil → toggles picker
      '<div style="text-align:center;margin-bottom:4px">' +
        '<div class="cv2-emoji-edit-wrap">' +
          '<span id="edit-emoji-display" class="cv2-emoji-display' + (m.emoji ? ' cv2-emoji-sel-highlight' : '') + '">' + (m.emoji || '😀') + '</span>' +
          '<button class="cv2-emoji-pencil" data-edit-toggle="edit-emoji-section" aria-label="Change emoji" type="button">✏️</button>' +
        '</div>' +
      '</div>' +

      // Emoji picker — collapsed by default
      '<div id="edit-emoji-section" class="cv2-edit-collapsible collapsed">' +
        '<div style="display:flex;flex-wrap:wrap;gap:4px;justify-content:center;padding:4px 0" id="edit-emoji-picker">' +
          EMOJI_OPTIONS.map(function (e) { return '<button class="cv2-emoji-opt' + (m.emoji === e ? ' cv2-emoji-sel' : '') + '" data-emoji="' + e + '" style="width:30px;height:30px;border-radius:6px;border:1px solid ' + (m.emoji === e ? 'rgba(6,182,212,0.5)' : 'rgba(255,255,255,0.08)') + ';background:' + (m.emoji === e ? 'rgba(6,182,212,0.15)' : 'rgba(255,255,255,0.03)') + ';font-size:14px;cursor:pointer;display:grid;place-items:center" type="button">' + e + '</button>'; }).join('') +
        '</div>' +
      '</div>' +

      // Name (always visible)
      '<div class="cv2-form-field"><label class="cv2-form-label">Name</label>' +
        '<input type="text" id="edit-name" value="' + _escAttr(m.name) + '" placeholder="e.g., Jordan Smith" class="cv2-form-input"></div>' +

      // Role (always visible)
      '<div class="cv2-form-field"><label class="cv2-form-label">' + (isPet ? 'Species' : 'Role') + '</label>' +
        '<input type="text" id="edit-role" value="' + _escAttr(m.role || '') + '" placeholder="' + (isPet ? 'e.g., Trail Dog' : 'e.g., Medic · Navigator') + '" class="cv2-form-input"></div>' +

      // Weight (always visible)
      '<div class="cv2-form-field"><label class="cv2-form-label">Body Weight: <span id="edit-weight-val" style="color:var(--accent,#06b6d4)">' + (m.weight || 75) + ' kg</span></label>' +
        '<input type="range" id="edit-weight" min="1" max="300" value="' + (m.weight || 75) + '" step="0.5" class="cv2-form-slider"></div>' +

      // Pet Size — section toggle
      '<div id="edit-pet-section" style="display:' + (isPet ? '' : 'none') + '">' +
        '<button class="cv2-section-toggle" data-edit-toggle="edit-pet-body" type="button">' +
          '<span>Size</span>' +
          '<span class="cv2-toggle-arrow">›</span>' +
        '</button>' +
        '<div id="edit-pet-body" class="cv2-edit-collapsible collapsed">' +
          '<div style="display:flex;gap:6px" id="edit-pet-size">' +
            PET_SIZES.map(function (s) { return '<button class="cv2-pet-chip' + (m.petSize === s ? ' active' : '') + '" data-size="' + s + '" style="flex:1;padding:8px;border-radius:8px;border:1px solid ' + (m.petSize === s ? 'rgba(167,139,250,0.45)' : 'rgba(255,255,255,0.1)') + ';background:' + (m.petSize === s ? 'rgba(167,139,250,0.12)' : 'rgba(255,255,255,0.03)') + ';color:' + (m.petSize === s ? '#c4b5fd' : 'var(--text-secondary,#94a3b8)') + ';font-size:10px;font-weight:700;cursor:pointer;font-family:inherit;text-transform:capitalize" type="button">' + s + '</button>'; }).join('') +
          '</div>' +
          '<input type="range" id="edit-pet-size-slider" min="0" max="2" value="' + PET_SIZES.indexOf(m.petSize || 'medium') + '" step="1" class="cv2-form-slider cv2-form-slider--purple" style="margin-top:6px">' +
          '<div style="display:flex;justify-content:space-between;font-size:8px;color:var(--text-tertiary,#64748b);margin-top:2px">' +
            PET_SIZES.map(function (s) { return '<span>' + PET_SIZE_LABELS[s] + '</span>'; }).join('') +
          '</div>' +
        '</div>' +
      '</div>' +

      // Notes — section toggle
      '<div id="edit-notes-section">' +
        '<button class="cv2-section-toggle" data-edit-toggle="edit-notes-body" type="button">' +
          '<span>Notes</span>' +
          '<span class="cv2-toggle-arrow">›</span>' +
        '</button>' +
        '<div id="edit-notes-body" class="cv2-edit-collapsible collapsed">' +
          '<div class="cv2-form-field"><label class="cv2-form-label">Notes</label>' +
            '<textarea id="edit-notes" rows="2" placeholder="Dietary needs, gear sharing, favorites..." class="cv2-form-textarea">' + _esc(m.notes || '') + '</textarea></div>' +
        '</div>' +
      '</div>' +

      // Action buttons
      '<div style="display:flex;gap:8px;padding-top:12px;border-top:1px solid rgba(255,255,255,0.08)">' +
        '<button id="edit-save-btn" class="cv2-form-btn cv2-form-btn--primary" type="button">' + (isNew ? '＋ Add' : '✓ Save') + '</button>' +
        (!isNew ? '<button id="edit-delete-btn" class="cv2-form-btn--danger" type="button">🗑 Delete</button>' : '') +
      '</div>' +

      '</div>';
    return html;
  }

  function _openEditPanel(member) {
    if (typeof window === 'undefined' || !window.globalRightInspector || typeof window.globalRightInspector.openSubPanel !== 'function') {
      if (typeof window !== 'undefined' && window.globalShowToast) window.globalShowToast('Edit panel unavailable.', 'error');
      return;
    }
    var isNew = !member;
    var html = _buildEditForm(member);

    window.globalRightInspector.openSubPanel('crew-edit', {
      title: isNew ? 'Add Member' : ('Edit ' + (member.name || 'Member')),
      icon: '✏️',
      props: { html: html, member: member }
    });

    setTimeout(function () {
      _wireEditForm(member);
    }, 60);
  }

  function _wireEditForm(member) {
    var isNew = !member;
    var currentType = member ? member.type : 'explorer';

    function _updatePreview() {
      var preview = document.getElementById('edit-avatar-preview');
      if (!preview) return;
      var urlEl = document.getElementById('edit-img-url');
      var nameEl = document.getElementById('edit-name');
      var imgUrl = urlEl ? urlEl.value.trim() : '';
      var name = nameEl ? nameEl.value.trim() : '';
      var initials = imgUrl ? '' : _initials(name);
      var isPet = currentType === 'partner';
      var bg = imgUrl
        ? 'background-image:url(' + imgUrl + ');background-size:cover;background-position:center;'
        : 'background:linear-gradient(135deg,' + (isPet ? '#a78bfa,#7c3aed' : '#06b6d4,#3b82f6') + ');';
      preview.style.cssText = 'width:80px;height:80px;border-radius:50%;margin:0 auto 14px;' + bg + 'border:2px solid ' + (isPet ? 'rgba(167,139,250,0.40)' : 'rgba(6,182,212,0.35)') + ';box-shadow:0 10px 24px rgba(0,0,0,0.45),0 0 24px rgba(6,182,212,0.08);display:grid;place-items:center;font-size:30px';
      preview.innerHTML = imgUrl ? '' : '<span>' + _esc(initials) + '</span>';
    }

    // BUGFIX: type toggle now re-renders the entire form so pet controls appear
    var typeBtns = document.querySelectorAll('[data-edit-type]');
    for (var t = 0; t < typeBtns.length; t++) {
      typeBtns[t].addEventListener('click', function () {
        currentType = this.getAttribute('data-edit-type');
        // Collect current form values
        var currentName = (document.getElementById('edit-name') || {}).value || '';
        var currentRole = (document.getElementById('edit-role') || {}).value || '';
        var currentImg = (document.getElementById('edit-img-url') || {}).value || '';
        var currentWeight = parseFloat((document.getElementById('edit-weight') || {}).value) || 75;
        var currentNotes = (document.getElementById('edit-notes') || {}).value || '';
        var selEmoji = document.querySelector('.cv2-emoji-sel');
        var currentEmoji = selEmoji ? selEmoji.getAttribute('data-emoji') : (member ? member.emoji : (currentType === 'partner' ? '🐕' : '👤'));
        // Build a temp member with saved values and new type
        var tmpMember = {
          type: currentType,
          name: currentName || (member ? member.name : ''),
          role: currentRole || (member ? member.role : ''),
          emoji: currentEmoji,
          imgUrl: currentImg || (member ? member.imgUrl : ''),
          weight: currentWeight,
          petSize: member ? member.petSize : 'medium',
          notes: currentNotes || (member ? member.notes : ''),
          isActive: member ? member.isActive !== false : true
        };
        if (member) { tmpMember.memberId = member.memberId; tmpMember.sortOrder = member.sortOrder; }
        // Re-render the edit form
        var newHtml = _buildEditForm(isNew ? null : tmpMember);
        var subpanelContent = document.querySelector('.inspector-subpanel-content') || document.getElementById('crew-edit-content');
        if (subpanelContent) {
          subpanelContent.innerHTML = newHtml;
          _wireEditForm(isNew ? null : tmpMember);
        }
      });
    }

    // Toggle collapsible sections
    var toggles = document.querySelectorAll('[data-edit-toggle]');
    for (var t = 0; t < toggles.length; t++) {
      toggles[t].addEventListener('click', function () {
        var targetId = this.getAttribute('data-edit-toggle');
        var target = document.getElementById(targetId);
        if (!target) return;
        var isCollapsed = target.classList.contains('collapsed');
        target.classList.toggle('collapsed', !isCollapsed);
        target.classList.toggle('expanded', isCollapsed);
        var arrow = this.querySelector('.cv2-toggle-arrow');
        if (arrow) arrow.classList.toggle('open', isCollapsed);
        if (isCollapsed && targetId === 'edit-img-section') {
          setTimeout(function () {
            var input = document.getElementById('edit-img-url');
            if (input) input.focus();
          }, 150);
        }
      });
    }

    // Emoji picker
    var emojiOpts = document.querySelectorAll('.cv2-emoji-opt');
    for (var e = 0; e < emojiOpts.length; e++) {
      emojiOpts[e].addEventListener('click', function () {
        for (var ei = 0; ei < emojiOpts.length; ei++) emojiOpts[ei].classList.remove('cv2-emoji-sel');
        this.classList.add('cv2-emoji-sel');
        var display = document.getElementById('edit-emoji-display');
        if (display) display.textContent = this.getAttribute('data-emoji');
      });
    }

    // Random image
    var randomBtn = document.getElementById('edit-random-img');
    var urlInput = document.getElementById('edit-img-url');
    if (randomBtn && urlInput) {
      randomBtn.addEventListener('click', function () {
        var arr = currentType === 'partner' ? RANDOM_DOGS : RANDOM_IMAGES;
        urlInput.value = arr[Math.floor(Math.random() * arr.length)];
        _updatePreview();
      });
    }

    if (urlInput) urlInput.addEventListener('input', _updatePreview);
    var nameInput = document.getElementById('edit-name');
    if (nameInput) nameInput.addEventListener('input', _updatePreview);

    // Weight slider
    var weightSlider = document.getElementById('edit-weight');
    var weightVal = document.getElementById('edit-weight-val');
    if (weightSlider && weightVal) {
      weightSlider.addEventListener('input', function () {
        weightVal.textContent = this.value + ' kg';
      });
    }

    // Pet size slider + chips
    var petSlider = document.getElementById('edit-pet-size-slider');
    var petChips = document.querySelectorAll('.cv2-pet-chip');
    if (petSlider && petChips.length) {
      petSlider.addEventListener('input', function () {
        var idx = parseInt(this.value, 10);
        for (var pi = 0; pi < petChips.length; pi++) {
          petChips[pi].classList.toggle('active', pi === idx);
        }
      });
      for (var pc = 0; pc < petChips.length; pc++) {
        petChips[pc].addEventListener('click', function () {
          var size = this.getAttribute('data-size');
          var sIdx = PET_SIZES.indexOf(size);
          if (petSlider) petSlider.value = sIdx;
          for (var pj = 0; pj < petChips.length; pj++) petChips[pj].classList.toggle('active', pj === sIdx);
        });
      }
    }

    // Save
    var saveBtn = document.getElementById('edit-save-btn');
    if (saveBtn) {
      saveBtn.addEventListener('click', function () {
        var nameEl = document.getElementById('edit-name');
        var roleEl = document.getElementById('edit-role');
        var imgEl = document.getElementById('edit-img-url');
        var weightEl = document.getElementById('edit-weight');
        var notesEl = document.getElementById('edit-notes');
        var selEmoji = document.querySelector('.cv2-emoji-sel');
        var name = nameEl ? nameEl.value.trim() : '';
        if (!name) {
          if (window.globalShowToast) window.globalShowToast('Name is required.', 'error');
          return;
        }

        var saved = {
          memberId: isNew ? _uid(currentType === 'partner' ? 'prt-' : 'exp-') : member.memberId,
          type: currentType,
          name: name,
          role: roleEl ? roleEl.value.trim() : '',
          emoji: selEmoji ? selEmoji.getAttribute('data-emoji') : (member ? member.emoji : (currentType === 'partner' ? '🐕' : '👤')),
          imgUrl: imgEl ? imgEl.value.trim() : '',
          weight: weightEl ? parseFloat(weightEl.value) || 75 : 75,
          petSize: currentType === 'partner' ? PET_SIZES[parseInt((document.getElementById('edit-pet-size-slider') || {}).value || 1)] : '',
          notes: notesEl ? notesEl.value.trim() : '',
          isActive: member ? member.isActive !== false : true,
          sortOrder: member ? member.sortOrder : _allMembers.length
        };

        if (isNew) {
          _allMembers.push(saved);
        } else {
          for (var i = 0; i < _allMembers.length; i++) {
            if (_allMembers[i].memberId === saved.memberId) { _allMembers[i] = saved; break; }
          }
        }

        _persistMember(saved, function () {
          _saveLocal(_explorers(), _partners());
          if (window.globalShowToast) window.globalShowToast(isNew ? 'Member added.' : 'Member updated.');
          _softRefresh();
          if (window.globalRightInspector && window.globalRightInspector.close) window.globalRightInspector.close();
        });
      });
    }

    // Delete
    var delBtn = document.getElementById('edit-delete-btn');
    if (delBtn) {
      delBtn.addEventListener('click', function () {
        if (!member) return;
        _allMembers = _allMembers.filter(function (m) { return m.memberId !== member.memberId; });
        _deleteServerMember(member.memberId, function () {
          _saveLocal(_explorers(), _partners());
          if (window.globalShowToast) window.globalShowToast('Member removed.');
          _softRefresh();
          if (window.globalRightInspector && window.globalRightInspector.close) window.globalRightInspector.close();
        });
      });
    }
  }

  // ═══ Event binding ═════════════════════════════════════════════════════

  function _updateCrewBadge() {
    if (typeof window !== 'undefined' && typeof window.globalUpdateSidebarBadge === 'function') {
      window.globalUpdateSidebarBadge('crew', _allMembers.length);
    }
  }

  function _softRefresh() {
    if (!_slotEl || !_slotEl.isConnected) return;
    var root = _slotEl.querySelector('.crew-v2-root') || _slotEl;
    root.innerHTML = _buildHtml(_props);
    _bindEvents(_slotEl, _props);
    _updateCrewBadge();
  }

  function _moveMember(idx, direction) {
    if (idx < 0 || idx >= _allMembers.length) return;
    var newIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (newIdx < 0 || newIdx >= _allMembers.length) return;
    var tmp = _allMembers[idx];
    _allMembers[idx] = _allMembers[newIdx];
    _allMembers[newIdx] = tmp;
    for (var i = 0; i < _allMembers.length; i++) _allMembers[i].sortOrder = i;
    _persistOrder(function () {
      _saveLocal(_explorers(), _partners());
      _softRefresh();
    });
  }

  function _toggleActive(memberId) {
    for (var i = 0; i < _allMembers.length; i++) {
      if (_allMembers[i].memberId === memberId) {
        _allMembers[i].isActive = !_allMembers[i].isActive;
        _persistMember(_allMembers[i], function () {
          _saveLocal(_explorers(), _partners());
          _softRefresh();
        });
        break;
      }
    }
  }

  function _deleteMember(idx) {
    if (idx < 0 || idx >= _allMembers.length) return;
    var member = _allMembers[idx];
    _allMembers.splice(idx, 1);
    for (var i = 0; i < _allMembers.length; i++) _allMembers[i].sortOrder = i;
    _deleteServerMember(member.memberId, function () {
      _saveLocal(_explorers(), _partners());
      _softRefresh();
      if (window.globalShowToast) window.globalShowToast('Member removed.');
    });
  }

  function _bindEvents(slotEl, props) {
    var openFullBtn = slotEl.querySelector('#crew-panel-open-full');
    if (openFullBtn) {
      openFullBtn.addEventListener('click', function () {
        var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }

    var viewBtns = slotEl.querySelectorAll('[data-view]');
    for (var v = 0; v < viewBtns.length; v++) {
      viewBtns[v].addEventListener('click', function () {
        _setViewMode(this.getAttribute('data-view'));
        _softRefresh();
      });
    }

    var addBtn = slotEl.querySelector('#crew-add-btn');
    if (addBtn) addBtn.addEventListener('click', function () { _openEditPanel(null); });

    slotEl.addEventListener('click', function (e) {
      var target = e.target;
      var action = target.getAttribute('data-action');
      if (!action && target.closest) {
        var actionEl = target.closest('[data-action]');
        action = actionEl ? actionEl.getAttribute('data-action') : null;
      }
      if (!action) {
        var cardEl = target.closest ? target.closest('.cv2-card') : null;
        if (cardEl && !target.closest('button, [role="switch"], .cv2-delete-btn, .cv2-arrow, .cv2-reorder, .cv2-active-ring')) {
          action = 'edit';
        }
      }
      if (!action) return;

      var idxAttr = target.getAttribute('data-idx');
      if (idxAttr === null && target.closest) {
        var el = target.closest('[data-idx]');
        idxAttr = el ? el.getAttribute('data-idx') : null;
      }
      var memberId = target.getAttribute('data-member-id');

      e.stopPropagation();

      switch (action) {
        case 'edit':
          var idx = parseInt(idxAttr, 10);
          if (!isNaN(idx) && idx >= 0 && idx < _allMembers.length) _openEditPanel(_allMembers[idx]);
          break;
        case 'toggle':
          if (memberId) _toggleActive(memberId);
          break;
        case 'up':
          _moveMember(parseInt(idxAttr, 10), 'up');
          break;
        case 'down':
          _moveMember(parseInt(idxAttr, 10), 'down');
          break;
        case 'delete':
          _deleteMember(parseInt(idxAttr, 10));
          break;
      }
    });
  }

  // ═══ Mount / Unmount ═══════════════════════════════════════════════════

  function mount(slotEl, props) {
    _slotEl = slotEl;
    _props = props;
    if (!slotEl) return;

    _injectCss();
    _loadMembers(function () {
      // After initial load completes, render
      if (!_allMembers.length) _loadFromLocalWithDefaults();
      slotEl.innerHTML = _buildHtml(props);
      _bindEvents(slotEl, props);
      _updateCrewBadge();
    });
  }

  function unmount(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
    _slotEl = null;
    _props = null;
  }

  var CrewPanel = { mount: mount, unmount: unmount };
  if (typeof window !== 'undefined') window.CrewPanel = CrewPanel;
})();
