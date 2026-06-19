/**
 * GearLogicManagerComponent: Encapsulates the UI logic for rendering the Gear Logic Manager table.
 */
const GearLogicManagerComponent = {
  /**
   * Renders the Gear Logic Manager table for the Settings UI.
   * @param {Array<Object>} rules - An array of gear logic rules.
   * @returns {string} HTML string for the gear logic manager.
   */
  render(rules) {
    const baseColor = APP_CONSTANTS.GEAR_CATEGORIES['base'].color;
    const logisticsColor = APP_CONSTANTS.GEAR_CATEGORIES['logistics'].color;
    const safetyColor = APP_CONSTANTS.GEAR_CATEGORIES['safety'].color;
    const modifiedCount = rules.filter(r => !!r.override).length;
    const strategyColor = APP_CONSTANTS.GEAR_CATEGORIES['strategy'].color;
    const thermalColor = APP_CONSTANTS.GEAR_CATEGORIES['thermal'].color;
    const envColor = APP_CONSTANTS.GEAR_CATEGORIES['environment'].color;

    const getTempStyles = (temp) => {
      const n = parseInt(temp.match(/-?\d+/)?.[0] || 0);
      if (n <= 0)  return { bg: `${THEME.PALETTE.BLUE_MAIN}20`, border: `${THEME.PALETTE.BLUE_MAIN}60`, text: THEME.PALETTE.BLUE_LIGHT, icon: '❄️' };
      if (n < 10)  return { bg: `${THEME.PALETTE.BLUE_MAIN}10`, border: `${THEME.PALETTE.BLUE_MAIN}40`, text: THEME.PALETTE.BLUE_LIGHT, icon: '🌧️' };
      if (n >= 30) return { bg: `${THEME.PALETTE.RED}20`, border: `${THEME.PALETTE.RED}60`, text: THEME.PALETTE.PINK, icon: '🔥' };
      if (n >= 20) return { bg: `${THEME.PALETTE.GOLD}14`, border: `${THEME.PALETTE.GOLD}4d`, text: THEME.PALETTE.GOLD, icon: '☀️' };
      return { bg: `${envColor}10`, border: `${envColor}40`, text: envColor, icon: '🌤️' };
    };

    const getActivityIcon = (activity) => {
      const a = activity.toLowerCase();
      if (a.includes('hik'))    return '🥾';
      if (a.includes('trek'))   return '🏔️';
      if (a.includes('camp'))   return '⛺';
      if (a.includes('climb'))  return '🧗';
      if (a.includes('ski'))    return '⛷️';
      if (a.includes('run'))    return '🏃';
      if (a.includes('bike') || a.includes('cycl')) return '🚴';
      if (a.includes('kayak') || a.includes('paddle')) return '🛶';
      if (a.includes('fish'))   return '🎣';
      if (a.includes('snow'))   return '🏂';
      return '🌲';
    };

    const getLoadoutIcon = (loadout) => {
      const l = loadout.toLowerCase();
      if (l.includes('ul') || l.includes('ultra'))  return '🪶';
      if (l.includes('light'))  return '🎒';
      if (l.includes('comfort'))return '🛋️';
      if (l.includes('winter')) return '🧊';
      if (l.includes('fast'))   return '⚡';
      return '📦';
    };

    const uniqueActivities = [...new Set(rules.map(r => r.activity))].sort();
    const uniqueTemps = [...new Set(rules.map(r => r.temp))].sort();
    const uniqueModes = [...new Set(rules.map(r => r.loadout))].sort();

    const rows = rules.map((r, idx) => {
      const isModified = !!r.override;
      const defaultGear = (r.gear || "-").replace(/<[^>]*>?/gm, '').trim();
      const activeGear = (r.override || r.gear || "-").replace(/<[^>]*>?/gm, '').trim();
      const gearNickname = r.override?.displayName || '';
      
      const tStyles = getTempStyles(r.temp);
      const actIcon = getActivityIcon(r.activity);
      const loadIcon = getLoadoutIcon(r.loadout);

      const isWorn = !['shell', 'extra', 'tent', 'pad', 'bag', 'quilt'].some(k => r.key.toLowerCase().includes(k));
      const typeIcon = isWorn ? '👕' : '🎒';

      const suggestionHtml = isModified 
        ? `<div style="display:flex; flex-direction:column; gap:0;">` +
             `<span style="text-decoration:line-through; opacity:0.35; font-size:10px; line-height:1.2;">${defaultGear}</span>` +
             `<span style="color:${logisticsColor}; font-weight:${TYPOGRAPHY.FONT_WEIGHTS.BOLD}; font-size:12px; line-height:1.3;">` +
               `${typeIcon} ${gearNickname ? `<b>${gearNickname}</b> <small style="opacity:0.5;">(${activeGear})</small>` : activeGear}` +
             `</span>` +
           `</div>`
        : `<span style="opacity:0.7; font-weight:${TYPOGRAPHY.FONT_WEIGHTS.MEDIUM}; font-size:12px;">${typeIcon} ${activeGear}</span>`;

      const zebra = idx % 2 === 0 ? 'rgba(255,255,255,0.015)' : 'transparent';

      return `
        <tr class="logic-row ${isModified ? 'row-modified' : ''}" 
            data-modified="${isModified}" 
            data-activity="${r.activity.toLowerCase()}"
            data-temp="${r.temp.toLowerCase()}"
            data-loadout="${r.loadout.toLowerCase()}"
            data-search="${(r.activity + ' ' + r.temp + ' ' + activeGear + ' ' + r.loadout).toLowerCase()}"
            style="background:${isModified ? `${logisticsColor}08` : zebra};">
          <td class="col-activity"><span class="act-icon">${actIcon}</span> <b style="color:#eee; font-size:12px;">${r.activity}</b></td>
          <td class="col-temp"><span class="badge-temp" style="background:${tStyles.bg}; border:1px solid ${tStyles.border}; color:${tStyles.text};">${tStyles.icon} ${r.temp}</span></td>
          <td class="col-mode"><span class="badge-mode">${loadIcon} ${r.loadout}</span></td>
          <td class="gear-cell">${suggestionHtml}</td>
          <td class="col-actions">
            <div class="action-group">
              <button class="btn-icon-sm" onclick="globalEditLogicRule('${r.key}')" title="Tune Logic">⚙️</button>
              <button class="btn-icon-sm" onclick="globalCopyLogicRule('${r.key}')" title="Copy">📋</button>
              ${isModified ? `<button class="btn-reset-sm" onclick="globalResetLogicRule('${r.key}')">↩</button>` : ''}
            </div>
          </td>
        </tr>`;
    }).join('');

    return `
      <div class="glm-toolbar">
        <div class="glm-search-wrap">
          <span class="glm-search-icon">🔍</span>
          <input type="text" id="logic-search" placeholder="Filter rules…" 
                 class="glm-search-input"
                 onkeyup="window.globalFilterLogicTable(this.value)">
        </div>
        <div class="glm-controls">
          <label class="glm-toggle">
            <input type="checkbox" id="modified-only-toggle" onchange="window.globalFilterLogicTable(document.getElementById('logic-search').value)">
            <span class="glm-toggle-label">Modified</span>
          </label>
          <div class="glm-stats">
            <span class="glm-stat-total">${rules.length} rules</span>
            <span class="glm-stat-dot">·</span>
            <span class="glm-stat-custom" style="color:${strategyColor}">${modifiedCount} custom</span>
          </div>
        </div>
      </div>
      <div class="logic-manager-container">
        <table class="logic-table">
          <thead>
            <tr>
              <th class="col-activity">
                <select class="col-filter" id="filter-activity" onchange="window.globalFilterLogicTable(); window.globalHighlightFilterColumn(this)">
                  <option value="">🏷️ Activity</option>
                  ${uniqueActivities.map(a => `<option value="${a.toLowerCase()}">${a}</option>`).join('')}
                </select>
              </th>
              <th class="col-temp">
                <select class="col-filter" id="filter-temp" onchange="window.globalFilterLogicTable(); window.globalHighlightFilterColumn(this)">
                  <option value="">🌡️ Temp</option>
                  ${uniqueTemps.map(t => `<option value="${t.toLowerCase()}">${t}</option>`).join('')}
                </select>
              </th>
              <th class="col-mode">
                <select class="col-filter" id="filter-mode" onchange="window.globalFilterLogicTable(); window.globalHighlightFilterColumn(this)">
                  <option value="">📦 Mode</option>
                  ${uniqueModes.map(m => `<option value="${m.toLowerCase()}">${m}</option>`).join('')}
                </select>
              </th>
              <th class="col-gear">Suggestion</th>
              <th class="col-actions">Act</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
          <tr id="logic-empty-state" style="display:none;"><td colspan="5" style="text-align:center; padding:30px; opacity:0.35; font-style:italic; font-size:12px;">No matching rules found.</td></tr>
        </table>
      </div>
      <style>
        /* ── GLM Toolbar ── */
        .glm-toolbar { display:flex; gap:10px; margin-bottom:12px; align-items:center; flex-wrap:wrap; }
        .glm-search-wrap { position:relative; flex:1; min-width:180px; }
        .glm-search-icon { position:absolute; left:10px; top:50%; transform:translateY(-50%); font-size:12px; opacity:0.4; }
        .glm-search-input { width:100%; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.1); color:#fff; padding:8px 10px 8px 30px; border-radius:8px; font-size:12px; outline:none; transition:border-color 0.2s; }
        .glm-search-input:focus { border-color:${baseColor}; }
        .glm-controls { display:flex; align-items:center; gap:12px; }
        .glm-toggle { display:flex; align-items:center; gap:5px; cursor:pointer; }
        .glm-toggle-label { font-size:10px; font-weight:800; text-transform:uppercase; letter-spacing:0.5px; opacity:0.55; }
        .glm-stats { font-size:10px; font-weight:700; opacity:0.6; white-space:nowrap; }
        .glm-stat-dot { margin:0 2px; }

        /* ── Table ── */
        .logic-manager-container { border:1px solid rgba(255,255,255,0.06); border-radius:10px; overflow:hidden; }
        .logic-table { width:100%; border-collapse:collapse; font-size:12px; }
        .logic-table thead tr { background:rgba(255,255,255,0.04); }
        .logic-table th { padding:6px 8px; text-align:left; font-size:9px; color:${baseColor}; text-transform:uppercase; letter-spacing:0.8px; font-weight:900; border-bottom:1px solid rgba(255,255,255,0.08); }
        .logic-table td { padding:5px 8px; border-bottom:1px solid rgba(255,255,255,0.025); vertical-align:middle; }

        /* Column widths */
        .col-activity { width:18%; }
        .col-temp { width:14%; }
        .col-mode { width:14%; }
        .col-gear { width:auto; }
        .col-actions { width:80px; text-align:right; }

        /* ── Column filter dropdowns ── */
        .col-filter { background:transparent; border:none; color:inherit; font-size:9px; font-weight:900; text-transform:uppercase; letter-spacing:0.8px; cursor:pointer; outline:none; padding:0; margin:0; width:100%; -webkit-appearance:none; appearance:none; height:auto; line-height:normal; }
        .col-filter option { background:#1a1a1a; color:#eee; }

        /* ── Rows ── */
        .logic-row { transition:background 0.15s; }
        .logic-row:hover { background:rgba(255,255,255,0.035) !important; }
        .row-modified { position:relative; }
        .row-modified::after { content:''; position:absolute; left:0; top:0; bottom:0; width:2px; background:${logisticsColor}; }

        /* ── Badges ── */
        .act-icon { font-size:13px; vertical-align:middle; }
        .badge-temp { display:inline-block; padding:2px 6px; border-radius:5px; font-weight:800; font-family:monospace; font-size:10px; white-space:nowrap; }
        .badge-mode { display:inline-block; font-size:11px; text-transform:capitalize; opacity:0.55; white-space:nowrap; }

        /* ── Action buttons ── */
        .action-group { display:flex; gap:3px; justify-content:flex-end; align-items:center; }
        .btn-icon-sm { background:none; border:none; cursor:pointer; font-size:13px; padding:2px; border-radius:4px; transition:transform 0.15s; line-height:1; }
        .btn-icon-sm:hover { transform:scale(1.2); }
        .btn-reset-sm { background:${safetyColor}; color:#fff; border:none; font-size:9px; font-weight:900; padding:2px 6px; border-radius:4px; cursor:pointer; transition:filter 0.15s; line-height:1.2; }
        .btn-reset-sm:hover { filter:brightness(1.3); }

        .tuneable-gear { cursor: pointer !important; }
        .tune-indicator { position: absolute; right: -5px; top: -5px; font-size: 9px; opacity: 0; transition: opacity 0.2s; }
        .tuneable-gear:hover .tune-indicator { opacity: 0.6; }
        .tuneable-gear:hover .strike-label { color: ${baseColor} !important; }

        /* ── Mobile card layout ── */
        @media (max-width: 800px) {
          .logic-table thead { display:none; }
          .logic-table, .logic-table tbody, .logic-table tr, .logic-table td { display:block; width:100%; }
          .logic-table tr { padding:10px 12px; border-bottom:1px solid rgba(255,255,255,0.06); margin-bottom:6px; border-radius:8px; background:rgba(255,255,255,0.02) !important; }
          .logic-table td { padding:2px 0; border:none; }
          .col-activity { font-size:13px; margin-bottom:4px; }
          .col-temp { display:inline-block; width:auto; margin-right:6px; }
          .col-mode { display:inline-block; width:auto; }
          .gear-cell { margin:6px 0; padding:8px !important; background:rgba(0,0,0,0.2); border-radius:6px; border:1px solid rgba(255,255,255,0.03) !important; }
          .col-actions { text-align:left !important; margin-top:6px; border-top:1px dashed rgba(255,255,255,0.08) !important; padding-top:8px !important; }
          .col-actions div { justify-content:flex-start !important; }
        }
      </style>
      <script>
        window.globalFilterLogicTable = function(val) {
          const query = (val || '').toLowerCase();
          const modifiedOnly = document.getElementById('modified-only-toggle')?.checked;
          const actFilter = (document.getElementById('filter-activity')?.value || '').toLowerCase();
          const tempFilter = (document.getElementById('filter-temp')?.value || '').toLowerCase();
          const modeFilter = (document.getElementById('filter-mode')?.value || '').toLowerCase();
          const rows = document.querySelectorAll('.logic-row');
          let visibleCount = 0;
          rows.forEach(row => {
            const text = row.getAttribute('data-search');
            const matchSearch = !query || text.includes(query);
            const matchMod = !modifiedOnly || row.getAttribute('data-modified') === 'true';
            const matchAct = !actFilter || row.getAttribute('data-activity') === actFilter;
            const matchTemp = !tempFilter || row.getAttribute('data-temp') === tempFilter;
            const matchMode = !modeFilter || row.getAttribute('data-loadout') === modeFilter;
            const isVisible = matchSearch && matchMod && matchAct && matchTemp && matchMode;
            row.style.display = isVisible ? '' : 'none';
            if (isVisible) visibleCount++;
          });
          document.getElementById('logic-empty-state').style.display = visibleCount === 0 ? '' : 'none';
        };
        window.globalHighlightFilterColumn = function(dropdown) {
          const header = dropdown.closest('th');
          if (dropdown.value) {
            header.classList.add('filter-active');
          } else {
            header.classList.remove('filter-active');
          }
        };
      </script>
    `;
  }
};