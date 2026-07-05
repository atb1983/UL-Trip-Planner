/**
 * GearLogicManagerComponent: Encapsulates the UI logic for rendering the Gear Logic Manager table.
 */
const GearLogicManagerComponent = {
  /**
   * Renders the Gear Logic Manager table for the Settings UI.
   * @param {Array<Object>} rules - An array of gear logic rules.
   * @returns {string} HTML string for the gear logic manager.
   */
  render(rules, sleepRules = [], dogComing = false) {

    if (rules.length === 0 && sleepRules.length === 0) {
      return `
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap" rel="stylesheet">
        <div class="glm-onboarding-overlay" 
          style="display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 450px; padding: 40px 20px; text-align: center; background: radial-gradient(circle, rgba(30,37,62,0.6) 0%, rgba(15,18,30,0.8) 100%); border-radius: 16px; border: 1px solid rgba(255,255,255,0.06); box-shadow: 0 20px 40px rgba(0,0,0,0.5); font-family: 'Inter', sans-serif; margin: 20px; box-sizing: border-box;"
          ondragover="event.preventDefault(); this.style.borderColor='#2ecc71'; this.style.background='radial-gradient(circle, rgba(46,204,113,0.1) 0%, rgba(15,18,30,0.9) 100%)';" 
          ondragleave="this.style.borderColor='rgba(255,255,255,0.06)'; this.style.background='radial-gradient(circle, rgba(30,37,62,0.6) 0%, rgba(15,18,30,0.8) 100%)';" 
          ondrop="event.preventDefault(); this.style.borderColor='rgba(255,255,255,0.06)'; this.style.background='radial-gradient(circle, rgba(30,37,62,0.6) 0%, rgba(15,18,30,0.8) 100%)'; if (event.dataTransfer.files[0]) { window.globalProcessOnboardingFile(event.dataTransfer.files[0], 'clothing'); }">
          
          <div style="font-size: 56px; margin-bottom: 24px; filter: drop-shadow(0 0 10px rgba(52, 152, 219, 0.4)); animation: float 3s ease-in-out infinite;">🤖</div>
          <h2 style="font-size: 20px; font-weight: 700; color: #fff; margin: 0 0 12px 0; letter-spacing: 0.5px;">Item Pack Optimiser </h2>
          <p style="font-size: 13px; color: rgba(255,255,255,0.6); max-width: 420px; line-height: 1.6; margin: 0 0 30px 0;">
            Drag and drop your CSV rules file here, or choose one of the options below to configure recommendation rules.
          </p>
          <div style="display: flex; flex-direction: column; gap: 12px; width: 100%; max-width: 280px;">
            <button onclick="window.globalImportDefaultRules('all')" style="background: #2ecc71; color: white; border: none; padding: 12px 24px; border-radius: 8px; font-weight: bold; cursor: pointer; font-size: 13px; display: flex; align-items: center; justify-content: center; gap: 8px; box-shadow: 0 4px 15px rgba(46,204,113,0.3); transition: all 0.2s;" onmouseover="this.style.transform='translateY(-2px)'" onmouseout="this.style.transform='none'">
              📥 Import Default Rules
            </button>
            <button onclick="const inp=document.createElement('input'); inp.type='file'; inp.accept='.csv'; inp.onchange=(e)=>{const f=e.target.files[0]; if(f) window.globalProcessOnboardingFile(f,'clothing');}; inp.click();" style="background: rgba(52, 152, 219, 0.15); border: 1px solid rgba(52,152,219,0.3); color: #5dade2; padding: 10px 24px; border-radius: 8px; font-weight: bold; cursor: pointer; font-size: 13px; display: flex; align-items: center; justify-content: center; gap: 8px; transition: all 0.2s;" onmouseover="this.style.transform='translateY(-2px)'" onmouseout="this.style.transform='none'">
              📁 Import from CSV
            </button>
            <button onclick="window.globalAddNewLogicRulePrompt('clothing')" style="background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); color: #fff; padding: 10px 24px; border-radius: 8px; font-weight: bold; cursor: pointer; font-size: 13px; display: flex; align-items: center; justify-content: center; gap: 8px; transition: all 0.2s;" onmouseover="this.style.transform='translateY(-2px)'" onmouseout="this.style.transform='none'">
              ➕ Create Custom Rule
            </button>
          </div>
          <style>
            @keyframes float {
              0% { transform: translateY(0px); }
              50% { transform: translateY(-10px); }
              100% { transform: translateY(0px); }
            }
            .glm-onboarding-overlay button:hover {
              filter: brightness(1.1);
            }
          </style>
          <div id="glm-loading-spinner" class="spinner hidden" style="margin-top:20px;"></div>
        </div>
      `;
    }


    const selectHeaderClothing = `
                <th class="col-select" style="width: 30px; text-align: center; vertical-align: middle;">
                  <input type="checkbox" class="glm-select-all-checkbox" data-section="clothing" onchange="window.globalToggleSelectAllRows('clothing', this.checked)">
                </th>
    `;
    const selectHeaderSleep = `
                <th class="col-select" style="width: 30px; text-align: center; vertical-align: middle;">
                  <input type="checkbox" class="glm-select-all-checkbox" data-section="sleep" onchange="window.globalToggleSelectAllRows('sleep', this.checked)">
                </th>
    `;

    const baseColor = APP_CONSTANTS.GEAR_CATEGORIES['base'].color;
    const logisticsColor = APP_CONSTANTS.GEAR_CATEGORIES['logistics'].color;
    const safetyColor = APP_CONSTANTS.GEAR_CATEGORIES['safety'].color;
    const modifiedCount = rules.filter(r => !!r.override).length + sleepRules.filter(r => !!r.override).length;
    const strategyColor = APP_CONSTANTS.GEAR_CATEGORIES['strategy'].color;
    const thermalColor = APP_CONSTANTS.GEAR_CATEGORIES['thermal'].color;
    const envColor = APP_CONSTANTS.GEAR_CATEGORIES['environment'].color;

    function normalizeTempLabel(lbl) {
      if (!lbl) return '';
      return lbl.toString()
        .toLowerCase()
        .replace(/°c|°|º|c/g, '')
        .replace(/–|-/g, '_')
        .replace(/\s+/g, '')
        .trim();
    }

    function getTempValueFromLabel(label) {
      const normLabel = normalizeTempLabel(label);
      const match = UNIFIED_TEMP_RANGES.find(tr => {
        if (normLabel.includes('any')) return tr.val === 'any';
        if (normLabel.includes('>18') || normLabel.includes('gt18')) return tr.val === 'gt18';
        if (normLabel.includes('<0') || normLabel.includes('lt0')) return tr.val === 'lt0';
        return normalizeTempLabel(tr.label) === normLabel;
      });
      return match ? match.val : 'any';
    }

    function getTempIconFromLabel(label) {
      const normLabel = normalizeTempLabel(label);
      const match = UNIFIED_TEMP_RANGES.find(tr => {
        if (normLabel.includes('any')) return tr.val === 'any';
        if (normLabel.includes('>18') || normLabel.includes('gt18')) return tr.val === 'gt18';
        if (normLabel.includes('<0') || normLabel.includes('lt0')) return tr.val === 'lt0';
        return normalizeTempLabel(tr.label) === normLabel;
      });
      return match ? match.i : '🌡️';
    }

    const getStylesForTemp = (temp) => {
      const val = getTempValueFromLabel(temp);
      const styles = getTempStyles(val);
      styles.icon = getTempIconFromLabel(temp);
      return styles;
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

    const getUniqueItemsForCol = (key, overrideKey = key) => {
      const items = new Set();
      rules.forEach(r => {
        const val = r[key] || '';
        const overriddenVal = r.override && r.override[overrideKey] ? r.override[overrideKey] : null;
        const activeVal = (overriddenVal || val).replace(/<[^>]*>?/gm, '').trim();
        if (activeVal && activeVal !== "-") {
          activeVal.split(/(?:\s*\+\s*|\s*,\s*|\s+or\s+)/).forEach(token => {
            const trimmed = token.trim();
            if (trimmed) items.add(trimmed);
          });
        }
      });
      return [...items].sort();
    };

    const uniqueActivities = [...new Set(rules.map(r => r.activity))].sort();
    const uniqueTemps = [...new Set(rules.map(r => r.temp))].sort();
    const uniqueModes = [...new Set(rules.map(r => r.loadout))].sort();

    const uniqueActiveItems = getUniqueItemsForCol('active');
    const uniqueStaticItems = getUniqueItemsForCol('static');
    const uniqueShellItems = getUniqueItemsForCol('shell');
    const uniqueBottomItems = getUniqueItemsForCol('bottom');
    const uniqueSocksItems = getUniqueItemsForCol('socks');
    const uniqueShoesItems = getUniqueItemsForCol('shoes');
    const uniqueGlovesItems = getUniqueItemsForCol('gloves');
    const uniqueAccItems = getUniqueItemsForCol('accessories');
    const uniqueDogItems = getUniqueItemsForCol('dog', 'dogActive');

    // Compile unique lists for Sleep Rules
    const uniqueSleepModes = [...new Set(sleepRules.map(r => r.loadout))].sort();
    const uniqueSleepTemps = [...new Set(sleepRules.map(r => r.temp))].sort();

    const getUniqueItemsForSleepCol = (key) => {
      const items = new Set();
      sleepRules.forEach(r => {
        const val = r[key] || '';
        const overriddenVal = r.override && r.override[key] ? r.override[key] : null;
        const activeVal = (overriddenVal || val).replace(/<[^>]*>?/gm, '').trim();
        if (activeVal && activeVal !== "-") {
          activeVal.split(/(?:\s*\+\s*|\s*,\s*|\s+or\s+)/).forEach(token => {
            const trimmed = token.trim();
            if (trimmed) items.add(trimmed);
          });
        }
      });
      return [...items].sort();
    };

    const uniquePads = getUniqueItemsForSleepCol('pad');
    const uniqueTents = getUniqueItemsForSleepCol('tent');
    const uniqueBags = getUniqueItemsForSleepCol('bag');
    const uniqueBases = getUniqueItemsForSleepCol('base');
    const uniqueSleepAccs = getUniqueItemsForSleepCol('accessories');
    const uniqueSleepDogs = getUniqueItemsForSleepCol('dog');

    const renderCell = (r, catKey, overrideKey, isSleep = false) => {
      if (!overrideKey) overrideKey = catKey;
      const defaultVal = (r[catKey] || "-").replace(/<[^>]*>?/gm, '').trim();
      const overriddenVal = r.override && r.override[overrideKey] ? r.override[overrideKey].replace(/<[^>]*>?/gm, '').trim() : null;
      const isModified = !!overriddenVal && overriddenVal !== defaultVal;
      const activeVal = overriddenVal || defaultVal;
      const displayVal = activeVal || "-";

      const tokens = displayVal.split(/(?:\s*\+\s*|\s*,\s*|\s+or\s+)/).filter(Boolean);
      let parts = tokens.map(t => {
        const icon = getGearIcon(t, catKey);
        const name = t.trim();
        if (name === '-') return '';
        return `<span class="tuneable-gear-item" onclick="window.globalOpenSwapDialog('${r.key}', '${overrideKey}', '${name.replace(/'/g, "\\'")}', ${JSON.stringify(r).replace(/"/g, '&quot;')}, '${isSleep ? 'sleep' : 'clothing'}', event)" style="text-decoration:underline; text-decoration-color:#3498db; cursor:pointer; display:inline-block;" title="Click to swap item">` +
          `${icon} ${name}` +
          `<span class="gear-action-icons">` +
          `<span class="gear-delete-btn" onclick="window.globalDeleteGearItemFromRule('${r.key}', '${overrideKey}', '${name.replace(/'/g, "\\'")}', event)" title="Remove item">&times;</span>` +
          `</span>` +
          `</span>`;
      }).filter(Boolean).join('<br>');

      if (!parts) {
        parts = `<span class="tuneable-gear-item" onclick="window.globalOpenSwapDialog('${r.key}', '${overrideKey}', '-', ${JSON.stringify(r).replace(/"/g, '&quot;')}, '${isSleep ? 'sleep' : 'clothing'}', event)" style="text-decoration:underline; text-decoration-color:#3498db; cursor:pointer; display:inline-block;" title="Click to swap item">-</span>`;
      }

      const plusBtn = `<span class="gear-add-item-btn" onclick="window.globalAddGearItemToCellPrompt('${r.key}', '${overrideKey}', ${isSleep}, event)" title="Add item to this cell" style="cursor:pointer; color:#2ecc71; font-weight:bold; flex-shrink:0;">➕</span>`;

      return `<div class="cell-gear-wrap" data-default-val="${defaultVal.replace(/"/g, '&quot;')}" style="display:flex; justify-content:space-between; align-items:center; width:100%; gap:6px;">` +
        `<span style="opacity:${isModified ? '1' : '0.7'}; font-weight:${TYPOGRAPHY.FONT_WEIGHTS.MEDIUM}; font-size:var(--table-font-size, 13px);${isModified ? ' color:' + logisticsColor + ';' : ''}">${parts}</span>` +
        `${plusBtn}` +
        `</div>`;
    };

    const sortedRules = [...rules].sort((a, b) => {
      // 1. Extract temperature values
      let tempValA = parseFloat(getTempValueFromLabel(a.temp));
      let tempValB = parseFloat(getTempValueFromLabel(b.temp));
      
      // If the label itself is literally "<0º", you might want to explicitly map it to 0 or -1
      if (a.temp === '<0º') tempValA = -1;
      if (b.temp === '<0º') tempValB = -1;
    
      // Treat actual missing/corrupt data as the absolute lowest fallback
      const tA = isNaN(tempValA) ? -999 : tempValA;
      const tB = isNaN(tempValB) ? -999 : tempValB;
      
      if (tA !== tB) {
        return tB - tA; // Descending order (Highest -> Lowest)
      }

      // 2. Sort by activity group as secondary
      const actA = (a.activity || '').toLowerCase();
      const actB = (b.activity || '').toLowerCase();
      return actA.localeCompare(actB);
    });

    const renderSingleRow = (r, idx, isSleep, isGroupEnd = false) => {
      const isModified = !!r.override;
      const tStyles = getStylesForTemp(r.temp);

      let rowBg = '#0b1021';
      if (isSleep) {
        rowBg = idx % 2 === 0 ? '#111526' : '#0b1021';
      } else {
        const a = r.activity.toLowerCase();
        if (a.includes('walk')) rowBg = '#0c1626';
        else if (a.includes('hik')) rowBg = '#091c14';
        else if (a.includes('run')) rowBg = '#220f12';
        else if (a.includes('bike') || a.includes('cycl')) rowBg = '#1c160c';
        else if (a.includes('trek')) rowBg = '#140c1d';
        else if (a.includes('camp')) rowBg = '#1f1309';
        else if (a.includes('climb')) rowBg = '#15171a';
        else rowBg = idx % 2 === 0 ? '#111526' : '#0b1021';
      }



      const selectCell = `
        <td class="col-select" style="width: 30px; text-align: center; vertical-align: middle;">
          <input type="checkbox" class="glm-row-checkbox" data-key="${r.key}" data-section="${isSleep ? 'sleep' : 'clothing'}" onclick="event.stopPropagation();" onchange="window.globalUpdateSelectAllState()">
        </td>
      `;

      if (isSleep) {
        const cleanLoadout = r.loadout.toUpperCase();
        const loadoutStyles = r.loadout === 'ultralight'
          ? { bg: 'rgba(230, 126, 34, 0.15)', border: 'rgba(230, 126, 34, 0.4)', text: '#e67e22', icon: '⚡' }
          : { bg: 'rgba(52, 152, 219, 0.15)', border: 'rgba(52, 152, 219, 0.4)', text: '#5dade2', icon: '🛋️' };

        return `
          <tr class="logic-row ${isGroupEnd ? 'group-end' : ''}" 
              id="sleep-logic-row-${r.key}"
              data-key="${r.key}"
              data-modified="${isModified}" 
              data-temp="${r.temp.toLowerCase()}"
              data-loadout="${r.loadout.toLowerCase()}"
              data-search="${(r.loadout + ' ' + r.temp + ' ' + r.pad + ' ' + r.tent + ' ' + r.bag + ' ' + r.base + ' ' + r.accessories + ' ' + r.dog).toLowerCase()}"
              style="background:${rowBg};"
              onclick="if (!event.target.closest('button, input, span.tuneable-gear-item, span.gear-add-item-btn, span.gear-reset-btn, span.gear-delete-btn')) { const cb = this.querySelector('.glm-row-checkbox'); if (cb) { cb.checked = !cb.checked; window.globalUpdateSelectAllState(); } }">
            ${selectCell}
            <td class="col-preview" style="text-align: center; vertical-align: middle;">
              <button class="btn-preview-row" onclick="window.globalShowRowPreview('${r.key}', true, event)" title="Preview sleep system" style="background: rgba(155, 89, 182, 0.15); border: 1px solid rgba(155, 89, 182, 0.4); color: #d284f6; padding: 0px; border-radius: 50%; cursor: pointer; font-size: 11px; font-weight: 700; width: 24px; height: 24px; display: inline-flex; align-items: center; justify-content: center; vertical-align: middle;">👁️</button>
            </td>
            <td class="col-sleep-mode">
              <div style="display:flex; flex-direction:column; gap:4px; align-items:flex-start;">
                <span class="badge-activity" style="background:${loadoutStyles.bg}; border:1px solid ${loadoutStyles.border}; color:${loadoutStyles.text};">${loadoutStyles.icon} ${cleanLoadout}</span>
              </div>
            </td>
            <td class="col-sleep-temp"><span class="badge-temp" style="background:${tStyles.bg}; border:1px solid ${tStyles.border}; color:${tStyles.text};">${tStyles.icon} ${r.temp}</span></td>
            <td class="col-pad">${renderCell(r, 'pad', null, true)}</td>
            <td class="col-tent">${renderCell(r, 'tent', null, true)}</td>
            <td class="col-bag">${renderCell(r, 'bag', null, true)}</td>
            <td class="col-base">${renderCell(r, 'base', null, true)}</td>
            <td class="col-sleep-acc">${renderCell(r, 'accessories', null, true)}</td>
            <td class="col-sleep-dog">${renderCell(r, 'dog', null, true)}</td>
          </tr>`;
      } else {
        const actStyles = getActivityStyles(r.activity);
        const emojiRegex = /[\u2700-\u27BF]|[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDD10-\uDDFF]/g;
        const cleanActivity = r.activity.replace(emojiRegex, '').trim();

        return `
          <tr class="logic-row ${isGroupEnd ? 'group-end' : ''}" 
              id="logic-row-${r.key}"
              data-key="${r.key}"
              data-modified="${isModified}" 
              data-activity="${r.activity.toLowerCase()}"
              data-temp="${r.temp.toLowerCase()}"
              data-loadout="${r.loadout.toLowerCase()}"
              data-search="${(r.activity + ' ' + r.temp + ' ' + r.loadout + ' ' + r.active + ' ' + r.static + ' ' + r.shell + ' ' + r.bottom + ' ' + r.socks + ' ' + r.shoes + ' ' + r.gloves + ' ' + r.accessories + ' ' + r.dog).toLowerCase()}"
              style="background:${rowBg};"
              onclick="if (!event.target.closest('button, input, span.tuneable-gear-item, span.gear-add-item-btn, span.gear-reset-btn, span.gear-delete-btn')) { const cb = this.querySelector('.glm-row-checkbox'); if (cb) { cb.checked = !cb.checked; window.globalUpdateSelectAllState(); } }">
            ${selectCell}
            <td class="col-preview" style="text-align: center; vertical-align: middle;">
              <button class="btn-preview-row" onclick="window.globalShowRowPreview('${r.key}', false, event)" title="Preview clothing layout" style="background: rgba(52, 152, 219, 0.15); border: 1px solid rgba(52, 152, 219, 0.4); color: #5dade2; padding: 0px; border-radius: 50%; cursor: pointer; font-size: 11px; font-weight: 700; width: 24px; height: 24px; display: inline-flex; align-items: center; justify-content: center; vertical-align: middle;">👁️</button>
            </td>
            <td class="col-activity">
              <div style="display:flex; flex-direction:column; gap:4px; align-items:flex-start;">
                <span class="badge-activity" style="background:${actStyles.bg}; border:1px solid ${actStyles.border}; color:${actStyles.text};">${actStyles.icon} ${cleanActivity}</span>
              </div>
            </td>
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
          </tr>`;
      }
    };

    const rows = sortedRules.map((r, idx) => {
      const isGroupEnd = (idx === sortedRules.length - 1) || (sortedRules[idx + 1].activity !== r.activity);
      return renderSingleRow(r, idx, false, isGroupEnd);
    }).join('');

    const clothingRowsHtml = sortedRules.length === 0 ? `
      <tr>
        <td colspan="14" style="text-align: center; padding: 40px 20px; background: rgba(255,255,255,0.02);">
          <div style="font-size: 32px; margin-bottom: 12px;">🏃</div>
          <div style="font-size: 14px; font-weight: bold; color: #fff; margin-bottom: 8px;">No recommendation rules defined.</div>
          <div style="font-size: 12px; color: #aaa; margin-bottom: 20px;">Get started by importing default rules or creating a custom recommendation rule.</div>
          <div style="display: inline-flex; justify-content: center; gap: 10px; flex-wrap: wrap;">
            <button onclick="window.globalImportDefaultRules('clothing')" style="background: #2ecc71; color: white; border: none; padding: 8px 16px; border-radius: 6px; font-weight: bold; cursor: pointer;">📥 Import Default Rules</button>
            <button onclick="window.globalTriggerCSVRuleImport('clothing')" style="background: #3498db; color: white; border: none; padding: 8px 16px; border-radius: 6px; font-weight: bold; cursor: pointer;">📁 Import from CSV</button>
          </div>
        </td>
      </tr>
    ` : rows;

    const sleepRows = sleepRules.map((r, idx) => {
      const isGroupEnd = (idx === sleepRules.length - 1) || (sleepRules[idx + 1].loadout !== r.loadout);
      return renderSingleRow(r, idx, true, isGroupEnd);
    }).join('');

    const sleepRowsHtml = sleepRules.length === 0 ? `
      <tr>
        <td colspan="11" style="text-align: center; padding: 40px 20px; background: rgba(255,255,255,0.02);">
          <div style="font-size: 32px; margin-bottom: 12px;">🛌</div>
          <div style="font-size: 14px; font-weight: bold; color: #fff; margin-bottom: 8px;">No sleep system rules defined.</div>
          <div style="font-size: 12px; color: #aaa; margin-bottom: 20px;">Get started by importing default rules or creating a custom sleep system rule.</div>
          <div style="display: inline-flex; justify-content: center; gap: 10px; flex-wrap: wrap;">
            <button onclick="window.globalImportDefaultRules('sleep')" style="background: #2ecc71; color: white; border: none; padding: 8px 16px; border-radius: 6px; font-weight: bold; cursor: pointer;">📥 Import Default Rules</button>
            <button onclick="window.globalTriggerCSVRuleImport('sleep')" style="background: #3498db; color: white; border: none; padding: 8px 16px; border-radius: 6px; font-weight: bold; cursor: pointer;">📁 Import from CSV</button>
          </div>
        </td>
      </tr>
    ` : sleepRows;

    // Grouped Views Generation
    const groupedClothingHtml = sortedRules.length === 0 ? clothingRowsHtml : uniqueActivities.map(act => {
      const actRules = sortedRules.filter(r => r.activity === act);
      if (actRules.length === 0) return '';
      const actRows = actRules.map((r, idx) => renderSingleRow(r, idx, false, idx === actRules.length - 1)).join('');
      const cleanActivityName = act.replace(/[\u2700-\u27BF]|[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDD10-\uDDFF]/g, '').trim();
      return `
        <div class="grouped-activity-section" style="margin-top: 25px; margin-bottom: 20px;">
          <h3 style="color:#3498db; font-size:14px; font-weight:800; border-bottom:1px solid rgba(52,152,219,0.3); padding-bottom:6px; margin-bottom:12px; display:flex; align-items:center; justify-content:space-between; gap:8px; width:100%;">
            <span>${act}</span>
            <span class="glm-stat-badge total-badge" style="margin:0; font-size:10px; padding:2px 6px;">${actRules.length} rules</span>
          </h3>
          <div class="logic-manager-container">
            <table class="logic-table">
               <thead>
                <tr style="background: rgba(52,152,219,0.1) !important;">
                  <th class="col-select" style="width: 30px; text-align: center; vertical-align: middle;">
                    <input type="checkbox" class="glm-select-all-checkbox" data-section="clothing" onchange="window.globalToggleSelectGroupRows(this, this.checked)">
                  </th>
                  <th class="col-preview" style="text-align: center; width: 45px;">👁️</th>
                  <th class="col-activity">🏷️ Activity</th>
                  <th class="col-temp">🌡️ Temp</th>
                  <th class="col-active">🏃 Active</th>
                  <th class="col-static">⛺ Carry</th>
                  <th class="col-shell">🛡️ Shell</th>
                  <th class="col-bottom">👖 Bottoms</th>
                  <th class="col-socks">🧦 Socks</th>
                  <th class="col-shoes">👟 Shoes</th>
                  <th class="col-gloves">🧤 Gloves</th>
                  <th class="col-acc">🎒 Accessories</th>
                  <th class="col-dog">🐕 Dog</th>
                </tr>
              </thead>
              <tbody>${actRows}</tbody>
              <tfoot>
                <tr>
                  <td colspan="13" style="text-align: left; padding: 8px 12px; background: rgba(255,255,255,0.02);">
                    <button onclick="window.globalAddNewLogicRulePrompt('clothing', '${act.replace(/'/g, "\\'")}')" style="background: rgba(46, 204, 113, 0.2); border: 1px dashed #2ecc71; color: #2ecc71; padding: 6px 12px; border-radius: 6px; font-weight: bold; cursor: pointer; font-size: 11px; display: inline-flex; align-items: center; gap: 4px;">➕ Add Rule for ${act}</button>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      `;
    }).join('');

    const groupedSleepHtml = sleepRules.length === 0 ? sleepRowsHtml : uniqueSleepModes.map(mode => {
      const modeRules = sleepRules.filter(r => r.loadout === mode);
      if (modeRules.length === 0) return '';
      const modeRows = modeRules.map((r, idx) => renderSingleRow(r, idx, true, idx === modeRules.length - 1)).join('');
      return `
        <div class="grouped-mode-section" style="margin-top: 25px; margin-bottom: 20px;">
          <h3 style="color:#9b59b6; font-size:14px; font-weight:800; border-bottom:1px solid rgba(155,89,182,0.3); padding-bottom:6px; margin-bottom:12px; display:flex; align-items:center; justify-content:space-between; gap:8px; width:100%;">
            <span>${mode.toUpperCase()}</span>
            <span class="glm-stat-badge total-badge" style="margin:0; font-size:10px; padding:2px 6px;">${modeRules.length} rules</span>
          </h3>
          <div class="logic-manager-container">
            <table class="logic-table">
               <thead>
                <tr style="background: rgba(155,89,182,0.1) !important;">
                  <th class="col-select" style="width: 30px; text-align: center; vertical-align: middle;">
                    <input type="checkbox" class="glm-select-all-checkbox" data-section="sleep" onchange="window.globalToggleSelectGroupRows(this, this.checked)">
                  </th>
                  <th class="col-preview" style="text-align: center; width: 45px;">👁️</th>
                  <th class="col-sleep-mode">⚙️ Mode</th>
                  <th class="col-sleep-temp">🌡️ Temp</th>
                  <th class="col-pad">💤 Pad</th>
                  <th class="col-tent">⛺ Shelter</th>
                  <th class="col-bag">🛌 Bag</th>
                  <th class="col-base">👕 Base</th>
                  <th class="col-sleep-acc">🎒 Accessories</th>
                  <th class="col-sleep-dog">🐕 Dog</th>
                </tr>
              </thead>
              <tbody>${modeRows}</tbody>
              <tfoot>
                <tr>
                  <td colspan="10" style="text-align: left; padding: 8px 12px; background: rgba(255,255,255,0.02);">
                    <button onclick="window.globalAddNewLogicRulePrompt('sleep', '${mode.replace(/'/g, "\\'")}')" style="background: rgba(46, 204, 113, 0.2); border: 1px dashed #2ecc71; color: #2ecc71; padding: 6px 12px; border-radius: 6px; font-weight: bold; cursor: pointer; font-size: 11px; display: inline-flex; align-items: center; gap: 4px;">➕ Add Rule for ${mode.toUpperCase()}</button>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      `;
    }).join('');




    return `
      <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap" rel="stylesheet">
      <div class="glm-info-banner" id="glm-info-banner" style="display: none;">
        <span>💡</span>
        <div class="glm-info-content">
          <b>Item Pack Optimiser  Rules:</b> This manager defines the <b>👕 clothing layers</b> and <b>🛌 sleep system components</b> automatically recommended for your trip.<br><br>
          Recommendations are triggered dynamically based on the <b>🥾 expected activity</b> and <b>🌡️ temperature range</b>.<br><br>
          Click any item to <b>⚙️ override</b> it, click <b>&times;</b> to delete an item, or click <b>↩</b> to reset the cell back to its default value.
        </div>
        <button type="button" class="glm-info-close" id="glm-dismiss-banner-btn" onclick="this.style.display='none'; this.parentElement.style.display='none'; localStorage.setItem('hide_glm_info_banner','true');" title="Dismiss forever">&times;</button>
      </div>
      <div class="glm-toolbar">
        <!-- Top Row: Search and Stats -->
        <div class="glm-toolbar-row glm-top-row">
          <div class="glm-search-wrap" style="margin:0; flex:1;">
            <span class="glm-search-icon">🔍</span>
            <input type="text" id="logic-search" placeholder="Search rules, items, categories..." 
                   class="glm-search-input"
                   onkeyup="window.globalFilterLogicTable(this.value)">
          </div>
          <div class="glm-stats-wrap" style="flex-shrink: 0;">
            <button id="glm-clear-filters" class="glm-clear-btn hidden" onclick="window.globalClearAllFilters()" title="Clear all column filters">✕ Clear Filters</button>
            <button id="glm-toggle-settings-btn" class="glm-settings-toggle-btn" onclick="window.globalToggleLogicTunerSettingsPanel()" title="Toggle Settings Panel" style="background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); color: #fff; padding: 0 10px; border-radius: 8px; font-weight: bold; cursor: pointer; font-size: 12px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 36px; box-sizing: border-box; margin: 0; white-space: nowrap;">⚙️ Settings</button>
            <div id="glm-loading-spinner" class="spinner hidden" title="Loading rules…"></div>
          </div>
        </div>
      </div>
      <div class="glm-tabs">
        <button class="glm-tab-btn active" data-tab="clothing" onclick="window.globalSwitchTab('clothing')">🏃 Activities & Clothing</button>
        <button class="glm-tab-btn" data-tab="sleep" onclick="window.globalSwitchTab('sleep')">🛌 Sleep System</button>
      </div>

      <div class="glm-main-layout" style="display: flex; gap: 20px; align-items: flex-start; width: 100%; box-sizing: border-box; margin-top: 5px;">
        

        <div class="glm-table-column" style="flex: 1; min-width: 0; display: flex; flex-direction: column;">
          
          <div class="glm-tab-content clothing-tab-content">
            <div id="glm-clothing-normal-view" class="glm-view-container">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                <h3 style="margin:0; font-size:14px; font-weight:800; color:var(--accent);">All Clothing Rules</h3>
                <span class="glm-stat-badge total-badge" style="margin:0; font-size:10px; padding:2px 6px;">${rules.length} rules</span>
              </div>
              <div class="logic-manager-container">

          <table class="logic-table">
             <thead>
              <tr>
                
                <th class="col-select" style="width: 30px; text-align: center; vertical-align: middle;">
                  <input type="checkbox" class="glm-select-all-checkbox" data-section="clothing" onchange="window.globalToggleSelectGroupRows(this, this.checked)">
                </th>
                <th class="col-preview" style="text-align: center; width: 45px;">👁️</th>
                <th class="col-activity" onclick="window.globalSortLogicTable('col-activity', event)" style="cursor: pointer;">
                  <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
                    <span>🏷️ Activity <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
                    <select id="filter-activity" onclick="event.stopPropagation()" onchange="this.classList.toggle('active-filter', this.value !== ''); window.globalFilterLogicTable()">
                      <option value="">🔍</option>
                      ${uniqueActivities.map(a => `<option value="${a.toLowerCase()}">${a}</option>`).join('')}
                    </select>
                  </div>
                </th>
                <th class="col-temp" onclick="window.globalSortLogicTable('col-temp', event)" style="cursor: pointer;">
                  <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
                    <span>🌡️ Temp <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
                    <select id="filter-temp" onclick="event.stopPropagation()" onchange="this.classList.toggle('active-filter', this.value !== ''); window.globalFilterLogicTable()">
                      <option value="">🔍</option>
                      ${uniqueTemps.map(t => `<option value="${t.toLowerCase()}">${getTempIconFromLabel(t)} ${t}</option>`).join('')}
                    </select>
                  </div>
                </th>
                <th class="col-active" onclick="window.globalSortLogicTable('col-active', event)" style="cursor: pointer;">
                  <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
                    <span>🏃 Active <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
                    <select id="filter-active" onclick="event.stopPropagation()" onchange="this.classList.toggle('active-filter', this.value !== ''); window.globalFilterLogicTable()">
                      <option value="">🔍</option>
                      ${uniqueActiveItems.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'active')} ${i}</option>`).join('')}
                    </select>
                  </div>
                </th>
                <th class="col-static" onclick="window.globalSortLogicTable('col-static', event)" style="cursor: pointer;">
                  <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
                    <span>⛺ Carry <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
                    <select id="filter-static" onclick="event.stopPropagation()" onchange="this.classList.toggle('active-filter', this.value !== ''); window.globalFilterLogicTable()">
                      <option value="">🔍</option>
                      ${uniqueStaticItems.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'static')} ${i}</option>`).join('')}
                    </select>
                  </div>
                </th>
                <th class="col-shell" onclick="window.globalSortLogicTable('col-shell', event)" style="cursor: pointer;">
                  <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
                    <span>🛡️ Shell <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
                    <select id="filter-shell" onclick="event.stopPropagation()" onchange="this.classList.toggle('active-filter', this.value !== ''); window.globalFilterLogicTable()">
                      <option value="">🔍</option>
                      ${uniqueShellItems.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'shell')} ${i}</option>`).join('')}
                    </select>
                  </div>
                </th>
                <th class="col-bottom" onclick="window.globalSortLogicTable('col-bottom', event)" style="cursor: pointer;">
                  <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
                    <span>👖 Bottoms <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
                    <select id="filter-bottom" onclick="event.stopPropagation()" onchange="this.classList.toggle('active-filter', this.value !== ''); window.globalFilterLogicTable()">
                      <option value="">🔍</option>
                      ${uniqueBottomItems.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'bottom')} ${i}</option>`).join('')}
                    </select>
                  </div>
                </th>
                <th class="col-socks" onclick="window.globalSortLogicTable('col-socks', event)" style="cursor: pointer;">
                  <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
                    <span>🧦 Socks <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
                    <select id="filter-socks" onclick="event.stopPropagation()" onchange="this.classList.toggle('active-filter', this.value !== ''); window.globalFilterLogicTable()">
                      <option value="">🔍</option>
                      ${uniqueSocksItems.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'socks')} ${i}</option>`).join('')}
                    </select>
                  </div>
                </th>
                <th class="col-shoes" onclick="window.globalSortLogicTable('col-shoes', event)" style="cursor: pointer;">
                  <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
                    <span>👟 Shoes <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
                    <select id="filter-shoes" onclick="event.stopPropagation()" onchange="this.classList.toggle('active-filter', this.value !== ''); window.globalFilterLogicTable()">
                      <option value="">🔍</option>
                      ${uniqueShoesItems.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'shoes')} ${i}</option>`).join('')}
                    </select>
                  </div>
                </th>
                <th class="col-gloves" onclick="window.globalSortLogicTable('col-gloves', event)" style="cursor: pointer;">
                  <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
                    <span>🧤 Gloves <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
                    <select id="filter-gloves" onclick="event.stopPropagation()" onchange="this.classList.toggle('active-filter', this.value !== ''); window.globalFilterLogicTable()">
                      <option value="">🔍</option>
                      ${uniqueGlovesItems.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'gloves')} ${i}</option>`).join('')}
                    </select>
                  </div>
                </th>
                <th class="col-acc" onclick="window.globalSortLogicTable('col-acc', event)" style="cursor: pointer;">
                  <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
                    <span>🎒 Accessories <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
                    <select id="filter-acc" onclick="event.stopPropagation()" onchange="this.classList.toggle('active-filter', this.value !== ''); window.globalFilterLogicTable()">
                      <option value="">🔍</option>
                      ${uniqueAccItems.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'accessories')} ${i}</option>`).join('')}
                    </select>
                  </div>
                </th>
                <th class="col-dog" onclick="window.globalSortLogicTable('col-dog', event)" style="cursor: pointer;">
                  <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
                    <span>🐕 Dog <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
                    <select id="filter-dog" onclick="event.stopPropagation()" onchange="this.classList.toggle('active-filter', this.value !== ''); window.globalFilterLogicTable()">
                      <option value="">🔍</option>
                      ${uniqueDogItems.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'dog')} ${i}</option>`).join('')}
                    </select>
                  </div>
                </th>
              </tr>
            </thead>
            <tbody>${clothingRowsHtml}</tbody>
            <tfoot>
              <tr>
                <td colspan="13" style="text-align: left; padding: 8px 12px; background: rgba(255,255,255,0.02);">
                  <button onclick="window.globalAddNewLogicRulePrompt('clothing')" style="background: rgba(46, 204, 113, 0.2); border: 1px dashed #2ecc71; color: #2ecc71; padding: 6px 12px; border-radius: 6px; font-weight: bold; cursor: pointer; font-size: 11px; display: inline-flex; align-items: center; gap: 4px;">➕ Add Rule</button>
                </td>
              </tr>
            </tfoot>
            <tr class="logic-empty-state" style="display:none;"><td colspan="13" style="text-align:center; padding:30px; opacity:0.35; font-style:italic; font-size:12px;">No matching rules found.</td></tr>
          </table>
        </div>
      </div>
      <div id="glm-clothing-grouped-view" class="glm-view-container hidden">
        ${groupedClothingHtml}
      </div>
    </div>

  
  <div class="glm-tab-content sleep-tab-content hidden">
    <div id="glm-sleep-normal-view" class="glm-view-container">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
        <h3 style="margin:0; font-size:14px; font-weight:800; color:var(--accent);">All Sleep System Rules</h3>
        <span class="glm-stat-badge total-badge" style="margin:0; font-size:10px; padding:2px 6px;">${sleepRules.length} rules</span>
      </div>
      <div class="logic-manager-container">

          <table class="logic-table">
             <thead>
              <tr>
                
                <th class="col-select" style="width: 30px; text-align: center; vertical-align: middle;">
                  <input type="checkbox" class="glm-select-all-checkbox" data-section="sleep" onchange="window.globalToggleSelectGroupRows(this, this.checked)">
                </th>
                <th class="col-preview" style="text-align: center; width: 45px;">👁️</th>
                <th class="col-sleep-mode" onclick="window.globalSortLogicTable('col-sleep-mode', event)" style="cursor: pointer;">
                  <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
                    <span>⚙️ Mode <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
                    <select id="filter-sleep-mode" onclick="event.stopPropagation()" onchange="this.classList.toggle('active-filter', this.value !== ''); window.globalFilterLogicTable()">
                      <option value="">🔍</option>
                      ${uniqueSleepModes.map(m => `<option value="${m.toLowerCase()}">${m.toUpperCase()}</option>`).join('')}
                    </select>
                  </div>
                </th>
                <th class="col-sleep-temp" onclick="window.globalSortLogicTable('col-sleep-temp', event)" style="cursor: pointer;">
                  <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
                    <span>🌡️ Temp <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
                    <select id="filter-sleep-temp" onclick="event.stopPropagation()" onchange="this.classList.toggle('active-filter', this.value !== ''); window.globalFilterLogicTable()">
                      <option value="">🔍</option>
                      ${uniqueSleepTemps.map(t => `<option value="${t.toLowerCase()}">${getTempIconFromLabel(t)} ${t}</option>`).join('')}
                    </select>
                  </div>
                </th>
                <th class="col-pad" onclick="window.globalSortLogicTable('col-pad', event)" style="cursor: pointer;">
                  <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
                    <span>💤 Pad <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
                    <select id="filter-pad" onclick="event.stopPropagation()" onchange="this.classList.toggle('active-filter', this.value !== ''); window.globalFilterLogicTable()">
                      <option value="">🔍</option>
                      ${uniquePads.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'pad')} ${i}</option>`).join('')}
                    </select>
                  </div>
                </th>
                <th class="col-tent" onclick="window.globalSortLogicTable('col-tent', event)" style="cursor: pointer;">
                  <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
                    <span>⛺ Shelter <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
                    <select id="filter-tent" onclick="event.stopPropagation()" onchange="this.classList.toggle('active-filter', this.value !== ''); window.globalFilterLogicTable()">
                      <option value="">🔍</option>
                      ${uniqueTents.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'tent')} ${i}</option>`).join('')}
                    </select>
                  </div>
                </th>
                <th class="col-bag" onclick="window.globalSortLogicTable('col-bag', event)" style="cursor: pointer;">
                  <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
                    <span>🛌 Bag <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
                    <select id="filter-bag" onclick="event.stopPropagation()" onchange="this.classList.toggle('active-filter', this.value !== ''); window.globalFilterLogicTable()">
                      <option value="">🔍</option>
                      ${uniqueBags.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'bag')} ${i}</option>`).join('')}
                    </select>
                  </div>
                </th>
                <th class="col-base" onclick="window.globalSortLogicTable('col-base', event)" style="cursor: pointer;">
                  <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
                    <span>👕 Base <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
                    <select id="filter-base" onclick="event.stopPropagation()" onchange="this.classList.toggle('active-filter', this.value !== ''); window.globalFilterLogicTable()">
                      <option value="">🔍</option>
                      ${uniqueBases.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'base')} ${i}</option>`).join('')}
                    </select>
                  </div>
                </th>
                <th class="col-sleep-acc" onclick="window.globalSortLogicTable('col-sleep-acc', event)" style="cursor: pointer;">
                  <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
                    <span>🎒 Accessories <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
                    <select id="filter-sleep-acc" onclick="event.stopPropagation()" onchange="this.classList.toggle('active-filter', this.value !== ''); window.globalFilterLogicTable()">
                      <option value="">🔍</option>
                      ${uniqueSleepAccs.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'accessories')} ${i}</option>`).join('')}
                    </select>
                  </div>
                </th>
                <th class="col-sleep-dog" onclick="window.globalSortLogicTable('col-sleep-dog', event)" style="cursor: pointer;">
                  <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
                    <span>🐕 Dog <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
                    <select id="filter-sleep-dog" onclick="event.stopPropagation()" onchange="this.classList.toggle('active-filter', this.value !== ''); window.globalFilterLogicTable()">
                      <option value="">🔍</option>
                      ${uniqueSleepDogs.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'dog')} ${i}</option>`).join('')}
                    </select>
                  </div>
                </th>
              </tr>
            </thead>
            <tbody>${sleepRowsHtml}</tbody>
            <tfoot>
              <tr>
                <td colspan="10" style="text-align: left; padding: 8px 12px; background: rgba(255,255,255,0.02);">
                  <button onclick="window.globalAddNewLogicRulePrompt('sleep')" style="background: rgba(46, 204, 113, 0.2); border: 1px dashed #2ecc71; color: #2ecc71; padding: 6px 12px; border-radius: 6px; font-weight: bold; cursor: pointer; font-size: 11px; display: inline-flex; align-items: center; gap: 4px;">➕ Add Rule</button>
                </td>
              </tr>
            </tfoot>
            <tr class="logic-empty-state" style="display:none;"><td colspan="10" style="text-align:center; padding:30px; opacity:0.35; font-style:italic; font-size:12px;">No matching sleep rules found.</td></tr>
          </table>
        </div>
      </div>
      <div id="glm-sleep-grouped-view" class="glm-view-container hidden">
        ${groupedSleepHtml}
      </div>
      </div>
      </div>

        <!-- Right Side: Settings Panel -->
        <div id="glm-settings-column" class="glm-settings-column glm-settings-hidden" style="width: 250px; flex-shrink: 0; background: rgba(255, 255, 255, 0.02); border: 1px solid rgba(255,255,255,0.06); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 12px; box-sizing: border-box;">
          <div class="settings-group" style="display: flex; flex-direction: column; gap: 8px;">
            <div class="settings-group-title" style="font-weight: bold; color: #fff; margin-bottom: 6px; font-size: 13px; text-transform: uppercase; letter-spacing: 0.5px; border-bottom: 1px solid rgba(255,255,255,0.08); padding-bottom: 4px;">📐 Display & Layout</div>
            <div class="settings-group-content" style="display: flex; flex-direction: column; gap: 8px;">
              <!-- Font Size -->
              <div class="settings-row" style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
                <span class="settings-label" style="font-size: 12px; color: #aaa; white-space: nowrap;">Font Size</span>
                <div class="glm-font-adjust" style="display: flex; gap: 4px;">
                  <button class="glm-font-btn font-dec" onclick="window.globalAdjustTableFont(-1)" title="Decrease font size" style="background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); color: #fff; padding: 4px 8px; border-radius: 4px; cursor: pointer; font-size: 11px;">A−</button>
                  <button class="glm-font-btn font-inc" onclick="window.globalAdjustTableFont(1)" title="Increase font size" style="background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); color: #fff; padding: 4px 8px; border-radius: 4px; cursor: pointer; font-size: 11px;">A+</button>
                </div>
              </div>
              <!-- Layout -->
              
              <div class="settings-row-container">
  <span class="settings-label-text">Layout</span>
  
  <div class="layout-toggle-pill">
    <button id="glm-view-layout-btn-table" class="layout-btn" onclick="window.globalToggleViewLayout('table')" title="Table View">
      <span>📋</span>
    </button>
    <button id="glm-view-layout-btn-grouped" class="layout-btn active" onclick="window.globalToggleViewLayout('grouped')" title="Grouped View">
      <span>🗂️</span>
    </button>
  </div>
