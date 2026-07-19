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
    backBar = '<div data-td-designing-context="1" style="background:rgba(167,139,250,.10);border:1px solid rgba(167,139,250,.30);padding:8px 12px;margin:0 0 8px 0;border-radius:8px;display:flex;align-items:center;gap:8px"><button type="button" id="gear-panel-back-to-td" style="background:transparent;border:none;color:#a78bfa;cursor:pointer;font-size:11px;font-weight:700;padding:0;font-family:inherit">← Back to Trip Designer</button></div>';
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
  } catch (_) {}

  var statsHtml = '';
  if (totalItems > 0) {
    // Mockup-parity: mini-stats headline (Items / Weight / Categories).
    var catKeys = Object.keys(categories);
    statsHtml += '<div class="mini-section"><div class="mini-stats">'
      + '<div class="mini-stat"><div class="v">' + totalItems + '</div><div class="l">Items</div></div>'
      + '<div class="mini-stat"><div class="v">' + (totalWeight / 1000).toFixed(1) + '<span style="font-size:10px;color:var(--text-tertiary);">kg</span></div><div class="l">Total weight</div></div>'
      + '<div class="mini-stat"><div class="v">' + catKeys.length + '</div><div class="l">Categories</div></div>'
      + '</div></div>';
    // Category breakdown as bar-rows (share of closet), like the mockup's
    // "Rule match rate" section.
    if (catKeys.length) {
      // Sort categories by count desc for a meaningful ranking.
      catKeys.sort(function (a, b) { return categories[b] - categories[a]; });
      statsHtml += '<div class="mini-section"><div class="mini-h"><span>Closet by category</span></div>';
      var maxCat = categories[catKeys[0]] || 1;
      for (var j = 0; j < Math.min(catKeys.length, 6); j++) {
        var c = catKeys[j];
        var pct = Math.round((categories[c] / maxCat) * 100);
        statsHtml += '<div class="bar-row"><span class="bl">' + _escG(c) + '</span>'
          + '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%;"></div></div>'
          + '<span class="bv">' + categories[c] + '</span></div>';
      }
      statsHtml += '</div>';
    }
  } else {
    statsHtml += '<div style="padding:32px 20px;text-align:center;color:#94a3b8;font-size:12px">'
      + 'No gear in your closet yet.<br>Import gear or add items manually.</div>';
  }

  // 2. Condensed wrapper
  var condensed = '<div class="sheet-condensed">'
    + backBar
    + '<div style="padding:16px 20px 8px">'
    + '<div style="font-size:22px;margin-bottom:6px">⚖️</div>'
    + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Gear Optimizer</div>'
    + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Pack weight analysis · Enter full screen to view rules table</div></div>'
    + statsHtml
    + '</div>';

  // 3. Fullscreen wrapper
  var fullScreen = '<div class="sheet-full-only" style="padding: 20px; height: 100%; display: flex; flex-direction: column;">'
    + '<div style="margin-bottom: 12px; display: flex; justify-content: space-between; align-items: center;">'
    + '  <div>'
    + '    <h3 style="font-family: \'Outfit\'; font-weight: 850; font-size: 18px; margin: 0; color: #fff;">⚙️ Rules Engine Table</h3>'
    + '    <span style="font-size: 11px; color: #94a3b8;">Interactive rules logic, thresholds, and manual swap overrides.</span>'
    + '  </div>'
    + '</div>'
    + '<div id="gear-optimizer-rules-container" style="flex: 1; overflow: auto; border: 1px solid var(--border-soft, rgba(255,255,255,0.08)); border-radius: 12px; background: rgba(0,0,0,0.15);">'
    + '  <div style="padding: 40px; text-align: center; color: #94a3b8; font-size: 13px; display: flex; flex-direction: column; align-items: center; gap: 12px;">'
    + '    <div class="spinner" style="border: 2px solid rgba(255,255,255,0.1); border-top-color: #3498db; width: 24px; height: 24px; border-radius: 50%; animation: spin 1s linear infinite;"></div>'
    + '    <span>Fetching rules configuration from server...</span>'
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

  // Asynchronously load the rules list/table from server
  var rulesContainer = slotEl.querySelector('#gear-optimizer-rules-container');
  if (rulesContainer) {
    var currentActivity = (window.lastApiResult && window.lastApiResult.activity) ? window.lastApiResult.activity : 'hiking';
    var dogComing = !!(window.lastApiResult && window.lastApiResult.dogComing);
    var clientOverrides = (window.lastApiResult && window.lastApiResult.clientOverrides) ? window.lastApiResult.clientOverrides : null;
    
    window.API.rpc('getGearLogicHtml', clientOverrides, currentActivity, dogComing)
      .then(function (html) {
        if (html) {
          rulesContainer.innerHTML = html;
        } else {
          rulesContainer.innerHTML = '<div style="padding:20px; text-align:center; color:#94a3b8; font-size:12px;">Failed to load rules logic view.</div>';
        }
      })
      .catch(function (err) {
        console.error('[GearOptimizerPanel] getGearLogicHtml failed:', err);
        rulesContainer.innerHTML = '<div style="padding:20px; text-align:center; color:#94a3b8; font-size:12px;">Error fetching rules engine table.</div>';
      });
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
