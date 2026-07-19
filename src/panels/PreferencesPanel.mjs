/**
 * PreferencesPanel — P5.1 PR-N — inspector-slot adapter for Preferences.
 * ======================================================================
 *
 * Thin wrapper that calls the existing rendering functions from
 * src/components/Preferences.html (which are global-scope after the
 * GAS include pipeline inlines them). The adapter contract:
 *
 *   mount(slotEl, props)  — renders full Preferences UI into the slot
 *   unmount()             — tears down delegated listeners
 *   refresh(props)        — soft-re-renders without full teardown
 *
 * This is the proof-of-concept for the P5 panel-as-inspector-slot
 * pattern. Future panels (Map, Gear, Crew, etc.) follow the same
 * contract but live in their own `src/panels/*.mjs` files.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js
 */

var PREFERENCES_PANEL_ID = 'preferences';

/**
 * Mount the Preferences panel into the inspector slot.
 * @param {HTMLElement} slotEl — the #shell-inspector container
 * @param {object} [props] — optional { section } to scroll to
 */
/**
 * Build the panel body HTML string. Extracted from mount() so `getContent()`
 * (called by `globalShowPanel('preferences')`) can return the same markup
 * without mutating any DOM node. Pure / side-effect-free.
 * @param {object} [props]
 * @returns {string} HTML markup
 */
function _preferencesPanelBuildBodyHtml(props) {
  // The global getMarkup() function (defined in Preferences.html)
  // returns the full HTML string for the Preferences hub.
  var markup = '';
  var markupErr = null;
  if (typeof window !== 'undefined' && typeof window.getMarkup === 'function') {
    try {
      markup = window.getMarkup();
    } catch (err) {
      // Surface the real cause — silently swallowing it here is what made
      // the "Preferences markup unavailable" fallback undiagnosable.
      markupErr = err;
      markup = '';
      if (typeof console !== 'undefined' && console.error) {
        console.error('[PreferencesPanel] window.getMarkup() threw:', err);
      }
    }
  } else if (typeof window !== 'undefined' && console && console.warn) {
    console.warn('[PreferencesPanel] window.getMarkup is not a function — '
      + 'is src/components/Preferences.html included before PreferencesPanel.mjs?');
  }
  if (!markup) {
    // A.4 — fallback when getMarkup() is unavailable.
    return '<div class="sheet-condensed">'
      + '<div style="padding:16px 20px 8px">'
      + '<div style="font-size:22px;margin-bottom:6px">⚙️</div>'
      + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Preferences</div>'
      + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Settings hub</div></div>'
      + '<div style="padding:32px 20px;text-align:center;color:#94a3b8;font-size:12px">'
      + 'Preferences markup unavailable.<br>Reload the page to retry.</div>'
      + '</div>'
      + '<div class="sheet-full-only">'
      + '<div style="padding:24px 20px 8px"><div style="font-size:22px;margin-bottom:6px">⚙️</div>'
      + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Preferences</div>'
      + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Full settings — expanded mode</div></div>'
      + '<div style="padding:12px 20px;color:#94a3b8;font-size:12px;line-height:1.6">'
      + '<p>Preferences markup currently unavailable. The settings panel requires the application bundle to fully load.</p>'
      + '</div></div>';
  }
  // Wrap the full getMarkup() output in .sheet-condensed (it already
  // contains the complete Preferences UI) and add an expanded-view header.
  return '<div class="sheet-condensed">' + markup + '</div>'
    + '<div class="sheet-full-only">'
    + '<div style="padding:24px 20px 8px"><div style="font-size:22px;margin-bottom:6px">⚙️</div>'
    + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Preferences</div>'
    + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Full settings panel — expanded mode</div></div>'
    + '<div style="padding:12px 20px;color:#94a3b8;font-size:12px;line-height:1.6">'
    + '<p>The Preferences panel manages API keys, plugin tiers, locale, and theme settings. '
    + 'Switch back to the condensed view for a quick overview, or use the full Preferences modal '
    + 'for the complete settings interface.</p>'
    + '</div></div>';
}

/**
 * Mount the Preferences panel into the inspector slot.
 * @param {HTMLElement} slotEl — the #shell-inspector container
 * @param {object} [props] — optional { section } to scroll to
 */
function preferencesPanelMount(slotEl, props) {
  if (!slotEl) return;
  var html = _preferencesPanelBuildBodyHtml(props);
  slotEl.innerHTML = html;

  // Wire event handlers — the global wirePreferenceHandlers(root, initialSection)
  // function is defined in Preferences.html and handles all toggle/save/CTA logic.
  var initialSection = (props && props.section) || 'preferences';
  if (typeof window !== 'undefined' && typeof window.wirePreferenceHandlers === 'function') {
    try { window.wirePreferenceHandlers(slotEl, initialSection); } catch (_) { /* best-effort */ }
  }

  // Initialize the Pro upsell delegated listener (Phase 141).
  if (typeof window !== 'undefined' && typeof window.__phase141UpsellInit === 'function') {
    try { window.__phase141UpsellInit(); } catch (_) { /* best-effort */ }
  }
}

/**
 * Unmount — clear the slot. The delegated listeners in
 * wirePreferenceHandlers are document-level, so they survive unmount
 * (idempotent re-bind on next mount). We just clear innerHTML.
 */
function preferencesPanelUnmount() {
  // No-op — innerHTML is cleared by InspectorSlot.unmountCurrent() before
  // the next panel mounts. The delegated click listeners are
  // document-level and idempotent.
}

/**
 * Soft-refresh — re-render without full teardown.
 * Calls getMarkup() again and swaps innerHTML, then re-wires.
 * @param {HTMLElement} slotEl
 * @param {object} [props]
 */
function preferencesPanelRefresh(slotEl, props) {
  if (!slotEl) return;
  var activeSection = (props && props.section) || null;
  // Read current active tab from the DOM if no section specified.
  if (!activeSection) {
    var activeChip = slotEl.querySelector('.pref-chip[aria-selected="true"]');
    if (activeChip) activeSection = activeChip.getAttribute('data-pref-chip') || 'preferences';
  }
  preferencesPanelMount(slotEl, { section: activeSection });
}

/** Panel definition object — consumed by InspectorSlot.registerPanel(). */
var PreferencesPanel = {
  mount: preferencesPanelMount,
  unmount: preferencesPanelUnmount,
  refresh: preferencesPanelRefresh,
  // A.1 — returns body HTML without wiring side-effects, so
  // `globalShowPanel('preferences')` opens a real summary card via
  // shared-modal instead of the "This panel opens in its own view…"
  // stub fallback. Renders into a detached node, captures innerHTML,
  // discards the node (listeners GC'd with the detached DOM).
  getContent: function (props) { return _preferencesPanelBuildBodyHtml(props); }
};

// ── Window exposure ────────────────────────────────────────────────────
if (typeof window !== 'undefined') {
  window.PreferencesPanel = PreferencesPanel;

  if (typeof window.globalOpenPreferencesModal === 'function') {
    var originalOpenPreferencesModal = window.globalOpenPreferencesModal;
    window.globalOpenPreferencesModal = function (section) {
      if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        window.globalRightInspector.mountPanel('preferences', { section: section });
      } else {
        originalOpenPreferencesModal(section);
      }
    };
  }
}
