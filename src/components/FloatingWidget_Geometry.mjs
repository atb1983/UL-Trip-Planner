/**
 * FloatingWidget_Geometry.mjs — P7.8 PR-N — extracted from FloatingWidget.html.
 * ===============================================================================
 *
 * Self-contained geometry, persistence, collapse, and grid order functions.
 * Extracted from the 1,502-line FloatingWidget.html IIFE to reduce god-file
 * size per the Phase 47 SRP extraction plan (ARCHITECTURE.md §10.4).
 *
 * Functions are attached to `window._fwGeo` so the orchestrator IIFE in
 * FloatingWidget.html can delegate to them without import statements
 * (GAS include-pipeline gotcha).
 *
 * ALL functions here are pure utilities — they take `inst` and any
 * dependencies as parameters. No closure references to the orchestrator's
 * internal state (_instances, i18n, etc.).
 *
 * Include BEFORE FloatingWidget.html in the build pipeline:
 *   <?!= include('src/components/FloatingWidget_Geometry'); ?>
 *   <?!= include('Component_FloatingWidget'); ?>
 *
 * Tests: existing FloatingWidget tests exercise these via the orchestrator.
 */

(function () {
  'use strict';

  // ── Pure utilities ──────────────────────────────────────────────────

  /**
   * Constrain val to [min, max].
   * @param {number} val
   * @param {number} min
   * @param {number} max
   * @returns {number}
   */
  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  /**
   * Get the bounding rect of the instance's boundary element.
   * Falls back to viewport dimensions if the boundary element is missing.
   * @param {object} inst
   * @returns {{ left: number, top: number, right: number, bottom: number, width: number, height: number }}
   */
  function getBoundsRect(inst) {
    var el = inst && inst._boundaryEl;
    if (el && typeof el.getBoundingClientRect === 'function') {
      return el.getBoundingClientRect();
    }
    return {
      left: 0,
      top: 0,
      right: (typeof window !== 'undefined') ? window.innerWidth : 1200,
      bottom: (typeof window !== 'undefined') ? window.innerHeight : 800,
      width: (typeof window !== 'undefined') ? window.innerWidth : 1200,
      height: (typeof window !== 'undefined') ? window.innerHeight : 800,
    };
  }

  /**
   * Constrain widget position within its boundary.
   * @param {object} inst
   * @param {number} newTop
   * @param {number} newRight
   * @param {number} w — widget width
   * @param {number} h — widget height
   * @returns {{ top: number, right: number }}
   */
  function clampToBoundary(inst, newTop, newRight, w, h) {
    var bounds = getBoundsRect(inst);
    var vw = (typeof window !== 'undefined') ? window.innerWidth : bounds.width;
    var minRight = bounds.left;
    var maxRight = vw - w;
    var r = clamp(newRight, minRight, Math.max(minRight, maxRight));
    var minTop = bounds.top;
    var maxTop = bounds.bottom - h;
    var t = clamp(newTop, minTop, Math.max(minTop, maxTop));
    return { top: Math.round(t), right: Math.round(r) };
  }

  // ── Geometry persistence ────────────────────────────────────────────

  function loadGeometry(inst) {
    var ns = inst.ns || 'fw';
    var key = ns + '_geom';
    try {
      var raw = localStorage.getItem(key);
      if (raw) {
        var geom = JSON.parse(raw);
        return {
          top: typeof geom.top === 'number' ? geom.top : null,
          right: typeof geom.right === 'number' ? geom.right : null,
          width: typeof geom.width === 'number' ? geom.width : null,
          height: typeof geom.height === 'number' ? geom.height : null,
          pinned: !!geom.pinned,
        };
      }
    } catch (_) { /* corrupted localStorage — treat as missing */ }
    var def = inst.defaultGeom || {};
    return {
      top: typeof def.top === 'number' ? def.top : null,
      right: typeof def.right === 'number' ? def.right : null,
      width: typeof def.width === 'number' ? def.width : null,
      height: typeof def.height === 'number' ? def.height : null,
      pinned: false,
    };
  }

  function saveGeometry(inst, geom) {
    var ns = inst.ns || 'fw';
    var key = ns + '_geom';
    try {
      localStorage.setItem(key, JSON.stringify(geom));
    } catch (_) { /* storage quota exceeded — best-effort */ }
  }

  function applyGeometry(inst, geom) {
    var widget = inst.widget;
    if (!widget) return;
    if (typeof geom.width === 'number' && geom.width > 0) {
      widget.style.width = geom.width + 'px';
      widget.style.setProperty('--fw-size', geom.width + 'px');
    }
    if (typeof geom.height === 'number' && geom.height > 0) {
      widget.style.height = geom.height + 'px';
    }
    if (typeof geom.top === 'number' && typeof geom.right === 'number') {
      var clamped = clampToBoundary(inst, geom.top, geom.right,
        geom.width || widget.offsetWidth,
        geom.height || widget.offsetHeight);
      widget.style.top = clamped.top + 'px';
      widget.style.right = clamped.right + 'px';
    }
    if (geom.pinned) {
      widget.classList.add('fw-pinned');
      widget.style.position = 'fixed';
    } else {
      widget.classList.remove('fw-pinned');
    }
  }

  function resetWidgetPosition(inst) {
    var ns = inst.ns || 'fw';
    try { localStorage.removeItem(ns + '_geom'); } catch (_) {}
    var def = inst.defaultGeom || {};
    inst.geom = {
      top: def.top || null,
      right: def.right || null,
      width: def.width || null,
      height: def.height || null,
      pinned: false,
    };
    applyGeometry(inst, inst.geom);
    // Flash effect for visual feedback.
    var widget = inst.widget;
    if (widget) {
      widget.style.transition = 'box-shadow 0.3s ease';
      widget.style.boxShadow = '0 0 20px rgba(46, 204, 113, 0.6)';
      setTimeout(function () {
        widget.style.boxShadow = '';
        widget.style.transition = '';
      }, 400);
    }
  }

  // ── Collapse persistence ────────────────────────────────────────────

  function loadCollapsed(inst) {
    var ns = inst.ns || 'fw';
    try { return localStorage.getItem(ns + '_collapsed') === 'true'; }
    catch (_) { return false; }
  }

  function saveCollapsed(inst, val) {
    var ns = inst.ns || 'fw';
    try { localStorage.setItem(ns + '_collapsed', val ? 'true' : 'false'); }
    catch (_) {}
  }

  function ensureCollapseButton(inst, i18nFn) {
    if (!inst.widget || inst._collapseBtn) return;
    var header = inst.widget.querySelector('.fw-widget-header, .fw-header');
    if (!header) return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'fw-collapse-btn';
    btn.setAttribute('aria-label', (i18nFn ? i18nFn('widget.collapse', 'Collapse') : 'Collapse'));
    btn.innerHTML = '▼';
    btn.style.cssText = 'background:none;border:none;cursor:pointer;font-size:10px;padding:2px 4px;color:inherit;opacity:0.6;transition:opacity 0.2s;';
    btn.addEventListener('click', function () {
      var collapsed = loadCollapsed(inst);
      saveCollapsed(inst, !collapsed);
      inst.widget.classList.toggle('fw-collapsed', !collapsed);
      btn.innerHTML = collapsed ? '▼' : '▶';
      btn.setAttribute('aria-label', collapsed
        ? (i18nFn ? i18nFn('widget.collapse', 'Collapse') : 'Collapse')
        : (i18nFn ? i18nFn('widget.expand', 'Expand') : 'Expand'));
    });
    header.appendChild(btn);
    inst._collapseBtn = btn;
    // Apply persisted state.
    if (loadCollapsed(inst)) {
      inst.widget.classList.add('fw-collapsed');
      btn.innerHTML = '▶';
    }
  }

  // ── Grid order persistence ──────────────────────────────────────────

  function getGridColumns() {
    var grid = document.querySelector && document.querySelector('.db-dashboard-grid');
    if (!grid) return [];
    return Array.prototype.slice.call(grid.querySelectorAll('.db-grid-col'));
  }

  function saveGridOrder() {
    var cols = getGridColumns();
    var order = cols.map(function (col) {
      var widgets = col.querySelectorAll('.fw-widget');
      return Array.prototype.slice.call(widgets).map(function (w) { return w.id; });
    });
    try { localStorage.setItem('fw_grid_order', JSON.stringify(order)); }
    catch (_) {}
  }

  function restoreGridOrder() {
    try {
      var raw = localStorage.getItem('fw_grid_order');
      if (!raw) return;
      var order = JSON.parse(raw);
      if (!Array.isArray(order)) return;
      var cols = getGridColumns();
      for (var ci = 0; ci < order.length && ci < cols.length; ci++) {
        var ids = order[ci];
        if (!Array.isArray(ids)) continue;
        for (var wi = 0; wi < ids.length; wi++) {
          var el = document.getElementById(ids[wi]);
          if (el) cols[ci].appendChild(el);
        }
      }
    } catch (_) { /* corrupted data — skip restore */ }
  }

  // ── Window exposure ─────────────────────────────────────────────────

  var geo = {
    clamp: clamp,
    getBoundsRect: getBoundsRect,
    clampToBoundary: clampToBoundary,
    loadGeometry: loadGeometry,
    saveGeometry: saveGeometry,
    applyGeometry: applyGeometry,
    resetWidgetPosition: resetWidgetPosition,
    loadCollapsed: loadCollapsed,
    saveCollapsed: saveCollapsed,
    ensureCollapseButton: ensureCollapseButton,
    getGridColumns: getGridColumns,
    saveGridOrder: saveGridOrder,
    restoreGridOrder: restoreGridOrder,
  };

  if (typeof window !== 'undefined') {
    window._fwGeo = geo;
  }
})();
