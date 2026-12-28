/**
 * SideDrawer.mjs — Canonical collapsible / auto-hiding side drawer.
 * ====================================================================
 * Extracted from the Gear Optimizer's Active Trip Simulator drawer so every
 * future panel uses the same layout state, persistence keys, rail behavior,
 * and control wiring.
 *
 * Styles live in `src/components/SideDrawer.css` and are included by the shell.
 *
 * Markup contract:
 *   - Layout wrapper: `class="<SideDrawer.layoutClass(state)>"`
 *     containing the drawer first in DOM order, then the main column with
 *     `class="td-side-drawer-main"`.
 *   - Drawer: `class="<SideDrawer.drawerClass(state)>"`.
 *   - Inside the drawer:
 *       .td-side-drawer__reveal       subtle arrow button for the hidden rail
 *       .td-side-drawer__top          header row
 *         .td-side-drawer__title-wrap
 *           .td-side-drawer__title
 *         .td-side-drawer__actions
 *       .td-side-drawer__peek         optional summary (hidden while parked)
 *       .td-side-drawer__body         disclosure body (use `hidden`)
 *   - Buttons carry `data-td-side-drawer="reveal|collapse|autohide|close|expand"`.
 *   - Use `.td-side-drawer__toggle` for the single collapse/expand control.
 *   - Use `.td-side-drawer__action` (+ `--autohide|--collapse|--close`) for the
 *     optional three-action header cluster.
 *
 * Component contract:
 *   window.SideDrawer = {
 *     layoutClass({ open, collapsed, autoHide, right }) → string
 *     drawerClass({ enter, collapsed })           → string
 *     readState({ storage, collapsedKey, autoHideKey,
 *                 defaultCollapsed, defaultAutoHide }) → { collapsed, autoHide }
 *     writeState({ storage, collapsedKey, autoHideKey },
 *                { collapsed, autoHide })          → void
 *     bind(root, { onReveal, onCollapse, onAutoHide, onClose, onExpand }) → boolean
 *     actions({ autoHide, collapsed, labels, ids, classes, close }) → HTML
 *   }
 *
 * Behavior:
 *   - Narrow screens keep DOM order (drawer above main content).
 *   - ≥1100px pins the drawer to a sticky left column by default, or a
 *     sticky right column when `right: true` is set.
 *   - Collapsed rail is the compact Saved Routes rail: transparent, borderless,
 *     vertical title, and one compact `.td-side-drawer__toggle` button.
 *   - Auto-hidden rails fill the available viewport height.
 *   - Auto-hidden rail shows only the reveal arrow until hover or focus
 *     inside the header/body.
 *   - The reveal click opens/pins the drawer via the consumer callback.
 *   - Enter animation is opt-in per hidden → shown transition.
 *
 * Conventions (AGENTS.md §1.3 / §4.1): Browser module, IIFE + documented
 * global bridge (recorded in scripts/window-namespace-repo-baseline.json).
 */
