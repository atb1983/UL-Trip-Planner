/**
 * _shared-panel.mjs — Shared helpers for inspector-slot panels.
 * ===============================================================
 * Eliminates the per-panel duplication of:
 *   - View toggle (grid/table) HTML + CSS + event wiring
 *   - "Open Full" button HTML + event wiring (fullscreen toggle)
 *   - Layout-mode detection (condensed / inspector / full breakpoints)
 *   - Panel header HTML (standardized icon + title + subtitle + actions)
 *
 * Usage in any panel .mjs:
 *   var S = window._sharedPanel;
 *   if (S) S.injectSharedCss();
 *   html += S.buildViewToggle('Grid', 'Table', viewMode);
 *   S.wireViewToggle(slotEl, function (view) { ... });
 *
 * NO import/export — GAS include-pipeline. Attached to window._sharedPanel.
 */

(function () {
  'use strict';

  // ═════════════════════════════════════════════════════════════════════
  // CSS injection — shared view-toggle + open-full-btn styles
  // ═════════════════════════════════════════════════════════════════════

  var _cssInjected = false;

  /**
   * injectSharedCss() is a no-op. The shared CSS classes (.panel-view-toggle,
   * .panel-view-chip, .panel-open-full-btn, .panel-header, .panel-layout-*)
   * live in src/styles/styles/_panel-primitives.css, which is synced into
   * Styles.html and built into the page globally. There is no need to inject
   * them again via a <style> tag — doing so would create a duplicate source
   * of truth and reintroduce the drift this module was built to prevent.
   *
   * This function is kept for backward compatibility — panels that call it
   * will not break, but it does nothing. The CSS is already available.
   */
  function injectSharedCss() {
    _cssInjected = true; // mark as done so repeated calls are no-ops
  }

  // ═════════════════════════════════════════════════════════════════════
  // View toggle — build + wire
  // ═════════════════════════════════════════════════════════════════════

  /**
   * Build a grid/table view toggle as an HTML string.
   * @param {string} label1  — label for the first view (e.g. "▦ Grid")
   * @param {string} label2  — label for the second view (e.g. "☰ Table")
   * @param {string} activeView — which view is active ('grid' or 'table')
   * @returns {string} HTML string
   */
  function buildViewToggle(label1, label2, activeView) {
    var v = activeView || 'grid';
    return '<div class="panel-view-toggle" role="group" aria-label="View mode">' +
      '<button class="panel-view-chip' + (v === 'grid' ? ' active' : '') + '" data-view="grid" type="button">' + label1 + '</button>' +
      '<button class="panel-view-chip' + (v === 'table' ? ' active' : '') + '" data-view="table" type="button">' + label2 + '</button>' +
    '</div>';
  }

  /**
   * Wire view toggle buttons inside a container.
   * @param {Element} container — the slot or sub-container element
   * @param {function} onChange — callback(view) where view is 'grid' or 'table'
   */
  function wireViewToggle(container, onChange) {
    if (!container || typeof onChange !== 'function') return;
    var chips = container.querySelectorAll('.panel-view-chip');
    chips.forEach(function (chip) {
      chip.addEventListener('click', function () {
        var view = chip.getAttribute('data-view');
        if (!view) return;
        chips.forEach(function (c) { c.classList.remove('active'); c.setAttribute('aria-pressed', 'false'); });
        chip.classList.add('active');
        chip.setAttribute('aria-pressed', 'true');
        onChange(view);
      });
    });
  }

  // ═════════════════════════════════════════════════════════════════════
  // Open Full button — build + wire
  // ═════════════════════════════════════════════════════════════════════

  /**
   * Build an "Open Full" button that toggles fullscreen on the rail-sheet-wrapper.
   * @param {string} btnId — unique ID for the button
   * @param {string} label — button text (e.g. "Open Favourites Gallery")
   * @param {string} icon — icon character (e.g. "⛶" or "⤶")
   * @returns {string} HTML string
   */
  function buildOpenFullBtn(btnId, label, icon) {
    var ic = icon || '⛶';
    return '<button type="button" class="panel-open-full-btn" id="' + btnId + '">' +
      '<span aria-hidden="true">' + ic + '</span> ' + label +
    '</button>';
  }

  /**
   * Wire an "Open Full" button to toggle .fullscreen on the nearest .rail-sheet-wrapper.
   * @param {Element} slotEl — the panel's slot element
   * @param {string} btnId — the button's ID
   * @param {function} [afterToggle] — optional callback after fullscreen is toggled
   */
  function wireOpenFullBtn(slotEl, btnId, afterToggle) {
    if (!slotEl || !btnId) return;
    var btn = slotEl.querySelector('#' + btnId);
    if (!btn) return;
    btn.addEventListener('click', function () {
      var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
      if (wrapper) wrapper.classList.add('fullscreen');
      if (typeof afterToggle === 'function') {
        setTimeout(afterToggle, 350);
      }
    });
  }

  // ═════════════════════════════════════════════════════════════════════
  // Layout mode detection
  // ═════════════════════════════════════════════════════════════════════

  /**
   * Detect the panel's layout mode from its container width and apply a
   * layout class to the root element. Breakpoints:
   *   < 500px  → panel-layout-condensed
   *   < 860px  → panel-layout-inspector
   *   >= 860px → panel-layout-full
   *
   * @param {Element} slotEl — the panel's slot/container element
   * @param {string} rootSelector — CSS selector for the root element (default: first child)
   * @param {string} baseClass — the panel's base root class (e.g. "fav-v2-root")
   * @returns {string} the applied layout class name
   */
  function applyLayout(slotEl, rootSelector, baseClass) {
    if (!slotEl) return '';
    var root = rootSelector ? slotEl.querySelector(rootSelector) : slotEl.firstElementChild;
    if (!root) return '';
    var w = slotEl.clientWidth || 420;
    var layoutCls = 'panel-layout-full';
    if (w < 500) layoutCls = 'panel-layout-condensed';
    else if (w < 860) layoutCls = 'panel-layout-inspector';
    var base = baseClass || (root.className.split(' ')[0] || 'panel-root');
    root.className = base + ' ' + layoutCls;
    return layoutCls;
  }

  // ═════════════════════════════════════════════════════════════════════
  // Panel header — build
  // ═════════════════════════════════════════════════════════════════════

  /**
   * Build a standardized panel header.
   * @param {object} opts
   * @param {string} opts.icon — emoji or icon character
   * @param {string} opts.title — header title
   * @param {string} [opts.subtitle] — optional subtitle
   * @param {string} [opts.actionsHtml] — optional HTML for action buttons
   * @returns {string} HTML string
   */
  function buildPanelHeader(opts) {
    opts = opts || {};
    var html = '<div class="panel-header">' +
      '<div class="panel-header-ico" aria-hidden="true">' + (opts.icon || '📋') + '</div>' +
      '<div class="panel-header-body">' +
        '<h3 class="panel-header-title">' + (opts.title || '') + '</h3>';
    if (opts.subtitle) {
      html += '<div class="panel-header-sub">' + opts.subtitle + '</div>';
    }
    html += '</div>';
    if (opts.actionsHtml) {
      html += '<div class="panel-header-actions">' + opts.actionsHtml + '</div>';
    }
    html += '</div>';
    return html;
  }

  // ═════════════════════════════════════════════════════════════════════
  // Export to window
  // ═════════════════════════════════════════════════════════════════════

  window._sharedPanel = {
    injectSharedCss: injectSharedCss,
    buildViewToggle: buildViewToggle,
    wireViewToggle: wireViewToggle,
    buildOpenFullBtn: buildOpenFullBtn,
    wireOpenFullBtn: wireOpenFullBtn,
    applyLayout: applyLayout,
    buildPanelHeader: buildPanelHeader,
    LAYOUT_CONDENSED: 'panel-layout-condensed',
    LAYOUT_INSPECTOR: 'panel-layout-inspector',
    LAYOUT_FULL: 'panel-layout-full',
  };
})();
