/**
 * WidgetPanel — P5.4 / P.1 PR-N — inspector-slot adapter for Widget Gallery.
 * ===========================================================================
 *
 * Renders active dashboard widgets into the inspector slot. Shows which
 * widgets are currently mounted + a CTA to open the full gallery.
 *
 * P.1: Removed auto-call to globalOpenWidgetsPanelInline (opens in the
 * permanently hidden #setup-view). Content now renders in the inspector slot.
 *
 * A.1: Unified with the other panel adapters — extract `_widgetPanelBuildBodyHtml()`
 * so `mount()` and `getContent()` both reuse the same HTML builder. Mirrors
 * CelestialOutlookPanel / PreferencesPanel / FavouritesPanel / CrewPanel pattern.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js
 */

var WIDGET_PANEL_ID = 'widgets';

/**
 * Build the panel body HTML string. Extracted from mount() so `getContent()`
 * (called by `globalShowPanel('widgets')`) can return the same markup without
 * mutating any DOM node.
 * @param {object} [props]
 * @returns {string} HTML markup
 */
function _widgetPanelBuildBodyHtml(props) {
  var widgets = [
    { emoji: '⚡', name: 'Quick Actions', desc: 'Plan trip + Import CSV' },
    { emoji: '🌡️', name: 'Conditions', desc: 'Weather at home location' },
    { emoji: '🥾', name: 'Last Adventure', desc: 'Most recent trip' },
    { emoji: '✨', name: 'Inspiration', desc: 'Featured trail recommendation' },
    { emoji: '📊', name: 'Lifetime Stats', desc: 'Distance, elevation, weight' },
    { emoji: '📋', name: 'Recent Activity', desc: 'Activity feed' },
  ];
  // ── Condensed view ──
  var html = '<div class="sheet-condensed">'
    + '<div style="padding:16px 20px 8px">'
    + '<div style="font-size:22px;margin-bottom:6px">🧩</div>'
    + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Widget Gallery</div>'
    + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Dashboard widgets</div></div>'
    + '<div style="padding:4px 20px">';
  for (var i = 0; i < Math.min(widgets.length, 4); i++) {
    var w = widgets[i];
    html += '<div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid rgba(255,255,255,.04)">'
      + '<span style="font-size:16px">' + w.emoji + '</span>'
      + '<div><div style="font-size:12px;font-weight:700;color:#f8fafc">' + w.name + '</div>'
      + '<div style="font-size:10px;color:#94a3b8">' + w.desc + '</div></div>'
      + '<span style="margin-left:auto;font-size:10px;color:#22c55e">Active</span></div>';
  }
  html += '</div>'
    + '<button type="button" style="display:block;width:calc(100% - 40px);margin:12px 20px;'
    + 'padding:10px;border:1px solid rgba(6,182,212,.3);border-radius:8px;background:rgba(6,182,212,.08);'
    + 'color:#06b6d4;font-size:12px;font-weight:700;cursor:pointer;text-align:center" '
    + 'id="widget-panel-open-full">Open Widget Gallery</button>'
    + '</div>';
  // ── Full-only view ──
  html += '<div class="sheet-full-only">'
    + '<div style="padding:24px 20px 8px"><div style="font-size:22px;margin-bottom:6px">🧩</div>'
    + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Widget Gallery</div>'
    + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Full widget catalogue — expanded mode</div></div>'
    + '<div style="padding:4px 20px">';
  for (var j = 0; j < widgets.length; j++) {
    var wf = widgets[j];
    html += '<div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid rgba(255,255,255,.04)">'
      + '<span style="font-size:16px">' + wf.emoji + '</span>'
      + '<div style="flex:1"><div style="font-size:12px;font-weight:700;color:#f8fafc">' + wf.name + '</div>'
      + '<div style="font-size:10px;color:#94a3b8">' + wf.desc + '</div></div>'
      + '<span style="font-size:10px;color:#22c55e">Active</span></div>';
  }
  html += '</div>'
    + '<div style="padding:12px 20px;color:#94a3b8;font-size:12px;line-height:1.6;margin-top:8px">'
    + '<p>Widgets are individual dashboard cards that display real-time data. '
    + 'Use the Customize button on the dashboard toolbar to show, hide, or reorder widgets.</p>'
    + '</div></div>';
  return html;
}

/**
 * Mount the Widget Gallery panel into the inspector slot.
 * @param {HTMLElement} slotEl
 * @param {object} [props]
 */
function widgetPanelMount(slotEl, props) {
  if (!slotEl) return;
  slotEl.innerHTML = _widgetPanelBuildBodyHtml(props);
  var cta = slotEl.querySelector('#widget-panel-open-full');
  if (cta) {
    cta.addEventListener('click', function () {
      // A.7 — call the real full-view opener directly. The previous
      // A.6 fallback `globalShowPanel('widgets')` was itself a self-loop
      // (the panel ID matches the registerPanel ID) and is dead code in
      // production (the opener always loads via WidgetsPanel.html).
      try {
        if (typeof window.globalOpenWidgetsPanelInline === 'function') {
          window.globalOpenWidgetsPanelInline();
        }
      } catch (err) { console.warn('[WidgetPanel] open-full click threw:', err); }
    });
  }
}

function widgetPanelUnmount() { /* no-op */ }
function widgetPanelRefresh(slotEl, props) { widgetPanelMount(slotEl, props); }

var WidgetPanel = {
  mount: widgetPanelMount,
  unmount: widgetPanelUnmount,
  refresh: widgetPanelRefresh,
  // A.1 — unified pattern. Same HTML as mount(), just no DOM mutation.
  getContent: function (props) { return _widgetPanelBuildBodyHtml(props); }
};

if (typeof window !== 'undefined') {
  window.WidgetPanel = WidgetPanel;
}