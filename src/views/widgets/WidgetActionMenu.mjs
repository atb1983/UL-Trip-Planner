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

  'use strict';

  var MENU_TRIGGER_CLASS = 'wam-trigger';
  // Expand-to-full control. Same class family as the trigger so the header
  // keeps one visual language; a distinct class so it can be styled,
  // queried and torn down on its own.
  var EXPAND_CLASS = 'wam-expand';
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

  function isWidgetCollapsed(slotEl, widgetName) {
    if (!slotEl) return false;
    // 1. Direct slot attribute
    var slotState = slotEl.getAttribute ? slotEl.getAttribute('data-widget-state') : null;
    if (slotState === 'mini') return true;
    if (slotState === 'expanded') return false;

    // 2. Class on slot
    if (slotEl.classList && (slotEl.classList.contains('widget-mini') || slotEl.classList.contains('is-collapsed') || slotEl.classList.contains('collapsed') || slotEl.classList.contains('mini'))) {
      return true;
    }

    // 3. Widget wrapper inside slot
    var widgetEl = slotEl.querySelector ? slotEl.querySelector('.widget, [class*="widget"]') : null;
    if (widgetEl) {
      var wState = widgetEl.getAttribute ? widgetEl.getAttribute('data-widget-state') : null;
      if (wState === 'mini') return true;
      if (wState === 'expanded') return false;
      if (widgetEl.classList && (widgetEl.classList.contains('widget-mini') || widgetEl.classList.contains('is-collapsed') || widgetEl.classList.contains('collapsed') || widgetEl.classList.contains('mini'))) {
        return true;
      }
      if (widgetEl.querySelector && widgetEl.querySelector('[data-widget-state-hidden]')) {
        return true;
      }
    }

    // 4. WidgetRegistry check if available
    if (typeof window !== 'undefined' && window.WidgetRegistry && typeof window.WidgetRegistry.getWidgetState === 'function') {
      var regState = window.WidgetRegistry.getWidgetState(slotEl);
      if (regState === 'mini') return true;
      if (regState === 'expanded') return false;
    }

    // 5. Persisted state in localStorage
    if (widgetName) {
      var state = readState();
      if (state && state[widgetName] === 'mini') return true;
      if (state && state[widgetName] === 'expanded') return false;
    }

    return false;
  }

  function syncToggleLabel(slotEl, menuEl, widgetName) {
    if (!menuEl) return;
    var lbl = menuEl.querySelector('[data-wam-lbl="toggle"]');
    if (!lbl) return;
    var isMini = isWidgetCollapsed(slotEl, widgetName);
    lbl.textContent = isMini
      ? _wamT('widget.wam.expand', 'Expand', 'Expandir')
      : _wamT('widget.wam.collapse', 'Collapse', 'Contraer');
  }

  /**
   * THE CARD A SLOT STATES. A registry slot wraps its widget in a
   * `[data-widget]` container; a legacy overview card (`#ov-timer-card`) IS the
   * widget, and passes itself as the slot. Collapse and restore must land on the
   * element that carries the collapsed styles, or the menu's label and the card
   * disagree (user report 2026-12-12: the Trip Timer collapsed itself back open
   * after every reload).
   */
  function _cardOf(slotEl) {
    if (!slotEl) return null;
    try {
      if (slotEl.classList && slotEl.classList.contains('widget')) return slotEl;
      return slotEl.querySelector ? slotEl.querySelector('.widget') : null;
    } catch (_) { return null; }
  }

  /**
   * Apply mini/expanded to BOTH the slot and the card it states. The registry
   * owns the slot; the card is what renders collapsed, so both get the state and
   * the class the collapsed CSS keys off.
   */
  function _applyState(slotEl, newState) {
    if (!slotEl) return;
    var card = _cardOf(slotEl);
    var apply = function (el) {
      if (!el || !el.setAttribute) return;
      el.setAttribute('data-widget-state', newState);
      if (!el.classList) return;
      if (newState === 'mini') {
        el.classList.add('widget-mini');
        el.classList.add('is-collapsed');
      } else {
        el.classList.remove('widget-mini');
        el.classList.remove('is-collapsed');
      }
    };
    apply(slotEl);
    apply(card);
  }

  /** The widget name a slot is persisted under. */
  function _nameOf(slotEl) {
    try {
      return (slotEl && slotEl.getAttribute && slotEl.getAttribute('data-widget')) || '';
    } catch (_) { return ''; }
  }

  // ── Menu HTML ─────────────────────────────────────────────

  function buildMenuHTML(widgetName, pluginId) {
    var settingsLabel = _wamT('widget.wam.settings', 'Settings', 'Configuración');
    var refreshLabel = _wamT('widget.wam.refresh', 'Refresh', 'Actualizar');
    var hideLabel = _wamT('widget.wam.hide', 'Hide widget', 'Ocultar widget');
    var collapseLabel = _wamT('widget.wam.collapse', 'Collapse', 'Contraer');
    var menuAria = _wamT('widget.wam.menuAria', widgetName + ' widget options', 'Opciones de ' + widgetName);

    var _wamIco = function (name, fallback) {
      return ((typeof window !== 'undefined' && window.UL_ICONS) || {})[name] || fallback || '';
    };
    var settingsItem = pluginId
      ? '<button type="button" class="wam-item wam-item-settings" data-wam-action="settings" role="menuitem">' +
          '<span class="wam-item-ico">' + _wamIco('svgSettings', '') + '</span> ' + _escapeAttr(settingsLabel) +
        '</button>'
      : '<button type="button" class="wam-item wam-item-settings" data-wam-action="settings" disabled role="menuitem" aria-disabled="true">' +
          '<span class="wam-item-ico">' + _wamIco('svgSettings', '') + '</span> ' + _escapeAttr(settingsLabel) +
        '</button>';

    // Refresh is opt-in per widget: only render when a matching
    // `window.refresh{WidgetName}Widget` hook exists. Keeps widgets
    // without a refresh handler (read-only views) free of noise.
    var hasRefreshHook = typeof window !== 'undefined'
      && typeof window['refresh' + widgetName + 'Widget'] === 'function';
    var refreshItem = hasRefreshHook
      ? '<button type="button" class="wam-item wam-item-refresh" data-wam-action="refresh" role="menuitem">' +
          '<span class="wam-item-ico">' + _wamIco('svgRefresh', '') + '</span> ' + _escapeAttr(refreshLabel) +
        '</button>'
      : '';

    return '' +
      '<div class="' + MENU_CLASS + '" role="menu" aria-label="' + _escapeAttr(menuAria) + '" hidden>' +
        '<button type="button" class="wam-item" data-wam-action="toggle" role="menuitem">' +
          '<span class="wam-item-ico">' + _wamIco('svgRuler', '') + '</span> <span class="wam-item-lbl" data-wam-lbl="toggle">' + _escapeAttr(collapseLabel) + '</span>' +
        '</button>' +
        refreshItem +
        '<button type="button" class="wam-item" data-wam-action="hide" role="menuitem">' +
          // "Hide" is the eye-off state: the icon must say WHICH way the toggle
          // goes, not merely that eyes are involved.
          '<span class="wam-item-ico">' + ((window.UL_ICONS || {}).svgEyeOff || '') + '</span> ' + _escapeAttr(hideLabel) +
        '</button>' +
        settingsItem +
      '</div>';
  }

  // ── Self-contained WAM CSS ────────────────────────────────
  // Injected once per page load when the first widget is wired.
  // .wam-trigger sits inside .w-h at the natural flex end (right).
  // .wam-menu is the dropdown, positioned absolute below the trigger.
  var WAM_CSS = ''
    + '.wam-trigger{display:inline-flex;align-items:center;justify-content:center;position:absolute;top:0;right:0;width:26px;height:26px;padding:0;margin-top:0;margin-bottom:0;background:transparent;border:1px solid transparent;border-radius:6px;color:var(--text-tertiary,#64748b);cursor:pointer;font-size:16px;line-height:1;transition:all 0.18s cubic-bezier(0.4,0,0.2,1);outline:none;z-index:1}'
    + '.wam-trigger:hover{background:rgba(255,255,255,0.08);border-color:rgba(255,255,255,0.12);color:var(--text-primary,#f8fafc);transform:scale(1.08);box-shadow:0 2px 8px rgba(0,0,0,0.25)}'
    + '.wam-trigger:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.wam-trigger[aria-expanded="true"]{background:rgba(6,182,212,0.14);border-color:rgba(6,182,212,0.3);color:var(--accent,#06b6d4)}'
    + '.wam-dots{display:inline-flex;align-items:center;justify-content:center;line-height:0}'
    // Expand-to-full button. Deliberately the SAME metrics and hover/focus
    // treatment as .wam-trigger so the pair reads as one control group; it
    // differs only in glyph and in never having a "pressed" state.
