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

      if (n < 0) return { bg: 'rgba(139, 92, 246, 0.15)', border: 'rgba(139, 92, 246, 0.4)', text: '#a29bfe', icon: '🥶' }; // Freezing
      if (n < 5) return { bg: 'rgba(52, 152, 219, 0.15)', border: 'rgba(52, 152, 219, 0.4)', text: '#5dade2', icon: '❄️' };  // Cold
      if (n < 9) return { bg: 'rgba(26, 188, 156, 0.15)', border: 'rgba(26, 188, 156, 0.4)', text: '#1abc9c', icon: '🌬️' };  // Cool
      if (n < 13) return { bg: 'rgba(46, 204, 113, 0.15)', border: 'rgba(46, 204, 113, 0.4)', text: '#2ecc71', icon: '🌱' };  // Mild
      if (n < 16) return { bg: 'rgba(241, 196, 15, 0.12)', border: 'rgba(241, 196, 15, 0.4)', text: '#f1c40f', icon: '⛅' };  // Warmish
      if (n < 20) return { bg: 'rgba(230, 126, 34, 0.12)', border: 'rgba(230, 126, 34, 0.4)', text: '#e67e22', icon: '☀️' };  // Warm
      return { bg: 'rgba(231, 76, 60, 0.15)', border: 'rgba(231, 76, 60, 0.4)', text: '#ff7675', icon: '🔥' };                 // Hot
    };

    const getActivityStyles = (activity) => {
      const a = activity.toLowerCase();
      if (a.includes('walk')) return { bg: 'rgba(52, 152, 219, 0.15)', border: 'rgba(52, 152, 219, 0.4)', text: '#5dade2', icon: '🚶' };
      if (a.includes('hik')) return { bg: 'rgba(46, 204, 113, 0.15)', border: 'rgba(46, 204, 113, 0.4)', text: '#2ecc71', icon: '🥾' };
      if (a.includes('run')) return { bg: 'rgba(231, 76, 60, 0.15)', border: 'rgba(231, 76, 60, 0.4)', text: '#ff7675', icon: '🏃' };
      if (a.includes('bike') || a.includes('cycl')) return { bg: 'rgba(241, 196, 15, 0.12)', border: 'rgba(241, 196, 15, 0.4)', text: '#f1c40f', icon: '🚴' };
      if (a.includes('trek')) return { bg: 'rgba(155, 89, 182, 0.15)', border: 'rgba(155, 89, 182, 0.4)', text: '#d284f6', icon: '🏔️' };
      if (a.includes('camp')) return { bg: 'rgba(230, 126, 34, 0.15)', border: 'rgba(230, 126, 34, 0.4)', text: '#e67e22', icon: '⛺' };
      if (a.includes('climb')) return { bg: 'rgba(127, 140, 141, 0.15)', border: 'rgba(127, 140, 141, 0.4)', text: '#bdc3c7', icon: '🧗' };
      return { bg: 'rgba(255, 255, 255, 0.05)', border: 'rgba(255, 255, 255, 0.15)', text: '#eee', icon: '🌲' };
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

      const tokens = displayVal.split(/(?:\s*\+\s*|\s*,\s*|\s+or\s+)/).filter(Boolean);
      const parts = tokens.map(t => {
        const icon = getGearIcon(t, catKey);
        return `<span style="text-decoration:underline; text-decoration-color:rgba(255,255,255,0.2); text-decoration-style:dashed;">${icon} ${t.trim()}</span>`;
      }).join('<br>');
      
      return isModified
        ? `<div class="tuneable-gear" onclick="window.globalEditLogicRule('${r.key}', '${overrideKey}')" style="display:flex; flex-direction:column; gap:0; cursor:pointer;" title="Click to tune layer">` +
          `<span style="text-decoration:line-through; opacity:0.35; font-size:9px; line-height:1.2;">${defaultVal}</span>` +
          `<span style="color:${logisticsColor}; font-weight:${TYPOGRAPHY.FONT_WEIGHTS.BOLD}; font-size:11px; line-height:1.3;">${parts}</span>` +
          `</div>`
        : `<div class="tuneable-gear" onclick="window.globalEditLogicRule('${r.key}', '${overrideKey}')" style="cursor:pointer;" title="Click to tune layer">` +
          `<span style="opacity:0.7; font-weight:${TYPOGRAPHY.FONT_WEIGHTS.MEDIUM}; font-size:11px;">${parts}</span>` +
          `</div>`;
    };

    const rows = rules.map((r, idx) => {
      const isModified = !!r.override;
      const tStyles = getTempStyles(r.temp);
      const actStyles = getActivityStyles(r.activity);
      const emojiRegex = /[\u2700-\u27BF]|[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDD10-\uDDFF]/g;
      const cleanActivity = r.activity.replace(emojiRegex, '').trim();

      let rowBg = 'transparent';
      const a = r.activity.toLowerCase();
      if (a.includes('walk')) rowBg = 'rgba(52, 152, 219, 0.03)';
      else if (a.includes('hik')) rowBg = 'rgba(46, 204, 113, 0.03)';
      else if (a.includes('run')) rowBg = 'rgba(231, 76, 60, 0.03)';
      else if (a.includes('bike') || a.includes('cycl')) rowBg = 'rgba(241, 196, 15, 0.02)';
      else if (a.includes('trek')) rowBg = 'rgba(155, 89, 182, 0.03)';
      else if (a.includes('camp')) rowBg = 'rgba(230, 126, 34, 0.025)';
      else if (a.includes('climb')) rowBg = 'rgba(127, 140, 141, 0.025)';
      else rowBg = idx % 2 === 0 ? 'rgba(255,255,255,0.015)' : 'transparent';

      if (isModified) {
        rowBg = 'rgba(52, 152, 219, 0.09)'; // Highlight modified rows a bit more strongly
      }

      return `
        <tr class="logic-row ${isModified ? 'row-modified' : ''}" 
            id="logic-row-${r.key}"
            data-key="${r.key}"
            data-modified="${isModified}" 
            data-activity="${r.activity.toLowerCase()}"
            data-temp="${r.temp.toLowerCase()}"
            data-loadout="${r.loadout.toLowerCase()}"
            data-search="${(r.activity + ' ' + r.temp + ' ' + r.loadout + ' ' + r.active + ' ' + r.static + ' ' + r.shell + ' ' + r.bottom + ' ' + r.socks + ' ' + r.shoes + ' ' + r.gloves + ' ' + r.accessories + ' ' + r.dog).toLowerCase()}"
            style="background:${rowBg};">
          <td class="col-activity"><span class="badge-activity" style="background:${actStyles.bg}; border:1px solid ${actStyles.border}; color:${actStyles.text};">${actStyles.icon} ${cleanActivity}</span></td>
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
      <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap" rel="stylesheet"><div class="glm-toolbar">
        <!-- Top Row: Search and Stats -->
        <div class="glm-toolbar-row glm-top-row">
          <div class="glm-search-wrap">
            <span class="glm-search-icon">🔍</span>
            <input type="text" id="logic-search" placeholder="Search rules…" 
                   class="glm-search-input"
                   onkeyup="window.globalFilterLogicTable(this.value)">
          </div>
          <div class="glm-stats-wrap">
            <span class="glm-stat-total">${rules.length} rules</span>
            <span class="glm-stat-dot">·</span>
            <span class="glm-stat-custom" style="color:${strategyColor}">${modifiedCount} custom</span><div id="glm-loading-spinner" class="spinner hidden" title="Loading rules…"></div>
          </div>
        </div>
        
        <!-- Bottom Row: Filters and Toggle -->
        <div class="glm-toolbar-row glm-bottom-row">
          <div class="glm-filter-group">
            <select class="glm-select-filter" id="filter-activity" title="Filter by activity" onchange="window.globalFilterLogicTable()">
              <option value="">🏷️ All Activities</option>
              ${uniqueActivities.map(a => `<option value="${a.toLowerCase()}">${a}</option>`).join('')}
            </select>
            <select class="glm-select-filter" id="filter-temp" title="Filter by temperature" onchange="window.globalFilterLogicTable()">
              <option value="">🌡️ All Temperatures</option>
              ${uniqueTemps.map(t => `<option value="${t.toLowerCase()}">${t}</option>`).join('')}
            </select>
            <select class="glm-select-filter" id="filter-mode" title="Filter by mode" onchange="window.globalFilterLogicTable()">
              <option value="">📦 All Modes</option>
              ${uniqueModes.map(m => `<option value="${m.toLowerCase()}">${m}</option>`).join('')}
            </select>
            
            <div class="glm-divider-vertical"></div>
            
            <input type="checkbox" id="modified-only-toggle" style="display:none;" onchange="window.globalFilterLogicTable(document.getElementById('logic-search').value)">
            <button type="button" class="glm-filter-btn" id="modified-toggle-btn" onclick="window.globalToggleModifiedFilter()" title="Show only rules with custom overrides">
              🛠️ Overrides Only
            </button>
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
:root {
  --control-height: 36px;
  --font-family: 'Inter', sans-serif;
  --color-primary: ${baseColor};
  --color-secondary: ${strategyColor};
  --color-accent: ${logisticsColor};
}
        /* ── GLM Toolbar ── */
        .glm-toolbar {
          display: flex;
          flex-direction: column;
          gap: 12px;
          margin-bottom: 16px;
          background: rgba(255, 255, 255, 0.02);
          border: 1px solid rgba(255, 255, 255, 0.05);
          border-radius: 12px;
          padding: 12px;
        }
        .glm-toolbar-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          width: 100%;
        }
        .glm-top-row {
          border-bottom: 1px solid rgba(255, 255, 255, 0.04);
          padding-bottom: 10px;
        }
        .glm-bottom-row {
          flex-wrap: wrap;
        }
        .glm-search-wrap {
          position: relative;
          flex: 1;
        }
        .glm-search-icon {
          position: absolute;
          left: 12px;
          top: 50%;
          transform: translateY(-50%);
          font-size: 14px;
          opacity: 0.5;
        }
        .glm-search-input {
          width: 100%;
          height: 38px;
          background: rgba(0, 0, 0, 0.2);
          border: 1px solid rgba(255, 255, 255, 0.1);
          color: #fff;
          padding: 8px 12px 8px 36px;
          border-radius: 8px;
          font-size: 13px;
          outline: none;
          transition: border-color 0.2s, box-shadow 0.2s;
        }
        .glm-search-input:focus {
          border-color: ${baseColor};
          box-shadow: 0 0 0 2px ${baseColor}20;
          background: rgba(0, 0, 0, 0.3);
        }
        .glm-stats-wrap {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 11px;
          font-weight: 700;
          opacity: 0.8;
          background: rgba(255, 255, 255, 0.03);
          padding: 6px 12px;
          border-radius: 20px;
          border: 1px solid rgba(255, 255, 255, 0.05);
          white-space: nowrap;
        }
        .glm-stat-dot {
          opacity: 0.4;
        }
        .glm-filter-group {
  display: flex;
  gap: 8px;
  align-items: center !important;
  flex-wrap: nowrap;
}
.glm-filter-group > * {
  height: var(--control-height);
  display: flex;
  align-items: center;
}
        .glm-select-filter {
  display: flex !important;
  align-items: center !important;
  justify-content: space-between;
  width: auto !important;
  min-width: 140px;
  height: var(--control-height) !important;
  box-sizing: border-box !important;
  background: rgba(0, 0, 0, 0.15);
  border: 1px solid rgba(255, 255, 255, 0.08);
  color: #eee;
  padding: 0 30px 0 12px !important;
  border-radius: 8px;
  font-size: 12px;
  outline: none;
  cursor: pointer;
  font-weight: 600;
  transition: all 0.2s;
  font-family: var(--font-family);
}
        .glm-select-filter:hover {
          background: rgba(255, 255, 255, 0.05);
          border-color: rgba(255, 255, 255, 0.2);
        }
        .glm-select-filter:focus {
          border-color: ${baseColor};
          box-shadow: 0 0 0 2px ${baseColor}20;
        }
        .glm-select-filter option {
          background: #1e1e1e;
          color: #eee;
        }
        .glm-divider-vertical {
          width: 1px;
          height: 20px;
          background: rgba(255, 255, 255, 0.08);
          margin: 0 4px;
          align-self: center;
        }
        .glm-filter-btn {
  height: var(--control-height) !important;
  line-height: normal !important;
  box-sizing: border-box !important;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.08);
  color: #bbb;
  padding: 0 14px !important;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  display: flex !important;
  align-items: center !important;
  justify-content: center !important;
  gap: 6px;
  transition: all 0.2s;
  outline: none;
  font-family: var(--font-family);
}
        .glm-filter-btn:hover {
  background: rgba(255, 255, 255, 0.08);
  color: #fff;
  border-color: rgba(255, 255, 255, 0.2);
}
.glm-filter-btn:focus,
.glm-select-filter:focus {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
  border-color: var(--color-primary);
  background: rgba(255,255,255,0.10);
}
        .glm-filter-btn.active {
  background: rgba(230, 126, 34, 0.15); /* Match strategyColor (orange) */
  color: #ff9f43;
  border-color: rgba(230, 126, 34, 0.4);
  box-shadow: 0 0 8px rgba(230, 126, 34, 0.15);
}

/* Loading spinner */
#glm-loading-spinner {
  border: 2px solid rgba(255,255,255,0.2);
  border-top: 2px solid var(--color-primary);
  border-radius: 50%;
  width: 16px;
  height: 16px;
  animation: spin 0.8s linear infinite;
  margin-left: 8px;
}
.hidden { display: none; }
@keyframes spin { to { transform: rotate(360deg); } }

/* Empty state visibility when no rows */
.no-results #logic-empty-state { display: table-row !important; }

        /* ── Table ── */
.logic-manager-container { background: rgba(255,255,255,0.08); backdrop-filter: blur(8px); border:1px solid rgba(255,255,255,0.06); border-radius:12px; overflow-x:auto; -webkit-overflow-scrolling:touch; padding:12px; }
        .logic-table { width:100%; border-collapse:collapse; font-size:11px; table-layout:auto; }
        .logic-table thead tr { background:rgba(255,255,255,0.04); }
        .logic-table th { padding:8px; text-align:left; font-size:9px; color:${baseColor}; text-transform:uppercase; letter-spacing:0.8px; font-weight:900; border-bottom:1px solid rgba(255,255,255,0.08); white-space:nowrap; }
  height: var(--control-height);
  display: flex;
  align-items: center;
  justify-content: center;
}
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
        .badge-activity { display:inline-block; padding:2px 6px; border-radius:5px; font-weight:800; font-family:inherit; font-size:10px; white-space:nowrap; }
        .badge-temp { display:inline-block; padding:2px 6px; border-radius:5px; font-weight:800; font-family:monospace; font-size:10px; white-space:nowrap; }

        /* ── Action buttons ── */
        .action-group { display:flex; gap:3px; justify-content:flex-end; align-items:center; height:auto; }
.btn-icon-sm { background:none; border:none; cursor:pointer; font-size:13px; padding:2px; border-radius:4px; transition:transform 0.15s; line-height:1; height:auto; }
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
  // Toast utility
  function showToast(message, duration = 2000) {
    const toast = document.createElement('div');
    toast.textContent = message;
    toast.style.position = 'fixed';
    toast.style.bottom = '20px';
    toast.style.right = '20px';
    toast.style.background = 'rgba(0,0,0,0.7)';
    toast.style.color = '#fff';
    toast.style.padding = '8px 12px';
    toast.style.borderRadius = '6px';
    toast.style.zIndex = 9999;
    toast.style.fontFamily = 'var(--font-family)';
    document.body.appendChild(toast);
    setTimeout(() => { toast.remove(); }, duration);
  }

  // Override copy button to show feedback
  const originalCopy = window.globalCopyLogicRule;
  window.globalCopyLogicRule = function(key) {
    if (typeof originalCopy === 'function') { originalCopy(key); }
    showToast('Rule copied to clipboard');
  };

  // Show loading spinner during initial render (will be hidden later by code)
  const spinner = document.getElementById('glm-loading-spinner');
  if (spinner) { spinner.classList.remove('hidden'); }
</script>
    `;
  }
};