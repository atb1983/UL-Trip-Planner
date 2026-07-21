/**
 * GearOptimizerPanel — P5.4 / P.1 / T.15 PR-N — inspector-slot adapter for Gear Optimizer.
 * ==================================================================================
 *
 * Renders gear closet stats into the inspector slot. Shows item count,
 * total weight, and category breakdown + a CTA to open the full optimizer.
 *
 * P.1: Removed auto-call to globalChangeStep('gear-optimizer') (opens in
 * the permanently hidden #setup-view). Content now renders in the inspector slot.
 *
 * A.1: Unified with the other panel adapters — extract `_gearOptimizerPanelBuildBodyHtml()`
 * so `mount()` and `getContent()` both reuse the same HTML builder. Mirrors
 * CelestialOutlookPanel / PreferencesPanel / FavouritesPanel / CrewPanel pattern.
 *
 * A.6 closeout: removed the "Open Full Optimizer" CTA — unlike Map /
 * Celestial / Lunar / Favourites / Crew / Widgets (which all have a real
 * full-view opener like globalOpenMapView, globalOpenAstroEventsInline, etc.),
 * GearOptimizer does NOT have a separate full-view destination. The inspector
 * slot IS the full view. Adding a CTA that called globalShowPanel
 * ('gear-optimizer') would loop back to the same panel (a no-op), and no
 * globalOpenGearOptimizer / globalOptimizeGear exists anywhere in src/.
 * Mirrors HistoryPanel's A.4 closeout decision.
 *
 * T.15: In designing-mode context (props.designingContext === true, set by
 * RailMounts.mjs designing-mode handler when clicking the Gear Closet rail
 * tab), prepend a purple header bar with a "Back to Trip Designer" CTA
 * that closes the inspector and flips globalShellMode back to 'designing'.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js, src/panels/panel-content.tests.js
 */

var GEAR_OPTIMIZER_PANEL_ID = 'gear-optimizer';

function _escG(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}


/**
 * Build the panel body HTML string. Extracted from mount() so `getContent()`
 * (called by `globalShowPanel('gear-optimizer')`) can return the same markup
 * without mutating any DOM node.
 * @param {object} [props]
 * @returns {string} HTML markup
 */
