/**
 * WidgetPanel — P5.4 / P.1+ PR-N — inspector-slot adapter for Widget Gallery.
 * ===========================================================================
 *
 * Two render modes, toggled by the inspector's fullscreen state:
 *
 *   CONDENSED (default, 420px inspector)
 *     • Header with icon + title + "X active" badge
 *     • Quick-list of top 4 dashboard grid widgets with status dots
 *     • "Open Widget Gallery" CTA → toggles inspector fullscreen + re-renders
 *
 *   FULL (inspector fullscreen, ~80% viewport)
 *     • Renders the complete widget gallery via window.globalRenderWidgetGallery()
 *       (defined in src/components/WidgetsPanel.html)
 *     • Search, category chips, grid/table toggle, trip-state selectors
 *     • Exit via the inspector's ⛶ button (wired by InspectorSlot)
 *
 * The ⛶ fullscreen toggle in the inspector sheet-head is re-wired on mount
 * so that exiting fullscreen re-renders the condensed view.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js
 */

var WIDGET_PANEL_ID = 'widgets';

/**
 * Build the condensed panel body HTML.
 * Shows a quick summary of active dashboard widgets + CTA to open full gallery.
 * @param {object} [props]
 * @returns {string}
 */
function _buildCondensedHtml(props) {
  var TOP_WIDGETS = [
    { emoji: '🌡️', name: 'Conditions',       desc: 'Hourly weather at your location' },
    { emoji: '✨', name: 'Inspiration Card',   desc: 'Featured trail recommendations' },
    { emoji: '⭐', name: 'Favourites Rotor',   desc: 'Starred locations, sorted by distance' },
    { emoji: '📊', name: 'Lifetime Stats',     desc: 'Cumulative trip distance & elevation' },
  ];

  var html = '<div class="sheet-condensed">'
    // ── Header ──
    + '<div style="padding:18px 20px 10px">'
    +   '<div style="font-size:24px;margin-bottom:6px">🧩</div>'
    +   '<div style="font-size:15px;font-weight:800;color:var(--text-primary, #f8fafc);font-family:\'Outfit\',sans-serif">Widget Gallery</div>'
    +   '<div style="font-size:11px;color:var(--text-secondary, #94a3b8);margin-top:3px">Manage dashboard widgets — toggle, filter, and set visibility rules.</div>'
    + '</div>'

    // ── Quick list ──
    + '<div style="padding:4px 20px">';
  for (var i = 0; i < TOP_WIDGETS.length; i++) {
    var w = TOP_WIDGETS[i];
    html += '<div style="display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid var(--border-mockup, rgba(255,255,255,0.08))">'
      +   '<span style="font-size:18px;width:24px;text-align:center;flex-shrink:0">' + w.emoji + '</span>'
      +   '<div style="flex:1;min-width:0">'
      +     '<div style="font-size:12px;font-weight:800;color:var(--text-primary, #f8fafc);font-family:\'Outfit\',sans-serif">' + w.name + '</div>'
      +     '<div style="font-size:10px;color:var(--text-secondary, #94a3b8)">' + w.desc + '</div>'
      +   '</div>'
      +   '<span style="font-size:10px;color:var(--success, #10b981);flex-shrink:0">● Active</span>'
      + '</div>';
  }
  html += '</div>'

    // ── CTA ──
    + '<button type="button" id="widget-panel-open-full" style="'
    +   'display:flex;align-items:center;justify-content:center;gap:8px;'
    +   'width:calc(100% - 40px);margin:14px 20px;'
    +   'padding:12px;border:1px solid rgba(6,182,212,0.3);border-radius:var(--radius-sm, 8px);'
    +   'background:rgba(6,182,212,0.08);color:var(--accent, #06b6d4);font-size:13px;font-weight:700;'
    +   'cursor:pointer;transition:all 0.15s'
    + '">'
    +   '<span style="font-size:16px">⛶</span> Open Widget Gallery'
    + '</button>'

    // ── Footer hint ──
    + '<div style="padding:6px 20px 18px;color:var(--text-tertiary, #64748b);font-size:10px;line-height:1.5">'
    +   '<p>Widgets appear on your dashboard grid or as draggable floating cards. '
    +   'Open the full gallery to set visibility rules for each widget.</p>'
    + '</div>'
    + '</div>';

  return html;
}

