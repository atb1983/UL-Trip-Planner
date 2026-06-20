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

    const renderCell = (r, catKey, overrideKey) => {
      if (!overrideKey) overrideKey = catKey;
      const defaultVal = (r[catKey] || "-").replace(/<[^>]*>?/gm, '').trim();
      const overriddenVal = r.override && r.override[overrideKey] ? r.override[overrideKey].replace(/<[^>]*>?/gm, '').trim() : null;
      const isModified = !!overriddenVal && overriddenVal !== defaultVal;
      const activeVal = overriddenVal || defaultVal;
      const displayVal = activeVal || "-";
      
      const isWorn = !['shell', 'extra', 'tent', 'pad', 'bag', 'quilt', 'static'].some(k => catKey.toLowerCase().includes(k) || r.key.toLowerCase().includes(k));
      const typeIcon = isWorn ? '👕' : '🎒';

      return isModified 
        ? `<div class="tuneable-gear" onclick="window.globalEditLogicRule('${r.key}', '${overrideKey}')" style="display:flex; flex-direction:column; gap:0; cursor:pointer;" title="Click to tune layer">` +
             `<span style="text-decoration:line-through; opacity:0.35; font-size:9px; line-height:1.2;">${defaultVal}</span>` +
             `<span style="color:${logisticsColor}; font-weight:${TYPOGRAPHY.FONT_WEIGHTS.BOLD}; font-size:11px; line-height:1.3;">` +
               `${typeIcon} ${displayVal}` +
             `</span>` +
           `</div>`
        : `<div class="tuneable-gear" onclick="window.globalEditLogicRule('${r.key}', '${overrideKey}')" style="cursor:pointer;" title="Click to tune layer">` +
             `<span style="opacity:0.7; font-weight:${TYPOGRAPHY.FONT_WEIGHTS.MEDIUM}; font-size:11px;">${typeIcon} ${displayVal}</span>` +
           `</div>`;
    };

    const rows = rules.map((r, idx) => {
      const isModified = !!r.override;
      const tStyles = getTempStyles(r.temp);
      const actIcon = getActivityIcon(r.activity);
      const loadIcon = getLoadoutIcon(r.loadout);
      const zebra = idx % 2 === 0 ? 'rgba(255,255,255,0.015)' : 'transparent';

      return `
        <tr class="logic-row ${isModified ? 'row-modified' : ''}" 
            data-modified="${isModified}" 
            data-activity="${r.activity.toLowerCase()}"
            data-temp="${r.temp.toLowerCase()}"
            data-loadout="${r.loadout.toLowerCase()}"
            data-search="${(r.activity + ' ' + r.temp + ' ' + r.loadout + ' ' + r.active + ' ' + r.static + ' ' + r.shell + ' ' + r.bottom + ' ' + r.socks + ' ' + r.shoes + ' ' + r.gloves + ' ' + r.accessories + ' ' + r.dog).toLowerCase()}"
            style="background:${isModified ? `${logisticsColor}08` : zebra};">
          <td class="col-activity"><span class="act-icon">${actIcon}</span> <b style="color:#eee; font-size:12px;">${r.activity}</b></td>
          <td class="col-temp"><span class="badge-temp" style="background:${tStyles.bg}; border:1px solid ${tStyles.border}; color:${tStyles.text};">${tStyles.icon} ${r.temp}</span></td>
          <td class="col-mode"><span class="badge-mode">${loadIcon} ${r.loadout}</span></td>
          <td class="col-active">${renderCell(r, 'active')}</td>
          <td class="col-static">${renderCell(r, 'static')}</td>
          <td class="col-shell">${renderCell(r, 'shell')}</td>
          <td class="col-bottom">${renderCell(r, 'bottom')}</td>
          <td class="col-socks">${renderCell(r, 'socks')}</td>
          <td class="col-shoes">${renderCell(r, 'shoes')}</td>
          <td class="col-gloves">${renderCell(r, 'gloves')}</td>
          <td class="col-acc">${renderCell(r, 'accessories')}</td>
          <td class="col-dog">${renderCell(r, 'dog', 'dogActive')}</td>
          <td class="col-actions">
            <div class="action-group">
              <button class="btn-icon-sm" onclick="window.globalEditLogicRule('${r.key}', 'active')" title="Tune Logic">⚙️</button>
              <button class="btn-icon-sm" onclick="window.globalCopyLogicRule('${r.key}')" title="Copy">📋</button>
              ${isModified ? `<button class="btn-reset-sm" onclick="window.globalResetLogicRule('${r.key}')">↩</button>` : ''}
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
              <th class="col-active">Active Layer (Moving) 🏃</th>
              <th class="col-static">Carry (Stops / Static) ⛺</th>
              <th class="col-shell">Shell 🛡️</th>
              <th class="col-bottom">Bottoms 👖</th>
              <th class="col-socks">Socks 🧦</th>
              <th class="col-shoes">Shoes 👟</th>
              <th class="col-gloves">Gloves 🧤</th>
              <th class="col-acc">Accessories</th>
              <th class="col-dog">Dog Gear 🐕</th>
              <th class="col-actions">Act</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
          <tr id="logic-empty-state" style="display:none;"><td colspan="13" style="text-align:center; padding:30px; opacity:0.35; font-style:italic; font-size:12px;">No matching rules found.</td></tr>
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
        .logic-manager-container { border:1px solid rgba(255,255,255,0.06); border-radius:10px; overflow-x:auto; -webkit-overflow-scrolling:touch; }
        .logic-table { width:100%; border-collapse:collapse; font-size:11px; table-layout:auto; }
        .logic-table thead tr { background:rgba(255,255,255,0.04); }
        .logic-table th { padding:6px 8px; text-align:left; font-size:9px; color:${baseColor}; text-transform:uppercase; letter-spacing:0.8px; font-weight:900; border-bottom:1px solid rgba(255,255,255,0.08); white-space:nowrap; }
        .logic-table td { padding:5px 8px; border-bottom:1px solid rgba(255,255,255,0.025); vertical-align:middle; white-space:nowrap; }

        /* Column widths */
        .col-activity { min-width:90px; }
        .col-temp { min-width:80px; }
        .col-mode { min-width:85px; }
        .col-active { min-width:130px; }
        .col-static { min-width:130px; }
        .col-shell { min-width:130px; }
        .col-bottom { min-width:130px; }
        .col-socks { min-width:130px; }
        .col-shoes { min-width:130px; }
        .col-gloves { min-width:130px; }
        .col-acc { min-width:130px; }
        .col-dog { min-width:130px; }
        .col-actions { width:70px; text-align:right; }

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

        .tuneable-gear { transition: opacity 0.15s; }
        .tuneable-gear:hover { opacity: 0.8; filter: brightness(1.2); }

        /* ── Mobile card layout ── */
        @media (max-width: 800px) {
          .logic-table thead { display:none; }
          .logic-table, .logic-table tbody, .logic-table tr, .logic-table td { display:block; width:100%; }
          .logic-table tr { padding:10px 12px; border-bottom:1px solid rgba(255,255,255,0.06); margin-bottom:6px; border-radius:8px; background:rgba(255,255,255,0.02) !important; }
          .logic-table td { padding:4px 0; border:none; width:100% !important; text-align:left !important; white-space:normal; }
          .col-activity { font-size:13px; margin-bottom:4px; }
          .col-temp { display:inline-block; width:auto !important; margin-right:6px; }
          .col-mode { display:inline-block; width:auto !important; }
          
          .col-active::before { content: '🏃 Active: '; font-weight:800; opacity:0.5; font-size:9px; }
          .col-static::before { content: '⛺ Carry: '; font-weight:800; opacity:0.5; font-size:9px; }
          .col-shell::before { content: '🛡️ Shell: '; font-weight:800; opacity:0.5; font-size:9px; }
          .col-bottom::before { content: '👖 Bottoms: '; font-weight:800; opacity:0.5; font-size:9px; }
          .col-socks::before { content: '🧦 Socks: '; font-weight:800; opacity:0.5; font-size:9px; }
          .col-shoes::before { content: '👟 Shoes: '; font-weight:800; opacity:0.5; font-size:9px; }
          .col-gloves::before { content: '🧤 Gloves: '; font-weight:800; opacity:0.5; font-size:9px; }
          .col-acc::before { content: '🎒 Accessories: '; font-weight:800; opacity:0.5; font-size:9px; }
          .col-dog::before { content: '🐕 Dog Gear: '; font-weight:800; opacity:0.5; font-size:9px; }
          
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
        
        window.globalEditLogicRule = function(key, layerKey) {
          const targetLayer = layerKey || 'active';
          if (typeof window.editLogicRuleWithLayer === 'function') {
            window.editLogicRuleWithLayer(key, targetLayer);
          } else if (window.parent && typeof window.parent.editLogicRuleWithLayer === 'function') {
            window.parent.editLogicRuleWithLayer(key, targetLayer);
          } else {
            if (typeof window.editLogicRule === 'function') window.editLogicRule(key);
            else if (window.parent && typeof window.parent.editLogicRule === 'function') window.parent.editLogicRule(key);
          }
        };
        window.globalResetLogicRule = function(key) {
          if (typeof window.resetLogicRule === 'function') {
            window.resetLogicRule(key);
          } else if (window.parent && typeof window.parent.resetLogicRule === 'function') {
            window.parent.resetLogicRule(key);
          }
        };
        window.globalCopyLogicRule = function(key) {
          const copyFn = window.globalCopyToClipboard || (window.parent && window.parent.globalCopyToClipboard);
          if (copyFn) {
            copyFn(key, "Rule key copied!");
          } else {
            navigator.clipboard.writeText(key);
          }
        };
      </script>
    `;
  }
};