</div>


            </div>
          </div>

          <div class="settings-group" style="border-top: 1px solid rgba(255,255,255,0.06); padding-top: 10px; display: flex; flex-direction: column; gap: 8px;">
            <div class="settings-group-title" style="font-weight: bold; color: #fff; margin-bottom: 6px; font-size: 13px; text-transform: uppercase; letter-spacing: 0.5px; border-bottom: 1px solid rgba(255,255,255,0.08); padding-bottom: 4px;">👁️ Visible Columns</div>
            <div id="glm-visible-columns-checklist" style="display: flex; flex-direction: column; gap: 8px; max-height: 200px; overflow-y: auto; padding-right: 4px;">
              <!-- Dynamically populated -->
            </div>
          </div>

          <div class="settings-group" style="border-top: 1px solid rgba(255,255,255,0.06); padding-top: 10px; display: flex; flex-direction: column; gap: 8px;">
            <div class="settings-group-title" style="font-weight: bold; color: #fff; margin-bottom: 6px; font-size: 13px; text-transform: uppercase; letter-spacing: 0.5px; border-bottom: 1px solid rgba(255,255,255,0.08); padding-bottom: 4px;">📥 CSV Operations</div>
            <div class="settings-group-content" style="display: flex; flex-direction: column; gap: 6px;">
              <button onclick="window.globalTriggerCSVRuleImport(document.querySelector('.glm-tab-btn.active').dataset.tab)" style="background: #3498db; color: white; border: none; padding: 6px 12px; border-radius: 6px; font-weight: bold; cursor: pointer; font-size: 12px; display: flex; align-items: center; justify-content: center; gap: 6px; width: 100%; box-sizing: border-box; height: 30px;">📥 Import CSV</button>
              <button onclick="window.globalExportCSV(document.querySelector('.glm-tab-btn.active').dataset.tab)" style="background: #2ecc71; color: white; border: none; padding: 6px 12px; border-radius: 6px; font-weight: bold; cursor: pointer; font-size: 12px; display: flex; align-items: center; justify-content: center; gap: 6px; width: 100%; box-sizing: border-box; height: 30px;">📤 Export CSV</button>
            </div>
          </div>
        </div>
      </div>
      <div id="glm-bulk-actions-bar" class="glm-bulk-actions-bar hidden">
        <span id="glm-bulk-select-count">0 rows selected</span>
        <div class="glm-bulk-divider"></div>
        <button onclick="window.globalBulkPreviewRules()" class="glm-bulk-btn bulk-preview-btn" style="background:rgba(155, 89, 182, 0.2); border:1px solid rgba(155,89,182,0.4); color:#d284f6;">👁️ Preview</button>
        <button onclick="window.globalBulkDuplicateRules()" class="glm-bulk-btn bulk-dup-btn">📋 Duplicate</button>
        <button onclick="window.globalBulkDeleteRules()" class="glm-bulk-btn bulk-del-btn">🗑️ Delete</button>
        <button onclick="window.globalClearBulkSelection()" class="glm-bulk-cancel-btn">Cancel</button>
      </div>
      <style>
        ${!dogComing ? `
        .col-dog, .col-sleep-dog, th.col-dog, th.col-sleep-dog, td.col-dog, td.col-sleep-dog {
          display: none !important;
        }
        ` : ''}

        /* Floating Bulk Actions Bar */
        .glm-bulk-actions-bar {
          position: fixed;
          bottom: 24px;
          left: 50%;
          transform: translateX(-50%);
          background: rgba(24, 28, 46, 0.95);
          border: 1px solid rgba(52, 152, 219, 0.4);
          box-shadow: 0 20px 40px rgba(0,0,0,0.6), 0 0 15px rgba(52,152,219,0.15);
          border-radius: 12px;
          padding: 8px 16px;
          display: flex;
          flex-direction: row;
          flex-wrap: nowrap;
          white-space: nowrap;
          align-items: center;
          gap: 12px;
          z-index: 10000;
          backdrop-filter: blur(10px);
          transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);
        }
        .glm-bulk-actions-bar.hidden {
          opacity: 0;
          transform: translate(-50%, 40px) !important;
          pointer-events: none;
        }
        #glm-bulk-select-count {
          color: #fff;
          font-size: 11px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.5px;
        }
        .glm-bulk-divider {
          width: 1px;
          height: 16px;
          background: rgba(255,255,255,0.12);
        }
        /* The outer row - expanded to full width to force left/right separation */
        .settings-row-container {
          display: flex;
          padding-left: 12px;
          padding-right: 12px;
          justify-content: space-between; /* Pushes child 1 to left, child 2 to right */
          align-items: center;
          gap: 12px;
          width: 100%;             /* CRITICAL: Takes up all available width */
          box-sizing: border-box;
        }
        
        /* The label on the left */
        .settings-label-text {
          font-size: 12px;
          color: #aaa;
          white-space: nowrap;
          flex-shrink: 0;
          text-align: left;        /* Ensures text aligns left */
        }
        
        /* The pill container holding both buttons on the right */
        .layout-toggle-pill {
          display: inline-flex; 
          background: rgba(0, 0, 0, 0.25);
          border: 1px solid rgba(255, 255, 255, 0.08);
          border-radius: 6px;
          padding: 2px;
          box-sizing: border-box;
          flex-shrink: 0;          /* Prevents the pill container from squeezing */
        }
        
        /* Base styling for both buttons inside the pill */
        .layout-btn {
          background: none;
          border: none;
          color: #fff;
          padding: 6px 12px;
          border-radius: 4px;
          cursor: pointer;
          font-size: 12px;
          transition: background-color 0.2s ease, color 0.2s ease;
          
          display: flex;
          align-items: center;
          justify-content: center;
          white-space: nowrap;
          
          position: static !important;
          float: none !important;
          margin: 0 !important;
        }
        
        /* The active button override (Blue state) */
        .layout-btn.active {
          background-color: #3b82f6 !important; 
          color: #ffffff !important;
        }
        .glm-bulk-btn {
          border: none;
          padding: 6px 12px;
          border-radius: 6px;
          font-size: 11px;
          font-weight: bold;
          cursor: pointer;
          transition: all 0.2s;
          display: inline-flex;
          align-items: center;
          gap: 4px;
        }
        .bulk-dup-btn {
          background: rgba(52, 152, 219, 0.15);
          border: 1px solid rgba(52, 152, 219, 0.3);
          color: #5dade2;
        }
        .bulk-dup-btn:hover {
          background: rgba(52, 152, 219, 0.3);
          transform: translateY(-1px);
        }
        .bulk-del-btn {
          background: rgba(231, 76, 60, 0.15);
          border: 1px solid rgba(231, 76, 60, 0.3);
          color: #ff7675;
        }
        .bulk-del-btn:hover {
          background: rgba(231, 76, 60, 0.3);
          transform: translateY(-1px);
        }
        .glm-bulk-cancel-btn {
          background: transparent;
          border: none;
          color: rgba(255,255,255,0.4);
          cursor: pointer;
          font-size: 11px;
          font-weight: 600;
          transition: color 0.2s;
          display: inline-flex;
          align-items: center;
          height: 26px;
        }
        .glm-bulk-cancel-btn:hover {
          color: #fff;
        }

