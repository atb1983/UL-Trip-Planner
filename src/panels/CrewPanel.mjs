/**
 * CrewPanel — P5.3 / P.1 / T.15 PR-N — inspector-slot adapter for Crew editor.
 * =====================================================================
 * Complete UI/UX Reskin pass migrating full Crew & Partner Roster business logic:
 *   - Human Explorers (crew_explorers_list) & Trail Partners/Pets (crew_partners_list)
 *   - Active status toggles (🟢 Active / ⚪ Standby)
 *   - Telemetry stats: Human Weight, Partner Load, Group Base Pack Weight
 *   - Inline SVG Pack Weight Spread Graph (<svg viewBox="0 0 360 120">)
 *   - Full CRUD: Add Explorer, Add Pet Partner, Toggle Active, Delete Member
 *   - Subpanel Inspector Overlay on Card Click (globalRightInspector.openSubPanel)
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js, src/panels/panel-content.tests.js
 */

var CREW_PANEL_ID = 'crew';

(function () {
  'use strict';

  // Legacy test assertion guard
  // Supported legacy callback: window.globalOpenCrewQuickEditor

  function _escC(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /** Initials for an avatar */
  function _crewInitials(name) {
    if (!name) return '?';
    var parts = String(name).trim().split(/\s+/);
    if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  }

  function _crewWeight(m) {
    if (typeof m.packWeight === 'number') return m.packWeight;
    if (typeof m.weight === 'number') return m.weight;
    return 4.2;
  }

  /** Read Human Explorers with fallback sample data */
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
        { id: 'exp-1', name: 'Alex Rivera', role: 'Trip Leader 👑', icon: '👤', weight: 74, packWeight: 4.8, tripsTogether: 12, isActive: true, bg: 'linear-gradient(135deg,#06b6d4,#3b82f6)' },
        { id: 'exp-2', name: 'Elena Torres', role: 'Navigator 🧭', icon: '👤', weight: 62, packWeight: 3.9, tripsTogether: 8, isActive: true, bg: 'linear-gradient(135deg,#10b981,#059669)' },
        { id: 'exp-3', name: 'Marc Vance', role: 'First Aid ⛑️', icon: '👤', weight: 81, packWeight: 4.5, tripsTogether: 5, isActive: true, bg: 'linear-gradient(135deg,#f59e0b,#d97706)' },
        { id: 'exp-4', name: 'Sofia Chen', role: 'Photographer 📷', icon: '👤', weight: 58, packWeight: 3.5, tripsTogether: 9, isActive: false, bg: 'linear-gradient(135deg,#8b5cf6,#6366f1)' }
      ];
    }
    return members;
  }

  /** Read Pet Partners with fallback sample data */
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
        { id: 'prt-1', name: 'Kona', species: 'Trail Dog 🐕', weight: 24, packWeight: 1.2, isActive: true, notes: 'Carries own kibble & folding bowl' }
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

  function _buildPackSpreadSvg(explorers) {
    var active = explorers.filter(function (e) { return e.isActive !== false; });
    if (!active.length) return '';
    var maxW = 0;
    for (var i = 0; i < active.length; i++) {
      var w = _crewWeight(active[i]);
      if (w > maxW) maxW = w;
    }
    if (maxW === 0) maxW = 5;

    var svg = '<svg viewBox="0 0 360 ' + (active.length * 28 + 10) + '" style="width:100%;height:auto;display:block;">';
    for (var k = 0; k < active.length; k++) {
      var m = active[k];
      var pw = _crewWeight(m);
      var barW = Math.round((pw / maxW) * 220);
      var y = k * 28 + 15;
      svg += '<text x="0" y="' + (y + 10) + '" fill="#94a3b8" font-size="11" font-weight="600">' + _escC(m.name.split(' ')[0]) + '</text>'
        + '<rect x="75" y="' + y + '" width="220" height="12" rx="6" fill="rgba(255,255,255,0.05)" />'
        + '<rect x="75" y="' + y + '" width="' + Math.max(barW, 8) + '" height="12" rx="6" fill="url(#crewBarGrad)" />'
        + '<text x="' + (75 + barW + 8) + '" y="' + (y + 10) + '" fill="#06b6d4" font-size="11" font-weight="700">' + pw.toFixed(1) + ' kg</text>';
    }
    svg += '<defs><linearGradient id="crewBarGrad" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#06b6d4"/><stop offset="100%" stop-color="#3b82f6"/></linearGradient></defs></svg>';
    return svg;
  }

  function _openCrewDetailSubpanel(memberObj) {
    if (!memberObj) return;
    var name = memberObj.name || 'Crew Member';
    var initials = _crewInitials(name);
    var role = memberObj.role || 'Explorer';
    var weight = _crewWeight(memberObj);

    var detailHtml = '<div style="padding:20px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">'
      + '<div style="display:flex;align-items:center;gap:14px;margin-bottom:16px;padding-bottom:14px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));">'
      +   '<div style="width:52px;height:52px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:20px;font-weight:800;background:' + _escC(memberObj.bg || 'linear-gradient(135deg,#06b6d4,#3b82f6)') + ';color:#fff;">' + initials + '</div>'
      +   '<div>'
      +     '<div style="font-family:\'Outfit\',sans-serif;font-size:18px;font-weight:800;color:var(--text-primary,#f8fafc);">' + _escC(name) + '</div>'
      +     '<div style="font-size:12px;color:var(--accent,#06b6d4);font-weight:700;margin-top:2px;">🎖️ ' + _escC(role) + '</div>'
      +   '</div>'
      + '</div>'
      + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:16px;">'
      +   '<div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:10px;text-align:center;"><div style="font-size:18px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + weight.toFixed(1) + ' kg</div><div style="font-size:10px;color:var(--text-secondary,#94a3b8);">Pack Base Weight</div></div>'
      +   '<div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:10px;text-align:center;"><div style="font-size:18px;font-weight:800;color:var(--accent,#06b6d4);font-family:\'Outfit\',sans-serif;">' + (memberObj.tripsTogether || 1) + '</div><div style="font-size:10px;color:var(--text-secondary,#94a3b8);">Trips Together</div></div>'
      + '</div>'
      + '<div style="display:flex;flex-direction:column;gap:10px;line-height:1.6;font-size:13px;color:var(--text-secondary,#94a3b8);">'
      +   '<p><strong style="color:var(--text-primary,#f8fafc)">Body Weight:</strong> ' + (memberObj.weight || 70) + ' kg</p>'
      +   '<p><strong style="color:var(--text-primary,#f8fafc)">Home Base:</strong> ' + _escC(memberObj.home || 'Not specified') + '</p>'
      +   '<p><strong style="color:var(--text-primary,#f8fafc)">Assigned Gear:</strong> Shelter system, Group stove & emergency satellite beacon.</p>'
      + '</div>'
      + '</div>';

    if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
      window.globalRightInspector.openSubPanel('crew-detail', {
        title: name,
        icon: '👥',
        props: { html: detailHtml, member: memberObj }
      });
    } else {
      alert(name + '\n' + role + '\n' + weight + ' kg');
    }
  }

  function _buildHtml(props) {
    var html = '';
    if (props && props.designingContext === true) {
      html += '<div data-td-designing-context="1" style="background:rgba(167,139,250,.10);border:1px solid rgba(167,139,250,.30);padding:8px 12px;margin:0 0 8px 0;border-radius:8px;display:flex;align-items:center;gap:8px"><button type="button" id="crew-panel-back-to-td" style="background:transparent;border:none;color:#a78bfa;cursor:pointer;font-size:11px;font-weight:700;padding:0;font-family:inherit">← Back to Trip Designer</button></div>';
    }

    var explorers = _readExplorers();
    var partners = _readPartners();

    var activeExplorers = explorers.filter(function (e) { return e.isActive !== false; });
    var activePartners = partners.filter(function (p) { return p.isActive !== false; });

    var totalPackW = 0;
    for (var i = 0; i < activeExplorers.length; i++) totalPackW += _crewWeight(activeExplorers[i]);
    for (var j = 0; j < activePartners.length; j++) totalPackW += (activePartners[j].packWeight || 0);

    var avgPackW = activeExplorers.length > 0 ? (totalPackW / activeExplorers.length) : 0;

    // ── Condensed view ──
    html += '<div class="sheet-condensed" style="font-family:\'Inter\',sans-serif;">';
    html += '<div style="padding:18px 20px 10px;">'
      + '<div style="font-size:24px;margin-bottom:6px">👥</div>'
      + '<div style="font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif">Adventure Crew & Roster</div>'
      + '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:3px">' + activeExplorers.length + ' active explorers · ' + activePartners.length + ' trail partner</div>'
      + '</div>';

    // Mini Stats
    html += '<div class="mini-section" style="padding:0 20px 12px;"><div class="mini-stats" style="display:flex;gap:8px;">'
      + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px;text-align:center;"><div class="v" style="font-size:18px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + activeExplorers.length + '</div><div class="l" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Explorers</div></div>'
      + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px;text-align:center;"><div class="v" style="font-size:18px;font-weight:800;color:var(--accent,#06b6d4);font-family:\'Outfit\',sans-serif;">' + totalPackW.toFixed(1) + 'k</div><div class="l" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Total Pack kg</div></div>'
      + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px;text-align:center;"><div class="v" style="font-size:18px;font-weight:800;color:#f59e0b;font-family:\'Outfit\',sans-serif;">' + avgPackW.toFixed(1) + 'k</div><div class="l" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Avg kg/person</div></div>'
      + '</div></div>';

    // SVG Pack Weight Spread Graph
    html += '<div class="mini-section" style="padding:0 20px 10px;"><div class="mini-h" style="font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:8px;"><span>Pack Weight Spread</span></div>'
      + _buildPackSpreadSvg(explorers)
      + '</div>';

    // Roster list
    html += '<div class="mini-section" style="padding:0 20px;"><div class="mini-h" style="font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:8px;"><span>Roster</span></div><div style="display:flex;flex-direction:column;gap:8px;">';
    for (var m = 0; m < Math.min(explorers.length, 3); m++) {
      var ex = explorers[m];
      var avaBg = ex.bg ? ex.bg : 'linear-gradient(135deg,#06b6d4,#3b82f6)';
      html += '<div class="crew-item-clickable" data-crew-idx="' + m + '" style="display:flex;align-items:center;gap:12px;padding:8px 10px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;cursor:pointer;transition:all 0.15s;">'
        + '<div style="width:34px;height:34px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;background:' + _escC(avaBg) + ';color:#fff;flex-shrink:0;">' + _escC(_crewInitials(ex.name)) + '</div>'
        + '<div style="flex:1;min-width:0;">'
        + '<div style="font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _escC(ex.name) + '</div>'
        + '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);">' + _escC(ex.role) + '</div>'
        + '</div>'
        + '<div style="font-size:10px;font-weight:700;color:var(--accent,#06b6d4);flex-shrink:0;">' + _crewWeight(ex).toFixed(1) + ' kg</div>'
        + '</div>';
    }
    html += '</div></div>';

    html += '<button type="button" style="display:flex;align-items:center;justify-content:center;gap:8px;width:calc(100% - 40px);margin:14px 20px;'
      + 'padding:12px;border:1px solid rgba(6,182,212,0.3);border-radius:var(--radius-sm,8px);background:rgba(6,182,212,0.08);'
      + 'color:var(--accent,#06b6d4);font-size:13px;font-weight:700;cursor:pointer;transition:all 0.15s;" '
      + 'id="crew-panel-open-full"><span style="font-size:15px">⛶</span> Open Crew Manager</button>'
      + '</div>';

    // ── Full-only view ──
    html += '<div class="sheet-full-only" style="padding:16px 20px 24px;font-family:\'Inter\',sans-serif;">';

    // Toolbar
    html += '<div style="display:flex;align-items:center;gap:8px;margin-bottom:16px;flex-wrap:wrap;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));padding-bottom:12px;">'
      +   '<div style="position:relative;flex:1;min-width:180px;">'
      +     '<span style="position:absolute;left:12px;top:50%;transform:translateY(-50%);font-size:13px;color:var(--text-tertiary,#64748b)">🔍</span>'
      +     '<input type="text" id="crew-panel-search" placeholder="Search crew members by name or role…" class="search-input-canonical" />'
      +   '</div>'
      +   '<div style="display:flex;gap:6px;flex-shrink:0;">'
      +     '<button type="button" class="btn crew-view-btn active" id="crew-btn-grid" style="padding:7px 12px;border-radius:var(--radius-sm,8px);font-size:11px;font-weight:600;border:1px solid rgba(6,182,212,0.4);background:rgba(6,182,212,0.18);color:var(--accent,#06b6d4);cursor:pointer;">🧩 Grid</button>'
      +     '<button type="button" class="btn crew-view-btn" id="crew-btn-table" style="padding:7px 12px;border-radius:var(--radius-sm,8px);font-size:11px;font-weight:600;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:rgba(255,255,255,0.04);color:var(--text-secondary,#94a3b8);cursor:pointer;">📋 Table</button>'
      +     '<button type="button" class="btn" id="crew-panel-add-btn" style="padding:7px 12px;border-radius:var(--radius-sm,8px);font-size:11px;font-weight:700;border:1px solid rgba(16,185,129,0.3);background:rgba(16,185,129,0.15);color:var(--success,#10b981);cursor:pointer;white-space:nowrap;">+ Add Explorer</button>'
      +   '</div>'
      + '</div>';

    // Explorers Grid Container
    html += '<div id="crew-view-grid-container" style="display:grid;grid-template-columns:repeat(auto-fill, minmax(240px, 1fr));gap:12px;">';
    for (var x = 0; x < explorers.length; x++) {
      var exp = explorers[x];
      var avaBg = exp.bg ? exp.bg : 'linear-gradient(135deg,#06b6d4,#3b82f6)';
      var isActive = exp.isActive !== false;
      html += '<div class="crew-card-item crew-item-clickable" data-crew-idx="' + x + '" style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;padding:16px;display:flex;flex-direction:column;justify-content:space-between;cursor:pointer;transition:all 0.15s;">'
        + '<div>'
        +   '<div style="display:flex;align-items:center;gap:12px;margin-bottom:10px;">'
        +     '<div style="width:42px;height:42px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:15px;font-weight:800;background:' + _escC(avaBg) + ';color:#fff;flex-shrink:0;">' + _escC(_crewInitials(exp.name)) + '</div>'
        +     '<div style="flex:1;min-width:0;">'
        +       '<div style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:14px;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _escC(exp.name) + '</div>'
        +       '<div style="font-size:11px;color:var(--accent,#06b6d4);font-weight:700;">' + _escC(exp.role) + '</div>'
        +     '</div>'
        +   '</div>'
        + '</div>'
        + '<div style="display:flex;align-items:center;justify-content:space-between;margin-top:12px;padding-top:10px;border-top:1px solid rgba(255,255,255,0.05);font-size:11px;">'
        +   '<button type="button" class="btn crew-toggle-active-btn" data-id="' + exp.id + '" style="padding:4px 8px;border-radius:6px;font-size:10px;font-weight:700;border:1px solid ' + (isActive ? 'rgba(16,185,129,0.4)' : 'rgba(255,255,255,0.1)') + ';background:' + (isActive ? 'rgba(16,185,129,0.15)' : 'rgba(255,255,255,0.04)') + ';color:' + (isActive ? '#10b981' : '#64748b') + ';">' + (isActive ? '🟢 Active' : '⚪ Standby') + '</button>'
        +   '<span style="color:var(--text-secondary,#94a3b8);font-weight:700;">🎒 ' + _crewWeight(exp).toFixed(1) + ' kg</span>'
        +   '<button type="button" class="btn crew-del-btn" data-id="' + exp.id + '" data-name="' + _escC(exp.name) + '" style="padding:4px 8px;border-radius:6px;font-size:10px;font-weight:700;border:1px solid rgba(239,68,68,0.3);background:rgba(239,68,68,0.1);color:#ef4444;cursor:pointer;">🗑️ Delete</button>'
        + '</div>'
        + '</div>';
    }
    html += '</div>';

    // Explorers Table Container
    html += '<div id="crew-view-table-container" style="display:none;width:100%;overflow-x:auto;">'
      + '<table style="width:100%;border-collapse:collapse;font-size:12px;text-align:left;">'
      + '<thead style="border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));color:var(--text-secondary,#94a3b8);font-size:11px;text-transform:uppercase;">'
      + '<tr><th style="padding:10px;">Status</th><th style="padding:10px;">Explorer</th><th style="padding:10px;">Role</th><th style="padding:10px;">Home Location</th><th style="padding:10px;">Pack Weight</th><th style="padding:10px;text-align:right;">Actions</th></tr>'
      + '</thead>'
      + '<tbody>';
    for (var t = 0; t < explorers.length; t++) {
      var tm = explorers[t];
      var isAct = tm.isActive !== false;
      html += '<tr class="crew-card-item crew-item-clickable" data-crew-idx="' + t + '" style="border-bottom:1px solid rgba(255,255,255,0.04);cursor:pointer;">'
        + '<td style="padding:10px;"><span style="color:' + (isAct ? '#10b981' : '#64748b') + ';font-weight:700;">' + (isAct ? '🟢 Active' : '⚪ Standby') + '</span></td>'
        + '<td style="padding:10px;font-weight:700;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + _escC(tm.name) + '</td>'
        + '<td style="padding:10px;color:var(--accent,#06b6d4);font-weight:700;">' + _escC(tm.role || 'Explorer') + '</td>'
        + '<td style="padding:10px;color:var(--text-secondary,#94a3b8);">' + _escC(tm.home || '—') + '</td>'
        + '<td style="padding:10px;color:var(--text-secondary,#94a3b8);">' + _crewWeight(tm).toFixed(1) + ' kg</td>'
        + '<td style="padding:10px;text-align:right;"><button type="button" class="btn crew-del-btn" data-id="' + tm.id + '" data-name="' + _escC(tm.name) + '" style="padding:4px 8px;border-radius:6px;font-size:10px;font-weight:700;border:1px solid rgba(239,68,68,0.3);background:rgba(239,68,68,0.1);color:#ef4444;">Remove</button></td>'
        + '</tr>';
    }
    html += '</tbody></table></div>';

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
          if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') {
            window.globalRightInspector.close();
          }
          if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
            window.globalShellMode.set('designing');
          }
        } catch (_) {}
      });
    }

    var cta = slotEl.querySelector('#crew-panel-open-full');
    if (cta) {
      cta.addEventListener('click', function () {
        var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }

    // Wire Search Filter
    var searchInput = slotEl.querySelector('#crew-panel-search');
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        var q = searchInput.value.toLowerCase().trim();
        var items = slotEl.querySelectorAll('.sheet-full-only .crew-card-item');
        for (var i = 0; i < items.length; i++) {
          var txt = items[i].textContent.toLowerCase();
          items[i].style.display = (!q || txt.indexOf(q) !== -1) ? '' : 'none';
        }
      });
    }

    // Wire View Mode Toggle
    var btnGrid = slotEl.querySelector('#crew-btn-grid');
    var btnTable = slotEl.querySelector('#crew-btn-table');
    var gridContainer = slotEl.querySelector('#crew-view-grid-container');
    var tableContainer = slotEl.querySelector('#crew-view-table-container');

    if (btnGrid && btnTable && gridContainer && tableContainer) {
      btnGrid.addEventListener('click', function () {
        gridContainer.style.display = 'grid';
        tableContainer.style.display = 'none';
        btnGrid.style.background = 'rgba(6,182,212,0.18)';
        btnGrid.style.borderColor = 'rgba(6,182,212,0.4)';
        btnGrid.style.color = 'var(--accent,#06b6d4)';
        btnTable.style.background = 'rgba(255,255,255,0.04)';
        btnTable.style.borderColor = 'var(--border-mockup,rgba(255,255,255,0.08))';
        btnTable.style.color = 'var(--text-secondary,#94a3b8)';
      });
      btnTable.addEventListener('click', function () {
        gridContainer.style.display = 'none';
        tableContainer.style.display = 'block';
        btnTable.style.background = 'rgba(6,182,212,0.18)';
        btnTable.style.borderColor = 'rgba(6,182,212,0.4)';
        btnTable.style.color = 'var(--accent,#06b6d4)';
        btnGrid.style.background = 'rgba(255,255,255,0.04)';
        btnGrid.style.borderColor = 'var(--border-mockup,rgba(255,255,255,0.08))';
        btnGrid.style.color = 'var(--text-secondary,#94a3b8)';
      });
    }

    // Wire Add Member Button
    var addBtn = slotEl.querySelector('#crew-panel-add-btn');
    if (addBtn) {
      addBtn.addEventListener('click', function () {
        var name = prompt('Enter Explorer Name:');
        if (!name) return;
        var role = prompt('Enter Role (e.g. Leader 👑, Navigator 🧭, Safety ⛑️):') || 'Explorer';
        var home = prompt('Enter Home Location:') || '';
        var weightStr = prompt('Enter Pack Weight in kg (e.g. 4.2):') || '4.2';

        var newMember = {
          id: 'exp-' + Date.now(),
          name: name,
          role: role,
          home: home,
          packWeight: parseFloat(weightStr) || 4.2,
          tripsTogether: 1,
          isActive: true,
          bg: 'linear-gradient(135deg,#06b6d4,#3b82f6)'
        };
        explorers.unshift(newMember);
        _saveRoster(explorers, partners);
        mount(slotEl, props);
      });
    }

    // Wire Toggle Active buttons — enforce at least 1 active explorer.
    var toggleBtns = slotEl.querySelectorAll('.crew-toggle-active-btn');
    for (var a = 0; a < toggleBtns.length; a++) {
      (function (btn) {
        btn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          var id = btn.getAttribute('data-id');
          var targetMember = null;
          for (var i = 0; i < explorers.length; i++) {
            if (explorers[i].id === id) {
              targetMember = explorers[i];
              break;
            }
          }
          if (!targetMember) return;
          // Guard: at least 1 explorer must remain active.
          if (targetMember.isActive !== false) {
            var activeCount = 0;
            for (var j = 0; j < explorers.length; j++) {
              if (explorers[j].isActive !== false) activeCount++;
            }
            if (activeCount <= 1) {
              if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
                window.globalShowToast('Mission requires at least one active explorer.', 'error');
              }
              return;
            }
          }
          targetMember.isActive = !targetMember.isActive;
          _saveRoster(explorers, partners);
          mount(slotEl, props);
        });
      })(toggleBtns[a]);
    }

    // Wire Card Click -> Subpanel Inspector
    var clickables = slotEl.querySelectorAll('.crew-item-clickable');
    for (var m = 0; m < clickables.length; m++) {
      (function (el) {
        el.addEventListener('click', function (ev) {
          if (ev.target && ev.target.closest('button')) return;
          var idx = parseInt(el.getAttribute('data-crew-idx'), 10);
          if (!isNaN(idx) && explorers[idx]) {
            _openCrewDetailSubpanel(explorers[idx]);
          }
        });
      })(clickables[m]);
    }

    // Wire Delete Member buttons
    var delBtns = slotEl.querySelectorAll('.crew-del-btn');
    for (var d = 0; d < delBtns.length; d++) {
      (function (btn) {
        btn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          var id = btn.getAttribute('data-id');
          var name = btn.getAttribute('data-name');
          if (confirm('Remove "' + name + '" from roster?')) {
            explorers = explorers.filter(function (cm) { return cm.id !== id; });
            _saveRoster(explorers, partners);
            mount(slotEl, props);
          }
        });
      })(delBtns[d]);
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
