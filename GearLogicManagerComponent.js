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

    // Optimized temp colors using theme tokens
    const getTempStyles = (temp) => {
      const n = parseInt(temp.match(/-?\d+/)?.[0] || 0);
      if (n <= 0) return { bg: `${THEME.PALETTE.BLUE_MAIN}26`, border: `${THEME.PALETTE.BLUE_MAIN}80`, text: THEME.PALETTE.BLUE_LIGHT };
      if (n < 10) return { bg: `${THEME.PALETTE.BLUE_MAIN}14`, border: `${THEME.PALETTE.BLUE_MAIN}4d`, text: THEME.PALETTE.BLUE_LIGHT };
      if (n >= 30) return { bg: `${THEME.PALETTE.RED}26`, border: `${THEME.PALETTE.RED}80`, text: THEME.PALETTE.PINK };
      if (n >= 20) return { bg: `${THEME.PALETTE.GOLD}14`, border: `${THEME.PALETTE.GOLD}4d`, text: THEME.PALETTE.GOLD };
      return { bg: "rgba(255,255,255,0.05)", border: "rgba(255,255,255,0.1)", text: "#eee" };
    };

    // Dynamic filter options generated from current ruleset
    const uniqueActivities = [...new Set(rules.map(r => r.activity))].sort();
    const uniqueTemps = [...new Set(rules.map(r => r.temp))].sort();
    const uniqueModes = [...new Set(rules.map(r => r.loadout))].sort();

    const rows = rules.map(r => {
      const isModified = !!r.override;
      const defaultGear = (r.gear || "-").replace(/<[^>]*>?/gm, '').trim();
      const activeGear = (r.override || r.gear || "-").replace(/<[^>]*>?/gm, '').trim();
      const gearNickname = r.override?.displayName || '';
      
      const tStyles = getTempStyles(r.temp);

      // Heuristic for type icons in the manager table
      const isWorn = !['shell', 'extra', 'tent', 'pad', 'bag', 'quilt'].some(k => r.key.toLowerCase().includes(k));
      const typeIcon = isWorn ? '👕' : '🎒';

      const suggestionHtml = isModified 
        ? `<div style="display:flex; flex-direction:column; gap:1px;">` +
             `<span style="text-decoration:line-through; opacity:0.4; font-size:11px;">${defaultGear}</span>` +
             `<span style="color:${logisticsColor}; font-weight:${TYPOGRAPHY.FONT_WEIGHTS.BOLD}; font-size:13px;">` +
               `${typeIcon} ${gearNickname ? `<b>${gearNickname}</b> <small style="opacity:0.6;">(${activeGear})</small>` : activeGear}` +
             `</span>` +
           `</div>`
        : `<span style="opacity:0.75; font-weight:${TYPOGRAPHY.FONT_WEIGHTS.MEDIUM}; font-size:13px;">${typeIcon} ${activeGear}</span>`;

      return `
        <tr class="logic-row ${isModified ? 'row-modified' : ''}" 
            data-modified="${isModified}" 
            data-activity="${r.activity.toLowerCase()}"
            data-temp="${r.temp.toLowerCase()}"
            data-loadout="${r.loadout.toLowerCase()}"
            data-search="${(r.activity + ' ' + r.temp + ' ' + activeGear).toLowerCase()}">
          <td class="col-activity"><b style="color: #fff;">${r.activity}</b></td>
          <td class="col-temp"><span class="badge-temp" style="background:${tStyles.bg}; border:1px solid ${tStyles.border}; color:${tStyles.text};">${r.temp}</span></td>
          <td class="col-mode"><small style="text-transform:capitalize; opacity:0.6;">${r.loadout}</small></td>
          <td class="gear-cell">${suggestionHtml}</td>
          <td class="col-actions">
            <div class="action-group">
              <button class="btn-icon" onclick="globalEditLogicRule('${r.key}')" title="Tune Logic">⚙️</button>
              <button class="btn-icon" onclick="globalCopyLogicRule('${r.key}')" title="Copy Logic">📋</button>
              ${isModified ? `<button class="btn-mini btn-reset" onclick="globalResetLogicRule('${r.key}')">Reset</button>` : ''}
            </div>
          </td>
        </tr>`;
    }).join('');

    return `
      <div class="logic-manager-header" style="display:flex; gap:16px; margin-bottom:20px; align-items:center;">
        <div class="search-input-wrapper" style="position:relative; flex:1;">
          <span style="position:absolute; left:12px; top:50%; transform:translateY(-50%); opacity:0.5;">🔍</span>
          <input type="text" id="logic-search" placeholder="Filter activities, gear, or temp..." 
                 style="width:100%; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.12); color:#fff; padding:12px 15px 12px 35px; border-radius:12px; font-size:13px; outline:none; transition:all 0.2s;"
                 onkeyup="window.globalFilterLogicTable(this.value)">
        </div>
        <div class="header-controls" style="display:flex; align-items:center; gap:16px;">
          <label class="toggle-container" style="display:flex; align-items:center; gap:8px; cursor:pointer;">
            <input type="checkbox" id="modified-only-toggle" onchange="window.globalFilterLogicTable(document.getElementById('logic-search').value)">
            <span style="font-size:11px; font-weight:800; text-transform:uppercase; letter-spacing:0.5px; opacity:0.7;">Modified Only</span>
          </label>
          <div style="width:1px; height:24px; background:rgba(255,255,255,0.1);"></div>
          <div style="text-align:right;">
            <div style="font-size:10px; opacity:0.4; text-transform:uppercase; letter-spacing:1px; font-weight:900;">Adjustment Center</div>
            <div style="font-size:11px; font-weight:800; color:${logisticsColor};">
              ${rules.length} Rules &bull; <span style="color:${strategyColor}">${modifiedCount} Custom</span>
            </div>
          </div>
        </div>
      </div>
      <div class="logic-manager-container">
        <table class="logic-table">
          <thead>
            <tr>
              <th class="col-activity">
                Activity
                <select class="column-filter-dropdown" id="filter-activity" onchange="window.globalFilterLogicTable(); window.globalHighlightFilterColumn(this)">
                  <option value="">All Activities</option>
                  ${uniqueActivities.map(a => `<option value="${a.toLowerCase()}">${a}</option>`).join('')}
                </select>
              </th>
              <th class="col-temp">
                Temp
                <select class="column-filter-dropdown" id="filter-temp" onchange="window.globalFilterLogicTable(); window.globalHighlightFilterColumn(this)">
                  <option value="">All Temps</option>
                  ${uniqueTemps.map(t => `<option value="${t.toLowerCase()}">${t}</option>`).join('')}
                </select>
              </th>
              <th class="col-mode">
                Mode
                <select class="column-filter-dropdown" id="filter-mode" onchange="window.globalFilterLogicTable(); window.globalHighlightFilterColumn(this)">
                  <option value="">All Modes</option>
                  ${uniqueModes.map(m => `<option value="${m.toLowerCase()}">${m}</option>`).join('')}
                </select>
              </th>
              <th>Current Suggestion</th>
              <th class="col-actions">Actions</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
          <tr id="logic-empty-state" style="display:none;"><td colspan="5" style="text-align:center; padding:40px; opacity:0.4; font-style:italic;">No matching planning guides found.</td></tr>
        </table>
      </div>
      <style>
        .logic-table { width: 100%; border-collapse: collapse; font-size: 13px; }
        .logic-table th { text-align: left; padding: 12px 15px; background: rgba(255,255,255,0.05); color: ${baseColor}; text-transform: uppercase; font-size: 10px; letter-spacing: 1px; }
        .logic-table td { padding: 10px 15px; border-bottom: 1px solid rgba(255,255,255,0.03); vertical-align: middle; }
        
        .logic-row { transition: background 0.2s; }
        .logic-row:hover { background: rgba(255,255,255,0.02); }
        .row-modified { background: rgba(230, 126, 34, 0.05); position: relative; }
        .row-modified::after { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 3px; background: ${logisticsColor}; }
        
        .badge-temp { padding: 3px 8px; border-radius: 6px; font-weight: 800; font-family: monospace; font-size: 11px; }
        .btn-mini { background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.1); color: white; padding: 7px 12px; border-radius: 8px; cursor: pointer; transition: all 0.2s; font-size: 11px; font-weight: 900; }
        .btn-mini:hover { filter: brightness(1.2); transform: translateY(-1px); }
        .btn-secondary { background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.1); }
        .btn-reset { background: ${safetyColor}; }

        .tuneable-gear { cursor: pointer !important; }
        .tune-indicator { position: absolute; right: -5px; top: -5px; font-size: 9px; opacity: 0; transition: opacity 0.2s; }
        .tuneable-gear:hover .tune-indicator { opacity: 0.6; }
        .tuneable-gear:hover .strike-label { color: ${baseColor} !important; }

        /* Mobile Responsive Card Layout */
        @media (max-width: 800px) {
          .logic-table thead { display: none; }
          .logic-table, .logic-table tbody, .logic-table tr, .logic-table td { display: block; width: 100%; }
          .logic-table tr { padding: 15px; border-bottom: 1px solid rgba(255,255,255,0.1); background: rgba(255,255,255,0.02); margin-bottom: 12px; border-radius: 12px; }
          .logic-table td { padding: 4px 0; border: none; }
          .col-activity { font-size: 16px; margin-bottom: 8px; color: #fff; }
          .col-temp { display: inline-block; width: auto; margin-right: 10px; }
          .col-mode { display: inline-block; width: auto; }
          .gear-cell { margin: 12px 0; padding: 12px !important; background: rgba(0,0,0,0.2); border-radius: 10px; border: 1px solid rgba(255,255,255,0.03) !important; }
          .col-actions { text-align: left !important; margin-top: 10px; border-top: 1px dashed rgba(255,255,255,0.1) !important; padding-top: 15px !important; }
          .col-actions div { justify-content: flex-start !important; }
        }
      </style>
      <script>
        window.globalFilterLogicTable = function(val) {
          const query = val.toLowerCase();
          const rows = document.querySelectorAll('.logic-row');
          let visibleCount = 0;
          rows.forEach(row => {
            const text = row.getAttribute('data-search');
            const isVisible = text.includes(query);
            row.style.display = isVisible ? '' : 'none';
            if (isVisible) visibleCount++;
          });
          document.getElementById('logic-empty-state').style.display = visibleCount === 0 ? '' : 'none';

          // Highlight active filter columns
          document.querySelectorAll('.column-filter-dropdown').forEach(dropdown => {
            window.globalHighlightFilterColumn(dropdown);
          });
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