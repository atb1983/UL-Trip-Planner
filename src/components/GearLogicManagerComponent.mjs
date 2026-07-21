/**
 * Phase 133 PR-N4: canonical fallback wrapper for the Gear Logic
 * Tuner's `globalSoftUpdate` consumer pattern. The 5 consumer sites
 * in src/components/logicTuner/logicTuner.html (+ 1 in its modal)
 * call `window.parent.globalSoftUpdate || window.globalSoftUpdate`
 * after every rule edit/add/delete/copy/import; the lookup path
 * always resolved to `null` because the symbol was never defined,
 * which surfaced as the runtime console message
 *   [LOGIC TUNER] softUpdateFn not found
 * every time a user saved a new rule (the globalDeleteLogicRuleRow
 * path had a `else if (...globalProcessMission...)` fallback so
 * deletions + copies stayed silent — adds/imports relied on this
 * wrapper existing and broke).
 *
 * Semantic: a "soft update" re-processes the currently-active tab
 * from the cached briefing + rules (no full RPC roundtrip). The
 * closest existing canonical helper is `globalProcessMission(tab,
 * true)` whose second positional `soft` flag does exactly that.
 *
 * Mount site: this file is `await import()`-ed early in the server
 * boot (server.js MIGRATED_FILES loop) AND included globally in
 * Dialog.html, so by the time any user clicks a gear tab the
 * wrapper is on `window` (which is also what consumers reach via
 * `window.parent.globalSoftUpdate` when they sit inside an iframe).
 *
 * Cross-runtime: the module-level mount uses `globalThis` (NOT
 * `window`) because the server's `await import()` during boot runs
 * under Node, where no `window` global exists — referencing
 * `window` at module-evaluation time throws ReferenceError and
 * crashes server startup. `globalThis` resolves to `window` in the
 * browser and to Node's `global` in Node, so the same line works
 * for both mount sites (server-side the assignment is a harmless
 * no-op since no client reads it; browser-side it lands on `window`
 * exactly as the consumers expect).
 *
 * Defensive: if `globalProcessMission` is undefined (e.g. a
 * stripped-down legacy test bench), falls through to a no-op + warn
 * rather than throwing — matches the Phase 31/32 server.js stub
 * convention.
 */
globalThis.globalSoftUpdate = function globalSoftUpdate() {
  try {
    const activeTab = (typeof localStorage !== 'undefined' && localStorage.getItem('last_active_tab')) || 'gear';
    if (typeof window.globalProcessMission === 'function') {
      window.globalProcessMission(activeTab, true);
    } else {
      // Phase 133 PR-N4 warn-level log: per AGENTS.md §17.6, this is
      // a known-only-when-stripped path; the readable note makes the
      // diagnostic grep-traceable without polluting the user's
      // console at warn level.
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[LOGIC TUNER] globalSoftUpdate: globalProcessMission missing, no-op.');
      }
    }
  } catch (e) {
    // Defensive — never let a soft-update throw escape into the
    // caller's post-save flow (the addLogicRule/copyLogicRule/import
    // chains all continue executing after this fires).
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('[LOGIC TUNER] globalSoftUpdate error:', e && e.message);
    }
  }
};

// ── Module-scope pure helpers (extracted from render() — defined once, not per-call) ──

/** Normalize a temperature label string to a comparable key. */
function normalizeTempLabel(lbl) {
  if (!lbl) return '';
  return lbl.toString()
    .toLowerCase()
    .replace(/°c|°|º|c/g, '')
    .replace(/–|-/g, '_')
    .replace(/\s+/g, '')
    .trim();
}

/** Map an activity keyword to its visual style (bg, border, text, icon). */
function getActivityStyles(activity) {
  const a = activity.toLowerCase();
  if (a.includes('walk')) return { bg: 'rgba(52, 152, 219, 0.15)', border: 'rgba(52, 152, 219, 0.4)', text: '#5dade2', icon: '🚶' };
  if (a.includes('hik')) return { bg: 'rgba(46, 204, 113, 0.15)', border: 'rgba(46, 204, 113, 0.4)', text: '#2ecc71', icon: '🥾' };
  if (a.includes('run')) return { bg: 'rgba(231, 76, 60, 0.15)', border: 'rgba(231, 76, 60, 0.4)', text: '#ff7675', icon: '🏃' };
  if (a.includes('bike') || a.includes('cycl')) return { bg: 'rgba(241, 196, 15, 0.12)', border: 'rgba(241, 196, 15, 0.4)', text: '#f1c40f', icon: '🚴' };
  if (a.includes('trek')) return { bg: 'rgba(155, 89, 182, 0.15)', border: 'rgba(155, 89, 182, 0.4)', text: '#d284f6', icon: '🏔️' };
  if (a.includes('camp')) return { bg: 'rgba(230, 126, 34, 0.15)', border: 'rgba(230, 126, 34, 0.4)', text: '#e67e22', icon: '⛺' };
  if (a.includes('climb')) return { bg: 'rgba(127, 140, 141, 0.15)', border: 'rgba(127, 140, 141, 0.4)', text: '#bdc3c7', icon: '🧗' };
  return { bg: 'rgba(255, 255, 255, 0.05)', border: 'rgba(255, 255, 255, 0.15)', text: '#eee', icon: '🌲' };
}

/** Map a gear item name + category to its emoji icon. */
function getGearIcon(val, catKey) {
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
}

/**
 * GearLogicManagerComponent: Encapsulates the UI logic for rendering the Gear Logic Manager table.
 */
