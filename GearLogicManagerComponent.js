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

    const rows = rules.map(r => {
      const isModified = !!r.override;
      const defaultGear = (r.gear || "-").replace(/<[^>]*>?/gm, '').trim();
      const activeGear = (r.override || r.gear || "-").replace(/<[^>]*>?/gm, '').trim();
      const gearNickname = r.override?.displayName || '';
      
      // Semantic Temperature Color coding
      const tempNum = parseInt(r.temp.match(/-?\d+/)?.[0] || 0);
      let tempColor = "rgba(255,255,255,0.05)";
      let tempBorder = "rgba(255,255,255,0.1)";
      if (tempNum <= 0) { tempColor = "rgba(52, 152, 219, 0.25)"; tempBorder = "rgba(52, 152, 219, 0.5)"; }
      else if (tempNum < 10) { tempColor = "rgba(52, 152, 219, 0.15)"; tempBorder = "rgba(52, 152, 219, 0.3)"; }
      else if (tempNum >= 30) { tempColor = "rgba(231, 76, 60, 0.25)"; tempBorder = "rgba(231, 76, 60, 0.5)"; }
      else if (tempNum >= 20) { tempColor = "rgba(241, 196, 15, 0.15)"; tempBorder = "rgba(241, 196, 15, 0.3)"; }

      // Heuristic for type icons in the manager table
      const isWorn = !['shell', 'extra', 'tent', 'pad', 'bag', 'quilt'].some(k => r.key.toLowerCase().includes(k));
      const typeIcon = isWorn ? '👕' : '🎒';

      const suggestionHtml = isModified 
        ? `<div style="display:flex; flex-direction:column; gap:2px;">` +
             `<small style="text-decoration:line-through; opacity:0.3; font-size:10px;">${defaultGear}</small>` +
             `<span style="color:${logisticsColor}; font-weight:bold;">${typeIcon} ${gearNickname ? `<b>${gearNickname}</b> <small style="opacity:0.7;">(${activeGear})</small>` : activeGear}</span>` +
           `</div>`
        : `<span style="opacity:0.8;">${typeIcon} ${activeGear}</span>`;

      return `
        <tr class="logic-row ${isModified ? 'row-modified' : ''}" data-search="${(r.activity + ' ' + r.temp + ' ' + activeGear).toLowerCase()}">
          <td class="col-activity"><b>${r.activity}</b></td>
          <td class="col-temp"><span class="badge-temp" style="background:${tempColor}; border:1px solid ${tempBorder};">${r.temp}</span></td>
          <td class="col-mode"><small style="text-transform:capitalize; opacity:0.6;">${r.loadout}</small></td>
          <td class="gear-cell">${suggestionHtml}</td>
          <td class="col-actions">
            <div style="display:flex; gap:6px; justify-content:flex-end;">
              <button class="btn-mini" onclick="globalEditLogicRule('${r.key}')" title="Edit Logic">⚙️</button>
              <button class="btn-mini btn-secondary" onclick="globalCopyLogicRule('${r.key}')" title="Copy to Another Activity">📋</button>
              ${isModified ? `<button class="btn-mini btn-reset" onclick="globalResetLogicRule('${r.key}')" title="Reset to Default">Reset</button>` : ''}
            </div>
          </td>
        </tr>`;
    }).join('');

    return `
      <div class="logic-manager-header" style="display:flex; gap:12px; margin-bottom:15px; align-items:center;">
        <div style="position:relative; flex:1;">
          <span style="position:absolute; left:12px; top:50%; transform:translateY(-50%); opacity:0.5;">🔍</span>
          <input type="text" id="logic-search" placeholder="Filter activity, temp, or gear name..." 
                 style="width:100%; background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.1); color:#fff; padding:10px 15px 10px 35px; border-radius:10px; font-size:13px; outline:none; transition:border-color 0.2s;"
                 onkeyup="window.globalFilterLogicTable(this.value)">
        </div>
        <div style="font-size:10px; opacity:0.4; text-transform:uppercase; letter-spacing:1px; font-weight:900;">${rules.length} Rules Active</div>
      </div>
      <div class="logic-manager-container">
        <table class="logic-table">
          <thead>
            <tr>
              <th class="col-activity">Activity</th>
              <th class="col-temp">Temp</th>
              <th class="col-mode">Mode</th>
              <th>Current Suggestion</th>
              <th class="col-actions">Actions</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <style>
        .logic-manager-container { border: 1px solid rgba(255,255,255,0.1); border-radius: 12px; overflow: hidden; background: rgba(0,0,0,0.2); }
        .logic-table { width: 100%; border-collapse: collapse; font-size: 13px; }
        .logic-table th { text-align: left; padding: 12px 15px; background: rgba(255,255,255,0.05); color: ${baseColor}; text-transform: uppercase; font-size: 10px; letter-spacing: 1px; }
        .logic-table td { padding: 10px 15px; border-bottom: 1px solid rgba(255,255,255,0.03); vertical-align: middle; }
        
        .row-modified { background: rgba(230, 126, 34, 0.03); position: relative; }
        .row-modified::after { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 3px; background: ${logisticsColor}; }
        
        .badge-temp { padding: 3px 8px; border-radius: 6px; font-weight: 800; font-family: monospace; font-size: 11px; }
        .btn-mini { background: ${baseColor}; border: none; color: white; padding: 7px 12px; border-radius: 8px; cursor: pointer; transition: all 0.2s; font-size: 11px; font-weight: 900; box-shadow: 0 2px 5px rgba(0,0,0,0.2); }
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
          rows.forEach(row => {
            const text = row.getAttribute('data-search');
            row.style.display = text.includes(query) ? '' : 'none';
          });
        };
      </script>
    `;
  }
};