+ '.wam-expand{ font-family:inherit;display:inline-flex;align-items:center;justify-content:center;position:absolute;top:0;right:28px;width:26px;height:26px;padding:0;margin-top:0;margin-bottom:0;background:transparent;border:1px solid transparent;border-radius:6px;color:var(--text-tertiary,#64748b);cursor:pointer;font-size:14px;line-height:1;transition:all 0.18s cubic-bezier(0.4,0,0.2,1);outline:none;z-index:1}'
+ '.wam-expand:hover{background:rgba(255,255,255,0.08);border-color:rgba(255,255,255,0.12);color:var(--text-primary,#f8fafc);transform:scale(1.08);box-shadow:0 2px 8px rgba(0,0,0,0.25)}'
+ '.wam-expand:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
+ '.wam-expand-ico{display:inline-flex;align-items:center;justify-content:center;line-height:0}'
    // When the trigger is embedded in the widget header (.w-h), drop the
    // absolute card-corner anchoring and let the flex row place it at the
    // top-right of the header. Meta-badges keep their own auto margin and
    // the trigger follows with a small gap.
+ '.widget .w-h .wam-expand{position:static;top:auto;right:auto;margin-left:auto;align-self:center}'
    + '.widget .w-h .wam-trigger{position:static;top:auto;right:auto;margin-left:auto;align-self:center}'
    // The pair must stay visually joined. TWO `margin-left:auto` rules would
    // split the free space between them and drift the pair away from the card
    // edge, so when the expand button is present it owns the auto margin and
    // the ⋯ that follows it takes a fixed gap. Higher specificity than the
    // `.wam-trigger` rule above (4 selectors vs 3), so it wins regardless of
    // source order. A widget with no Full variant has no expand button and
    // keeps its own auto margin.