function _gearOptimizerPanelBuildBodyHtml(props) {
  var backBar = '';
  if (props && props.designingContext === true) {
    backBar = '<div data-td-designing-context="1" style="background:rgba(167,139,250,.12);border:1px solid rgba(167,139,250,.35);padding:10px 14px;margin-bottom:12px;border-radius:10px;display:flex;align-items:center;gap:8px;"><button type="button" id="gear-panel-back-to-td" style="background:transparent;border:none;color:var(--accent-purple,#a78bfa);cursor:pointer;font-size:12px;font-weight:800;padding:0;font-family:\'Outfit\',sans-serif;">← Back to Trip Designer</button></div>';
  }

  // 1. Build stats data
  var totalItems = 0;
  var totalWeight = 0;
  var categories = {};
  try {
    var repo = window.GearRepository;
    if (repo && typeof repo.getAll === 'function') {
      var all = repo.getAll();
      if (Array.isArray(all)) {
        totalItems = all.length;
        for (var i = 0; i < all.length; i++) {
          var item = all[i];
          var w = (typeof item.weight === 'number') ? item.weight : 0;
          totalWeight += w;
          var cat = item.category || 'Other';
          categories[cat] = (categories[cat] || 0) + 1;
        }
      }
    }
  } catch (_) { }

  var catKeys = Object.keys(categories);
  var statsHtml = '';

  if (totalItems > 0) {
    statsHtml += '<div style="display:grid;grid-template-columns:repeat(3, 1fr);gap:8px;margin-bottom:14px;">'
      + '<div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:10px;text-align:center;">'
      + '<div style="font-size:16px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + totalItems + '</div>'
      + '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:2px;">Items</div>'
      + '</div>'
      + '<div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:10px;text-align:center;">'
      + '<div style="font-size:16px;font-weight:800;color:var(--accent,#06b6d4);font-family:\'Outfit\',sans-serif;">' + (totalWeight / 1000).toFixed(1) + ' <span style="font-size:10px;color:var(--text-secondary,#94a3b8);">kg</span></div>'
      + '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:2px;">Total Weight</div>'
      + '</div>'
      + '<div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:10px;text-align:center;">'
      + '<div style="font-size:16px;font-weight:800;color:var(--success,#10b981);font-family:\'Outfit\',sans-serif;">' + catKeys.length + '</div>'
      + '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:2px;">Categories</div>'
      + '</div>'
      + '</div>';

    if (catKeys.length) {
      catKeys.sort(function (a, b) { return categories[b] - categories[a]; });
      statsHtml += '<div style="background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.05);border-radius:12px;padding:14px;margin-bottom:14px;">'
        + '<div style="font-size:11px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;margin-bottom:10px;text-transform:uppercase;letter-spacing:0.5px;">Closet Breakdown</div>';
      var maxCat = categories[catKeys[0]] || 1;
      for (var j = 0; j < Math.min(catKeys.length, 5); j++) {
        var c = catKeys[j];
        var pct = Math.round((categories[c] / maxCat) * 100);
        statsHtml += '<div style="margin-bottom:8px;">'
          + '<div style="display:flex;justify-content:space-between;font-size:11px;color:var(--text-secondary,#94a3b8);margin-bottom:3px;"><span style="font-weight:600;">' + _escG(c) + '</span><span style="font-weight:700;color:var(--text-primary,#f8fafc);">' + categories[c] + '</span></div>'
          + '<div style="height:5px;border-radius:3px;background:rgba(255,255,255,0.06);overflow:hidden;"><div style="height:100%;width:' + pct + '%;border-radius:3px;background:linear-gradient(90deg,#06b6d4,#3b82f6);transition:width 0.3s;"></div></div>'
          + '</div>';
      }
      statsHtml += '</div>';
    }
  } else {
    statsHtml += '<div style="padding:24px 16px;text-align:center;color:var(--text-secondary,#94a3b8);font-size:12px;background:rgba(255,255,255,0.02);border-radius:12px;border:1px solid rgba(255,255,255,0.05);margin-bottom:14px;">'
      + '<div style="font-size:24px;margin-bottom:6px;">🎒</div>'
      + '<div style="font-weight:700;color:var(--text-primary,#f8fafc);">No gear in your closet yet</div>'
      + '<div style="font-size:11px;margin-top:2px;">Import gear items or add custom packing rules below.</div></div>';
  }

  // 2. Condensed wrapper (Right Inspector Panel)
  var condensed = '<div class="sheet-condensed" style="font-family:\'Inter\',sans-serif;padding:12px;">'
    + backBar
    + '<div style="padding:14px 16px;background:linear-gradient(135deg, rgba(6,182,212,0.12) 0%, rgba(168,85,247,0.08) 100%);border:1px solid rgba(6,182,212,0.25);border-radius:14px;margin-bottom:14px;">'
    + '<div style="display:flex;align-items:center;gap:10px;">'
    + '<div style="width:38px;height:38px;border-radius:10px;background:rgba(6,182,212,0.2);border:1px solid rgba(6,182,212,0.35);display:flex;align-items:center;justify-content:center;font-size:20px;flex-shrink:0;">⚖️</div>'
    + '<div>'
    + '<div style="font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">Gear Optimizer</div>'
    + '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:2px;">Pack weight rules & auto-item swaps</div>'
    + '</div>'
    + '</div>'
    + '</div>'
    + statsHtml
    + '<div style="display:flex;flex-direction:column;gap:8px;">'
    + '<button type="button" id="gear-optimizer-open-full" style="width:100%;padding:10px;border:1px solid rgba(6,182,212,0.4);border-radius:10px;background:linear-gradient(135deg, rgba(6,182,212,0.15), rgba(59,130,246,0.1));color:var(--accent,#06b6d4);font-size:12px;font-weight:800;cursor:pointer;font-family:\'Outfit\',sans-serif;transition:all 0.15s;">Open Full Rules Engine ⛶</button>'
    + '<button type="button" onclick="window.globalAddNewLogicRulePrompt && window.globalAddNewLogicRulePrompt(\'clothing\')" style="width:100%;padding:8px;border:1px solid rgba(255,255,255,0.08);border-radius:10px;background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);font-size:11px;font-weight:700;cursor:pointer;font-family:\'Outfit\',sans-serif;transition:all 0.15s;">➕ Add Custom Packing Rule</button>'
    + '</div>'
    + '</div>';

  // 3. Fullscreen wrapper — placeholder pending new GearLogicManagerPanel redesign.
  // The server-side gearLogicRenderer still handles getGearLogicHtml RPC,
  // but the old interactive table (swap dialogs, inline filters, bulk bar)
  // is being replaced with a new glassmorphic panel built on GearLogicCore.
  var fullScreen = '<div class="sheet-full-only" style="padding:20px;height:100%;display:flex;flex-direction:column;font-family:\'Inter\',sans-serif;">'
    + '<div style="margin-bottom:16px;display:flex;justify-content:space-between;align-items:center;gap:12px;background:rgba(15,23,42,0.8);padding:14px 18px;border-radius:12px;border:1px solid rgba(255,255,255,0.08);">'
    + '  <div>'
    + '    <h3 style="font-family:\'Outfit\',sans-serif;font-weight:850;font-size:18px;margin:0;color:#fff;display:flex;align-items:center;gap:8px;">⚙️ Gear Logic & Rules Engine</h3>'
    + '    <div style="font-size:11px;color:#94a3b8;margin-top:2px;">Temperature-based clothing & sleep system recommendation rules.</div>'
    + '  </div>'
    + '  <div style="display:flex;gap:8px;">'
    + '    <button type="button" onclick="window.globalAddNewLogicRulePrompt && window.globalAddNewLogicRulePrompt(\'clothing\')" style="background:var(--accent,#06b6d4);color:#0b0f19;border:none;padding:8px 16px;border-radius:8px;font-weight:800;font-size:12px;cursor:pointer;font-family:\'Outfit\',sans-serif;">➕ New Rule</button>'
    + '    <button type="button" onclick="window.globalImportDefaultRules && window.globalImportDefaultRules(\'all\')" style="background:rgba(255,255,255,0.06);color:#fff;border:1px solid rgba(255,255,255,0.12);padding:8px 14px;border-radius:8px;font-weight:700;font-size:12px;cursor:pointer;font-family:\'Outfit\',sans-serif;">📥 Import Defaults</button>'
    + '  </div>'
    + '</div>'
    + '<div id="gear-optimizer-rules-container" style="flex:1;overflow:auto;border:1px solid var(--border-soft,rgba(255,255,255,0.08));border-radius:12px;background:rgba(0,0,0,0.2);display:flex;align-items:center;justify-content:center;">'
    + '  <div style="text-align:center;padding:60px 30px;max-width:420px;">'
    + '    <div style="font-size:48px;margin-bottom:16px;opacity:0.5;">🔧</div>'
    + '    <div style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:15px;color:#f8fafc;margin-bottom:8px;">Rules Engine Under Reconstruction</div>'
    + '    <div style="font-size:12px;color:#94a3b8;line-height:1.6;margin-bottom:20px;">The interactive rules table is being rebuilt with a new glassmorphic design powered by GearLogicCore. Rule editing, swap dialogs, and bulk operations will return in the next update.</div>'
    + '    <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">'
    + '      <button type="button" onclick="window.globalShowPanel && window.globalShowPanel(\'gear-closet\')" style="background:rgba(167,139,250,0.12);border:1px solid rgba(167,139,250,0.3);color:#a78bfa;padding:8px 14px;border-radius:8px;font-weight:700;font-size:11px;cursor:pointer;font-family:\'Outfit\',sans-serif;">📦 Open Gear Closet</button>'
    + '      <button type="button" onclick="window.globalAddNewLogicRulePrompt && window.globalAddNewLogicRulePrompt(\'clothing\')" style="background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.3);color:#06b6d4;padding:8px 14px;border-radius:8px;font-weight:700;font-size:11px;cursor:pointer;font-family:\'Outfit\',sans-serif;">➕ Add Rule Manually</button>'
    + '    </div>'
    + '  </div>'
    + '</div>'
    + '</div>';

  return condensed + fullScreen;
}