:root {
  --control-height: 36px;
  --font-family: 'Inter', sans-serif;
  --color-primary: ${baseColor};
  --color-secondary: ${strategyColor};
  --color-accent: ${logisticsColor};
}
        
        /* Layout buttons */
        .glm-layout-btn {
          opacity: 0.6;
        }
        .glm-layout-btn:hover {
          opacity: 1;
          background: rgba(255,255,255,0.05) !important;
        }
        .glm-layout-btn.active {
          opacity: 1;
          background: #3498db !important;
          color: #fff !important;
        }

        /* Larger checkbox */
        .glm-row-checkbox, .glm-select-all-checkbox {
          width: 18px !important;
          height: 18px !important;
          cursor: pointer;
          vertical-align: middle;
          margin: 0 !important;
        }
        
        .col-select {
          width: 40px !important;
          min-width: 40px !important;
          text-align: center !important;
          vertical-align: middle !important;
        }

        
        /* Settings panel toggle */
        .glm-settings-column.glm-settings-hidden {
          display: none !important;
        }

        /* Duplicate highlight flash */
        @keyframes row-flash {
          0% { background: #2ecc71 !important; box-shadow: 0 0 15px #2ecc71; }
          100% { }
        }
        .row-highlight {
          animation: row-flash 2.5s ease-out !important;
        }

        /* Sort indicators */
        .sort-indicator {
          display: inline-block;
          margin-left: 4px;
          transition: all 0.2s ease;
          font-family: monospace;
          font-size: 10px;
        }
        .logic-table th:hover .sort-indicator {
          opacity: 0.8 !important;
        }
        .glm-tabs {
          display: flex !important;
          justify-content: center !important;
          gap: 12px !important;
          border-bottom: 1px solid rgba(255, 255, 255, 0.08) !important;
          padding-bottom: 10px !important;
        }
        .glm-tab-btn {
          background: rgba(255, 255, 255, 0.02) !important;
          border: 1px solid rgba(255, 255, 255, 0.06) !important;
          color: rgba(255, 255, 255, 0.4) !important;
          font-size: 13px !important;
          font-weight: 700 !important;
          cursor: pointer !important;
          padding: 10px 20px !important;
          border-radius: 10px !important;
          transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1) !important;
          font-family: var(--font-family) !important;
          display: inline-flex !important;
          align-items: center !important;
          justify-content: center !important;
          gap: 8px !important;
          outline: none !important;
        }
        .glm-tab-btn:hover {
          color: #fff !important;
          background: rgba(255, 255, 255, 0.05) !important;
          border-color: rgba(255, 255, 255, 0.15) !important;
          transform: translateY(-1px) !important;
        }
        .glm-tab-btn.active[data-tab="clothing"] {
          color: #3498db !important;
          background: linear-gradient(135deg, rgba(52, 152, 219, 0.18), rgba(52, 152, 219, 0.06)) !important;
          border: 1px solid rgba(52, 152, 219, 0.45) !important;
          box-shadow: 0 4px 15px rgba(52, 152, 219, 0.25) !important;
        }
        .glm-tab-btn.active[data-tab="sleep"] {
          color: #9b59b6 !important;
          background: linear-gradient(135deg, rgba(155, 89, 182, 0.18), rgba(155, 89, 182, 0.06)) !important;
          border: 1px solid rgba(155, 89, 182, 0.45) !important;
          box-shadow: 0 4px 15px rgba(155, 89, 182, 0.25) !important;
        }
        .glm-tab-content.hidden {
          display: none !important;
        }

        .col-sleep-mode {
          min-width: 90px;
        }
        .col-sleep-temp {
          min-width: 80px;
        }
        .col-pad { min-width:130px; }
        .col-tent { min-width:130px; }
        .col-bag { min-width:130px; }
        .col-base { min-width:130px; }
        .col-sleep-acc { min-width:130px; }
        .col-sleep-dog { min-width:130px; }
        /* ── Info Banner ── */
        .glm-info-banner {
          background: rgba(52, 152, 219, 0.05) !important;
          border: 1px solid rgba(52, 152, 219, 0.15) !important;
          border-radius: 12px !important;
          /* Increased left and right padding to 24px */
          padding: 12px 24px !important; 
          margin-bottom: 16px !important;
          color: #b0c4de !important;
          font-size: 14.5px !important;
          line-height: 1.5 !important;
          font-family: var(--font-family) !important;
          display: flex;
          /* Aligns the icon to the top left instead of centering it */
          align-items: flex-start !important; 
          gap: 12px !important;
          box-sizing: border-box !important;
        }
        
        .glm-info-banner span {
          font-size: 18px !important;
          /* Small nudge to perfectly align the emoji vertically with the first line of text */
          line-height: 1.3 !important; 
        }
        
        .glm-info-content {
          flex: 1 !important;
        }
        .glm-info-close {
          background: rgba(255,255,255,0.05) !important;
          border: 1px solid rgba(255,255,255,0.1) !important;
          color: #aaa !important;
          font-size: 14px !important;
          font-weight: bold !important;
          cursor: pointer !important;
          opacity: 0.6 !important;
          transition: all 0.2s ease !important;
          line-height: 1 !important;
          width: 22px !important;
          height: 22px !important;
          border-radius: 50% !important;
          display: flex !important;
          align-items: center !important;
          justify-content: center !important;
          padding: 0 !important;
          margin: 0 !important;
          flex-shrink: 0 !important;
        }
        .glm-info-close:hover {
          opacity: 1 !important;
          color: #ff7675 !important;
        }

        /* ── GLM Toolbar ── */
        .glm-toolbar {
          background: linear-gradient(135deg, rgba(255, 255, 255, 0.03), rgba(255, 255, 255, 0.01)) !important;
          border: 1px solid rgba(255, 255, 255, 0.06) !important;
          border-radius: 14px !important;
          padding: 12px 16px !important;
          box-shadow: 0 4px 20px rgba(0, 0, 0, 0.2) !important;
          backdrop-filter: blur(10px) !important;
          display: flex !important;
          flex-direction: column !important;
          gap: 12px !important;
        }
        .glm-toolbar-row {
          display: flex !important;
          align-items: center !important;
          justify-content: space-between !important;
          gap: 16px !important;
          width: 100% !important;
        }
        .glm-bottom-row {
          flex-wrap: wrap !important;
        }
        .glm-search-wrap {
          position: relative !important;
          flex: 1 !important;
          max-width: 100% !important; flex:1 !important;
          height: 36px !important;
          display: flex !important;
          align-items: center !important;
          margin: 0 !important;
          padding: 0 !important;
          box-sizing: border-box !important;
        }
        .glm-search-icon {
          position: absolute !important;
          left: 12px !important;
          top: 50% !important;
          transform: translateY(-50%) !important;
          font-size: 14px !important;
          opacity: 0.45 !important;
          pointer-events: none !important;
          transition: opacity 0.25s ease !important;
          display: inline-flex !important;
          align-items: center !important;
          justify-content: center !important;
          margin: 0 !important;
          padding: 0 !important;
          line-height: 1 !important;
          z-index: 2 !important;
        }
        .glm-search-input {
          width: 100% !important;
          height: 36px !important;
          margin: 0 !important;
          box-sizing: border-box !important;
          background: rgba(0, 0, 0, 0.25) !important;
          border: 1px solid rgba(255, 255, 255, 0.08) !important;
          color: #fff !important;
          padding: 0 16px 0 36px !important;
          border-radius: 8px !important;
          font-size: 13px !important;
          font-family: var(--font-family) !important;
          outline: none !important;
          line-height: 34px !important;
          vertical-align: middle !important;
          transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1) !important;
          box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.1) !important;
          z-index: 1 !important;
        }
        .glm-search-input:focus {
          border-color: ${baseColor} !important;
          background: rgba(0, 0, 0, 0.35) !important;
          box-shadow: 0 0 0 3px ${baseColor}20, inset 0 2px 4px rgba(0, 0, 0, 0.2) !important;
        }
        .glm-search-input:focus + .glm-search-icon {
          opacity: 0.85 !important;
        }
        .glm-search-input::placeholder {
          color: rgba(255, 255, 255, 0.3) !important;
        }
        .glm-stats-wrap {
          display: flex !important;
          align-items: center !important;
          gap: 10px !important;
          flex-shrink: 0 !important;
        }
        .glm-font-adjust {
          display: inline-flex !important;
          align-items: center !important;
          background: rgba(255, 255, 255, 0.03) !important;
          border: 1px solid rgba(255, 255, 255, 0.05) !important;
          border-radius: 20px !important;
          padding: 2px !important;
          height: 36px !important;
          box-sizing: border-box !important;
        }
        .glm-font-btn {
          background: transparent !important;
          border: none !important;
          color: rgba(255, 255, 255, 0.7) !important;
          font-size: 11px !important;
          font-weight: 700 !important;
          cursor: pointer !important;
          width: 28px !important;
          height: 30px !important;
          display: inline-flex !important;
          align-items: center !important;
          justify-content: center !important;
          border-radius: 15px !important;
          transition: all 0.2s ease !important;
          margin: 0 !important;
          padding: 0 !important;
          line-height: 1 !important;
          user-select: none !important;
        }
        .glm-font-btn:hover {
          background: rgba(255, 255, 255, 0.08) !important;
          color: #fff !important;
        }
        .glm-font-btn:active {
          transform: scale(0.9) !important;
        }
        .glm-stat-badge {
          display: inline-flex !important;
          align-items: center !important;
          gap: 6px !important;
          background: rgba(255, 255, 255, 0.03) !important;
          border: 1px solid rgba(255, 255, 255, 0.05) !important;
          padding: 6px 12px !important;
          border-radius: 20px !important;
          height: 36px !important;
          box-sizing: border-box !important;
          font-size: 11px !important;
          font-weight: 700 !important;
          color: rgba(255, 255, 255, 0.8) !important;
          white-space: nowrap;
        }
        .badge-dot {
          width: 6px !important;
          height: 6px !important;
          border-radius: 50% !important;
          display: inline-block !important;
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
  box-sizing: border-box !important;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.08);
  color: #bbb;
  padding: 0 30px 0 12px !important;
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
  border: 2px solid rgba(255,255,255,0.2) !important;
  border-top: 2px solid var(--color-primary) !important;
  border-radius: 50% !important;
  width: 16px !important;
  height: 16px !important;
  animation: spin 0.8s linear infinite !important;
  margin: 0 0 0 8px !important;
  align-self: center !important;
}
.hidden { display: none; }
@keyframes spin { to { transform: rotate(360deg); } }