/**
 * Mount the Widget Gallery panel into the inspector slot.
 *
 * Checks the wrapper's .fullscreen class:
 *   - NOT fullscreen → renders condensed view + wires CTA to go fullscreen
 *   - IS fullscreen → renders full gallery via globalRenderWidgetGallery()
 *
 * Also re-wires the ⛶ fullscreen toggle button so that exiting fullscreen
 * re-renders the condensed view (InspectorSlot only toggles the class; it
 * doesn't know about panel re-rendering).
 *
 * @param {HTMLElement} slotEl — the .rail-sheet-body element
 * @param {object} [props]
 */
function widgetPanelMount(slotEl, props) {
  if (!slotEl) return;
  props = props || {};

  var wrapper = slotEl.closest('.rail-sheet-wrapper');
  var isFullscreen = !!(wrapper && wrapper.classList.contains('fullscreen'));

  if (isFullscreen) {
    _mountFull(slotEl, props);
  } else {
    _mountCondensed(slotEl, props);
  }

  // Re-wire the sheet-head ⛶ fullscreen toggle to re-render this panel
  // when fullscreen state changes. Guard with a flag so we don't stack
  // duplicate listeners on repeated mounts. The flag is never cleared —
  // the listener gates on activePanelId so it's safe across panel switches.
  if (wrapper && !wrapper._widgetPanelWired) {
    wrapper._widgetPanelWired = true;
    var inspEl = wrapper.closest('#shell-inspector');
    var fullBtn = inspEl && inspEl.querySelector('[data-sheet-fullscreen]');
    if (fullBtn) {
      fullBtn.addEventListener('click', function () {
        // Let the class toggle settle (InspectorSlot's handler runs first)
        setTimeout(function () {
          // Only re-mount if WidgetPanel is still the active panel.
          // This prevents the listener from injecting widget content
          // into another panel (e.g. Favourites) when the user toggles
          // fullscreen on a different inspector sheet.
          if (window.globalRightInspector && window.globalRightInspector.activePanelId !== 'widgets') return;
          var body = wrapper.querySelector('.rail-sheet-body');
          if (body) widgetPanelMount(body, props);
        }, 80);
      });
    }
  }
}

/**
 * Render the condensed view + wire the CTA.
 */
function _mountCondensed(slotEl, props) {
  slotEl.innerHTML = _buildCondensedHtml(props);

  var cta = slotEl.querySelector('#widget-panel-open-full');
  if (cta) {
    cta.addEventListener('click', function () {
      var wrapper = slotEl.closest('.rail-sheet-wrapper');
      if (wrapper) {
        wrapper.classList.add('fullscreen');
        // Re-mount after the class is set so isFullscreen is true
        setTimeout(function () { widgetPanelMount(slotEl, props); }, 30);
      }
    });
    // Hover effect
    cta.addEventListener('mouseenter', function () {
      cta.style.background = 'rgba(6,182,212,0.16)';
      cta.style.borderColor = 'rgba(6,182,212,0.5)';
    });
    cta.addEventListener('mouseleave', function () {
      cta.style.background = 'rgba(6,182,212,0.08)';
      cta.style.borderColor = 'rgba(6,182,212,0.3)';
    });
  }
}

/**
 * Render the full widget gallery.
 * Calls window.globalRenderWidgetGallery (defined in WidgetsPanel.html).
 */
function _mountFull(slotEl, props) {
  if (typeof window.globalRenderWidgetGallery !== 'function') {
    slotEl.innerHTML = '<div style="padding:24px;color:var(--text-secondary, #94a3b8);text-align:center;font-size:13px">'
      + '<div style="font-size:28px;margin-bottom:8px">🧩</div>'
      + '<strong style="color:var(--text-primary, #f8fafc)">Widget Gallery unavailable</strong>'
      + '<p style="margin-top:6px;font-size:11px">The widget catalogue component hasn\'t loaded yet. Try reopening this panel.</p>'
      + '</div>';
    return;
  }
  window.globalRenderWidgetGallery(slotEl, { view: 'grid', category: 'all' });
}

function widgetPanelUnmount() {
  // The ⛶ listener is intentionally NOT removed — it gates on
  // activePanelId so it's harmless when another panel is active.
  // Clearing _widgetPanelWired would cause duplicate listeners
  // on re-mount (the old listener is still attached).
}

function widgetPanelRefresh(slotEl, props) {
  widgetPanelMount(slotEl, props);
}

var WidgetPanel = {
  mount: widgetPanelMount,
  unmount: widgetPanelUnmount,
  refresh: widgetPanelRefresh,
  getContent: function (props) { return _buildCondensedHtml(props); }
};

if (typeof window !== 'undefined') {
  window.WidgetPanel = WidgetPanel;
}
