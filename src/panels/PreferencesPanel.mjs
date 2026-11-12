/**
 * PreferencesPanel — P5.1 PR-N — inspector-slot adapter for Preferences.
 * ======================================================================
 *
 * Thin wrapper that calls the existing rendering functions from
 * src/components/PreferencesPanel.html (which are global-scope after the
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
  // The Preferences hub uses the shell's condensed/full sheet pattern:
  //   - .sheet-condensed → drawer digest via window.getCondensedMarkup()
  //     (compact plan + quick-jump chips + API-key summary).
  //   - .sheet-full-only → the complete hub via window.getMarkup()
  //     (side-nav + tabs + every section). The .pref-root--fullscreen
  //     class is stamped on so its heights fill the fullscreen sheet.
  // Both functions are defined in src/components/PreferencesPanel.html and are
  // global-scope after the GAS include pipeline inlines them.
  var markup = '';
  var condensed = '';
  if (typeof window !== 'undefined' && typeof window.getMarkup === 'function') {
    try {
      markup = window.getMarkup((props && props.section) || undefined);
    } catch (err) {
      // Surface the real cause — silently swallowing it here is what made
      // the "Preferences markup unavailable" fallback undiagnosable.
      markup = '';
      if (typeof console !== 'undefined' && console.error) {
        console.error('[PreferencesPanel] window.getMarkup() threw:', err);
      }
    }
  } else if (typeof window !== 'undefined' && console && console.warn) {
    console.warn('[PreferencesPanel] window.getMarkup is not a function — '
      + 'is src/components/PreferencesPanel.html included before PreferencesPanel.mjs?');
  }

  if (typeof window !== 'undefined' && typeof window.getCondensedMarkup === 'function') {
    try {
      condensed = window.getCondensedMarkup(props);
    } catch (err) {
      condensed = '';
      if (typeof console !== 'undefined' && console.error) {
        console.error('[PreferencesPanel] window.getCondensedMarkup() threw:', err);
      }
    }
  }

  function _pt(key, fallback) {
    try { if (typeof window !== 'undefined' && window.globalT) { var v = window.globalT(key); if (v && v !== key) return v; } } catch (_) {}
    return fallback;
  }
  if (!markup) {
    // A.4 — fallback when getMarkup() is unavailable.
    var _prefTitle = _pt('panel.preferences.title', 'Preferences');
    var _prefHub = _pt('panel.preferences.settingsHub', 'Settings hub');
    var _prefFull = _pt('panel.preferences.fullSettings', 'Full settings — expanded mode');
    var _prefUn = _pt('panel.preferences.markupUnavailable', 'Preferences markup unavailable. Requires full application bundle load.');
    var _prefRetry = _pt('panel.preferences.markupRetry', 'Preferences markup unavailable.<br>Reload the page to retry.');
    return '<div class="sheet-condensed">'
      + '<div style="padding:16px 20px 8px">'
      + '<div class="panel-condensed-emoji">' + (typeof window !== 'undefined' && window.__renderPanelIcon ? window.__renderPanelIcon('preferences', '⚙️') : '⚙️') + '</div>'
      + '<div class="panel-condensed-title">' + _prefTitle + '</div>'
      + '<div class="panel-condensed-sub">' + _prefHub + '</div></div>'
      + '<div style="padding:32px 20px;text-align:center;color:var(--text-secondary, #94a3b8);font-size:12px">'
      + _prefRetry + '</div>'
      + '</div>'
      + '<div class="sheet-full-only">'
      + '<div style="padding:24px 20px 8px"><div class="panel-condensed-emoji">' + (typeof window !== 'undefined' && window.__renderPanelIcon ? window.__renderPanelIcon('preferences', '⚙️') : '⚙️') + '</div>'
      + '<div class="panel-condensed-title">' + _prefTitle + '</div>'
      + '<div class="panel-condensed-sub">' + _prefFull + '</div></div>'
      + '<div style="padding:12px 20px;color:var(--text-secondary, #94a3b8);font-size:12px;line-height:1.6">'
      + '<p>' + _prefUn + '</p>'
      + '</div></div>';
  }

  // Condensed digest for the drawer; fall back to the full panel if the
  // digest helper is unavailable (older bundle) so the drawer still works.
  var condensedBody = condensed || markup;

  // Stamp .pref-root--fullscreen onto the full panel's root so its CSS
  // switches to height:100% (fills the fullscreen sheet instead of the
  // fixed min-height used inside a modal).
  var fullMarkup = markup.replace('class="pref-root ', 'class="pref-root pref-root--fullscreen ')
    .replace('class="pref-root"', 'class="pref-root pref-root--fullscreen"');

  return '<div class="sheet-condensed">' + condensedBody + '</div>'
    + '<div class="sheet-full-only">' + fullMarkup + '</div>';
}

// Callers address Preferences by a SHORT name ('plugins', 'apikeys') — that is
// the vocabulary of every drill-down in the app — while the hub's own sections
// are `sec-*` ids (see the quick-jump table in PreferencesPanel.html). The two
// were never reconciled, so a caller passing 'plugins' produced a section id
// that matches no element: the panel mounted, the jump was a silent no-op, and
// the user landed on the default section. This map is the ONE place a short
// name becomes an id, so a call site can name the section the way it reads and
// still land on it.
var PREF_SECTION_ALIASES = { plugins: 'sec-plugins', apikeys: 'sec-apikeys' };
// @returns {string|null} a `sec-*` id, or null when the caller named no section
function _normalizePrefSection(section) {
  if (!section) return null;
  var id = String(section);
  if (PREF_SECTION_ALIASES[id]) return PREF_SECTION_ALIASES[id];
  return id.indexOf('sec-') === 0 ? id : 'sec-' + id;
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
  // function is defined in PreferencesPanel.html and handles all toggle/save/CTA logic.
  // The caller's short name is normalized here (see PREF_SECTION_ALIASES) so the
  // section actually resolves.
  var requestedSection = _normalizePrefSection(props && props.section);
  var initialSection = requestedSection || 'sec-preferences';

  // The full panel (.sheet-full-only .pref-root) renders with a "Loading
  // extension configurations…" placeholder inside [data-pref-content]. The
  // modal open path fills it via its internal loadContent(); the panel
  // adapter must call the exported loader to fetch tiers + API keys and
  // render the real sections (otherwise it hangs on the spinner).
  var fullRoot = slotEl.querySelector('.sheet-full-only [data-pref-root]')
    || slotEl.querySelector('[data-pref-root]');
  if (typeof window !== 'undefined' && typeof window.globalLoadPreferencesContent === 'function') {
    try { window.globalLoadPreferencesContent(fullRoot, initialSection); } catch (_) { /* best-effort */ }
  } else if (typeof window !== 'undefined' && typeof window.wirePreferenceHandlers === 'function') {
    // Fallback (older bundle without the exported loader): at least wire
    // the static handlers so toggles/tabs respond.
    try { window.wirePreferenceHandlers(fullRoot || slotEl, initialSection); } catch (_) { /* best-effort */ }
  }

  // Wire the BASIC | PRO tier segmented switcher. The modal open path calls
  // its own closure-bound wireTierSwitcher(); the inspector-slot adapter must
  // call the exported, scope-aware globalWirePrefTierSwitcher() so the tier
  // switch actually does something here (without it the buttons are dead).
  if (typeof window !== 'undefined' && typeof window.globalWirePrefTierSwitcher === 'function') {
    try { window.globalWirePrefTierSwitcher(fullRoot); } catch (_) { /* best-effort */ }
  }

  // Initialize the Pro upsell delegated listener (Phase 141).
  if (typeof window !== 'undefined' && typeof window.__phase141UpsellInit === 'function') {
    try { window.__phase141UpsellInit(); } catch (_) { /* best-effort */ }
  }

  // Condensed drawer quick-jump chips: the target sections only exist in
  // the .sheet-full-only panel, so a chip click enters fullscreen and then
  // jumps the full panel to the matching section/tab.
  _preferencesPanelWireCondensedChips(slotEl);

  // ASKING FOR A SECTION IMPLIES THE FULL PANEL. This is the same rule the
  // condensed chips already follow, and for the same stated reason: the
  // sections exist only inside .sheet-full-only, which stays hidden while the
  // wrapper is not fullscreen. So a drill-down that NAMED a section (the Trip
  // Dialer's "Manage Plugins", the readiness rows, the API-key jumps) used to
  // mount the section, activate it on the hidden full layer, and then show the
  // user the CONDENSED drawer with none of it visible - the activation was real
  // and the result was invisible. Entering fullscreen here makes the section
  // the user was sent to actually be the section they see.
  if (requestedSection) {
    try { _preferencesPanelEnterFullscreen(slotEl, requestedSection); } catch (_) { /* best-effort */ }
  }
  // A deep link may also name the plugin to land on (the condensed sheet's
  // status/credit strip does): scroll that tile into view and flash it, so
  // "which extension owns this panel?" is answered by the screen, not by a
  // second guess from the user.
  if (props && props.plugin) {
    try { _preferencesPanelHighlightPlugin(props.plugin); } catch (_) { /* best-effort */ }
  }
}