export const GearLogicManagerComponent = {
  renderSingleRow(r, idx, isSleep, isGroupEnd = false) {
    if (!this._renderSingleRowBound) {
      this.render([], [], false);
    }
    return this._renderSingleRowBound ? this._renderSingleRowBound(r, idx, isSleep, isGroupEnd) : '';
  },
  /**
   * Renders the Gear Logic Manager table for the Settings UI.
   * @param {Array<Object>} rules - An array of gear logic rules.
   * @returns {string} HTML string for the gear logic manager.
   */
  render(rules, sleepRules = [], dogComing = false) {
    const escapeForTemplateLiteral = (str) => {
      return str.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\${/g, '\\${');
    };
    const escapedRulesJson = escapeForTemplateLiteral(JSON.stringify(rules || []));
    const escapedSleepRulesJson = escapeForTemplateLiteral(JSON.stringify(sleepRules || []));

    // Persist the rules counter so the User Profile 📊 STATS OVERVIEW can show it.
    // Updated each render so a freshly-imported rule set reflects immediately.
    try {
      const total = (rules ? rules.length : 0) + (sleepRules ? sleepRules.length : 0);
      localStorage.setItem('glm_rules_count', String(total));
      localStorage.setItem('glm_rules_count_ts', new Date().toISOString().slice(0, 10));
    } catch (e) { /* localStorage unavailable — non-fatal */ }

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
    // Phase 14 — modifiedCount is no longer rendered in the UI. The
    // override data path is unchanged (server still syncs `r.override`
    // via globalPreferenceManager), but the count chip + row-level
    // modified-state highlighting are gone because the user can't
    // undo a change once it's applied — there's no version to revert
    // to, so the visual 'modified' flag was misleading.
    const modifiedCount = 0;
    const strategyColor = APP_CONSTANTS.GEAR_CATEGORIES['strategy'].color;
    const thermalColor = APP_CONSTANTS.GEAR_CATEGORIES['thermal'].color;
    const envColor = APP_CONSTANTS.GEAR_CATEGORIES['environment'].color;

    const localUnifiedTempRanges = globalThis.UNIFIED_TEMP_RANGES || [
      { val: 'any', label: 'ANY TEMP (default)', i: '🌡️' },
      { val: 'gt18', label: '>18º', i: '🔥' },
      { val: 'range15_18', label: '15–18°C', i: '☀️' },
      { val: 'range12_15', label: '12–15°C', i: '🍃' },
      { val: 'range8_12', label: '8–12°C', i: '🌤️' },
      { val: 'range5_8', label: '5–8°C', i: '🥶' },
      { val: 'range2_5', label: '2–5°C', i: '❄️' },
      { val: 'range0_2', label: '0–2°C', i: '🧊' },
      { val: 'lt0', label: '<0°C', i: '🏔️' }
    ];

    const localGetTempStyles = globalThis.getTempStyles || function (val) {
      switch (val) {
        case 'gt18':
          return { bg: 'rgba(230, 126, 34, 0.12)', border: 'rgba(230, 126, 34, 0.4)', text: '#e67e22' };
        case 'range15_18':
          return { bg: 'rgba(241, 196, 15, 0.12)', border: 'rgba(241, 196, 15, 0.4)', text: '#f1c40f' };
        case 'range12_15':
          return { bg: 'rgba(46, 204, 113, 0.15)', border: 'rgba(46, 204, 113, 0.4)', text: '#2ecc71' };
        case 'range8_12':
          return { bg: 'rgba(26, 188, 156, 0.15)', border: 'rgba(26, 188, 156, 0.4)', text: '#1abc9c' };
        case 'range5_8':
          return { bg: 'rgba(52, 152, 219, 0.15)', border: 'rgba(52, 152, 219, 0.4)', text: '#5dade2' };
        case 'range2_5':
          return { bg: 'rgba(139, 92, 246, 0.15)', border: 'rgba(139, 92, 246, 0.4)', text: '#a29bfe' };
        case 'range0_2':
          return { bg: 'rgba(155, 89, 182, 0.15)', border: 'rgba(155, 89, 182, 0.4)', text: '#d284f6' };
        case 'lt0':
          return { bg: 'rgba(76, 29, 149, 0.25)', border: 'rgba(124, 58, 237, 0.5)', text: '#c084fc' };
        default:
          return { bg: 'rgba(255,255,255,0.05)', border: 'rgba(255,255,255,0.2)', text: '#eee' };
      }
    };

    function getTempValueFromLabel(label) {
      const normLabel = normalizeTempLabel(label);
      const tempRanges = localUnifiedTempRanges;
      const match = tempRanges.find(tr => {
        if (normLabel.includes('any')) return tr.val === 'any';
        if (normLabel.includes('>18') || normLabel.includes('gt18')) return tr.val === 'gt18';
        if (normLabel.includes('<0') || normLabel.includes('lt0')) return tr.val === 'lt0';
        return normalizeTempLabel(tr.label) === normLabel;
      });
      return match ? match.val : 'any';
    }

    function getTempIconFromLabel(label) {
      const normLabel = normalizeTempLabel(label);
      const tempRanges = localUnifiedTempRanges;
      const match = tempRanges.find(tr => {
        if (normLabel.includes('any')) return tr.val === 'any';
        if (normLabel.includes('>18') || normLabel.includes('gt18')) return tr.val === 'gt18';
        if (normLabel.includes('<0') || normLabel.includes('lt0')) return tr.val === 'lt0';
        return normalizeTempLabel(tr.label) === normLabel;
      });
      return match ? match.i : '🌡️';
    }

    const getStylesForTemp = (temp) => {
      const val = getTempValueFromLabel(temp);
      const styles = localGetTempStyles(val) || { bg: '', border: '', text: '' };
      styles.icon = getTempIconFromLabel(temp);
      return styles;
    };

    const getUniqueItemsForCol = (key, overrideKey = key, rulesList = rules) => {
      const items = new Set();
      rulesList.forEach(r => {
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

    // Sort sleepRules by mode and temp (inverse)
    const sortedSleepRules = [...sleepRules].sort((a, b) => {
      const modeA = (a.loadout || '').toLowerCase();
      const modeB = (b.loadout || '').toLowerCase();
      if (modeA !== modeB) {
        return modeA.localeCompare(modeB);
      }
      let tempValA = parseFloat(getTempValueFromLabel(a.temp));
      let tempValB = parseFloat(getTempValueFromLabel(b.temp));
      if (a.temp === '<0º') tempValA = -1;
      if (b.temp === '<0º') tempValB = -1;
      const tA = isNaN(tempValA) ? -999 : tempValA;
      const tB = isNaN(tempValB) ? -999 : tempValB;
      return tA - tB;
    });

    // Compile unique lists for Sleep Rules
    const uniqueSleepModes = [...new Set(sortedSleepRules.map(r => r.loadout).filter(Boolean))].sort();
    const uniqueSleepTemps = [...new Set(sortedSleepRules.map(r => r.temp).filter(Boolean))].sort();

    const getUniqueItemsForSleepCol = (key, rulesList = sortedSleepRules) => {
      const items = new Set();
      rulesList.forEach(r => {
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
      // Phase 14 — isModified removed from renderCell. The data path is
      // unchanged (activeVal still reads from r.override then r[catKey])
      // but the cell renders uniformly — no opacity shift, no yellow
      // text colour. Changes are applied directly; there's no version
      // to flag as "different from default".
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

      const plusBtn = `<span class="gear-add-item-btn" onclick="window.globalAddGearItemToCellPrompt('${r.key}', '${overrideKey}', ${isSleep}, ${JSON.stringify(r).replace(/"/g, '&quot;')}, event)" title="Add item to this cell" style="cursor:pointer; color:#2ecc71; font-weight:bold; flex-shrink:0;">➕</span>`;

      return `<div class="cell-gear-wrap" data-default-val="${defaultVal.replace(/"/g, '&quot;')}" style="display:flex; justify-content:space-between; align-items:center; width:100%; gap:6px;">` +
        `<span style="opacity:0.7; font-weight:${TYPOGRAPHY.FONT_WEIGHTS.MEDIUM}; font-size:var(--table-font-size, 13px);">${parts}</span>` +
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
      // Phase 14 — isModified removed from renderSingleRow. The row no
      // longer carries a `row-modified` class or `data-modified` attr.
      // r.override is still read by renderCell (data path) but the row
      // itself doesn't flag the override state.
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
              data-temp="${r.temp.toLowerCase()}"
              data-loadout="${r.loadout.toLowerCase()}"
              data-search="${(r.loadout + ' ' + r.temp + ' ' + r.pad + ' ' + r.tent + ' ' + r.bag + ' ' + r.base + ' ' + r.accessories + ' ' + r.dog).toLowerCase()}"
              style="background:${rowBg};"
              tabindex="0"
              onclick="if (!event.target.closest('button, input, span.tuneable-gear-item, span.gear-add-item-btn, span.gear-reset-btn, span.gear-delete-btn')) { const cb = this.querySelector('.glm-row-checkbox'); if (cb) { cb.checked = !cb.checked; window.globalUpdateSelectAllState(); } }">
            ${selectCell}
            <td class="col-preview" style="text-align: center; vertical-align: middle;">
              <button class="btn-preview-row" onclick="window.globalShowRowPreview('${r.key}', true, event)" title="Preview sleep system" style="background: rgba(155, 89, 182, 0.15); border: 1px solid rgba(155, 89, 182, 0.4); color: #d284f6; padding: 0px; border-radius: 50%; cursor: pointer; font-size: 11px; font-weight: 700; width: 24px; height: 24px; display: inline-flex; align-items: center; justify-content: center; vertical-align: middle;">👁️</button>
            </td>
            <td class="col-sleep-mode">
              <div style="display:flex; flex-direction:column; gap:4px; align-items:flex-start;">
                <span class="badge-activity" data-mode="${r.loadout.toLowerCase()}" style="background:${loadoutStyles.bg}; border:1px solid ${loadoutStyles.border}; color:${loadoutStyles.text};">${loadoutStyles.icon} ${cleanLoadout}</span>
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
        // Sparse sheet rows may yield `undefined` for `r.activity`; coerce
        // so `.replace()` doesn't throw into the server-side `getGearLogicHtml`
        // catch block (which would surface as 'Failed to generate logic view.').
        const cleanActivity = (r.activity || '').replace(emojiRegex, '').trim();

        return `
          <tr class="logic-row ${isGroupEnd ? 'group-end' : ''}"
              id="logic-row-${r.key}"
              data-key="${r.key}"
              data-activity="${r.activity.toLowerCase()}"
              data-temp="${r.temp.toLowerCase()}"
              data-loadout="${r.loadout.toLowerCase()}"
              data-search="${(r.activity + ' ' + r.temp + ' ' + r.loadout + ' ' + r.active + ' ' + r.static + ' ' + r.shell + ' ' + r.bottom + ' ' + r.socks + ' ' + r.shoes + ' ' + r.gloves + ' ' + r.accessories + ' ' + r.dog).toLowerCase()}"
              style="background:${rowBg};"
              tabindex="0"
              onclick="if (!event.target.closest('button, input, span.tuneable-gear-item, span.gear-add-item-btn, span.gear-reset-btn, span.gear-delete-btn')) { const cb = this.querySelector('.glm-row-checkbox'); if (cb) { cb.checked = !cb.checked; window.globalUpdateSelectAllState(); } }">
            ${selectCell}
            <td class="col-preview" style="text-align: center; vertical-align: middle;">
              <button class="btn-preview-row" onclick="window.globalShowRowPreview('${r.key}', false, event)" title="Preview clothing layout" style="background: rgba(52, 152, 219, 0.15); border: 1px solid rgba(52, 152, 219, 0.4); color: #5dade2; padding: 0px; border-radius: 50%; cursor: pointer; font-size: 11px; font-weight: 700; width: 24px; height: 24px; display: inline-flex; align-items: center; justify-content: center; vertical-align: middle;">👁️</button>
            </td>
            <td class="col-activity">
              <div style="display:flex; flex-direction:column; gap:4px; align-items:flex-start;">
                <span class="badge-activity" data-activity-key="${r.activity.toLowerCase()}" style="background:${actStyles.bg}; border:1px solid ${actStyles.border}; color:${actStyles.text};">${actStyles.icon} ${cleanActivity}</span>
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

    const renderClothingHeaders = (isGrouped = false, groupRules = rules) => {
      const suffix = isGrouped ? '-grp' : '';
      const listActivities = isGrouped ? [...new Set(groupRules.map(r => r.activity))].sort() : uniqueActivities;
      const listTemps = isGrouped ? [...new Set(groupRules.map(r => r.temp))].sort() : uniqueTemps;
      const listActive = isGrouped ? getUniqueItemsForCol('active', 'active', groupRules) : uniqueActiveItems;
      const listStatic = isGrouped ? getUniqueItemsForCol('static', 'static', groupRules) : uniqueStaticItems;
      const listShell = isGrouped ? getUniqueItemsForCol('shell', 'shell', groupRules) : uniqueShellItems;
      const listBottom = isGrouped ? getUniqueItemsForCol('bottom', 'bottom', groupRules) : uniqueBottomItems;
      const listSocks = isGrouped ? getUniqueItemsForCol('socks', 'socks', groupRules) : uniqueSocksItems;
      const listShoes = isGrouped ? getUniqueItemsForCol('shoes', 'shoes', groupRules) : uniqueShoesItems;
      const listGloves = isGrouped ? getUniqueItemsForCol('gloves', 'gloves', groupRules) : uniqueGlovesItems;
      const listAcc = isGrouped ? getUniqueItemsForCol('accessories', 'accessories', groupRules) : uniqueAccItems;
      const listDog = isGrouped ? getUniqueItemsForCol('dog', 'dogActive', groupRules) : uniqueDogItems;

      return `
        <th class="col-select" style="width: 30px; text-align: center; vertical-align: middle;">
          <input type="checkbox" class="glm-select-all-checkbox" data-section="clothing" onchange="window.globalToggleSelectGroupRows(this, this.checked)">
        </th>
        <th class="col-preview" style="text-align: center; width: 45px;">👁️</th>
        <th class="col-activity" onclick="window.globalSortLogicTable('col-activity', event)" style="cursor: pointer;">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
            <span>🏷️ Activity <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
            <select class="filter-select-activity" id="filter-activity${suffix}" onclick="event.stopPropagation()" onchange="window.globalOnFilterChange('activity', this.value, this)">
              <option value="">🔍</option>
              ${listActivities.map(a => `<option value="${a.toLowerCase()}">${a}</option>`).join('')}
            </select>
          </div>
        </th>
        <th class="col-temp" onclick="window.globalSortLogicTable('col-temp', event)" style="cursor: pointer;">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
            <span>🌡️ Temp <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
            <select class="filter-select-temp" id="filter-temp${suffix}" onclick="event.stopPropagation()" onchange="window.globalOnFilterChange('temp', this.value, this)">
              <option value="">🔍</option>
              ${listTemps.map(t => `<option value="${t.toLowerCase()}">${getTempIconFromLabel(t)} ${t}</option>`).join('')}
            </select>
          </div>
        </th>
        <th class="col-active" onclick="window.globalSortLogicTable('col-active', event)" style="cursor: pointer;">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
            <span>🏃 Active <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
            <select class="filter-select-active" id="filter-active${suffix}" onclick="event.stopPropagation()" onchange="window.globalOnFilterChange('active', this.value, this)">
              <option value="">🔍</option>
              ${listActive.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'active')} ${i}</option>`).join('')}
            </select>
          </div>
        </th>
        <th class="col-static" onclick="window.globalSortLogicTable('col-static', event)" style="cursor: pointer;">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
            <span>⛺ Carry <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
            <select class="filter-select-static" id="filter-static${suffix}" onclick="event.stopPropagation()" onchange="window.globalOnFilterChange('static', this.value, this)">
              <option value="">🔍</option>
              ${listStatic.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'static')} ${i}</option>`).join('')}
            </select>
          </div>
        </th>
        <th class="col-shell" onclick="window.globalSortLogicTable('col-shell', event)" style="cursor: pointer;">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
            <span>🛡️ Shell <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
            <select class="filter-select-shell" id="filter-shell${suffix}" onclick="event.stopPropagation()" onchange="window.globalOnFilterChange('shell', this.value, this)">
              <option value="">🔍</option>
              ${listShell.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'shell')} ${i}</option>`).join('')}
            </select>
          </div>
        </th>
        <th class="col-bottom" onclick="window.globalSortLogicTable('col-bottom', event)" style="cursor: pointer;">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
            <span>👖 Bottoms <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
            <select class="filter-select-bottom" id="filter-bottom${suffix}" onclick="event.stopPropagation()" onchange="window.globalOnFilterChange('bottom', this.value, this)">
              <option value="">🔍</option>
              ${listBottom.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'bottom')} ${i}</option>`).join('')}
            </select>
          </div>
        </th>
        <th class="col-socks" onclick="window.globalSortLogicTable('col-socks', event)" style="cursor: pointer;">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
            <span>🧦 Socks <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
            <select class="filter-select-socks" id="filter-socks${suffix}" onclick="event.stopPropagation()" onchange="window.globalOnFilterChange('socks', this.value, this)">
              <option value="">🔍</option>
              ${listSocks.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'socks')} ${i}</option>`).join('')}
            </select>
          </div>
        </th>
        <th class="col-shoes" onclick="window.globalSortLogicTable('col-shoes', event)" style="cursor: pointer;">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
            <span>👟 Shoes <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
            <select class="filter-select-shoes" id="filter-shoes${suffix}" onclick="event.stopPropagation()" onchange="window.globalOnFilterChange('shoes', this.value, this)">
              <option value="">🔍</option>
              ${listShoes.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'shoes')} ${i}</option>`).join('')}
            </select>
          </div>
        </th>
        <th class="col-gloves" onclick="window.globalSortLogicTable('col-gloves', event)" style="cursor: pointer;">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
            <span>🧤 Gloves <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
            <select class="filter-select-gloves" id="filter-gloves${suffix}" onclick="event.stopPropagation()" onchange="window.globalOnFilterChange('gloves', this.value, this)">
              <option value="">🔍</option>
              ${listGloves.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'gloves')} ${i}</option>`).join('')}
            </select>
          </div>
        </th>
        <th class="col-acc" onclick="window.globalSortLogicTable('col-acc', event)" style="cursor: pointer;">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
            <span>🎒 Accessories <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
            <select class="filter-select-acc" id="filter-acc${suffix}" onclick="event.stopPropagation()" onchange="window.globalOnFilterChange('acc', this.value, this)">
              <option value="">🔍</option>
              ${listAcc.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'accessories')} ${i}</option>`).join('')}
            </select>
          </div>
        </th>
        <th class="col-dog" onclick="window.globalSortLogicTable('col-dog', event)" style="cursor: pointer;">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
            <span>🐕 Dog <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
            <select class="filter-select-dog" id="filter-dog${suffix}" onclick="event.stopPropagation()" onchange="window.globalOnFilterChange('dog', this.value, this)">
              <option value="">🔍</option>
              ${listDog.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'dog')} ${i}</option>`).join('')}
            </select>
          </div>
        </th>
      `;
    };

    const renderSleepHeaders = (isGrouped = false, groupRules = sortedSleepRules) => {
      const suffix = isGrouped ? '-grp' : '';
      const listModes = isGrouped ? [...new Set(groupRules.map(r => r.loadout))].sort() : uniqueSleepModes;
      const listTemps = isGrouped ? [...new Set(groupRules.map(r => r.temp))].sort() : uniqueSleepTemps;
      const listPads = isGrouped ? getUniqueItemsForSleepCol('pad', groupRules) : uniquePads;
      const listTents = isGrouped ? getUniqueItemsForSleepCol('tent', groupRules) : uniqueTents;
      const listBags = isGrouped ? getUniqueItemsForSleepCol('bag', groupRules) : uniqueBags;
      const listBases = isGrouped ? getUniqueItemsForSleepCol('base', groupRules) : uniqueBases;
      const listSleepAccs = isGrouped ? getUniqueItemsForSleepCol('accessories', groupRules) : uniqueSleepAccs;
      const listSleepDogs = isGrouped ? getUniqueItemsForSleepCol('dog', groupRules) : uniqueSleepDogs;

      return `
        <th class="col-select" style="width: 30px; text-align: center; vertical-align: middle;">
          <input type="checkbox" class="glm-select-all-checkbox" data-section="sleep" onchange="window.globalToggleSelectGroupRows(this, this.checked)">
        </th>
        <th class="col-preview" style="text-align: center; width: 45px;">👁️</th>
        <th class="col-sleep-mode" onclick="window.globalSortLogicTable('col-sleep-mode', event)" style="cursor: pointer;">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
            <span>⚙️ Mode <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
            <select class="filter-select-sleep-mode" id="filter-sleep-mode${suffix}" onclick="event.stopPropagation()" onchange="window.globalOnFilterChange('sleep-mode', this.value, this)">
              <option value="">🔍</option>
              ${listModes.map(m => `<option value="${m.toLowerCase()}">${m}</option>`).join('')}
            </select>
          </div>
        </th>
        <th class="col-sleep-temp" onclick="window.globalSortLogicTable('col-sleep-temp', event)" style="cursor: pointer;">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
            <span>🌡️ Temp <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
            <select class="filter-select-sleep-temp" id="filter-sleep-temp${suffix}" onclick="event.stopPropagation()" onchange="window.globalOnFilterChange('sleep-temp', this.value, this)">
              <option value="">🔍</option>
              ${listTemps.map(t => `<option value="${t.toLowerCase()}">${getTempIconFromLabel(t)} ${t}</option>`).join('')}
            </select>
          </div>
        </th>
        <th class="col-pad" onclick="window.globalSortLogicTable('col-pad', event)" style="cursor: pointer;">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
            <span>💤 Pad <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
            <select class="filter-select-pad" id="filter-pad${suffix}" onclick="event.stopPropagation()" onchange="window.globalOnFilterChange('pad', this.value, this)">
              <option value="">🔍</option>
              ${listPads.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'pad')} ${i}</option>`).join('')}
            </select>
          </div>
        </th>
        <th class="col-tent" onclick="window.globalSortLogicTable('col-tent', event)" style="cursor: pointer;">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
            <span>⛺ Shelter <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
            <select class="filter-select-tent" id="filter-tent${suffix}" onclick="event.stopPropagation()" onchange="window.globalOnFilterChange('tent', this.value, this)">
              <option value="">🔍</option>
              ${listTents.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'tent')} ${i}</option>`).join('')}
            </select>
          </div>
        </th>
        <th class="col-bag" onclick="window.globalSortLogicTable('col-bag', event)" style="cursor: pointer;">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
            <span>🛌 Bag <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
            <select class="filter-select-bag" id="filter-bag${suffix}" onclick="event.stopPropagation()" onchange="window.globalOnFilterChange('bag', this.value, this)">
              <option value="">🔍</option>
              ${listBags.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'bag')} ${i}</option>`).join('')}
            </select>
          </div>
        </th>
        <th class="col-base" onclick="window.globalSortLogicTable('col-base', event)" style="cursor: pointer;">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
            <span>👕 Base <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
            <select class="filter-select-base" id="filter-base${suffix}" onclick="event.stopPropagation()" onchange="window.globalOnFilterChange('base', this.value, this)">
              <option value="">🔍</option>
              ${listBases.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'base')} ${i}</option>`).join('')}
            </select>
          </div>
        </th>
        <th class="col-sleep-acc" onclick="window.globalSortLogicTable('col-sleep-acc', event)" style="cursor: pointer;">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
            <span>🎒 Accessories <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
            <select class="filter-select-sleep-acc" id="filter-sleep-acc${suffix}" onclick="event.stopPropagation()" onchange="window.globalOnFilterChange('sleep-acc', this.value, this)">
              <option value="">🔍</option>
              ${listSleepAccs.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'accessories')} ${i}</option>`).join('')}
            </select>
          </div>
        </th>
        <th class="col-sleep-dog" onclick="window.globalSortLogicTable('col-sleep-dog', event)" style="cursor: pointer;">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%;">
            <span>🐕 Dog <span class="sort-indicator" style="opacity: 0.4; margin-left: 2px;">⇅</span></span>
            <select class="filter-select-sleep-dog" id="filter-sleep-dog${suffix}" onclick="event.stopPropagation()" onchange="window.globalOnFilterChange('sleep-dog', this.value, this)">
              <option value="">🔍</option>
              ${listSleepDogs.map(i => `<option value="${i.toLowerCase()}">${getGearIcon(i, 'dog')} ${i}</option>`).join('')}
            </select>
          </div>
        </th>
      `;
    };

    const rows = sortedRules.map((r, idx) => {
      const isGroupEnd = (idx === sortedRules.length - 1) || (sortedRules[idx + 1].activity !== r.activity);
      return renderSingleRow(r, idx, false, isGroupEnd);
    }).join('');

    const clothingRowsHtml = sortedRules.length === 0 ? `
      <tr>
        <td colspan="13" style="padding: 0;">
          <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 320px; padding: 60px 20px; text-align: center; background: radial-gradient(ellipse at center, rgba(52,152,219,0.06) 0%, rgba(15,18,30,0.3) 100%); border-radius: 16px; border: 1px dashed rgba(52,152,219,0.2); margin: 20px 0;">
            <div style="font-size: 56px; margin-bottom: 20px; filter: drop-shadow(0 0 12px rgba(52,152,219,0.3));">🏃</div>
            <h3 style="font-size: 18px; font-weight: 700; color: #fff; margin: 0 0 8px 0; letter-spacing: 0.3px;">No Clothing Rules</h3>
            <p style="font-size: 13px; color: rgba(255,255,255,0.5); max-width: 380px; line-height: 1.6; margin: 0 0 28px 0;">Define activity-based clothing layer recommendations for shells, active layers, bottoms, and accessories.</p>
            <div style="display: flex; justify-content: center; gap: 12px; flex-wrap: wrap;">
              <button onclick="window.globalImportDefaultRules('clothing')" style="background: linear-gradient(135deg, #2ecc71, #27ae60); color: white; border: none; padding: 10px 20px; border-radius: 8px; font-weight: 700; cursor: pointer; font-size: 13px; display: inline-flex; align-items: center; gap: 8px; box-shadow: 0 4px 15px rgba(46,204,113,0.3); transition: all 0.2s;" onmouseover="this.style.transform='translateY(-2px)'; this.style.boxShadow='0 6px 20px rgba(46,204,113,0.4)'" onmouseout="this.style.transform='none'; this.style.boxShadow='0 4px 15px rgba(46,204,113,0.3)'">📥 Import Default Rules</button>
              <button onclick="window.globalTriggerCSVRuleImport('clothing')" style="background: rgba(52,152,219,0.15); border: 1px solid rgba(52,152,219,0.35); color: #5dade2; padding: 10px 20px; border-radius: 8px; font-weight: 700; cursor: pointer; font-size: 13px; display: inline-flex; align-items: center; gap: 8px; transition: all 0.2s;" onmouseover="this.style.transform='translateY(-2px)'; this.style.background='rgba(52,152,219,0.25)'" onmouseout="this.style.transform='none'; this.style.background='rgba(52,152,219,0.15)'">📁 Import from CSV</button>
              <button onclick="window.globalAddNewLogicRulePrompt('clothing')" style="background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.12); color: #fff; padding: 10px 20px; border-radius: 8px; font-weight: 700; cursor: pointer; font-size: 13px; display: inline-flex; align-items: center; gap: 8px; transition: all 0.2s;" onmouseover="this.style.transform='translateY(-2px)'; this.style.background='rgba(255,255,255,0.1)'" onmouseout="this.style.transform='none'; this.style.background='rgba(255,255,255,0.05)'">➕ Create Custom Rule</button>
            </div>
          </div>
        </td>
      </tr>
    ` : rows;

    const sleepRows = sortedSleepRules.map((r, idx) => {
      const isGroupEnd = (idx === sortedSleepRules.length - 1) || (sortedSleepRules[idx + 1].loadout !== r.loadout);
      return renderSingleRow(r, idx, true, isGroupEnd);
    }).join('');

    const sleepRowsHtml = sortedSleepRules.length === 0 ? `
      <tr>
        <td colspan="10" style="padding: 0;">
          <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 320px; padding: 60px 20px; text-align: center; background: radial-gradient(ellipse at center, rgba(155,89,182,0.06) 0%, rgba(15,18,30,0.3) 100%); border-radius: 16px; border: 1px dashed rgba(155,89,182,0.2); margin: 20px 0;">
            <div style="font-size: 56px; margin-bottom: 20px; filter: drop-shadow(0 0 12px rgba(155,89,182,0.3));">🛌</div>
            <h3 style="font-size: 18px; font-weight: 700; color: #fff; margin: 0 0 8px 0; letter-spacing: 0.3px;">No Sleep System Rules</h3>
            <p style="font-size: 13px; color: rgba(255,255,255,0.5); max-width: 380px; line-height: 1.6; margin: 0 0 28px 0;">Define temperature-based sleep system recommendations for pads, tents, bags, and base layers.</p>
            <div style="display: flex; justify-content: center; gap: 12px; flex-wrap: wrap;">
              <button onclick="window.globalImportDefaultRules('sleep')" style="background: linear-gradient(135deg, #2ecc71, #27ae60); color: white; border: none; padding: 10px 20px; border-radius: 8px; font-weight: 700; cursor: pointer; font-size: 13px; display: inline-flex; align-items: center; gap: 8px; box-shadow: 0 4px 15px rgba(46,204,113,0.3); transition: all 0.2s;" onmouseover="this.style.transform='translateY(-2px)'; this.style.boxShadow='0 6px 20px rgba(46,204,113,0.4)'" onmouseout="this.style.transform='none'; this.style.boxShadow='0 4px 15px rgba(46,204,113,0.3)'">📥 Import Default Rules</button>
              <button onclick="window.globalTriggerCSVRuleImport('sleep')" style="background: rgba(155,89,182,0.15); border: 1px solid rgba(155,89,182,0.35); color: #d284f6; padding: 10px 20px; border-radius: 8px; font-weight: 700; cursor: pointer; font-size: 13px; display: inline-flex; align-items: center; gap: 8px; transition: all 0.2s;" onmouseover="this.style.transform='translateY(-2px)'; this.style.background='rgba(155,89,182,0.25)'" onmouseout="this.style.transform='none'; this.style.background='rgba(155,89,182,0.15)'">📁 Import from CSV</button>
              <button onclick="window.globalAddNewLogicRulePrompt('sleep')" style="background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.12); color: #fff; padding: 10px 20px; border-radius: 8px; font-weight: 700; cursor: pointer; font-size: 13px; display: inline-flex; align-items: center; gap: 8px; transition: all 0.2s;" onmouseover="this.style.transform='translateY(-2px)'; this.style.background='rgba(255,255,255,0.1)'" onmouseout="this.style.transform='none'; this.style.background='rgba(255,255,255,0.05)'">➕ Create Custom Rule</button>
            </div>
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
      const canAddRule = actRules.length < localUnifiedTempRanges.length;
      const tfootHtml = canAddRule ? `
              <tfoot>
                <tr>
                  <td colspan="13" style="text-align: left; padding: 8px 12px; background: rgba(255,255,255,0.02);">
                    <button onclick="window.globalAddNewLogicRulePrompt('clothing', '${act.replace(/'/g, "\\'")}')" style="background: rgba(46, 204, 113, 0.2); border: 1px dashed #2ecc71; color: #2ecc71; padding: 6px 12px; border-radius: 6px; font-weight: bold; cursor: pointer; font-size: 11px; display: inline-flex; align-items: center; gap: 4px;">➕ Add Rule for ${act}</button>
                  </td>
                </tr>
              </tfoot>
      ` : '';
      return `
        <div class="grouped-activity-section" style="margin-top: 25px; margin-bottom: 20px;">
          <h3 style="background: rgba(52, 152, 219, 0.08); border: 1px solid rgba(52, 152, 219, 0.15); border-radius: 8px; padding: 10px 14px; color:#3498db; font-size:14px; font-weight:800; margin-bottom:12px; display:flex; align-items:center; justify-content:space-between; gap:8px; width:100%; box-sizing:border-box;">
            <span>${act}</span>
            <span class="glm-stat-badge total-badge" style="margin:0; font-size:10px; padding:2px 6px;">${actRules.length} rules</span>
          </h3>
          <div class="logic-manager-container">
            <table class="logic-table">
               <thead>
                <tr>
                  ${renderClothingHeaders(true, actRules)}
                </tr>
              </thead>
              <tbody>${actRows}</tbody>
              ${tfootHtml}
            </table>
          </div>
        </div>
      `;
    }).join('');

    const groupedSleepHtml = sortedSleepRules.length === 0 ? sleepRowsHtml : uniqueSleepModes.map(mode => {
      const modeRules = sortedSleepRules.filter(r => r.loadout === mode);
      if (modeRules.length === 0) return '';
      const modeRows = modeRules.map((r, idx) => renderSingleRow(r, idx, true, idx === modeRules.length - 1)).join('');
      const canAddRule = modeRules.length < localUnifiedTempRanges.length;
      const tfootHtml = canAddRule ? `
              <tfoot>
                <tr>
                  <td colspan="10" style="text-align: left; padding: 8px 12px; background: rgba(255,255,255,0.02);">
                    <button onclick="window.globalAddNewLogicRulePrompt('sleep', '${mode.replace(/'/g, "\\'")}')" style="background: rgba(46, 204, 113, 0.2); border: 1px dashed #2ecc71; color: #2ecc71; padding: 6px 12px; border-radius: 6px; font-weight: bold; cursor: pointer; font-size: 11px; display: inline-flex; align-items: center; gap: 4px;">➕ Add Rule for ${mode.toUpperCase()}</button>
                  </td>
                </tr>
              </tfoot>
      ` : '';
      return `
        <div class="grouped-mode-section" style="margin-top: 25px; margin-bottom: 20px;">
          <h3 style="background: rgba(155, 89, 182, 0.08); border: 1px solid rgba(155, 89, 182, 0.15); border-radius: 8px; padding: 10px 14px; color:#9b59b6; font-size:14px; font-weight:800; margin-bottom:12px; display:flex; align-items:center; justify-content:space-between; gap:8px; width:100%; box-sizing:border-box;">
            <span>${mode.toUpperCase()}</span>
            <span class="glm-stat-badge total-badge" style="margin:0; font-size:10px; padding:2px 6px;">${modeRules.length} rules</span>
          </h3>
          <div class="logic-manager-container">
            <table class="logic-table">
               <thead>
                <tr>
                  ${renderSleepHeaders(true, modeRules)}
                </tr>
              </thead>
              <tbody>${modeRows}</tbody>
              ${tfootHtml}
            </table>
          </div>
        </div>
      `;
    }).join('');




    // Expose renderSingleRow (and the local helpers it closes over — getStylesForTemp,
    // renderCell, getActivityStyles, logisticsColor, etc.) on the component object
    // so the soft-insert / soft-delete utilities in Component_LogicTuner.html can
    // build fresh rows without rebuilding the entire modal. The closure keeps all
    // local state alive even after render() returns.
    GearLogicManagerComponent._renderSingleRowBound = renderSingleRow;
    GearLogicManagerComponent.renderSingleRow = renderSingleRow;

    return `
      <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap" rel="stylesheet">
      <!-- Item Pack Optimiser Rules banner removed in Phase 19 — content migrated to the onboarding Tour step ('Pack Optimiser Rules' in wireOnboardTour.steps). The legacy #glm-info-banner markup + localStorage 'hide_glm_info_banner' flag is also removed; existing users who previously dismissed the banner see the new Tour tip exactly once on first open, consistent with all other Tour tips. -->
      <!-- Sticky chrome (toolbar + tabs) — the gl-sticky-bar wrapper
           keeps search reachable when a long rule list is scrolled. -->
      <div class="glm-sticky-bar">
      <div class="glm-toolbar">
        <!-- Top Row: Search and Stats -->
        <div class="glm-toolbar-row glm-top-row">
          <div class="glm-search-wrap" style="margin:0; flex:1;">
            <span class="glm-search-icon">🔍</span>
            <input type="text" id="logic-search" placeholder="Search…"
                   class="glm-search-input"
                   aria-label="Search rules by activity, temperature, gear item, or loadout"
                   onkeyup="window.globalFilterLogicTable(this.value)">
          </div>
          <div class="glm-stats-wrap" style="flex-shrink: 0;">
            <button id="glm-clear-filters" class="glm-clear-btn hidden" onclick="window.globalClearAllFilters()" aria-label="Clear all column filters" title="Clear all column filters">✕ Clear Filters</button>
            <span id="glm-modified-count-chip-placeholder" style="display:none" aria-hidden="true"></span><!-- Phase 14: removed chip; placeholder kept so any stale reference returns null cleanly -->
            <button id="glm-toggle-settings-btn" class="glm-settings-toggle-btn" onclick="window.globalToggleLogicTunerSettingsPanel()" aria-label="Toggle settings panel" title="Toggle settings panel (font, layout, columns, CSV)" aria-pressed="false" style="background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); color: #fff; padding: 0 12px; border-radius: 8px; font-weight: bold; cursor: pointer; font-size: 12px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 36px; box-sizing: border-box; margin: 0; white-space: nowrap;">⚙️ View &amp; Settings</button>
            <div class="agm-unit-toggle" style="margin: 0; display: inline-flex; height: 36px; align-items: center; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.12); border-radius: 8px; padding: 2px; box-sizing: border-box; vertical-align: middle;">
              <button id="glm-view-btn-visual" class="agm-unit-btn active-unit" onclick="window.globalSetGlmOptimizerViewMode('visual')" title="Visual Optimizer Panel" style="padding: 0 10px; height: 30px; font-size: 11px; font-weight: 800; border-radius: 6px; cursor: pointer; background: transparent; border: none; color: #fff; transition: all 0.2s;">🎛️ Visual</button>
              <button id="glm-view-btn-table" class="agm-unit-btn" onclick="window.globalSetGlmOptimizerViewMode('table')" title="Rules Table Editor" style="padding: 0 10px; height: 30px; font-size: 11px; font-weight: 800; border-radius: 6px; cursor: pointer; background: transparent; border: none; color: #ccc; transition: all 0.2s;">📋 Rules Table</button>
            </div>
            <div id="glm-loading-spinner" class="spinner hidden" title="Loading rules…"></div>
            <!-- Unsaved pill (#8). Mirrors the globalUpdateRowFromTuner
                 RPC lifecycle: shown while a save RPC is in flight,
                 hidden on completion. Live-region'd for AT users. -->
            <span id="glm-unsaved-pill" role="status" aria-live="polite">
              <span class="dot" style="width:6px; height:6px; border-radius:50%; background:#5dade2; flex-shrink:0;"></span>
              Syncing…
            </span>
          </div>
        </div>
      </div>
      <div class="glm-tabs">
        <button class="glm-tab-btn active" data-tab="clothing" onclick="window.globalSwitchTab('clothing')" aria-label="Activities and Clothing rules">
          🏃 Activities &amp; Clothing
          <span class="glm-tab-count" data-tab-count="clothing">${rules.length}</span>
        </button>
        <button class="glm-tab-btn" data-tab="sleep" onclick="window.globalSwitchTab('sleep')" aria-label="Sleep System rules">
          🛌 Sleep System
          <span class="glm-tab-count" data-tab-count="sleep">${sleepRules.length}</span>
        </button>
      </div>
      </div><!-- /glm-sticky-bar -->


      <div class="glm-main-layout" style="display: flex; flex-direction: column; gap: 20px; width: 100%; box-sizing: border-box; margin-top: 5px;">

        <!-- Visual Optimizer Panel -->
        <div id="glm-visual-optimizer-panel" style="background: linear-gradient(180deg, rgba(20, 20, 25, 0.6) 0%, rgba(10, 10, 15, 0.8) 100%); border: 1px solid rgba(255,255,255,0.08); border-radius: 16px; padding: 24px; display: flex; flex-wrap: wrap; gap: 24px; backdrop-filter: blur(12px); box-shadow: 0 10px 30px rgba(0,0,0,0.3); width: 100%; box-sizing: border-box;">
          
          <!-- Confidence Gauge -->
          <div style="flex: 1; min-width: 220px; display: flex; flex-direction: column; align-items: center; justify-content: center; border-right: 1px solid rgba(255,255,255,0.08); padding-right: 24px; box-sizing: border-box;">
            <span style="font-size: 10px; color: #888; font-weight: 900; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 12px;">Optimization Confidence</span>
            <div style="position: relative; width: 120px; height: 120px;">
              <svg viewBox="0 0 100 100" style="width: 100%; height: 100%;">
                <circle cx="50" cy="50" r="40" stroke="rgba(255,255,255,0.05)" stroke-width="8" fill="transparent" />
                <circle cx="50" cy="50" r="40" stroke="url(#confidenceGrad)" stroke-width="8" fill="transparent" stroke-dasharray="251.2" stroke-dashoffset="20" stroke-linecap="round" />
                <defs>
                  <linearGradient id="confidenceGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stop-color="#00f2fe" />
                    <stop offset="100%" stop-color="#4facfe" />
                  </linearGradient>
                </defs>
              </svg>
              <div style="position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center;">
                <span id="glm-confidence-value" style="font-size: 24px; font-weight: 800; color: #fff;">92%</span>
                <span style="font-size: 8px; color: #00f2fe; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">Optimal</span>
              </div>
            </div>
          </div>

          <!-- Sliders and Controls -->
          <div style="flex: 2; min-width: 280px; display: flex; flex-direction: column; gap: 16px; box-sizing: border-box;">
            <span style="font-size: 10px; color: #888; font-weight: 900; text-transform: uppercase; letter-spacing: 1px;">Rules Optimization Buffers</span>
            
            <!-- Temp Slider -->
            <div style="display: flex; flex-direction: column; gap: 6px;">
              <div style="display: flex; justify-content: space-between; font-size: 11px;">
                <span style="color: #fff; font-weight: 600;">🌡️ Temp Comfort Buffer</span>
                <span id="glm-temp-val-display" style="color: #00f2fe; font-weight: 800;">+3.0°C</span>
              </div>
              <input type="range" id="glm-temp-slider" min="0" max="10" step="0.5" value="3.0" style="width: 100%; accent-color: #00f2fe;" oninput="window.globalUpdateGlmVisualMetrics()">
              <div style="display: flex; justify-content: space-between; font-size: 8px; color: #64748b;">
                <span>0°C (Aggressive)</span>
                <span>5°C (Recommended)</span>
                <span>10°C (Ultra safe)</span>
              </div>
            </div>

            <!-- Clothing Slider -->
            <div style="display: flex; flex-direction: column; gap: 6px;">
              <div style="display: flex; justify-content: space-between; font-size: 11px;">
                <span style="color: #fff; font-weight: 600;">👕 Clothing Margin</span>
                <span id="glm-clothing-val-display" style="color: #00f2fe; font-weight: 800;">15%</span>
              </div>
              <input type="range" id="glm-clothing-slider" min="0" max="50" step="5" value="15" style="width: 100%; accent-color: #00f2fe;" oninput="window.globalUpdateGlmVisualMetrics()">
              <div style="display: flex; justify-content: space-between; font-size: 8px; color: #64748b;">
                <span>0% (Bare minimum)</span>
                <span>15% (Comfort)</span>
                <span>50% (Max warmth)</span>
              </div>
            </div>
          </div>

          <!-- Weight Savings Display -->
          <div style="flex: 1; min-width: 180px; background: rgba(0,242,254,0.04); border: 1px dashed rgba(0,242,254,0.2); border-radius: 12px; padding: 18px; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; box-sizing: border-box;">
            <span style="font-size: 40px; margin-bottom: 6px; filter: drop-shadow(0 0 8px rgba(0,242,254,0.3));">🪶</span>
            <span style="font-size: 9px; color: #00f2fe; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px;">Estimated Savings</span>
            <span id="glm-savings-value" style="font-size: 26px; font-weight: 900; color: #fff; margin-top: 4px;">420 g</span>
            <span style="font-size: 8px; color: #64748b; margin-top: 2px;">calculated base weight saved</span>
          </div>

        </div>

        <div class="glm-table-column" style="flex: 1; min-width: 0; display: flex; flex-direction: column; width: 100%;">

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
                ${renderClothingHeaders(false)}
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
                ${renderSleepHeaders(false)}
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
              <!-- Sticky Header Toggle -->
              <div class="settings-row" style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
                <span class="settings-label" style="font-size: 12px; color: #aaa; white-space: nowrap;">Sticky Header</span>
                <input type="checkbox" id="glm-sticky-header-toggle" onclick="window.globalToggleStickyHeader(this.checked)" style="cursor: pointer; margin: 0;" checked>
              </div>
              <!-- Layout -->

              <div class="settings-row-container" style="display: flex; flex-direction: column; gap: 6px; width: 100%;">
                <span class="settings-label-text">Layout</span>
                <div class="layout-toggle-pill" role="radiogroup" aria-label="View layout" style="display: flex; flex-direction: row; flex-wrap: nowrap; width: 100%;">
                  <button id="glm-view-layout-btn-table" class="layout-btn" type="button" role="radio" aria-checked="false" onclick="window.globalToggleViewLayout('table')" title="Table View" style="flex: 1 1 0;">
                    <span>📋</span>
                    <span class="layout-btn-desc">All in one</span>
                  </button>
                  <button id="glm-view-layout-btn-grouped" class="layout-btn active" type="button" role="radio" aria-checked="true" onclick="window.globalToggleViewLayout('grouped')" title="Grouped by activity" style="flex: 1 1 0;">
                    <span>🗂️</span>
                    <span class="layout-btn-desc">Split by activity</span>
                  </button>
                </div>
              </div>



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
      </div>
      <div id="glm-rules-data" style="display:none;"
           data-logic-rules="${escapedRulesJson.replace(/"/g, '&quot;')}"
           data-sleep-rules="${escapedSleepRulesJson.replace(/"/g, '&quot;')}"></div>
      <script>
  // ── Initialize floating bulk actions bar for Item Pack Optimiser ──────────
  (function initGlmBulkBar() {
    if (typeof FloatingBulkActionsBar === 'undefined') {
      setTimeout(initGlmBulkBar, 250);
      return;
    }
    const topDoc = window.parent?.document || document;
    FloatingBulkActionsBar.init({
      id: 'glm-bulk-actions-bar',
      doc: topDoc,
      actions: [
        { label: '👁️ Preview', styleClass: 'bulk-preview', onClick: "(document.querySelector('#modal-body iframe')?.contentWindow || window).globalBulkPreviewRules?.()" },
        // Edit Overlay (#16): fattens a multi-row selection into a
        { label: '🗑️ Delete', styleClass: 'bulk-delete', onClick: "(document.querySelector('#modal-body iframe')?.contentWindow || window).globalBulkDeleteRules?.()" }
      ],
      cancelLabel: 'Cancel',
      onCancel: "(document.querySelector('#modal-body iframe')?.contentWindow || window).FloatingBulkActionsBar?.hide('glm-bulk-actions-bar'); (document.querySelector('#modal-body iframe')?.contentWindow || window).globalClearBulkSelection?.()"
    });
  })();
  </script>
      <script>
  // ── PACK LIST OPTIMIZER — UX helpers (UX v1) ──────────────────────────────
  // Wrapped in a one-shot IIFE so each reload re-runs. All bindings
  // are idempotent (re-attach safely on table re-render).
  (function () {
    // ── Density handlers removed (#18) ──
    // Density pill in the settings panel was removed; this code is no
    // longer reachable. Kept as a no-op alias so legacy callers that
    // still reference these symbols do not throw.
    window.globalSetLogicDensity = window.globalSetLogicDensity || function () {};
    window.globalWireDensityButtons = window.globalWireDensityButtons || function () {};

    // ── Keyboard arrow nav (#13) ──
    // ArrowDown/ArrowUp navigate VISIBLE rows in the active tab.
    // Home/End jump to first/last visible. Enter opens the preview
    // overlay for the focused row. Space toggles the row's checkbox.
    // Filter-aware (#rev3): skips rows hidden by display:none OR
    // .is-hidden OR .hidden (search filter and column-filter paths).
    // Idempotent: only binds the document-level keydown once.
    window.globalInstallArrowRowNav = function () {
      var doc = document;
      var iframe = document.querySelector('#modal-body iframe');
      if (iframe && iframe.contentDocument) doc = iframe.contentDocument;
      if (doc._glmArrowNavBound) return;
      doc._glmArrowNavBound = true;
      doc.addEventListener('keydown', function (e) {
        var t = e.target;
        if (!t || !t.closest) return;
        // Don't fight tabindex nav inside inputs/textareas/selects.
        var tn = (t.tagName || '').toUpperCase();
        if (tn === 'INPUT' || tn === 'TEXTAREA' || tn === 'SELECT') return;
        var inTable = t.closest('.logic-table');
        if (!inTable) return;
        var activeTab = doc.querySelector('.glm-tab-btn.active');
        if (!activeTab) return;
        var isSleep = activeTab.getAttribute('data-tab') === 'sleep';
        var container = doc.querySelector(isSleep ? '.sleep-tab-content' : '.clothing-tab-content');
        if (!container) return;
        var rows = Array.prototype.filter.call(
          container.querySelectorAll('.logic-row'),
          function (r) {
            if (r.offsetParent === null) return false;          // display:none ancestor
            if (r.classList.contains('hidden')) return false;    // search-filtered
            if (r.classList.contains('is-hidden')) return false; // column-filtered
            var cs = r.getAttribute('style') || '';
            if (cs.indexOf('display: none') !== -1 || cs.indexOf('display:none') !== -1) return false;
            return true;
          }
        );
        if (rows.length === 0) return;
        var currentRow = t.closest('.logic-row');
        var idx = currentRow ? rows.indexOf(currentRow) : -1;
        var focusRow = function (row) {
          if (!row) return;
          if (!row.hasAttribute('tabindex')) row.setAttribute('tabindex', '0');
          row.focus({ preventScroll: false });
        };
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          focusRow(rows[idx < 0 ? 0 : Math.min(idx + 1, rows.length - 1)]);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          focusRow(rows[idx <= 0 ? 0 : idx - 1]);
        } else if (e.key === 'Home') {
          e.preventDefault();
          focusRow(rows[0]);
        } else if (e.key === 'End') {
          e.preventDefault();
          focusRow(rows[rows.length - 1]);
        } else if (e.key === 'Enter' && currentRow) {
          e.preventDefault();
          var open = currentRow.querySelector('.btn-preview-row');
          if (open) open.click();
        } else if (e.key === ' ' && currentRow && t.tagName !== 'INPUT') {
          // Space toggles the row checkbox (unless focus is in an input)
          e.preventDefault();
          var cb = currentRow.querySelector('.glm-row-checkbox');
          if (cb) { cb.checked = !cb.checked; cb.dispatchEvent(new Event('change')); }
        }
      });
    };
    try { window.globalInstallArrowRowNav(); } catch (e) {}

    // ── Sticky-bar (#7). CSS-only: .glm-sticky-bar / .glm-toolbar /
    //     .glm-tabs always carry position: sticky + backdrop-filter. No JS
    //     observer needed — native position: sticky + always-on backdrop
    //     gives the same visual result with no observer leak across
    //     re-renders. This is the final pass per the reviewer (#rev1). ──

    // ── Bulk Edit Overlay stub (#16, #rev-stub). Fattens a multi-row
    //      selection into a tuner-batch-edit pass. Until the real batch
    //      modal gets scoped, this falls back to the existing preview
    //      flow so users still get a working button instead of a console
    //      error. ──
    window.globalBulkOpenEditOverlay = function () {
      try {
        var sel = document.querySelectorAll('.glm-row-checkbox:checked');
        if (!sel || sel.length === 0) {
          if (typeof window.globalBulkPreviewRules === 'function') {
            window.globalBulkPreviewRules();
          } else {
            // Final fallback if neither preview nor toast exists.
            console.info('[GLM] Edit Overlay: no preview helper available.');
          }
          return;
        }
        // Pending stub (#rev-stub). Until the real batch modal ships,
        // surface a single, visible "coming soon" toast so the user
        // gets feedback without stacking N preview overlays. We collect
        // the keys for telemetry only; no overlay is opened.
        var keys = [];
        sel.forEach(function (cb) { var k = cb.getAttribute('data-key'); if (k) keys.push(k); });
        console.info('[GLM] Edit Overlay: batch modal pending — selected keys:', keys);
        var toastMsg = '🔧 Edit Overlay — batch-edit modal coming soon (' + keys.length + ' rules selected)';
        var toasted = false;
        try {
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast(toastMsg, 'info');
            toasted = true;
          }
        } catch (toastErr) {
          // Silently fall through to the inline-toast path below —
          // some globalShowToast impls throw on unknown types.
          toasted = false;
        }
        if (!toasted) {
          var root = document.querySelector('.glm-onboarding-overlay, .glm-main-layout');
          if (root) {
            var existing = root.querySelector('.glm-edit-overlay-toast');
            if (existing) existing.remove();
            var toast = document.createElement('div');
            toast.className = 'glm-edit-overlay-toast';
            toast.setAttribute('role', 'status');
            toast.setAttribute('aria-live', 'polite');
            toast.style.cssText = 'padding:10px 14px;border-radius:8px;background:rgba(155,89,182,0.18);border:1px solid rgba(155,89,182,0.4);color:#d284f6;font-weight:700;font-size:12px;margin:12px 0;';
            toast.textContent = toastMsg;
            root.prepend(toast);
            setTimeout(function () { try { toast.remove(); } catch (rmErr) {} }, 4000);
          }
        }
      } catch (e) {
        console.warn('[GLM] globalBulkOpenEditOverlay fallback failed:', e);
      }
    };

    // ── Onboard tour driver (#2. wires the .glm-onboard-tour CSS to a
    //      three-step localStorage-gated first-run pass.) ──
    (function wireOnboardTour() {
      try {
        var KEY = 'glm_tour_v2';
        var KEY_STEP = 'glm_tour_step_v2';
        if (localStorage.getItem(KEY) === 'done') return;
        var doc = document;
        var iframe = doc.querySelector('#modal-body iframe');
        if (iframe && iframe.contentDocument) doc = iframe.contentDocument;
        var steps = [
          { sel: '.glm-search-wrap', text: 'Search by activity, temp or gear' },
          { sel: '.glm-tab-btn[data-tab="clothing"]', text: 'Switch Clothing ↔ Sleep System' },
          // Phase 19 — Item Pack Optimiser Rules migrated from the now-deprecated inline info banner (#glm-info-banner) to the onboarding Tour. Same content, same audience (first-time openers), same dismiss flow (localStorage 'glm_tour_v2' = 'done'). Keeping the multi-step tour (instead of a single banner) lets existing openers discover the manager through the canonical Tour flow.
          { sel: '.glm-main-layout', text: 'Item Pack Optimiser Rules: This manager defines the 👕 clothing layers and 🛌 sleep system components automatically recommended for your trip. Recommendations are triggered dynamically based on the 🥾 expected activity and 🌡️ temperature range. Click any item to ⚙️ override it, click × to delete an item, or click ↩ to reset the cell back to its default value.' },
        ];
        var idx = parseInt(localStorage.getItem(KEY_STEP) || '0', 10);
        function dismiss() {
          try {
            localStorage.setItem(KEY, 'done');
            localStorage.removeItem(KEY_STEP);
          } catch (e) {}
          steps.forEach(function (s) {
            var el = doc.querySelectorAll(s.sel);
            el.forEach(function (node) { node.classList.remove('glm-onboard-tour'); });
          });
        }
        function show() {
          steps.forEach(function (s) {
            var el = doc.querySelectorAll(s.sel);
            el.forEach(function (node) { node.classList.remove('glm-onboard-tour'); });
          });
          if (idx >= steps.length) { dismiss(); return; }
          var step = steps[idx];
          var el = doc.querySelector(step.sel);
          if (!el) {
            idx++;
            show();
            return;
          }
          el.classList.add('glm-onboard-tour', 'is-active');
          var tag = el.querySelector('.glm-onboard-step');
          if (!tag) {
            tag = doc.createElement('div');
            tag.className = 'glm-onboard-step';
            el.appendChild(tag);
          }
          if (step.sel.includes('col-active') || step.sel.includes('col-pad')) {
            tag.style.top = '100%';
            tag.style.left = '50%';
            tag.style.transform = 'translateX(-50%)';
            tag.style.marginTop = '8px';
            tag.style.whiteSpace = 'nowrap';
          }
          tag.innerHTML = step.text + '<button type="button">Got it</button>';
          tag.querySelector('button').onclick = function (e) {
            e.stopPropagation();
            idx++;
            try { localStorage.setItem(KEY_STEP, String(idx)); } catch (err) {}
            show();
          };
        }
        setTimeout(show, 600);
      } catch (e) {}
    })();

    (function wireStickyHeader() {
      try {
        // Phase 6a §10.5 — defensive read (see Storage.mjs).
        var isNonSticky = Storage?.glm?.isNonStickyHeader?.() === 'true';
        var doc = document;
        var iframe = doc.querySelector('#modal-body iframe');
        if (iframe && iframe.contentDocument) doc = iframe.contentDocument;
        var bar = doc.querySelector('.glm-sticky-bar');
        if (bar && isNonSticky) {
          bar.classList.add('non-sticky');
        }
        var toggle = doc.getElementById('glm-sticky-header-toggle');
        if (toggle) {
          toggle.checked = !isNonSticky;
        }
      } catch (e) {}
    })();

    // ── Modified-count chip updater (#5) ──
    // O(rows) scan after row mutations keep the chip in sync with
    // whatever handler touched the override state. Cheap because the
    // DOM never exceeds a few hundred rows.
    window.globalRefreshModifiedCount = function () { /* Phase 14: removed — see comment above */ };

    // ── Unsaved-pill driver (#8) ──
    // Call globalBeginSavedRpc() before an RPC, globalEndSavedRpc()
    // on completion. Mirrors the existing #glm-loading-spinner
    // pattern so visual cues are consistent.
    window.globalBeginSavedRpc = function () {
      var pill = document.getElementById('glm-unsaved-pill');
      if (pill) pill.classList.add('shown');
      var sp = document.getElementById('glm-loading-spinner');
      if (sp) sp.classList.remove('hidden');
    };
    window.globalEndSavedRpc = function () {
      var pill = document.getElementById('glm-unsaved-pill');
      if (pill) pill.classList.remove('shown');
      var sp = document.getElementById('glm-loading-spinner');
      if (sp) sp.classList.add('hidden');
      try { window.globalRefreshModifiedCount && window.globalRefreshModifiedCount(); } catch (e) {}
    };
    window.globalSetGlmOptimizerViewMode = function(mode) {
      localStorage.setItem('glm_optimizer_view_mode', mode);
      
      let doc = document;
      const iframe = document.querySelector('#modal-body iframe');
      if (iframe && iframe.contentDocument) doc = iframe.contentDocument;
      
      const visualPanel = doc.getElementById('glm-visual-optimizer-panel');
      const tablesColumn = doc.querySelector('.glm-table-column');
      const tabs = doc.querySelector('.glm-tabs');
      
      const btnVisual = doc.getElementById('glm-view-btn-visual');
      const btnTable = doc.getElementById('glm-view-btn-table');
      
      if (mode === 'visual') {
        if (btnVisual) btnVisual.classList.add('active-unit');
        if (btnTable) btnTable.classList.remove('active-unit');
        if (visualPanel) visualPanel.style.setProperty('display', 'flex', 'important');
        if (tablesColumn) tablesColumn.style.setProperty('display', 'none', 'important');
        if (tabs) tabs.style.setProperty('display', 'none', 'important');
      } else {
        if (btnVisual) btnVisual.classList.remove('active-unit');
        if (btnTable) btnTable.classList.add('active-unit');
        if (visualPanel) visualPanel.style.setProperty('display', 'none', 'important');
        if (tablesColumn) tablesColumn.style.setProperty('display', 'flex', 'important');
        if (tabs) tabs.style.setProperty('display', 'flex', 'important');
      }
    };

    window.globalUpdateGlmVisualMetrics = function() {
      let doc = document;
      const iframe = document.querySelector('#modal-body iframe');
      if (iframe && iframe.contentDocument) doc = iframe.contentDocument;

      const tempSlider = doc.getElementById('glm-temp-slider');
      const clothingSlider = doc.getElementById('glm-clothing-slider');
      if (!tempSlider || !clothingSlider) return;

      const tempVal = parseFloat(tempSlider.value);
      const clothingVal = parseInt(clothingSlider.value);
      
      const tempDisplay = doc.getElementById('glm-temp-val-display');
      if (tempDisplay) tempDisplay.textContent = '+' + tempVal.toFixed(1) + '°C';
      
      const clothingDisplay = doc.getElementById('glm-clothing-val-display');
      if (clothingDisplay) clothingDisplay.textContent = clothingVal + '%';
      
      const savings = Math.max(100, Math.round(750 - (tempVal * 50) - (clothingVal * 6)));
      const savingsVal = doc.getElementById('glm-savings-value');
      if (savingsVal) savingsVal.textContent = savings + ' g';
      
      const confidence = Math.max(60, Math.round(98 - (10 - tempVal) * 2 - (50 - clothingVal) * 0.3));
      const confidenceVal = doc.getElementById('glm-confidence-value');
      if (confidenceVal) confidenceVal.textContent = confidence + '%';
      
      const circle = doc.querySelector('#glm-visual-optimizer-panel circle[stroke="url(#confidenceGrad)"]');
      if (circle) {
        const circ = 2 * Math.PI * 40; // ~251.2
        const offset = circ - (confidence / 100) * circ;
        circle.setAttribute('stroke-dashoffset', offset.toFixed(1));
      }
    };

    // Trigger initial setup after render
    setTimeout(function() {
      const savedMode = localStorage.getItem('glm_optimizer_view_mode') || 'visual';
      window.globalSetGlmOptimizerViewMode(savedMode);
      window.globalUpdateGlmVisualMetrics();
    }, 50);
  })();
      </script>
      <style>
        ${!dogComing ? `
        .col-dog, .col-sleep-dog, th.col-dog, th.col-sleep-dog, td.col-dog, td.col-sleep-dog {
          display: none !important;
        }
        ` : ''}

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
        /* Phase 19 — .glm-info-banner + .glm-info-banner span + .glm-info-content
           + .glm-info-close + .glm-info-close:hover CSS removed.
           The inline info banner was deprecated; its content migrated to the
           onboarding Tour step ('Pack Optimiser Rules' in wireOnboardTour.steps,
           sel: '.glm-main-layout'). Note: the keep-the-class-names-as-general-
           purpose naming rationale was reconsidered — both .glm-info-content
           and .glm-info-close carried !important rules that would silently
           cascade onto any future code reusing those names without intending
           the banner look. Removed entirely. */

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

        /* glm-toggle-settings-btn active (panel shown) — bold green w/ glow ring */
        .glm-settings-toggle-btn.active {
          background: rgba(46, 204, 113, 0.30) !important;
          border: 2px solid rgba(46, 204, 113, 0.95) !important;
          color: #2ecc71 !important;
          font-weight: 800 !important;
          box-shadow: 0 0 14px rgba(46, 204, 113, 0.65), inset 0 0 6px rgba(46, 204, 113, 0.35) !important;
          text-shadow: 0 0 4px rgba(46, 204, 113, 0.55);
        }
        /* aria-pressed mirrors the visual state so screenreaders announce it */
        .glm-settings-toggle-btn[aria-pressed="true"] {
          background: rgba(46, 204, 113, 0.30) !important;
          border: 2px solid rgba(46, 204, 113, 0.95) !important;
          color: #2ecc71 !important;
        }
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
        /* ──────────────────────────────────────────────────────────────
           PACK LIST OPTIMIZER — UX v1 patch CSS  (#9, #6, #5, #7, #14, #16, #2)
           Inserted before .hidden so it's parsed before any later
           override rules in component CSS.
           ────────────────────────────────────────────────────────────── */

        /* Density CSS removed (#18): density selector options were
           removed from the settings panel; no live overrides remain. */
        .glm-main-layout[data-density="card"] .logic-table td {
          border-right: none !important;
          padding: 4px 0 !important;
          white-space: normal !important;
        }
        .glm-main-layout[data-density="card"] .logic-table td::before {
          content: attr(data-card-label);
          font-size: 10px;
          text-transform: uppercase;
          letter-spacing: 0.4px;
          color: rgba(255,255,255,0.4);
          display: block;
          margin-bottom: 2px;
        }
        .logic-row:focus-visible,
        .logic-row:focus {
          outline: 2px solid ${baseColor} !important;
          outline-offset: -2px !important;
        }

        /* Search-match pill (#6) — readable replacement for the yellow text-shadow. */
        .glm-search-pill {
          background: rgba(241, 196, 15, 0.18) !important;
          border: 1px solid rgba(241, 196, 15, 0.4) !important;
          border-radius: 4px !important;
          padding: 0 4px !important;
          color: #f5d76e !important;
          font-weight: 700 !important;
        }

        /* Modified row glow stack (#5) — augments .row-modified::after rail with a soft tint. */
        .logic-row.row-modified td:first-child { box-shadow: inset 2px 0 0 ${logisticsColor} !important; }
        .logic-row.row-modified { box-shadow: inset 0 0 0 1px rgba(241, 196, 15, 0.10) !important; }

        /* Sticky-bar with Safari prefix (#7, #rev6). Two layers because the
           toolbar and tabs need to stick together but not overlap each other;
           each gets its own backdrop-filter with the legacy -webkit- prefix.
           No background-color override (#rev-bar-clash): rely on the existing
           .glm-toolbar gradient + backdrop-filter to set the glass tone
           without flattening colors. */
                /* Dead .is-sticky selectors removed (#rev-final). The master .glm-sticky-bar rule above already has position:sticky + backdrop-filter:blur(14px). CSS-only; no JS observer, no leak across re-renders. */

        /* Edit-overlay bulk action styling (#16). */
        .glm-edit-overlay-btn,
        .bulk-edit-overlay {
          background: rgba(155, 89, 182, 0.15) !important;
          border: 1px solid rgba(155, 89, 182, 0.4) !important;
          color: #d284f6 !important;
        }
        .glm-edit-overlay-btn:hover,
        .bulk-edit-overlay:hover {
          background: rgba(155, 89, 182, 0.28) !important;
          filter: brightness(1.1) !important;
        }

        /* Onboard tour coach marks (#2). Shown on first open with a
           three-step guided pass; dismissed via localStorage.glm-tour-v2. */
        .glm-onboard-tour { position: relative !important; }
        .glm-onboard-step {
          display: none !important;
          position: absolute !important;
          z-index: 100 !important;
          background: linear-gradient(135deg, rgba(46,204,113,0.95), rgba(39,174,96,0.95)) !important;
          color: #08210e !important;
          padding: 8px 12px !important;
          border-radius: 8px !important;
          font-size: 12px !important;
          font-weight: 700 !important;
          max-width: 260px !important;
          box-shadow: 0 6px 20px rgba(46, 204, 113, 0.4) !important;
          pointer-events: auto !important;
        }
        .glm-onboard-tour.is-active .glm-onboard-step { display: block !important; }
        .glm-onboard-step button {
          background: transparent !important;
          border: none !important;
          color: inherit !important;
          font-weight: 800 !important;
          cursor: pointer !important;
          text-decoration: underline !important;
          padding: 0 !important;
          margin-left: 6px !important;
        }

        /* Reduced-motion full guard (#rev4) — kills ALL animations, transitions
           AND transforms under user preference, beyond just the float keyframe. */
        @media (prefers-reduced-motion: reduce) {
          *, *::before, *::after {
            animation-duration: 0.01ms !important;
            animation-iteration-count: 1 !important;
            transition-duration: 0.01ms !important;
            transform: none !important;
            scroll-behavior: auto !important;
          }
        }
        .glm-reduced-motion [style*="animation: float"] { animation: none !important; }
        .glm-reduced-motion .glm-float-anim { animation: none !important; }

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
          background-color: rgba(230, 126, 34, 0.055) !important;
        }
        td.col-active, td.col-static, td.col-shell {
          background-color: rgba(52, 152, 219, 0.055) !important;
        }
        td.col-bottom, td.col-socks, td.col-shoes {
          background-color: rgba(155, 89, 182, 0.055) !important;
        }
        td.col-gloves, td.col-acc, td.col-dog {
          background-color: rgba(46, 204, 113, 0.05) !important;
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

        /* =====================================================
           PACK LIST OPTIMIZER — UX POLISH (v1, March 2026)
           Surfaces new design tokens, sticky chrome,
           accessibility guards, density modes, and rich
           affordances for modified rows. All surgical; no JS
           handler changes were needed beyond countBadge init.
           ===================================================== */

        /* Reduced-motion guard: pulse-glow + float animate only when
           motion is acceptable. Defaults to suppressed so vestibular-
           sensitive users never see the high-frequency pulse. */
        @media (prefers-reduced-motion: no-preference) {
          .glm-onboarding-overlay > div:first-of-type,
          .glm-info-emobot { animation: float 3s ease-in-out infinite; }
          .badge-customized { animation: pulse-glow 2s infinite alternate; }
        }
        @media (prefers-reduced-motion: reduce) {
          .glm-onboarding-overlay > div:first-of-type,
          .glm-info-emobot, .badge-customized { animation: none !important; }
        }

        /* Sticky toolbar+tabs. Wrap the live <div class="glm-toolbar">
           and <div class="glm-tabs"> in <div class="glm-sticky-bar">
           via the rendered HTML (the JS below). When they scroll out
           of view, the backdrop blur keeps the search box reachable. */
        .glm-sticky-bar {
          position: sticky;
          top: 0;
          z-index: 50;
          padding: 0;
          background: linear-gradient(180deg, rgba(11,16,33,0.95) 0%, rgba(11,16,33,0.7) 80%, rgba(11,16,33,0) 100%);
          backdrop-filter: blur(14px);
          -webkit-backdrop-filter: blur(14px);
          border-radius: 14px;
          margin: -4px -4px 14px -4px;
        }
        .glm-sticky-bar.non-sticky {
          position: relative !important;
          background: transparent !important;
          backdrop-filter: none !important;
          -webkit-backdrop-filter: none !important;
          margin: 0 0 14px 0 !important;
        }

        /* Modified-row affordance stack — adds a diagonal-stripe
           overlay on top of the existing left-rail ::after. Three cues
           stacked: rail + stripes + persistent badge in the toolbar. */
        @keyframes glm-stripes {
          from { background-position: 0 0; }
          to   { background-position: 24px 0; }
        }
        .logic-row.row-modified td:first-of-type {
          box-shadow: inset 4px 0 0 0 rgba(241, 196, 15, 0.85) !important;
        }
        .logic-row.row-modified {
          background-image: repeating-linear-gradient(135deg, transparent 0 10px, rgba(241, 196, 15, 0.05) 10px 14px) !important;
          animation: glm-stripes 6s linear infinite;
        }

        /* Counts chip (#5 second piece). Hidden when 0 modified. */
        #glm-modified-count-chip {
          display: none;
          align-items: center;
          gap: 6px;
          background: rgba(241, 196, 15, 0.14);
          border: 1px solid rgba(241, 196, 15, 0.4);
          color: #f1c40f;
          font-size: 11px;
          font-weight: 800;
          height: 32px;
          padding: 0 12px;
          border-radius: 20px;
          letter-spacing: 0.4px;
          text-transform: uppercase;
          cursor: default;
        }
        #glm-modified-count-chip.shown { display: inline-flex; }
        #glm-modified-count-chip .dot {
          width: 6px; height: 6px; border-radius: 50%;
          background: #f1c40f; flex-shrink: 0;
          box-shadow: 0 0 6px rgba(241, 196, 15, 0.6);
        }

        /* Unsaved pill (#8). Animates a shimmer while the RPC is
           in flight; hidden when idle. */
        #glm-unsaved-pill {
          display: none;
          align-items: center;
          gap: 6px;
          background: rgba(52, 152, 219, 0.18);
          border: 1px solid rgba(52, 152, 219, 0.45);
          color: #5dade2;
          font-size: 10px;
          font-weight: 800;
          height: 28px;
          padding: 0 10px;
          border-radius: 20px;
          letter-spacing: 0.4px;
          text-transform: uppercase;
          position: relative;
          overflow: hidden;
        }
        #glm-unsaved-pill.shown { display: inline-flex; }
        @keyframes glm-shimmer {
          from { transform: translateX(-100%); }
          to   { transform: translateX(100%); }
        }
        #glm-unsaved-pill::before {
          content: ''; position: absolute; inset: 0;
          background: linear-gradient(90deg, transparent, rgba(255,255,255,0.18), transparent);
          animation: glm-shimmer 1.4s linear infinite;
        }

        /* Density CSS fully stripped (#18): density selector options were
           removed from the settings panel and the no-op JS handlers were
           replaced. No live density overrides remain. */

        /* Search-match pill (#6): softer + border + padding so it
           reads on dark glass without relying on text-shadow blur. */
        .search-match {
          background: rgba(241, 196, 15, 0.22) !important;
          color: #fff8e1 !important;
          border: 1px solid rgba(241, 196, 15, 0.5);
          border-radius: 4px;
          padding: 0 3px;
          text-shadow: none !important;
          box-shadow: none !important;
        }

        /* Layout-toggle pill descriptions (#11). The icons stay;
           each button gets a 2-line subtitle. */
        .layout-toggle-pill { flex-direction: column; align-items: stretch; padding: 3px; gap: 2px; }
        .layout-toggle-pill .layout-btn {
          flex-direction: column; padding: 4px 10px; gap: 1px;
          width: 84px; min-width: 84px;
        }
        .layout-btn-desc {
          display: block;
          font-size: 8.5px; font-weight: 600;
          color: rgba(255,255,255,0.45);
          text-transform: none; letter-spacing: 0.1px;
          margin-top: 1px;
          white-space: normal; line-height: 1.15;
        }
        .layout-btn:hover .layout-btn-desc { color: rgba(255,255,255,0.75); }
        .layout-btn.active .layout-btn-desc { color: rgba(255,255,255,0.95); }

        /* Tab rule-count badges (#23) */
        .glm-tab-count {
          background: rgba(255,255,255,0.08);
          border-radius: 20px;
          padding: 1px 7px;
          font-size: 10px; font-weight: 800;
          letter-spacing: 0.3px;
          color: rgba(255,255,255,0.6);
          margin-left: 6px;
          transition: all 0.2s ease;
          font-feature-settings: 'tnum';
        }
        .glm-tab-btn:hover .glm-tab-count { background: rgba(255,255,255,0.15); color: #fff; }
        .glm-tab-btn.active[data-tab="clothing"] .glm-tab-count {
          background: rgba(52, 152, 219, 0.25); color: #5dade2;
        }
        .glm-tab-btn.active[data-tab="sleep"] .glm-tab-count {
          background: rgba(155, 89, 182, 0.25); color: #d284f6;
        }

        /* Stroke-through (reset-state) line: hud-style barely-visible */
        .tuneable-gear-item strike { text-decoration-color: rgba(255,255,255,0.35); }

        /* Sleep-mode tinting (#25). The inline colors are preserved
           but we reinforce with subtle glow on UL mode. */
        .badge-activity[data-mode="ultralight"] {
          background: rgba(241, 196, 15, 0.18) !important;
          border-color: rgba(241, 196, 15, 0.55) !important;
          color: #f39c12 !important;
          box-shadow: 0 0 8px rgba(241, 196, 15, 0.18);
        }
        .badge-activity[data-mode="comfort"] {
          background: rgba(52, 152, 219, 0.15) !important;
          border-color: rgba(52, 152, 219, 0.4) !important;
          color: #5dade2 !important;
        }

        /* Reduce the size+visual weight of icon-only buttons so they
           hit WCAG 2.5.5 minimum target area (44×44 on touch). */
        .btn-preview-row {
          min-width: 28px; min-height: 28px;
        }
        @media (pointer: coarse) {
          .btn-preview-row { min-width: 36px; min-height: 36px; }
          .gear-delete-btn, .gear-add-item-btn { width: 22px; height: 22px; }
        }

        /* Focus visibility for keyboard navigation (#13 indirection):
           anything with role=button or .btn-preview-row gets a
           high-contrast focus ring. CSS-only; JS doesn't need to
           wire focus to make this safe. */
        [role="button"]:focus-visible,
        .btn-preview-row:focus-visible {
          outline: 2px solid rgba(52, 152, 219, 0.65);
          outline-offset: 2px;
          border-radius: 50%;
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
  // ── Loading overlay hide helper ───────────────────────────────────────
  // Defining the missing function referenced by the window export below.
  // The Logic Tuner calls window.glmHideLoadingOverlay() once the
  // getGearLogicHtml RPC resolves; previously this fired a ReferenceError
  // because the function declaration was missing. Function declarations
  // are hoisted, so the assignment that immediately follows resolves
  // correctly despite the forward reference syntactically.
  function glmHideLoadingOverlay() {
    const ov = document.getElementById('glm-op-overlay');
    if (ov && ov.parentNode) ov.parentNode.removeChild(ov);
  }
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
    console.log("[GLM] glmTriggerRefresh() called");
    var reloadFn = window.globalRefreshLogicManager ||
                   (window.parent && window.parent.globalRefreshLogicManager) ||
                   (window.top && window.top.globalRefreshLogicManager);
    if (typeof reloadFn === 'function') {
      console.log("[GLM] glmTriggerRefresh: found globalRefreshLogicManager, calling it");
      reloadFn();
    } else {
      console.warn("[GLM] glmTriggerRefresh: globalRefreshLogicManager not found - skipping refresh. Avoided window.location.reload().");
      var toastFn = typeof showToast === 'function' ? showToast : (typeof window.globalShowToast === 'function' ? window.globalShowToast : null);
      if (toastFn) {
        toastFn('Could not refresh logic manager. Please try reopening the dialog.', '#e74c3c');
      }
    }
  }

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
      console.warn('[GLM] deleteLogicRule error:', e);
    }
    // Clean up override in localStorage
    if (window.globalPreferenceManager) {
      const logicOverrides = window.globalPreferenceManager.get(window.globalPreferenceManager.KEYS.LOGIC_OVERRIDES, {});
      delete logicOverrides[key];
      window.globalPreferenceManager.set(window.globalPreferenceManager.KEYS.LOGIC_OVERRIDES, logicOverrides);
    } else if (window.parent && window.parent.globalPreferenceManager) {
      const logicOverrides = window.parent.globalPreferenceManager.get(window.parent.globalPreferenceManager.KEYS.LOGIC_OVERRIDES, {});
      delete logicOverrides[key];
      window.parent.globalPreferenceManager.set(window.parent.globalPreferenceManager.KEYS.LOGIC_OVERRIDES, logicOverrides);
    } else {
      try {
        const current = JSON.parse(localStorage.getItem('gear_logic_overrides') || '{}');
        delete current[key];
        localStorage.setItem('gear_logic_overrides', JSON.stringify(current));
      } catch (e) {
        console.error("Failed to delete from localStorage:", e);
      }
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
    // Floating bar (#bulk-bar-show): resolve across frames because
    // src/components/BulkActionsBar.html loads in the parent/top window, not the
    // row iframe. Without this fallback the bar stays hidden whenever a
    // row checkbox inside the dialog iframe fires globalUpdateSelectAllState.
    var barApi = (typeof FloatingBulkActionsBar !== 'undefined' && FloatingBulkActionsBar)
               || (window.parent && typeof window.parent.FloatingBulkActionsBar === 'function' && window.parent.FloatingBulkActionsBar)
               || (window.top && typeof window.top.FloatingBulkActionsBar === 'function' && window.top.FloatingBulkActionsBar);
    if (barApi) {
      if (checked.length > 0) barApi.show(checked.length, 'glm-bulk-actions-bar');
      else barApi.hide('glm-bulk-actions-bar');
    }
  };

  window.globalClearSelection = function() {
    var boxes = document.querySelectorAll('.glm-row-checkbox, .glm-select-all-checkbox');
    for (var i = 0; i < boxes.length; i++) boxes[i].checked = false;
    window.globalUpdateSelectAllState();
  };


  // ── Settings panel toggle ──────────────────────────────────────────────────
  window.globalToggleLogicTunerSettingsPanel = function() {
    const panel = document.getElementById('glm-settings-column');
    if (panel) {
      const isHidden = panel.classList.toggle('glm-settings-hidden');
      // Phase 6a §10.5 — defensive write (see Storage.mjs).
      Storage?.glm?.setSettingsPanelOpen?.(isHidden ? 'false' : 'true');
    }
  };

  window.globalToggleStickyHeader = function(sticky) {
    try {
      // Phase 6a §10.5 — defensive write (see Storage.mjs).
      Storage?.glm?.setNonStickyHeader?.(sticky ? 'false' : 'true');
      var doc = document;
      var iframe = doc.querySelector('#modal-body iframe');
      if (iframe && iframe.contentDocument) doc = iframe.contentDocument;
      var bar = doc.querySelector('.glm-sticky-bar');
      if (bar) {
        bar.classList.toggle('non-sticky', !sticky);
      }
    } catch (e) {}
  };

  // ── Swap dialog ───────────────────────────────────────────────────────────
  window.globalOpenSwapDialog = function(logicKey, logicType, currentItem, fullRuleObject, logicSection, event) {
    if (event) event.stopPropagation();
    // Phase 18.3 — safer iframe-aware openLogicTunerModal lookup. See src/components/GearPreviewOverlay.html for the full rationale.
    // Phase 18.3 iframe-aware lookup widened to top window so the
    // modal-opener surfaces even when called from a doubly-nested
    // iframe where the immediate parent's tuner is undefined.
    let tunerFn = (window !== window.parent && window.parent.openLogicTunerModal)
      ? window.parent.openLogicTunerModal
      : window.openLogicTunerModal;
    if (!tunerFn) { try { if (window.top && typeof window.top.openLogicTunerModal === 'function') tunerFn = window.top.openLogicTunerModal; } catch (_) {} }
    if (tunerFn) {
      const range = fullRuleObject.temp || fullRuleObject.minTemp || "";
      tunerFn(logicKey, logicType, currentItem, fullRuleObject, range, logicSection);
    } else {
      if (window.globalShowToast) {
        window.globalShowToast("Logic Tuner unavailable in this view — open it from the gear grid instead.", "error");
      }
      // Phase 18.3 — downgraded to debug (toast above already informs user; was flooding dev consoles)
      console.debug("[Phase 18.3] openLogicTunerModal not found — modal not loaded in current context");
    }
  };

  // Show loading spinner during initial render (will be hidden later by code)
  const spinner = document.getElementById('glm-loading-spinner');
  if (spinner) { spinner.classList.remove('hidden'); }

  // Phase 19 — info banner hide/show guard removed (the #glm-info-banner
  // element is deprecated; its content lives in the onboarding Tour steps
  // array). Existing users who previously set the 'hide_glm_info_banner'
  // localStorage flag are unaffected because nothing reads that flag anymore;
  // the new Tour tip uses the canonical 'glm_tour_v2' dismiss contract, so
  // every onboarding hint shares the same one-shot state.
</script>
    `;
  }
};
// ────────────────────────────────────────────────────────────────────────────
// Self-contained bulk handlers (#task4 fallback).
//
// These run if and ONLY IF this file is loaded into the dialog's scope and no
// other copy of the same name wins. They guarantee window.globalBulkDeleteRules /
// Duplicate / Preview / OpenEditOverlay / ClearBulkSelection exist on whatever
// `window` the floating bar's button click resolves to — so the bulk bar no-ops
// no longer silently when Component_LogicTuner.html is not loaded alongside.
// They delegate to google.script.run with the same calls the legacy handlers use.
// ────────────────────────────────────────────────────────────────────────────
(function () {
  if (typeof window === 'undefined') return;
  function _glmSelectedCbs() {
    return Array.from(document.querySelectorAll('.glm-row-checkbox:checked'));
  }
  function _glmToast(msg, kind) {
    if (typeof window.globalShowToast === 'function') window.globalShowToast(msg, kind || 'info');
    else if (typeof console !== 'undefined') console.log('[GLM]', msg);
  }

  if (typeof window.globalBulkDeleteRules !== 'function') {
    window.globalBulkDeleteRules = async function () {
      const sel = _glmSelectedCbs();
      if (!sel.length) { _glmToast('No rules selected.', 'warn'); return; }
      if (!confirm('Delete ' + sel.length + ' selected rule(s)? This cannot be undone.')) return;
      let ok = 0;
      for (const cb of sel) {
        const section = cb.dataset.section, key = cb.dataset.key;
        if (!section || !key) continue;
        await new Promise((resolve) => {
          try {
            window.API.rpc('deleteLogicRule', section, key)
              .then(() => { ok++; resolve(); })
              .catch((e) => { console.warn('[GLM] deleteLogicRule fail', section, key, e); resolve(); });
          } catch (e) { resolve(); }
        });

        // Clean up override in localStorage
        if (window.globalPreferenceManager) {
          const logicOverrides = window.globalPreferenceManager.get(window.globalPreferenceManager.KEYS.LOGIC_OVERRIDES, {});
          delete logicOverrides[key];
          window.globalPreferenceManager.set(window.globalPreferenceManager.KEYS.LOGIC_OVERRIDES, logicOverrides);
        } else if (window.parent && window.parent.globalPreferenceManager) {
          const logicOverrides = window.parent.globalPreferenceManager.get(window.parent.globalPreferenceManager.KEYS.LOGIC_OVERRIDES, {});
          delete logicOverrides[key];
          window.parent.globalPreferenceManager.set(window.parent.globalPreferenceManager.KEYS.LOGIC_OVERRIDES, logicOverrides);
        } else {
          try {
            const current = JSON.parse(localStorage.getItem('gear_logic_overrides') || '{}');
            delete current[key];
            localStorage.setItem('gear_logic_overrides', JSON.stringify(current));
          } catch (e) {
            console.error("Failed to delete from localStorage:", e);
          }
        }

        const tr = cb.closest && cb.closest('tr'); if (tr) tr.remove();
      }
      _glmToast('Deleted ' + ok + ' rule(s).', 'success');
      if (typeof window.globalTriggerRefresh === 'function') window.globalTriggerRefresh();
    };
  }


  if (typeof window.globalBulkPreviewRules !== 'function') {
    window.globalBulkPreviewRules = function () {
      const sel = _glmSelectedCbs();
      if (!sel.length) { _glmToast('No rules selected to preview.', 'warn'); return; }
      if (typeof window.globalShowRowPreview === 'function') {
        const first = sel[0];
        window.globalShowRowPreview(first.dataset.section, first.dataset.key);
        _glmToast('Previewing rule ' + (first.dataset.key || ''), 'info');
      } else {
        _glmToast('Preview unavailable in this scope.', 'info');
      }
    };
  }

  if (typeof window.globalBulkOpenEditOverlay !== 'function') {
    window.globalBulkOpenEditOverlay = function () {
      const sel = _glmSelectedCbs();
      if (!sel.length) { _glmToast('Select at least one row to edit.', 'warn'); return; }
      _glmToast('Bulk Edit Overlay — coming soon.', 'info');
    };
  }

  if (typeof window.globalClearBulkSelection !== 'function') {
    window.globalClearBulkSelection = function () {
      document.querySelectorAll('.glm-row-checkbox, .glm-select-all-checkbox').forEach(function (cb) { cb.checked = false; });
      if (typeof window.globalUpdateSelectAllState === 'function') window.globalUpdateSelectAllState();
      if (typeof FloatingBulkActionsBar !== 'undefined' && FloatingBulkActionsBar.hide) FloatingBulkActionsBar.hide('glm-bulk-actions-bar');
    };
  }
})();

// Phase 39 PR-N: bridge ESM / classic-script export to window for legacy callers.
// Component_LogicTuner.html's globalSoftInsertRuleRow / globalSoftCloneRuleRow
// check `window.GearLogicManagerComponent.renderSingleRow`; without this bridge
// the soft-insert path falls back to a full reload (degraded UX). Idempotent
// + non-throwing in non-DOM contexts (e.g. SSR where `window` is undefined).
try {
  if (typeof GearLogicManagerComponent !== 'undefined'
    && (typeof window === 'undefined' || !window.GearLogicManagerComponent)) {
    window.GearLogicManagerComponent = GearLogicManagerComponent;
  }
} catch (_) { /* ignore — non-DOM context is fine. */ }