/* Empty state visibility when no rows */
.no-results #logic-empty-state { display: table-row !important; }

        /* ── Table ── */
        .logic-manager-container {
          background: linear-gradient(160deg, #181c2e, #111420) !important;
          border: 1px solid rgba(255, 255, 255, 0.12) !important;
          border-radius: 16px !important;
          box-shadow: 0 16px 40px rgba(0, 0, 0, 0.6), 0 0 0 1px rgba(255, 255, 255, 0.04) inset !important;
          backdrop-filter: blur(10px) !important;
          overflow-x: auto !important;
          -webkit-overflow-scrolling: touch !important;
          padding: 16px !important;
        }
        .logic-manager-container::-webkit-scrollbar {
          height: 6px;
        }
        .logic-manager-container::-webkit-scrollbar-track {
          background: rgba(255, 255, 255, 0.02);
          border-radius: 3px;
        }
        .logic-manager-container::-webkit-scrollbar-thumb {
          background: rgba(255, 255, 255, 0.12);
          border-radius: 3px;
        }
        .logic-manager-container::-webkit-scrollbar-thumb:hover {
          background: rgba(255, 255, 255, 0.2);
        }

        .logic-table { width:100%; border-collapse:collapse; font-size:var(--table-font-size, 13px) !important; table-layout:auto; overflow:hidden; }
        .logic-table thead tr { background: #13192b !important; }
        .logic-table th { padding:4px 6px !important; text-align:left; font-size:calc(var(--table-font-size, 13px) - 1px) !important; color:${baseColor}; text-transform:uppercase; letter-spacing:0.8px; font-weight:900; border-bottom:1px solid rgba(255,255,255,0.08); border-right:1px solid rgba(255,255,255,0.05); white-space:nowrap; }
        .logic-table th select {
          background: transparent !important;
          border: none !important;
          color: inherit !important;
          font-size: inherit !important;
          font-family: inherit !important;
          font-weight: inherit !important;
          text-transform: uppercase !important;
          letter-spacing: inherit !important;
          cursor: pointer !important;
          outline: none !important;
          width: auto !important;
          max-width: 150px !important;
          padding: 0 16px 0 0 !important;
          text-align: right !important;
          text-align-last: right !important;
          height: 18px !important;
          line-height: 18px !important;
          margin: 0 !important;
          display: inline-flex !important;
          align-items: center !important;
          -webkit-appearance: none !important;
          -moz-appearance: none !important;
          appearance: none !important;
          background: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='8' height='8' viewBox='0 0 8 8'><polygon points='0,2 8,2 4,6' fill='%233498db'/></svg>") no-repeat right center !important;
          background-position: calc(100% - 4px) center !important;
        }
        .logic-table th select option {
          background-color: #0b1021 !important;
          color: #fff !important;
          text-transform: none !important;
        }
        .logic-table td { padding:6px 8px; border-bottom:1px solid rgba(255,255,255,0.05); border-right:1px solid rgba(255,255,255,0.035); vertical-align:middle; white-space:nowrap; position:relative; }
        .logic-table th:last-child,
        .logic-table td:last-child {
          border-right: none !important;
        }

        /* Column hover highlight */
        .logic-table td:hover::after {
          content: "";
          position: absolute;
          background-color: rgba(255, 255, 255, 0.035);
          left: 0;
          right: 0;
          top: -9999px;
          bottom: -9999px;
          z-index: -1;
          pointer-events: none;
        }

        /* Sticky Left Columns */
        .col-activity {
          min-width: 90px;
        }
        .col-temp {
          min-width: 80px;
        }
        .col-preview {
          min-width: 45px !important;
          width: 45px !important;
          text-align: center !important;
          vertical-align: middle !important;
        }
        .btn-preview-row {
          display: flex !important;
          align-items: center !important;
          justify-content: center !important;
          margin: 0 auto !important;
          vertical-align: middle !important;
          line-height: 1 !important;
          transition: all 0.2s ease !important;
        }
        .btn-preview-row:hover {
          transform: scale(1.15) !important;
          filter: brightness(1.2) !important;
        }

        /* Column Specific Tint Colors */
        td.col-activity, td.col-temp {
          background-color: rgba(255, 255, 255, 0.015) !important;
        }
        td.col-active, td.col-static, td.col-shell {
          background-color: rgba(52, 152, 219, 0.035) !important;
        }
        td.col-bottom, td.col-socks, td.col-shoes {
          background-color: rgba(155, 89, 182, 0.035) !important;
        }
        td.col-gloves, td.col-acc, td.col-dog {
          background-color: rgba(46, 204, 113, 0.035) !important;
        }

        /* Column widths */
        .col-active { min-width:130px; }
        .col-static { min-width:130px; }
        .col-shell { min-width:130px; }
        .col-bottom { min-width:130px; }
        .col-socks { min-width:130px; }
        .col-shoes { min-width:130px; }
        .col-gloves { min-width:130px; }
        .col-acc { min-width:130px; }
        .col-dog { min-width:130px; }
        /* Rows */
        .logic-row { transition:background 0.15s; position:relative; }
        .logic-row:hover td { background:rgba(255,255,255,0.05) !important; }
        .row-modified { position:relative; }
        .row-modified::after { content:''; position:absolute; left:0; top:0; bottom:0; width:2px; background:${logisticsColor}; z-index:10; }

        /* Action Buttons Column */
        .col-actions-hover {
          text-align: center !important;
          white-space: nowrap !important;
          padding: 6px 12px !important;
          width: 140px !important;
          min-width: 140px !important;
          vertical-align: middle !important;
        }
        .btn-icon-hover, .btn-reset-hover {
          background: rgba(255, 255, 255, 0.08) !important;
          border: 1px solid rgba(255, 255, 255, 0.15) !important;
          color: #fff !important;
          font-size: 10px !important;
          font-weight: 700 !important;
          cursor: pointer !important;
          padding: 4px 8px !important;
          border-radius: 6px !important;
          transition: all 0.15s !important;
          display: inline-flex !important;
          align-items: center !important;
          gap: 4px !important;
          white-space: nowrap !important;
        }
        .btn-icon-hover:hover {
          background: rgba(255, 255, 255, 0.18) !important;
          border-color: rgba(255, 255, 255, 0.3) !important;
          transform: translateY(-1px);
        }
        .btn-reset-hover {
          background: ${safetyColor} !important;
          border-color: rgba(255, 255, 255, 0.15) !important;
        }
        .btn-reset-hover:hover {
          filter: brightness(1.2) !important;
          transform: translateY(-1px);
        }

        /* ── Badges ── */
        .act-icon { font-size:13px; vertical-align:middle; }
        .badge-activity { display:inline-block; padding:2px 6px; border-radius:5px; font-weight:800; font-family:inherit; font-size:calc(var(--table-font-size, 13px) - 1px) !important; white-space:nowrap; }
        .badge-temp { display:inline-block; padding:2px 6px; border-radius:5px; font-weight:800; font-family:monospace; font-size:calc(var(--table-font-size, 13px) - 1px) !important; white-space:nowrap; }
        .badge-customized {
          display: inline-block;
          background: rgba(241, 196, 15, 0.15) !important;
          border: 1px solid rgba(241, 196, 15, 0.4) !important;
          color: #f1c40f !important;
          font-size: 8px !important;
          font-weight: 800 !important;
          padding: 1px 4px !important;
          border-radius: 4px !important;
          text-transform: uppercase !important;
          letter-spacing: 0.5px !important;
          animation: pulse-glow 2s infinite alternate !important;
          white-space: nowrap !important;
          margin-top: 2px;
        }
        @keyframes pulse-glow {
          0% { box-shadow: 0 0 2px rgba(241, 196, 15, 0.2); border-color: rgba(241, 196, 15, 0.4); }
          100% { box-shadow: 0 0 6px rgba(241, 196, 15, 0.5); border-color: rgba(241, 196, 15, 0.8); }
        }

        .tuneable-gear-item {
          position: relative !important;
          transition: all 0.2s ease !important;
          display: inline-block !important;
          padding-right: 4px !important;
        }
        .tuneable-gear-item:hover {
          filter: brightness(1.25) !important;
        }
        .gear-action-icons {
          display: inline-flex !important;
          align-items: center !important;
          gap: 4px !important;
          margin-left: 6px !important;
          opacity: 0 !important;
          transition: opacity 0.2s ease !important;
          vertical-align: middle !important;
        }
        .tuneable-gear-item:hover .gear-action-icons {
          opacity: 1 !important;
        }
        .gear-edit-indicator {
          font-size: 9px !important;
          opacity: 0.6 !important;
          pointer-events: none !important;
        }
        .gear-delete-btn {
          color: #ff7675 !important;
          font-weight: bold !important;
          font-size: 11px !important;
          cursor: pointer !important;
          display: inline-flex !important;
          align-items: center !important;
          justify-content: center !important;
          width: 14px !important;
          height: 14px !important;
          border-radius: 50% !important;
          background: rgba(231, 76, 60, 0.15) !important;
          transition: background 0.2s !important;
        }
        .gear-delete-btn:hover {
          background: rgba(231, 76, 60, 0.3) !important;
          color: #ff4757 !important;
        }
        .gear-reset-btn {
          color: #f1c40f !important;
          font-weight: bold !important;
          font-size: 10px !important;
          cursor: pointer !important;
          display: inline-flex !important;
          align-items: center !important;
          justify-content: center !important;
          width: 14px !important;
          height: 14px !important;
          border-radius: 50% !important;
          background: rgba(241, 196, 15, 0.15) !important;
          transition: background 0.2s !important;
        }
        .gear-reset-btn:hover {
          background: rgba(241, 196, 15, 0.3) !important;
          color: #f39c12 !important;
        }

        /* ── Clear Filters & Active Filter select ── */
        .glm-clear-btn {
          background: rgba(231, 76, 60, 0.12) !important;
          border: 1px solid rgba(231, 76, 60, 0.25) !important;
          color: #ff7675 !important;
          font-size: 11px !important;
          font-weight: 700 !important;
          text-transform: uppercase !important;
          letter-spacing: 0.5px !important;
          cursor: pointer !important;
          padding: 0 14px !important;
          border-radius: 20px !important;
          height: 36px !important;
          display: inline-flex !important;
          align-items: center !important;
          justify-content: center !important;
          align-self: center !important;
          gap: 6px !important;
          transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1) !important;
          box-sizing: border-box !important;
          box-shadow: 0 2px 8px rgba(231, 76, 60, 0.1) !important;
          margin: 0 !important;
          margin-right: 8px !important;
          line-height: 1 !important;
        }
        .glm-clear-btn:hover {
          background: rgba(231, 76, 60, 0.22) !important;
          border-color: rgba(231, 76, 60, 0.45) !important;
          color: #ff7675 !important;
          transform: translateY(-1px) !important;
          box-shadow: 0 4px 12px rgba(231, 76, 60, 0.2) !important;
        }
        .glm-clear-btn:active {
          transform: translateY(0) !important;
        }
        .glm-clear-btn.hidden {
          display: none !important;
        }

        .logic-table th select.active-filter {
          color: #f1c40f !important;
          font-weight: 900 !important;
          background: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='8' height='8' viewBox='0 0 8 8'><polygon points='0,2 8,2 4,6' fill='%23f1c40f'/></svg>") no-repeat right center !important;
          background-position: calc(100% - 4px) center !important;
          border-bottom: 1.5px solid rgba(241, 196, 15, 0.6) !important;
          padding-bottom: 2px !important;
          text-shadow: 0 0 4px rgba(241, 196, 15, 0.3) !important;
        }

        /* ── Search Highlight ── */
        .search-match {
          background: rgba(241, 196, 15, 0.3) !important;
          color: #fff !important;
          border-radius: 2px !important;
          padding: 0 2px !important;
          box-shadow: 0 0 4px rgba(241, 196, 15, 0.6) !important;
          text-shadow: none !important;
        }

        /* Fade-in rows */
        .logic-row {
          animation: fadeInRow 0.25s ease-out forwards !important;
        }
        @keyframes fadeInRow {
          from { opacity: 0; transform: translateY(2px); }
          to { opacity: 1; transform: translateY(0); }
        }

        /* Group divider spacing */
        .logic-row.group-end td {
          border-bottom: 12px solid rgba(5, 7, 16, 0.6) !important;
        }

        /* ── Mobile card layout ── */
        @media (max-width: 800px) {
          .logic-table thead { display:none; }
          .logic-table, .logic-table tbody, .logic-table tr, .logic-table td { display:block; width:100%; }
          .logic-table tr { padding:10px 12px; border-bottom:1px solid rgba(255,255,255,0.06); margin-bottom:6px; border-radius:8px; background:rgba(255,255,255,0.02) !important; }
          .logic-table td { padding:4px 0; border:none; width:100% !important; text-align:left !important; white-space:normal; }
          .col-activity, .col-sleep-mode { font-size:13px; margin-bottom:4px; }
          .col-temp, .col-sleep-temp { display:inline-block; width:auto !important; margin-right:6px; }
          
          .col-active::before { content: '🏃 Active: '; font-weight:800; opacity:0.5; font-size:9px; }
          .col-static::before { content: '⛺ Carry: '; font-weight:800; opacity:0.5; font-size:9px; }
          .col-shell::before { content: '🛡️ Shell: '; font-weight:800; opacity:0.5; font-size:9px; }
          .col-bottom::before { content: '👖 Bottoms: '; font-weight:800; opacity:0.5; font-size:9px; }
          .col-socks::before { content: '🧦 Socks: '; font-weight:800; opacity:0.5; font-size:9px; }
          .col-shoes::before { content: '👟 Shoes: '; font-weight:800; opacity:0.5; font-size:9px; }
          .col-gloves::before { content: '🧤 Gloves: '; font-weight:800; opacity:0.5; font-size:9px; }
          .col-acc::before { content: '🎒 Accessories: '; font-weight:800; opacity:0.5; font-size:9px; }
          .col-dog::before { content: '🐕 Dog Gear: '; font-weight:800; opacity:0.5; font-size:9px; }

          .col-pad::before { content: '💤 Pad: '; font-weight:800; opacity:0.5; font-size:9px; }
          .col-tent::before { content: '⛺ Shelter: '; font-weight:800; opacity:0.5; font-size:9px; }
          .col-bag::before { content: '🛌 Bag: '; font-weight:800; opacity:0.5; font-size:9px; }
          .col-base::before { content: '👕 Base: '; font-weight:800; opacity:0.5; font-size:9px; }
          .col-sleep-acc::before { content: '🎒 Accessories: '; font-weight:800; opacity:0.5; font-size:9px; }
          .col-sleep-dog::before { content: '🐕 Dog Sleep: '; font-weight:800; opacity:0.5; font-size:9px; }

          .col-actions-hover {
            position: static !important;
            opacity: 1 !important;
            pointer-events: auto !important;
            background: rgba(255, 255, 255, 0.02) !important;
            padding: 8px 0 !important;
            display: flex !important;
            justify-content: flex-start !important;
            border-top: 1px dashed rgba(255, 255, 255, 0.08) !important;
            margin-top: 8px !important;
          }
        }
      </style>
      <script>
  // ── Toast utility ──────────────────────────────────────────────────────────
  function showToast(message, color, duration) {
    if (!color) color = '#2ecc71';
    if (!duration) duration = 2200;
    var toast = document.createElement('div');
    toast.textContent = message;
    toast.style.cssText = 'position:fixed;bottom:20px;right:20px;background:rgba(15,18,30,0.95);color:' + color + ';border:1px solid ' + color + '40;padding:9px 16px;border-radius:8px;z-index:99999;font-family:var(--font-family);font-size:12px;font-weight:700;box-shadow:0 4px 20px rgba(0,0,0,0.5);pointer-events:none;';
    document.body.appendChild(toast);
    setTimeout(function() { toast.remove(); }, duration);
  }

  // ── GLM Loading overlay ────────────────────────────────────────────────────
  function glmShowLoadingOverlay(msg) {
    if (!msg) msg = 'Processing\u2026';
    var ov = document.getElementById('glm-op-overlay');
    if (!ov) {
      ov = document.createElement('div');
      ov.id = 'glm-op-overlay';
      ov.style.cssText = 'position:fixed;inset:0;z-index:19999;background:rgba(0,0,0,0.6);display:flex;align-items:center;justify-content:center;backdrop-filter:blur(4px);';
      ov.innerHTML = '<div style="background:rgba(15,18,30,0.97);border:1px solid rgba(52,152,219,0.3);border-radius:14px;padding:30px 40px;text-align:center;color:#fff;font-family:var(--font-family);"><div class="spinner-ring" style="width:32px;height:32px;border-width:3px;border-top-color:#3498db;margin:0 auto 14px;"></div><div id="glm-op-overlay-msg" style="font-size:13px;font-weight:700;color:#5dade2;">' + msg + '</div></div>';
      document.body.appendChild(ov);
    } else {
      ov.style.display = 'flex';
      var msgEl = ov.querySelector('#glm-op-overlay-msg');
      if (msgEl) msgEl.textContent = msg;
    }
  }
  window.glmShowLoadingOverlay = glmShowLoadingOverlay;
  window.glmHideLoadingOverlay = glmHideLoadingOverlay;

  // ── RPC helper ────────────────────────────────────────────────────────────
  async function glmRpc(method) {
    var args = Array.prototype.slice.call(arguments, 1);
    var res = await fetch('/api/rpc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method: method, args: args })
    });
    var data = await res.json();
    if (data.error) throw new Error(data.error);
    return data.result;
  }

  // ── Refresh helper ────────────────────────────────────────────────────────
  function glmTriggerRefresh() {
    var reloadFn = window.globalRefreshLogicManager ||
                   (window.parent && window.parent.globalRefreshLogicManager) ||
                   (window.top && window.top.globalRefreshLogicManager);
    if (typeof reloadFn === 'function') {
      reloadFn();
    } else {
      window.location.reload();
    }
  }

  // ── Inject bulk selection bar above the table ─────────────────────────────
  (function injectBulkBar() {
    var tableCol = document.querySelector('.glm-table-column');
    if (tableCol && !document.getElementById('glm-bulk-bar')) {
      var bulkBar = document.createElement('div');
      bulkBar.id = 'glm-bulk-bar';
      bulkBar.style.cssText = 'display:none;align-items:center;gap:12px;background:rgba(52,152,219,0.07);border:1px solid rgba(52,152,219,0.2);border-radius:10px;padding:8px 14px;margin-bottom:10px;font-size:12px;color:#fff;flex-wrap:wrap;';
      bulkBar.innerHTML =
        '<span id="glm-bulk-count" style="font-weight:700;color:#5dade2;">0 selected</span>' +
        '<button onclick="window.globalBulkDuplicateRules()" style="background:rgba(52,152,219,0.2);border:1px solid rgba(52,152,219,0.4);color:#5dade2;padding:5px 12px;border-radius:6px;cursor:pointer;font-size:11px;font-weight:700;">\uD83D\uDCCB Duplicate All</button>' +
        '<button onclick="window.globalBulkDeleteRules()" style="background:rgba(231,76,60,0.15);border:1px solid rgba(231,76,60,0.35);color:#ff7675;padding:5px 12px;border-radius:6px;cursor:pointer;font-size:11px;font-weight:700;">\uD83D\uDDD1\uFE0F Delete All</button>' +
        '<button onclick="window.globalClearSelection()" style="background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.1);color:#aaa;padding:5px 10px;border-radius:6px;cursor:pointer;font-size:11px;">\u2715 Deselect</button>';
      tableCol.insertBefore(bulkBar, tableCol.firstChild);
    }
  })();

  // ── Single rule operations ─────────────────────────────────────────────────
  window.globalCopyLogicRuleRow = async function(section, key) {
    var spinner = document.getElementById('glm-loading-spinner');
    if (spinner) spinner.classList.remove('hidden');
    try {
      await glmRpc('duplicateLogicRule', section, key);
      showToast('Rule duplicated!', '#2ecc71');
      glmTriggerRefresh();
    } catch(e) {
      var storeKey = 'glm_overrides_' + section;
      var overrides = JSON.parse(localStorage.getItem(storeKey) || '{}');
      if (overrides[key]) {
        var newKey = key + '_' + Date.now();
        overrides[newKey] = Object.assign({}, overrides[key]);
        localStorage.setItem(storeKey, JSON.stringify(overrides));
        showToast('Rule duplicated locally', '#2ecc71');
        glmTriggerRefresh();
      } else {
        showToast('Could not duplicate rule', '#e74c3c');
      }
    } finally {
      if (spinner) spinner.classList.add('hidden');
    }
  };

  window.globalDeleteLogicRuleRow = async function(section, key) {
    if (!confirm('Delete this rule permanently?')) return;
    glmShowLoadingOverlay('Deleting rule\u2026');
    try {
      await glmRpc('deleteLogicRule', section, key);
    } catch(e) {
      var storeKey = 'glm_overrides_' + section;
      var overrides = JSON.parse(localStorage.getItem(storeKey) || '{}');
      delete overrides[key];
      localStorage.setItem(storeKey, JSON.stringify(overrides));
    }
    glmTriggerRefresh();
  };

  // ── Selection helpers ──────────────────────────────────────────────────────
  window.globalToggleSelectAllRows = function(section, checked) {
    var boxes = document.querySelectorAll('.glm-row-checkbox[data-section="' + section + '"]');
    for (var i = 0; i < boxes.length; i++) boxes[i].checked = checked;
    window.globalUpdateSelectAllState();
  };

  window.globalUpdateSelectAllState = function() {
    var all = document.querySelectorAll('.glm-row-checkbox');
    var checked = [];
    for (var i = 0; i < all.length; i++) { if (all[i].checked) checked.push(all[i]); }
    var bulkBar = document.getElementById('glm-bulk-bar');
    var countEl = document.getElementById('glm-bulk-count');
    if (bulkBar) bulkBar.style.display = checked.length > 0 ? 'flex' : 'none';
    if (countEl) countEl.textContent = checked.length + ' selected';
  };

  window.globalClearSelection = function() {
    var boxes = document.querySelectorAll('.glm-row-checkbox, .glm-select-all-checkbox');
    for (var i = 0; i < boxes.length; i++) boxes[i].checked = false;
    window.globalUpdateSelectAllState();
  };

  // ── Bulk operations ────────────────────────────────────────────────────────
  window.globalBulkDeleteRules = async function() {
    var all = document.querySelectorAll('.glm-row-checkbox:checked');
    var checked = Array.prototype.slice.call(all);
    if (!checked.length) return;
    if (!confirm('Delete ' + checked.length + ' selected rule(s)? This cannot be undone.')) return;
    glmShowLoadingOverlay('Deleting ' + checked.length + ' rule(s)\u2026');
    for (var i = 0; i < checked.length; i++) {
      try { await glmRpc('deleteLogicRule', checked[i].dataset.section, checked[i].dataset.key); } catch(e) {}
    }
    glmTriggerRefresh();
  };

  window.globalBulkDuplicateRules = async function() {
    var all = document.querySelectorAll('.glm-row-checkbox:checked');
    var checked = Array.prototype.slice.call(all);
    if (!checked.length) return;
    glmShowLoadingOverlay('Duplicating ' + checked.length + ' rule(s)\u2026');
    for (var i = 0; i < checked.length; i++) {
      try { await glmRpc('duplicateLogicRule', checked[i].dataset.section, checked[i].dataset.key); } catch(e) {}
    }
    glmTriggerRefresh();
  };

  // ── Settings panel toggle ──────────────────────────────────────────────────
  window.globalToggleLogicTunerSettingsPanel = function() {
    const panel = document.getElementById('glm-settings-column');
    if (panel) {
      const isHidden = panel.classList.toggle('glm-settings-hidden');
      localStorage.setItem('glm-settings-panel-open', isHidden ? 'false' : 'true');
    }
  };

  // ── Swap dialog ───────────────────────────────────────────────────────────
  window.globalOpenSwapDialog = function(logicKey, logicType, currentItem, fullRuleObject, logicSection, event) {
    if (event) event.stopPropagation();
    const tunerFn = (window.parent && window.parent.openLogicTunerModal) ? window.parent.openLogicTunerModal : window.openLogicTunerModal;
    if (tunerFn) {
      const range = fullRuleObject.temp || fullRuleObject.minTemp || "";
      tunerFn(logicKey, logicType, currentItem, fullRuleObject, range, logicSection);
    } else {
      console.error("openLogicTunerModal not found");
    }
  };

  // Show loading spinner during initial render (will be hidden later by code)
  const spinner = document.getElementById('glm-loading-spinner');
  if (spinner) { spinner.classList.remove('hidden'); }

  // Hide info banner if setting is stored, otherwise show it
  const banner = document.getElementById('glm-info-banner');
  if (banner && localStorage.getItem('hide_glm_info_banner') !== 'true') {
    banner.style.display = 'flex';
  }
</script>
    `;
  }
};