(function () {
  'use strict';

  function layoutClass(o) {
    o = o || {};
    var open = !!o.open;
    var cls = 'td-side-drawer-layout';
    if (o.right || o.side === 'right') cls += ' td-side-drawer-layout--right';
    if (open) {
      cls += o.collapsed ? ' td-side-drawer-layout--collapsed' : ' td-side-drawer-layout--open';
      if (o.autoHide) cls += ' td-side-drawer-layout--autohide';
    } else {
      cls += ' td-side-drawer-layout--off';
    }
    return cls;
  }

  function drawerClass(o) {
    o = o || {};
    var cls = 'td-side-drawer';
    if (o.enter) cls += ' td-side-drawer--enter';
    if (o.collapsed) cls += ' td-side-drawer--collapsed';
    return cls;
  }

  function parseBool(value, fallback) {
    if (value === '1' || value === 'true') return true;
    if (value === '0' || value === 'false') return false;
    return fallback;
  }

  function readState(o) {
    o = o || {};
    var collapsed = o.defaultCollapsed !== false;
    var autoHide = o.defaultAutoHide === true;
    try {
      var storage = o.storage;
      if (storage && typeof storage.getItem === 'function') {
        collapsed = parseBool(storage.getItem(o.collapsedKey), collapsed);
        autoHide = parseBool(storage.getItem(o.autoHideKey), autoHide);
      }
    } catch (_) { /* storage unavailable: keep defaults */ }
    return { collapsed: !!collapsed, autoHide: !!autoHide };
  }

  function writeState(o, state) {
    o = o || {};
    state = state || {};
    try {
      var storage = o.storage;
      if (!storage || typeof storage.setItem !== 'function') return;
      if (o.collapsedKey) storage.setItem(o.collapsedKey, state.collapsed ? '1' : '0');
      if (o.autoHideKey) storage.setItem(o.autoHideKey, state.autoHide ? '1' : '0');
    } catch (_) { /* storage unavailable: nothing to persist */ }
  }


  function _escAttr(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  var _SVG = {
    autohide: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="4" width="18" height="16" rx="2"></rect><path d="M15 4v16"></path><path d="m10 9-3 3 3 3"></path></svg>',
    collapse: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6"></path></svg>',
    close: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m6 6 12 12"></path><path d="m18 6-12 12"></path></svg>'
  };

  function actionButtons(o) {
    o = o || {};
    var labels = o.labels || {};
    var ids = o.ids || {};
    var classes = o.classes || {};
    var bodyId = o.bodyId || '';
    var html = '';
    if (o.autoHide !== false) {
      var autoLabel = labels.autoHide || 'Auto-hide drawer';
      html += '<button type="button" class="td-side-drawer__action td-side-drawer__action--autohide'
        + (o.autoHide ? ' is-on' : '') + (classes.autoHide ? ' ' + _escAttr(classes.autoHide) : '') + '"'
        + (ids.autoHide ? ' id="' + _escAttr(ids.autoHide) + '"' : '')
        + ' data-td-side-drawer="autohide" aria-pressed="' + (o.autoHide ? 'true' : 'false') + '"'
        + ' title="' + _escAttr(autoLabel) + '" aria-label="' + _escAttr(autoLabel) + '">'
        + _SVG.autohide + '</button>';
    }
    if (o.collapse !== false) {
      var collapseLabel = labels.collapse || (o.collapsed ? 'Expand drawer' : 'Collapse drawer');
      html += '<button type="button" class="td-side-drawer__action td-side-drawer__action--collapse'
        + (classes.collapse ? ' ' + _escAttr(classes.collapse) : '') + '"'
        + (ids.collapse ? ' id="' + _escAttr(ids.collapse) + '"' : '')
        + ' data-td-side-drawer="collapse" aria-expanded="' + (o.collapsed ? 'false' : 'true') + '"'
        + (bodyId ? ' aria-controls="' + _escAttr(bodyId) + '"' : '')
        + ' title="' + _escAttr(collapseLabel) + '" aria-label="' + _escAttr(collapseLabel) + '">'
        + _SVG.collapse + '</button>';
    }
    if (o.close) {
      var closeLabel = labels.close || 'Close';
      html += '<button type="button" class="td-side-drawer__action td-side-drawer__action--close'
        + (classes.close ? ' ' + _escAttr(classes.close) : '') + '"'
        + (ids.close ? ' id="' + _escAttr(ids.close) + '"' : '')
        + ' data-td-side-drawer="close" title="' + _escAttr(closeLabel) + '" aria-label="' + _escAttr(closeLabel) + '">'
        + _SVG.close + '</button>';
    }
    return html;
  }

  var HANDLER_BY_ACTION = {
    reveal: 'onReveal',
    collapse: 'onCollapse',
    autohide: 'onAutoHide',
    close: 'onClose',
    expand: 'onExpand'
  };

  function bind(root, handlers) {
    if (!root || typeof root.querySelectorAll !== 'function') return false;
    handlers = handlers || {};
    var nodes = root.querySelectorAll('[data-td-side-drawer]');
    var bound = false;
    for (var i = 0; i < nodes.length; i++) {
      var action = nodes[i].getAttribute('data-td-side-drawer');
      var handlerName = HANDLER_BY_ACTION[action];
      var fn = handlerName ? handlers[handlerName] : null;
      if (typeof fn !== 'function') continue;
      (function (node, handler) {
        node.addEventListener('click', function (e) {
          if (e && typeof e.preventDefault === 'function') e.preventDefault();
          handler(e);
        });
      })(nodes[i], fn);
      bound = true;
    }
    return bound;
  }

  window.SideDrawer = {
    layoutClass: layoutClass,
    drawerClass: drawerClass,
    readState: readState,
    writeState: writeState,
    bind: bind,
    actions: actionButtons
  };
})();