+ '.widget .w-h .wam-expand + .wam-trigger{margin-left:2px}'
    // When the trigger is embedded in the widget header (.w-h), drop the
    // absolute card-corner anchoring and let the flex row place it at the
    // top-right of the header. Meta-badges keep their own auto margin and
    // the trigger follows with a small gap.
    + '.widget .w-h .wam-trigger{position:static;top:auto;right:auto;margin-left:auto;align-self:center}'
    + '.widget .w-h .w-meta + .wam-trigger{margin-left:8px}'
    + '.widget .w-h .widget-actions + .wam-trigger{margin-left:6px}'
    + '.wam-menu{position:absolute;top:100%;right:0;min-width:180px;margin-top:4px;padding:4px;background:linear-gradient(180deg,rgba(255,255,255,0.04) 0%,rgba(255,255,255,0) 30%),var(--surface-2,#0f1624);border:1px solid rgba(255,255,255,0.14);border-radius:10px;box-shadow:0 12px 40px rgba(0,0,0,0.6),inset 0 1px 1px rgba(255,255,255,0.05);pointer-events:auto;z-index:1000;font-size:11px;font-weight:600;color:var(--text-secondary,#94a3b8)}'
    + '.wam-item{display:flex;align-items:center;gap:8px;width:100%;margin:0;padding:7px 10px;background:transparent;border:none;border-radius:6px;cursor:pointer;color:var(--text-secondary,#94a3b8);font-size:11px;font-weight:600;line-height:1;text-align:left;transition:background 0.12s ease,color 0.12s ease}'
    + '.wam-item:hover{background:rgba(6,182,212,0.1);color:var(--text-primary,#f8fafc)}'
    + '.wam-item:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:-1px}'
    + '.wam-item[disabled]{opacity:0.4;cursor:not-allowed}'
    + '.wam-item-ico{display:inline-flex;align-items:center;justify-content:center;font-size:13px;line-height:1;width:18px;height:18px;text-align:center;flex-shrink:0}';

  // Track whether WAM CSS has been injected (once per page load).
  var _wamCssInjected = false;

  // ── Menu trigger HTML ─────────────────────────────────────
  // Injected inside .w-h (widget header) at the natural flex end.
  // aria-label is locale-aware so screen readers get the right language
  // (matches the locale-switched menu items below).

  function buildTriggerHTML(locale) {
    var label = _wamT('widget.wam.triggerAria', 'Widget options', 'Opciones de widget');
    return '<button type="button" class="wam-trigger" aria-haspopup="true" aria-expanded="false" aria-label="' + _escapeAttr(label) + '">' +
      '<span aria-hidden="true" class="wam-dots">⋯</span></button>';
  }

  // ── Expand-to-full button ────────────────────────────────
  // Sits immediately LEFT of the ⋯ in the same header row (user request): one
  // glance, two affordances — expand the widget into the right panel, or open
  // its options menu.
  //
  // Rendered ONLY when `globalHasWidgetFullPanel` says a `<Name>Full` variant
  // exists, so a widget without one never gets a button that would either do
  // nothing or, worse, open a different surface (the dedicated inspector
  // panels in PANEL_MAP). The predicate is the same question
  // `globalOpenWidgetFullPanel` resolves — kept in DashboardView.mjs beside it
  // so the two cannot disagree.
  //
  // A real `<button>`, not a span+role: it must be reachable by Tab and
  // activated by Enter/Space for free, and BaseWidget's CAPTURE-phase header
  // collapse handler deliberately lets native interactive controls inside a
  // `.w-h` keep their own click (see `_headerInteractive`), which a fake
  // control would not earn.
  function buildExpandHTML(widgetName) {
    // Escape INLINE (see `_escapeAttr`): a bare `label` variable would read as
    // unescaped debt and push this file one over its baselined count.
    var label = _wamT('widget.options.openFullPanel', 'Open full view', 'Abrir vista completa');
    // No `title` — the accessible name is the aria-label, and this project
    // deliberately strips native tooltips from widget chrome
    // (RailMounts.removeRailTabTooltips: a black tooltip box over the
    // neighbouring icon is worse than no tooltip). `aria-label` alone also
    // keeps a text attribute free of interpolated markup
    // (AGENTS §3.6 / audit:attr-escaping).
    return '<button type="button" class="wam-expand" data-wam-expand="' + String(widgetName || '') +
      '" aria-label="' + _escapeAttr(label) + '">' +
      '<span aria-hidden="true" class="wam-expand-ico">⛶</span></button>';
  }

  // Text attributes are TEXT (AGENTS §3.6). Translators edit catalogs; a
