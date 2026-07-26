/**
 * WidgetActionMenu.mjs — per-widget ⋯ dropdown (Hide, Collapse/Expand, Settings).
 * =================================================================================
 *
 * Mounted on every [data-widget] slot in the dashboard grid. Provides:
 *   - Toggle mini/expanded state   (calls WidgetRegistry.setWidgetState)
 *   - Refresh (per-widget)         (calls window.refresh{Name}Widget when present; auto-detected)
 *   - Hide widget                  (sets td_widget_visibility in localStorage)
 *   - Settings (if plugin-linked)  (opens preferences panel for the widget's plugin)
 *
 * Usage (auto-wired by DashboardView.mjs):
 *   window.widgetActionMenu.attach(slotEl, widgetName, widgetPluginId)
 *   window.widgetActionMenu.detach(slotEl)
 *
 * Menu lifecycle:
 *   attach → injects ⋯ trigger + absolute-positioned dropdown into slot
 *   detach → removes injected elements, cleans up event listeners
 *
 * ARIA: follows the menu-button pattern with role="menu" + aria-expanded
 * on the trigger. Outside-click closes the menu.
 *
 * Tests: src/views/widgets/WidgetActionMenu.tests.js
 */

(function () {
  'use strict';

  var MENU_TRIGGER_CLASS = 'wam-trigger';
  var MENU_CLASS = 'wam-menu';
  var MENU_OPEN_CLASS = 'wam-open';
  var DATA_WIRED = 'data-wam-wired';

  // State key for collapsed/expanded persistence (same pattern as DW_COLLAPSE_KEY).
  var STATE_KEY = 'td_widget_state';

  // ── Helpers ───────────────────────────────────────────────

  function readState() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem(STATE_KEY);
        return raw ? JSON.parse(raw) : {};
      }
    } catch (_) {}
    return {};
  }

  function writeState(state) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(STATE_KEY, JSON.stringify(state));
      }
    } catch (_) {}
  }

  // ── Menu HTML ─────────────────────────────────────────────

  function buildMenuHTML(widgetName, pluginId) {
    var settingsItem = pluginId
      ? '<button type="button" class="wam-item wam-item-settings" data-wam-action="settings" role="menuitem">⚙️ Settings</button>'
      : '<button type="button" class="wam-item wam-item-settings" data-wam-action="settings" disabled role="menuitem" aria-disabled="true">⚙️ Settings</button>';

    // Refresh is opt-in per widget: only render when a matching
    // `window.refresh{WidgetName}Widget` hook exists. Keeps widgets
    // without a refresh handler (read-only views) free of noise.
    var hasRefreshHook = typeof window !== 'undefined'
      && typeof window['refresh' + widgetName + 'Widget'] === 'function';
    var refreshItem = hasRefreshHook
      ? '<button type="button" class="wam-item wam-item-refresh" data-wam-action="refresh" role="menuitem">' +
          '<span class="wam-item-ico">🔄</span> Refresh' +
        '</button>'
      : '';

    return '' +
      '<div class="' + MENU_CLASS + '" role="menu" aria-label="' + widgetName + ' widget options" hidden>' +
        '<button type="button" class="wam-item" data-wam-action="toggle" role="menuitem">' +
          '<span class="wam-item-ico">📏</span> <span class="wam-item-lbl" data-wam-lbl="toggle">Collapse</span>' +
        '</button>' +
        refreshItem +
        '<button type="button" class="wam-item" data-wam-action="hide" role="menuitem">' +
          '<span class="wam-item-ico">👁️</span> Hide widget' +
        '</button>' +
        settingsItem +
      '</div>';
  }

  // ── Menu HTML (Spanish locale) ────────────────────────────

  function buildMenuHTML_es(widgetName, pluginId) {
    var settingsItem = pluginId
      ? '<button type="button" class="wam-item wam-item-settings" data-wam-action="settings" role="menuitem">⚙️ Configuración</button>'
      : '<button type="button" class="wam-item wam-item-settings" data-wam-action="settings" disabled role="menuitem" aria-disabled="true">⚙️ Configuración</button>';

    var hasRefreshHook = typeof window !== 'undefined'
      && typeof window['refresh' + widgetName + 'Widget'] === 'function';
    var refreshItem = hasRefreshHook
      ? '<button type="button" class="wam-item wam-item-refresh" data-wam-action="refresh" role="menuitem">' +
          '<span class="wam-item-ico">🔄</span> Actualizar' +
        '</button>'
      : '';

    return '' +
      '<div class="' + MENU_CLASS + '" role="menu" aria-label="Opciones de ' + widgetName + '" hidden>' +
        '<button type="button" class="wam-item" data-wam-action="toggle" role="menuitem">' +
          '<span class="wam-item-ico">📏</span> <span class="wam-item-lbl" data-wam-lbl="toggle">Contraer</span>' +
        '</button>' +
        refreshItem +
        '<button type="button" class="wam-item" data-wam-action="hide" role="menuitem">' +
          '<span class="wam-item-ico">👁️</span> Ocultar widget' +
        '</button>' +
        settingsItem +
      '</div>';
  }

  // ── Menu trigger HTML ─────────────────────────────────────
  // Positioned absolute top-right inside the widget slot.

  var TRIGGER_HTML = '<button type="button" class="wam-trigger" aria-haspopup="true" aria-expanded="false" aria-label="Widget options">' +
    '<span aria-hidden="true" class="wam-dots">⋯</span></button>';

  // ── Collapse/expand toggle HTML — canonical td-sec-chevron style ──
  // Circular cyan-tinted button with ▾ chevron. CSS rotation
  // (data-widget-state="mini" → rotate(-90deg)) handles the visual
  // collapse state. Positioned just left of the ⋯ trigger.
  var COLLAPSE_HTML = '<button type="button" class="wam-collapse-btn" aria-label="Collapse widget">▾</button>';

  // ── Action handlers ───────────────────────────────────────
  // Store the detected locale so action handlers use it for labels.
  var _attachedLocale = 'en';

  function handleToggle(slotEl, widgetName, menuEl, triggerEl) {
    // Read current state from the slot
    var currentState = slotEl.getAttribute('data-widget-state') || 'expanded';
    var newState = currentState === 'expanded' ? 'mini' : 'expanded';

    // Persist to localStorage
    var state = readState();
    state[widgetName] = newState;
    writeState(state);

    // Notify WidgetRegistry
    if (typeof window !== 'undefined' && window.WidgetRegistry &&
        typeof window.WidgetRegistry.setWidgetState === 'function') {
      window.WidgetRegistry.setWidgetState(slotEl, newState);
    } else {
      // Direct fallback
      slotEl.setAttribute('data-widget-state', newState);
    }

    // Update toggle label (locale-aware)
    var label = menuEl.querySelector('[data-wam-lbl="toggle"]');
    if (label) {
      if (_attachedLocale === 'es') {
        label.textContent = newState === 'expanded' ? 'Contraer' : 'Expandir';
      } else {
        label.textContent = newState === 'expanded' ? 'Collapse' : 'Expand';
      }
    }

    // Update collapse button aria-label (CSS rotation handles the visual)
    var collapseBtn = slotEl.querySelector('.wam-collapse-btn');
    if (collapseBtn && typeof collapseBtn.setAttribute === 'function') {
      collapseBtn.setAttribute('aria-label',
        newState === 'mini' ? 'Expand widget' : 'Collapse widget');
    }

    closeMenu(triggerEl, menuEl);
  }

  /**
   * Refresh the widget by invoking the widget-specific
   * `window.refresh{WidgetName}Widget` hook. Conventionally exposes the
   * canonical `refreshConditionsWidget(symbolEl)` shape per widget file;
   * when the hook is absent the ⋯ menu simply doesn't render this item
   * (handled in buildMenuHTML above), so this handler is defensive.
   */
  function handleRefresh(slotEl, widgetName, triggerEl, menuEl) {
    closeMenu(triggerEl, menuEl);
    if (typeof window === 'undefined') return;
    var hookName = 'refresh' + widgetName + 'Widget';
    var fn = window[hookName];
    if (typeof fn !== 'function') return;
    try { fn(slotEl); }
    catch (e) {
      // Surface the failure to the user via toast so a network-down refresh
      // isn't silent. Re-throwing would be too aggressive for a canonical
      // ⋯ menu action; toast is the right granularity — it surfaces the
      // error inline without breaking downstream UI. Console-warn stays as
      // best-effort dev diagnostics.
      try {
        if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
          window.globalShowToast(
            (e && (e.message || String(e))) || 'Refresh failed',
            'error',
            3000
          );
        }
      } catch (_) { /* best-effort toast — non-blocking */ }
      try {
        if (typeof console !== 'undefined') {
          console.warn('[WidgetActionMenu] refresh hook for', widgetName, 'threw:', e);
        }
      } catch (_) {}
    }
  }

  /**
   * Perform the actual hide after confirmation (or directly in fallback).
   * Extracted so the confirm dialog callback and the no-dialog fallback
   * share the same logic without code duplication.
   */
  function _performHide(slotEl, widgetName, slotId) {
    // Use slot-level hide first (immediate visual feedback).
    if (slotEl && slotEl.style) {
      slotEl.style.display = 'none';
    }

    // Persist to td_widget_visibility using the slotId key
    // (matches what globalArrangeDashboardWidgets checks).
    var hideKey = slotId || widgetName;
    var visOverride = {};
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem('td_widget_visibility');
        if (raw) visOverride = JSON.parse(raw) || {};
      }
    } catch (_) {}

    visOverride[hideKey] = false;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem('td_widget_visibility', JSON.stringify(visOverride));
      }
    } catch (_) {}

    // Also re-run the dashboard arrange function
    if (typeof window !== 'undefined' && typeof window.globalArrangeDashboardWidgets === 'function') {
      window.globalArrangeDashboardWidgets();
    }

    // ── Toast notification ───────────────────────────────────
    // Let the user know the widget is hidden and how to restore it.
    try {
      if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
        var locale = detectLocale();
        if (locale === 'es') {
          window.globalShowToast(
            '\ud83d\udc41\u200d Widget ocultado',
            'Puedes mostrarlo desde el panel Widgets en la barra lateral \u2192',
            { variant: 'success', duration: 4000 }
          );
        } else {
          window.globalShowToast(
            '\ud83d\udc41\u200d Widget hidden',
            'Show it again from the sidebar \u2192 Widgets panel',
            { variant: 'success', duration: 4000 }
          );
        }
      }
    } catch (_) { /* best-effort toast — non-blocking */ }
  }

  function handleHide(slotEl, widgetName, slotId, triggerEl, menuEl) {
    closeMenu(triggerEl, menuEl);

    // ── Confirmation dialog ─────────────────────────────────
    // Uses the app's globalShowConfirmDialogV2 (nice styled dialog)
    // instead of the native window.confirm(). In test environments
    // where the dialog isn't available, fall back to hiding directly.
    try {
      if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
        var locale = detectLocale();
        var confirmTitle = locale === 'es'
          ? '\u00bfOcultar widget?'
          : 'Hide "' + widgetName + '" widget?';
        var confirmBody = locale === 'es'
          ? 'Puedes mostrarlo de nuevo desde la barra lateral \u2192 Panel Widgets.'
          : 'You can show it again anytime from the sidebar \u2192 Widgets panel.';
        var confirmLabel = locale === 'es' ? 'Ocultar' : 'Hide';
        var cancelLabel = locale === 'es' ? 'Cancelar' : 'Cancel';

        window.globalShowConfirmDialogV2({
          title: confirmTitle,
          message: confirmBody,
          confirmLabel: confirmLabel,
          cancelLabel: cancelLabel,
          onConfirm: function () { _performHide(slotEl, widgetName, slotId); },
          iconHtml: '\ud83d\udc41\u200d',
          type: 'warning'
        });
        return; // dialog shows; hide runs on confirm via callback
      }
    } catch (_) { /* swallow — fall through to direct hide */ }

    // Fallback: no confirm dialog available (test env, early boot), hide directly.
    _performHide(slotEl, widgetName, slotId);
  }

  function handleSettings(slotEl, pluginId, triggerEl, menuEl) {
    closeMenu(triggerEl, menuEl);
    if (pluginId && typeof window !== 'undefined') {
      // Open preferences panel scrolled to the relevant plugin section
      if (typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('preferences', { section: pluginId });
      } else if (typeof window.globalOpenPreferencesModal === 'function') {
        window.globalOpenPreferencesModal(pluginId);
      }
    }
  }

  // ── Menu open/close ───────────────────────────────────────

  function openMenu(triggerEl, menuEl) {
    triggerEl.setAttribute('aria-expanded', 'true');
    menuEl.hidden = false;
    // Focus first menu item
    var first = menuEl.querySelector('[role="menuitem"]:not([disabled])');
    if (first) try { first.focus(); } catch (_) {}
  }

  function closeMenu(triggerEl, menuEl) {
    if (!triggerEl || !menuEl) return;
    triggerEl.setAttribute('aria-expanded', 'false');
    menuEl.hidden = true;
    // Return focus to the trigger
    try { triggerEl.focus(); } catch (_) {}
  }

  // ── Detect locale from the slot's context ─────────────────
  function detectLocale() {
    if (typeof window === 'undefined') return 'en';
    try {
      var stored = window.localStorage && window.localStorage.getItem('td_locale');
      if (stored === 'es') return 'es';
    } catch (_) {}
    // Check both global navigator and window.navigator for test sandbox compatibility.
    var nav = (typeof navigator !== 'undefined' && navigator) || (typeof window !== 'undefined' && window.navigator) || null;
    if (nav && nav.language && nav.language.slice(0, 2) === 'es') return 'es';
    return 'en';
  }

  // ── Attach ────────────────────────────────────────────────

  /**
   * Attach a ⋯ menu to a widget slot.
   * @param {HTMLElement} slotEl — the [data-widget] container
   * @param {string} widgetName — matches data-widget attribute
   * @param {string} [pluginId] — plugin ID for Settings action (optional)
   * @param {string} [slotId] — slot ID for hide persistence (e.g. 'slot-conditions')
   * @returns {boolean} — true if successfully attached
   */
  function attach(slotEl, widgetName, pluginId, slotId) {
    if (!slotEl || !widgetName) return false;
    // Prevent double-wiring
    if (slotEl.getAttribute(DATA_WIRED) === 'true') return false;

    // Build locale-aware menu
    var locale = detectLocale();
    _attachedLocale = locale;
    var menuHTML = locale === 'es' ? buildMenuHTML_es(widgetName, pluginId) : buildMenuHTML(widgetName, pluginId);
    var menuEl = null;
    var triggerEl = null;

    // Inject trigger button as first child of slot
    slotEl.insertAdjacentHTML('afterbegin', TRIGGER_HTML);
    triggerEl = slotEl.querySelector('.' + MENU_TRIGGER_CLASS);

    // Inject collapse/expand toggle button (also as early child, before
    // the widget content, so it positions properly in the header area).
    // Use adjacent sibling to the trigger for proper ordering.
    // Since we can't easily inject between existing children, prepend
    // the collapse button first, then the trigger on top. The CSS
    // absolute positioning handles visual placement independently.
    slotEl.insertAdjacentHTML('afterbegin', COLLAPSE_HTML);
    var collapseBtn = slotEl.querySelector('.wam-collapse-btn');

    // Inject menu as adjacent sibling or last child
    slotEl.insertAdjacentHTML('beforeend', menuHTML);
    menuEl = slotEl.querySelector('.' + MENU_CLASS);

    if (!triggerEl || !menuEl) return false;

    // Restore persisted state.
    // Note: do NOT set data-widget-state on the slot before calling
    // WidgetRegistry.setWidgetState() — that would cause setWidgetState's
    // oldState === newState guard to early-return, skipping the wrapper
    // mirror + child-hiding logic. Let setWidgetState own the attribute.
    try {
      var state = readState();
      if (state[widgetName] === 'mini') {
        // CSS rotation handles the visual; just set the aria-label
        if (collapseBtn) {
          collapseBtn.setAttribute('aria-label', 'Expand widget');
        }
        // Notify WidgetRegistry (sets slot attr + wrapper mirror + hides children)
        if (typeof window !== 'undefined' && window.WidgetRegistry &&
            typeof window.WidgetRegistry.setWidgetState === 'function') {
          window.WidgetRegistry.setWidgetState(slotEl, 'mini');
        } else {
          // Fallback: set slot attr + CSS class
          slotEl.setAttribute('data-widget-state', 'mini');
          if (slotEl.classList) slotEl.classList.add('widget-mini');
        }
        // Update toggle label
        var lbl = menuEl.querySelector('[data-wam-lbl="toggle"]');
        if (lbl) lbl.textContent = locale === 'es' ? 'Expandir' : 'Expand';
      }
    } catch (_) {}

    // Mark as wired
    slotEl.setAttribute(DATA_WIRED, 'true');

    // ── Event listeners (stored on the slot for cleanup) ────
    // Collapse button click: toggle mini/expanded state directly
    var onCollapseClick = function (e) {
      e.stopPropagation();
      handleToggle(slotEl, widgetName, menuEl, triggerEl);
    };
    if (collapseBtn) {
      collapseBtn.addEventListener('click', onCollapseClick);
    }

    // Trigger click: open/close menu
    var onTriggerClick = function (e) {
      e.stopPropagation();
      var isOpen = triggerEl.getAttribute('aria-expanded') === 'true';
      if (isOpen) {
        closeMenu(triggerEl, menuEl);
      } else {
        openMenu(triggerEl, menuEl);
      }
    };
    triggerEl.addEventListener('click', onTriggerClick);

    // Menu item click: dispatch action
    var onMenuClick = function (e) {
      var item = e.target.closest('[data-wam-action]');
      if (!item) return;
      e.stopPropagation();

      var action = item.getAttribute('data-wam-action');
      switch (action) {
        case 'toggle':
          handleToggle(slotEl, widgetName, menuEl, triggerEl);
          break;
        case 'refresh':
          handleRefresh(slotEl, widgetName, triggerEl, menuEl);
          break;
        case 'hide':
          handleHide(slotEl, widgetName, slotId, triggerEl, menuEl);
          break;
        case 'settings':
          handleSettings(slotEl, pluginId, triggerEl, menuEl);
          break;
      }
    };
    menuEl.addEventListener('click', onMenuClick);

    // Outside click: close menu
    var onOutsideClick = function (e) {
      if (triggerEl.getAttribute('aria-expanded') !== 'true') return;
      if (slotEl.contains(e.target)) return;
      closeMenu(triggerEl, menuEl);
    };
    // Use a capture-phase document listener (clean up with detach)
    var doc = slotEl.ownerDocument || document;
    if (doc) doc.addEventListener('click', onOutsideClick, true);

    // Keyboard nav: Tab/Escape closes, Arrow keys navigate items
    var onKeydown = function (e) {
      if (triggerEl.getAttribute('aria-expanded') !== 'true') return;
      var items = Array.prototype.slice.call(menuEl.querySelectorAll('[role="menuitem"]:not([disabled])'));

      if (e.key === 'Escape') {
        e.preventDefault();
        closeMenu(triggerEl, menuEl);
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        closeMenu(triggerEl, menuEl);
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        var idx = items.indexOf(doc.activeElement);
        if (e.key === 'ArrowDown') idx = Math.min(idx + 1, items.length - 1);
        else idx = Math.max(idx - 1, 0);
        if (items[idx]) try { items[idx].focus(); } catch (_) {}
      }
    };
    doc.addEventListener('keydown', onKeydown);

    // Store cleanup references on the slot itself
    slotEl.__wamCleanup = function () {
      if (collapseBtn && collapseBtn.parentNode) collapseBtn.parentNode.removeChild(collapseBtn);
      if (triggerEl && triggerEl.parentNode) triggerEl.parentNode.removeChild(triggerEl);
      if (menuEl && menuEl.parentNode) menuEl.parentNode.removeChild(menuEl);
      if (doc) doc.removeEventListener('click', onOutsideClick, true);
      if (doc) doc.removeEventListener('keydown', onKeydown);
      if (triggerEl) triggerEl.removeEventListener('click', onTriggerClick);
      if (collapseBtn) collapseBtn.removeEventListener('click', onCollapseClick);
      if (menuEl) menuEl.removeEventListener('click', onMenuClick);
      slotEl.removeAttribute(DATA_WIRED);
      slotEl.__wamCleanup = null;
    };

    return true;
  }

  /**
   * Detach the ⋯ menu from a widget slot.
   * @param {HTMLElement} slotEl
   */
  function detach(slotEl) {
    if (!slotEl) return;
    if (typeof slotEl.__wamCleanup === 'function') {
      slotEl.__wamCleanup();
    }
  }

  // ── Expose on window ──────────────────────────────────────

  if (typeof window !== 'undefined') {
    window.widgetActionMenu = {
      attach: attach,
      detach: detach,
      // Expose for tests
      _closeMenu: closeMenu,
      _openMenu: openMenu,
    };
  }

})();
