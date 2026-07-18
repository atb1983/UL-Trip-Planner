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
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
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
  // T.15 — designing-context header bar.
  var html = '';
  if (props && props.designingContext === true) {
    html += '<div data-td-designing-context="1" style="background:rgba(167,139,250,.10);border:1px solid rgba(167,139,250,.30);padding:8px 12px;margin:0 0 8px 0;border-radius:8px;display:flex;align-items:center;gap:8px"><button type="button" id="gear-panel-back-to-td" style="background:transparent;border:none;color:#a78bfa;cursor:pointer;font-size:11px;font-weight:700;padding:0;font-family:inherit">← Back to Trip Designer</button></div>';
  }
  html += '<div style="padding:16px 20px 8px">'
    + '<div style="font-size:22px;margin-bottom:6px">⚖️</div>'
    + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Gear Optimizer</div>'
    + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Pack weight analysis</div></div>';
  // Read gear stats from GearRepository or localStorage.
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
  } catch (_) { /* fall through */ }
  if (totalItems > 0) {
    html += '<div style="padding:12px 20px;border-bottom:1px solid rgba(255,255,255,.06)">'
      + '<div style="display:flex;justify-content:space-between;margin-bottom:8px">'
      + '<span style="font-size:12px;color:#94a3b8">Items</span>'
      + '<span style="font-size:13px;font-weight:700;color:#f8fafc">' + totalItems + '</span></div>'
      + '<div style="display:flex;justify-content:space-between">'
      + '<span style="font-size:12px;color:#94a3b8">Total Weight</span>'
      + '<span style="font-size:13px;font-weight:700;color:#f8fafc">' + (totalWeight / 1000).toFixed(1) + ' kg</span></div></div>';
    var cats = Object.keys(categories);
    if (cats.length) {
      html += '<div style="padding:8px 20px">';
      for (var j = 0; j < Math.min(cats.length, 6); j++) {
        var c = cats[j];
        html += '<div style="display:flex;justify-content:space-between;padding:4px 0;font-size:12px">'
          + '<span style="color:#94a3b8">' + _escG(c) + '</span>'
          + '<span style="color:#f8fafc">' + categories[c] + '</span></div>';
      }
      html += '</div>';
    }
  } else {
    html += '<div style="padding:32px 20px;text-align:center;color:#94a3b8;font-size:12px">'
      + 'No gear in your closet yet.<br>Import gear or add items manually.</div>';
  }
  // A.6 — CTA removed. Unlike Map / Celestial / Lunar / Favourites / Crew /
  // Widgets (which all have a real full-view opener), GearOptimizer has
  // none — the inspector slot IS the full view. Mirrors HistoryPanel.
  return html;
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