// catalog value can legally contain quotes or angle brackets, and one
// unescaped `"` would terminate the attribute and corrupt the rest of the
// tag.
//
// The NAME matters as much as the body: `audit:attr-escaping` decides a chunk
// is safe by matching an escape helper AT THE CALL SITE
// (`/_?(esc|escape)[A-Za-z0-9_$]*\s*\(/`). Assigning the escaped result to a
// variable first would leave the attribute concatenating a bare identifier and
// put this file one over its baselined count.
function _escapeAttr(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Locale-aware copy with the same resolution order the rest of the app uses:
  // the global translate bridge, then the flat catalog for the active locale,
  // then the caller's fallback. Keys carry EN+ES in js/i18n-dict.mjs.
  function _wamT(key, fallbackEn, fallbackEs) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
        var bridged = window.globalT(key);
        if (bridged) return bridged;
      }
      if (typeof window !== 'undefined' && window.i18nDict && window.i18nDict[key]) {
        var entry = window.i18nDict[key];
        var loc = detectLocale();
        return entry[loc] || entry.en || fallbackEn;
      }
    } catch (_) { /* fall through */ }
    return detectLocale() === 'es' ? fallbackEs : fallbackEn;
  }

  // ── Action handlers ───────────────────────────────────────
  // Store the detected locale so action handlers use it for labels.
  var _attachedLocale = 'en';

  function handleToggle(slotEl, widgetName, menuEl, triggerEl) {
    // Read current state from the slot
    var isCurrentlyMini = isWidgetCollapsed(slotEl, widgetName);
    var newState = isCurrentlyMini ? 'expanded' : 'mini';

    // Persist to localStorage
    var state = readState();
    state[widgetName] = newState;
    writeState(state);

    // Notify WidgetRegistry. A legacy overview card is not a registry slot, so
    // the registry answers nothing for it — the card itself is then the element
    // that must carry the state (and the restored one on the next boot).
    var knownToRegistry = false;
    try {
      knownToRegistry = !!(typeof window !== 'undefined' && window.WidgetRegistry &&
        typeof window.WidgetRegistry.setWidgetState === 'function' &&
        window.WidgetRegistry.getWidgetState && window.WidgetRegistry.getWidgetState(slotEl));
    } catch (_) { knownToRegistry = false; }
    if (typeof window !== 'undefined' && window.WidgetRegistry &&
        typeof window.WidgetRegistry.setWidgetState === 'function') {
      try { window.WidgetRegistry.setWidgetState(slotEl, newState); } catch (_) {}
    }
    if (!knownToRegistry) _applyState(slotEl, newState);

    // Update toggle label (locale-aware)
    syncToggleLabel(slotEl, menuEl, widgetName);

    closeMenu(triggerEl, menuEl);
  }

  /**
   * Refresh the widget by invoking the widget-specific
   * `window.refresh{WidgetName}Widget` hook. Conventionally exposes the    * canonical `refreshForecastWidget(symbolEl)` shape per widget file;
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
    // Hide the CARD, not only the slot (user report 2026-12-12: "Hide widget …
    // doesn't work"). A legacy overview card passes itself as the slot, and a
    // registry slot wraps the card: the element that paints is `.widget`, so it
    // is the one that must go.
    var hideCard = _cardOf(slotEl);
    try {
      if (hideCard && hideCard.style) hideCard.style.display = 'none';
      if (slotEl && slotEl.style && slotEl !== hideCard) slotEl.style.display = 'none';
    } catch (_) { /* a detached card is already gone */ }

    // Persist to td_widget_visibility using the slotId key
    // (matches what globalArrangeDashboardWidgets checks).
    // PR-R3.1: route through the canonical WidgetPersistence adapter
    // (src/widgets/ids.mjs) when the hide key is a canonical slot ID;
    // fall back to the raw key for legacy/non-canonical widget names so
    // behavior is preserved in every environment.
    var hideKey = slotId || widgetName;
    var visOverride = {};
    var canUseAdapter = false;
    try {
      canUseAdapter = typeof window !== 'undefined' && !!window.WidgetPersistence &&
        typeof window.WidgetPersistence.load === 'function' &&
        typeof window.WidgetPersistence.save === 'function' &&
        typeof window.WidgetIds === 'object' && window.WidgetIds &&
        typeof window.WidgetIds.isCanonicalId === 'function' &&
        window.WidgetIds.isCanonicalId(hideKey);
    } catch (_) {}
    try {
      if (canUseAdapter) {
        visOverride = window.WidgetPersistence.load();
      } else if (typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem('td_widget_visibility');
        if (raw) visOverride = JSON.parse(raw) || {};
      }
    } catch (_) {}

    visOverride[hideKey] = false;
    try {
      if (canUseAdapter) {
        window.WidgetPersistence.save(visOverride);
      } else if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem('td_widget_visibility', JSON.stringify(visOverride));
      }
    } catch (_) {}

    // Also re-run the dashboard arrange function
    if (typeof window !== 'undefined' && typeof window.globalArrangeDashboardWidgets === 'function') {
      window.globalArrangeDashboardWidgets();
    }

    // ── Toast notification ───────────────────────────────────
    // Let the user know the widget is hidden and how to restore it.
    // A LEGACY CARD HAS NO RESTORE CONTROL (user report 2026-12-12: "Hide widget
    // doesn't work" on the Trip Timer). Its key is not a canonical slot, so the
    // dashboard arrange pass ignores it on the next load and there is no panel
    // that could bring it back. Persisting it would hide the card with no way
    // home, so the toast says what actually happens.
    if (!canUseAdapter) {
      try {
        if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
          var msg = detectLocale() === 'es'
            ? 'Ocultado hasta que recargues la página'
            : 'Hidden until you reload the page';
          window.globalShowToast('\ud83d\udc41\uFE0F\u200d ' + (detectLocale() === 'es' ? 'Widget ocultado' : 'Widget hidden'),
            msg, { variant: 'success', duration: 4000 });
        }
      } catch (_) {}
      return;
    }
    try {
      if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
        var locale = detectLocale();
        if (locale === 'es') {
          window.globalShowToast(
            '\ud83d\udc41\uFE0F\u200d Widget ocultado',
            'Puedes mostrarlo desde el panel Widgets en la barra lateral \u2192',
            { variant: 'success', duration: 4000 }
          );
        } else {
          window.globalShowToast(
            '\ud83d\udc41\uFE0F\u200d Widget hidden',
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
          iconHtml: '\ud83d\udc41\uFE0F\u200d',
          type: 'warning'
        });
        return; // dialog shows; hide runs on confirm via callback
      }
    } catch (_) { /* swallow — fall through to direct hide */ }

    // Fallback: no confirm dialog available (test env, early boot), hide directly.
    _performHide(slotEl, widgetName, slotId);
  }

  // Map pluginId → right-inspector config panel id (mirrors the
  // PreferencesPanel CONFIG_PANEL_FOR map). Plugins without a dedicated
  // panel fall back to the Preferences section.
  var CONFIG_PANEL_BY_PLUGIN = {
    // The Inspiration dashboard widget is a Discovery-plugin surface
    // (catalogue: slot-inspiration under the discovery plugin), so the
    // ⋯ Settings action must open the inspiration-config right panel.
    discovery: 'inspiration-config',
    // The Celestial Outlook widget is a Celestial-plugin surface.
    celestial: 'celestial-outlook-config',
    inspiration: 'inspiration-config',
    activities: 'activities-config',
    notifications: 'notifications-config',
    network: 'network-config'
  };

  function handleSettings(slotEl, pluginId, triggerEl, menuEl) {
    closeMenu(triggerEl, menuEl);
    if (!pluginId || typeof window === 'undefined') return;
    // User request: the ⋯ Settings action must point at the SAME action as
    // the widget's in-card settings gear — the plugin's right-inspector
    // config panel (Inspiration → 'inspiration-config'), falling back to
    // the Preferences panel section when no dedicated panel exists.
    try {
      var panelId = CONFIG_PANEL_BY_PLUGIN[pluginId];
      if (panelId && window.globalRightInspector &&
          typeof window.globalRightInspector.mountPanel === 'function') {
        window.globalRightInspector.mountPanel(panelId);
        return;
      }
    } catch (_) { /* fall through to Preferences */ }
    if (typeof window.globalShowPanel === 'function') {
      window.globalShowPanel('preferences', { section: pluginId });
    } else if (typeof window.globalOpenPreferencesModal === 'function') {
      window.globalOpenPreferencesModal(pluginId);
    }
  }

  // ── Menu open/close ───────────────────────────────────────

  function openMenu(triggerEl, menuEl) {
    triggerEl.setAttribute('aria-expanded', 'true');
    menuEl.hidden = false;

    // Prevent clipping: .widget has overflow:hidden which cuts off the
    // absolutely-positioned dropdown menu. Save + override so the menu
    // renders fully outside the widget card bounds.
    var widgetEl = menuEl.closest('.widget');
    if (widgetEl) {
      menuEl.__wamSavedOverflow = widgetEl.style.overflow;
      widgetEl.style.overflow = 'visible';
    }

    // Stacking fix: .widget uses backdrop-filter (creates a stacking context),
    // so the menu's z-index can never escape the card — a later sibling card
    // would paint OVER the open dropdown. Lift the SLOT (the grid item) above
    // its siblings via [data-widget].wam-open { z-index: 100 } (shared CSS).
    var slotEl = menuEl.closest('[data-widget]');
    if (slotEl && slotEl.classList) {
      slotEl.classList.add(MENU_OPEN_CLASS);
      menuEl.__wamOpenSlot = slotEl;
    }

    // Sync toggle label to the widget's real live state every time the menu
    // opens — catches dashboard default-mini and any external state changes.
    if (slotEl) {
      var widgetName = slotEl.getAttribute('data-widget');
      try { syncToggleLabel(slotEl, menuEl, widgetName); } catch (_) {}
    }

    // Focus first menu item
    var first = menuEl.querySelector('[role="menuitem"]:not([disabled])');
    if (first) try { first.focus(); } catch (_) {}
  }

  function closeMenu(triggerEl, menuEl) {
    if (!triggerEl || !menuEl) return;
    triggerEl.setAttribute('aria-expanded', 'false');
    menuEl.hidden = true;

    // Restore overflow to CSS-class default
    if (menuEl.__wamSavedOverflow !== undefined) {
      var widgetEl = menuEl.closest('.widget');
      if (widgetEl) {
        widgetEl.style.overflow = menuEl.__wamSavedOverflow;
      }
      menuEl.__wamSavedOverflow = undefined;
    }

    // Drop the stacking lift from the slot (see openMenu).
    if (menuEl.__wamOpenSlot) {
      try {
        menuEl.__wamOpenSlot.classList.remove(MENU_OPEN_CLASS);
      } catch (_) {}
      menuEl.__wamOpenSlot = null;
    }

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
    // User report 2026-09: widgets showed TWO ⋯ buttons. Several callers
    // (ActiveTripView mount loop, CelestialOutlook config regenerate, Dashboard
    // deferred re-apply) strip the data-wam-wired guard with
    // removeAttribute('data-wam-wired') to force re-injection after a
    // re-render wipe. If the self-heal observer already re-injected a
    // trigger in the meantime, the stripped guard alone lets this attach
    // inject a SECOND trigger + menu next to the first. A trigger already
    // in the DOM means the menu is present — never double-inject. Re-set
    // the guard so the wired state stays consistent.
    if (slotEl.querySelector('.' + MENU_TRIGGER_CLASS)) {
      slotEl.setAttribute(DATA_WIRED, 'true');
      return false;
    }

    // Build locale-aware menu
    var locale = detectLocale();
    _attachedLocale = locale;
    var menuHTML = buildMenuHTML(widgetName, pluginId);
    var menuEl = null;
    var triggerEl = null;
    var expandEl = null;

    // Inject WAM CSS once per page load (idempotent).
    if (!_wamCssInjected && typeof document !== 'undefined' && document.head) {
      _wamCssInjected = true;
      var wamStyleEl = document.createElement('style');
      wamStyleEl.id = 'wam-inline-css';
      wamStyleEl.textContent = WAM_CSS;
      document.head.appendChild(wamStyleEl);
    }

    // Inject the ⋯ trigger INSIDE the widget header (.w-h) at the flex end
    // (top-right of the header row), so it always sits with the title.
    // Widgets without a .w-h header fall back to the card's top-right corner.
    // The dropdown menu stays a slot-level child so .widget's overflow:hidden
    // never clips it.
    var widgetEl = slotEl.querySelector('.widget');
    if (widgetEl) {
      // Save the prior inline position so detach can restore it exactly
      // (the slot gets position:relative only while WAM is attached, so the
      // absolutely-positioned dropdown anchors to it).
      slotEl.__wamSavedPosition = slotEl.style.position || '';
      slotEl.style.position = 'relative';
      var triggerHTML = buildTriggerHTML(locale);
      // Expand-to-full, injected in the SAME call so it lands immediately
      // before the ⋯ in the header's DOM order (that is what puts it on the
      // left). Asked of the ONE predicate in DashboardView.mjs, which mirrors
      // `globalOpenWidgetFullPanel`'s resolution — a widget with no Full
      // variant gets no button.
      var hasFull = false;
      try {
        hasFull = typeof window !== 'undefined' &&
          typeof window.globalHasWidgetFullPanel === 'function' &&
          window.globalHasWidgetFullPanel(widgetName) === true;
      } catch (_) { /* no predicate → no button */ }
      if (hasFull) triggerHTML = buildExpandHTML(widgetName) + triggerHTML;
      var headerEl = widgetEl.querySelector('.w-h');
      if (headerEl && typeof headerEl.insertAdjacentHTML === 'function') {
        headerEl.insertAdjacentHTML('beforeend', triggerHTML);
      } else {
        slotEl.insertAdjacentHTML('afterbegin', triggerHTML);
      }
      triggerEl = slotEl.querySelector('.' + MENU_TRIGGER_CLASS);
      expandEl = hasFull ? slotEl.querySelector('.' + EXPAND_CLASS) : null;
      // Anchor dropdown next to trigger so its absolute top:100% pins to the header, not the slot
      var menuParent = triggerEl ? triggerEl.parentNode : slotEl;
      menuParent.insertAdjacentHTML('beforeend', menuHTML);
      menuEl = slotEl.querySelector('.' + MENU_CLASS);
    } else {
      return false;
    }

    if (!triggerEl || !menuEl) return false;

    // Restore persisted state + sync the toggle label to the ACTUAL state.
    // setWidgetState owns data-widget-state: it re-applies the wrapper mirror
    // + child hiding on every call, so restoring here is safe even when the
    // slot already carries the state from an earlier layout pass.
    try {
      // THE CARD'S OWN NAME, when the caller handed us a legacy overview card
      // that carries no `data-widget` (it passes itself as the slot).
      var stateName = widgetName || _nameOf(slotEl);
      var state = readState();
      var persisted = stateName ? state[stateName] : null;
      if (persisted === 'mini') {
        if (typeof window !== 'undefined' && window.WidgetRegistry &&
            typeof window.WidgetRegistry.setWidgetState === 'function') {
          try { window.WidgetRegistry.setWidgetState(slotEl, 'mini'); } catch (_) {}
        }
        // Restore on the card as well: the collapsed styles key off it, and a
        // registry slot that answered nothing left the card expanded.
        _applyState(slotEl, 'mini');
      } else if (persisted === 'expanded') {
        _applyState(slotEl, 'expanded');
      }
      // Sync the toggle label to match the actual live state (locale-aware).
      // isWidgetCollapsed reads the DOM attr, classes, registry, and persisted
      // state — so it correctly labels even dashboard default-mini slots that
      // were set by the deferred re-apply AFTER attach() ran.
      syncToggleLabel(slotEl, menuEl, widgetName);
    } catch (_) {}

    // Mark as wired
    slotEl.setAttribute(DATA_WIRED, 'true');

    // ── Self-healing re-injection ────────────────────────────────
    // Widget re-renders (weather refresh, Inspiration cycles, profile
    // changes, visibility toggles) replace slotEl.innerHTML, which silently
    // wipes the injected .wam-trigger + .wam-menu. DashboardView re-attaches
    // on timers only; a MutationObserver here re-injects the trigger the
    // moment ANY re-render drops it, so the ⋯ stays consistently visible
    // across all widgets. Cleaned up in detach().
    var healObserver = null;
    if (typeof MutationObserver !== 'undefined' && slotEl.isConnected) {
      try {
        healObserver = new MutationObserver(function () {
          if (!slotEl.isConnected) return;
          // Trigger still intact, or widget card fully gone → nothing to do.
          if (slotEl.querySelector('.' + MENU_TRIGGER_CLASS)) return;
          if (!slotEl.querySelector('.widget')) return;
          // Full teardown of the previous attach BEFORE re-injecting.
          // __wamCleanup disconnects this observer (legal from inside the
          // callback — stops future deliveries), removes the document-level
          // click/keydown listeners, restores slot position, and clears
          // DATA_WIRED — so no listeners leak across heal cycles.
          try { if (typeof slotEl.__wamCleanup === 'function') slotEl.__wamCleanup(); } catch (_) {}
          attach(slotEl, widgetName, pluginId, slotId);
        });
        healObserver.observe(slotEl, { childList: true, subtree: true });
        slotEl.__wamObserver = healObserver;
      } catch (_) { healObserver = null; }
    }

    // ── Event listeners (stored on the slot for cleanup) ────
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

    // Expand click → the widget's Full variant in the right panel.
    //
    // `stopPropagation` is load-bearing, not hygiene. Two ancestors also
    // react to a click in a widget header: BaseWidget's capture-phase header
    // collapse (which yields to native controls — this is one, so it passes)
    // and the per-widget "open the full panel on a card tap" handlers. The
    // menu has always done the same thing for the same reason. Without it a
    // single tap could both expand the widget and fire a card-level open.
    //
    // The guard for "this widget actually has a Full variant" was already made
    // when the button was rendered; re-checking here costs nothing and keeps
    // the button honest if the registry changed between render and click.
    var onExpandClick = function (e) {
      e.stopPropagation();
      var name = (expandEl && expandEl.getAttribute && expandEl.getAttribute('data-wam-expand')) || widgetName;
      // Lifetime Telemetry is a read-only dashboard record; its card/expand must
      // not open the stats panel/modal (user request).
      if (name === 'LifetimeStats' || name === 'Stats') return;
      if (typeof window === 'undefined' || typeof window.globalOpenWidgetFullPanel !== 'function') return;
      try {
        if (typeof window.globalHasWidgetFullPanel === 'function' &&
            window.globalHasWidgetFullPanel(name) !== true) return;
        window.globalOpenWidgetFullPanel(name);
      } catch (err) {
        console.warn('[WidgetActionMenu] opening the full panel for', name, 'threw:', err);
      }
    };
    if (expandEl && typeof expandEl.addEventListener === 'function') {
      expandEl.addEventListener('click', onExpandClick);
    }

    // Menu item click: dispatch action
    var onMenuClick = function (e) {
      var item = e.target.closest('[data-wam-action]');
      if (!item) {
        // Clicks on the menu's own surface (gutter/padding between items)
        // must never leak to card-level "open full panel" handlers — the
        // menu owns every click inside it (user request: tapping the ⋯ menu
        // opened the widget's full panel instead of acting on the menu).
        e.stopPropagation();
        return;
      }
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
      if (slotEl.__wamObserver) {
        try { slotEl.__wamObserver.disconnect(); } catch (_) {}
        slotEl.__wamObserver = null;
      }
      if (triggerEl && triggerEl.parentNode) triggerEl.parentNode.removeChild(triggerEl);
      if (expandEl && expandEl.parentNode) expandEl.parentNode.removeChild(expandEl);
      if (menuEl && menuEl.parentNode) menuEl.parentNode.removeChild(menuEl);
      if (doc) doc.removeEventListener('click', onOutsideClick, true);
      if (doc) doc.removeEventListener('keydown', onKeydown);
      if (triggerEl) triggerEl.removeEventListener('click', onTriggerClick);
      if (menuEl) menuEl.removeEventListener('click', onMenuClick);
      // Restore the slot's prior inline position (see attach).
      if (slotEl.__wamSavedPosition !== undefined) {
        slotEl.style.position = slotEl.__wamSavedPosition;
        slotEl.__wamSavedPosition = undefined;
      }
      // Drop the stacking lift too: a teardown (detach, self-heal re-attach
      // after a re-render) must not leave the slot permanently at
      // z-index:100 — closeMenu alone wouldn't run on those paths.
      if (slotEl.classList) {
        try { slotEl.classList.remove(MENU_OPEN_CLASS); } catch (_) {}
      }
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

// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { attach, closeMenu, detach, openMenu };