/**
 * Scroll a plugin tile into view and flash it (same affordance as the Trip
 * Designer's plugin-jump-flash). The Extensions section renders after its
 * async load, so the lookup waits for the mount's paint.
 * @param {string} pluginId
 */
function _preferencesPanelHighlightPlugin(pluginId) {
  var id = String(pluginId || '');
  if (!id) return;
  setTimeout(function () {
    try {
      if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return;
      var card = document.querySelector('[data-plugin-card="' + id + '"]');
      if (!card) return;
      card.classList.add('pref-plugin-highlight');
      if (typeof card.scrollIntoView === 'function') {
        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      setTimeout(function () {
        try { card.classList.remove('pref-plugin-highlight'); } catch (_) {}
      }, 2600);
    } catch (_) { /* the highlight is best-effort */ }
  }, 400);
}

/**
 * Enter fullscreen (reveals .sheet-full-only) and optionally drive the
 * full pref-root to a section. Shared by the quick-jump chips and the
 * "Open full settings" button in the condensed drawer.
 * @param {HTMLElement} slotEl
 * @param {string} [section] — sec-* id to land on (omit for no jump)
 */
function _preferencesPanelEnterFullscreen(slotEl, section) {
  var wrapper = slotEl && slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
  if (!wrapper) {
    var c = document.getElementById('shell-inspector');
    wrapper = c ? c.querySelector('.rail-sheet-wrapper') : null;
  }
  if (wrapper) wrapper.classList.add('fullscreen');

  if (!section) return;
  // Re-wiring the full pref-root with the target section replays
  // getMarkup()'s section-activate + scrollIntoView. Content is already
  // loaded at mount time.
  var fullRoot = slotEl.querySelector('.sheet-full-only [data-pref-root]');
  if (fullRoot && typeof window !== 'undefined' && typeof window.wirePreferenceHandlers === 'function') {
    try { window.wirePreferenceHandlers(fullRoot, section); } catch (_) { /* best-effort */ }
  }
}

/**
 * Wire the .sheet-condensed drawer affordances: the quick-jump chips
 * (enter fullscreen + jump to that section) and the "Open full settings"
 * button (enter fullscreen at the default section).
 * @param {HTMLElement} slotEl
 */
function _preferencesPanelWireCondensedChips(slotEl) {
  if (!slotEl) return;
  var condensed = slotEl.querySelector('.sheet-condensed');
  if (!condensed) return;
  condensed.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;

    // "Open full settings" button.
    var expand = t.closest('[data-pref-expand]');
    if (expand) {
      e.preventDefault();
      _preferencesPanelEnterFullscreen(slotEl);
      return;
    }

    // Quick-jump chip.
    var chip = t.closest('.pref-chip[data-pref-chip]');
    if (!chip) return;
    if (chip.classList.contains('is-pro-locked')) return;
    e.preventDefault();
    var section = chip.getAttribute('data-pref-chip') || 'sec-preferences';
    _preferencesPanelEnterFullscreen(slotEl, section);
  });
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
