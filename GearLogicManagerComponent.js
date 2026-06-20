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
      const matches = temp.match(/-?\d+/g);
      let n = 10; // default
      if (matches) {
        const nums = matches.map(Number);
        if (nums.length === 2) {
          n = (nums[0] + nums[1]) / 2; // use average of range
        } else if (temp.includes('<')) {
          n = nums[0] - 1; // below value
        } else if (temp.includes('>')) {
          n = nums[0] + 1; // above value
        } else {
          n = nums[0];
        }
      }
      
      if (n < 0)   return { bg: 'rgba(139, 92, 246, 0.15)', border: 'rgba(139, 92, 246, 0.4)', text: '#a29bfe', icon: '🥶' }; // Freezing
      if (n < 5)   return { bg: 'rgba(52, 152, 219, 0.15)', border: 'rgba(52, 152, 219, 0.4)', text: '#5dade2', icon: '❄️' };  // Cold
      if (n < 9)   return { bg: 'rgba(26, 188, 156, 0.15)', border: 'rgba(26, 188, 156, 0.4)', text: '#1abc9c', icon: '🌬️' };  // Cool
      if (n < 13)  return { bg: 'rgba(46, 204, 113, 0.15)', border: 'rgba(46, 204, 113, 0.4)', text: '#2ecc71', icon: '🌱' };  // Mild
      if (n < 16)  return { bg: 'rgba(241, 196, 15, 0.12)', border: 'rgba(241, 196, 15, 0.4)', text: '#f1c40f', icon: '⛅' };  // Warmish
      if (n < 20)  return { bg: 'rgba(230, 126, 34, 0.12)', border: 'rgba(230, 126, 34, 0.4)', text: '#e67e22', icon: '☀️' };  // Warm
      return { bg: 'rgba(231, 76, 60, 0.15)', border: 'rgba(231, 76, 60, 0.4)', text: '#ff7675', icon: '🔥' };                 // Hot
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

    const getGearIcon = (val, catKey) => {
      const v = (val || "").toLowerCase();
      const c = (catKey || "").toLowerCase();
      
      // More specific items first
      if (v.includes("windbreaker") || v.includes("wind jacket") || v.includes("windshirt")) return "🌬️";
      if (v.includes("sun hoodie") || v.includes("sunhoody") || v.includes("sun hoodie") || v.includes("sun shirt")) return "☀️";
      if (v.includes("rain jacket") || v.includes("raincoat") || v.includes("poncho") || v.includes("rain shell")) return "☔";
      if (v.includes("jacket") || v.includes("parka") || v.includes("coat") || v.includes("hoody") || v.includes("fleece") || v.includes("sweater")) return "🧥";
      if (v.includes("vest") || v.includes("gilet")) return "🦺";
      if (v.includes("gaiters")) return "👣";
      if (v.includes("pant") || v.includes("trousers") || v.includes("legging") || v.includes("tights")) return "👖";
      if (v.includes("short")) return "🩳";
      if (v.includes("shirt") || v.includes("tee") || v.includes("top") || v.includes("jersey") || v.includes("baselayer")) return "👕";
      if (v.includes("socks") || v.includes("sock")) return "🧦";
      if (v.includes("shoes") || v.includes("shoe") || v.includes("boots") || v.includes("boot") || v.includes("runners") || v.includes("footwear")) return "👟";
      if (v.includes("glove") || v.includes("gloves") || v.includes("mittens") || v.includes("mitts")) return "🧤";
      if (v.includes("hat") || v.includes("cap") || v.includes("beanie") || v.includes("balaclava") || v.includes("buff") || v.includes("bandana")) return "🧢";
      if (v.includes("glasses") || v.includes("sunglasses") || v.includes("shades") || v.includes("goggles")) return "🕶️";
      if (v.includes("umbrella")) return "🌂";
      if (v.includes("poles") || v.includes("trekking poles") || v.includes("sticks")) return "🦯";
      if (v.includes("watch") || v.includes("gps") || v.includes("garmin")) return "⌚";
      if (v.includes("camera") || v.includes("gopro")) return "📷";
      if (v.includes("map") || v.includes("compass")) return "🗺️";
      if (v.includes("tent") || v.includes("tarp") || v.includes("bivy") || v.includes("shelter")) return "⛺";
      if (v.includes("sleeping bag") || v.includes("quilt")) return "🛌";
      if (v.includes("pad") || v.includes("mattress")) return "💤";
      if (v.includes("backpack") || v.includes("pack") || v.includes("rucksack")) return "🎒";
      if (v.includes("bowl") || v.includes("spoon") || v.includes("pot") || v.includes("stove") || v.includes("cook") || v.includes("spork")) return "🍳";
      if (v.includes("headlamp") || v.includes("light") || v.includes("torch")) return "🔦";
      if (v.includes("powerbank") || v.includes("power bank") || v.includes("battery") || v.includes("charger")) return "🔋";
      if (v.includes("cable") || v.includes("wire")) return "🔌";
      if (v.includes("first aid") || v.includes("medical") || v.includes("meds") || v.includes("tweezers") || v.includes("repellent") || v.includes("sunscreen")) return "🩹";
      if (v.includes("bottle") || v.includes("flask") || v.includes("reservoir") || v.includes("bladder")) return "🥤";
      if (v.includes("filter") || v.includes("purifier") || v.includes("sawyer")) return "🧪";
      if (v.includes("dog") || v.includes("leash") || v.includes("harness") || v.includes("collar") || v.includes("pet")) return "🐕";
      if (v.includes("towel") || v.includes("toothbrush") || v.includes("toothpaste") || v.includes("soap") || v.includes("wipes")) return "🧼";

      // Fallbacks based on category key
      if (c.includes("socks")) return "🧦";
      if (c.includes("shoes")) return "👟";
      if (c.includes("gloves")) return "🧤";
      if (c.includes("bottom")) return "👖";
      if (c.includes("accessories")) return "🧣";
      if (c.includes("dog")) return "🐕";
      if (c.includes("shell")) return "🛡️";

      const isWorn = !['shell', 'extra', 'tent', 'pad', 'bag', 'quilt', 'static'].some(k => c.includes(k));
      return isWorn ? '👕' : '🎒';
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
      
      const typeIcon = getGearIcon(displayVal, catKey);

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
      const zebra = idx % 2 === 0 ? 'rgba(255,255,255,0.015)' : 'transparent';

      return `
        <tr class="logic-row ${isModified ? 'row-modified' : ''}" 
            id="logic-row-${r.key}"
            data-key="${r.key}"
            data-modified="${isModified}" 
            data-activity="${r.activity.toLowerCase()}"
            data-temp="${r.temp.toLowerCase()}"
            data-loadout="${r.loadout.toLowerCase()}"
            data-search="${(r.activity + ' ' + r.temp + ' ' + r.loadout + ' ' + r.active + ' ' + r.static + ' ' + r.shell + ' ' + r.bottom + ' ' + r.socks + ' ' + r.shoes + ' ' + r.gloves + ' ' + r.accessories + ' ' + r.dog).toLowerCase()}"
            style="background:${isModified ? `${logisticsColor}08` : zebra};">
          <td class="col-activity"><span class="act-icon">${actIcon}</span> <b style="color:#eee; font-size:12px;">${r.activity}</b></td>
          <td class="col-temp"><span class="badge-temp" style="background:${tStyles.bg}; border:1px solid ${tStyles.border}; color:${tStyles.text};">${tStyles.icon} ${r.temp}</span></td>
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
              <button class="btn-icon-sm" onclick="window.globalCopyLogicRule('${r.key}')" title="Copy Row Suggestions">📋</button>
              ${isModified ? `<button class="btn-reset-sm" onclick="window.globalResetLogicRule('${r.key}')">↩</button>` : ''}
            </div>
          </td>
        </tr>`;
    }).join('');

    return `
      <div class="glm-toolbar">
        <div class="glm-search-wrap">
          <span class="glm-search-icon">🔍</span>
          <input type="text" id="logic-search" placeholder="Search rules…" 
                 class="glm-search-input"
                 onkeyup="window.globalFilterLogicTable(this.value)">
        </div>
        <div class="glm-filter-group">
          <select class="glm-select-filter" id="filter-activity" onchange="window.globalFilterLogicTable()">
            <option value="">🏷️ All Activities</option>
            ${uniqueActivities.map(a => `<option value="${a.toLowerCase()}">${a}</option>`).join('')}
          </select>
          <select class="glm-select-filter" id="filter-temp" onchange="window.globalFilterLogicTable()">
            <option value="">🌡️ All Temperatures</option>
            ${uniqueTemps.map(t => `<option value="${t.toLowerCase()}">${t}</option>`).join('')}
          </select>
          <select class="glm-select-filter" id="filter-mode" onchange="window.globalFilterLogicTable()">
            <option value="">📦 All Modes</option>
            ${uniqueModes.map(m => `<option value="${m.toLowerCase()}">${m}</option>`).join('')}
          </select>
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
              <th class="col-activity">Activity</th>
              <th class="col-temp">Temp</th>
              <th class="col-active">Active Layer 🏃</th>
              <th class="col-static">Carry Layer ⛺</th>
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
          <tr id="logic-empty-state" style="display:none;"><td colspan="12" style="text-align:center; padding:30px; opacity:0.35; font-style:italic; font-size:12px;">No matching rules found.</td></tr>
        </table>
      </div>
      <style>
        /* ── GLM Toolbar ── */
        .glm-toolbar { display:flex; gap:10px; margin-bottom:12px; align-items:center; flex-wrap:wrap; }
        .glm-search-wrap { position:relative; flex:1; min-width:150px; }
        .glm-search-icon { position:absolute; left:10px; top:50%; transform:translateY(-50%); font-size:12px; opacity:0.4; }
        .glm-search-input { width:100%; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.1); color:#fff; padding:8px 10px 8px 30px; border-radius:8px; font-size:12px; outline:none; transition:border-color 0.2s; }
        .glm-search-input:focus { border-color:${baseColor}; }
        
        .glm-filter-group { display:flex; gap:6px; align-items:center; flex-wrap:wrap; }
        .glm-select-filter { background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.1); color:#fff; padding:8px 12px; border-radius:8px; font-size:11px; outline:none; cursor:pointer; font-weight:700; transition:border-color 0.2s, background 0.2s; }
        .glm-select-filter:hover { background:rgba(255,255,255,0.07); border-color:rgba(255,255,255,0.2); }
        .glm-select-filter:focus { border-color:${baseColor}; }
        .glm-select-filter option { background:#1a1a1a; color:#eee; }

        .glm-controls { display:flex; align-items:center; gap:12px; margin-left:auto; }
        .glm-toggle { display:flex; align-items:center; gap:5px; cursor:pointer; }
        .glm-toggle-label { font-size:10px; font-weight:800; text-transform:uppercase; letter-spacing:0.5px; opacity:0.55; }
        .glm-stats { font-size:10px; font-weight:700; opacity:0.6; white-space:nowrap; }
        .glm-stat-dot { margin:0 2px; }

        /* ── Table ── */
        .logic-manager-container { border:1px solid rgba(255,255,255,0.06); border-radius:10px; overflow-x:auto; -webkit-overflow-scrolling:touch; }
        .logic-table { width:100%; border-collapse:collapse; font-size:11px; table-layout:auto; }
        .logic-table thead tr { background:rgba(255,255,255,0.04); }
        .logic-table th { padding:8px; text-align:left; font-size:9px; color:${baseColor}; text-transform:uppercase; letter-spacing:0.8px; font-weight:900; border-bottom:1px solid rgba(255,255,255,0.08); white-space:nowrap; }
        .logic-table td { padding:6px 8px; border-bottom:1px solid rgba(255,255,255,0.025); vertical-align:middle; white-space:nowrap; }

        /* Column widths */
        .col-activity { min-width:90px; }
        .col-temp { min-width:80px; }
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

        /* ── Rows ── */
        .logic-row { transition:background 0.15s; }
        .logic-row:hover { background:rgba(255,255,255,0.035) !important; }
        .row-modified { position:relative; }
        .row-modified::after { content:''; position:absolute; left:0; top:0; bottom:0; width:2px; background:${logisticsColor}; }

        /* ── Badges ── */
        .act-icon { font-size:13px; vertical-align:middle; }
        .badge-temp { display:inline-block; padding:2px 6px; border-radius:5px; font-weight:800; font-family:monospace; font-size:10px; white-space:nowrap; }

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
        // Methods moved to parent Component_LogicTuner.html to guarantee browser execution when DOM is injected dynamically
      </script>
    `;
  }
};