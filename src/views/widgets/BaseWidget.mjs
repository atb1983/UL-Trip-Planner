/**
 * BaseWidget.mjs — shared helper for standardized widget chrome.
 * =============================================================
 *
 * Provides reusable helpers that generate consistent widget header +
 * container HTML. All dashboard/overview widgets use the same .widget /
 * .w-h / .w-emoji / .w-title / .w-meta CSS pattern, so this helper
 * eliminates repetitive inline styles and gives a single point of
 * change for the widget chrome.
 *
 * Usage:
 *   window.BaseWidget.header('🌍', 'Interactive Map', 'Live') →
 *     '<div class="w-h">...'
 *
 *   window.BaseWidget.container(content, 'map-widget') →
 *     '<div class="widget map-widget">...'
 *
 *   window.BaseWidget.create('🌍', 'Map', 'Live', bodyHtml, 'map-widget') →
 *     full widget HTML with header + body
 *
 * Conventions:
 *   - Real ESM module (PR-R4.5 Slice 1): explicit `export`s; window bridge assignments kept for legacy callers.
 *   - Window-attached; loaded BEFORE any widget file that uses it.
 *
 * Tests: none needed — logic is trivial HTML concatenation.
 */

  'use strict';

  var BaseWidget = {};

  /**
   * Generate a standardized widget header (.w-h) with emoji, title, and
   * optional meta badge.
   * @param {string} emoji — icon/emoji for the w-emoji span
   * @param {string} title — text for the w-title span (English fallback)
   * @param {string} [meta] — optional HTML for the w-meta badge
   * @param {object} [opts]
   * @param {string} [opts.titleId] — optional id for the w-title span
   * @param {string} [opts.i18nKey] — i18n dict key for translating the title.
   *   When provided, the title is looked up in window.i18nDict[i18nKey][locale]
   *   and falls back to the `title` argument when no translation exists.
   * @param {string} [opts.extraClass] — optional extra class for .w-h
   * @param {string} [opts.metaHtml] — raw HTML for meta area
   * @param {string} [opts.actionsHtml] — optional right-aligned header actions
   *   HTML (rendered in a .widget-actions slot after the meta badge, e.g. the
   *   canonical ⚠️ Demo data badge). Trusted chrome slot — pass widget-built
   *   HTML only, never user input.
   * @returns {string} HTML string
   */
  BaseWidget.header = function (emoji, title, meta, opts) {
    opts = opts || {};
    // Auto-translate title via i18n dict when an i18nKey is provided.
    var displayTitle = title;
    if (opts.i18nKey && typeof window !== 'undefined' && window.i18nDict) {
      try {
        var locale = (window.localStorage && window.localStorage.getItem('td_locale')) || 'en';
        var entry = window.i18nDict[opts.i18nKey];
        if (entry && entry[locale]) displayTitle = entry[locale];
      } catch (_) { /* keep English fallback */ }
    }
    var cls = 'w-h' + (opts.extraClass ? ' ' + opts.extraClass : '');
    var titleId = opts.titleId ? ' id="' + opts.titleId + '"' : '';
    // The title span keeps a data-i18n hook when a key was supplied. The
    // resolved text above is only correct for the locale that was active
    // WHEN THIS MARKUP WAS BUILT — and many widgets build their template
    // once at module load. Without the hook, a later language switch could
    // never reach a title baked into a module-level constant (user report:
    // trip history / forecast / today's tips stayed English). The shell's
    // i18n walker translates [data-i18n] nodes on every pass.
    var titleI18n = opts.i18nKey ? ' data-i18n="' + opts.i18nKey + '"' : '';
    var html = '<div class="' + cls + '">' +
      '<span class="w-emoji" aria-hidden="true">' + emoji + '</span>' +
      '<span class="w-title"' + titleId + titleI18n + '>' + displayTitle + '</span>';
    if (opts.metaHtml) {
      html += opts.metaHtml;
    } else if (meta != null && meta !== '') {
      html += '<span class="w-meta">' + meta + '</span>';
    }
    // Right-aligned header actions (e.g. demo badge). Reuses the shared
    // .widget-actions chrome: `.widget .w-meta + .widget-actions` keeps the
    // slot flush against the meta badge, which itself is pushed right by
    // `margin-left: auto`, so the actions land at the header's top-right.
    if (opts.actionsHtml) {
      html += '<span class="widget-actions">' + opts.actionsHtml + '</span>';
    }
    // Optional collapsible toggle — injects a chevron button into the
    // .widget-actions slot (or creates one if no actionsHtml was provided).
    if (opts.collapsible) {
      var collapseLabel = opts.collapseLabel || 'Collapse widget';
      var expandLabel = opts.expandLabel || 'Expand widget';
      var toggleHtml = '<button type="button" class="widget-action-btn widget-collapse-toggle"'
        + ' role="switch" aria-checked="true"'
        + ' data-collapse-label="' + collapseLabel + '"'
        + ' data-expand-label="' + expandLabel + '"'
        + ' aria-label="' + collapseLabel + '"'
        + ' title="' + collapseLabel + '">▾</button>';
      if (opts.actionsHtml) {
        opts.actionsHtml = opts.actionsHtml + toggleHtml;
      } else {
        html += '<span class="widget-actions">' + toggleHtml + '</span>';
      }
    }
    html += '</div>';
    return html;
  };

  /**
   * Wrap body content in a standardized widget container.
   * @param {string} body — inner HTML (header + content)
   * @param {string} [extraClass] — extra class(es) for the .widget div
   * @param {object} [opts]
   * @param {string} [opts.role] — aria role (default: 'region')
   * @param {string} [opts.labelledBy] — aria-labelledby value
   * @returns {string} HTML string
   */
  BaseWidget.container = function (body, extraClass, opts) {
    opts = opts || {};
    var cls = 'widget' + (extraClass ? ' ' + extraClass : '');
    var attrs = ' role="' + (opts.role || 'region') + '"';
    if (opts.labelledBy) attrs += ' aria-labelledby="' + opts.labelledBy + '"';
    if (opts.style) attrs += ' style="' + opts.style + '"';
    if (opts.onclick) attrs += ' onclick="' + opts.onclick + '"';
    if (opts.id) attrs += ' id="' + opts.id + '"';
    return '<div class="' + cls + '"' + attrs + '>' +
      body +
    '</div>';
  };

  /**
   * Create a complete widget in one call.
   * @param {string} emoji
   * @param {string} title
   * @param {string} [meta]
   * @param {string} body — content BELOW the header row
   * @param {string} [extraClass] — extra class for .widget
   * @param {object} [opts]
   * @param {string} [opts.titleId]
   * @param {string} [opts.labelledBy]
   * @returns {string} HTML string
   */
  BaseWidget.create = function (emoji, title, meta, body, extraClass, opts) {
    opts = opts || {};
    var h = this.header(emoji, title, meta, {
      titleId: opts.titleId,
    });
    var fullBody = h + (body || '');
    return this.container(fullBody, extraClass, {
      role: opts.role || 'region',
      labelledBy: opts.labelledBy || opts.titleId || undefined,
    });
  };

  // ── Whole-header collapse/expand (user request) ─────────────────
  // ONE canonical affordance inherited by EVERY widget built with this
  // chrome: clicking anywhere on the .w-h header row toggles the widget's
  // mini/expanded state (the same state the ⋯ action menu and the
  // BaseWidget chevron toggle use). Interactive controls inside the
  // header (buttons, links, switches, menus, the demo badge) keep owning
  // their own clicks. Installed ONCE as a document-capture delegate so
  // widgets never have to wire it per-mount and re-renders / view swaps
  // are picked up automatically.
  var _headerCollapseInstalled = false;
  function _headerInteractive(target) {
    if (!target || typeof target.closest !== 'function') return null;
    // .wam-menu is the ⋯ action-menu popover: it lives INSIDE .w-h (the
    // header is its containing block) but is NOT a header tap — a click on
    // the menu's padding/gutter between items must never collapse the
    // widget (the menu's own handlers own every click inside it). Without
    // this exclusion the capture delegate treated menu-background clicks as
    // header taps and toggled the widget while the popover stayed open.
    return target.closest('button, a, input, select, textarea, label, .wam-trigger, .wam-menu, [role="button"], [role="switch"], [role="menuitem"], .widget-collapse-toggle, [data-gp-action]');
  }
  /**
   * Is `node` the header itself or one of its descendants?
   *
   * `_headerInteractive` walks UP from the click target, so it can match an
   * ancestor that CONTAINS the header (a whole-card `role="button"` wrapper —
   * see the delegate below). Only a match inside `.w-h` is a real header
   * control that must keep owning its click, so containment is what decides.
   */
  function _insideHeader(header, node) {
    var n = node;
    while (n) {
      if (n === header) return true;
      n = n.parentNode || n._parent || null;
    }
    return false;
  }
  function _widgetStateName(widgetEl) {
    if (!widgetEl) return null;
    var slot = widgetEl.closest('[data-widget]');
    if (slot && slot.getAttribute) return slot.getAttribute('data-widget') || null;
    if (widgetEl.getAttribute) return widgetEl.getAttribute('data-widget') || null;
    return null;
  }
  function _toggleHeaderState(widgetEl) {
    if (!widgetEl || !window || !window.WidgetRegistry ||
        typeof window.WidgetRegistry.getWidgetState !== 'function' ||
        typeof window.WidgetRegistry.setWidgetState !== 'function') return;
    try {
      var slot = widgetEl.closest('[data-widget]') || widgetEl;
      var next = window.WidgetRegistry.getWidgetState(slot) === 'mini' ? 'expanded' : 'mini';
      window.WidgetRegistry.setWidgetState(slot, next);
      // Keep any BaseWidget chevron toggle ({collapsible:true}) in sync so
      // a header click and the chevron never disagree on state.
      try {
        var chevron = widgetEl.querySelector('.widget-collapse-toggle');
        if (chevron && typeof chevron.setAttribute === 'function') {
          chevron.setAttribute('aria-checked', next === 'expanded' ? 'true' : 'false');
          var lbl = next === 'expanded'
            ? (chevron.getAttribute('data-collapse-label') || 'Collapse widget')
            : (chevron.getAttribute('data-expand-label') || 'Expand widget');
          if (typeof chevron.setAttribute === 'function') {
            chevron.setAttribute('title', lbl);
            chevron.setAttribute('aria-label', lbl);
          }
        }
      } catch (_) { /* chevron may be absent — header click is the toggle */ }
      // Persist under the same td_widget_state map the action menu uses
      // ({ [widgetName]: 'mini' }) so the header toggle and the ⋯ menu
      // agree across remounts. Full-widget mounts without a data-widget
      // name (panels/inspectors) toggle in-session only.
      var name = _widgetStateName(widgetEl);
      if (!name || typeof window.localStorage === 'undefined') return;
      try {
        var raw = window.localStorage.getItem('td_widget_state');
        var state = {};
        try { state = raw ? JSON.parse(raw) : {}; } catch (_) { state = {}; }
        if (next === 'mini') state[name] = 'mini';
        else delete state[name];
        window.localStorage.setItem('td_widget_state', JSON.stringify(state));
      } catch (_) { /* storage unavailable — state still applies in-memory */ }
    } catch (_) { /* best-effort */ }
  }
  BaseWidget.installHeaderCollapse = function () {
    if (_headerCollapseInstalled || typeof document === 'undefined' ||
        typeof document.addEventListener !== 'function') return;
    _headerCollapseInstalled = true;
    // CAPTURE-phase intercept (user request): compact widgets also open the
    // FULL widget in the right panel on a whole-card tap (slot/grid-level
    // bubble listeners — see the _wire*FullPanelTap handlers in Score,
    // Insights, Forecast, WeatherTimeline, TripDialer…). Without capture
    // interception a header tap would reach those open-full handlers FIRST
    // (bubble runs inner → outer) and open the panel while ALSO toggling
    // the mini state (or only opening the panel when a handler calls
    // stopPropagation). Intercepting in the capture phase on document and
    // stopping propagation means a non-interactive header tap collapses /
    // expands the widget ONLY — the right panel never opens.
    document.addEventListener('click', function (ev) {
      var target = ev && ev.target;
      if (!target || typeof target.closest !== 'function') return;
      var header = target.closest('.widget .w-h');
      if (!header) return;
      var widgetEl = header.closest('.widget');
      if (!widgetEl) return;
      // An interactive control INSIDE the header (⋯ trigger, demo badge,
      // switch, the ⋯ popover) keeps its own click. A match that merely
      // CONTAINS the header — the whole-card `role="button"` / clickable-slot
      // pattern (My Location, the compact cards that open their Full variant
      // on a card tap) — is NOT a header control: honouring it swallowed
      // every header tap, so those widgets could never collapse from their
      // own header (user report).
      var interactive = _headerInteractive(target);
      if (interactive && _insideHeader(header, interactive)) return;
      // Only intercept when a WidgetRegistry exists to actually toggle.
      // Registry-less surfaces keep their legacy bubble behavior (their
      // header taps fall through to whatever the host wired) instead of
      // being swallowed by a collapse that can never happen.
      if (typeof window === 'undefined' || !window.WidgetRegistry ||
          typeof window.WidgetRegistry.getWidgetState !== 'function' ||
          typeof window.WidgetRegistry.setWidgetState !== 'function') return;
      if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      _toggleHeaderState(widgetEl);
    }, true);
  };

  /**
   * Wire a collapsible toggle button injected by BaseWidget.header({collapsible:true}).
   * Uses WidgetRegistry.setWidgetState when available; falls back to direct attribute
   * toggling. Persists collapsed state in localStorage under opts.storageKey.
   *
   * @param {HTMLElement} slotEl — the [data-widget] slot container
   * @param {object} [opts]
   * @param {string} [opts.storageKey] — localStorage key for persistence
   */
  BaseWidget.wireCollapse = function (slotEl, opts) {
    opts = opts || {};
    if (!slotEl) return;
    var toggle = slotEl.querySelector('.widget-collapse-toggle');
    if (!toggle) return;

    var storageKey = opts.storageKey;

    // Restore persisted collapsed state before first paint.
    if (storageKey) {
      try {
        var stored = localStorage.getItem(storageKey);
        if (stored === 'true' || stored === 'mini') {
          if (typeof window !== 'undefined' && window.WidgetRegistry &&
              typeof window.WidgetRegistry.setWidgetState === 'function') {
            window.WidgetRegistry.setWidgetState(slotEl, 'mini');
          }
          toggle.setAttribute('aria-checked', 'false');
          toggle.setAttribute('title', toggle.getAttribute('data-expand-label') || 'Expand widget');
          toggle.setAttribute('aria-label', toggle.getAttribute('data-expand-label') || 'Expand widget');
        }
      } catch (_) { /* storage unavailable */ }
    }

    toggle.addEventListener('click', function (ev) {
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      var widget = slotEl.querySelector(':scope > .widget, :scope > [class*="widget"]');
      var isMini = widget && widget.getAttribute('data-widget-state') === 'mini';
      var newState = isMini ? 'expanded' : 'mini';

      if (typeof window !== 'undefined' && window.WidgetRegistry &&
          typeof window.WidgetRegistry.setWidgetState === 'function') {
        window.WidgetRegistry.setWidgetState(slotEl, newState);
      }

      toggle.setAttribute('aria-checked', newState === 'expanded' ? 'true' : 'false');
      toggle.setAttribute('title', newState === 'expanded'
        ? (toggle.getAttribute('data-collapse-label') || 'Collapse widget')
        : (toggle.getAttribute('data-expand-label') || 'Expand widget'));
      toggle.setAttribute('aria-label', toggle.getAttribute('title'));

      if (storageKey) {
        try {
          localStorage.setItem(storageKey, newState === 'expanded' ? 'false' : 'true');
        } catch (_) { /* storage unavailable */ }
      }
    });
  };

  if (typeof window !== 'undefined') {
    window.BaseWidget = BaseWidget;
  }
  // Install the shared header-collapse delegate on load so every widget
  // chrome consumer inherits it with no per-widget wiring.
  BaseWidget.installHeaderCollapse();
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { BaseWidget };