/**
 * Mount the Gear Optimizer panel into the inspector slot.
 * @param {HTMLElement} slotEl
 * @param {object} [props]
 */
function gearOptimizerPanelMount(slotEl, props) {
  if (!slotEl) return;
  slotEl.innerHTML = _gearOptimizerPanelBuildBodyHtml(props);
  // T.15 — designing-context back-to-designer CTA.
  var backBtn = slotEl.querySelector('#gear-panel-back-to-td');
  if (backBtn) {
    backBtn.addEventListener('click', function () {
      try {
        if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') {
          window.globalRightInspector.close();
        }
        if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
          window.globalShellMode.set('designing');
        }
      } catch (err) { console.warn('[GearOptimizerPanel] back-to-td click threw:', err); }
    });
  }
  var openFullBtn = slotEl.querySelector('#gear-optimizer-open-full');
  if (openFullBtn) {
    openFullBtn.addEventListener('click', function () {
      var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
      if (wrapper) wrapper.classList.add('fullscreen');
    });
  }

  // Asynchronously load the rules list/table from server with client fallback
  var rulesContainer = slotEl.querySelector('#gear-optimizer-rules-container');
  if (rulesContainer) {
    var currentActivity = (window.lastApiResult && window.lastApiResult.activity) ? window.lastApiResult.activity : 'hiking';
    var dogComing = !!(window.lastApiResult && window.lastApiResult.dogComing);
    var clientOverrides = (window.lastApiResult && window.lastApiResult.clientOverrides) ? window.lastApiResult.clientOverrides : null;

    function _renderRulesClientFallback() {
      // GLM.render() removed during god-file decomposition. The server-side
      // gearLogicRenderer handles all HTML generation. If the RPC fails,
      // show the error state — no client-side fallback renderer exists.
      return false;
    }

    if (window.API && typeof window.API.rpc === 'function') {
      window.API.rpc('getGearLogicHtml', clientOverrides, currentActivity, dogComing)
        .then(function (html) {
          if (html) {
            rulesContainer.innerHTML = html;
          } else if (!_renderRulesClientFallback()) {
            rulesContainer.innerHTML = '<div style="padding:20px; text-align:center; color:#94a3b8; font-size:12px;">Failed to load rules logic view.</div>';
          }
        })
        .catch(function (err) {
          console.warn('[GearOptimizerPanel] RPC getGearLogicHtml unavailable, rendering client fallback:', err);
          if (!_renderRulesClientFallback()) {
            rulesContainer.innerHTML = '<div style="padding:20px; text-align:center; color:#94a3b8; font-size:12px;">Error fetching rules engine table.</div>';
          }
        });
    } else {
      _renderRulesClientFallback();
    }
  }
}

function gearOptimizerPanelUnmount() { /* no-op */ }
function gearOptimizerPanelRefresh(slotEl, props) { gearOptimizerPanelMount(slotEl, props); }

var GearOptimizerPanel = {
  mount: gearOptimizerPanelMount,
  unmount: gearOptimizerPanelUnmount,
  refresh: gearOptimizerPanelRefresh,
  // A.1 — unified pattern. Same HTML as mount(), just no DOM mutation.
  getContent: function (props) { return _gearOptimizerPanelBuildBodyHtml(props); }
};

if (typeof window !== 'undefined') {
  window.GearOptimizerPanel = GearOptimizerPanel;
}
